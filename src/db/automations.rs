use anyhow::Result;
use chrono::{DateTime, Duration, NaiveTime, Timelike, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::Database;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutomationRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub schedule_kind: String,  // "interval" | "daily" | "once"
    pub schedule_value: String, // minutes (e.g. "60"), "HH:MM", or RFC3339
    pub prompt: String,
    pub session_id: Option<String>,
    pub enabled: bool,
    pub dry_run: bool,
    pub last_run_at: Option<String>,
    pub next_run_at: Option<String>,
    pub last_status: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

pub(crate) fn parse_hhmm(s: &str) -> Option<u32> {
    let t = NaiveTime::parse_from_str(s.trim(), "%H:%M").ok()?;
    Some(t.hour() * 60 + t.minute())
}

pub fn compute_next_run_at(
    schedule_kind: &str,
    schedule_value: &str,
    from_utc: DateTime<Utc>,
    tz_offset_mins: i32,
) -> Option<String> {
    match schedule_kind {
        "interval" => {
            let mins: i64 = schedule_value.trim().parse().unwrap_or(60).max(1);
            Some((from_utc + Duration::minutes(mins)).to_rfc3339())
        }
        "daily" => {
            let target_mins = parse_hhmm(schedule_value)?;
            let local_now = from_utc + Duration::minutes(tz_offset_mins as i64);
            let cur_mins = local_now.hour() * 60 + local_now.minute();
            let delta_mins: i64 = if target_mins > cur_mins {
                (target_mins - cur_mins) as i64
            } else {
                (24 * 60 - cur_mins + target_mins) as i64
            };
            Some((from_utc + Duration::minutes(delta_mins.max(1))).to_rfc3339())
        }
        "once" => {
            if let Ok(dt) = DateTime::parse_from_rfc3339(schedule_value.trim()) {
                Some(dt.with_timezone(&Utc).to_rfc3339())
            } else {
                Some((from_utc + Duration::minutes(5)).to_rfc3339())
            }
        }
        _ => None,
    }
}

impl Database {
    #[allow(clippy::too_many_arguments)]
    pub async fn create_automation(
        &self,
        name: &str,
        description: &str,
        schedule_kind: &str,
        schedule_value: &str,
        prompt: &str,
        enabled: bool,
        dry_run: bool,
    ) -> Result<AutomationRecord> {
        let qh = self.get_quiet_hours_config().await.unwrap_or_default();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let next_run = if enabled {
            compute_next_run_at(schedule_kind, schedule_value, now, qh.timezone_offset_mins)
        } else {
            None
        };
        let id = Uuid::new_v4().to_string();
        let conn = self.conn.lock().await;
        conn.execute(
            "INSERT INTO automations (id, name, description, schedule_kind, schedule_value, prompt, session_id, enabled, dry_run, last_run_at, next_run_at, last_status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8, NULL, ?9, 'scheduled', ?10, ?10)",
            params![
                id, name, description, schedule_kind, schedule_value, prompt,
                enabled as i32, dry_run as i32, next_run, now_str
            ],
        )?;
        Ok(AutomationRecord {
            id,
            name: name.to_string(),
            description: description.to_string(),
            schedule_kind: schedule_kind.to_string(),
            schedule_value: schedule_value.to_string(),
            prompt: prompt.to_string(),
            session_id: None,
            enabled,
            dry_run,
            last_run_at: None,
            next_run_at: next_run,
            last_status: Some("scheduled".to_string()),
            created_at: now_str.clone(),
            updated_at: now_str,
        })
    }

    pub async fn list_automations(&self) -> Result<Vec<AutomationRecord>> {
        let conn = self.conn.lock().await;
        let mut stmt = conn.prepare(
            "SELECT id, name, description, schedule_kind, schedule_value, prompt, session_id,
                    enabled, dry_run, last_run_at, next_run_at, last_status, created_at, updated_at
             FROM automations ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(AutomationRecord {
                id: r.get(0)?,
                name: r.get(1)?,
                description: r.get(2)?,
                schedule_kind: r.get(3)?,
                schedule_value: r.get(4)?,
                prompt: r.get(5)?,
                session_id: r.get(6)?,
                enabled: r.get::<_, i32>(7)? != 0,
                dry_run: r.get::<_, i32>(8)? != 0,
                last_run_at: r.get(9)?,
                next_run_at: r.get(10)?,
                last_status: r.get(11)?,
                created_at: r.get(12)?,
                updated_at: r.get(13)?,
            })
        })?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item?);
        }
        Ok(out)
    }

    pub async fn get_automation(&self, id: &str) -> Result<Option<AutomationRecord>> {
        let all = self.list_automations().await?;
        Ok(all.into_iter().find(|a| a.id == id))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn update_automation(
        &self,
        id: &str,
        name: Option<&str>,
        description: Option<&str>,
        schedule_kind: Option<&str>,
        schedule_value: Option<&str>,
        prompt: Option<&str>,
        enabled: Option<bool>,
        dry_run: Option<bool>,
    ) -> Result<Option<AutomationRecord>> {
        let Some(mut cur) = self.get_automation(id).await? else {
            return Ok(None);
        };
        if let Some(v) = name { cur.name = v.to_string(); }
        if let Some(v) = description { cur.description = v.to_string(); }
        if let Some(v) = schedule_kind { cur.schedule_kind = v.to_string(); }
        if let Some(v) = schedule_value { cur.schedule_value = v.to_string(); }
        if let Some(v) = prompt { cur.prompt = v.to_string(); }
        if let Some(v) = enabled { cur.enabled = v; }
        if let Some(v) = dry_run { cur.dry_run = v; }

        let qh = self.get_quiet_hours_config().await.unwrap_or_default();
        let now = Utc::now();
        cur.next_run_at = if cur.enabled {
            compute_next_run_at(&cur.schedule_kind, &cur.schedule_value, now, qh.timezone_offset_mins)
        } else {
            None
        };
        cur.updated_at = now.to_rfc3339();

        let conn = self.conn.lock().await;
        conn.execute(
            "UPDATE automations SET name=?1, description=?2, schedule_kind=?3, schedule_value=?4,
                    prompt=?5, enabled=?6, dry_run=?7, next_run_at=?8, updated_at=?9 WHERE id=?10",
            params![
                cur.name, cur.description, cur.schedule_kind, cur.schedule_value,
                cur.prompt, cur.enabled as i32, cur.dry_run as i32, cur.next_run_at, cur.updated_at, id
            ],
        )?;
        Ok(Some(cur))
    }

    pub async fn mark_automation_ran(
        &self,
        id: &str,
        session_id: Option<&str>,
        status: &str,
        next_run_at: Option<&str>,
        disable_after: bool,
    ) -> Result<()> {
        let conn = self.conn.lock().await;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE automations
             SET last_run_at = ?1, next_run_at = ?2, last_status = ?3,
                 session_id = COALESCE(?4, session_id),
                 enabled = CASE WHEN ?5 = 1 THEN 0 ELSE enabled END,
                 updated_at = ?1
             WHERE id = ?6",
            params![now, next_run_at, status, session_id, disable_after as i32, id],
        )?;
        Ok(())
    }

    pub async fn delete_automation(&self, id: &str) -> Result<bool> {
        let conn = self.conn.lock().await;
        let affected = conn.execute("DELETE FROM automations WHERE id = ?1", params![id])?;
        Ok(affected > 0)
    }
}
