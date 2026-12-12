use super::compression::*;
use super::diagnosis::*;
use crate::router::openai::ChatMessageParam;

#[test]
fn test_estimate_tokens() {
    assert_eq!(estimate_tokens(""), 0);
    let t1 = estimate_tokens("Hello world");
    assert!(t1 >= 4);

    let long_text = "a".repeat(300);
    let t2 = estimate_tokens(&long_text);
    assert_eq!(t2, 104); // 300 / 3 + 4
}

#[test]
fn test_prepare_auto_compressed_messages_below_budget() {
    let msgs = vec![
        ChatMessageParam {
            role: "system".to_string(),
            content: "You are Syndae.".to_string(),
            name: None,
            tool_call_id: None,
            tool_calls: None,
            images: None,
        },
        ChatMessageParam {
            role: "user".to_string(),
            content: "Hi".to_string(),
            name: None,
            tool_call_id: None,
            tool_calls: None,
            images: None,
        },
    ];
    let res = prepare_auto_compressed_messages(msgs.clone(), 1000);
    assert_eq!(res.len(), 2);
    assert_eq!(res[0].content, "You are Syndae.");
    assert_eq!(res[1].content, "Hi");
}

#[test]
fn test_prepare_auto_compressed_messages_compresses_older_turns() {
    let mut msgs = vec![ChatMessageParam {
        role: "system".to_string(),
        content: "You are Syndae.".to_string(),
        name: None,
        tool_call_id: None,
        tool_calls: None,
        images: None,
    }];

    // Add 10 turns
    for i in 0..10 {
        msgs.push(ChatMessageParam {
            role: if i % 2 == 0 {
                "user".to_string()
            } else {
                "assistant".to_string()
            },
            content: format!("This is turn number {} with some details and information.", i),
            name: None,
            tool_call_id: None,
            tool_calls: None,
            images: None,
        });
    }

    // Budget that forces compression
    let res = prepare_auto_compressed_messages(msgs, 100);
    // Should have system instruction + summary block + last 4 turns (or trimmed to budget)
    assert!(res
        .iter()
        .any(|m| m.content.contains("[Prior Conversation Context (Auto-Compressed Summary)]")));
    // The last turn must be preserved
    assert_eq!(
        res.last().unwrap().content,
        "This is turn number 9 with some details and information."
    );
}

