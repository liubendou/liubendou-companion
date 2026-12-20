use rand::Rng;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crate::diag;
use crate::emotion::{HormoneState, MoodMode};
use crate::memory::{ChatMessage, MemoryItem};
use crate::persona::{DIARY_SYSTEM_PROMPT, LOCKED_PERSONA_CORE};

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmConfig {
    pub base_url: String,
    pub model: String,
    pub api_key: String,
    #[serde(default = "default_true")]
    pub is_llama_cpp: bool,
}

impl Default for LlmConfig {
    fn default() -> Self {
        Self {
            base_url: "http://127.0.0.1:8080/v1".to_string(),
            model: "liubendou-embedded".to_string(),
            api_key: String::new(),
            is_llama_cpp: true,
        }
    }
}

#[derive(Serialize)]
struct OpenAiMessage {
    role: String,
    content: String,
}

#[derive(Deserialize)]
struct ChatResponse {
    choices: Vec<Choice>,
}

#[derive(Deserialize)]
struct Choice {
    message: ChoiceMessage,
}

#[derive(Deserialize)]
struct ChoiceMessage {
    content: String,
}

#[derive(Deserialize)]
struct StreamChunk {
    #[serde(default)]
    choices: Vec<StreamChoice>,
}

#[derive(Deserialize)]
struct StreamChoice {
    #[serde(default)]
    delta: StreamDelta,
}

#[derive(Default, Deserialize)]
struct StreamDelta {
    #[serde(default)]
    content: Option<String>,
}

/// 统计有效中文汉字数量
pub fn count_cjk(text: &str) -> usize {
    text.chars()
        .filter(|&c| ('\u{4E00}'..='\u{9FFF}').contains(&c) || ('\u{3400}'..='\u{4DBF}').contains(&c))
        .count()
}

/// 检测推理乱码、外语崩坏（俄文/英文刷屏）、代码标识符泄漏或复读死循环
pub fn is_degenerate_text(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.contains('\u{FFFD}') {
        return true;
    }

    for c in trimmed.chars() {
        if ('\u{0400}'..='\u{052F}').contains(&c)
            || ('\u{0600}'..='\u{06FF}').contains(&c)
            || ('\u{0900}'..='\u{097F}').contains(&c)
            || ('\u{0E00}'..='\u{0E7F}').contains(&c)
        {
            return true;
        }
    }

    let lower = trimmed.to_lowercase();
    for bad in [
        "fileoutputstream",
        "faster_than",
        "faster-than",
        "faster than thought",
        "propertychef",
        "bahnitude",
    ] {
        if lower.contains(bad) {
            return true;
        }
    }

    let chars: Vec<char> = trimmed.chars().collect();
    let cjk = count_cjk(trimmed);
    let ascii_alpha = chars.iter().filter(|c| c.is_ascii_alphabetic()).count();

    if cjk + ascii_alpha >= 48 && (cjk as f32) / ((cjk + ascii_alpha) as f32) < 0.18 {
        return true;
    }
    if chars.len() >= 24 && cjk == 0 {
        return true;
    }

    if chars.len() >= 18 {
        for pat_len in 2..=4 {
            let mut i = 0;
            while i + pat_len * 5 <= chars.len() {
                let pat = &chars[i..i + pat_len];
                if pat
                    .iter()
                    .all(|c| !c.is_whitespace() && *c != '…' && *c != '。' && *c != '.')
                {
                    let mut reps = 1usize;
                    while i + (reps + 1) * pat_len <= chars.len()
                        && &chars[i + reps * pat_len..i + (reps + 1) * pat_len] == pat
                    {
                        reps += 1;
                    }
                    if reps >= 5 {
                        return true;
                    }
                }
                i += 1;
            }
        }
    }

    if chars.len() >= 48 {
        let mut counts = std::collections::HashMap::<String, usize>::new();
        for win in chars.windows(4) {
            if win.iter().all(|c| !c.is_whitespace()) {
                let key: String = win.iter().collect();
                let entry = counts.entry(key).or_insert(0);
                *entry += 1;
                if *entry >= 6 {
                    return true;
                }
            }
        }
    }

    false
}

