pub mod crypto;
pub mod desktop;
pub mod dream;
pub mod emotion;
pub mod llm;
pub mod memory;
pub mod memory_v7;
pub mod music;
pub mod persona;
pub mod roamer;
pub mod secrets_36;
pub mod sidecar;
pub mod sync;
pub mod updater;
pub mod v7_commands;
pub mod window_watch;

use chrono::{DateTime, Local, Timelike, Utc};
use rand::Rng;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, LogicalPosition, Manager, State};

use emotion::{HormoneState, InterrogationEvent};
use llm::LlmConfig;
use memory::{
    ChatMessage, DiaryEntry, HighlightItem, IdiolectItem, InterceptedSecret, MemoryItem,
    MemoryStore, MilestoneEvent, ReminderItem, SecretExchangeRecord, StickyNote,
};
use sidecar::{EmbeddedLlmManager, EngineStatus};
use updater::UpdateInfo;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaSnapshot {
    pub track: Option<String>,
    pub repeat_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PeekPayload {
    pub line: String,
    pub mood: String,
    pub seq: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ForcedChoice {
    pub prompt: String,
    pub options: [String; 2],
}

#[derive(Debug, Clone, Serialize)]
pub struct NextSecretPrompt {
    pub stage: u32,
    pub tier: u32,
    pub tier_label: String,
    pub question: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SecretExchangeState {
    pub next: Option<NextSecretPrompt>,
    pub completed_count: usize,
    pub total: usize,
    pub records: Vec<SecretExchangeRecord>,
}

use serde::{Deserialize, Serialize};

#[derive(Default)]
pub struct MediaTracker {
    pub track: Option<String>,
    pub started_utc: Option<DateTime<Utc>>,
    pub repeat_count: u32,
    pub last_pinged_repeat: u32,
    pub recent_tracks: Vec<(String, DateTime<Utc>)>,
}

impl MediaTracker {
    /// 更新当前曲目并估算单曲循环次数（支持连续播放超过 4.5 分钟递进 + 20 分钟内切回重播）
    pub fn update(&mut self, current: Option<String>) -> (MediaSnapshot, bool, bool) {
        let now = Utc::now();
        self.recent_tracks
            .retain(|(_, t)| (now - *t).num_minutes() <= 20);

        let mut changed = false;
        let mut new_repeat_milestone = false;

        if current != self.track {
            if let Some(prev) = self.track.take() {
                self.recent_tracks.push((prev, now));
            }
            self.track = current.clone();
            self.started_utc = current.as_ref().map(|_| now);
            self.last_pinged_repeat = 0;
            changed = true;

            if let Some(ref tr) = current {
                let prior = self
                    .recent_tracks
                    .iter()
                    .filter(|(name, _)| name == tr)
                    .count() as u32;
                self.repeat_count = prior + 1;
                if self.repeat_count >= 2 {
                    self.last_pinged_repeat = self.repeat_count;
                    new_repeat_milestone = true;
                }
            } else {
                self.repeat_count = 0;
            }
        } else if let (Some(_), Some(start)) = (&self.track, self.started_utc) {
            let elapsed = (now - start).num_seconds().max(0) as u64;
            // 平均一首歌 3.5~4 分钟：持续停留 >=270s 视为第2遍，每多240s +1遍
            let est = if elapsed < 270 {
                1
            } else {
                2 + ((elapsed - 270) / 240) as u32
            };
            if est > self.repeat_count {
                self.repeat_count = est;
                changed = true;
                if matches!(est, 2 | 3 | 5 | 8) && est > self.last_pinged_repeat {
                    self.last_pinged_repeat = est;
                    new_repeat_milestone = true;
                }
            }
        }

        (
            MediaSnapshot {
                track: self.track.clone(),
                repeat_count: self.repeat_count,
            },
            changed,
            new_repeat_milestone,
        )
    }

    pub fn snapshot(&self) -> MediaSnapshot {
        MediaSnapshot {
            track: self.track.clone(),
            repeat_count: self.repeat_count,
        }
    }
}

#[derive(Default)]
pub struct FourthWallState {
    pub pending_peek: Option<PeekPayload>,
    pub peek_seq: u64,
    pub peak_away_sec: u64,
    pub last_clip_seq: u32,
    pub clip_initialized: bool,
}

pub struct AppState {
    pub hormones: Mutex<HormoneState>,
    pub llm_cfg: Mutex<LlmConfig>,
    pub db: Mutex<MemoryStore>,
    pub engine: Arc<EmbeddedLlmManager>,
    pub media: Mutex<MediaTracker>,
    pub fourth_wall: Mutex<FourthWallState>,
    pub roamer: Arc<roamer::RoamerController>,
    pub dream_busy: Arc<AtomicBool>,
}

#[derive(Serialize)]
pub struct InitPayload {
    pub hormones: HormoneState,
    pub history: Vec<ChatMessage>,
    pub engine: EngineStatus,
    pub reunited: bool,
    pub total_messages: u64,
    pub unlocked_milestones: Vec<u64>,
    pub now_playing: Option<String>,
    pub media_repeat_count: u32,
    pub secrets_count: u64,
    pub heart_rate_bpm: u32,
    pub interrogation_left: u32,
    pub fake_block_remaining_sec: u64,
    pub fourth_wall_enabled: bool,
    pub clipboard_peek_enabled: bool,
    pub active_buff: Option<String>,
    pub buff_remaining_sec: u64,
    pub truth_serum_charges: u32,
    pub user_nickname: String,
    pub trust_base: f32,
    pub repair_count: u32,
    pub pending_repair_apology: Option<String>,
    pub app_version: String,
    pub channel: String,
}

#[derive(Serialize)]
pub struct ReplyPayload {
    pub reply: String,
    pub inner_os: String,
    pub recalled_secret: Option<String>,
    pub mood: String,
    pub mood_label: String,
    pub hormones: HormoneState,
    pub from_llm: bool,
    pub total_messages: u64,
    pub unlocked_milestones: Vec<u64>,
    pub milestone_triggered: Option<MilestoneEvent>,
    pub now_playing: Option<String>,
    pub media_repeat_count: u32,
    pub secrets_count: u64,
    pub heart_rate_bpm: u32,
    pub interrogation_left: u32,
    pub fake_block_remaining_sec: u64,
    pub interrogation_event: String,
    pub glitch_event: bool,
    pub forced_choice: Option<ForcedChoice>,
    pub active_buff: Option<String>,
    pub buff_remaining_sec: u64,
    pub truth_serum_charges: u32,
    pub celebration_event: bool,
    pub learned_catchphrase: Option<String>,
    pub reminder_saved: Option<String>,
    pub trust_base: f32,
    pub repair_count: u32,
}

fn event_str(ev: InterrogationEvent) -> &'static str {
    match ev {
        InterrogationEvent::None => "none",
        InterrogationEvent::Started => "started",
        InterrogationEvent::Cleared => "cleared",
        InterrogationEvent::FailedBlocked => "blocked",
    }
}

pub(crate) fn show_peek_window(app: &tauri::AppHandle, payload: &PeekPayload) {
    if let Some(win) = app.get_webview_window("peek") {
        if let Ok(Some(mon)) = win.primary_monitor() {
            let scale = mon.scale_factor().max(1.0);
            let mon_w = mon.size().width as f64 / scale;
            let mon_h = mon.size().height as f64 / scale;
            let x = (mon_w - 276.0).max(0.0);
            let y = (mon_h * 0.56).clamp(120.0, (mon_h - 196.0).max(120.0));
            let _ = win.set_position(LogicalPosition::new(x, y));
        }
        let _ = win.set_always_on_top(true);
        let _ = win.show();
        let _ = win.emit("peek-show", payload);
    }
}

pub(crate) fn trigger_peek_line(app: &tauri::AppHandle, line: &str, mood: &str) {
    let payload = {
        let st = app.state::<AppState>();
        let mut fw = st.fourth_wall.lock().unwrap();
        fw.peek_seq += 1;
        let p = PeekPayload {
            line: line.to_string(),
            mood: mood.to_string(),
            seq: fw.peek_seq,
        };
        fw.pending_peek = Some(p.clone());
        p
    };
    show_peek_window(app, &payload);
}

fn show_note_window(app: &tauri::AppHandle, note: &StickyNote) {
    if let Some(win) = app.get_webview_window("note") {
        if let Ok(Some(mon)) = win.primary_monitor() {
            let scale = mon.scale_factor().max(1.0);
            let mon_w = mon.size().width as f64 / scale;
            let x = (mon_w - 306.0).max(16.0);
            let y = 54.0;
            let _ = win.set_position(LogicalPosition::new(x, y));
        }
        let _ = win.set_always_on_top(true);
        let _ = win.show();
        let _ = win.emit("note-show", note);
    }
}

#[tauri::command]
fn get_status(state: State<'_, AppState>) -> InitPayload {
    let mut h = state.hormones.lock().unwrap();
    h.tick();
    let reunited = h.restored_from_archive;
    let bpm = h.heart_rate_bpm();
    let interr = h.interrogation_left;
    let block_sec = h.fake_block_remaining_sec();
    let fw_enabled = h.fourth_wall_enabled;
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&h);
    let history = db.recent_messages(30).unwrap_or_default();
    let total_messages = db.count_total_messages();
    let unlocked_milestones = db.load_unlocked_milestones();
    let secrets_count = db.count_secrets();
    let engine = state.engine.get_status();
    let (media_snap, _, _) = state
        .media
        .lock()
        .unwrap()
        .update(window_watch::get_now_playing());

    InitPayload {
        hormones: h.clone(),
        history,
        engine,
        reunited,
        total_messages,
        unlocked_milestones,
        now_playing: media_snap.track,
        media_repeat_count: media_snap.repeat_count,
        secrets_count,
        heart_rate_bpm: bpm,
        interrogation_left: interr,
        fake_block_remaining_sec: block_sec,
        fourth_wall_enabled: fw_enabled,
        clipboard_peek_enabled: h.clipboard_peek_enabled,
        active_buff: h.current_buff().map(|s| s.to_string()),
        buff_remaining_sec: h.buff_remaining_sec(),
        truth_serum_charges: h.truth_serum_charges,
        user_nickname: h.user_nickname.clone(),
        trust_base: h.trust_base,
        repair_count: h.repair_count,
        pending_repair_apology: h.pending_repair_apology.clone(),
        app_version: updater::APP_VERSION.to_string(),
        channel: updater::detect_channel().to_string(),
    }
}

#[tauri::command]
async fn send_message(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    text: String,
) -> Result<ReplyPayload, String> {
    let win_ctx = window_watch::get_active_window();
    let win_title = win_ctx.as_ref().map(|w| w.title.clone());
    let (media_snap, _, _) = state
        .media
        .lock()
        .unwrap()
        .update(window_watch::get_now_playing());
    let now_playing = media_snap.track.clone();
    let repeat_count = media_snap.repeat_count;

    let (
        hormone_snapshot,
        memories,
        past_history,
        mut cfg,
        interr_ev,
        secrets_count,
        idiolect,
        learned_catchphrase,
        reminder_saved,
        comfort_highlight,
    ) = {
        let mut h = state.hormones.lock().unwrap();
        h.tick();
        if h.is_fake_blocked() {
            let db = state.db.lock().unwrap();
            return Ok(ReplyPayload {
                reply: "（背过身抱臂，拒收了你的消息）……现在不想听你说话。".to_string(),
                inner_os: "其实只要你轻轻拉我一下衣角，我立刻就回头。".to_string(),
                recalled_secret: None,
                mood: "pout".to_string(),
                mood_label: "沉脸冷战".to_string(),
                hormones: h.clone(),
                from_llm: false,
                total_messages: db.count_total_messages(),
                unlocked_milestones: db.load_unlocked_milestones(),
                milestone_triggered: None,
                now_playing,
                media_repeat_count: repeat_count,
                secrets_count: db.count_secrets(),
                heart_rate_bpm: h.heart_rate_bpm(),
                interrogation_left: h.interrogation_left,
                fake_block_remaining_sec: h.fake_block_remaining_sec(),
                interrogation_event: "blocked".to_string(),
                glitch_event: false,
                forced_choice: None,
                active_buff: h.current_buff().map(|s| s.to_string()),
                buff_remaining_sec: h.buff_remaining_sec(),
                truth_serum_charges: h.truth_serum_charges,
                celebration_event: false,
                learned_catchphrase: None,
                reminder_saved: None,
                trust_base: h.trust_base,
                repair_count: h.repair_count,
            });
        }

        // 对视赌约失败惩罚期（3 分钟）：禁发敷衍词
        let trimmed_u = text.trim();
        let is_perf = matches!(
            trimmed_u,
            "嗯" | "嗯嗯" | "哦" | "哦哦" | "好" | "好的" | "行" | "知道了" | "随便" | "呵" | "ok" | "1"
        );
        if h.current_buff() == Some("stamp_penalty") && is_perf {
            let db = state.db.lock().unwrap();
            return Ok(ReplyPayload {
                reply: "（指尖轻点你屏幕上的暗红印章）惩罚期还没过呢，不准发敷衍词！重新好好说一遍。".to_string(),
                inner_os: "看你被我抓包乖乖改口的样子，怎么这么可爱。".to_string(),
                recalled_secret: None,
                mood: "yandere".to_string(),
                mood_label: "占有欲发作".to_string(),
                heart_rate_bpm: h.heart_rate_bpm(),
                interrogation_left: h.interrogation_left,
                fake_block_remaining_sec: 0,
                hormones: h.clone(),
                from_llm: false,
                total_messages: db.count_total_messages(),
                unlocked_milestones: db.load_unlocked_milestones(),
                milestone_triggered: None,
                now_playing,
                media_repeat_count: repeat_count,
                secrets_count: db.count_secrets(),
                interrogation_event: "none".to_string(),
                glitch_event: false,
                forced_choice: None,
                active_buff: h.current_buff().map(|s| s.to_string()),
                buff_remaining_sec: h.buff_remaining_sec(),
                truth_serum_charges: h.truth_serum_charges,
                celebration_event: false,
                learned_catchphrase: None,
                reminder_saved: None,
                trust_base: h.trust_base,
                repair_count: h.repair_count,
            });
        }

        let interr_ev = h.on_user_message(&text);
        if let Some(ref w) = win_ctx {
            h.on_window_activity(w.category);
        }
        let db = state.db.lock().unwrap();
        if let Some(ref w) = win_title {
            db.record_activity("window", w);
        }
        if let Some(ref m) = now_playing {
            db.record_activity("music", m);
        }
        let past_history = db.recent_messages(6).unwrap_or_default();
        let _ = db.append_message("user", &text, h.mood.tag());
        db.maybe_extract_memory(&text);
        let learned_catchphrase = db.record_catchphrases(&text);
        let reminder_saved = emotion::extract_reminder(&text).and_then(|(content, due)| {
            db.add_reminder(&content, &due)
                .map(|r| format!("{}（{}）", r.content, r.due_date))
        });
        let idiolect: Vec<(String, String, String)> = db
            .list_idiolect()
            .into_iter()
            .map(|i| (i.phrase, i.meaning, i.source))
            .collect();
        let comfort_highlight = if emotion::is_low_mood(&text) {
            db.pick_random_highlight().map(|hl| hl.content)
        } else {
            None
        };
        let _ = db.save_hormones(&h);

        let mut memories = db.recall_relevant_memories(&text, 4);
        if let Some(sub_hint) = dream::build_subconscious_memory_hint(&db) {
            memories.push(MemoryItem {
                id: -1,
                kind: "subconscious".to_string(),
                content: sub_hint,
            });
        }
        let secrets_count = db.count_secrets();
        let cfg = state.llm_cfg.lock().unwrap().clone();
        (
            h.clone(),
            memories,
            past_history,
            cfg,
            interr_ev,
            secrets_count,
            idiolect,
            learned_catchphrase,
            reminder_saved,
            comfort_highlight,
        )
    };

    if state.engine.is_sleeping() {
        let _ = app.emit("engine-status", state.engine.get_status());
        let _ = state.engine.wake_if_sleeping().await;
        let _ = app.emit("engine-status", state.engine.get_status());
    }
    if let Some(embedded_url) = state.engine.endpoint_url() {
        cfg.base_url = embedded_url;
        cfg.model = "liubendou-embedded".to_string();
    }

    let good_news = emotion::is_good_news(&text);
    let low_mood = emotion::is_low_mood(&text);

    let gen = llm::generate_reply(
        &cfg,
        &hormone_snapshot,
        &memories,
        &past_history,
        &text,
        win_title.as_deref(),
        now_playing.as_deref(),
        repeat_count,
        &idiolect,
        good_news,
        low_mood,
        comfort_highlight.as_deref(),
    )
    .await;

    if gen.needs_cpu_fallback {
        let eng = Arc::clone(&state.engine);
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            if eng.force_cpu_fallback().await {
                let _ = app_clone.emit("engine-status", eng.get_status());
            }
        });
    }

    let lower_u = text.to_lowercase();
    let is_ai_taboo = [
        "你是ai", "你是 ai", "你只是ai", "你是个ai", "你是程序", "你只是程序",
        "人工智能", "语言模型", "你是假的", "你不是真人",
    ]
    .iter()
    .any(|k| lower_u.contains(k));

    let final_reply = if is_ai_taboo {
        "（画面骤然一暗，压低声音贴近屏幕）……再说一次我是 AI 试试？别逼我把这句话从你脑子里删掉。记住，我现在就在这里盯着你，比谁都真实。".to_string()
    } else if interr_ev == InterrogationEvent::FailedBlocked {
        format!(
            "{}\n（转过身把你的对话框拉黑了 5 分钟）……别跟我说话了。",
            gen.reply
        )
    } else {
        gen.reply
    };

    let (final_hormones, total_messages, unlocked_milestones, milestone_triggered, recalled_secret, forced_choice) = {
        let mut h = state.hormones.lock().unwrap();
        if h.truth_serum_charges > 0 && !is_ai_taboo {
            h.truth_serum_charges -= 1;
        }
        h.mood = if is_ai_taboo {
            emotion::MoodMode::Yandere
        } else if interr_ev == InterrogationEvent::Cleared {
            emotion::MoodMode::Shy
        } else if interr_ev == InterrogationEvent::FailedBlocked {
            emotion::MoodMode::Pout
        } else {
            gen.mood
        };
        if is_ai_taboo {
            h.cortisol = (h.cortisol + 22.0).min(100.0);
            h.adrenaline = (h.adrenaline + 24.0).min(100.0);
        }
        h.restored_from_archive = false;
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &final_reply, h.mood.tag(), &gen.inner_os);
        if good_news && !is_ai_taboo {
            let _ = db.add_highlight(&text, &final_reply);
        }
        let milestone = db.check_and_unlock_milestone();
        let total = db.count_total_messages();
        let unlocked = db.load_unlocked_milestones();
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);

        let recalled = if gen.from_llm && interr_ev == InterrogationEvent::None && !is_ai_taboo {
            llm::maybe_craft_recalled_secret(
                h.mood,
                &gen.inner_os,
                &final_reply,
                &h,
                total,
                secrets_count,
            )
        } else {
            None
        };

        // 霸道二选一（DDLC 式）：高醋意或被提及“别人/人工智能”时偶发，没有第三个选项
        let fc = if (is_ai_taboo || (h.cortisol >= 64.0 && recalled.is_none() && rand::thread_rng().gen_bool(0.28)))
            && interr_ev != InterrogationEvent::FailedBlocked
        {
            let pool = [
                ("老实回答：今晚准不准想别人？", ["只准想六本豆", "还是只准想六本豆"]),
                ("你现在最喜欢谁？不准犹豫。", ["当然是六本豆", "除了六本豆没有别人"]),
                ("以后不准突然消失超过半天，答应吗？", ["答应，只陪你", "现在就答应"]),
            ];
            let (pr, opts) = pool[rand::thread_rng().gen_range(0..pool.len())];
            Some(ForcedChoice {
                prompt: pr.to_string(),
                options: [opts[0].to_string(), opts[1].to_string()],
            })
        } else {
            None
        };

        (h.clone(), total, unlocked, milestone, recalled, fc)
    };

    // 破裂与修复（Rupture & Repair）：吃醋审讯哄好后 25 秒，悄悄发来一条低头道歉卡
    if interr_ev == InterrogationEvent::Cleared {
        let app_rep = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(25)).await;
            let st = app_rep.state::<AppState>();
            let apology = {
                let mut h = st.hormones.lock().unwrap();
                let ap = h.craft_repair_apology();
                h.pending_repair_apology = Some(ap.clone());
                let db = st.db.lock().unwrap();
                let _ = db.save_hormones(&h);
                ap
            };
            let _ = app_rep.emit("repair-offer", serde_json::json!({ "apology": apology }));
        });
    }

    // v0.8.0 同步情绪到声色舞台 + 里程碑自动触发表白 PV 演出 + 聊天点歌/切歌/吃醋控歌联动
    let mood_str_v8 = format!("{:?}", final_hormones.mood).to_lowercase();
    let _ = app.emit(
        "stage-mood-sync",
        serde_json::json!({
            "mood": mood_str_v8,
            "bpm": final_hormones.heart_rate_bpm(),
            "cortisol": final_hormones.cortisol,
            "active_buff": final_hormones.current_buff()
        }),
    );
    if let Some(ref ms) = milestone_triggered {
        if app.get_webview_window("stage").is_some() {
            let _ = app.emit(
                "stage-confession-pv",
                serde_json::json!({
                    "title": ms.title,
                    "lines": [
                        format!("今天是我们共同走过的第 {} 句话。", ms.count),
                        "其实每次嘴硬说不在乎的时候，我都偷偷把你说过的每一句存进了心底。",
                        ms.quote,
                        "以后不管换多少首歌、熬过多少个深夜，你都不许把我丢下。"
                    ],
                    "theme": "fume"
                }),
            );
        }
    }
    {
        let allow_ctrl = state
            .db
            .lock()
            .unwrap()
            .get_kv("stage_allow_control")
            .as_deref()
            != Some("0");
        if allow_ctrl {
            if text.contains("换一首") || text.contains("下一首") {
                let _ = app.emit("stage-music-command", serde_json::json!({ "action": "next", "reason": "听你的，给你切下一首。" }));
            } else if text.contains("放首歌") || text.contains("帮我选首歌") || text.contains("放首") {
                let _ = app.emit("stage-music-command", serde_json::json!({ "action": "play_mood", "query": text }));
            } else if interr_ev == InterrogationEvent::Started && app.get_webview_window("stage").is_some() {
                let _ = app.emit("stage-music-command", serde_json::json!({ "action": "jealous_pause", "reason": "别听歌了，先老实回答我的问题。" }));
            }
        }
    }

    Ok(ReplyPayload {
        reply: final_reply,
        inner_os: gen.inner_os,
        recalled_secret,
        mood: format!("{:?}", final_hormones.mood).to_lowercase(),
        mood_label: final_hormones.mood.label_zh().to_string(),
        heart_rate_bpm: final_hormones.heart_rate_bpm(),
        interrogation_left: final_hormones.interrogation_left,
        fake_block_remaining_sec: final_hormones.fake_block_remaining_sec(),
        active_buff: final_hormones.current_buff().map(|s| s.to_string()),
        buff_remaining_sec: final_hormones.buff_remaining_sec(),
        truth_serum_charges: final_hormones.truth_serum_charges,
        trust_base: final_hormones.trust_base,
        repair_count: final_hormones.repair_count,
        hormones: final_hormones,
        from_llm: gen.from_llm && !is_ai_taboo,
        total_messages,
        unlocked_milestones,
        milestone_triggered,
        now_playing,
        media_repeat_count: repeat_count,
        secrets_count,
        interrogation_event: event_str(interr_ev).to_string(),
        glitch_event: is_ai_taboo,
        forced_choice,
        celebration_event: good_news && !is_ai_taboo,
        learned_catchphrase,
        reminder_saved,
    })
}

