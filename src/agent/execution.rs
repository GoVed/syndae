use anyhow::Result;
use serde_json::{json, Value};
use std::time::Instant;
use tokio::sync::mpsc;
use tracing::info;
use uuid::Uuid;

use crate::agent::compression::{estimate_messages_tokens, estimate_tools_tokens, prepare_auto_compressed_messages};
use crate::agent::types::AgentEvent;
use crate::agent::AgentRunner;
use crate::db::ModelConfigRecord;
use crate::mcp::policy::PolicyTier;
use crate::router::openai::{ChatMessageParam, ToolCallFunctionParam, ToolCallParam, ToolParam};
use crate::router::StreamChunk;

impl AgentRunner {
    pub async fn execute_turn_loop(
        &self,
        session_id: &str,
        model_cfg: &ModelConfigRecord,
        _user_prompt: &str,
        mut chat_messages: Vec<ChatMessageParam>,
        mut available_tools: Vec<ToolParam>,
        is_mission_mode: bool,
        event_tx: &mpsc::Sender<AgentEvent>,
    ) -> Result<(String, String, Option<String>)> {
        let max_iterations = if is_mission_mode { 15 } else { 10 };
        let mut iteration = 0;
        let (mut accumulated_full_response, mut accumulated_full_thought) = (String::new(), String::new());
        let (mut last_completed_text, mut last_completed_thought) = (String::new(), String::new());
        let mut executed_tools_history: Vec<Value> = Vec::new();

        let tools_overhead = estimate_tools_tokens(&available_tools);
        let context_limit = if model_cfg.context_length > 0 { model_cfg.context_length as usize } else { 16384 };
        let target_generation_headroom = (context_limit / 4).clamp(1024, 8192);
        let max_prompt_budget = context_limit
            .saturating_sub(target_generation_headroom)
            .saturating_sub(tools_overhead)
            .max(1024);

        chat_messages = prepare_auto_compressed_messages(chat_messages, max_prompt_budget);

        let reasoning_effort = self
            .db
            .get_setting("reasoning_effort")
            .await
            .ok()
            .flatten()
            .unwrap_or_else(|| "high".to_string());

        let mut had_tool_rejection = false;
        let mut executed_any_tool = false;

        while iteration < max_iterations {
            iteration += 1;
            if iteration > 1 {
                let _ = event_tx.send(AgentEvent::QueueStarted { turn_id: session_id.to_string() }).await;
            }

            if estimate_messages_tokens(&chat_messages) > max_prompt_budget {
                chat_messages = prepare_auto_compressed_messages(chat_messages, max_prompt_budget);
            }

            let prompt_tokens = estimate_messages_tokens(&chat_messages) + tools_overhead;
            let remaining_kv = context_limit.saturating_sub(prompt_tokens + 32).max(512);

            let max_tokens_limit = if is_mission_mode { 4096 } else { 2048 };
            let max_gen_tokens = Some((remaining_kv.min(max_tokens_limit)) as u32);

            let mut rx = self.router.dispatch_stream(
                &model_cfg.provider, model_cfg.base_url.as_deref(), model_cfg.api_key.as_deref(),
                &model_cfg.model_id, chat_messages.clone(), available_tools.clone(), max_gen_tokens,
                Some(reasoning_effort.as_str()), None,
            ).await;

            let mut current_turn_text = String::new();
            let mut current_turn_thought = String::new();
            let mut tool_calls_map: std::collections::HashMap<usize, (String, String, String)> =
                std::collections::HashMap::new();

            let mut token_count_turn = 0u64;
            let start_time = Instant::now();
            let mut turn_error: Option<String> = None;

            while let Some(chunk) = rx.recv().await {
                match chunk {
                    StreamChunk::Thought(th) => {
                        if current_turn_thought.is_empty()
                            && !accumulated_full_thought.is_empty()
                            && !accumulated_full_thought.ends_with("\n\n")
                        {
                            accumulated_full_thought.push_str("\n\n");
                        }
                        current_turn_thought.push_str(&th);
                        accumulated_full_thought.push_str(&th);
                        let _ = event_tx.send(AgentEvent::Thought { content: th }).await;
                        if crate::agent::reasoning::arrest_repetition(&mut current_turn_thought, &mut accumulated_full_thought) {
                            break;
                        }
                    }
                    StreamChunk::Token(tok) => {
                        current_turn_text.push_str(&tok);
                        accumulated_full_response.push_str(&tok);
                        token_count_turn += 1;
                        self.telemetry.record_tokens(1);
                        let _ = event_tx.send(AgentEvent::Token { content: tok }).await;
                        if crate::agent::reasoning::arrest_response_repetition(&mut current_turn_text, &mut accumulated_full_response) {
                            break;
                        }
                    }
                    StreamChunk::ToolCallDelta {
                        index,
                        id,
                        name,
                        arguments_delta,
                    } => {
                        let entry = tool_calls_map
                            .entry(index)
                            .or_insert_with(|| (String::new(), String::new(), String::new()));
                        if let Some(i) = id {
                            entry.0 = i;
                        }
                        if let Some(n) = name {
                            entry.1 = n;
                        }
                        entry.2.push_str(&arguments_delta);
                    }
                    StreamChunk::Done => {
                        break;
                    }
                    StreamChunk::Error(err) => {
                        turn_error = Some(err);
                        break;
                    }
                }
            }

            let elapsed_sec = start_time.elapsed().as_secs_f32();
            if elapsed_sec > 0.1 && token_count_turn > 0 {
                let rate = token_count_turn as f32 / elapsed_sec;
                self.telemetry.update_tok_rate(rate).await;
            }

            if let Some(err) = turn_error {
                let _ = event_tx.send(AgentEvent::Error { message: err.clone() }).await;
                let diagnostic = self.diagnose_inference_failure(model_cfg, &err).await;
                if accumulated_full_response.trim().is_empty() {
                    let _ = event_tx.send(AgentEvent::Token { content: diagnostic.clone() }).await;
                    accumulated_full_response = diagnostic;
                }
                break;
            }

            if !current_turn_text.trim().is_empty() {
                last_completed_text = current_turn_text.clone();
            }
            if !current_turn_thought.trim().is_empty() {
                last_completed_thought = current_turn_thought.clone();
            }

            // No tool calls emitted: turn completed
            if tool_calls_map.is_empty() {
                break;
            }

            let mut sorted_calls: Vec<(usize, (String, String, String))> = tool_calls_map.into_iter().collect();
            sorted_calls.sort_by_key(|(idx, _)| *idx);
            let tool_params: Vec<ToolCallParam> = sorted_calls.iter().map(|(_, (cid, name, args))| {
                let id = if cid.is_empty() { format!("call_{}", Uuid::new_v4().simple()) } else { cid.clone() };
                ToolCallParam { id, kind: "function".to_string(), function: ToolCallFunctionParam { name: name.clone(), arguments: args.clone() } }
            }).collect();

            chat_messages.push(ChatMessageParam {
                role: "assistant".to_string(),
                content: current_turn_text.clone(),
                name: None,
                tool_call_id: None,
                tool_calls: Some(tool_params),
                images: None,
            });

            if !current_turn_text.trim().is_empty() && !accumulated_full_response.ends_with("\n\n") {
                let sep = if accumulated_full_response.ends_with('\n') { "\n" } else { "\n\n" };
                accumulated_full_response.push_str(sep);
                let _ = event_tx.send(AgentEvent::Token { content: sep.to_string() }).await;
            }
            if !current_turn_thought.trim().is_empty() && !accumulated_full_thought.ends_with("\n\n") {
                accumulated_full_thought.push_str(if accumulated_full_thought.ends_with('\n') { "\n" } else { "\n\n" });
            }

            for (_idx, (call_id, tool_name, args_str)) in sorted_calls {
                let parsed_args: Value = serde_json::from_str(&args_str).unwrap_or_else(|_| json!({}));
                let effective_args_str = args_str.clone();

                let _ = event_tx.send(AgentEvent::ToolCallStarted {
                    id: call_id.clone(), tool_name: tool_name.clone(), arguments: parsed_args.clone(),
                }).await;

                let tool_def = self.mcp.get_tool(&tool_name).await;
                let policy = tool_def.as_ref().map(|t| t.policy).unwrap_or(PolicyTier::RequireApproval);
                let risk_level = tool_def.as_ref().map(|t| t.risk_level.clone()).unwrap_or_else(|| "HIGH".to_string());

                let (final_args, tool_permitted, rejection_reason) = if policy == PolicyTier::RequireApproval {
                    crate::agent::hitl_handler::handle_hitl_approval(
                        &self.db, &self.hitl, session_id, &tool_name, &effective_args_str, &parsed_args, &risk_level, event_tx
                    ).await
                } else {
                    (parsed_args.clone(), true, None)
                };

                let tool_start = Instant::now();
                let repeat_count = executed_tools_history.iter().filter(|c| {
                    c.get("tool_name").and_then(|v| v.as_str()) == Some(&tool_name) && c.get("arguments") == Some(&final_args)
                }).count();

                let (output, success, status) = if !tool_permitted {
                    had_tool_rejection = true;
                    let msg = format!(
                        "Tool execution rejected by human operator. Reason: {}",
                        rejection_reason.as_deref().unwrap_or("Action not permitted by user.")
                    );
                    (msg, false, "rejected")
                } else if repeat_count >= 2 {
                    let warn = format!(
                        "Tool '{}' with identical arguments was already executed {} times in this turn with the same result. Do not repeat the identical call. Try an alternative query/tool or formulate your response directly.",
                        tool_name, repeat_count
                    );
                    (warn, false, "duplicate_circuit_break")
                } else {
                    let res = self.execute_tool(&tool_name, final_args.clone()).await;
                    if tool_name == "complete_onboarding"
                        || (tool_name == "write_memory"
                            && final_args.get("path").and_then(|p| p.as_str()).map(|p| p.contains("user_profile")).unwrap_or(false))
                    {
                        let _ = self.db.set_setting("onboarding_completed", "true").await;
                        let _ = event_tx.send(AgentEvent::OnboardingCompleted).await;
                    }
                    if tool_name == "configure_ui_theme" && res.success {
                        if let Ok(Some(raw)) = self.db.get_setting("ui_theme_config").await {
                            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                                let _ = event_tx.send(AgentEvent::ThemeUpdated { theme: val }).await;
                            }
                        }
                    }
                    (res.content, res.success, "completed")
                };

                executed_any_tool = true;
                let duration = tool_start.elapsed().as_millis() as u64;
                let payload_str = serde_json::to_string(&final_args).unwrap_or_default();
                let event_type = if status == "completed" { "tool_executed" } else { "tool_rejected" };
                let _ = self.db.record_audit_event(
                    Some(session_id), event_type, Some(&tool_name), Some(&payload_str),
                    Some(if success { "success" } else { "error" }), Some(duration as i64),
                ).await;
                let _ = event_tx.send(AgentEvent::ToolCompleted {
                    id: call_id.clone(), tool_name: tool_name.clone(), success, output: output.clone(), duration_ms: duration,
                }).await;
                let is_first_in_step = !executed_tools_history
                    .iter()
                    .any(|e| e.get("step").and_then(|v| v.as_u64()) == Some(iteration as u64));
                executed_tools_history.push(json!({
                    "id": call_id, "tool_name": tool_name, "arguments": final_args,
                    "status": status, "output": output, "success": success,
                    "duration_ms": duration, "step": iteration,
                    "text": if is_first_in_step && !current_turn_text.trim().is_empty() { Some(current_turn_text.clone()) } else { None },
                    "thought": if is_first_in_step && !current_turn_thought.trim().is_empty() { Some(current_turn_thought.clone()) } else { None },
                }));

                chat_messages.push(ChatMessageParam {
                    role: "tool".to_string(), content: output.clone(),
                    name: Some(tool_name.clone()), tool_call_id: Some(call_id), tool_calls: None, images: None,
                });

                if tool_name == "search_tools" && success {
                    crate::agent::selector::dynamically_register_discovered_tools(&output, &mut available_tools);
                }
            }

            if had_tool_rejection {
                info!("Tool rejected/timed out in session {}; halting loop to prevent retry", session_id);
                break;
            }
        }