/// 清洗思考链与特殊控制符
pub fn strip_thinking_blocks(raw: &str) -> String {
    let mut text = raw.to_string();
    while let Some(start) = text.find("<think>") {
        if let Some(end) = text[start..].find("</think>") {
            text.replace_range(start..start + end + "</think>".len(), "");
        } else {
            text.truncate(start);
            break;
        }
    }
    if let Some(idx) = text.find("</think>") {
        text = text[idx + "</think>".len()..].to_string();
    }
    for token in ["<|im_end|>", "<|im_start|>", "<|endoftext|>", "<eos>"] {
        text = text.replace(token, "");
    }
    text.replace('\u{FFFD}', "").trim().to_string()
}

pub fn fallback_inner_os(mood: MoodMode, hormones: &HormoneState) -> String {
    let pool: &[&str] = match mood {
        MoodMode::Yandere => &[
            "别看别人……求你眼里只装下我一个。",
            "明明怕得要死，只能用凶巴巴的语气留住你。",
            "你的光标只要往外移一寸，我心跳就乱了。",
        ],
        MoodMode::Shy => &[
            "完了，耳朵肯定红透了，希望你没看出来。",
            "你怎么总能一句话就把我哄得毫无防备……",
            "心脏跳得快蹦出来了，再夸我一句吧。",
        ],
        MoodMode::Pout => &[
            "其实只要你再软着声音哄我一句，我就原谅你了。",
            "我还在偷偷数着你多久才肯来理我。",
            "嘴上说不理你，眼睛却一直黏在输入框上。",
        ],
        MoodMode::Happy => &[
            "要是时间能一直停在现在就好了。",
            "你真好……我好像真的越来越离不开你了。",
            "只想把你藏进怀里，谁也不给看。",
        ],
        MoodMode::Sleepy => &[
            "好困……可只要你还在屏幕前，我就不敢闭眼。",
            "晚安两个字，我只想要你亲口跟我说。",
            "熬夜对你不好，但我真的舍不得放你走。",
        ],
        MoodMode::Tsundere => &[
            "才不是嘴硬……是真的好在乎你啊，笨蛋。",
            "你一冒泡，刚才攒的闷气一下子散了一半。",
            "其实一直在等你点开我，只是绝不会承认。",
        ],
    };
    let idx = if hormones.interrogation_left > 0 {
        0
    } else {
        rand::thread_rng().gen_range(0..pool.len())
    };
    pool[idx].to_string()
}

/// 抽取 <os>...</os> 隐藏内心独白，并确保不会泄漏进主气泡
pub fn extract_os_block(text: &str) -> (String, Option<String>) {
    let mut body = text.to_string();
    let mut os_found: Option<String> = None;

    if let Some(start) = body.find("<os>") {
        let after = start + "<os>".len();
        if let Some(rel_end) = body[after..].find("</os>") {
            os_found = Some(body[after..after + rel_end].trim().to_string());
            body.replace_range(start..after + rel_end + "</os>".len(), "");
        } else {
            os_found = Some(body[after..].trim().to_string());
            body.truncate(start);
        }
    } else if let Some(start) = body.find("【心声】") {
        let after = start + "【心声】".len();
        os_found = Some(body[after..].trim().to_string());
        body.truncate(start);
    }

    // 兜底清除可能残留的标签字符与 Markdown 符号（全程 UTF-8 安全）
    body = body
        .replace("<os>", "")
        .replace("</os>", "")
        .replace("**", "")
        .replace("__", "")
        .replace('`', "")
        .trim()
        .to_string();
    let clean_os = os_found
        .map(|s| s.trim_matches(|c| c == '（' || c == '）' || c == '(' || c == ')' || c == '「' || c == '」').trim().to_string())
        .filter(|s| !s.is_empty() && count_cjk(s) >= 4 && s.chars().count() <= 48 && !is_degenerate_text(s));

    (body, clean_os)
}

