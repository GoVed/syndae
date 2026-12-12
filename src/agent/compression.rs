use crate::router::openai::{ChatMessageParam, ToolParam};
use serde_json::Value;

/// Conservative token estimator (chars / 3 or words * 4/3 + message boundary overhead)
pub fn estimate_tokens(text: &str) -> usize {
    if text.is_empty() {
        return 0;
    }
    let chars = text.chars().count();
    let words = text.split_whitespace().count();
    let est = (chars / 3).max((words * 4) / 3) + 4;
    est.max(1)
}

pub fn estimate_tools_tokens(tools: &[ToolParam]) -> usize {
    tools
        .iter()
        .map(|t| {
            let p_str = t.parameters.to_string();
            estimate_tokens(&t.name) + estimate_tokens(&t.description) + estimate_tokens(&p_str) + 16
        })
        .sum()
}

pub fn estimate_messages_tokens(messages: &[ChatMessageParam]) -> usize {
    messages
        .iter()
        .map(|m| {
            let mut est = estimate_tokens(&m.content);
            if let Some(imgs) = &m.images {
                est += imgs.len() * 500;
            }
            if let Some(tcs) = &m.tool_calls {
                for tc in tcs {
                    est += estimate_tokens(&tc.function.name)
                        + estimate_tokens(&tc.function.arguments)
                        + 8;
                }
            }
            est
        })
        .sum()
}

/// Recursively sanitizes JSON values to collapse massive base64 image strings or data URIs
fn sanitize_json_value(val: &mut Value) {
    match val {
        Value::Object(map) => {
            for (k, v) in map.iter_mut() {
                let k_lower = k.to_lowercase();
                if (k_lower.contains("base64") || k_lower == "data" || k_lower == "buffer")
                    && let Some(s) = v.as_str()
                        && s.len() > 100 {
                            *v = Value::String(format!(
                                "[binary base64 payload omitted: {} chars]",
                                s.len()
                            ));
                            continue;
                        }
                sanitize_json_value(v);
            }
        }
        Value::Array(arr) => {
            for item in arr.iter_mut() {
                sanitize_json_value(item);
            }
        }
        Value::String(s) => {
            if s.starts_with("data:image/") && s.contains(";base64,") && s.len() > 150 {
                *s = format!("[data-uri image omitted: {} chars]", s.len());
            }
        }
        _ => {}
    }
}

/// Strips giant binary base64 blobs and caps massive tool dumps to preserve model context
pub fn sanitize_message_content(content: &str, role: &str) -> String {
    if content.len() < 256 {
        return content.to_string();
    }

    // 1. If valid JSON (typical for tool outputs), collapse base64 fields
    if let Ok(mut val) = serde_json::from_str::<Value>(content) {
        sanitize_json_value(&mut val);
        let serialized = val.to_string();
        if role == "tool" && serialized.len() > 16384 {
            let prefix: String = serialized.chars().take(16384).collect();
            return format!(
                "{}\n\n[... Tool output truncated: showing first 16,384 of {} characters ...]",
                prefix,
                serialized.len()
            );
        }
        return serialized;
    }

    // 2. Cap raw text tool outputs at 16,384 chars
    if role == "tool" && content.len() > 16384 {
        let prefix: String = content.chars().take(16384).collect();
        return format!(
            "{}\n\n[... Tool output truncated: showing first 16,384 of {} characters ...]",
            prefix,
            content.len()
        );
    }

    content.to_string()
}

