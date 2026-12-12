use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, Utc};
use serde_json::json;
use tokio::sync::{broadcast, mpsc};
use tracing::{info, warn};

use crate::agent::queue::TurnQueue;
use crate::agent::AgentEvent;
use crate::db::{compute_next_run_at, AutomationRecord, Database};

pub struct AutomationScheduler {
    db: Database,
    turn_queue: Arc<TurnQueue>,
    ws_broadcast: broadcast::Sender<String>,
}

impl AutomationScheduler {
    pub fn spawn(
        db: Database,
        turn_queue: Arc<TurnQueue>,
        ws_broadcast: broadcast::Sender<String>,
    ) -> Arc<Self> {
        let scheduler = Arc::new(Self {
            db,
            turn_queue,
            ws_broadcast,
        });
        let runner = Arc::clone(&scheduler);
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_secs(30));
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                ticker.tick().await;
                runner.tick_once().await;
            }
        });
        scheduler
    }

    pub async fn tick_once(&self) {
        let now = Utc::now();
        let qh = self.db.get_quiet_hours_config().await.unwrap_or_default();
        let in_quiet = qh.is_active_at(now);

        // 1. Flush deferred quiet-hours digest once quiet hours end
        if !in_quiet {
            let _ = self.flush_quiet_digest().await;
        }

        // 2. Run due scheduled automations
        let automations = match self.db.list_automations().await {
            Ok(list) => list,
            Err(e) => {
                warn!("Scheduler failed to list automations: {}", e);
                return;
            }
        };

        for auto in automations {
            if !auto.enabled {
                continue;
            }
            let Some(ref next_str) = auto.next_run_at else {
                continue;
            };
            let Ok(next_dt) = DateTime::parse_from_rfc3339(next_str) else {
                continue;
            };
            if next_dt.with_timezone(&Utc) <= now {
                let _ = self.trigger_automation(&auto, false, qh.timezone_offset_mins).await;
            }
        }
    }

    pub async fn trigger_automation(
        &self,
        auto: &AutomationRecord,
        manual: bool,
        tz_offset_mins: i32,
    ) -> Result<(String, Option<String>), String> {
        let now = Utc::now();
        let is_once = auto.schedule_kind == "once";
        let next_run = if manual {
            auto.next_run_at.clone()
        } else if is_once {
            None
        } else {
            compute_next_run_at(&auto.schedule_kind, &auto.schedule_value, now, tz_offset_mins)
        };

        if auto.dry_run {
            let summary = format!("Dry-run recorded for '{}': {}", auto.name, truncate_str(&auto.prompt, 120));
            let _ = self
                .db
                .mark_automation_ran(&auto.id, auto.session_id.as_deref(), "dry_run", next_run.as_deref(), is_once && !manual)
                .await;
            let _ = self
                .db
                .record_automation_run("scheduled", &auto.id, &auto.name, "dry_run", &summary, auto.session_id.as_deref())
                .await;
            return Ok(("dry_run".to_string(), auto.session_id.clone()));
        }

        let session_id = match &auto.session_id {
            Some(sid) if !sid.is_empty() => sid.clone(),
            _ => {
                let title = format!("[AUTOMATION] {}", auto.name);
                match self.db.create_session(&title, "mission").await {
                    Ok(s) => s.id,
                    Err(e) => return Err(format!("Failed to create automation session: {}", e)),
                }
            }
        };

        let prompt = format!(
            "[SCHEDULED AUTOMATION: {}]\nDescription: {}\nTask: {}",
            auto.name,
            if auto.description.is_empty() { "Scheduled background task" } else { &auto.description },
            auto.prompt
        );

        let (tx, rx) = mpsc::channel::<AgentEvent>(128);
        self.spawn_ws_forwarder(session_id.clone(), rx);

        let (turn_id, _, _) = self
            .turn_queue
            .submit_turn(&session_id, &prompt, "mission", "automation", tx)
            .await;

        let _ = self
            .db
            .mark_automation_ran(&auto.id, Some(&session_id), "dispatched", next_run.as_deref(), is_once && !manual)
            .await;
        let summary = format!(
            "{} '{}' (turn {})",
            if manual { "Manually ran" } else { "Dispatched" },
            auto.name,
            &turn_id[..8.min(turn_id.len())]
        );
        let _ = self
            .db
            .record_automation_run("scheduled", &auto.id, &auto.name, "dispatched", &summary, Some(&session_id))
            .await;

        let notif = json!({
            "topic": "notification",
            "payload": {
                "id": format!("auto-{}", turn_id),
                "title": format!("Automation: {}", auto.name),
                "message": summary,
                "urgency": "info",
                "sessionId": session_id,
                "timestamp": Utc::now().to_rfc3339()
            }
        });
        let _ = self.ws_broadcast.send(notif.to_string());
        info!("Scheduled automation '{}' dispatched to session {}", auto.name, session_id);

        Ok(("dispatched".to_string(), Some(session_id)))
    }

    pub async fn flush_quiet_digest(&self) -> Result<usize, String> {
        let events = self
            .db
            .take_deferred_quiet_events()
            .await
            .map_err(|e| e.to_string())?;
        if events.is_empty() {
            return Ok(0);
        }
        let count = events.len();
        let mut lines = Vec::with_capacity(count + 2);
        lines.push(format!(
            "[AUTOMATION: QUIET HOURS DIGEST — {} deferred event(s) held during quiet hours]",
            count
        ));
        for (idx, ev) in events.iter().enumerate() {
            lines.push(format!(
                "{}. [{}] {} ({}): {}",
                idx + 1,
                ev.protocol.to_uppercase(),
                ev.sender_display,
                ev.created_at,
                truncate_str(&ev.summary_text, 240)
            ));
        }
        lines.push("Please provide a concise, prioritized summary of these deferred updates and highlight anything that needs attention.".to_string());

        let title = "[AUTOMATION] Quiet Hours Digest";
        let session_id = match self.db.create_session(title, "chat").await {
            Ok(s) => s.id,
            Err(e) => return Err(e.to_string()),
        };

        let (tx, rx) = mpsc::channel::<AgentEvent>(128);
        self.spawn_ws_forwarder(session_id.clone(), rx);
        let _ = self
            .turn_queue
            .submit_turn(&session_id, &lines.join("\n"), "chat", "automation_digest", tx)
            .await;

        let summary = format!("Flushed {} deferred quiet-hours event(s) into a single digest", count);
        let _ = self
            .db
            .record_automation_run("quiet_digest", "quiet_hours", "Quiet Hours Digest", "dispatched", &summary, Some(&session_id))
            .await;
        Ok(count)
    }

    fn spawn_ws_forwarder(&self, session_id: String, mut rx: mpsc::Receiver<AgentEvent>) {
        let ws = self.ws_broadcast.clone();
        tokio::spawn(async move {
            while let Some(ev) = rx.recv().await {
                if let Ok(payload) = serde_json::to_value(&ev) {
                    let msg = json!({
                        "topic": "agent_event",
                        "sessionId": session_id,
                        "payload": payload,
                    });
                    let _ = ws.send(msg.to_string());
                }
            }
        });
    }
}

fn truncate_str(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        format!("{}...", s.chars().take(max_chars).collect::<String>())
    }
}