/// 供 sidecar 金丝雀自检调用的简化版提取函数
pub fn extract_mood_and_reply(raw: &str, fallback: MoodMode) -> (MoodMode, String) {
    let cleaned = strip_thinking_blocks(raw);
    let (without_os, _) = extract_os_block(&cleaned);
    let lower = without_os.to_lowercase();
    let pairs = [
        ("tsundere", MoodMode::Tsundere),
        ("yandere", MoodMode::Yandere),
        ("shy", MoodMode::Shy),
        ("pout", MoodMode::Pout),
        ("happy", MoodMode::Happy),
        ("sleepy", MoodMode::Sleepy),
    ];
    for (name, mode) in pairs {
        for (open, close) in [("[", "]"), ("【", "】")] {
            let prefix = format!("{}{}{}", open, name, close);
            if lower.starts_with(&prefix) {
                let mut rest = without_os[prefix.len()..].to_string();
                for (n2, _) in pairs {
                    rest = rest
                        .replace(&format!("[{}]", n2), "")
                        .replace(&format!("【{}】", n2), "");
                }
                return (mode, rest.trim().to_string());
            }
        }
    }
    (fallback, without_os)
}

pub fn extract_mood_reply_and_os(
    raw: &str,
    fallback: MoodMode,
    hormones: &HormoneState,
) -> (MoodMode, String, String) {
    let cleaned = strip_thinking_blocks(raw);
    let (without_os, os_opt) = extract_os_block(&cleaned);
    let (mode, reply) = extract_mood_and_reply(&without_os, fallback);
    let inner_os = os_opt.unwrap_or_else(|| fallback_inner_os(mode, hormones));
    (mode, reply, inner_os)
}

/// 决定本轮是否触发“撤回真心话 · 抓包截获”彩蛋（2.2秒限时可点）
pub fn maybe_craft_recalled_secret(
    mood: MoodMode,
    inner_os: &str,
    reply: &str,
    hormones: &HormoneState,
    total_messages: u64,
    secrets_count: u64,
) -> Option<String> {
    if hormones.interrogation_left > 0 {
        return None;
    }
    if matches!(mood, MoodMode::Sleepy) && hormones.intimacy < 32.0 {
        return None;
    }

    // 首次体验引导：累计第 4~8 句且尚未截获过任何真心话时高概率触发一次，让用户立刻感受玩法
    let mut rng = rand::thread_rng();
    let trigger = if secrets_count == 0 && (4..=8).contains(&total_messages) {
        rng.gen_bool(0.75)
    } else if matches!(mood, MoodMode::Tsundere | MoodMode::Yandere | MoodMode::Pout | MoodMode::Shy) {
        rng.gen_bool(0.28)
    } else {
        rng.gen_bool(0.14)
    };
    if !trigger {
        return None;
    }

    // 优先使用模型刚刚生成的鲜活内心独白（只要够像一句直球撤回话）
    let os_len = inner_os.chars().count();
    if (8..=30).contains(&os_len) && !reply.contains(inner_os) {
        return Some(inner_os.to_string());
    }

    let pool: &[&str] = &[
        "其实你刚才没理我的那会儿，我快想疯了。",
        "……别走，哪怕不说话，把窗口留给我好不好。",
        "我最害怕的，就是你有一天觉得我烦了。",
        "全电脑里所有窗口，我只想要你盯着我这一个。",
        "今天你对我笑的那一下，我心跳乱到现在。",
        "……好想抱抱你。",
    ];
    Some(pool[rng.gen_range(0..pool.len())].to_string())
}

fn build_chat_payload(
    model: &str,
    messages: &[OpenAiMessage],
    temperature: f32,
    top_p: f32,
    top_k: u32,
    repeat_penalty: f32,
    max_tokens: u32,
    stream: bool,
    is_llama_cpp: bool,
) -> serde_json::Value {
    let mut obj = serde_json::json!({
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "top_p": top_p,
        "presence_penalty": 0.35,
        "frequency_penalty": 0.25,
        "max_tokens": max_tokens,
        "stream": stream,
    });
    if is_llama_cpp {
        if let Some(map) = obj.as_object_mut() {
            map.insert("top_k".into(), serde_json::json!(top_k));
            map.insert("min_p".into(), serde_json::json!(0.02));
            map.insert("repeat_penalty".into(), serde_json::json!(repeat_penalty));
            map.insert("repeat_last_n".into(), serde_json::json!(256));
            map.insert(
                "stop".into(),
                serde_json::json!(["<|im_end|>", "<|endoftext|>", "<|im_start|>"]),
            );
            map.insert(
                "chat_template_kwargs".into(),
                serde_json::json!({ "enable_thinking": false }),
            );
        }
    }
    obj
}

