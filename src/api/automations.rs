use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use chrono::Utc;
use serde::Deserialize;
use serde_json::json;

use crate::db::QuietHoursConfig;
use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(get_overview).post(create_automation))
        .route("/{id}", put(update_automation).delete(delete_automation))
        .route("/{id}/run", post(run_automation_now))
        .route("/quiet-hours", put(update_quiet_hours))
        .route("/quiet-hours/flush", post(flush_quiet_digest))
        .route("/runs", get(list_runs))
}

#[derive(Debug, Deserialize)]
pub struct CreateAutomationRequest {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_schedule_kind")]
    pub schedule_kind: String,
    pub schedule_value: String,
    pub prompt: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub dry_run: bool,
}

fn default_schedule_kind() -> String {
    "interval".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
pub struct UpdateAutomationRequest {
    pub name: Option<String>,
    pub description: Option<String>,
    pub schedule_kind: Option<String>,
    pub schedule_value: Option<String>,
    pub prompt: Option<String>,
    pub enabled: Option<bool>,
    pub dry_run: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct RunsQuery {
    pub limit: Option<usize>,
}

async fn get_overview(State(state): State<AppState>) -> impl IntoResponse {
    let automations = state.db.list_automations().await.unwrap_or_default();
    let channels = state.db.list_channel_policies(None).await.unwrap_or_default();
    let quiet_hours = state.db.get_quiet_hours_config().await.unwrap_or_default();
    let quiet_hours_active = quiet_hours.is_active_at(Utc::now());
    let deferred_count = state.db.count_deferred_quiet_events().await.unwrap_or(0);
    let recent_runs = state.db.list_automation_runs(50).await.unwrap_or_default();

    (
        StatusCode::OK,
        Json(json!({
            "success": true,
            "automations": automations,
            "channels": channels,
            "quiet_hours": quiet_hours,
            "quiet_hours_active": quiet_hours_active,
            "deferred_count": deferred_count,
            "recent_runs": recent_runs,
        })),
    )
}

async fn create_automation(
    State(state): State<AppState>,
    Json(req): Json<CreateAutomationRequest>,
) -> impl IntoResponse {
    if req.name.trim().is_empty() || req.prompt.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "success": false, "error": "name and prompt are required" })),
        );
    }
    match state
        .db
        .create_automation(
            req.name.trim(),
            req.description.trim(),
            req.schedule_kind.trim(),
            req.schedule_value.trim(),
            req.prompt.trim(),
            req.enabled,
            req.dry_run,
        )
        .await
    {
        Ok(record) => (StatusCode::OK, Json(json!({ "success": true, "automation": record }))),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "success": false, "error": e.to_string() })),
        ),
    }
}

async fn update_automation(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<UpdateAutomationRequest>,
) -> impl IntoResponse {
    match state
        .db
        .update_automation(
            &id,
            req.name.as_deref(),
            req.description.as_deref(),
            req.schedule_kind.as_deref(),
            req.schedule_value.as_deref(),
            req.prompt.as_deref(),
            req.enabled,
            req.dry_run,
        )
        .await
    {
        Ok(Some(record)) => (StatusCode::OK, Json(json!({ "success": true, "automation": record }))),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "success": false, "error": "Automation not found" })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "success": false, "error": e.to_string() })),
        ),
    }
}

async fn delete_automation(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    match state.db.delete_automation(&id).await {
        Ok(true) => (StatusCode::OK, Json(json!({ "success": true }))),
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "success": false, "error": "Automation not found" })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "success": false, "error": e.to_string() })),
        ),
    }
}

async fn run_automation_now(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let auto = match state.db.get_automation(&id).await {
        Ok(Some(a)) => a,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "success": false, "error": "Automation not found" })),
            )
        }
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "success": false, "error": e.to_string() })),
            )
        }
    };
    let qh = state.db.get_quiet_hours_config().await.unwrap_or_default();
    match state.scheduler.trigger_automation(&auto, true, qh.timezone_offset_mins).await {
        Ok((status, session_id)) => (
            StatusCode::OK,
            Json(json!({ "success": true, "status": status, "session_id": session_id })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "success": false, "error": e })),
        ),
    }
}