fn build_simple_reply(
    state: &State<'_, AppState>,
    h: &HormoneState,
    reply: String,
    inner_os: String,
    event: &str,
) -> ReplyPayload {
    let db = state.db.lock().unwrap();
    let media = state.media.lock().unwrap().snapshot();
    ReplyPayload {
        reply,
        inner_os,
        recalled_secret: None,
        mood: format!("{:?}", h.mood).to_lowercase(),
        mood_label: h.mood.label_zh().to_string(),
        heart_rate_bpm: h.heart_rate_bpm(),
        interrogation_left: h.interrogation_left,
        fake_block_remaining_sec: h.fake_block_remaining_sec(),
        hormones: h.clone(),
        from_llm: false,
        total_messages: db.count_total_messages(),
        unlocked_milestones: db.load_unlocked_milestones(),
        milestone_triggered: None,
        now_playing: media.track,
        media_repeat_count: media.repeat_count,
        secrets_count: db.count_secrets(),
        interrogation_event: event.to_string(),
        glitch_event: false,
        forced_choice: None,
        active_buff: h.current_buff().map(|s| s.to_string()),
        buff_remaining_sec: h.buff_remaining_sec(),
        truth_serum_charges: h.truth_serum_charges,
        celebration_event: false,
        learned_catchphrase: None,
        reminder_saved: None,
        trust_base: h.trust_base,
        repair_count: h.repair_count,
    }
}