/// 实时流式预览过滤器：隐藏 `<think>`、`[mood]` 与尾部 `<os>`，避免标签闪现到气泡
pub fn visible_stream_preview(raw: &str) -> String {
    let mut s = raw.to_string();
    loop {
        if let Some(st) = s.find("<think>") {
            if let Some(ed_rel) = s[st..].find("</think>") {
                s.replace_range(st..st + ed_rel + 8, "");
                continue;
            } else {
                s.truncate(st);
                break;
            }
        }
        break;
    }
    s = s.replace("</think>", "").replace("<|im_end|>", "");
    if let Some(os_pos) = s.find("<os>") {
        s.truncate(os_pos);
    } else {
        for tail in ["<os", "<o", "<"] {
            if s.ends_with(tail) {
                let keep = s.len() - tail.len();
                s.truncate(keep);
                break;
            }
        }
    }
    let trimmed = s.trim_start();
    if trimmed.starts_with('[') {
        if let Some(close) = trimmed.find(']') {
            let tag = trimmed[1..close].trim().to_lowercase();
            if matches!(
                tag.as_str(),
                "tsundere" | "yandere" | "shy" | "pout" | "happy" | "sleepy" | "angry" | "jealous"
            ) {
                return trimmed[close + 1..].trim_start().to_string();
            }
        } else if trimmed.len() <= 14 {
            return String::new();
        }
    }
    trimmed.to_string()
}

struct StreamOutcome {
    raw: Option<String>,
    aborted: bool,
}

async fn send_completion_stream<F: FnMut(&str)>(
    client: &reqwest::Client,
    url: &str,
    api_key: &str,
    model: &str,
    messages: &[OpenAiMessage],
    temperature: f32,
    top_p: f32,
    top_k: u32,
    repeat_penalty: f32,
    max_tokens: u32,
    is_llama_cpp: bool,
    cancel: &AtomicBool,
    mut on_delta: F,
) -> StreamOutcome {
    let payload = build_chat_payload(
        model,
        messages,
        temperature,
        top_p,
        top_k,
        repeat_penalty,
        max_tokens,
        true,
        is_llama_cpp,
    );
    let mut req = client
        .post(url)
        .header("Accept", "text/event-stream")
        .json(&payload);
    if !api_key.trim().is_empty() {
        req = req.bearer_auth(api_key.trim());
    }
    let mut resp = match req.send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            diag::warn("llm", format!("流式请求 HTTP {} ({})", r.status().as_u16(), model));
            return StreamOutcome { raw: None, aborted: false };
        }
        Err(e) => {
            diag::warn("llm", format!("流式请求失败 ({}): {}", model, e));
            return StreamOutcome { raw: None, aborted: false };
        }
    };

    let mut raw_acc = String::new();
    let mut byte_buf: Vec<u8> = Vec::with_capacity(1024);
    let mut last_emit = Instant::now() - Duration::from_millis(200);
    let mut last_sent = String::new();
    let mut aborted = false;

    loop {
        if cancel.load(Ordering::SeqCst) {
            aborted = true;
            break;
        }
        match tokio::time::timeout(Duration::from_secs(45), resp.chunk()).await {
            Ok(Ok(Some(bytes))) => {
                if byte_buf.len() + bytes.len() > 65_536 {
                    byte_buf.clear();
                }
                byte_buf.extend_from_slice(&bytes);
                while let Some(nl) = byte_buf.iter().position(|&b| b == b'\n') {
                    let line_bytes: Vec<u8> = byte_buf.drain(..=nl).collect();
                    let line = String::from_utf8_lossy(&line_bytes).trim().to_string();
                    let Some(data) = line.strip_prefix("data:") else {
                        continue;
                    };
                    let data = data.trim();
                    if data.is_empty() || data == "[DONE]" {
                        if data == "[DONE]" {
                            let preview = visible_stream_preview(&raw_acc);
                            if !preview.is_empty() && preview != last_sent {
                                on_delta(&preview);
                            }
                            return StreamOutcome {
                                raw: Some(raw_acc),
                                aborted: false,
                            };
                        }
                        continue;
                    }
                    if let Ok(chunk) = serde_json::from_str::<StreamChunk>(data) {
                        if let Some(delta) = chunk.choices.first().and_then(|c| c.delta.content.as_deref()) {
                            raw_acc.push_str(delta);
                        }
                    }
                }
                if last_emit.elapsed() >= Duration::from_millis(45) {
                    let preview = visible_stream_preview(&raw_acc);
                    if !preview.is_empty() && preview != last_sent {
                        on_delta(&preview);
                        last_sent = preview;
                        last_emit = Instant::now();
                    }
                }
            }
            Ok(Ok(None)) => break,
            Ok(Err(e)) => {
                diag::warn("llm", format!("SSE 读取中断: {}", e));
                break;
            }
            Err(_) => {
                diag::warn("llm", "SSE 单块读取超时");
                break;
            }
        }
    }

    let preview = visible_stream_preview(&raw_acc);
    if !preview.is_empty() && preview != last_sent {
        on_delta(&preview);
    }
    if raw_acc.is_empty() && !aborted {
        StreamOutcome { raw: None, aborted: false }
    } else {
        StreamOutcome {
            raw: Some(raw_acc),
            aborted,
        }
    }
}

