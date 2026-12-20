//! v0.7.0 统一 Tauri 命令入口（避免继续膨胀 lib.rs）

use chrono::{Duration as ChronoDur, Local, Utc};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::dream;
use crate::memory::FriendPostcardMeta;
use crate::memory_v7::{
    ConstellationGraph, DreamItem, ParallelActivity, RoomSummary, TimeCapsule,
};
use crate::sync::{self, SyncResult, SyncStatus};
use crate::AppState;

#[tauri::command]
pub fn get_room_summary(state: State<'_, AppState>) -> RoomSummary {
    let trust = state.hormones.lock().unwrap().trust_base;
    let db = state.db.lock().unwrap();
    db.get_room_summary(trust)
}

#[tauri::command]
pub fn list_dreams(state: State<'_, AppState>) -> Vec<DreamItem> {
    state.db.lock().unwrap().list_dreams(30)
}

#[tauri::command]
pub fn mark_dream_read(app: AppHandle, state: State<'_, AppState>, id: i64) {
    state.db.lock().unwrap().mark_dream_read(id);
    let _ = app.emit("room-updated", ());
}

#[tauri::command]
pub fn list_parallel_life(state: State<'_, AppState>) -> Vec<ParallelActivity> {
    state.db.lock().unwrap().list_parallel_activities(30)
}

#[tauri::command]
pub fn get_constellation_graph(state: State<'_, AppState>) -> ConstellationGraph {
    state.db.lock().unwrap().build_constellation_graph()
}

struct DreamBusyGuard<'a>(&'a std::sync::atomic::AtomicBool);

impl Drop for DreamBusyGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

pub async fn execute_sleep_cycle(app: &AppHandle) -> Result<DreamItem, String> {
    let state = app.state::<AppState>();
    if state
        .dream_busy
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("六本豆正在小睡整理记忆，请稍等几秒…".to_string());
    }
    let _busy_guard = DreamBusyGuard(&state.dream_busy);

    let h_snap = state.hormones.lock().unwrap().clone();
    let (recent, acts, highlights, secrets, cur_cnt) = {
        let db = state.db.lock().unwrap();
        let today = Local::now().format("%Y-%m-%d").to_string();
        let recent = db.recent_messages(12).unwrap_or_default();
        let acts = db.get_activities_for_date(&today);
        let highlights = db.list_highlights();
        let secrets = db.list_secret_exchange();
        let cur_cnt = db.count_total_messages();
        (recent, acts, highlights, secrets, cur_cnt)
    };

    let (cfg, llm_ready, woke_from_sleep, _) = crate::brain::resolve_ready_llm(app, true).await;

    let res = dream::run_sleep_consolidation(
        &cfg,
        &h_snap,
        &recent,
        &acts,
        &highlights,
        &secrets,
        llm_ready,
    )
    .await;

    if woke_from_sleep && state.engine.sleep_now() {
        let _ = app.emit("engine-status", state.engine.get_status());
    }

    let saved = {
        let db = state.db.lock().unwrap();
        for (kind, label, detail) in &res.nodes {
            db.upsert_memory_node(kind, label, detail, &res.mood);
        }
        for (from, to, rel) in &res.edges {
            db.add_memory_edge(from, to, rel);
        }
        db.set_kv("last_dream_utc", &Utc::now().to_rfc3339());
        db.set_kv("last_dream_msg_count", &cur_cnt.to_string());
        db.add_dream(&res.title, &res.content, &res.mood, res.is_draft)
    };

    let item = saved.ok_or_else(|| "保存梦境失败".to_string())?;
    let _ = app.emit("dream-created", &item);
    let _ = app.emit("room-updated", ());
    crate::desktop::notify_background_event(
        &app,
        "🌙",
        "他刚揉掉了一张梦稿",
        &item.title,
        "sleepy",
    );
    Ok(item)
}

#[tauri::command]
pub async fn trigger_dream_now(app: AppHandle) -> Result<DreamItem, String> {
    execute_sleep_cycle(&app).await
}

// --- 时间胶囊 ---
#[tauri::command]
pub fn list_time_capsules(state: State<'_, AppState>) -> Vec<TimeCapsule> {
    state.db.lock().unwrap().list_time_capsules()
}

#[tauri::command]
pub fn create_time_capsule(
    app: AppHandle,
    state: State<'_, AppState>,
    title: String,
    user_letter: String,
    days: i64,
) -> Result<TimeCapsule, String> {
    let clamped = days.clamp(1, 3650);
    let unlock_dt = Utc::now() + ChronoDur::days(clamped);
    let unlock_str = unlock_dt.to_rfc3339();
    let his_promise = format!(
        "（按下暗红火漆印）说好了，{} 天后的 {} 才能一起拆开「{}」。那天不管你换了几台电脑、忙成什么样，我都会在这个阁楼里等你。到那天要是敢忘掉，我可要把你的名字念一百遍。",
        clamped,
        unlock_dt.with_timezone(&Local).format("%Y年%m月%d日"),
        title.trim()
    );
    let db = state.db.lock().unwrap();
    let cap = db
        .create_time_capsule(&title, &user_letter, &his_promise, &unlock_str)
        .ok_or_else(|| "请填写标题和信件内容".to_string())?;
    let _ = app.emit("room-updated", ());
    Ok(cap)
}