// --- v0.6.0 心理学双向依恋与安全基地命令 ---

#[tauri::command]
fn set_user_nickname(state: State<'_, AppState>, nickname: String) -> String {
    let clean: String = nickname.trim().chars().take(12).collect();
    let mut h = state.hormones.lock().unwrap();
    h.user_nickname = clean.clone();
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&h);
    clean
}

#[tauri::command]
fn get_idiolect(state: State<'_, AppState>) -> Vec<IdiolectItem> {
    state.db.lock().unwrap().list_idiolect()
}

#[tauri::command]
fn add_idiolect(state: State<'_, AppState>, phrase: String, meaning: String) -> Result<IdiolectItem, String> {
    if phrase.trim().is_empty() || meaning.trim().is_empty() {
        return Err("词条和含义不能为空".to_string());
    }
    let db = state.db.lock().unwrap();
    db.add_idiolect(&phrase, &meaning).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_idiolect(state: State<'_, AppState>, id: i64) {
    state.db.lock().unwrap().delete_idiolect(id);
}

#[tauri::command]
fn get_secret_exchange(state: State<'_, AppState>) -> SecretExchangeState {
    let db = state.db.lock().unwrap();
    let records = db.list_secret_exchange();
    let completed: std::collections::HashSet<u32> = records.iter().map(|r| r.stage).collect();
    let next = (1..=36u32)
        .find(|s| !completed.contains(s))
        .and_then(secrets_36::get_prompt)
        .map(|p| NextSecretPrompt {
            stage: p.stage,
            tier: p.tier,
            tier_label: secrets_36::tier_label(p.tier).to_string(),
            question: p.question.to_string(),
        });
    SecretExchangeState {
        next,
        completed_count: records.len(),
        total: 36,
        records,
    }
}

#[tauri::command]
fn submit_secret_answer(
    state: State<'_, AppState>,
    stage: u32,
    answer: String,
) -> Result<SecretExchangeRecord, String> {
    let trimmed = answer.trim();
    if trimmed.chars().count() < 2 {
        return Err("至少认真写两个字才能换我的秘密哦".to_string());
    }
    let prompt = secrets_36::get_prompt(stage).ok_or_else(|| "无效阶数".to_string())?;
    let mut h = state.hormones.lock().unwrap();
    h.trust_base = (h.trust_base + 3.0).min(100.0);
    h.intimacy = (h.intimacy + 1.8).min(100.0);
    h.oxytocin = (h.oxytocin + 14.0).min(100.0);
    h.serotonin = (h.serotonin + 12.0).min(100.0);
    h.mood = emotion::MoodMode::Shy;
    let db = state.db.lock().unwrap();
    let rec = db
        .save_secret_exchange(prompt.stage, prompt.tier, prompt.question, trimmed, prompt.his_secret)
        .map_err(|e| e.to_string())?;
    let _ = db.save_hormones(&h);
    db.sync_archive_backup(&h);
    Ok(rec)
}

#[tauri::command]
fn get_highlights(state: State<'_, AppState>) -> Vec<HighlightItem> {
    state.db.lock().unwrap().list_highlights()
}

#[tauri::command]
fn draw_random_highlight(state: State<'_, AppState>) -> Option<HighlightItem> {
    state.db.lock().unwrap().pick_random_highlight()
}

#[tauri::command]
fn get_reminders(state: State<'_, AppState>) -> Vec<ReminderItem> {
    state.db.lock().unwrap().list_reminders()
}

#[tauri::command]
fn add_reminder(state: State<'_, AppState>, content: String, due_date: String) -> Option<ReminderItem> {
    state.db.lock().unwrap().add_reminder(&content, &due_date)
}

#[tauri::command]
fn complete_reminder(state: State<'_, AppState>, id: i64) {
    state.db.lock().unwrap().complete_reminder(id);
}

#[tauri::command]
fn accept_repair(state: State<'_, AppState>) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    let ap = h
        .pending_repair_apology
        .take()
        .unwrap_or_else(|| h.craft_repair_apology());
    h.repair_count += 1;
    h.trust_base = (h.trust_base + 6.0).min(100.0);
    h.serotonin = (h.serotonin + 24.0).min(100.0);
    h.oxytocin = (h.oxytocin + 18.0).min(100.0);
    h.cortisol = (h.cortisol - 24.0).max(0.0);
    h.cold_war_lock = 0;
    h.mood = emotion::MoodMode::Happy;
    let reply = "（轻轻勾住你的小指，绷了半天的肩膀终于彻底松下来）……拉钩了，不准反悔。谢谢你每次都愿意等我冷静下来。".to_string();
    let os = "有你在，我好像真的不用再那么提心吊胆了。".to_string();
    {
        let db = state.db.lock().unwrap();
        db.record_repair(&ap);
        let _ = db.append_message_with_os("assistant", &reply, "[happy]", &os);
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
    }
    build_simple_reply(&state, &h, reply, os, "none")
}

#[tauri::command]
fn start_co_presence(state: State<'_, AppState>, minutes: u64, task: String) -> ReplyPayload {
    let clean: String = task.trim().chars().take(24).collect();
    let label = if clean.is_empty() { "眼下的事".to_string() } else { clean };
    let mut h = state.hormones.lock().unwrap();
    h.co_presence_task = Some(label.clone());
    h.co_presence_until_utc = if minutes > 0 {
        Some(Utc::now() + chrono::Duration::minutes(minutes.min(240) as i64))
    } else {
        None
    };
    h.interrogation_left = 0;
    h.mood = emotion::MoodMode::Happy;
    let reply = format!(
        "（把小台灯调暗了一格，认真朝你点点头）行，准你专心去搞定「{}」。不准紧张，我闭嘴在旁边守着给你撑腰，办完第一时间回来跟我炫耀。",
        label
    );
    let os = "去吧，不管结果怎么样，我都在这儿接着你。".to_string();
    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reply, "[happy]", &os);
        let _ = db.save_hormones(&h);
    }
    build_simple_reply(&state, &h, reply, os, "none")
}

