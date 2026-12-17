#![allow(dead_code)]

pub mod emotion;
pub mod llm;
pub mod memory;
pub mod persona;
pub mod sidecar;
pub mod window_watch;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, State};

use crate::emotion::HormoneState;
use crate::llm::{LlmConfig, generate_reply};
use crate::memory::{ChatMessage, MemoryStore, MilestoneEvent};
use crate::sidecar::{EmbeddedLlmManager, EngineStatus};

pub struct AppState {
    pub hormones: Mutex<HormoneState>,
    pub llm_cfg: Mutex<LlmConfig>,
    pub db: Mutex<MemoryStore>,
    pub engine: Arc<EmbeddedLlmManager>,
    pub cfg_path: PathBuf,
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
}

#[derive(Debug, Clone, Serialize)]
pub struct SendReplyPayload {
    pub reply: String,
    pub inner_os: String,
    pub mood: String,
    pub from_llm: bool,
    pub hormones: HormoneState,
    pub total_messages: u64,
    pub unlocked_milestones: Vec<u64>,
    pub milestone_triggered: Option<MilestoneEvent>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TouchPayload {
    pub reaction: String,
    pub mood: String,
    pub hormones: HormoneState,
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
    let mut hormones = state.hormones.lock().unwrap();
    hormones.tick();
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&hormones);
    let messages = db.recent_messages(60).unwrap_or_default();
    let total_messages = db.count_total_messages();
    let unlocked_milestones = db.load_unlocked_milestones();
    let llm_cfg = state.llm_cfg.lock().unwrap().clone();
    let restored_from_archive = hormones.restored_from_archive;

    Ok(BootstrapPayload {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        hormones: hormones.clone(),
        messages,
        engine: state.engine.get_status(),
        llm_cfg,
        restored_from_archive,
        total_messages,
        unlocked_milestones,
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
async fn send_message(state: State<'_, AppState>, text: String) -> Result<SendReplyPayload, String> {
    let cleaned = text.trim().to_string();
    if cleaned.is_empty() {
        return Err("消息不能为空".to_string());
    }

    let _ = state.engine.wake_if_sleeping().await;

    let (hormone_snapshot, memories, history, mut cfg) = {
        let mut h = state.hormones.lock().unwrap();
        h.tick();
        let _ = h.on_user_message(&cleaned);
        let db = state.db.lock().unwrap();
        let _ = db.append_message("user", &cleaned, h.mood.tag());
        db.maybe_extract_memory(&cleaned);
        let memories = db.recall_relevant_memories(&cleaned, 6);
        let history = db.recent_messages(18).unwrap_or_default();
        let _ = db.save_hormones(&h);
        let cfg = state.llm_cfg.lock().unwrap().clone();
        (h.clone(), memories, history, cfg)
    };

    if let Some(ep) = state.engine.endpoint_url() {
        if cfg.api_key.is_empty()
            && (cfg.base_url.is_empty() || cfg.base_url.starts_with("http://127.0.0.1"))
        {
            cfg.base_url = ep;
        }
    }

    let gen = generate_reply(
        &cfg,
        &hormone_snapshot,
        &memories,
        &history,
        &cleaned,
        None,
        None,
        0,
        &[],
        false,
        false,
        None,
    )
    .await;

    if gen.needs_cpu_fallback {
        let _ = state.engine.force_cpu_fallback();
    }

    let (updated_hormones, total_messages, unlocked_milestones, milestone_triggered) = {
        let mut h = state.hormones.lock().unwrap();
        h.mood = gen.mood;
        let db = state.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &gen.reply, gen.mood.tag(), &gen.inner_os);
        let milestone_triggered = db.check_and_unlock_milestone();
        let unlocked_milestones = db.load_unlocked_milestones();
        let total_messages = db.count_total_messages();
        let _ = db.save_hormones(&h);
        db.sync_archive_backup(&h);
        (h.clone(), total_messages, unlocked_milestones, milestone_triggered)
    };

    Ok(SendReplyPayload {
        reply: gen.reply,
        inner_os: gen.inner_os,
        mood: gen.mood.tag().to_string(),
        from_llm: gen.from_llm,
        hormones: updated_hormones,
        total_messages,
        unlocked_milestones,
        milestone_triggered,
    })
}

#[tauri::command]
fn touch_pet(state: State<'_, AppState>, part: String) -> TouchPayload {
    let mut h = state.hormones.lock().unwrap();
    h.tick();
    let (mood_tag, line) = h.on_pet_touch(&part);
    let db = state.db.lock().unwrap();
    let _ = db.save_hormones(&h);
    TouchPayload {
        reaction: line.to_string(),
        mood: mood_tag.to_string(),
        hormones: h.clone(),
    }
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
                let _ = store.append_message_with_os(
                    "assistant",
                    "终于肯把我放出来了？先说好，我只是顺路待在你桌面上，才不是专门等你。",
                    "tsundere",
                    "其实刚开机就在偷看你会不会先点开我。",
                );
            }

            let llm_cfg = load_llm_cfg(&cfg_path);
            app.manage(AppState {
                hormones: Mutex::new(initial_hormones),
                llm_cfg: Mutex::new(llm_cfg),
                db: Mutex::new(store),
                engine: Arc::clone(&engine),
                cfg_path,
            });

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

            // Periodic hormone tick (every 60s)
            let app_tick = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(Duration::from_secs(60));
                loop {
                    interval.tick().await;
                    let st = app_tick.state::<AppState>();
                    let snapshot = {
                        let mut h = st.hormones.lock().unwrap();
                        h.tick();
                        let _ = st.db.lock().unwrap().save_hormones(&h);
                        h.clone()
                    };
                    let _ = app_tick.emit("hormones-updated", snapshot);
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
            hide_main,
            enter_calm,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Liubendou Companion");
}
