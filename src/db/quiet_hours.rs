use anyhow::Result;
use chrono::{DateTime, Duration, Timelike, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::automations::parse_hhmm;
use super::Database;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutomationRunRecord {
    pub id: String,
    pub source_kind: String, // "scheduled" | "inbound" | "quiet_digest"
    pub source_id: String,
    pub source_name: String,
    pub status: String,
    pub summary: String,
    pub session_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeferredQuietEvent {
    pub id: String,
    pub session_id: String,
    pub channel_id: Option<String>,
    pub protocol: String,
    pub sender_display: String,
    pub summary_text: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuietHoursConfig {
    pub enabled: bool,
    pub start_hhmm: String,
    pub end_hhmm: String,
    pub timezone_offset_mins: i32,
}

impl Default for QuietHoursConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            start_hhmm: "23:00".to_string(),
            end_hhmm: "07:00".to_string(),
            timezone_offset_mins: 0,
        }
    }
}

impl QuietHoursConfig {
    pub fn is_active_at(&self, now_utc: DateTime<Utc>) -> bool {
        if !self.enabled {
            return false;
        }
        let local = now_utc + Duration::minutes(self.timezone_offset_mins as i64);
        let cur_mins = local.hour() * 60 + local.minute();
        let Some(start) = parse_hhmm(&self.start_hhmm) else { return false; };
        let Some(end) = parse_hhmm(&self.end_hhmm) else { return false; };
        if start == end {
            return false;
        }
        if start < end {
            cur_mins >= start && cur_mins < end
        } else {
            cur_mins >= start || cur_mins < end
        }
    }
}

impl Database {
    pub async fn record_automation_run(
        &self,
        source_kind: &str,
        source_id: &str,
        source_name: &str,
        status: &str,
        summary: &str,
        session_id: Option<&str>,
    ) -> Result<AutomationRunRecord> {
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().await;
        conn.execute(
            "INSERT INTO automation_runs (id, source_kind, source_id, source_name, status, summary, session_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![id, source_kind, source_id, source_name, status, summary, session_id, now],
        )?;
        let _ = conn.execute(
            "DELETE FROM automation_runs WHERE id NOT IN (SELECT id FROM automation_runs ORDER BY created_at DESC LIMIT 200)",
            [],
        );
        Ok(AutomationRunRecord {
            id,
            source_kind: source_kind.to_string(),
            source_id: source_id.to_string(),
            source_name: source_name.to_string(),
            status: status.to_string(),
            summary: summary.to_string(),
            session_id: session_id.map(str::to_string),
            created_at: now,
        })
    }

    pub async fn list_automation_runs(&self, limit: usize) -> Result<Vec<AutomationRunRecord>> {
        let conn = self.conn.lock().await;
        let mut stmt = conn.prepare(
            "SELECT id, source_kind, source_id, source_name, status, summary, session_id, created_at
             FROM automation_runs ORDER BY created_at DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |r| {
            Ok(AutomationRunRecord {
                id: r.get(0)?,
                source_kind: r.get(1)?,
                source_id: r.get(2)?,
                source_name: r.get(3)?,
                status: r.get(4)?,
                summary: r.get(5)?,
                session_id: r.get(6)?,
                created_at: r.get(7)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub async fn get_quiet_hours_config(&self) -> Result<QuietHoursConfig> {
        let enabled = self
            .get_setting("quiet_hours_enabled")
            .await?
            .map(|v| v == "true" || v == "1")
            .unwrap_or(false);
        let start_hhmm = self
            .get_setting("quiet_hours_start")
            .await?
            .unwrap_or_else(|| "23:00".to_string());
        let end_hhmm = self
            .get_setting("quiet_hours_end")
            .await?
            .unwrap_or_else(|| "07:00".to_string());
        let timezone_offset_mins = self
            .get_setting("quiet_hours_tz_offset_mins")
            .await?
            .and_then(|v| v.parse::<i32>().ok())
            .unwrap_or(0);
        Ok(QuietHoursConfig {
            enabled,
            start_hhmm,
            end_hhmm,
            timezone_offset_mins,
        })
    }

    pub async fn set_quiet_hours_config(&self, cfg: &QuietHoursConfig) -> Result<()> {
        self.set_setting("quiet_hours_enabled", if cfg.enabled { "true" } else { "false" }).await?;
        self.set_setting("quiet_hours_start", &cfg.start_hhmm).await?;
        self.set_setting("quiet_hours_end", &cfg.end_hhmm).await?;
        self.set_setting("quiet_hours_tz_offset_mins", &cfg.timezone_offset_mins.to_string()).await?;
        Ok(())
    }

    pub async fn defer_quiet_event(
        &self,
        session_id: &str,
        channel_id: Option<&str>,
        protocol: &str,
        sender_display: &str,
        summary_text: &str,
    ) -> Result<()> {
        let conn = self.conn.lock().await;
        conn.execute(
            "INSERT INTO quiet_hours_deferred (id, session_id, channel_id, protocol, sender_display, summary_text, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                Uuid::new_v4().to_string(),
                session_id,
                channel_id,
                protocol,
                sender_display,
                summary_text,
                Utc::now().to_rfc3339()
            ],
        )?;
        Ok(())
    }

    pub async fn take_deferred_quiet_events(&self) -> Result<Vec<DeferredQuietEvent>> {
        let conn = self.conn.lock().await;
        let mut stmt = conn.prepare(
            "SELECT id, session_id, channel_id, protocol, sender_display, summary_text, created_at
             FROM quiet_hours_deferred ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(DeferredQuietEvent {
                id: r.get(0)?,
                session_id: r.get(1)?,
                channel_id: r.get(2)?,
                protocol: r.get(3)?,
                sender_display: r.get(4)?,
                summary_text: r.get(5)?,
                created_at: r.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        if !out.is_empty() {
            conn.execute("DELETE FROM quiet_hours_deferred", [])?;
        }
        Ok(out)
    }

    pub async fn count_deferred_quiet_events(&self) -> Result<usize> {
        let conn = self.conn.lock().await;
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM quiet_hours_deferred", [], |r| r.get(0))?;
        Ok(count as usize)
    }
}