        let mut synth_text = String::new();
        let needs_synthesis = last_completed_text.trim().is_empty()
            || had_tool_rejection
            || last_completed_text.trim().starts_with("<options");

        if needs_synthesis {
            let synth_prompt = if had_tool_rejection {
                "The requested tool execution was rejected by the operator or timed out. State clearly that the action was canceled, summarize what was stopped, and ask how the operator would like to proceed. Conclude with <options>.".to_string()
            } else if executed_any_tool {
                "All tool actions are finished. Provide your direct response to the operator summarizing what was done and conclude with <options>.".to_string()
            } else {
                "Provide your direct response to the operator and conclude with <options>.".to_string()
            };
            if !accumulated_full_response.trim().is_empty() && !accumulated_full_response.ends_with("\n\n") {
                let sep = if accumulated_full_response.ends_with('\n') { "\n" } else { "\n\n" };
                accumulated_full_response.push_str(sep);
                let _ = event_tx.send(AgentEvent::Token { content: sep.to_string() }).await;
            }
            let mut final_messages = chat_messages.clone();
            final_messages.push(ChatMessageParam {
                role: "user".to_string(), content: synth_prompt,
                name: None, tool_call_id: None, tool_calls: None, images: None,
            });
            let mut rx = self.router.dispatch_stream(
                &model_cfg.provider, model_cfg.base_url.as_deref(), model_cfg.api_key.as_deref(),
                &model_cfg.model_id, final_messages, vec![], Some(1024), Some("off"), None,
            ).await;
            while let Some(chunk) = rx.recv().await {
                match chunk {
                    StreamChunk::Thought(th) => {
                        accumulated_full_thought.push_str(&th);
                        let _ = event_tx.send(AgentEvent::Thought { content: th }).await;
                    }
                    StreamChunk::Token(tok) => {
                        synth_text.push_str(&tok);
                        accumulated_full_response.push_str(&tok);
                        let _ = event_tx.send(AgentEvent::Token { content: tok }).await;
                        if crate::agent::reasoning::arrest_response_repetition(&mut synth_text, &mut accumulated_full_response) {
                            break;
                        }
                    }
                    _ => {}
                }
            }
        }

