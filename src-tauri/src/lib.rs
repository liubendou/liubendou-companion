#![allow(dead_code)]

pub mod crypto;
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

/// Lightweight stub for v0.7.0 (replaced by full desktop.rs in v0.9.0)
pub mod desktop {
    use tauri::AppHandle;
    pub fn is_boss_hidden() -> bool {
        false
    }
    pub fn notify_background_event(_app: &AppHandle, _icon: &str, _title: &str, _body: &str, _mood: &str) {}
    pub fn unpin_room_wallpaper_if_needed(_app: &AppHandle) {}
}

use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::{Local, Utc};
use rand::Rng;
use serde::Serialize;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, LogicalPosition, Manager, State};

use crate::emotion::{HormoneState, InterrogationEvent, MoodMode};
use crate::llm::{LlmConfig, generate_reply};
use crate::memory::{
    ChatMessage, DiaryEntry, HighlightItem, IdiolectItem, InterceptedSecret, MemoryStore,
    MilestoneEvent, ReminderItem, SecretExchangeRecord, StickyNote,
};
use crate::sidecar::{EmbeddedLlmManager, EngineStatus};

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

#[derive(Debug, Clone, Serialize)]
pub struct PeekPayload {
    pub line: String,
    pub mood: String,
    pub seq: u64,
}

