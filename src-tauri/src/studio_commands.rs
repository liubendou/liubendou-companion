//! v0.10.0 控制中心、记忆档案馆、多脑引擎与诊断备份命令集（独立模块，减轻 lib.rs 膨胀）

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::brain::{self, BrainConfig, BrainTestResult};
use crate::diag::{self, DiagEntry};
use crate::memory_v10::MemoryRecord;
use crate::sidecar::EngineStatus;
use crate::{updater, winmgr, AppState};

#[derive(Debug, Clone, Serialize)]
pub struct DiagOverview {
    pub app_version: String,
    pub channel: String,
    pub total_ram_mb: u64,
    pub low_ram: bool,
    pub db_path: String,
    pub total_messages: u64,
    pub total_memories: u64,
    pub pinned_memories: u64,
    pub mtmd_present: bool,
    pub mmproj_present: bool,
    pub engine: EngineStatus,
    pub brain_label: String,
    pub open_windows: Vec<String>,
    pub logs: Vec<DiagEntry>,
}

fn detect_mtmd_dll() -> bool {
    let candidates = [
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("resources").join("bin").join("mtmd.dll"))),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("bin").join("mtmd.dll"))),
        Some(std::path::PathBuf::from("resources").join("bin").join("mtmd.dll")),
    ];
    candidates.into_iter().flatten().any(|p| p.exists())
}

#[tauri::command]
pub async fn open_studio_window(app: AppHandle, tab: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || winmgr::open_studio_blocking(&app, tab.as_deref()))
        .await
        .map_err(|e| format!("启动控制中心线程失败: {}", e))?
}

#[tauri::command]
pub fn close_studio_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window("studio") {
        let _ = w.destroy();
        diag::info("winmgr", "已关闭并销毁 studio 控制中心");
    }
}

#[tauri::command]
pub fn get_brain_config(state: State<'_, AppState>) -> BrainConfig {
    let db = state.db.lock().unwrap();
    brain::load_brain_config(&db)
}

#[tauri::command]
pub fn save_brain_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: BrainConfig,
) -> BrainConfig {
    let saved = {
        let db = state.db.lock().unwrap();
        brain::save_brain_config(&db, &config)
    };
    let label = brain::active_brain_label(&saved);
    diag::info("brain", format!("切换大脑模式 -> {} ({})", saved.mode, label));
    let _ = app.emit("brain-config-updated", serde_json::json!({ "config": saved, "label": label }));
    saved
}

#[tauri::command]
pub async fn test_brain_connection(
    base_url: String,
    api_key: String,
    model: String,
) -> Result<BrainTestResult, String> {
    let res = brain::test_connection(&base_url, &api_key, &model).await;
    if res.ok {
        diag::info("brain", format!("测速通过: {}", res.detail));
    } else {
        diag::warn("brain", format!("测速失败: {}", res.detail));
    }
    Ok(res)
}

#[tauri::command]
pub fn list_memories_archive(
    state: State<'_, AppState>,
    query: Option<String>,
    kind: Option<String>,
    pinned_only: Option<bool>,
    limit: Option<usize>,
) -> Vec<MemoryRecord> {
    state.db.lock().unwrap().list_memories_archive(
        query.as_deref().unwrap_or(""),
        kind.as_deref().unwrap_or("all"),
        pinned_only.unwrap_or(false),
        limit.unwrap_or(150),
    )
}

#[tauri::command]
pub fn add_manual_memory(
    state: State<'_, AppState>,
    kind: String,
    content: String,
    pinned: bool,
) -> Result<MemoryRecord, String> {
    let rec = state
        .db
        .lock()
        .unwrap()
        .add_manual_memory(&kind, &content, pinned)?;
    diag::info("memory", format!("新增记忆 #{} ({}, pinned={})", rec.id, rec.kind, rec.pinned));
    Ok(rec)
}

#[tauri::command]
pub fn update_memory(
    state: State<'_, AppState>,
    id: i64,
    content: Option<String>,
    kind: Option<String>,
    pinned: Option<bool>,
) -> Result<MemoryRecord, String> {
    state
        .db
        .lock()
        .unwrap()
        .update_memory(id, content.as_deref(), kind.as_deref(), pinned)
}

#[tauri::command]
pub fn delete_memory(state: State<'_, AppState>, id: i64) -> bool {
    let ok = state.db.lock().unwrap().delete_memory(id);
    if ok {
        diag::info("memory", format!("已删除记忆 #{}", id));
    }
    ok
}

#[tauri::command]
pub fn get_diag_overview(app: AppHandle, state: State<'_, AppState>) -> DiagOverview {
    let (db_path, total_messages, (total_memories, pinned_memories), brain_label) = {
        let db = state.db.lock().unwrap();
        let b = brain::load_brain_config(&db);
        (
            db.db_path_string(),
            db.count_total_messages(),
            db.count_memories_total(),
            brain::active_brain_label(&b),
        )
    };
    let mut open_windows: Vec<String> = app.webview_windows().keys().cloned().collect();
    open_windows.sort();
    DiagOverview {
        app_version: updater::APP_VERSION.to_string(),
        channel: updater::detect_channel().to_string(),
        total_ram_mb: state.engine.total_ram_mb(),
        low_ram: state.engine.is_low_ram(),
        db_path,
        total_messages,
        total_memories,
        pinned_memories,
        mtmd_present: detect_mtmd_dll(),
        mmproj_present: state.engine.has_vision_mmproj(),
        engine: state.engine.get_status(),
        brain_label,
        open_windows,
        logs: diag::snapshot(160),
    }
}

#[tauri::command]
pub fn clear_diag_logs() {
    diag::clear();
    diag::info("diag", "诊断日志已清空");
}

#[tauri::command]
pub fn create_manual_snapshot(state: State<'_, AppState>) -> Result<String, String> {
    let path = state.db.lock().unwrap().create_manual_db_snapshot()?;
    diag::info("backup", format!("已创建手动快照: {}", path));
    Ok(path)
}

#[tauri::command]
pub fn export_memories_json(state: State<'_, AppState>) -> Result<String, String> {
    let db = state.db.lock().unwrap();
    let list = db.list_memories_archive("", "all", false, 5000);
    let payload = serde_json::json!({
        "app": "Liubendou",
        "version": updater::APP_VERSION,
        "exported_at": chrono::Local::now().to_rfc3339(),
        "count": list.len(),
        "memories": list,
    });
    serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())
}