#[tauri::command]
pub fn open_time_capsule(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
) -> Result<TimeCapsule, String> {
    let cap = state.db.lock().unwrap().open_time_capsule(id)?;
    let _ = app.emit("room-updated", ());
    Ok(cap)
}

// --- 活体物理桌面小狗 ---
#[tauri::command]
pub fn get_roamer_enabled(state: State<'_, AppState>) -> bool {
    state.roamer.is_enabled()
}

#[tauri::command]
pub fn set_roamer_enabled(app: AppHandle, state: State<'_, AppState>, enabled: bool) {
    state.roamer.set_enabled(&app, enabled);
    state
        .db
        .lock()
        .unwrap()
        .set_kv("roamer_enabled", if enabled { "1" } else { "0" });
}

#[tauri::command]
pub fn roamer_set_drag(state: State<'_, AppState>, dragging: bool) {
    state.roamer.set_dragging(dragging);
}

#[tauri::command]
pub fn roamer_click(app: AppHandle, state: State<'_, AppState>) {
    if let Some(note_text) = state.roamer.on_pet_click() {
        let _ = app.emit("roamer-open-note", note_text);
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.set_focus();
        }
    }
}

#[tauri::command]
pub fn roamer_drop_note_now(state: State<'_, AppState>, text: Option<String>) {
    let body = text.unwrap_or_else(|| "笨蛋，少盯着别人窗口看，点开我一下会怎样！".to_string());
    state.roamer.offer_note(body);
}

#[tauri::command]
pub fn focus_main_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

// --- 传呼机 / 双机同魂 / 好友串门 ---
#[tauri::command]
pub async fn get_sync_status(state: State<'_, AppState>) -> Result<SyncStatus, String> {
    let reachable = sync::check_relay_health().await;
    let db = state.db.lock().unwrap();
    Ok(sync::build_status_snapshot(&db, reachable))
}

#[tauri::command]
pub async fn pair_sync_passphrase(
    app: AppHandle,
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<SyncStatus, String> {
    let status = {
        let db = state.db.lock().unwrap();
        sync::save_passphrase(&db, &passphrase)?;
        sync::build_status_snapshot(&db, false)
    };
    let reachable = sync::check_relay_health().await;
    let _ = app.emit("room-updated", ());
    Ok(SyncStatus {
        relay_reachable: reachable,
        ..status
    })
}

#[tauri::command]
pub fn unpair_sync(app: AppHandle, state: State<'_, AppState>) -> SyncStatus {
    let db = state.db.lock().unwrap();
    sync::clear_credentials(&db);
    let _ = app.emit("room-updated", ());
    sync::build_status_snapshot(&db, false)
}

#[tauri::command]
pub async fn sync_soul_now(app: AppHandle) -> Result<SyncResult, String> {
    sync::sync_soul_now(&app).await
}

#[tauri::command]
pub fn set_friend_visit_enabled(state: State<'_, AppState>, enabled: bool) {
    state
        .db
        .lock()
        .unwrap()
        .set_kv("friend_visit_enabled", if enabled { "1" } else { "0" });
}

#[tauri::command]
pub async fn send_friend_postcard(
    state: State<'_, AppState>,
    to_code: String,
    message: String,
    card_kind: Option<String>,
    stamp: Option<String>,
) -> Result<(), String> {
    let nick = {
        let h = state.hormones.lock().unwrap();
        if h.user_nickname.trim().is_empty() {
            "朋友家的六本豆".to_string()
        } else {
            format!("{}家的六本豆", h.user_nickname.trim())
        }
    };
    sync::send_friend_postcard_v2(&to_code, &nick, &message, card_kind, stamp).await
}

#[tauri::command]
pub fn list_friend_postcards(state: State<'_, AppState>) -> Vec<FriendPostcardMeta> {
    state.db.lock().unwrap().list_friend_postcards_v2()
}

#[tauri::command]
pub fn mark_postcards_seen(app: AppHandle, state: State<'_, AppState>) {
    state.db.lock().unwrap().mark_postcards_seen();
    let _ = app.emit("room-updated", ());
}

#[tauri::command]
pub fn trigger_demo_friend_visit(app: AppHandle, state: State<'_, AppState>) -> Option<FriendPostcardMeta> {
    let pc = state.db.lock().unwrap().add_friend_postcard_v2(
        0,
        "隔壁窗台的小白狗",
        "汪！路过你们阁楼窗户，闻到台灯下有苹果酒和苹果派的味道～借个火！",
        "happy",
        "snack_bomb",
        "偷塞小饼干",
        chrono::Utc::now().timestamp(),
    );
    if let Some(ref p) = pc {
        let _ = app.emit("friend-visit", p);
        let _ = app.emit("room-updated", ());
    }
    pc
}