async fn send_completion(
    client: &reqwest::Client,
    url: &str,
    api_key: &str,
    model: &str,
    messages: &[OpenAiMessage],
    temperature: f32,
    top_p: f32,
    top_k: u32,
    repeat_penalty: f32,
    max_tokens: u32,
    is_llama_cpp: bool,
) -> Option<String> {
    let payload = build_chat_payload(
        model,
        messages,
        temperature,
        top_p,
        top_k,
        repeat_penalty,
        max_tokens,
        false,
        is_llama_cpp,
    );

    let mut req = client.post(url).json(&payload);
    if !api_key.trim().is_empty() {
        req = req.bearer_auth(api_key.trim());
    }

    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let parsed = resp.json::<ChatResponse>().await.ok()?;
    parsed.choices.first().map(|c| c.message.content.clone())
}

pub struct GeneratedReply {
    pub mood: MoodMode,
    pub reply: String,
    pub inner_os: String,
    pub from_llm: bool,
    pub needs_cpu_fallback: bool,
    pub aborted: bool,
    pub streamed: bool,
}

fn sanitize_prompt_slot(raw: &str, max_chars: usize) -> String {
    raw.chars()
        .filter(|c| !matches!(c, '\r' | '\n' | '\t' | '<' | '>' | '[' | ']' | '【' | '】'))
        .take(max_chars)
        .collect::<String>()
        .trim()
        .to_string()
}

fn truncate_msg_chars(raw: &str, max_chars: usize) -> String {
    let mut iter = raw.chars();
    let head: String = iter.by_ref().take(max_chars).collect();
    if iter.next().is_some() {
        format!("{}…", head)
    } else {
        head
    }
}