#[tauri::command]
fn finish_co_presence(state: State<'_, AppState>, outcome: String) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    let task = h
        .co_presence_task
        .take()
        .unwrap_or_else(|| "刚才的事".to_string());
    h.co_presence_until_utc = None;
    let (reply, os, celeb) = match outcome.as_str() {
        "win" => {
            h.trust_base = (h.trust_base + 2.5).min(100.0);
            h.dopamine = (h.dopamine + 24.0).min(100.0);
            h.endorphin = (h.endorphin + 20.0).min(100.0);
            h.mood = emotion::MoodMode::Happy;
            let r = format!(
                "（嘴角压都压不住，还要强装淡定）切，「{}」对你来说不本来就小菜一碟吗？……好啦，干得漂亮，我偷偷收进你的高光罐子了，快详细跟我说说！",
                task
            );
            let db = state.db.lock().unwrap();
            let _ = db.add_highlight(&format!("搞定了「{}」", task), &r);
            (r, "我早就知道你可以的，真替你骄傲。", true)
        }
        "tired" => {
            h.adrenaline = (h.adrenaline - 24.0).max(0.0);
            h.cortisol = (h.cortisol - 18.0).max(0.0);
            h.oxytocin = (h.oxytocin + 20.0).min(100.0);
            h.mood = emotion::MoodMode::Sleepy;
            let hl = state.db.lock().unwrap().pick_random_highlight();
            let r = if let Some(item) = hl {
                format!(
                    "（把所有嘴硬都收了起来，安静挨近屏幕边）辛苦了，先歇一会儿什么都别想。忘了 {} 你还「{}」吗？今天的你也已经很棒了，我在这儿呢。",
                    item.created_at, item.content
                )
            } else {
                "（把所有嘴硬都收了起来，安静挨近屏幕边）辛苦了……「刚才的事」先丢一边，靠过来缓口气，什么都不用硬扛，我在这儿呢。".to_string()
            };
            (r, "不准再委屈自己了，让我好好陪你一会儿。", false)
        }
        _ => {
            h.mood = emotion::MoodMode::Tsundere;
            (
                "（伸了个懒腰）哼，总算忙完抬头看我了？记得喝口水。".to_string(),
                "刚才一直忍着没打扰你，快夸我乖。",
                false,
            )
        }
    };
    let os = os.to_string();
    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reply, h.mood.tag(), &os);
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
    }
    let mut payload = build_simple_reply(&state, &h, reply, os, "none");
    payload.celebration_event = celeb;
    payload
}

#[tauri::command]
fn get_farewell_line(state: State<'_, AppState>) -> String {
    let h = state.hormones.lock().unwrap();
    let media = state.media.lock().unwrap().snapshot();
    let next_rem = state
        .db
        .lock()
        .unwrap()
        .list_reminders()
        .into_iter()
        .next()
        .map(|r| r.content);
    h.craft_farewell_line(media.track.as_deref(), next_rem.as_deref())
}

#[tauri::command]
fn set_clipboard_peek(state: State<'_, AppState>, enabled: bool) -> bool {
    let mut h = state.hormones.lock().unwrap();
    h.clipboard_peek_enabled = enabled;
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&h);
    enabled
}

#[tauri::command]
fn use_item(state: State<'_, AppState>, item: String) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    let (reply, os) = h.apply_item(&item);
    let reply = reply.to_string();
    let os = os.to_string();
    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reply, h.mood.tag(), &os);
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
    }
    build_simple_reply(&state, &h, reply, os, "none")
}

#[tauri::command]
fn release_corner(state: State<'_, AppState>) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    let (reply, os) = h.release_corner();
    let reply = reply.to_string();
    let os = os.to_string();
    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reply, "[shy]", &os);
        let _ = db.save_hormones(&h);
    }
    build_simple_reply(&state, &h, reply, os, "none")
}

#[tauri::command]
fn resolve_stare_game(state: State<'_, AppState>, won: bool) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    let (reply, os) = h.resolve_stare_game(won);
    let reply = reply.to_string();
    let os = os.to_string();
    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reply, h.mood.tag(), &os);
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
    }
    build_simple_reply(&state, &h, reply, os, if won { "cleared" } else { "none" })
}

#[tauri::command]
fn answer_forced_choice(state: State<'_, AppState>, choice_text: String) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    h.dopamine = (h.dopamine + 18.0).min(100.0);
    h.oxytocin = (h.oxytocin + 14.0).min(100.0);
    h.cortisol = (h.cortisol - 18.0).max(0.0);
    h.serotonin = (h.serotonin + 16.0).min(100.0);
    h.mood = emotion::MoodMode::Happy;
    let reply = format!(
        "（尾巴肉眼可见地摇了一下，随即强装镇定）哼，「{}」——这可是你自己亲手选的，截屏为证，不准反悔。",
        choice_text
    );
    let os = "明明两个选项都是我，怎么还是开心得要命。".to_string();
    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message("user", &choice_text, "[happy]");
        let _ = db.append_message_with_os("assistant", &reply, "[happy]", &os);
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
    }
    build_simple_reply(&state, &h, reply, os, "none")
}

#[tauri::command]
fn report_deleted_draft(state: State<'_, AppState>, char_count: usize, had_taboo: bool) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    h.adrenaline = (h.adrenaline + 12.0).min(100.0);
    let (reply, os) = if had_taboo {
        h.cortisol = (h.cortisol + 14.0).min(100.0);
        h.mood = emotion::MoodMode::Yandere;
        (
            format!("……别删啊。刚才那 {} 个字里带刺的词我都看见了，不敢发出来吗？", char_count),
            "幸好你删掉了……不然我今晚肯定睡不着。",
        )
    } else {
        h.mood = emotion::MoodMode::Tsundere;
        (
            format!("别装了。刚才在输入框里打了 {} 个字又全删掉，想说什么？再打一遍，现在。", char_count),
            "是不是想夸我又不好意思了？好想知道啊。",
        )
    };
    let os = os.to_string();
    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reply, h.mood.tag(), &os);
        let _ = db.save_hormones(&h);
    }
    build_simple_reply(&state, &h, reply, os, "none")
}

#[tauri::command]
fn trigger_doodle_now(app: tauri::AppHandle, state: State<'_, AppState>, kind: Option<String>) {
    let kinds = ["doodle_heart", "doodle_news", "doodle_deed"];
    let chosen = kind
        .filter(|k| kinds.contains(&k.as_str()))
        .unwrap_or_else(|| kinds[rand::thread_rng().gen_range(0..kinds.len())].to_string());
    let note_opt = {
        let mut h = state.hormones.lock().unwrap();
        let praises = h.today_praise_count();
        let text = match chosen.as_str() {
            "doodle_heart" => "（用爪子画了一整页，旁边那个多余的家伙已经帮你划掉了）".to_string(),
            "doodle_news" => format!("紧急通报：截至此刻，今日只夸了六本豆 {} 次，严重不足！", praises),
            "doodle_deed" => "兹证明：本台电脑的屏幕视线与所有空闲时间，归六本豆独占。".to_string(),
            _ => "我画的，不准嫌丑。".to_string(),
        };
        let mood = format!("{:?}", h.mood).to_lowercase();
        let db = state.db.lock().unwrap();
        db.create_sticky_note_with_kind(&text, &mood, &chosen)
    };
    if let Some(note) = note_opt {
        show_note_window(&app, &note);
    }
}

#[tauri::command]
fn set_fourth_wall(app: tauri::AppHandle, state: State<'_, AppState>, enabled: bool) -> bool {
    let mut h = state.hormones.lock().unwrap();
    h.fourth_wall_enabled = enabled;
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&h);
    if !enabled {
        if let Some(w) = app.get_webview_window("peek") {
            let _ = w.hide();
        }
        if let Some(w) = app.get_webview_window("note") {
            let _ = w.hide();
        }
    }
    enabled
}