#[test]
fn test_sanitize_message_content_collapses_base64() {
    let giant_b64 = "A".repeat(50000);
    let json_content = format!(r#"{{"success":true,"filename":"sticker.webp","base64":"{}"}}"#, giant_b64);
    let sanitized = sanitize_message_content(&json_content, "tool");
    assert!(!sanitized.contains(&giant_b64));
    assert!(sanitized.contains("[binary base64 payload omitted: 50000 chars]"));
}

#[test]
fn test_prepare_auto_compressed_messages_strictly_enforces_budget_on_giant_tool_message() {
    let giant_output = "x".repeat(300000); // 300,000 characters
    let msgs = vec![
        ChatMessageParam {
            role: "system".to_string(),
            content: "You are Syndae.".to_string(),
            name: None,
            tool_call_id: None,
            tool_calls: None,
            images: None,
        },
        ChatMessageParam {
            role: "user".to_string(),
            content: "download a sticker".to_string(),
            name: None,
            tool_call_id: None,
            tool_calls: None,
            images: None,
        },
        ChatMessageParam {
            role: "tool".to_string(),
            content: giant_output,
            name: Some("fetch_media_asset".to_string()),
            tool_call_id: Some("call_1".to_string()),
            tool_calls: None,
            images: None,
        },
    ];

    let max_budget = 600;
    let res = prepare_auto_compressed_messages(msgs, max_budget);
    let final_tokens = estimate_messages_tokens(&res);
    assert!(
        final_tokens <= max_budget,
        "Final tokens {} must be <= max budget {}",
        final_tokens,
        max_budget
    );
}

#[test]
fn test_format_diagnosis_out_of_memory() {
    let log = "(EngineCore pid=263) ValueError: No available memory for the cache blocks. Try increasing `gpu_memory_utilization`";
    let diag = format_diagnosis_from_logs(
        "QuantTrio/Qwen3.5-9B-AWQ",
        65536,
        log,
        false,
        "exited (1)",
        "",
    );
    assert!(diag.contains("Graphics Memory (VRAM) Limit Exceeded"));
    assert!(diag.contains("<option>Re-deploy with 16k context window (Recommended)</option>"));
    assert!(diag.contains("<option>Switch to Cloud AI (Claude / Gemini)</option>"));

    let log2 = "ValueError: To serve at least one request with the model's max seq len (131072), 1.45 GiB KV cache is needed, which is larger than the available KV cache memory (0.2 GiB). Try increasing `gpu_memory_utilization` or decreasing `max_model_len`";
    let diag2 = format_diagnosis_from_logs(
        "QuantTrio/Qwen3.5-9B-AWQ",
        131072,
        log2,
        false,
        "exited (1)",
        "",
    );
    assert!(diag2.contains("Graphics Memory (VRAM) Limit Exceeded"));
}

#[test]
fn test_format_diagnosis_warming_up() {
    let log = "(EngineCore pid=263) Loading safetensors checkpoint shards: 60% Completed";
    let diag = format_diagnosis_from_logs(
        "QuantTrio/Qwen3.5-9B-AWQ",
        16384,
        log,
        true,
        "running",
        "",
    );
    assert!(diag.contains("AI Engine is Initializing"));
    assert!(diag.contains("<option>Wait 20 seconds and retry automatically</option>"));
}

#[test]
fn test_format_diagnosis_container_stopped() {
    let diag = format_diagnosis_from_logs(
        "QuantTrio/Qwen3.5-9B-AWQ",
        16384,
        "Fatal error",
        false,
        "exited (137)",
        "Fatal error",
    );
    assert!(diag.contains("Model Engine Stopped"));
    assert!(diag.contains("<option>Restart model container</option>"));
}

#[test]
fn test_format_diagnosis_repo_not_found() {
    let log = "OSError: Qwen/Qwen3.8-27B-Instruct-AWQ is not a valid model identifier listed on 'https://huggingface.co/models'";
    let diag = format_diagnosis_from_logs(
        "Qwen/Qwen3.8-27B-Instruct-AWQ",
        65536,
        log,
        false,
        "exited (1)",
        log,
    );
    assert!(diag.contains("Model Repository Not Found on Hugging Face"));
    assert!(diag.contains("QuantTrio/Qwen3.5-9B-AWQ"));
    assert!(diag.contains("<option>Deploy verified 9B model (QuantTrio/Qwen3.5-9B-AWQ)</option>"));
}

#[test]
fn test_format_diagnosis_invalid_choice() {
    let log = "vllm serve: error: argument --kv-cache-dtype: invalid choice: 'q4'";
    let diag = format_diagnosis_from_logs(
        "QuantTrio/Qwen3.5-9B-AWQ",
        16384,
        log,
        false,
        "exited (2)",
        log,
    );
    assert!(diag.contains("Invalid Engine Configuration Argument"));
    assert!(diag.contains("<option>Re-deploy with recommended engine defaults</option>"));
}

#[test]
fn test_format_diagnosis_unknown_architecture() {
    let log = "llama_model_load: error loading model: unknown model architecture: 'k2-horizon'";
    let diag = format_diagnosis_from_logs(
        "IFM/K2-Horizon-7B-GGUF",
        131072,
        log,
        false,
        "exited (1)",
        log,
    );
    assert!(diag.contains("Unsupported Model Architecture in llama.cpp"));
    assert!(diag.contains("Qwen 3.5 9B (128k Local GGUF)"));
}

#[test]
fn test_find_repetition_cutoff_detects_repeated_phrase() {
    use super::reasoning::{find_repetition_cutoff, arrest_repetition};

    let normal_text = "Hello there! How can I help you today? Let me know if you need anything.";
    assert_eq!(find_repetition_cutoff(normal_text), None);

    let repeated = "Let me try with the correct source language setting.\n\nLet me try with the correct source language setting.\n\nLet me try with the correct source language setting.\n\n";
    let cutoff = find_repetition_cutoff(repeated);
    assert!(cutoff.is_some());
    let cutoff_idx = cutoff.unwrap();
    let truncated = &repeated[..cutoff_idx];
    assert!(truncated.contains("Let me try with the correct source language setting."));
    assert_eq!(truncated.matches("Let me try with the correct source language setting.").count(), 1);

    let mut current = repeated.to_string();
    let mut accumulated = repeated.to_string();
    let arrested = arrest_repetition(&mut current, &mut accumulated);
    assert!(arrested);
    assert_eq!(current.matches("Let me try with the correct source language setting.").count(), 1);
    assert_eq!(accumulated.matches("Let me try with the correct source language setting.").count(), 1);
}

#[test]
fn test_arrest_response_repetition_and_options_sanitization() {
    use super::reasoning::arrest_response_repetition;
    use super::prompt::{sanitize_option_tags, strip_duplicate_options_blocks};

    // 1. Arrest response on terminal </title>
    let mut title_response = "Here is the plan.\n<title>Session Setup</title>".to_string();
    let mut acc = title_response.clone();
    assert!(arrest_response_repetition(&mut title_response, &mut acc));
    assert!(title_response.ends_with("</title>"));

    // 2. Discard output generated past terminal </title>
    let mut runaway_after_title = "Here is the plan.\n<title>Session Setup</title>\n\n<options><option>extra</option></options>".to_string();
    let mut acc = runaway_after_title.clone();
    assert!(arrest_response_repetition(&mut runaway_after_title, &mut acc));
    assert_eq!(runaway_after_title, "Here is the plan.\n<title>Session Setup</title>");
    assert_eq!(acc, "Here is the plan.\n<title>Session Setup</title>");

    // 3. Arrest duplicate <options> loop
    let mut looping_options = r#"Alex just asked, "whatssup!" — a classic casual opener!

<options>
<option>Translate and send: "Just checking in. What's new with you?"</option>
<option>Translate and send: "Hey! Just wanted to say hi."</option>
<option other="true">Other (specify custom reply)...</option>
</options>

<options>
<option>Translate and send: "Just checking in. What's new with you?"</option>"#.to_string();
    let mut acc_loop = looping_options.clone();
    assert!(arrest_response_repetition(&mut looping_options, &mut acc_loop));
    assert_eq!(looping_options.matches("<options>").count(), 1);
    assert!(looping_options.ends_with("</options>"));
    assert_eq!(acc_loop, looping_options);

    // 4. Test sanitizing duplicate options blocks preserves only the first container
    let multi_options = r#"Greeting text

<options>
<option>Choice 1</option>
<option>Choice 2</option>
</options>

<options>
<option>Choice 1</option>
<option>Choice 2</option>
</options>

<title>Conversation Title</title>"#;

    let stripped = strip_duplicate_options_blocks(multi_options);
    assert_eq!(stripped.matches("<options>").count(), 1);
    assert!(stripped.contains("<title>Conversation Title</title>"));

    let sanitized = sanitize_option_tags(multi_options);
    assert_eq!(sanitized.matches("<options>").count(), 1);
    assert!(sanitized.contains("<option>Choice 1</option>"));
    assert!(sanitized.contains("<title>Conversation Title</title>"));
}

#[test]
fn test_queue_priority_and_pruning_logic() {
    use std::collections::VecDeque;
    use chrono::{Utc, Duration};

    struct TestJob {
        id: &'static str,
        source: &'static str,
        session_id: &'static str,
        queued_at: chrono::DateTime<Utc>,
    }

    let now = Utc::now();
    let mut queue: VecDeque<TestJob> = VecDeque::new();

    // 1. Add background tool jobs
    queue.push_back(TestJob { id: "bg1", source: "tool_whatsapp", session_id: "s1", queued_at: now - Duration::seconds(400) });
    queue.push_back(TestJob { id: "bg2", source: "tool_whatsapp", session_id: "s1", queued_at: now - Duration::seconds(100) });

    // 2. Prune stale tool jobs (> 300s)
    queue.retain(|j| !(j.source.starts_with("tool_") && (now - j.queued_at).num_seconds() > 300));
    assert_eq!(queue.len(), 1);
    assert_eq!(queue[0].id, "bg2");

    // 3. Debounce: if >= 2 queued tool jobs for same session, reject 3rd
    queue.push_back(TestJob { id: "bg3", source: "tool_whatsapp", session_id: "s1", queued_at: now });
    let count_s1 = queue.iter().filter(|j| j.session_id == "s1" && j.source.starts_with("tool_")).count();
    assert_eq!(count_s1, 2);
    // 3rd trigger for s1 would be debounced
    let should_debounce = count_s1 >= 2;
    assert!(should_debounce);

    // 4. User priority insertion: user prompt must jump ahead of background tool jobs
    let user_job = TestJob { id: "user1", source: "user", session_id: "s1", queued_at: now };
    let insert_idx = queue.iter().position(|j| j.source != "user").unwrap_or(queue.len());
    assert_eq!(insert_idx, 0); // Jumps to index 0 ahead of bg2 and bg3!
    queue.insert(insert_idx, user_job);
    assert_eq!(queue[0].id, "user1");
    assert_eq!(queue[1].id, "bg2");
    assert_eq!(queue[2].id, "bg3");

    // Second user prompt inserts after user1 but before background jobs
    let user_job2 = TestJob { id: "user2", source: "user", session_id: "s2", queued_at: now };
    let insert_idx2 = queue.iter().position(|j| j.source != "user").unwrap_or(queue.len());
    assert_eq!(insert_idx2, 1);
    queue.insert(insert_idx2, user_job2);
    assert_eq!(queue[0].id, "user1");
    assert_eq!(queue[1].id, "user2");
    assert_eq!(queue[2].id, "bg2");
    assert_eq!(queue[3].id, "bg3");
}

#[test]
fn test_is_main_model_vision_capable_detection() {
    let mut cfg = crate::db::ModelConfigRecord {
        id: "test".to_string(),
        name: "Local llama.cpp (qwen-3-5-9b)".to_string(),
        provider: "docker_llamacpp".to_string(),
        base_url: Some("http://localhost:8080/v1".to_string()),
        api_key: None,
        model_id: "/models/Qwen3.5-9B-UD-Q4_K_XL.gguf".to_string(),
        context_length: 131072,
        is_active: true,
        created_at: "".to_string(),
        extra_flags_json: None,
    };
    assert!(super::tools::is_main_model_vision_capable(&cfg));

    cfg.model_id = "meta-llama/Llama-3.1-8B-Instruct".to_string();
    cfg.name = "Llama 3.1 8B".to_string();
    assert!(!super::tools::is_main_model_vision_capable(&cfg));

    cfg.provider = "anthropic".to_string();
    cfg.model_id = "claude-3-7-sonnet-20250219".to_string();
    assert!(super::tools::is_main_model_vision_capable(&cfg));
}

#[test]
fn test_extract_thought_and_response_strips_pseudo_function_calls() {
    let raw = "convert_text(\n  text: \"Good here, just checking in.\",\n  target_lang: \"es\"\n)\n\nI will send your reply now!\n\n<options>\n<option>Okay</option>\n</options>";
    let (resp, thought) = super::reasoning::extract_thought_and_response(raw, "");
    assert!(!resp.contains("convert_text("));
    assert!(resp.contains("I will send your reply now!"));
    assert!(thought.is_some());
    assert!(thought.unwrap().contains("convert_text("));
}

#[test]
fn test_extract_thought_and_response_antthinking_and_parameters() {
    let raw = "<antThinking>\n[Memory Grounding]\nChecking past messages\n</antThinking>\n\n<parameter name=\"target_lang\">english</parameter>\n\nHello operator!\n\n<options>\n<option>Option 1</option>\n</options>";
    let (resp, thought) = super::reasoning::extract_thought_and_response(raw, "");
    assert!(!resp.contains("<antThinking>"));
    assert!(!resp.contains("Memory Grounding"));
    assert!(!resp.contains("<parameter"));
    assert!(resp.contains("Hello operator!"));
    assert!(thought.is_some());
    assert!(thought.unwrap().contains("Memory Grounding"));
}

#[test]
fn test_extract_thought_and_response_preserves_conversational_prefixes() {
    let raw = "Let me try with the local file path:\n\nLooking at your photos, I found 3 files:\n- sunset.jpg\n- dog.jpg\n\n<options>\n<option>Option 1</option>\n</options>";
    let (resp, thought) = super::reasoning::extract_thought_and_response(raw, "");
    assert!(resp.contains("Let me try with the local file path:"));
    assert!(resp.contains("Looking at your photos"));
    assert!(resp.contains("- sunset.jpg"));
    assert!(thought.is_none());
}

#[test]
fn test_throttle_config_interval_progression() {
    let cfg = super::throttle::ToolThrottleConfig::default();
    assert_eq!(cfg.get_interval(0), std::time::Duration::from_millis(0));
    assert_eq!(cfg.get_interval(1), std::time::Duration::from_millis(1000));
    assert_eq!(cfg.get_interval(2), std::time::Duration::from_millis(2000));
    assert_eq!(cfg.get_interval(3), std::time::Duration::from_millis(4000));
    assert_eq!(cfg.get_interval(4), std::time::Duration::from_millis(16000));
    assert_eq!(cfg.get_interval(10), std::time::Duration::from_millis(16000));
}

#[test]
fn test_build_aggregated_prompt_single_item() {
    let item = super::throttle::InboundToolItem {
        turn_id: "t1".into(),
        session_id: "s1".into(),
        protocol: "generic".into(),
        event_type: "new_message".into(),
        sender_display: "Alice".into(),
        channel_desc: "Direct Chat".into(),
        received_time: "12:00".into(),
        message_text: "Hello".into(),
        reply_info: "".into(),
        mentions_info: "".into(),
        media_info: "".into(),
        raw_prompt: "RAW PROMPT".into(),
        images: None,
    };
    let (prompt, imgs) = super::throttle::build_aggregated_prompt(&[item], 8000, 3);
    assert_eq!(prompt, "RAW PROMPT");
    assert!(imgs.is_none());
}

#[test]
fn test_build_aggregated_prompt_multi_item_and_capping() {
    let items = vec![
        super::throttle::InboundToolItem {
            turn_id: "t1".into(),
            session_id: "s1".into(),
            protocol: "generic".into(),
            event_type: "new_message".into(),
            sender_display: "Alice".into(),
            channel_desc: "Direct Chat".into(),
            received_time: "12:00".into(),
            message_text: "First msg".into(),
            reply_info: "".into(),
            mentions_info: "".into(),
            media_info: "".into(),
            raw_prompt: "raw1".into(),
            images: Some(vec!["img1".into()]),
        },
        super::throttle::InboundToolItem {
            turn_id: "t2".into(),
            session_id: "s1".into(),
            protocol: "generic".into(),
            event_type: "new_message".into(),
            sender_display: "Alice".into(),
            channel_desc: "Direct Chat".into(),
            received_time: "12:01".into(),
            message_text: "Second msg".into(),
            reply_info: "".into(),
            mentions_info: "".into(),
            media_info: "".into(),
            raw_prompt: "raw2".into(),
            images: Some(vec!["img2".into(), "img3".into()]),
        },
        super::throttle::InboundToolItem {
            turn_id: "t3".into(),
            session_id: "s1".into(),
            protocol: "generic".into(),
            event_type: "new_message".into(),
            sender_display: "Alice".into(),
            channel_desc: "Direct Chat".into(),
            received_time: "12:02".into(),
            message_text: "Third msg".into(),
            reply_info: "".into(),
            mentions_info: "".into(),
            media_info: "".into(),
            raw_prompt: "raw3".into(),
            images: Some(vec!["img4".into()]),
        },
    ];

    let (prompt, imgs) = super::throttle::build_aggregated_prompt(&items, 8000, 2);
    assert!(prompt.contains("[AGGREGATED INCOMING TOOL EVENTS (3 updates received in burst)]"));
    assert!(prompt.contains("First msg"));
    assert!(prompt.contains("Second msg"));
    assert!(prompt.contains("Third msg"));
    let imgs = imgs.expect("images should be present");
    assert_eq!(imgs.len(), 2);
    assert_eq!(imgs, vec!["img3", "img4"]);
}

#[test]
fn test_build_aggregated_prompt_context_window_truncation() {
    let items = vec![
        super::throttle::InboundToolItem {
            turn_id: "t1".into(),
            session_id: "s1".into(),
            protocol: "generic".into(),
            event_type: "new_message".into(),
            sender_display: "Alice".into(),
            channel_desc: "Direct Chat".into(),
            received_time: "12:00".into(),
            message_text: "A".repeat(500),
            reply_info: "".into(),
            mentions_info: "".into(),
            media_info: "".into(),
            raw_prompt: "raw1".into(),
            images: None,
        },
        super::throttle::InboundToolItem {
            turn_id: "t2".into(),
            session_id: "s1".into(),
            protocol: "generic".into(),
            event_type: "new_message".into(),
            sender_display: "Alice".into(),
            channel_desc: "Direct Chat".into(),
            received_time: "12:01".into(),
            message_text: "Latest important update".into(),
            reply_info: "".into(),
            mentions_info: "".into(),
            media_info: "".into(),
            raw_prompt: "raw2".into(),
            images: None,
        },
    ];

    let (prompt, _) = super::throttle::build_aggregated_prompt(&items, 400, 3);
    assert!(prompt.contains("omitted to preserve LLM context window"));
    assert!(prompt.contains("Latest important update"));
}


