use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::json;
use tokio::sync::{broadcast, mpsc, Mutex};
use tracing::info;

use crate::agent::queue::TurnQueue;
use crate::agent::AgentEvent;

#[derive(Debug, Clone)]
pub struct ToolThrottleConfig {
    pub enabled: bool,
    pub intervals_ms: Vec<u64>,
    pub max_interval_ms: u64,
    pub idle_reset_ms: u64,
    pub max_aggregated_chars: usize,
    pub max_aggregated_images: usize,
}

impl Default for ToolThrottleConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            intervals_ms: vec![1000, 2000, 4000, 16000],
            max_interval_ms: 16000,
            idle_reset_ms: 60000,
            max_aggregated_chars: 12000,
            max_aggregated_images: 3,
        }
    }
}

impl ToolThrottleConfig {
    pub fn get_interval(&self, burst_count: usize) -> Duration {
        if !self.enabled || burst_count == 0 {
            return Duration::from_millis(0);
        }
        let idx = burst_count.saturating_sub(1);
        let ms = self
            .intervals_ms
            .get(idx)
            .copied()
            .unwrap_or(self.max_interval_ms)
            .min(self.max_interval_ms);
        Duration::from_millis(ms)
    }
}

#[derive(Debug, Clone)]
pub struct InboundToolItem {
    pub turn_id: String,
    pub session_id: String,
    pub protocol: String,
    pub event_type: String,
    pub sender_display: String,
    pub channel_desc: String,
    pub received_time: String,
    pub message_text: String,
    pub reply_info: String,
    pub mentions_info: String,
    pub media_info: String,
    pub raw_prompt: String,
    pub images: Option<Vec<String>>,
}

pub fn build_aggregated_prompt(
    items: &[InboundToolItem],
    max_chars: usize,
    max_images: usize,
) -> (String, Option<Vec<String>>) {
    if items.is_empty() {
        return (String::new(), None);
    }
    if items.len() == 1 {
        let item = &items[0];
        let imgs = item.images.as_ref().map(|v| {
            if v.len() > max_images {
                v[v.len() - max_images..].to_vec()
            } else {
                v.clone()
            }
        });
        return (item.raw_prompt.clone(), imgs.filter(|v| !v.is_empty()));
    }

    let total = items.len();
    let header = format!(
        "[AGGREGATED INCOMING TOOL EVENTS ({} updates received in burst)]\n",
        total
    );

    let mut entries: Vec<String> = Vec::with_capacity(total);
    for (idx, item) in items.iter().enumerate() {
        let proto = item.protocol.to_uppercase();
        let body_text = if !item.message_text.is_empty() {
            format!("\"{}\"", item.message_text)
        } else {
            format!("[{}] {}", item.event_type, item.raw_prompt)
        };
        let block = format!(
            "--- [Event {}/{}: {} | {}] ---\nSender: {}\nChannel: {}{}{}{}\nMessage: {}",
            idx + 1,
            total,
            proto,
            item.received_time,
            item.sender_display,
            item.channel_desc,
            item.reply_info,
            item.mentions_info,
            item.media_info,
            body_text
        );
        entries.push(block);
    }

    let mut kept_rev: Vec<String> = Vec::new();
    let mut used_chars = header.len();
    let mut omitted = 0usize;

    for entry in entries.into_iter().rev() {
        let entry_len = entry.len() + 2;
        if kept_rev.is_empty() || used_chars + entry_len <= max_chars {
            used_chars += entry_len;
            kept_rev.push(entry);
        } else {
            omitted += 1;
        }
    }
    kept_rev.reverse();

    let mut prompt = header;
    if omitted > 0 {
        prompt.push_str(&format!(
            "[Notice: {} earlier rapid message(s) omitted to preserve LLM context window]\n\n",
            omitted
        ));
    }
    prompt.push_str(&kept_rev.join("\n\n"));

    let mut all_images: Vec<String> = Vec::new();
    for item in items {
        if let Some(imgs) = &item.images {
            all_images.extend(imgs.iter().cloned());
        }
    }
    let final_images = if all_images.is_empty() || max_images == 0 {
        None
    } else if all_images.len() > max_images {
        Some(all_images[all_images.len() - max_images..].to_vec())
    } else {
        Some(all_images)
    };

    (prompt, final_images)
}