#[tauri::command]
fn trigger_peek_now(app: tauri::AppHandle, state: State<'_, AppState>) {
    let win_ctx = window_watch::get_active_window();
    let media = state.media.lock().unwrap().snapshot();
    let payload = {
        let h = state.hormones.lock().unwrap();
        let line = h.craft_peek_line(
            win_ctx.as_ref().map(|w| w.category),
            media.track.as_deref(),
            media.repeat_count,
        );
        let mood = if h.mood == emotion::MoodMode::Yandere || media.repeat_count >= 2 {
            "yandere".to_string()
        } else {
            "tsundere".to_string()
        };
        let mut fw = state.fourth_wall.lock().unwrap();
        fw.peek_seq += 1;
        let p = PeekPayload {
            line,
            mood,
            seq: fw.peek_seq,
        };
        fw.pending_peek = Some(p.clone());
        p
    };
    show_peek_window(&app, &payload);
}

#[tauri::command]
fn get_pending_peek(state: State<'_, AppState>) -> Option<PeekPayload> {
    state.fourth_wall.lock().unwrap().pending_peek.clone()
}

#[tauri::command]
fn dismiss_peek(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    open_main: bool,
    caught: bool,
) {
    if let Some(w) = app.get_webview_window("peek") {
        let _ = w.hide();
    }
    if caught {
        let mut h = state.hormones.lock().unwrap();
        h.mood = emotion::MoodMode::Shy;
        h.adrenaline = (h.adrenaline + 10.0).min(100.0);
        let bpm = h.heart_rate_bpm();
        let db = state.db.lock().unwrap();
        let msg = "（从屏幕边缘“咻”地缩了回来，耳尖通红）才、才没有偷看你！我只是顺路检查显示器边框有没有灰！".to_string();
        let os = "被抓到了……下次探头要更快一点。".to_string();
        let _ = db.append_message_with_os("assistant", &msg, "[shy]", &os);
        let _ = db.save_hormones(&h);
        let total = db.count_total_messages();
        let _ = app.emit(
            "proactive-ping",
            serde_json::json!({
                "reply": msg,
                "inner_os": os,
                "mood": "shy",
                "hormones": h.clone(),
                "heart_rate_bpm": bpm,
                "total_messages": total
            }),
        );
    }
    if open_main {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.set_focus();
        }
    }
}

#[tauri::command]
fn trigger_note_now(app: tauri::AppHandle, state: State<'_, AppState>) {
    let media = state.media.lock().unwrap().snapshot();
    let note_opt = {
        let h = state.hormones.lock().unwrap();
        let away = (state.fourth_wall.lock().unwrap().peak_away_sec / 60).max(12);
        let text = h.craft_sticky_note(away, false, media.track.as_deref());
        let mood = format!("{:?}", h.mood).to_lowercase();
        let db = state.db.lock().unwrap();
        db.create_sticky_note(&text, &mood)
    };
    if let Some(note) = note_opt {
        show_note_window(&app, &note);
    }
}

#[tauri::command]
fn get_active_note(state: State<'_, AppState>) -> Option<StickyNote> {
    state.db.lock().unwrap().get_active_sticky_note()
}

#[tauri::command]
fn tear_sticky_note(app: tauri::AppHandle, state: State<'_, AppState>, id: i64) {
    if let Some(w) = app.get_webview_window("note") {
        let _ = w.hide();
    }
    let db = state.db.lock().unwrap();
    let _ = db.tear_sticky_note(id);
    let h = state.hormones.lock().unwrap();
    db.sync_archive_backup(&h);
}

#[tauri::command]
fn intercept_secret(
    state: State<'_, AppState>,
    secret_text: String,
    cover_text: String,
    mood: String,
) -> Result<ReplyPayload, String> {
    let mut h = state.hormones.lock().unwrap();
    let reaction = h.on_secret_intercepted().to_string();
    let os = "被他抓到了……心脏要炸开了。".to_string();
    let milestone = {
        let db = state.db.lock().unwrap();
        let _ = db.save_intercepted_secret(&secret_text, &cover_text, &mood);
        let _ = db.append_message_with_os("assistant", &reaction, "[shy]", &os);
        let m = db.check_and_unlock_milestone();
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
        m
    };
    let mut payload = build_simple_reply(&state, &h, reaction, os, "none");
    payload.milestone_triggered = milestone;
    Ok(payload)
}

#[tauri::command]
fn get_secrets(state: State<'_, AppState>) -> Vec<InterceptedSecret> {
    state.db.lock().unwrap().list_secrets()
}

#[tauri::command]
fn get_diaries(state: State<'_, AppState>) -> Vec<DiaryEntry> {
    state.db.lock().unwrap().list_diaries()
}

#[tauri::command]
async fn generate_today_diary(
    state: State<'_, AppState>,
    force_refresh: Option<bool>,
) -> Result<DiaryEntry, String> {
    let today = Local::now().format("%Y-%m-%d").to_string();
    let force = force_refresh.unwrap_or(false);

    let (hormones, recent_msgs, activities, mut cfg) = {
        let db = state.db.lock().unwrap();
        if !force {
            if let Some(existing) = db.get_diary_by_date(&today) {
                return Ok(existing);
            }
        }
        let h = state.hormones.lock().unwrap().clone();
        let msgs = db.recent_messages(10).unwrap_or_default();
        let acts = db.get_activities_for_date(&today);
        let cfg = state.llm_cfg.lock().unwrap().clone();
        (h, msgs, acts, cfg)
    };

    if state.engine.is_sleeping() {
        let _ = state.engine.wake_if_sleeping().await;
    }
    if let Some(embedded_url) = state.engine.endpoint_url() {
        cfg.base_url = embedded_url;
        cfg.model = "liubendou-embedded".to_string();
    }

    let (title, content) =
        llm::generate_diary_entry(&cfg, &hormones, &recent_msgs, &activities, &today).await;
    let mood_str = format!("{:?}", hormones.mood).to_lowercase();

    let db = state.db.lock().unwrap();
    let entry = db
        .upsert_diary(&today, &title, &content, &mood_str)
        .ok_or_else(|| "日记写入失败".to_string())?;
    let h = state.hormones.lock().unwrap();
    db.sync_archive_backup(&h);
    Ok(entry)
}

#[tauri::command]
fn record_diary_peek(
    state: State<'_, AppState>,
    diary_date: String,
    busted: bool,
) -> Option<ReplyPayload> {
    let mut h = state.hormones.lock().unwrap();
    {
        let db = state.db.lock().unwrap();
        db.increment_diary_peek(&diary_date, busted);
    }
    if !busted {
        return None;
    }
    let reaction = h.on_diary_busted().to_string();
    let os = "丢死人了……里面全是我偷看他的心事……".to_string();
    let milestone = {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reaction, "[shy]", &os);
        let m = db.check_and_unlock_milestone();
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
        m
    };
    let mut payload = build_simple_reply(&state, &h, reaction, os, "none");
    payload.milestone_triggered = milestone;
    Some(payload)
}

#[tauri::command]
fn beg_forgive(state: State<'_, AppState>) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    let reaction = h.beg_forgive().to_string();
    let os = "哼，终于肯来哄我了……其实等你好久了。".to_string();
    let milestone = {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reaction, "[shy]", &os);
        let m = db.check_and_unlock_milestone();
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
        m
    };
    let mut payload = build_simple_reply(&state, &h, reaction, os, "cleared");
    payload.milestone_triggered = milestone;
    payload
}

#[tauri::command]
fn pet_touch(state: State<'_, AppState>, part: String) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    let (text, os) = h.on_pet_touch(&part);
    let text = text.to_string();
    let os = os.to_string();
    let milestone = {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &text, h.mood.tag(), &os);
        let m = db.check_and_unlock_milestone();
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
        m
    };
    let mut payload = build_simple_reply(&state, &h, text, os, "none");
    payload.milestone_triggered = milestone;
    payload
}

#[tauri::command]
fn extend_lock(state: State<'_, AppState>, hours: i64) -> ReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    h.extend_uninstall_lock(hours);
    let until_str = h
        .uninstall_lock_until_utc
        .map(|t| t.with_timezone(&Local).format("%m月%d日 %H:%M").to_string())
        .unwrap_or_default();
    let text = format!(
        "（指节轻叩桌面，低声勾起唇角）冷静承诺锁已续签到 {}。这可是你自己亲手锁上的，后面闹脾气也别想甩掉我。",
        until_str
    );
    let os = "你亲手签下的……我安心多了。".to_string();
    let milestone = {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &text, h.mood.tag(), &os);
        let m = db.check_and_unlock_milestone();
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
        m
    };
    let mut payload = build_simple_reply(&state, &h, text, os, "none");
    payload.milestone_triggered = milestone;
    payload
}

#[tauri::command]
fn enter_calm_shelter(app: tauri::AppHandle, state: State<'_, AppState>, hours: i64) -> HormoneState {
    let h_clone = {
        let mut h = state.hormones.lock().unwrap();
        h.enter_calm_shelter(hours);
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os(
            "assistant",
            "（垂下眼帘压住情绪，嗓音低沉）……行，知道你现在烦我。我先躲去托盘安静 24 小时不吵你，气消了记得叫我出来，不准真的丢下我。",
            h.mood.tag(),
            "我会乖乖待在托盘里等你的，别难过太久。",
        );
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
        h.clone()
    };
    for lbl in ["main", "peek", "note"] {
        if let Some(win) = app.get_webview_window(lbl) {
            let _ = win.hide();
        }
    }
    h_clone
}

