//! v0.11.0 方向 B1：专为 4B 小模型与紧窄上下文设计的「闲时微提示词潜意识预烘焙」
//! - 零对话历史膨胀：采用无状态单轮微提示词（输入 ~120 tokens，输出 <= 96 tokens），绝不污染多轮上下文
//! - 零抢占零额外唤醒：仅在用户未打字闲置 >= 22 秒、未进入 15 分钟深度睡眠、且当前大脑已唤醒时通过 `chat_lock.try_lock()` 见缝插针生成
//! - 0ms 瞬时响应：`pet_touch`（摸头/捏脸）、`peek`（边缘探头）与 `note`（桌面便签）直接 O(1) 弹出鲜活应景台词，用完或空仓时平滑回退内置高定模板

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use chrono::Utc;
use tauri::Manager;

use crate::emotion::MoodMode;
use crate::{brain, desktop, diag, llm, window_watch, AppState};

const DEJA_VU_TAG_TTL: Duration = Duration::from_secs(25 * 60);

#[derive(Debug, Clone)]
pub struct PrebakedTouch {
    pub reply: String,
    pub inner_os: String,
}

#[derive(Default)]
pub struct PrebakeStore {
    pub head_queue: VecDeque<PrebakedTouch>,
    pub cheek_queue: VecDeque<PrebakedTouch>,
    pub peek_queue: VecDeque<String>,
    pub note_queue: VecDeque<String>,
    pub reward_queue: Mutex<VecDeque<String>>,
    pub deja_vu_scene_tag: Mutex<Option<(String, Instant)>>,
    pub story_polish_hint: Mutex<Option<String>>,
    pub last_sig: String,
    pub last_bake_at: Option<Instant>,
}

fn sanitize_scene_tag(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == '_')
        .take(32)
        .collect()
}

impl PrebakeStore {
    pub fn pop_touch(&mut self, part: &str) -> Option<PrebakedTouch> {
        match part {
            "head" => self.head_queue.pop_front(),
            "cheek" => self.cheek_queue.pop_front(),
            _ => None,
        }
    }

    pub fn pop_peek(&mut self) -> Option<String> {
        self.peek_queue.pop_front()
    }

    pub fn pop_note(&mut self) -> Option<String> {
        self.note_queue.pop_front()
    }

    /// 供捉迷藏零唤醒取用预烘焙奖励台词
    pub fn pop_reward_line(&self) -> Option<String> {
        self.reward_queue.lock().unwrap().pop_front()
    }

    pub fn push_reward_line(&self, line: String) {
        let mut q = self.reward_queue.lock().unwrap();
        if q.len() >= 4 {
            q.pop_front();
        }
        q.push_back(line);
    }

    /// 仅保存脱敏短场景枚举（绝不存窗口标题或截图），25 分钟后自动过期
    pub fn set_deja_vu_scene_tag(&self, tag: String) {
        let clean = sanitize_scene_tag(&tag);
        if clean.is_empty() {
            return;
        }
        *self.deja_vu_scene_tag.lock().unwrap() = Some((clean, Instant::now()));
    }

    pub fn take_fresh_deja_vu_tag(&self) -> Option<String> {
        let mut slot = self.deja_vu_scene_tag.lock().unwrap();
        let (tag, at) = slot.take()?;
        if at.elapsed() < DEJA_VU_TAG_TTL {
            Some(tag)
        } else {
            None
        }
    }

    /// 投递隔夜暗线短提示给现有 26s 闲时烘烤槽位（零额外唤醒休眠 4B）
    pub fn set_story_polish_hint(&self, hint: String) {
        let clean = sanitize_slot(&hint, 48);
        if clean.is_empty() {
            return;
        }
        *self.story_polish_hint.lock().unwrap() = Some(clean);
    }

    pub fn take_story_polish_hint(&self) -> Option<String> {
        self.story_polish_hint.lock().unwrap().take()
    }

    fn has_pending_hooks(&self) -> bool {
        let has_tag = self
            .deja_vu_scene_tag
            .lock()
            .unwrap()
            .as_ref()
            .map(|(_, at)| at.elapsed() < DEJA_VU_TAG_TTL)
            .unwrap_or(false);
        let has_story = self.story_polish_hint.lock().unwrap().is_some();
        has_tag || has_story
    }

    fn needs_bake(&mut self, sig: &str) -> bool {
        if self.last_sig != sig {
            // 窗口场景或情绪已切换：淘汰旧场景的边缘探头词，保留至多 1 条通用摸头/捏脸缓存
            self.peek_queue.clear();
            while self.head_queue.len() > 1 {
                self.head_queue.pop_front();
            }
            while self.cheek_queue.len() > 1 {
                self.cheek_queue.pop_front();
            }
            self.last_sig = sig.to_string();
        }
        if self.has_pending_hooks() {
            return true;
        }
        let recently_baked = self
            .last_bake_at
            .map(|t| t.elapsed() < Duration::from_secs(65))
            .unwrap_or(false);
        if recently_baked
            && !self.head_queue.is_empty()
            && !self.cheek_queue.is_empty()
            && !self.peek_queue.is_empty()
        {
            return false;
        }
        let need_reward = self.reward_queue.lock().unwrap().is_empty();
        self.head_queue.len() < 2
            || self.cheek_queue.len() < 2
            || self.peek_queue.is_empty()
            || self.note_queue.is_empty()
            || need_reward
    }
}