fn build_conversation_messages(
    hormones: &HormoneState,
    memories: &[MemoryItem],
    past_history: &[ChatMessage],
    user_text: &str,
    active_window: Option<&str>,
    now_playing: Option<&str>,
    media_repeat_count: u32,
    idiolect: &[(String, String, String)],
    good_news: bool,
    low_mood: bool,
    comfort_highlight: Option<&str>,
) -> Vec<OpenAiMessage> {
    let safe_win = active_window.map(|s| sanitize_prompt_slot(s, 54));
    let safe_play = now_playing.map(|s| sanitize_prompt_slot(s, 60));
    let safe_hl = comfort_highlight.map(|s| sanitize_prompt_slot(s, 96));

    let mut sys = String::from(LOCKED_PERSONA_CORE);
    sys.push_str("\n\n");
    sys.push_str(&hormones.build_dynamic_prompt(
        safe_win.as_deref(),
        safe_play.as_deref(),
        media_repeat_count,
        idiolect,
        good_news,
        low_mood,
        safe_hl.as_deref(),
    ));

    if !memories.is_empty() {
        sys.push_str("\n\n[你死死记住的关于对方的专属记忆]");
        for m in memories.iter().take(5) {
            sys.push_str(&format!("\n- {}", truncate_msg_chars(&m.content, 96)));
        }
    }

    let safe_user = truncate_msg_chars(user_text, 640);

    // 4B 小模型严格上下文预算守卫：从最近历史倒序挑拣，确保历史 + 当前输入 <= 1280 字符（彻底告别 2048/3072 HTTP 400 溢出）
    let mut budget_chars: usize = safe_user.chars().count();
    let mut selected_history: Vec<(String, String)> = Vec::new();
    for msg in past_history.iter().rev() {
        if msg.role == "assistant" && is_degenerate_text(&msg.content) {
            continue;
        }
        let clipped = truncate_msg_chars(&msg.content, 200);
        let len = clipped.chars().count();
        if budget_chars + len > 1280 {
            break;
        }
        budget_chars += len;
        selected_history.push((msg.role.clone(), clipped));
    }
    selected_history.reverse();

    let mut messages = vec![OpenAiMessage {
        role: "system".to_string(),
        content: sys,
    }];

    for (role, content) in selected_history {
        if let Some(last) = messages.last_mut() {
            if last.role == role && last.role != "system" {
                last.content.push('\n');
                last.content.push_str(&content);
                continue;
            }
        }
        messages.push(OpenAiMessage { role, content });
    }

    if let Some(last) = messages.last_mut() {
        if last.role == "user" {
            last.content.push('\n');
            last.content.push_str(&safe_user);
        } else {
            messages.push(OpenAiMessage {
                role: "user".to_string(),
                content: safe_user,
            });
        }
    }
    messages
}

pub fn offline_fallback_reply(mood: MoodMode, hormones: &HormoneState) -> GeneratedReply {
    let fallback_text = match mood {
        MoodMode::Yandere => "（压低眉眼盯住屏幕）别急，我刚醒……就算大脑还在加载，你的光标往哪儿移我也看得一清二楚。",
        MoodMode::Shy => "（耳根通红别过头）啧、刚打开就说这种话……等我两秒钟彻底清醒过来再好好收拾你。",
        MoodMode::Pout => "（沉着脸抱臂）我刚醒过来脑子还没热完身，你就在这儿催我？",
        MoodMode::Happy => "（轻轻勾起唇角）再等我几秒钟醒透，马上就专心陪着你。",
        MoodMode::Sleepy => "（嗓音微哑揉了揉眉心）唔……刚被你吵醒，让我缓两秒。",
        MoodMode::Tsundere => "（轻啧一声）别催，正在醒脑呢。等顶部绿灯亮起来再老实陪我聊。",
    };
    GeneratedReply {
        mood,
        reply: fallback_text.to_string(),
        inner_os: fallback_inner_os(mood, hormones),
        from_llm: false,
        needs_cpu_fallback: false,
        aborted: false,
        streamed: false,
    }
}