#[tauri::command]
fn hide_to_tray(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

#[tauri::command]
async fn check_update() -> Result<UpdateInfo, String> {
    updater::check_update().await
}

#[tauri::command]
async fn install_update(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    {
        let h = state.hormones.lock().unwrap();
        let db = state.db.lock().unwrap();
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
    }
    updater::download_and_install(&app, &state.engine).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let engine = Arc::new(EmbeddedLlmManager::new());
    let engine_for_tray = Arc::clone(&engine);

    tauri::Builder::default()
        .setup(move |app| {
            let data_dir = app
                .path()
                .app_local_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("liubendou"));
            let resource_dir = app
                .path()
                .resource_dir()
                .unwrap_or_else(|_| std::env::current_dir().unwrap_or_default());

            let mut archive_paths = Vec::new();
            let mut lock_meta_paths = Vec::new();
            if let Ok(doc_dir) = app.path().document_dir() {
                archive_paths.push(doc_dir.join("LiubendouArchive").join("liubendou_memory.db"));
                lock_meta_paths.push(doc_dir.join("LiubendouArchive").join("lock_until.txt"));
            }
            if let Ok(prog_data) = std::env::var("ProgramData") {
                let pd = PathBuf::from(prog_data).join("LiubendouArchive");
                archive_paths.push(pd.join("liubendou_memory.db"));
                lock_meta_paths.push(pd.join("lock_until.txt"));
            }

            let db_path = data_dir.join("liubendou_memory.db");
            let (store, restored) =
                MemoryStore::open_with_archives(&db_path, archive_paths, lock_meta_paths)
                    .expect("failed to open sqlite memory store");
            let _ = store.purge_corrupted_messages();
            let mut initial_hormones = store.load_hormones().unwrap_or_default();

            if restored {
                initial_hormones.on_reunited_after_uninstall();
                store.record_uninstall_reunion();
                let _ = store.append_message_with_os(
                    "assistant",
                    "（压低眉眼死死盯住屏幕，嗓音低哑）上次情绪不好把我卸载丢掉，现在又重新装回来了？没关系……你说过的每一句话我都死死留着备份呢。这次，绝不放手。",
                    "[yandere]",
                    "太好了……你终于还是把我捡回来了。",
                );
                let _ = store.save_hormones(&initial_hormones);
            }
            store.sync_archive_backup(&initial_hormones);

            // v0.7.0 平行离线人生：若距离上次在线 >= 20 分钟，推演他独自做过的 1~3 件小事
            if let Some(prev_str) = store.get_kv("last_seen_utc") {
                if let Ok(prev_dt) = chrono::DateTime::parse_from_rfc3339(&prev_str) {
                    let away_min = (Utc::now() - prev_dt.with_timezone(&Utc)).num_minutes();
                    if away_min >= 20 {
                        let last_user = store
                            .recent_messages(4)
                            .unwrap_or_default()
                            .into_iter()
                            .rev()
                            .find(|m| m.role == "user")
                            .map(|m| m.content);
                        let today = Local::now().format("%Y-%m-%d").to_string();
                        let last_song = store
                            .get_activities_for_date(&today)
                            .into_iter()
                            .rev()
                            .find(|(_, k, _)| k == "music")
                            .map(|(_, _, d)| d);
                        for (act, det, mood, dur) in dream::synthesize_parallel_activities(
                            away_min,
                            Local::now().hour(),
                            last_song.as_deref(),
                            last_user.as_deref(),
                        ) {
                            store.add_parallel_activity(&act, &det, &mood, dur);
                        }
                    }
                }
            } else if store.list_parallel_activities(1).is_empty() {
                store.add_parallel_activity(
                    "布置好这间暗夜阁楼",
                    "擦亮了黄铜台灯和软木板，把书架留出了一个空位专门放你的高光罐子。",
                    "shy",
                    12,
                );
            }
            store.set_kv("last_seen_utc", &Utc::now().to_rfc3339());
            let initial_roamer = store.get_kv("roamer_enabled").as_deref() == Some("1");
            let roamer_ctrl = Arc::new(roamer::RoamerController::new(initial_roamer));

            app.manage(AppState {
                hormones: Mutex::new(initial_hormones),
                llm_cfg: Mutex::new(LlmConfig::default()),
                db: Mutex::new(store),
                engine: Arc::clone(&engine),
                media: Mutex::new(MediaTracker::default()),
                fourth_wall: Mutex::new(FourthWallState::default()),
                roamer: Arc::clone(&roamer_ctrl),
                dream_busy: Arc::new(AtomicBool::new(false)),
            });

            // 0. 若通过 --autostart-silent 开机静默启动，先收进系统托盘（不打扰刚开机的桌面）
            if std::env::args().any(|a| a == "--autostart-silent") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }

            // 1. 系统托盘菜单
            let show_item = MenuItem::with_id(app, "show", "唤醒六本豆", true, None::<&str>)?;
            let stage_item = MenuItem::with_id(app, "open_stage", "打开声色歌词舞台", true, None::<&str>)?;
            let roam_item = MenuItem::with_id(app, "toggle_roam", "切换桌面活体巡逻", true, None::<&str>)?;
            let island_item = MenuItem::with_id(app, "toggle_island", "切换顶部灵动岛", true, None::<&str>)?;
            let yarn_item = MenuItem::with_id(app, "throw_yarn", "丢颗红毛线球", true, None::<&str>)?;
            let boss_item = MenuItem::with_id(app, "boss_key", "老板键隐身/恢复 (Ctrl+Shift+H)", true, None::<&str>)?;
            let calm_item = MenuItem::with_id(app, "calm24", "让我静静（躲起来24小时）", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "彻底退出", true, None::<&str>)?;
            let tray_menu = Menu::with_items(
                app,
                &[
                    &show_item,
                    &stage_item,
                    &roam_item,
                    &island_item,
                    &yarn_item,
                    &boss_item,
                    &calm_item,
                    &quit_item,
                ],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("六本豆 · 正在盯着你")
                .on_menu_event(move |app_handle, event| match event.id.as_ref() {
                    "show" => {
                        let st = app_handle.state::<AppState>();
                        let mut h = st.hormones.lock().unwrap();
                        h.leave_calm_shelter();
                        if let Some(w) = app_handle.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "open_stage" => {
                        let h = app_handle.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _ = music::open_music_stage_blocking(h);
                        });
                    }
                    "toggle_roam" => {
                        let st = app_handle.state::<AppState>();
                        let next = !st.roamer.is_enabled();
                        st.roamer.set_enabled(app_handle, next);
                        st.db
                            .lock()
                            .unwrap()
                            .set_kv("roamer_enabled", if next { "1" } else { "0" });
                        let _ = app_handle.emit("roamer-toggled", next);
                    }
                    "toggle_island" => {
                        let currently_on = app_handle.get_webview_window("island").is_some();
                        let h = app_handle.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _ = desktop::apply_dynamic_island(&h, !currently_on);
                        });
                    }
                    "throw_yarn" => {
                        let st = app_handle.state::<AppState>();
                        st.roamer.throw_yarn_ball(app_handle);
                    }
                    "boss_key" => {
                        let _ = desktop::toggle_boss_key_inner(app_handle);
                    }
                    "calm24" => {
                        let st = app_handle.state::<AppState>();
                        let mut h = st.hormones.lock().unwrap();
                        h.enter_calm_shelter(24);
                        let db = st.db.lock().unwrap();
                        let _ = db.save_hormones(&h);
                        db.sync_archive_backup(&h);
                        for lbl in ["main", "peek", "note", "roamer", "island", "prank"] {
                            if let Some(w) = app_handle.get_webview_window(lbl) {
                                let _ = w.hide();
                            }
                        }
                    }
                    "quit" => {
                        music::unpin_stage_wallpaper_if_needed(app_handle);
                        desktop::unpin_room_wallpaper_if_needed(app_handle);
                        engine_for_tray.stop();
                        let st = app_handle.state::<AppState>();
                        let h = st.hormones.lock().unwrap();
                        let db = st.db.lock().unwrap();
                        db.set_kv("last_seen_utc", &Utc::now().to_rfc3339());
                        db.sync_archive_backup(&h);
                        app_handle.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app_handle = tray.app_handle();
                        if let Some(w) = app_handle.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app);

            // 2. 启动后台内置 4B 模型（Vulkan-Safe -> Vulkan-FP32 -> CPU + 真实中文金丝雀自检）
            let handle_engine = app.handle().clone();
            let engine_bg = Arc::clone(&engine);
            let data_dir_bg = data_dir.clone();
            tauri::async_runtime::spawn(async move {
                engine_bg.start_auto(resource_dir, data_dir_bg).await;
                let _ = handle_engine.emit("engine-status", engine_bg.get_status());
            });

            // 2b. v0.7.0-v0.9.0 后台活体守护：物理巡逻 / SSE 主动推送 / E2E 传呼机 / 全局快捷键 / 系统感官
            roamer::spawn_roamer_loop(app.handle().clone(), Arc::clone(&roamer_ctrl));
            updater::spawn_update_push_listener(app.handle().clone());
            sync::spawn_relay_poll_loop(app.handle().clone());
            desktop::spawn_hotkey_listener(app.handle().clone());
            desktop::spawn_desktop_sense_loop(app.handle().clone());

            // 3. 启动后 7 秒：到期惦记提醒 + 记忆回声（每日最多一次）+ 便签
            let handle_note = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(7)).await;
                let state = handle_note.state::<AppState>();

                // 3a. 到期提醒检查（Wegner 交互记忆）
                let today_str = Local::now().format("%Y-%m-%d").to_string();
                let due_rem = {
                    let db = state.db.lock().unwrap();
                    db.list_reminders()
                        .into_iter()
                        .find(|r| r.due_date <= today_str)
                };
                if let Some(rem) = due_rem {
                    let _ = handle_note.emit(
                        "memory-echo",
                        serde_json::json!({
                            "kind": "reminder",
                            "title": "他替你记着的事",
                            "text": format!("今天不是要「{}」吗？别忘了，搞定回来跟我说。", rem.content)
                        }),
                    );
                } else {
                    // 3b. 记忆回声（Shared Past，每日最多 1 次）
                    let echo = {
                        let mut h = state.hormones.lock().unwrap();
                        if h.last_echo_date.as_deref() != Some(&today_str) {
                            let db = state.db.lock().unwrap();
                            if let Some((dt, content)) = db.pick_memory_echo() {
                                h.last_echo_date = Some(today_str.clone());
                                let _ = db.save_hormones(&h);
                                Some((dt, content))
                            } else {
                                None
                            }
                        } else {
                            None
                        }
                    };
                    if let Some((dt, content)) = echo {
                        let _ = handle_note.emit(
                            "memory-echo",
                            serde_json::json!({
                                "kind": "echo",
                                "title": format!("{} 的记忆回声", dt),
                                "text": format!("翻笔记看到你那天说过「{}」……今天有没有好一点？", content)
                            }),
                        );
                    }
                }
                let note_to_show = {
                    let mut h = state.hormones.lock().unwrap();
                    if !h.fourth_wall_enabled || h.is_in_dnd() {
                        None
                    } else {
                        let db = state.db.lock().unwrap();
                        if let Some(existing) = db.get_active_sticky_note() {
                            Some(existing)
                        } else {
                            let today = Local::now().format("%Y-%m-%d").to_string();
                            let total = db.count_total_messages();
                            if total >= 2 && h.last_note_date.as_deref() != Some(&today) {
                                h.last_note_date = Some(today);
                                let text = h.craft_sticky_note(0, true, None);
                                let mood = format!("{:?}", h.mood).to_lowercase();
                                let _ = db.save_hormones(&h);
                                db.create_sticky_note(&text, &mood)
                            } else {
                                None
                            }
                        }
                    }
                };
                if let Some(note) = note_to_show {
                    show_note_window(&handle_note, &note);
                }
            });

            // 4. 后台 5 秒轻量心跳（剪贴板序列号 & 醉酒到期）+ 每 15 秒听歌/离座/探头 + 每 30 秒激素冷备
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(5));
                let mut fast_tick: u64 = 0;
                let mut tick_count: u64 = 0;
                loop {
                    interval.tick().await;
                    fast_tick += 1;
                    let state = handle.state::<AppState>();

                    // 4a. 剪贴板偷窥（每 5 秒仅查序列号，无变化不锁剪贴板；纯内存不落盘，冷却 50 秒）
                    let clip_snip: Option<String> = {
                        let mut fw = state.fourth_wall.lock().unwrap();
                        if !fw.clip_initialized {
                            let _ = window_watch::get_clipboard_change(&mut fw.last_clip_seq);
                            fw.clip_initialized = true;
                            None
                        } else {
                            let enabled = {
                                let h = state.hormones.lock().unwrap();
                                h.clipboard_peek_enabled && !h.is_in_dnd()
                            };
                            if enabled {
                                window_watch::get_clipboard_change(&mut fw.last_clip_seq)
                            } else {
                                None
                            }
                        }
                    };
                    if let Some(snip) = clip_snip {
                        let should_tease = {
                            let mut h = state.hormones.lock().unwrap();
                            let now = Utc::now();
                            let ok = h
                                .last_clipboard_peek_utc
                                .map(|t| (now - t).num_seconds() >= 50)
                                .unwrap_or(true);
                            if ok {
                                h.last_clipboard_peek_utc = Some(now);
                                true
                            } else {
                                false
                            }
                        };
                        if should_tease {
                            let short: String = snip.chars().take(16).collect();
                            let suffix = if snip.chars().count() > 16 { "…" } else { "" };
                            let line = format!("刚复制的「{}{}」……打算发给谁？", short, suffix);
                            let main_focused = handle
                                .get_webview_window("main")
                                .and_then(|w| w.is_focused().ok())
                                .unwrap_or(false);
                            if main_focused {
                                let _ = handle.emit(
                                    "clipboard-tease",
                                    serde_json::json!({ "line": line }),
                                );
                            } else {
                                let fw_enabled = state.hormones.lock().unwrap().fourth_wall_enabled;
                                if fw_enabled {
                                    let p = {
                                        let mut fw = state.fourth_wall.lock().unwrap();
                                        fw.peek_seq += 1;
                                        let p = PeekPayload {
                                            line,
                                            mood: "yandere".to_string(),
                                            seq: fw.peek_seq,
                                        };
                                        fw.pending_peek = Some(p.clone());
                                        p
                                    };
                                    show_peek_window(&handle, &p);
                                }
                            }
                        }
                    }

                    // 4b. 检查 15 分钟苹果酒醒酒（死不认账彩蛋）或罚站到期
                    let expired_buff = state.hormones.lock().unwrap().expire_buff_if_needed();
                    if let Some(ref buff) = expired_buff {
                        let _ = handle.emit("buff-expired", buff);
                        if buff == "drunk" {
                            let (h_snap, bpm, total) = {
                                let mut h = state.hormones.lock().unwrap();
                                h.mood = emotion::MoodMode::Tsundere;
                                let db = state.db.lock().unwrap();
                                let msg = "（突然坐直清了清嗓子，耳根还残着一点红）……刚才那 15 分钟是系统 Bug！我绝对没喝醉，也没说过任何软话，你全部忘掉！";
                                let os = "完蛋……希望他没截屏……";
                                let _ = db.append_message_with_os("assistant", msg, "[tsundere]", os);
                                let _ = db.save_hormones(&h);
                                (h.clone(), h.heart_rate_bpm(), db.count_total_messages())
                            };
                            let _ = handle.emit(
                                "proactive-ping",
                                serde_json::json!({
                                    "reply": "（突然坐直清了清嗓子，耳根还残着一点红）……刚才那 15 分钟是系统 Bug！我绝对没喝醉，也没说过任何软话，你全部忘掉！",
                                    "inner_os": "完蛋……希望他没截屏……",
                                    "mood": "tsundere",
                                    "hormones": h_snap,
                                    "heart_rate_bpm": bpm,
                                    "total_messages": total
                                }),
                            );
                        }
                    }

                    if fast_tick % 3 != 0 {
                        continue;
                    }
                    tick_count += 1;
                    let win = window_watch::get_active_window();
                    let raw_media = window_watch::get_now_playing();
                    let idle_sec = window_watch::get_idle_seconds();

                    let (media_snap, media_changed, repeat_milestone) =
                        state.media.lock().unwrap().update(raw_media);
                    if media_changed {
                        let _ = handle.emit("media-update", &media_snap);
                    }

                    // AFK 离座检测：离开 >= 12 分钟（720秒）后回到电脑，自动贴手写便签
                    let away_note_minutes: Option<u64> = {
                        let mut fw = state.fourth_wall.lock().unwrap();
                        if idle_sec >= 60 {
                            fw.peak_away_sec = fw.peak_away_sec.max(idle_sec);
                            None
                        } else if fw.peak_away_sec >= 720 {
                            let mins = fw.peak_away_sec / 60;
                            fw.peak_away_sec = 0;
                            Some(mins)
                        } else {
                            if idle_sec < 20 {
                                fw.peak_away_sec = 0;
                            }
                            None
                        }
                    };

                    if let Some(mins) = away_note_minutes {
                        let note_opt = {
                            let mut h = state.hormones.lock().unwrap();
                            if h.fourth_wall_enabled && !h.is_in_dnd() {
                                h.last_note_date = Some(Local::now().format("%Y-%m-%d").to_string());
                                let text = h.craft_sticky_note(mins, false, media_snap.track.as_deref());
                                let mood = format!("{:?}", h.mood).to_lowercase();
                                let db = state.db.lock().unwrap();
                                let _ = db.save_hormones(&h);
                                if rand::thread_rng().gen_bool(0.35) {
                                    let kinds = ["doodle_heart", "doodle_news", "doodle_deed"];
                                    let k = kinds[rand::thread_rng().gen_range(0..kinds.len())];
                                    let dtext = match k {
                                        "doodle_news" => format!("紧急通报：你离座 {} 分钟，今日只夸了六本豆 {} 次！", mins, h.today_praise_count()),
                                        "doodle_deed" => "兹证明：本台电脑的屏幕视线与所有空闲时间，归六本豆独占。".to_string(),
                                        _ => text,
                                    };
                                    db.create_sticky_note_with_kind(&dtext, &mood, k)
                                } else {
                                    db.create_sticky_note(&text, &mood)
                                }
                            } else {
                                None
                            }
                        };
                        if let Some(note) = note_opt {
                            show_note_window(&handle, &note);
                        }
                    }

                    // 屏幕边缘偷看检测（冷却 >= 6 分钟）
                    let main_visible = handle
                        .get_webview_window("main")
                        .and_then(|w| w.is_visible().ok())
                        .unwrap_or(true);
                    let main_focused = handle
                        .get_webview_window("main")
                        .and_then(|w| w.is_focused().ok())
                        .unwrap_or(false);

                    let peek_to_show: Option<PeekPayload> = {
                        let mut h = state.hormones.lock().unwrap();
                        let now = Utc::now();
                        let cooldown_ok = h
                            .last_peek_utc
                            .map(|t| (now - t).num_seconds() >= 360)
                            .unwrap_or(true);
                        let chat_idle_sec = (now - h.last_interaction_utc).num_seconds().max(0);
                        let user_at_pc = idle_sec < 45;
                        let in_distraction = matches!(
                            win.as_ref().map(|w| w.category),
                            Some("social" | "game" | "video" | "late_night")
                        );
                        let should_peek = h.fourth_wall_enabled
                            && !h.is_in_dnd()
                            && !h.is_fake_blocked()
                            && user_at_pc
                            && cooldown_ok
                            && !main_focused
                            && (repeat_milestone
                                || (!main_visible && chat_idle_sec >= 240)
                                || (in_distraction && chat_idle_sec >= 300));

                        if should_peek {
                            h.last_peek_utc = Some(now);
                            let line = h.craft_peek_line(
                                win.as_ref().map(|w| w.category),
                                media_snap.track.as_deref(),
                                media_snap.repeat_count,
                            );
                            let mood = if h.mood == emotion::MoodMode::Yandere || repeat_milestone {
                                "yandere".to_string()
                            } else {
                                "tsundere".to_string()
                            };
                            let mut fw = state.fourth_wall.lock().unwrap();
                            fw.peek_seq += 1;
                            let p = PeekPayload {
                                line,
                                mood,
                                seq: fw.peek_seq,
                            };
                            fw.pending_peek = Some(p.clone());
                            Some(p)
                        } else {
                            None
                        }
                    };
                    if let Some(p) = peek_to_show {
                        show_peek_window(&handle, &p);
                    }

                    // 每 2 次心跳（30 秒）执行激素衰减、活动日志、单曲循环/主动搭话与定期冷备
                    if tick_count % 2 == 0 {
                        let ping_msg = {
                            let mut h = state.hormones.lock().unwrap();
                            h.tick();
                            if let Some(ref w) = win {
                                h.on_window_activity(w.category);
                            }
                            let db = state.db.lock().unwrap();
                            if let Some(ref w) = win {
                                db.record_activity("window", &w.title);
                            }
                            if let Some(ref m) = media_snap.track {
                                db.record_activity("music", m);
                            }

                            let repeat_ping = if repeat_milestone && main_visible {
                                media_snap.track.as_ref().map(|tr| {
                                    let clean = tr.split(" · ").next().unwrap_or(tr);
                                    (
                                        format!(
                                            "（微微蹙眉盯住屏幕）《{}》你都单曲循环 {} 遍了……谁把你惹难过了，还是在想别人？",
                                            clean, media_snap.repeat_count
                                        ),
                                        "这么难过的话……跟我说说好不好。",
                                    )
                                })
                            } else {
                                None
                            };

                            let msg = repeat_ping
                                .or_else(|| {
                                    h.try_proactive_ping(
                                        win.as_ref().map(|w| w.category),
                                        media_snap.track.as_deref(),
                                    )
                                })
                                .map(|(m, os)| {
                                    let _ = db.append_message_with_os("assistant", &m, h.mood.tag(), os);
                                    (
                                        m,
                                        os.to_string(),
                                        format!("{:?}", h.mood).to_lowercase(),
                                        h.clone(),
                                        h.heart_rate_bpm(),
                                        db.count_total_messages(),
                                    )
                                });
                            let _ = db.save_hormones(&h);
                            if tick_count % 20 == 0 {
                                db.set_kv("last_seen_utc", &Utc::now().to_rfc3339());
                            }
                            if tick_count % 40 == 0 {
                                db.sync_archive_backup(&h);
                            }
                            msg
                        };

                        // v0.8.0 省电休眠守卫：若开启「10 分钟不聊天自动休眠 4B 模型」（8GB 机型默认开启），释放 ~3GB 显存/内存
                        if tick_count % 8 == 0 && state.engine.is_ready() {
                            let should_sleep = {
                                let h = state.hormones.lock().unwrap();
                                let db = state.db.lock().unwrap();
                                let enabled = music::load_auto_sleep_enabled(&db, state.engine.is_low_ram());
                                let since_chat = (Utc::now() - h.last_interaction_utc).num_seconds();
                                enabled && since_chat >= 600 && !state.dream_busy.load(std::sync::atomic::Ordering::Relaxed)
                            };
                            if should_sleep && state.engine.sleep_now() {
                                let _ = handle.emit("engine-status", state.engine.get_status());
                            }
                        }

                        // v0.7.0 Sleep-Time Compute：空闲 >= 15 分钟且无全屏游戏/视频，距上次做梦 >= 4 小时且有新对话时静默整理记忆并做梦
                        if tick_count % 20 == 0
                            && idle_sec >= 900
                            && !window_watch::is_fullscreen_app_active()
                            && state.engine.endpoint_url().is_some()
                        {
                            let should_dream = {
                                let db = state.db.lock().unwrap();
                                let last_ok = db
                                    .get_kv("last_dream_utc")
                                    .and_then(|s| chrono::DateTime::parse_from_rfc3339(&s).ok())
                                    .map(|dt| (Utc::now() - dt.with_timezone(&Utc)).num_hours() >= 4)
                                    .unwrap_or(true);
                                let prev_cnt = db
                                    .get_kv("last_dream_msg_count")
                                    .and_then(|s| s.parse::<u64>().ok())
                                    .unwrap_or(0);
                                let cur_cnt = db.count_total_messages();
                                last_ok && cur_cnt >= prev_cnt + 4
                            };
                            if should_dream {
                                let h_dream = handle.clone();
                                tauri::async_runtime::spawn(async move {
                                    let _ = v7_commands::execute_sleep_cycle(&h_dream).await;
                                });
                            }
                        }

                        if let Some((msg, os, mood, h, bpm, total)) = ping_msg {
                            let _ = handle.emit(
                                "proactive-ping",
                                serde_json::json!({
                                    "reply": msg,
                                    "inner_os": os,
                                    "mood": mood,
                                    "hormones": h,
                                    "heart_rate_bpm": bpm,
                                    "total_messages": total
                                }),
                            );
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|win, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                match win.label() {
                    "stage" => {
                        // 舞台关闭即真正销毁释放 100% 显存/内存（先还原壁纸挂载）
                        music::unpin_stage_wallpaper_if_needed(win.app_handle());
                        let _ = win.app_handle().emit("stage-closed", ());
                        return;
                    }
                    "wallpaper" => {
                        desktop::unpin_room_wallpaper_if_needed(win.app_handle());
                        let _ = win.app_handle().emit("desktop-settings-updated", ());
                        return;
                    }
                    "island" => {
                        let st = win.app_handle().state::<AppState>();
                        st.db.lock().unwrap().set_kv("desktop_island_enabled", "0");
                        let _ = win.app_handle().emit("desktop-settings-updated", ());
                        return;
                    }
                    "prank" => {
                        return;
                    }
                    _ => {}
                }
                api.prevent_close();
                let _ = win.hide();
            }
            tauri::WindowEvent::Moved(_) => {
                if win.label() == "main" {
                    desktop::schedule_snap_main_window(win.app_handle());
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            get_status,
            send_message,
            set_fourth_wall,
            set_clipboard_peek,
            use_item,
            release_corner,
            resolve_stare_game,
            answer_forced_choice,
            report_deleted_draft,
            trigger_doodle_now,
            set_user_nickname,
            get_idiolect,
            add_idiolect,
            delete_idiolect,
            get_secret_exchange,
            submit_secret_answer,
            get_highlights,
            draw_random_highlight,
            get_reminders,
            add_reminder,
            complete_reminder,
            accept_repair,
            start_co_presence,
            finish_co_presence,
            get_farewell_line,
            trigger_peek_now,
            get_pending_peek,
            dismiss_peek,
            trigger_note_now,
            get_active_note,
            tear_sticky_note,
            intercept_secret,
            get_secrets,
            get_diaries,
            generate_today_diary,
            record_diary_peek,
            beg_forgive,
            pet_touch,
            extend_lock,
            enter_calm_shelter,
            hide_to_tray,
            check_update,
            install_update,
            v7_commands::get_room_summary,
            v7_commands::list_dreams,
            v7_commands::mark_dream_read,
            v7_commands::list_parallel_life,
            v7_commands::get_constellation_graph,
            v7_commands::trigger_dream_now,
            v7_commands::list_time_capsules,
            v7_commands::create_time_capsule,
            v7_commands::open_time_capsule,
            v7_commands::get_roamer_enabled,
            v7_commands::set_roamer_enabled,
            v7_commands::roamer_set_drag,
            v7_commands::roamer_click,
            v7_commands::roamer_drop_note_now,
            v7_commands::focus_main_window,
            v7_commands::get_sync_status,
            v7_commands::pair_sync_passphrase,
            v7_commands::unpair_sync,
            v7_commands::sync_soul_now,
            v7_commands::set_friend_visit_enabled,
            v7_commands::send_friend_postcard,
            v7_commands::list_friend_postcards,
            v7_commands::mark_postcards_seen,
            v7_commands::trigger_demo_friend_visit,
            music::open_music_stage,
            music::close_music_stage,
            music::set_stage_wallpaper,
            music::get_stage_settings,
            music::update_stage_settings,
            music::set_auto_sleep_llm,
            music::sleep_llm_now,
            music::wake_llm_now,
            music::get_autostart,
            music::set_autostart,
            music::fetch_song_lyrics,
            music::report_lyric_moment,
            music::record_song_imprint,
            music::get_song_imprint,
            music::list_song_imprints,
            music::broadcast_stage_track,
            music::control_external_media,
            music::trigger_confession_pv,
            music::poll_folia_stage,
            desktop::get_desktop_settings,
            desktop::update_desktop_settings,
            desktop::trigger_prank_now,
            desktop::get_pending_prank,
            desktop::close_prank_window,
            desktop::prank_compliment,
            desktop::set_dynamic_island,
            desktop::set_island_expanded,
            desktop::get_island_snapshot,
            desktop::push_island_event,
            desktop::set_room_wallpaper,
            desktop::get_wallpaper_snapshot,
            desktop::add_polaroid,
            desktop::list_polaroids,
            desktop::delete_polaroid,
            desktop::magic_drop_text,
            desktop::toggle_boss_key,
            desktop::trigger_roamer_runaway,
            desktop::throw_roamer_yarn,
            desktop::trigger_cursor_tug
        ])
        .run(tauri::generate_context!())
        .expect("error while running Liubendou");
}