struct SessionBuffer {
    burst_count: usize,
    last_event: Instant,
    pending_items: Vec<InboundToolItem>,
    target_mode: String,
    timer_active: bool,
}

pub struct InboundThrottle {
    config: ToolThrottleConfig,
    turn_queue: Arc<TurnQueue>,
    ws_broadcast: broadcast::Sender<String>,
    buffers: Mutex<HashMap<String, SessionBuffer>>,
}

impl InboundThrottle {
    pub fn new(
        config: ToolThrottleConfig,
        turn_queue: Arc<TurnQueue>,
        ws_broadcast: broadcast::Sender<String>,
    ) -> Arc<Self> {
        Arc::new(Self {
            config,
            turn_queue,
            ws_broadcast,
            buffers: Mutex::new(HashMap::new()),
        })
    }

    pub async fn submit_inbound_event(
        self: &Arc<Self>,
        item: InboundToolItem,
        target_mode: &str,
    ) -> (String, usize, bool, &'static str) {
        let session_id = item.session_id.clone();
        let now = Instant::now();
        let idle_reset = Duration::from_millis(self.config.idle_reset_ms);

        let mut buffers = self.buffers.lock().await;
        let entry = buffers.entry(session_id.clone()).or_insert_with(|| SessionBuffer {
            burst_count: 0,
            last_event: now,
            pending_items: Vec::new(),
            target_mode: target_mode.to_string(),
            timer_active: false,
        });

        if now.duration_since(entry.last_event) > idle_reset && entry.pending_items.is_empty() {
            entry.burst_count = 0;
        }
        entry.last_event = now;
        entry.target_mode = target_mode.to_string();

        let delay = self.config.get_interval(entry.burst_count);
        entry.burst_count += 1;

        if delay.is_zero() && entry.pending_items.is_empty() {
            let burst = entry.burst_count;
            drop(buffers);
            let source = format!("tool_{}", item.protocol.to_lowercase());
            let (tx, rx) = mpsc::channel::<AgentEvent>(128);
            self.spawn_ws_forwarder(session_id.clone(), rx);
            let (turn_id, position, is_immediate) = self
                .turn_queue
                .submit_turn_with_images(
                    &session_id,
                    &item.raw_prompt,
                    target_mode,
                    &source,
                    item.images,
                    tx,
                )
                .await;
            info!(
                "Inbound tool request for session {} dispatched instantaneously (burst {})",
                session_id, burst
            );
            return (turn_id, position, is_immediate, "dispatched");
        }

        let turn_id = item.turn_id.clone();
        entry.pending_items.push(item);
        let start_timer = !entry.timer_active;
        if start_timer {
            entry.timer_active = true;
            info!(
                "Inbound tool request for session {} buffered (interval {}s, burst {}); starting aggregation timer",
                session_id,
                delay.as_secs(),
                entry.burst_count
            );
        }
        drop(buffers);

        if start_timer {
            let this = Arc::clone(self);
            let sid = session_id.clone();
            tokio::spawn(async move {
                tokio::time::sleep(delay).await;
                this.flush_session(&sid).await;
            });
        }

        (turn_id, 0, false, "aggregated")
    }

    async fn flush_session(self: &Arc<Self>, session_id: &str) {
        let (items, mode) = {
            let mut buffers = self.buffers.lock().await;
            let Some(buf) = buffers.get_mut(session_id) else {
                return;
            };
            buf.timer_active = false;
            let items = std::mem::take(&mut buf.pending_items);
            (items, buf.target_mode.clone())
        };

        if items.is_empty() {
            return;
        }

        info!(
            "Flushing aggregated tool batch: {} requests consolidated into single turn for session {}",
            items.len(),
            session_id
        );

        let protocol = items[0].protocol.to_lowercase();
        let source = format!("tool_{}", protocol);
        let (prompt, images) = build_aggregated_prompt(
            &items,
            self.config.max_aggregated_chars,
            self.config.max_aggregated_images,
        );

        let (tx, rx) = mpsc::channel::<AgentEvent>(128);
        self.spawn_ws_forwarder(session_id.to_string(), rx);
        let _ = self
            .turn_queue
            .submit_turn_with_images(session_id, &prompt, &mode, &source, images, tx)
            .await;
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