async fn update_quiet_hours(
    State(state): State<AppState>,
    Json(cfg): Json<QuietHoursConfig>,
) -> impl IntoResponse {
    match state.db.set_quiet_hours_config(&cfg).await {
        Ok(_) => (
            StatusCode::OK,
            Json(json!({
                "success": true,
                "quiet_hours": cfg,
                "quiet_hours_active": cfg.is_active_at(Utc::now())
            })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "success": false, "error": e.to_string() })),
        ),
    }
}

async fn flush_quiet_digest(State(state): State<AppState>) -> impl IntoResponse {
    match state.scheduler.flush_quiet_digest().await {
        Ok(count) => (
            StatusCode::OK,
            Json(json!({ "success": true, "flushed_count": count })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "success": false, "error": e })),
        ),
    }
}

async fn list_runs(
    State(state): State<AppState>,
    Query(q): Query<RunsQuery>,
) -> impl IntoResponse {
    let limit = q.limit.unwrap_or(50).min(200);
    match state.db.list_automation_runs(limit).await {
        Ok(runs) => (StatusCode::OK, Json(json!({ "success": true, "runs": runs }))),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "success": false, "error": e.to_string() })),
        ),
    }
}

/// Evaluates channel-level pause, dry-run, quiet-hours deferral, and custom instructions for inbound events.
/// Returns `Ok(Some(custom_instructions))` when allowed to proceed, or `Err(early_json_response)` when gated.
#[allow(clippy::too_many_arguments)]
pub async fn evaluate_inbound_automation_gates(
    state: &AppState,
    channel_id: Option<&str>,
    protocol: &str,
    sender_display: &str,
    session_id: &str,
    summary_text: &str,
) -> Result<Option<String>, (StatusCode, Json<serde_json::Value>)> {
    let policy_rec = if let Some(cid) = channel_id {
        state.db.get_channel_policy(cid).await.ok().flatten()
    } else {
        None
    };

    let source_id = channel_id.unwrap_or(session_id);
    let source_name = policy_rec
        .as_ref()
        .and_then(|p| p.channel_name.clone())
        .unwrap_or_else(|| format!("[{}] {}", protocol.to_uppercase(), sender_display));

    if let Some(ref rec) = policy_rec {
        if rec.is_paused {
            let _ = state.db.record_automation_run(
                "inbound", source_id, &source_name, "paused",
                &format!("Paused channel skipped event from {}", sender_display),
                Some(session_id),
            ).await;
            return Err((StatusCode::OK, Json(json!({ "success": true, "status": "paused", "ignored": true }))));
        }
        if rec.dry_run {
            let _ = state.db.record_automation_run(
                "inbound", source_id, &source_name, "dry_run",
                &format!("Dry-run logged event from {}: {}", sender_display, summary_text.chars().take(120).collect::<String>()),
                Some(session_id),
            ).await;
            return Err((StatusCode::OK, Json(json!({ "success": true, "status": "dry_run", "ignored": true }))));
        }
    }

    let qh = state.db.get_quiet_hours_config().await.unwrap_or_default();
    if qh.is_active_at(Utc::now()) {
        let _ = state.db.defer_quiet_event(session_id, channel_id, protocol, sender_display, summary_text).await;
        let _ = state.db.record_automation_run(
            "inbound", source_id, &source_name, "deferred_quiet_hours",
            &format!("Deferred event from {} until quiet hours end ({})", sender_display, qh.end_hhmm),
            Some(session_id),
        ).await;
        return Err((StatusCode::OK, Json(json!({ "success": true, "status": "deferred_quiet_hours", "deferred": true }))));
    }

    let _ = state.db.record_automation_run(
        "inbound", source_id, &source_name, "dispatched",
        &format!("Dispatched event from {}", sender_display),
        Some(session_id),
    ).await;

    Ok(policy_rec.and_then(|p| p.custom_instructions))
}