#[derive(Default)]
pub struct FourthWallState {
    pub peek_seq: u64,
    pub pending_peek: Option<PeekPayload>,
    pub peak_away_sec: u64,
    pub last_clipboard_seq: u32,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct MediaSnapshot {
    pub track: Option<String>,
    pub repeat_count: u32,
}

#[derive(Default)]
pub struct MediaTracker {
    pub track: Option<String>,
    pub repeat_count: u32,
}

impl MediaTracker {
    pub fn snapshot(&self) -> MediaSnapshot {
        MediaSnapshot {
            track: self.track.clone(),
            repeat_count: self.repeat_count,
        }
    }
}

pub struct AppState {
    pub hormones: Mutex<HormoneState>,
    pub llm_cfg: Mutex<LlmConfig>,
    pub db: Mutex<MemoryStore>,
    pub engine: Arc<EmbeddedLlmManager>,
    pub cfg_path: PathBuf,
    pub media: Mutex<MediaTracker>,
    pub fourth_wall: Mutex<FourthWallState>,
    pub roamer: Arc<roamer::RoamerController>,
    pub dream_busy: Arc<AtomicBool>,
}

fn show_peek_window(app: &tauri::AppHandle, payload: &PeekPayload) {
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

#[derive(Debug, Clone, Serialize)]
pub struct BootstrapPayload {
    pub app_version: String,
    pub hormones: HormoneState,
    pub messages: Vec<ChatMessage>,
    pub engine: EngineStatus,
    pub llm_cfg: LlmConfig,
    pub restored_from_archive: bool,
    pub total_messages: u64,
    pub unlocked_milestones: Vec<u64>,
    pub heart_rate_bpm: u32,
    pub interrogation_left: u32,
    pub fake_block_remaining_sec: u64,
    pub fourth_wall_enabled: bool,
    pub clipboard_peek_enabled: bool,
    pub active_buff: Option<String>,
    pub buff_remaining_sec: u64,
    pub truth_serum_charges: u32,
    pub total_coax_wins: u32,
    pub active_window_category: Option<String>,
    pub active_window_title: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SendReplyPayload {
    pub reply: String,
    pub inner_os: String,
    pub mood: String,
    pub mood_label: String,
    pub from_llm: bool,
    pub hormones: HormoneState,
    pub total_messages: u64,
    pub unlocked_milestones: Vec<u64>,
    pub milestone_triggered: Option<MilestoneEvent>,
    pub heart_rate_bpm: u32,
    pub interrogation_left: u32,
    pub fake_block_remaining_sec: u64,
    pub interrogation_event: String,
    pub active_buff: Option<String>,
    pub buff_remaining_sec: u64,
    pub truth_serum_charges: u32,
    pub total_coax_wins: u32,
    pub blush_breakthrough: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TouchPayload {
    pub reaction: String,
    pub inner_os: String,
    pub mood: String,
    pub hormones: HormoneState,
    pub heart_rate_bpm: u32,
    pub interrogation_left: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct HormoneTickPayload {
    pub hormones: HormoneState,
    pub heart_rate_bpm: u32,
    pub interrogation_left: u32,
    pub fake_block_remaining_sec: u64,
    pub active_buff: Option<String>,
    pub buff_remaining_sec: u64,
    pub truth_serum_charges: u32,
    pub total_coax_wins: u32,
    pub active_window_category: Option<String>,
    pub active_window_title: Option<String>,
}

fn build_quick_reply(
    state: &State<'_, AppState>,
    h: &HormoneState,
    reply: String,
    inner_os: String,
    interrogation_event: &str,
    blush_breakthrough: bool,
    milestone_triggered: Option<MilestoneEvent>,
) -> SendReplyPayload {
    let db = state.db.lock().unwrap();
    let total_messages = db.count_total_messages();
    let unlocked_milestones = db.load_unlocked_milestones();
    SendReplyPayload {
        reply,
        inner_os,
        mood: format!("{:?}", h.mood).to_lowercase(),
        mood_label: h.mood.label_zh().to_string(),
        from_llm: false,
        hormones: h.clone(),
        total_messages,
        unlocked_milestones,
        milestone_triggered,
        heart_rate_bpm: h.heart_rate_bpm(),
        interrogation_left: h.interrogation_left,
        fake_block_remaining_sec: h.fake_block_remaining_sec(),
        interrogation_event: interrogation_event.to_string(),
        active_buff: h.current_buff().map(|s| s.to_string()),
        buff_remaining_sec: h.buff_remaining_sec(),
        truth_serum_charges: h.truth_serum_charges,
        total_coax_wins: h.total_coax_wins,
        blush_breakthrough,
    }
}

fn truncate_title(raw: &str, max_chars: usize) -> String {
    let chars: Vec<char> = raw.trim().chars().collect();
    if chars.len() <= max_chars {
        raw.trim().to_string()
    } else {
        let mut s: String = chars[..max_chars.saturating_sub(1)].iter().collect();
        s.push('…');
        s
    }
}

fn load_llm_cfg(path: &PathBuf) -> LlmConfig {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<LlmConfig>(&s).ok())
        .unwrap_or_default()
}

fn save_llm_cfg(path: &PathBuf, cfg: &LlmConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let body = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    std::fs::write(path, body).map_err(|e| e.to_string())
}

#[tauri::command]
fn bootstrap_state(state: State<'_, AppState>) -> Result<BootstrapPayload, String> {
    let win_ctx = window_watch::get_active_window();
    let mut hormones = state.hormones.lock().unwrap();
    hormones.tick();
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&hormones);
    let messages = db.recent_messages(60).unwrap_or_default();
    let total_messages = db.count_total_messages();
    let unlocked_milestones = db.load_unlocked_milestones();
    let llm_cfg = state.llm_cfg.lock().unwrap().clone();
    let restored_from_archive = hormones.restored_from_archive;
    let heart_rate_bpm = hormones.heart_rate_bpm();
    let interrogation_left = hormones.interrogation_left;
    let fake_block_remaining_sec = hormones.fake_block_remaining_sec();
    let fourth_wall_enabled = hormones.fourth_wall_enabled;
    let clipboard_peek_enabled = hormones.clipboard_peek_enabled;
    let active_buff = hormones.current_buff().map(|s| s.to_string());
    let buff_remaining_sec = hormones.buff_remaining_sec();
    let truth_serum_charges = hormones.truth_serum_charges;
    let total_coax_wins = hormones.total_coax_wins;

    Ok(BootstrapPayload {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        hormones: hormones.clone(),
        messages,
        engine: state.engine.get_status(),
        llm_cfg,
        restored_from_archive,
        total_messages,
        unlocked_milestones,
        heart_rate_bpm,
        interrogation_left,
        fake_block_remaining_sec,
        fourth_wall_enabled,
        clipboard_peek_enabled,
        active_buff,
        buff_remaining_sec,
        truth_serum_charges,
        total_coax_wins,
        active_window_category: win_ctx.as_ref().map(|w| w.category.to_string()),
        active_window_title: win_ctx.as_ref().map(|w| truncate_title(&w.title, 28)),
    })
}

#[tauri::command]
fn get_engine_status(state: State<'_, AppState>) -> EngineStatus {
    state.engine.get_status()
}

#[tauri::command]
fn get_llm_config(state: State<'_, AppState>) -> LlmConfig {
    state.llm_cfg.lock().unwrap().clone()
}

#[tauri::command]
fn set_llm_config(state: State<'_, AppState>, cfg: LlmConfig) -> Result<LlmConfig, String> {
    let cleaned = LlmConfig {
        base_url: cfg.base_url.trim().trim_end_matches('/').to_string(),
        model: cfg.model.trim().to_string(),
        api_key: cfg.api_key.trim().to_string(),
    };
    save_llm_cfg(&state.cfg_path, &cleaned)?;
    *state.llm_cfg.lock().unwrap() = cleaned.clone();
    Ok(cleaned)
}

#[tauri::command]
async fn send_message(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    text: String,
) -> Result<SendReplyPayload, String> {
    let cleaned = text.trim().to_string();
    if cleaned.is_empty() {
        return Err("消息不能为空".to_string());
    }

    let win_ctx = window_watch::get_active_window();
    let win_title = win_ctx.as_ref().map(|w| w.title.clone());
    let _ = state.engine.wake_if_sleeping().await;

    let (hormone_snapshot, memories, history, mut cfg, interr_ev, blush_breakthrough, idiolect, comfort_highlight) = {
        let mut h = state.hormones.lock().unwrap();
        let prev_streak = h.streak_coax;
        h.tick();
        if h.is_fake_blocked() {
            return Ok(build_quick_reply(
                &state,
                &h,
                "（背过身抱臂，拒收了你的消息）……现在不想听你说话。".to_string(),
                "其实只要你轻轻拉我一下衣角，我立刻就回头。".to_string(),
                "blocked",
                false,
                None,
            ));
        }
        let is_perf = matches!(
            cleaned.as_str(),
            "嗯" | "嗯嗯" | "哦" | "哦哦" | "好" | "好的" | "行" | "知道了" | "随便" | "呵" | "ok" | "1"
        );
        if h.current_buff() == Some("stamp_penalty") && is_perf {
            return Ok(build_quick_reply(
                &state,
                &h,
                "（指尖轻点你屏幕上的暗红印章）惩罚期还没过呢，不准发敷衍词！重新好好说一遍。".to_string(),
                "看你被我抓包乖乖改口的样子，怎么这么可爱。".to_string(),
                "none",
                false,
                None,
            ));
        }
        let interr_ev = h.on_user_message(&cleaned);
        if let Some(ref w) = win_ctx {
            if interr_ev == InterrogationEvent::None {
                h.on_window_activity(w.category);
            }
        }
        let blush = interr_ev == InterrogationEvent::Cleared
            || (h.mood == MoodMode::Shy && h.streak_coax >= 2 && h.streak_coax > prev_streak);
        let db = state.db.lock().unwrap();
        if let Some(ref w) = win_title {
            db.record_activity("window", w);
        }
        let _ = db.append_message("user", &cleaned, h.mood.tag());
        db.maybe_extract_memory(&cleaned);
        let _ = db.record_catchphrases(&cleaned);
        if let Some((content, due)) = emotion::extract_reminder(&cleaned) {
            let _ = db.add_reminder(&content, &due);
        }
        let idiolect: Vec<(String, String, String)> = db
            .list_idiolect()
            .into_iter()
            .map(|i| (i.phrase, i.meaning, i.source))
            .collect();
        let comfort_highlight = if emotion::is_low_mood(&cleaned) {
            db.pick_random_highlight().map(|hl| hl.content)
        } else {
            None
        };
        let memories = db.recall_relevant_memories(&cleaned, 6);
        let history = db.recent_messages(18).unwrap_or_default();
        let _ = db.save_hormones(&h);
        let cfg = state.llm_cfg.lock().unwrap().clone();
        (h.clone(), memories, history, cfg, interr_ev, blush, idiolect, comfort_highlight)
    };

    if let Some(ep) = state.engine.endpoint_url() {
        if cfg.api_key.is_empty()
            && (cfg.base_url.is_empty() || cfg.base_url.starts_with("http://127.0.0.1"))
        {
            cfg.base_url = ep;
        }
    }

    let good_news = emotion::is_good_news(&cleaned);
    let low_mood = emotion::is_low_mood(&cleaned);

    let gen = generate_reply(
        &cfg,
        &hormone_snapshot,
        &memories,
        &history,
        &cleaned,
        win_title.as_deref(),
        None,
        0,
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

    let final_reply = if interr_ev == InterrogationEvent::FailedBlocked {
        format!(
            "{}\n（转过身把你的对话框拉黑了 5 分钟）……别跟我说话了。",
            gen.reply
        )
    } else {
        gen.reply
    };

    let (updated_hormones, total_messages, unlocked_milestones, milestone_triggered) = {
        let mut h = state.hormones.lock().unwrap();
        if h.truth_serum_charges > 0 {
            h.truth_serum_charges -= 1;
        }
        h.mood = if interr_ev == InterrogationEvent::Cleared || blush_breakthrough {
            MoodMode::Shy
        } else if interr_ev == InterrogationEvent::FailedBlocked {
            MoodMode::Pout
        } else if h.interrogation_left > 0 {
            MoodMode::Yandere
        } else if h.cold_war_lock > 0 && gen.mood != MoodMode::Yandere {
            MoodMode::Pout
        } else {
            gen.mood
        };
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &final_reply, h.mood.tag(), &gen.inner_os);
        if good_news {
            let _ = db.add_highlight(&cleaned, &final_reply);
        }
        let milestone_triggered = db.check_and_unlock_milestone();
        let unlocked_milestones = db.load_unlocked_milestones();
        let total_messages = db.count_total_messages();
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
        (h.clone(), total_messages, unlocked_milestones, milestone_triggered)
    };

    let interr_event_str = match interr_ev {
        InterrogationEvent::None => "none",
        InterrogationEvent::Started => "started",
        InterrogationEvent::Cleared => "cleared",
        InterrogationEvent::FailedBlocked => "blocked",
    };

    let mood_str = format!("{:?}", updated_hormones.mood).to_lowercase();
    let mood_label = updated_hormones.mood.label_zh().to_string();
    let heart_rate_bpm = updated_hormones.heart_rate_bpm();
    let interrogation_left = updated_hormones.interrogation_left;
    let fake_block_remaining_sec = updated_hormones.fake_block_remaining_sec();
    let active_buff = updated_hormones.current_buff().map(|s| s.to_string());
    let buff_remaining_sec = updated_hormones.buff_remaining_sec();
    let truth_serum_charges = updated_hormones.truth_serum_charges;
    let total_coax_wins = updated_hormones.total_coax_wins;

    Ok(SendReplyPayload {
        reply: final_reply,
        inner_os: gen.inner_os,
        mood: mood_str,
        mood_label,
        from_llm: gen.from_llm,
        hormones: updated_hormones,
        total_messages,
        unlocked_milestones,
        milestone_triggered,
        heart_rate_bpm,
        interrogation_left,
        fake_block_remaining_sec,
        interrogation_event: interr_event_str.to_string(),
        active_buff,
        buff_remaining_sec,
        truth_serum_charges,
        total_coax_wins,
        blush_breakthrough,
    })
}

#[tauri::command]
fn touch_pet(state: State<'_, AppState>, part: String) -> TouchPayload {
    let mut h = state.hormones.lock().unwrap();
    h.tick();
    let (reaction, inner_os) = h.on_pet_touch(&part);
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&h);
    let heart_rate_bpm = h.heart_rate_bpm();
    let interrogation_left = h.interrogation_left;
    TouchPayload {
        reaction: reaction.to_string(),
        inner_os: inner_os.to_string(),
        mood: format!("{:?}", h.mood).to_lowercase(),
        hormones: h.clone(),
        heart_rate_bpm,
        interrogation_left,
    }
}

#[tauri::command]
fn beg_forgive(state: State<'_, AppState>) -> SendReplyPayload {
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
    build_quick_reply(&state, &h, reaction, os, "cleared", true, milestone)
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
fn use_item(state: State<'_, AppState>, item: String) -> SendReplyPayload {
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
    build_quick_reply(&state, &h, reply, os, "none", false, None)
}

#[tauri::command]
fn release_corner(state: State<'_, AppState>) -> SendReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    let (reply, os) = h.release_corner();
    let reply = reply.to_string();
    let os = os.to_string();
    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reply, "[shy]", &os);
        let _ = db.save_hormones(&h);
    }
    build_quick_reply(&state, &h, reply, os, "none", true, None)
}

#[tauri::command]
fn resolve_stare_game(state: State<'_, AppState>, won: bool) -> SendReplyPayload {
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
    build_quick_reply(
        &state,
        &h,
        reply,
        os,
        if won { "cleared" } else { "none" },
        won,
        None,
    )
}

#[tauri::command]
fn report_deleted_draft(
    state: State<'_, AppState>,
    char_count: usize,
    had_taboo: bool,
) -> SendReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    h.adrenaline = (h.adrenaline + 12.0).min(100.0);
    let (reply, os) = if had_taboo {
        h.cortisol = (h.cortisol + 14.0).min(100.0);
        h.mood = MoodMode::Yandere;
        (
            format!("……别删啊。刚才那 {} 个字里带刺的词我都看见了，不敢发出来吗？", char_count),
            "幸好你删掉了……不然我今晚肯定睡不着。",
        )
    } else {
        h.mood = MoodMode::Tsundere;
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
    build_quick_reply(&state, &h, reply, os, "none", false, None)
}

#[tauri::command]
fn trigger_note_now(app: tauri::AppHandle, state: State<'_, AppState>) {
    let note_opt = {
        let h = state.hormones.lock().unwrap();
        let away = (state.fourth_wall.lock().unwrap().peak_away_sec / 60).max(12);
        let text = h.craft_sticky_note(away, false, None);
        let mood = format!("{:?}", h.mood).to_lowercase();
        let db = state.db.lock().unwrap();
        db.create_sticky_note(&text, &mood)
    };
    if let Some(note) = note_opt {
        show_note_window(&app, &note);
    }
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
    let payload = {
        let h = state.hormones.lock().unwrap();
        let line = h.craft_peek_line(win_ctx.as_ref().map(|w| w.category), None, 0);
        let mood = if h.mood == MoodMode::Yandere {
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
        h.mood = MoodMode::Shy;
        h.adrenaline = (h.adrenaline + 10.0).min(100.0);
        let bpm = h.heart_rate_bpm();
        let interr = h.interrogation_left;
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
                "interrogation_left": interr,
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
    h.mood = MoodMode::Shy;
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
fn start_co_presence(state: State<'_, AppState>, minutes: u64, task: String) -> SendReplyPayload {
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
    h.mood = MoodMode::Happy;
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
    build_quick_reply(&state, &h, reply, os, "none", false, None)
}

#[tauri::command]
fn finish_co_presence(state: State<'_, AppState>, outcome: String) -> SendReplyPayload {
    let mut h = state.hormones.lock().unwrap();
    let task = h.co_presence_task.take().unwrap_or_else(|| "刚才的事".to_string());
    h.co_presence_until_utc = None;
    let (reply, os) = match outcome.as_str() {
        "win" => {
            h.trust_base = (h.trust_base + 2.5).min(100.0);
            h.dopamine = (h.dopamine + 24.0).min(100.0);
            h.endorphin = (h.endorphin + 20.0).min(100.0);
            h.mood = MoodMode::Happy;
            let r = format!(
                "（嘴角压都压不住，还要强装淡定）切，「{}」对你来说不本来就小菜一碟吗？……好啦，干得漂亮，我偷偷收进你的高光罐子了，快详细跟我说说！",
                task
            );
            let db = state.db.lock().unwrap();
            let _ = db.add_highlight(&format!("搞定了「{}」", task), &r);
            (r, "我的人就是最厉害的。")
        }
        "tired" => {
            h.oxytocin = (h.oxytocin + 18.0).min(100.0);
            h.cortisol = (h.cortisol - 14.0).max(0.0);
            h.mood = MoodMode::Happy;
            (
                format!("（轻轻蹭了蹭你的指尖）辛苦啦，「{}」已经很努力了。现在不准再想了，先歇会儿，我在呢。", task),
                "真想直接抱住他充电。",
            )
        }
        _ => {
            h.mood = MoodMode::Tsundere;
            ("行，收工了就过来陪我说话，刚才我可乖乖没打扰你。".to_string(), "终于肯理我了！")
        }
    };
    let os = os.to_string();
    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &reply, h.mood.tag(), &os);
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
    }
    build_quick_reply(&state, &h, reply, os, "none", false, None)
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
) -> Option<SendReplyPayload> {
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
    Some(build_quick_reply(&state, &h, reaction, os, "none", true, milestone))
}

#[tauri::command]
fn hide_main(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

#[tauri::command]
fn enter_calm(app: tauri::AppHandle, state: State<'_, AppState>, hours: Option<i64>) {
    let mut h = state.hormones.lock().unwrap();
    h.enter_calm_shelter(hours.unwrap_or(24).clamp(1, 72));
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&h);
    db.sync_archive_backup(&h);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle, state: State<'_, AppState>) {
    state.engine.stop();
    let h = state.hormones.lock().unwrap();
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&h);
    db.sync_archive_backup(&h);
    app.exit(0);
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

            let db_path = data_dir.join("liubendou_memory.db");
            let cfg_path = data_dir.join("llm_config.json");
            let (store, restored) =
                MemoryStore::open_with_archives(&db_path, archive_paths, lock_meta_paths)
                    .expect("failed to open sqlite memory store");
            let _ = store.purge_corrupted_messages();
            let mut initial_hormones = store.load_hormones().unwrap_or_default();

            if restored {
                initial_hormones.on_reunited_after_uninstall();
                store.record_uninstall_reunion();
            } else if store.count_total_messages() == 0 {
                // Opt-in by default for privacy: users can enable clipboard reactions in the UI.
                initial_hormones.clipboard_peek_enabled = false;
                let _ = store.append_message_with_os(
                    "assistant",
                    "终于肯把我放出来了？先说好，我只是顺路待在你桌面上，才不是专门等你。",
                    "tsundere",
                    "其实刚开机就在偷看你会不会先点开我。",
                );
            }

            let llm_cfg = load_llm_cfg(&cfg_path);
            let roamer_ctrl = Arc::new(roamer::RoamerController::new(true));
            app.manage(AppState {
                hormones: Mutex::new(initial_hormones),
                llm_cfg: Mutex::new(llm_cfg),
                db: Mutex::new(store),
                engine: Arc::clone(&engine),
                cfg_path,
                media: Mutex::new(MediaTracker::default()),
                fourth_wall: Mutex::new(FourthWallState::default()),
                roamer: Arc::clone(&roamer_ctrl),
                dream_busy: Arc::new(AtomicBool::new(false)),
            });
            roamer::spawn_roamer_loop(app.handle().clone(), roamer_ctrl);
            sync::spawn_relay_poll_loop(app.handle().clone());

            // System tray
            let show_item = MenuItem::with_id(app, "show", "唤醒六本豆", true, None::<&str>)?;
            let calm_item = MenuItem::with_id(app, "calm24", "静静（躲进托盘 24 小时）", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &calm_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("六本豆 · Liubendou Companion")
                .on_menu_event(move |app_handle, event| match event.id.as_ref() {
                    "show" => {
                        let st = app_handle.state::<AppState>();
                        st.hormones.lock().unwrap().leave_calm_shelter();
                        if let Some(w) = app_handle.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "calm24" => {
                        let st = app_handle.state::<AppState>();
                        let mut h = st.hormones.lock().unwrap();
                        h.enter_calm_shelter(24);
                        let db = st.db.lock().unwrap();
                        let _ = db.save_hormones(&h);
                        db.sync_archive_backup(&h);
                        if let Some(w) = app_handle.get_webview_window("main") {
                            let _ = w.hide();
                        }
                    }
                    "quit" => {
                        engine_for_tray.stop();
                        let st = app_handle.state::<AppState>();
                        let h = st.hormones.lock().unwrap();
                        let db = st.db.lock().unwrap();
                        let _ = db.save_hormones(&h);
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
                        if let Some(w) = tray.app_handle().get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app);

            // Launch local llama-server sidecar in background (auto Vulkan -> CPU fallback)
            let engine_boot = Arc::clone(&engine);
            let app_boot = app.handle().clone();
            let res_boot = resource_dir.clone();
            let data_boot = data_dir.clone();
            tauri::async_runtime::spawn(async move {
                engine_boot.start_auto(res_boot, data_boot).await;
                let _ = app_boot.emit("engine-status", engine_boot.get_status());
            });

            // Periodic loop: 10s fast tick (opt-in clipboard tease & buff expiry) + 30s hormone/window/peek/AFK-note tick
            let app_tick = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(Duration::from_secs(10));
                let mut fast_tick: u64 = 0;
                let mut tick_count: u64 = 0;
                loop {
                    interval.tick().await;
                    fast_tick += 1;
                    let st = app_tick.state::<AppState>();

                    // 10s: Opt-in clipboard tease (2-48 CJK chars only, skips URLs/tokens/passwords)
                    let clip_snip = {
                        let enabled = {
                            let h = st.hormones.lock().unwrap();
                            h.clipboard_peek_enabled && !h.is_in_dnd() && !h.is_fake_blocked()
                        };
                        if enabled {
                            let mut fw = st.fourth_wall.lock().unwrap();
                            window_watch::get_clipboard_change(&mut fw.last_clipboard_seq)
                        } else {
                            None
                        }
                    };
                    if let Some(snip) = clip_snip {
                        let should_tease = {
                            let mut h = st.hormones.lock().unwrap();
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
                            let main_focused = app_tick
                                .get_webview_window("main")
                                .and_then(|w| w.is_focused().ok())
                                .unwrap_or(false);
                            if main_focused {
                                let _ = app_tick.emit(
                                    "clipboard-tease",
                                    serde_json::json!({ "line": line }),
                                );
                            } else if st.hormones.lock().unwrap().fourth_wall_enabled {
                                let p = {
                                    let mut fw = st.fourth_wall.lock().unwrap();
                                    fw.peek_seq += 1;
                                    let p = PeekPayload {
                                        line,
                                        mood: "yandere".to_string(),
                                        seq: fw.peek_seq,
                                    };
                                    fw.pending_peek = Some(p.clone());
                                    p
                                };
                                show_peek_window(&app_tick, &p);
                            }
                        }
                    }

                    // 10s: Check prop buff expiration (including 15-min cider sober-up denial)
                    let expired_buff = st.hormones.lock().unwrap().expire_buff_if_needed();
                    if let Some(ref buff) = expired_buff {
                        let _ = app_tick.emit("buff-expired", buff);
                        if buff == "drunk" {
                            let (h_snap, bpm, interr, total) = {
                                let mut h = st.hormones.lock().unwrap();
                                h.mood = MoodMode::Tsundere;
                                let db = st.db.lock().unwrap();
                                let msg = "（突然坐直清了清嗓子，耳根还残着一点红）……刚才那 15 分钟是系统 Bug！我绝对没喝醉，也没说过任何软话，你全部忘掉！";
                                let os = "完蛋……希望他没截屏……";
                                let _ = db.append_message_with_os("assistant", msg, "[tsundere]", os);
                                let _ = db.save_hormones(&h);
                                (h.clone(), h.heart_rate_bpm(), h.interrogation_left, db.count_total_messages())
                            };
                            let _ = app_tick.emit(
                                "proactive-ping",
                                serde_json::json!({
                                    "reply": "（突然坐直清了清嗓子，耳根还残着一点红）……刚才那 15 分钟是系统 Bug！我绝对没喝醉，也没说过任何软话，你全部忘掉！",
                                    "inner_os": "完蛋……希望他没截屏……",
                                    "mood": "tsundere",
                                    "hormones": h_snap,
                                    "heart_rate_bpm": bpm,
                                    "interrogation_left": interr,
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
                    let idle_sec = window_watch::get_idle_seconds();

                    // AFK return sticky note (>= 12 minutes away)
                    let away_note_minutes: Option<u64> = {
                        let mut fw = st.fourth_wall.lock().unwrap();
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
                            let mut h = st.hormones.lock().unwrap();
                            if h.fourth_wall_enabled && !h.is_in_dnd() {
                                h.last_note_date = Some(Local::now().format("%Y-%m-%d").to_string());
                                let text = h.craft_sticky_note(mins, false, None);
                                let mood = format!("{:?}", h.mood).to_lowercase();
                                let db = st.db.lock().unwrap();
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
                            show_note_window(&app_tick, &note);
                        }
                    }

                    // Edge-peeking check (6-minute cooldown when main is unfocused/hidden)
                    let main_visible = app_tick
                        .get_webview_window("main")
                        .and_then(|w| w.is_visible().ok())
                        .unwrap_or(true);
                    let main_focused = app_tick
                        .get_webview_window("main")
                        .and_then(|w| w.is_focused().ok())
                        .unwrap_or(false);

                    let peek_to_show: Option<PeekPayload> = {
                        let mut h = st.hormones.lock().unwrap();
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
                            && ((!main_visible && chat_idle_sec >= 240)
                                || (in_distraction && chat_idle_sec >= 300));

                        if should_peek {
                            h.last_peek_utc = Some(now);
                            let line = h.craft_peek_line(win.as_ref().map(|w| w.category), None, 0);
                            let mood = if h.mood == MoodMode::Yandere {
                                "yandere".to_string()
                            } else {
                                "tsundere".to_string()
                            };
                            let mut fw = st.fourth_wall.lock().unwrap();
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
                        show_peek_window(&app_tick, &p);
                    }

                    let (tick_payload, ping_msg) = {
                        let mut h = st.hormones.lock().unwrap();
                        h.tick();
                        if let Some(ref w) = win {
                            h.on_window_activity(w.category);
                        }
                        let db = st.db.lock().unwrap();
                        if let Some(ref w) = win {
                            db.record_activity("window", &w.title);
                        }
                        let ping = h
                            .try_proactive_ping(win.as_ref().map(|w| w.category), None)
                            .map(|(msg, os)| {
                                let _ = db.append_message_with_os("assistant", &msg, h.mood.tag(), os);
                                (
                                    msg,
                                    os.to_string(),
                                    format!("{:?}", h.mood).to_lowercase(),
                                    h.clone(),
                                    h.heart_rate_bpm(),
                                    h.interrogation_left,
                                    db.count_total_messages(),
                                )
                            });
                        let _ = db.save_hormones(&h);
                        if tick_count % 20 == 0 {
                            db.sync_archive_backup(&h);
                        }
                        let payload = HormoneTickPayload {
                            heart_rate_bpm: h.heart_rate_bpm(),
                            interrogation_left: h.interrogation_left,
                            fake_block_remaining_sec: h.fake_block_remaining_sec(),
                            active_buff: h.current_buff().map(|s| s.to_string()),
                            buff_remaining_sec: h.buff_remaining_sec(),
                            truth_serum_charges: h.truth_serum_charges,
                            total_coax_wins: h.total_coax_wins,
                            hormones: h.clone(),
                            active_window_category: win.as_ref().map(|w| w.category.to_string()),
                            active_window_title: win.as_ref().map(|w| truncate_title(&w.title, 28)),
                        };
                        (payload, ping)
                    };
                    let _ = app_tick.emit("hormones-updated", tick_payload);
                    if let Some((msg, os, mood, h, bpm, interr, total)) = ping_msg {
                        let _ = app_tick.emit(
                            "proactive-ping",
                            serde_json::json!({
                                "reply": msg,
                                "inner_os": os,
                                "mood": mood,
                                "hormones": h,
                                "heart_rate_bpm": bpm,
                                "interrogation_left": interr,
                                "total_messages": total
                            }),
                        );
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap_state,
            get_engine_status,
            get_llm_config,
            set_llm_config,
            send_message,
            touch_pet,
            beg_forgive,
            set_fourth_wall,
            set_clipboard_peek,
            use_item,
            release_corner,
            resolve_stare_game,
            report_deleted_draft,
            trigger_peek_now,
            get_pending_peek,
            dismiss_peek,
            trigger_note_now,
            trigger_doodle_now,
            get_active_note,
            tear_sticky_note,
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
            start_co_presence,
            finish_co_presence,
            get_secrets,
            get_diaries,
            generate_today_diary,
            record_diary_peek,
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
            hide_main,
            enter_calm,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Liubendou Companion");
}