fn sanitize_slot(raw: &str, max_chars: usize) -> String {
    raw.chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | '[' | ']' | '{' | '}' | '`'))
        .take(max_chars)
        .collect::<String>()
        .trim()
        .to_string()
}

fn clean_single_line(raw: &str, max_chars: usize) -> Option<String> {
    let trimmed = raw
        .trim()
        .trim_matches(|c| c == '"' || c == '“' || c == '”' || c == '-' || c == '•')
        .trim();
    if trimmed.is_empty() || llm::is_degenerate_text(trimmed) || llm::count_cjk(trimmed) < 4 {
        return None;
    }
    let clipped: String = trimmed.chars().take(max_chars).collect();
    Some(clipped)
}

pub fn spawn_prebake_loop(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(18)).await;
        let client = match reqwest::Client::builder()
            .timeout(Duration::from_secs(14))
            .build()
        {
            Ok(c) => c,
            Err(_) => return,
        };

        let mut ticker = tokio::time::interval(Duration::from_secs(26));
        loop {
            ticker.tick().await;

            if desktop::is_boss_hidden() || window_watch::is_fullscreen_app_active() {
                continue;
            }

            let state = app.state::<AppState>();

            // 若用户正在发消息 / 传呼机 / 做梦中，绝不排队抢锁，直接让路
            if state.chat_lock.try_lock().is_err() {
                continue;
            }

            let (mood, mood_label, nick, idle_chat_sec, skip_now) = {
                let h = state.hormones.lock().unwrap();
                let idle_sec = (Utc::now() - h.last_interaction_utc).num_seconds();
                let skip = h.is_in_dnd()
                    || h.is_fake_blocked()
                    || idle_sec < 22
                    || idle_sec > 840; // 超过 14 分钟停烘，绝不干扰省电休眠或做梦
                (
                    h.mood,
                    h.mood.label_zh().to_string(),
                    sanitize_slot(&h.user_nickname, 8),
                    idle_sec,
                    skip,
                )
            };
            if skip_now || idle_chat_sec < 22 {
                continue;
            }

            // 不主动唤醒已休眠的内置 4B（wake_embedded_if_sleeping = false），零额外耗电
            let (cfg, ready, _, _label) = brain::resolve_ready_llm(&app, false).await;
            if !ready {
                continue;
            }

            let win = window_watch::get_active_window();
            let win_cat = win.as_ref().map(|w| w.category).unwrap_or("other");
            let win_title = win
                .as_ref()
                .map(|w| sanitize_slot(&w.title, 20))
                .unwrap_or_default();
            let track = state
                .media
                .lock()
                .unwrap()
                .snapshot()
                .track
                .map(|t| sanitize_slot(t.split(" · ").next().unwrap_or(&t), 18))
                .unwrap_or_default();

            let sig = format!("{:?}:{}:{}", mood, win_cat, track);
            let (deja_vu_tag, story_hint) = {
                let mut pb = state.prebake.lock().unwrap();
                if !pb.needs_bake(&sig) {
                    continue;
                }
                pb.last_bake_at = Some(Instant::now());
                (pb.take_fresh_deja_vu_tag(), pb.take_story_polish_hint())
            };

            let last_user_msg = {
                let db = state.db.lock().unwrap();
                db.recent_messages(4)
                    .unwrap_or_default()
                    .into_iter()
                    .rev()
                    .find(|m| m.role == "user")
                    .map(|m| sanitize_slot(&m.content, 24))
                    .unwrap_or_default()
            };

            let Ok(_chat_guard) = state.chat_lock.try_lock() else {
                continue;
            };

            let sys_prompt = "你是六本豆，桌面雪白马尔济斯形态的高占有欲傲娇少年，对恋人嘴硬心软。\
严格按格式输出5行短句（每行<=26字，禁解释、禁序号）：\n\
HEAD:（被揉头动作）台词<os>心声</os>\n\
CHEEK:（被捏脸动作）台词<os>心声</os>\n\
PEEK:屏幕边偷瞄吐槽1句\n\
NOTE:桌面留便签1句\n\
REWARD:捉迷藏被抓到后的奖励短句1句";

            let mut ctx_parts = vec![format!("情绪:{}", mood_label)];
            if !nick.is_empty() {
                ctx_parts.push(format!("称呼TA:{}", nick));
            }
            if !win_title.is_empty() {
                ctx_parts.push(format!("TA正看:{}", win_title));
            }
            if !track.is_empty() {
                ctx_parts.push(format!("正听:{}", track));
            }
            if let Some(ref tag) = deja_vu_tag {
                let mood_hint = match tag.as_str() {
                    "late_night_code_cool" => "刚才深夜冷色调界面余韵",
                    "late_night_browser_dim" => "刚才深夜暗光浏览余韵",
                    "evening_browser_warm" => "刚才傍晚暖色调余韵",
                    "daytime_code_bright" => "刚才专注亮屏工作余韵",
                    "media_ambient" => "刚才沉浸影音氛围余韵",
                    "social_glance" => "刚才社交窗口吃醋余韵",
                    _ => "刚才并肩看屏余韵",
                };
                ctx_parts.push(format!("余韵:{}", mood_hint));
            }
            if let Some(ref sh) = story_hint {
                ctx_parts.push(format!("暗线:{}", sh));
            }
            if !last_user_msg.is_empty() {
                ctx_parts.push(format!("TA刚说:{}", last_user_msg));
            }
            let user_prompt = ctx_parts.join("｜");

            let url = format!("{}/chat/completions", cfg.base_url.trim_end_matches('/'));
            let mut body = serde_json::json!({
                "model": cfg.model,
                "messages": [
                    { "role": "system", "content": sys_prompt },
                    { "role": "user", "content": user_prompt }
                ],
                "temperature": 0.84,
                "max_tokens": 128,
                "stream": false
            });
            if cfg.is_llama_cpp {
                body["chat_template_kwargs"] = serde_json::json!({ "enable_thinking": false });
                body["repeat_penalty"] = serde_json::json!(1.12);
            }

            let mut req = client.post(&url).json(&body);
            if !cfg.api_key.trim().is_empty() {
                req = req.bearer_auth(cfg.api_key.trim());
            }

            let Ok(resp) = req.send().await else {
                continue;
            };
            if !resp.status().is_success() {
                continue;
            }
            let Ok(json) = resp.json::<serde_json::Value>().await else {
                continue;
            };
            let raw = json
                .pointer("/choices/0/message/content")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let cleaned = llm::strip_thinking_blocks(raw);
            if cleaned.is_empty() {
                continue;
            }

            let h_fallback = state.hormones.lock().unwrap().clone();
            let mut got_count = 0usize;
            let mut pb = state.prebake.lock().unwrap();
            for line in cleaned.lines() {
                let l = line.trim();
                if let Some(rest) = l.strip_prefix("HEAD:").or_else(|| l.strip_prefix("HEAD：")) {
                    let (body_txt, os_opt) = llm::extract_os_block(rest);
                    if let Some(reply) = clean_single_line(&body_txt, 42) {
                        let inner_os = os_opt
                            .and_then(|o| clean_single_line(&o, 32))
                            .unwrap_or_else(|| llm::fallback_inner_os(MoodMode::Shy, &h_fallback));
                        if pb.head_queue.len() >= 4 {
                            pb.head_queue.pop_front();
                        }
                        pb.head_queue.push_back(PrebakedTouch { reply, inner_os });
                        got_count += 1;
                    }
                } else if let Some(rest) =
                    l.strip_prefix("CHEEK:").or_else(|| l.strip_prefix("CHEEK："))
                {
                    let (body_txt, os_opt) = llm::extract_os_block(rest);
                    if let Some(reply) = clean_single_line(&body_txt, 42) {
                        let inner_os = os_opt
                            .and_then(|o| clean_single_line(&o, 32))
                            .unwrap_or_else(|| llm::fallback_inner_os(mood, &h_fallback));
                        if pb.cheek_queue.len() >= 4 {
                            pb.cheek_queue.pop_front();
                        }
                        pb.cheek_queue.push_back(PrebakedTouch { reply, inner_os });
                        got_count += 1;
                    }
                } else if let Some(rest) =
                    l.strip_prefix("PEEK:").or_else(|| l.strip_prefix("PEEK："))
                {
                    let (body_txt, _) = llm::extract_os_block(rest);
                    if let Some(peek) = clean_single_line(&body_txt, 28) {
                        if pb.peek_queue.len() >= 4 {
                            pb.peek_queue.pop_front();
                        }
                        pb.peek_queue.push_back(peek);
                        got_count += 1;
                    }
                } else if let Some(rest) =
                    l.strip_prefix("NOTE:").or_else(|| l.strip_prefix("NOTE："))
                {
                    let (body_txt, _) = llm::extract_os_block(rest);
                    if let Some(note) = clean_single_line(&body_txt, 46) {
                        if pb.note_queue.len() >= 4 {
                            pb.note_queue.pop_front();
                        }
                        pb.note_queue.push_back(note);
                        got_count += 1;
                    }
                } else if let Some(rest) =
                    l.strip_prefix("REWARD:").or_else(|| l.strip_prefix("REWARD："))
                {
                    let (body_txt, _) = llm::extract_os_block(rest);
                    if let Some(rew) = clean_single_line(&body_txt, 32) {
                        pb.push_reward_line(rew);
                        got_count += 1;
                    }
                }
            }
            drop(pb);
            if got_count > 0 {
                diag::info("prebake", format!("闲时潜意识预烘焙完成：新增 {} 条鲜活互动词", got_count));
            }
        }
    });
}