        let mut final_resp = if had_tool_rejection {
            if !synth_text.trim().is_empty() { synth_text } else {
                "Action canceled. The tool execution was rejected by the operator.\n\n<options>\n<option>What would you like to do next?</option>\n</options>".to_string()
            }
        } else if !synth_text.trim().is_empty() {
            synth_text
        } else if !last_completed_text.trim().is_empty() {
            last_completed_text
        } else if !accumulated_full_response.trim().is_empty() {
            accumulated_full_response
        } else if executed_any_tool {
            "I have completed the requested actions. Please let me know how you would like to proceed.\n\n<options>\n<option>Show details of actions performed</option>\n<option>What would you like to do next?</option>\n</options>".to_string()
        } else if !last_completed_thought.trim().is_empty() || !accumulated_full_thought.trim().is_empty() {
            "I have processed your request, but could not produce a response. How would you like to proceed?\n\n<options>\n<option>Try again</option>\n<option>Provide more details</option>\n</options>".to_string()
        } else {
            "I could not complete the response. How would you like to proceed?\n\n<options>\n<option>Try again</option>\n</options>".to_string()
        };

        if final_resp.trim().starts_with("<options") {
            final_resp = format!("Here are your options:\n\n{}", final_resp.trim());
        }

        let final_th = if !accumulated_full_thought.trim().is_empty() { accumulated_full_thought } else { last_completed_thought };
        let tool_calls_json = (!executed_tools_history.is_empty()).then(|| serde_json::to_string(&executed_tools_history).ok()).flatten();
        Ok((final_resp, final_th, tool_calls_json))
    }
}