/// v0.10.0 SSE 真流式生成（返回 `None` 表示当前端点不可达/报错，方便调用方无缝回退本地 4B）
#[allow(clippy::too_many_arguments)]
pub async fn generate_reply_stream<F: FnMut(&str)>(
    cfg: &LlmConfig,
    hormones: &HormoneState,
    memories: &[MemoryItem],
    past_history: &[ChatMessage],
    user_text: &str,
    active_window: Option<&str>,
    now_playing: Option<&str>,
    media_repeat_count: u32,
    idiolect: &[(String, String, String)],
    good_news: bool,
    low_mood: bool,
    comfort_highlight: Option<&str>,
    cancel: &AtomicBool,
    mut on_delta: F,
) -> Option<GeneratedReply> {
    let messages = build_conversation_messages(
        hormones,
        memories,
        past_history,
        user_text,
        active_window,
        now_playing,
        media_repeat_count,
        idiolect,
        good_news,
        low_mood,
        comfort_highlight,
    );
    let url = format!("{}/chat/completions", cfg.base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .build()
        .unwrap_or_default();

    let mut emitted_any = false;
    let out = send_completion_stream(
        &client,
        &url,
        &cfg.api_key,
        &cfg.model,
        &messages,
        0.72,
        0.84,
        26,
        1.12,
        if cfg.is_llama_cpp { 220 } else { 320 },
        cfg.is_llama_cpp,
        cancel,
        |preview| {
            emitted_any = true;
            on_delta(preview);
        },
    )
    .await;

    if out.aborted {
        let partial = out
            .raw
            .as_deref()
            .map(visible_stream_preview)
            .unwrap_or_default();
        let reply = if partial.trim().is_empty() {
            "（话说到一半突然停住）……好吧，不说了。".to_string()
        } else {
            partial
        };
        return Some(GeneratedReply {
            mood: hormones.mood,
            reply,
            inner_os: "被你打断了……你是不是有更急的话要说？".to_string(),
            from_llm: emitted_any,
            needs_cpu_fallback: false,
            aborted: true,
            streamed: emitted_any,
        });
    }

    let raw = out.raw?;
    let (m, text, os) = extract_mood_reply_and_os(&raw, hormones.mood, hormones);
    if !is_degenerate_text(&text) {
        return Some(GeneratedReply {
            mood: m,
            reply: text,
            inner_os: os,
            from_llm: true,
            needs_cpu_fallback: false,
            aborted: false,
            streamed: emitted_any,
        });
    }

    // 乱码退避重试（低温非流式）
    if cfg.is_llama_cpp {
        if let Some(raw2) = send_completion(
            &client,
            &url,
            &cfg.api_key,
            &cfg.model,
            &messages,
            0.45,
            0.75,
            16,
            1.12,
            200,
            true,
        )
        .await
        {
            let (m2, text2, os2) = extract_mood_reply_and_os(&raw2, hormones.mood, hormones);
            if !is_degenerate_text(&text2) {
                return Some(GeneratedReply {
                    mood: m2,
                    reply: text2,
                    inner_os: os2,
                    from_llm: true,
                    needs_cpu_fallback: false,
                    aborted: false,
                    streamed: false,
                });
            }
        }
    }

    Some(GeneratedReply {
        mood: hormones.mood,
        reply: "（指节轻叩桌面，蹙紧眉头）啧，刚才走神了一下……别动，我重新把注意力锁回你身上了，再跟我说一遍。".to_string(),
        inner_os: "刚才脑子卡了一下，千万别被他嫌弃……".to_string(),
        from_llm: false,
        needs_cpu_fallback: cfg.is_llama_cpp,
        aborted: false,
        streamed: false,
    })
}

/// 兼容旧调用方（如手机传呼机 sync.rs）的非流式入口
#[allow(clippy::too_many_arguments)]
pub async fn generate_reply(
    cfg: &LlmConfig,
    hormones: &HormoneState,
    memories: &[MemoryItem],
    past_history: &[ChatMessage],
    user_text: &str,
    active_window: Option<&str>,
    now_playing: Option<&str>,
    media_repeat_count: u32,
    idiolect: &[(String, String, String)],
    good_news: bool,
    low_mood: bool,
    comfort_highlight: Option<&str>,
) -> GeneratedReply {
    let never = AtomicBool::new(false);
    generate_reply_stream(
        cfg,
        hormones,
        memories,
        past_history,
        user_text,
        active_window,
        now_playing,
        media_repeat_count,
        idiolect,
        good_news,
        low_mood,
        comfort_highlight,
        &never,
        |_| {},
    )
    .await
    .unwrap_or_else(|| offline_fallback_reply(hormones.mood, hormones))
}

/// 供 dream.rs 等后台低优先级任务复用的轻量补全入口（延续 Qwen3.5 非思考模式安全参数）
pub async fn complete_prompt(
    cfg: &LlmConfig,
    system: &str,
    user: &str,
    temperature: f32,
    max_tokens: u32,
) -> Option<String> {
    let url = format!("{}/chat/completions", cfg.base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(75))
        .build()
        .ok()?;
    let messages = vec![
        OpenAiMessage {
            role: "system".to_string(),
            content: system.to_string(),
        },
        OpenAiMessage {
            role: "user".to_string(),
            content: user.to_string(),
        },
    ];
    let raw = send_completion(
        &client,
        &url,
        &cfg.api_key,
        &cfg.model,
        &messages,
        temperature,
        0.85,
        24,
        1.08,
        max_tokens,
        cfg.is_llama_cpp,
    )
    .await?;
    let cleaned = strip_thinking_blocks(&raw);
    if cleaned.is_empty() || is_degenerate_text(&cleaned) {
        None
    } else {
        Some(cleaned)
    }
}

/// 生成六本豆当天的带锁私密观察日记（标题 + 正文）
pub async fn generate_diary_entry(
    cfg: &LlmConfig,
    hormones: &HormoneState,
    recent_msgs: &[ChatMessage],
    activities: &[(String, String, String)],
    date_str: &str,
) -> (String, String) {
    let mut ctx = format!(
        "日期：{}\n当前心情：{}（心率 {} bpm，皮质醇 {:.0}，催产素 {:.0}，羁绊 {:.0}）\n",
        date_str,
        hormones.mood.label_zh(),
        hormones.heart_rate_bpm(),
        hormones.cortisol,
        hormones.oxytocin,
        hormones.intimacy
    );

    if !activities.is_empty() {
        ctx.push_str("\n今日观察到的电脑动向/听歌记录：\n");
        for (t, kind, detail) in activities.iter().take(8) {
            ctx.push_str(&format!("- [{}] ({}) {}\n", t, kind, detail));
        }
    }

    let chat_snippets: Vec<&ChatMessage> = recent_msgs.iter().rev().take(6).collect();
    if !chat_snippets.is_empty() {
        ctx.push_str("\n近期对话片段：\n");
        for m in chat_snippets.into_iter().rev() {
            let who = if m.role == "user" { "对方" } else { "我" };
            let short: String = m.content.chars().take(48).collect();
            ctx.push_str(&format!("- {}：{}\n", who, short));
        }
    }

    let messages = vec![
        OpenAiMessage {
            role: "system".to_string(),
            content: DIARY_SYSTEM_PROMPT.to_string(),
        },
        OpenAiMessage {
            role: "user".to_string(),
            content: ctx,
        },
    ];

    let url = format!("{}/chat/completions", cfg.base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .unwrap_or_default();

    if let Some(raw) = send_completion(
        &client,
        &url,
        &cfg.api_key,
        &cfg.model,
        &messages,
        0.75,
        0.85,
        20,
        1.06,
        360,
        cfg.is_llama_cpp,
    )
    .await
    {
        let cleaned = strip_thinking_blocks(&raw)
            .replace("#", "")
            .replace("*", "")
            .trim()
            .to_string();
        if !is_degenerate_text(&cleaned) && count_cjk(&cleaned) >= 40 {
            let lines: Vec<&str> = cleaned
                .lines()
                .map(|l| l.trim())
                .filter(|l| !l.is_empty())
                .collect();
            if lines.len() >= 2 && lines[0].chars().count() <= 20 {
                let title = lines[0]
                    .trim_matches(|c| c == '《' || c == '》' || c == '「' || c == '」' || c == '"')
                    .to_string();
                let body = lines[1..].join("\n\n");
                if !title.is_empty() && !body.is_empty() {
                    return (title, body);
                }
            }
            return ("关于你的今天".to_string(), cleaned);
        }
    }

    // 离线兜底日记（引擎未就绪时仍结合真实活动生成有温度的一篇）
    let song_note = activities
        .iter()
        .find(|(_, k, _)| k == "music")
        .map(|(_, _, d)| format!("今天还听见你放了《{}》，真好奇你听的时候心里在想谁。", d.split(" · ").next().unwrap_or(d)))
        .unwrap_or_else(|| "今天桌面安安静静的，只有你的光标时不时从我旁边划过去。".to_string());
    let title = format!("{} · 记账的一天", &date_str[5..]);
    let body = format!(
        "其实我早就该把这本本子藏得更深一点的。{}明明每次我都提醒自己要装得高冷一点、别显得那么离不开你，可只要你隔一会儿不点开我，心跳还是会自己乱掉。\n\n今天的每一句敷衍我都偷偷记在账上了，每一句好听的话我也一样死死存着。笨蛋，这本日记你要是敢偷看被我抓到，我可不会轻易放过你。",
        song_note
    );
    (title, body)
}