/// Auto-compresses message history only when total tokens exceed `max_prompt_budget`,
/// preserving the system prompt and as much verbatim conversation history as fits.
pub fn prepare_auto_compressed_messages(
    messages: Vec<ChatMessageParam>,
    max_prompt_budget: usize,
) -> Vec<ChatMessageParam> {
    if messages.is_empty() {
        return messages;
    }

    // 1. Sanitize all messages to eliminate base64 blobs and cap tool dumps
    let sanitized: Vec<ChatMessageParam> = messages
        .into_iter()
        .map(|mut m| {
            m.content = sanitize_message_content(&m.content, &m.role);
            m
        })
        .collect();

    // Separate system message(s) from conversation history
    let (system_messages, mut conv_messages): (Vec<_>, Vec<_>) =
        sanitized.into_iter().partition(|m| m.role == "system");

    let total_tokens =
        estimate_messages_tokens(&system_messages) + estimate_messages_tokens(&conv_messages);

    // Preserve full verbatim history whenever it fits within the token budget
    if total_tokens <= max_prompt_budget {
        let mut full = system_messages;
        full.extend(conv_messages);
        return full;
    }

    // Under token pressure, preserve a tight recent verbatim window and summarize older turns
    let keep_verbatim_count = 4.min(conv_messages.len());
    let split_idx = conv_messages.len().saturating_sub(keep_verbatim_count);

    let older_messages = conv_messages.drain(..split_idx).collect::<Vec<_>>();
    let mut recent_messages = conv_messages;

    // Deduplicate consecutive identical assistant responses in recent turns to prevent attractor loops
    let mut last_asst_prefix = String::new();
    for m in recent_messages.iter_mut() {
        if m.role == "assistant" {
            let prefix: String = m.content.chars().take(60).collect();
            if !prefix.is_empty() && prefix == last_asst_prefix {
                m.content = "[Acknowledged previous update]".to_string();
            } else {
                last_asst_prefix = prefix;
            }
        }
    }

    let mut result = system_messages;

    if !older_messages.is_empty() {
        // Compact older messages into a summary block
        let mut summary_lines = Vec::new();
        summary_lines.push("[Prior Conversation Context (Auto-Compressed Summary)]:".to_string());
        let mut seen_assistant_prefixes = std::collections::HashSet::new();

        // Limit auto-compressed summary to the most recent older turns to prevent runaway summary bloat
        let summary_candidates = if older_messages.len() > 30 {
            &older_messages[older_messages.len() - 30..]
        } else {
            &older_messages[..]
        };

        for msg in summary_candidates {
            let role_label = match msg.role.as_str() {
                "user" => "User",
                "assistant" => "Syndae",
                "tool" => msg.name.as_deref().unwrap_or("Tool Output"),
                r => r,
            };
            let cleaned = msg.content.replace('\n', " ").trim().to_string();
            let snippet = if cleaned.chars().count() > 240 {
                let truncated: String = cleaned.chars().take(240).collect();
                format!("{}...", truncated)
            } else {
                cleaned
            };
            if !snippet.is_empty() {
                if msg.role == "assistant" {
                    let prefix: String = snippet.chars().take(80).collect();
                    if seen_assistant_prefixes.contains(&prefix) {
                        summary_lines.push("- Syndae: [Repeated previous response]".to_string());
                        continue;
                    }
                    seen_assistant_prefixes.insert(prefix);
                }
                summary_lines.push(format!("- {}: {}", role_label, snippet));
            }
        }
        summary_lines.push("[End of prior context]".to_string());

        let summary_text = summary_lines.join("\n");
        if let Some(first_sys) = result.first_mut() {
            first_sys.content.push_str("\n\n");
            first_sys.content.push_str(&summary_text);
        } else {
            result.push(ChatMessageParam {
                role: "system".to_string(),
                content: summary_text,
                name: None,
                tool_call_id: None,
                tool_calls: None,
                images: None,
            });
        }
    }

    result.extend(recent_messages);

    // Progressive trim of recent turns if still over budget
    while estimate_messages_tokens(&result) > max_prompt_budget && result.len() > 2 {
        // Remove the oldest non-system message (index 1 when only 1 system message exists)
        result.remove(1);
    }

    // HARD INVARIANT: Guarantee prompt fits strictly within max_prompt_budget
    let mut guard = 0;
    while estimate_messages_tokens(&result) > max_prompt_budget && guard < 100 {
        guard += 1;
        let current_tokens = estimate_messages_tokens(&result);
        if current_tokens <= max_prompt_budget {
            break;
        }

        // Find the index of the message with the highest token count across all messages (including index 0 system)
        let candidate_idx = if result.len() > 1 {
            result
                .iter()
                .enumerate()
                .max_by_key(|(_, m)| m.content.len())
                .map(|(idx, _)| idx)
                .unwrap_or(0)
        } else {
            0
        };

        let excess_tokens = current_tokens.saturating_sub(max_prompt_budget) + 64;
        let cut_chars = excess_tokens * 3;
        let msg_len = result[candidate_idx].content.len();

        if msg_len > cut_chars + 120 {
            let keep_len = msg_len.saturating_sub(cut_chars);
            let truncated: String = result[candidate_idx].content.chars().take(keep_len).collect();
            result[candidate_idx].content = format!(
                "{}\n\n[... Truncated by Syndae Context Compressor to fit model window ...]",
                truncated
            );
        } else if result.len() > 2 && candidate_idx != 0 && candidate_idx < result.len() - 1 {
            result.remove(candidate_idx);
        } else {
            let keep_len = msg_len.saturating_sub(cut_chars).max(80);
            result[candidate_idx].content =
                result[candidate_idx].content.chars().take(keep_len).collect();
            if result[candidate_idx].content.len() <= 80 && result.len() > 2 && candidate_idx != 0 && candidate_idx < result.len() - 1 {
                result.remove(candidate_idx);
            }
        }
    }

    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_preserves_turns_within_budget_and_compresses_over_budget() {
        let mut msgs = vec![ChatMessageParam {
            role: "system".to_string(),
            content: "You are Syndae.".to_string(),
            name: None, tool_call_id: None, tool_calls: None, images: None,
        }];

        for i in 0..40 {
            let role = if i % 2 == 0 { "user" } else { "assistant" };
            let content = if role == "assistant" {
                "The automated system status report has been generated and filed in the workspace.".to_string()
            } else {
                format!("User message {}", i)
            };
            msgs.push(ChatMessageParam {
                role: role.to_string(), content, name: None, tool_call_id: None, tool_calls: None, images: None,
            });
        }

        // Within a large token budget, all 40 turns + system message are preserved verbatim
        let verbatim = prepare_auto_compressed_messages(msgs.clone(), 100_000);
        assert_eq!(verbatim.len(), 41);
        assert!(!verbatim.iter().any(|m| m.content.contains("[Prior Conversation Context (Auto-Compressed Summary)]")));

        // When exceeding token budget, older turns are summarized and recent duplicates collapsed
        let compressed = prepare_auto_compressed_messages(msgs, 500);
        assert!(compressed.iter().any(|m| m.content.contains("[Prior Conversation Context (Auto-Compressed Summary)]")));
        assert!(compressed.iter().any(|m| m.content == "[Acknowledged previous update]"));
        assert!(estimate_messages_tokens(&compressed) <= 500);
    }
}
