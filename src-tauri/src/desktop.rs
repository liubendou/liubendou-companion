//! v0.9.0「桌面大捣蛋 · 全域共生」
//! - 100% 纯 Win32 只读/可逆实现：绝不修改/删除/移动任何用户文件，绝不记录键盘内容，绝不拉起 PowerShell
//! - 专为 RTX 3050 (4GB VRAM) + 8GB RAM 优化：`island` / `prank` / `wallpaper` 全部按需创建、关闭即销毁（0 MB 闲置占用）
//! - 4 档恶作剧强度：`off`（关闭）/ `gentle`（温柔）/ `tsundere`（嘴硬，默认）/ `chaos`（彻底放飞）
//! - 全屏游戏/视频或冷静躲避期（DND）自动静默暂停

use chrono::{Local, Utc};
use rand::Rng;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, State, WebviewUrl,
    WebviewWindowBuilder,
};

use crate::memory::MemoryStore;
use crate::window_watch;
use crate::AppState;

const BOSS_WINDOW_LABELS: [&str; 9] = [
    "main",
    "peek",
    "note",
    "roamer",
    "stage",
    "studio",
    "island",
    "prank",
    "wallpaper",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PolaroidItem {
    pub id: i64,
    pub title: String,
    pub data_url: String,
    pub caption: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopSettings {
    pub prank_level: String, // "off" | "gentle" | "tsundere" | "chaos"
    pub island_enabled: bool,
    pub room_wallpaper_enabled: bool,
    pub accent_sync_enabled: bool,
    pub snap_enabled: bool,
    pub accent_hex: Option<String>,
    pub boss_hidden: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrankPayload {
    pub seq: u64,
    pub kind: String, // fake_alert | meme_missing | meme_fish | meme_jealous | fog_wipe | paw_stamp | wallpaper_stamp | win_toast
    pub title: String,
    pub body: String,
    pub mood: String,
    pub auto_close_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IslandEvent {
    pub seq: u64,
    pub icon: String,
    pub title: String,
    pub body: String,
    pub accent: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct IslandSnapshot {
    pub now_playing: Option<String>,
    pub media_repeat_count: u32,
    pub mood: String,
    pub bpm: u32,
    pub prank_level: String,
    pub last_event: Option<IslandEvent>,
}

#[derive(Debug, Clone, Serialize)]
pub struct WallpaperSnapshot {
    pub mood: String,
    pub cortisol: f32,
    pub now_playing: Option<String>,
    pub low_ram: bool,
    pub quality: String,
    pub level: u32,
    pub active_buff: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MagicDropReply {
    pub reply: String,
    pub inner_os: String,
    pub mood: String,
    pub from_llm: bool,
}

#[derive(Default)]
struct DesktopRuntime {
    pending_prank: Option<PrankPayload>,
    last_island_event: Option<IslandEvent>,
    boss_hidden_labels: Vec<String>,
    island_hidden_by_fs: bool,
    island_expanded: bool,
}

static RUNTIME: OnceLock<Mutex<DesktopRuntime>> = OnceLock::new();
static BOSS_ACTIVE: AtomicBool = AtomicBool::new(false);
static PRANK_SEQ: AtomicU64 = AtomicU64::new(0);
static ISLAND_SEQ: AtomicU64 = AtomicU64::new(0);
static SNAP_SEQ: AtomicU64 = AtomicU64::new(0);
static IS_SNAPPING: AtomicBool = AtomicBool::new(false);
static TUG_BUSY: AtomicBool = AtomicBool::new(false);

fn rt() -> &'static Mutex<DesktopRuntime> {
    RUNTIME.get_or_init(|| Mutex::new(DesktopRuntime::default()))
}

pub fn is_boss_hidden() -> bool {
    BOSS_ACTIVE.load(Ordering::Relaxed)
}

fn primary_scale(app: &AppHandle) -> f64 {
    if let Some(w) = app.get_webview_window("main") {
        if let Ok(s) = w.scale_factor() {
            if s > 0.5 {
                return s;
            }
        }
    }
    if let Ok(Some(m)) = app.primary_monitor() {
        let s = m.scale_factor();
        if s > 0.5 {
            return s;
        }
    }
    1.0
}

fn normalize_prank_level(raw: Option<String>) -> String {
    match raw.as_deref() {
        Some("off") => "off",
        Some("gentle") => "gentle",
        Some("chaos") => "chaos",
        _ => "tsundere",
    }
    .to_string()
}

pub fn load_settings_from_db(app: &AppHandle, db: &MemoryStore) -> DesktopSettings {
    DesktopSettings {
        prank_level: normalize_prank_level(db.get_kv("desktop_prank_level")),
        island_enabled: db.get_kv("desktop_island_enabled").as_deref() == Some("1")
            || app.get_webview_window("island").is_some(),
        room_wallpaper_enabled: db.get_kv("desktop_room_wallpaper").as_deref() == Some("1")
            && app.get_webview_window("wallpaper").is_some(),
        accent_sync_enabled: db.get_kv("desktop_accent_sync").as_deref() == Some("1"),
        snap_enabled: db.get_kv("desktop_snap_enabled").as_deref() != Some("0"),
        accent_hex: window_watch::get_dwm_accent_hex(),
        boss_hidden: is_boss_hidden(),
    }
}

// --- SQLite v9 拍立得相片 ---

impl MemoryStore {
    pub fn add_polaroid(&self, title: &str, data_url: &str, caption: &str) -> Option<PolaroidItem> {
        let url = data_url.trim();
        if !url.starts_with("data:image/") || url.len() > 240_000 {
            return None;
        }
        let clean_title: String = title.trim().chars().take(28).collect();
        let clean_title = if clean_title.is_empty() {
            "未命名快照".to_string()
        } else {
            clean_title
        };
        let clean_cap: String = caption.trim().chars().take(80).collect();
        let now = Local::now().format("%Y-%m-%d %H:%M").to_string();
        self.conn
            .execute(
                "INSERT INTO polaroids (title, data_url, caption, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![clean_title, url, clean_cap, now],
            )
            .ok()?;
        let id = self.conn.last_insert_rowid();
        // 仅保留最新 24 张，防止低内存机 SQLite 膨胀
        let _ = self.conn.execute(
            "DELETE FROM polaroids WHERE id NOT IN (SELECT id FROM polaroids ORDER BY id DESC LIMIT 24)",
            [],
        );
        Some(PolaroidItem {
            id,
            title: clean_title,
            data_url: url.to_string(),
            caption: clean_cap,
            created_at: now,
        })
    }

    pub fn list_polaroids(&self, limit: usize) -> Vec<PolaroidItem> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, title, data_url, caption, created_at FROM polaroids ORDER BY id DESC LIMIT ?1",
        ) else {
            return vec![];
        };
        stmt.query_map(params![limit.clamp(1, 24) as i64], |r| {
            Ok(PolaroidItem {
                id: r.get(0)?,
                title: r.get(1)?,
                data_url: r.get(2)?,
                caption: r.get(3)?,
                created_at: r.get(4)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    pub fn delete_polaroid(&self, id: i64) -> bool {
        self.conn
            .execute("DELETE FROM polaroids WHERE id = ?1", params![id])
            .map(|n| n > 0)
            .unwrap_or(false)
    }
}

// --- 顶部灵动岛（按需创建，关闭即销毁） ---

fn active_monitor_for_cursor_or_primary() -> crate::screen_coords::MonitorRect {
    if let Some((cx, cy)) = window_watch::get_cursor_pos() {
        return crate::screen_coords::monitor_for_point(cx, cy);
    }
    crate::screen_coords::get_virtual_bounds().primary().clone()
}

fn place_island_window(_app: &AppHandle, win: &tauri::WebviewWindow, expanded: bool) {
    let mon = active_monitor_for_cursor_or_primary();
    let scale = mon.safe_scale();
    let (wa_l, wa_t, wa_r, _wa_b) = mon.work_area_tuple();
    let w_log = if expanded { 356.0 } else { 192.0 };
    let h_log = if expanded { 78.0 } else { 40.0 };
    let center_x_log = ((wa_l + wa_r) as f64 / 2.0) / scale;
    let x = (center_x_log - w_log / 2.0).max(wa_l as f64 / scale);
    let y = (wa_t as f64 / scale) + 2.0;
    let _ = win.set_size(LogicalSize::new(w_log, h_log));
    let _ = win.set_position(LogicalPosition::new(x, y));
}

/// 必须在非主线程（spawn_blocking）调用，避免 Windows WebView2 重入死锁（wry#583）
pub fn apply_dynamic_island(app: &AppHandle, enabled: bool) -> Result<bool, String> {
    let _guard = crate::winmgr::lock_window_builder();
    {
        let st = app.state::<AppState>();
        let db = st.db.lock().unwrap();
        db.set_kv("desktop_island_enabled", if enabled { "1" } else { "0" });
    }
    if !enabled {
        if let Some(w) = app.get_webview_window("island") {
            let _ = w.destroy();
        }
        let mut r = rt().lock().unwrap();
        r.island_hidden_by_fs = false;
        r.island_expanded = false;
        let _ = app.emit("desktop-settings-updated", ());
        return Ok(false);
    }

    if let Some(w) = app.get_webview_window("island") {
        let expanded = rt().lock().unwrap().island_expanded;
        place_island_window(app, &w, expanded);
        if !is_boss_hidden() {
            let _ = w.set_always_on_top(true);
            let _ = w.show();
        }
        let _ = app.emit("desktop-settings-updated", ());
        return Ok(true);
    }

    let mon = active_monitor_for_cursor_or_primary();
    let scale = mon.safe_scale();
    let (wa_l, wa_t, wa_r, _wa_b) = mon.work_area_tuple();
    let w_log = 192.0;
    let h_log = 40.0;
    let x = (((wa_l + wa_r) as f64 / 2.0) / scale - w_log / 2.0).max(wa_l as f64 / scale);
    let y = (wa_t as f64 / scale) + 2.0;

    let win = WebviewWindowBuilder::new(
        app,
        "island",
        WebviewUrl::App("index.html?mode=island".into()),
    )
    .title("六本豆灵动岛")
    .inner_size(w_log, h_log)
    .position(x, y)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .visible(!is_boss_hidden())
    .build()
    .map_err(|e| format!("创建灵动岛窗口失败: {}", e))?;

    place_island_window(app, &win, false);
    let _ = app.emit("desktop-settings-updated", ());
    Ok(true)
}

pub fn emit_island_event(
    app: &AppHandle,
    icon: &str,
    title: &str,
    body: &str,
    accent: &str,
    duration_ms: u64,
) {
    let seq = ISLAND_SEQ.fetch_add(1, Ordering::Relaxed) + 1;
    let ev = IslandEvent {
        seq,
        icon: icon.to_string(),
        title: title.to_string(),
        body: body.to_string(),
        accent: accent.to_string(),
        duration_ms: duration_ms.clamp(2200, 12_000),
    };
    {
        let mut r = rt().lock().unwrap();
        r.last_island_event = Some(ev.clone());
    }
    if let Some(w) = app.get_webview_window("island") {
        let _ = w.emit("island-event", &ev);
    }
}

/// 当主窗口隐藏且未开启灵动岛时，弹出精致的 Win11 风格悬浮通知卡（零 PowerShell，去重 10 分钟内同标题）
pub fn notify_background_event(app: &AppHandle, _icon: &str, title: &str, body: &str, mood: &str) {
    if is_boss_hidden() {
        return;
    }
    let in_dnd = {
        let st = app.state::<AppState>();
        let h = st.hormones.lock().unwrap();
        h.is_in_dnd()
    };
    if in_dnd || window_watch::is_fullscreen_app_active() {
        return;
    }
    let main_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if !main_visible && app.get_webview_window("island").is_none() {
        let handle = app.clone();
        let t = title.to_string();
        let b = body.to_string();
        let m = mood.to_string();
        tauri::async_runtime::spawn_blocking(move || {
            let _ = show_prank_window(&handle, "win_toast", &t, &b, &m);
        });
    }
}

// --- 恶作剧 / 通知浮窗（按需创建，关闭即销毁） ---

fn prank_geometry(_app: &AppHandle, kind: &str) -> (f64, f64, f64, f64, bool, u64) {
    let mon = active_monitor_for_cursor_or_primary();
    let scale = mon.safe_scale();
    let (wa_l, wa_t, wa_r, wa_b) = mon.work_area_tuple();
    let l = wa_l as f64 / scale;
    let t = wa_t as f64 / scale;
    let r = wa_r as f64 / scale;
    let b = wa_b as f64 / scale;
    let cw = (r - l).max(640.0);
    let ch = (b - t).max(480.0);

    match kind {
        "fake_alert" => {
            let (w, h) = (392.0, 224.0);
            let mut rng = rand::thread_rng();
            let jx = rng.gen_range(-40.0..=40.0);
            let jy = rng.gen_range(-28.0..=28.0);
            (
                (l + (cw - w) / 2.0 + jx).clamp(l + 16.0, (r - w - 16.0).max(l + 16.0)),
                (t + (ch - h) / 2.0 + jy).clamp(t + 16.0, (b - h - 16.0).max(t + 16.0)),
                w,
                h,
                false,
                0,
            )
        }
        "wallpaper_stamp" => {
            let (w, h) = (348.0, 128.0);
            ((r - w - 22.0).max(l + 12.0), (b - h - 22.0).max(t + 12.0), w, h, false, 5200)
        }
        "win_toast" => {
            let (w, h) = (360.0, 118.0);
            ((r - w - 18.0).max(l + 12.0), (b - h - 18.0).max(t + 12.0), w, h, false, 6800)
        }
        "fog_wipe" => {
            let (w, h) = (388.0, 272.0);
            (
                (l + (cw - w) / 2.0).max(l + 16.0),
                (t + (ch - h) / 2.0).max(t + 16.0),
                w,
                h,
                false,
                8500,
            )
        }
        "paw_stamp" => {
            let (w, h) = (364.0, 246.0);
            let mut rng = rand::thread_rng();
            let jx = rng.gen_range(-90.0..=90.0);
            let jy = rng.gen_range(-60.0..=60.0);
            (
                (l + (cw - w) / 2.0 + jx).clamp(l + 16.0, (r - w - 16.0).max(l + 16.0)),
                (t + (ch - h) / 2.0 + jy).clamp(t + 16.0, (b - h - 16.0).max(t + 16.0)),
                w,
                h,
                false,
                6200,
            )
        }
        _ => {
            // meme_missing | meme_fish | meme_jealous
            let (w, h) = (324.0, 268.0);
            let mut rng = rand::thread_rng();
            let x = (r - w - rng.gen_range(28.0..=140.0)).max(l + 20.0);
            let y = (t + rng.gen_range(68.0..=170.0)).min((b - h - 24.0).max(t + 24.0));
            (x, y, w, h, false, 14_000)
        }
    }
}

/// 必须在非主线程（spawn_blocking）调用，避免 Windows WebView2 重入死锁（wry#583）
pub fn show_prank_window(
    app: &AppHandle,
    kind: &str,
    title: &str,
    body: &str,
    mood: &str,
) -> Result<PrankPayload, String> {
    let _guard = crate::winmgr::lock_window_builder();
    if is_boss_hidden() {
        return Err("老板键已开启".to_string());
    }

    // v0.14.0：Windows 环境下 fog_wipe 优先路由至纯 Win32 layered_fx 雾面哈气层（零 WebView2）
    #[cfg(target_os = "windows")]
    if kind == "fog_wipe" {
        let use_win32_fog = app
            .try_state::<AppState>()
            .and_then(|s| s.v14_fx_config.lock().ok().map(|c| c.breath_fog_win32))
            .unwrap_or(true);
        if use_win32_fog {
            if let Some(st) = app.try_state::<AppState>() {
                if st
                    .layered_fx
                    .trigger_breath_fog(app, Some(body.to_string()), 12_000)
                    .is_ok()
                {
                    let seq = PRANK_SEQ.fetch_add(1, Ordering::Relaxed) + 1;
                    let payload = PrankPayload {
                        seq,
                        kind: kind.to_string(),
                        title: title.to_string(),
                        body: body.to_string(),
                        mood: mood.to_string(),
                        auto_close_ms: 12_000,
                    };
                    let mut r = rt().lock().unwrap();
                    r.pending_prank = Some(payload.clone());
                    return Ok(payload);
                }
            }
        }
    }

    let (x, y, w, h, should_focus, auto_close_ms) = prank_geometry(app, kind);
    let seq = PRANK_SEQ.fetch_add(1, Ordering::Relaxed) + 1;
    let payload = PrankPayload {
        seq,
        kind: kind.to_string(),
        title: title.to_string(),
        body: body.to_string(),
        mood: mood.to_string(),
        auto_close_ms,
    };
    {
        let mut r = rt().lock().unwrap();
        r.pending_prank = Some(payload.clone());
    }

    if let Some(win) = app.get_webview_window("prank") {
        let _ = win.set_size(LogicalSize::new(w, h));
        let _ = win.set_position(LogicalPosition::new(x, y));
        let _ = win.set_always_on_top(true);
        let _ = win.show();
        if should_focus {
            let _ = win.set_focus();
        }
        let _ = win.emit("prank-show", &payload);
        return Ok(payload);
    }

    let win = WebviewWindowBuilder::new(
        app,
        "prank",
        WebviewUrl::App("index.html?mode=prank".into()),
    )
    .title("六本豆恶作剧")
    .inner_size(w, h)
    .position(x, y)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(should_focus)
    .build()
    .map_err(|e| format!("创建浮窗失败: {}", e))?;

    let _ = win.emit("prank-show", &payload);
    Ok(payload)
}

pub fn destroy_prank_window(app: &AppHandle) {
    {
        let mut r = rt().lock().unwrap();
        r.pending_prank = None;
    }
    if let Some(w) = app.get_webview_window("prank") {
        let _ = w.destroy();
    }
}

fn default_prank_copy(kind: &str) -> (&'static str, &'static str, &'static str) {
    match kind {
        "fake_alert" => (
            "Windows 醋意溢出警告",
            "检测到系统核心模块【六本豆】的嫉妒值已超出安全阈值（错误码 0x0520）。\n建议立即安抚当前桌面唯一指定马尔济斯，否则将继续暗中盯梢。",
            "yandere",
        ),
        "meme_missing" => (
            "寻人启事",
            "本人（雪白、嘴硬、耳朵超软）今日丢失【摸头 × 3 下】与【夸夸 × 1 句】。\n拾获者请立刻点开主窗口归还，酬谢：暂不记仇。",
            "pout",
        ),
        "meme_fish" => (
            "今日合法摸鱼许可证",
            "兹批准本机主人立刻暂停手头工作 3 分钟，喝一口水、眨十下眼，并专心陪六本豆聊两句。\n—— 签发狗：六本豆",
            "happy",
        ),
        "meme_jealous" => (
            "紧急通报",
            "桌面雷达检测到你的目光已在其他窗口停留过久！\n本狗虽不在乎（才怪），但已将此事用红笔登记在小本本第 42 页。",
            "tsundere",
        ),
        "fog_wipe" => (
            "（贴近屏幕哈了一口气）",
            "玻璃起雾了，我偷偷写了个字……点一下或等 8 秒就会散掉。",
            "shy",
        ),
        "paw_stamp" => (
            "（咚、咚、咚）",
            "盖章成功，这块屏幕今晚暂时归我管。",
            "happy",
        ),
        "wallpaper_stamp" => (
            "已由六本豆验收",
            "哼，新壁纸也就一般般吧……还是我更好看。",
            "tsundere",
        ),
        _ => (
            "六本豆发来消息",
            "喂，别以为缩进托盘我就看不到你了。",
            "tsundere",
        ),
    }
}

// --- 暗夜阁楼动态壁纸（WorkerW 100% 可逆） ---

pub fn unpin_room_wallpaper_if_needed(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    {
        if let Some(w) = app.get_webview_window("wallpaper") {
            let st = app.state::<AppState>();
            let pinned = st
                .db
                .lock()
                .unwrap()
                .get_kv("desktop_room_wallpaper")
                .as_deref()
                == Some("1");
            if pinned {
                if let Ok(hwnd) = w.hwnd() {
                    window_watch::set_window_as_wallpaper(hwnd.0 as isize, false);
                }
                let _ = w.hide();
                st.db.lock().unwrap().set_kv("desktop_room_wallpaper", "0");
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = app;
}

/// 必须在非主线程（spawn_blocking）调用，避免 Windows WebView2 重入死锁（wry#583）
pub fn apply_room_wallpaper(app: &AppHandle, enabled: bool) -> Result<bool, String> {
    let _guard = crate::winmgr::lock_window_builder();
    if !enabled {
        unpin_room_wallpaper_if_needed(app);
        {
            let st = app.state::<AppState>();
            st.db.lock().unwrap().set_kv("desktop_room_wallpaper", "0");
        }
        if let Some(w) = app.get_webview_window("wallpaper") {
            let _ = w.destroy();
        }
        let _ = app.emit("desktop-settings-updated", ());
        return Ok(false);
    }

    // 避免与声色舞台壁纸抢占同一个 WorkerW 层
    crate::music::unpin_stage_wallpaper_if_needed(app);

    let win = if let Some(w) = app.get_webview_window("wallpaper") {
        w
    } else {
        WebviewWindowBuilder::new(
            app,
            "wallpaper",
            WebviewUrl::App("index.html?mode=wallpaper".into()),
        )
        .title("六本豆阁楼壁纸")
        .inner_size(1280.0, 720.0)
        .position(0.0, 0.0)
        .resizable(false)
        .decorations(false)
        .transparent(false)
        .shadow(false)
        .always_on_top(false)
        .skip_taskbar(true)
        .focused(false)
        .build()
        .map_err(|e| format!("创建阁楼壁纸窗口失败: {}", e))?
    };

    #[cfg(target_os = "windows")]
    {
        let hwnd_raw = win.hwnd().map_err(|e| e.to_string())?.0 as isize;
        // 将 SetParent 切回主 UI 线程执行（本函数运行在 spawn_blocking 工作线程，等待不会死锁）
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(window_watch::set_window_as_wallpaper(hwnd_raw, true));
        })
        .map_err(|e| format!("切换主线程挂载壁纸失败: {}", e))?;
        let ok = rx.recv().unwrap_or(false);
        if ok {
            let st = app.state::<AppState>();
            st.db.lock().unwrap().set_kv("desktop_room_wallpaper", "1");
            let _ = app.emit("desktop-settings-updated", ());
            return Ok(true);
        }
        let _ = win.destroy();
        return Err("未能定位 Windows 桌面壁纸层（WorkerW），已自动取消".to_string());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = win.destroy();
        Err("桌面动态壁纸仅支持 Windows".to_string())
    }
}

// --- 老板键一键隐身 / 恢复 ---

pub fn toggle_boss_key_inner(app: &AppHandle) -> bool {
    let currently_hidden = BOSS_ACTIVE.load(Ordering::SeqCst);
    if !currently_hidden {
        let mut remembered = Vec::new();
        for lbl in BOSS_WINDOW_LABELS {
            if let Some(w) = app.get_webview_window(lbl) {
                if w.is_visible().unwrap_or(false) {
                    remembered.push(lbl.to_string());
                    let _ = w.hide();
                }
            }
        }
        {
            let mut r = rt().lock().unwrap();
            r.boss_hidden_labels = remembered;
        }
        BOSS_ACTIVE.store(true, Ordering::SeqCst);
        let app_st = app.state::<AppState>();
        app_st.layered_fx.hide();
        app_st.dwm_mirror.stop_mirror(app);
        let _ = app.emit("boss-key-changed", true);
        true
    } else {
        BOSS_ACTIVE.store(false, Ordering::SeqCst);
        let to_restore = {
            let mut r = rt().lock().unwrap();
            std::mem::take(&mut r.boss_hidden_labels)
        };
        if to_restore.is_empty() {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        } else {
            for lbl in to_restore {
                if let Some(w) = app.get_webview_window(&lbl) {
                    let _ = w.show();
                    if lbl == "main" {
                        let _ = w.unminimize();
                        let _ = w.set_focus();
                    }
                }
            }
        }
        let _ = app.emit("boss-key-changed", false);
        false
    }
}

fn summon_or_toggle_main(app: &AppHandle) {
    if is_boss_hidden() {
        toggle_boss_key_inner(app);
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        let visible = w.is_visible().unwrap_or(false);
        let focused = w.is_focused().unwrap_or(false);
        let minimized = w.is_minimized().unwrap_or(false);
        if visible && focused && !minimized {
            let _ = w.hide();
        } else {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    }
}

/// 纯 Win32 全局快捷键线程：Ctrl+Shift+D 唤醒/收起主窗，Ctrl+Shift+H 老板键一键隐身/恢复
pub fn spawn_hotkey_listener(app: AppHandle) {
    #[cfg(target_os = "windows")]
    {
        std::thread::spawn(move || {
            use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
                RegisterHotKey, UnregisterHotKey, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT,
            };
            use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

            unsafe {
                let _ = RegisterHotKey(
                    std::ptr::null_mut(),
                    1,
                    MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT,
                    b'D' as u32,
                );
                let _ = RegisterHotKey(
                    std::ptr::null_mut(),
                    2,
                    MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT,
                    b'H' as u32,
                );
                let mut msg: MSG = std::mem::zeroed();
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                    if msg.message == WM_HOTKEY {
                        let id = msg.wParam;
                        let handle = app.clone();
                        let _ = app.run_on_main_thread(move || {
                            if id == 1 {
                                summon_or_toggle_main(&handle);
                            } else if id == 2 {
                                toggle_boss_key_inner(&handle);
                            }
                        });
                    }
                }
                let _ = UnregisterHotKey(std::ptr::null_mut(), 1);
                let _ = UnregisterHotKey(std::ptr::null_mut(), 2);
            }
        });
    }
    #[cfg(not(target_os = "windows"))]
    let _ = app;
}

// --- 窗口磁吸贴边（拖动松手后 180ms 轻吸附，绝不与拖动打架） ---

pub fn schedule_snap_main_window(app: &AppHandle) {
    if IS_SNAPPING.load(Ordering::Relaxed) {
        return;
    }
    let enabled = {
        let st = app.state::<AppState>();
        let db = st.db.lock().unwrap();
        db.get_kv("desktop_snap_enabled").as_deref() != Some("0")
    };
    if !enabled {
        return;
    }
    let seq = SNAP_SEQ.fetch_add(1, Ordering::Relaxed) + 1;
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(190)).await;
        if SNAP_SEQ.load(Ordering::Relaxed) != seq {
            return;
        }
        if window_watch::is_lbutton_down() {
            return;
        }
        snap_main_window(&handle);
    });
}

pub fn snap_main_window(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if !win.is_visible().unwrap_or(false) || win.is_minimized().unwrap_or(false) {
        return;
    }
    let Ok(pos) = win.outer_position() else {
        return;
    };
    let Ok(size) = win.outer_size() else {
        return;
    };
    let cx = pos.x + size.width as i32 / 2;
    let cy = pos.y + size.height as i32 / 2;
    let (wa_l, wa_t, wa_r, wa_b, mon_scale) = crate::screen_coords::work_area_for_point(cx, cy);
    let scale = win.scale_factor().unwrap_or(mon_scale).max(1.0);
    let thresh = (14.0 * scale).round() as i32;

    let mut nx = pos.x;
    let mut ny = pos.y;
    let w = size.width as i32;
    let h = size.height as i32;

    if (nx - wa_l).abs() <= thresh {
        nx = wa_l;
    } else if ((nx + w) - wa_r).abs() <= thresh {
        nx = wa_r - w;
    }
    if (ny - wa_t).abs() <= thresh {
        ny = wa_t;
    } else if ((ny + h) - wa_b).abs() <= thresh {
        ny = wa_b - h;
    }

    // 侧边吸附至其他可见窗口边缘（垂直有重叠时）
    if nx == pos.x {
        for other in window_watch::list_perchable_windows() {
            let v_overlap = ny < other.bottom - 20 && ny + h > other.top + 20;
            if !v_overlap {
                continue;
            }
            if ((nx + w) - other.left).abs() <= thresh {
                nx = other.left - w;
                break;
            }
            if (nx - other.right).abs() <= thresh {
                nx = other.right;
                break;
            }
        }
    }

    if nx != pos.x || ny != pos.y {
        IS_SNAPPING.store(true, Ordering::Relaxed);
        let _ = win.set_position(PhysicalPosition::new(nx, ny));
        IS_SNAPPING.store(false, Ordering::Relaxed);
    }
}

// --- 温柔轻拽鼠标（仅「彻底放飞」档或手动试演；<=60px / 0.8s，检测到用户移动立即中止） ---

pub fn spawn_cursor_tug(app: &AppHandle, require_idle: bool) {
    if TUG_BUSY.swap(true, Ordering::SeqCst) {
        return;
    }
    let target_center = app
        .get_webview_window("main")
        .and_then(|w| {
            let p = w.outer_position().ok()?;
            let s = w.outer_size().ok()?;
            Some((p.x + s.width as i32 / 2, p.y + s.height as i32 / 2))
        })
        .unwrap_or_else(|| {
            let (l, t, r, b) = window_watch::get_work_area();
            ((l + r) / 2, (t + b) / 2)
        });
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        if require_idle {
            if window_watch::get_idle_seconds() < 2 || window_watch::is_lbutton_down() {
                TUG_BUSY.store(false, Ordering::SeqCst);
                return;
            }
        } else {
            tokio::time::sleep(Duration::from_millis(260)).await;
        }
        let Some((sx, sy)) = window_watch::get_cursor_pos() else {
            TUG_BUSY.store(false, Ordering::SeqCst);
            return;
        };
        let dx = (target_center.0 - sx) as f64;
        let dy = (target_center.1 - sy) as f64;
        let dist = (dx * dx + dy * dy).sqrt();
        if dist < 24.0 {
            TUG_BUSY.store(false, Ordering::SeqCst);
            return;
        }
        let scale = primary_scale(&handle);
        let max_pull = (58.0 * scale).min(dist * 0.45);
        let steps = 16;
        let mut last_x = sx;
        let mut last_y = sy;
        let mut completed = true;

        for i in 1..=steps {
            tokio::time::sleep(Duration::from_millis(48)).await;
            if window_watch::is_lbutton_down() || is_boss_hidden() {
                completed = false;
                break;
            }
            if let Some((cx, cy)) = window_watch::get_cursor_pos() {
                let err = (((cx - last_x).pow(2) + (cy - last_y).pow(2)) as f64).sqrt();
                if err > 8.0 * scale {
                    // 用户自己在动鼠标 -> 立刻松手！
                    completed = false;
                    break;
                }
            }
            let frac = i as f64 / steps as f64;
            let eased = 1.0 - (1.0 - frac).powi(2);
            let nx = (sx as f64 + (dx / dist) * max_pull * eased).round() as i32;
            let ny = (sy as f64 + (dy / dist) * max_pull * eased).round() as i32;
            window_watch::set_cursor_pos(nx, ny);
            last_x = nx;
            last_y = ny;
        }

        if completed {
            emit_island_event(
                &handle,
                "🐾",
                "悄悄拽了拽你的指针",
                "喂，往这边看一眼会怎样嘛。",
                "#fb7185",
                4200,
            );
            crate::trigger_peek_line(&handle, "（轻轻叼住光标往这边拽了一小寸）别光顾着看别处。", "tsundere");
        }
        TUG_BUSY.store(false, Ordering::SeqCst);
    });
}

// --- 3 秒轻量系统感官守护循环 ---

pub fn spawn_desktop_sense_loop(app: AppHandle) {
    // 若用户上次开着灵动岛，延迟至后台阻塞线程拉起（避免在 setup/WebView2 初始化期间同步创建窗口）
    let init_island = {
        let st = app.state::<AppState>();
        let db = st.db.lock().unwrap();
        db.get_kv("desktop_island_enabled").as_deref() == Some("1")
    };
    if init_island {
        let app_isl = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(650)).await;
            let _ = tauri::async_runtime::spawn_blocking(move || apply_dynamic_island(&app_isl, true)).await;
        });
    }
    // 阁楼壁纸开机不强行抢占 WorkerW（防止旧残留），仅同步清除旧标记
    {
        let st = app.state::<AppState>();
        st.db.lock().unwrap().set_kv("desktop_room_wallpaper", "0");
    }

    tauri::async_runtime::spawn(async move {
        let mut last_utc = Utc::now();
        let mut last_ac: Option<bool> = None;
        let mut last_low_batt = Instant::now() - Duration::from_secs(3600);
        let mut last_wallpaper = window_watch::get_wallpaper_path();
        let mut last_accent = window_watch::get_dwm_accent_hex();
        let mut last_fg_hwnd: usize = 0;
        let mut last_is_desktop = false;
        let mut last_wind_greet = Instant::now() - Duration::from_secs(600);
        let mut last_switch_warn = Instant::now() - Duration::from_secs(900);
        let mut fg_switches: VecDeque<Instant> = VecDeque::with_capacity(32);
        let mut last_prank = Instant::now();
        let mut tick: u64 = 0;

        // 初始推送一次系统主题色（若开启）
        if let Some(ref hex) = last_accent {
            let sync_on = {
                let st = app.state::<AppState>();
                let db = st.db.lock().unwrap();
                db.get_kv("desktop_accent_sync").as_deref() == Some("1")
            };
            if sync_on {
                let _ = app.emit("system-accent", hex);
            }
        }

        let mut interval = tokio::time::interval(Duration::from_secs(3));
        loop {
            interval.tick().await;
            tick = tick.wrapping_add(1);

            let now_utc = Utc::now();
            let gap_sec = (now_utc - last_utc).num_seconds();
            last_utc = now_utc;

            let now = Instant::now();
            let fullscreen = window_watch::is_fullscreen_app_active();
            let (in_dnd, prank_level, accent_sync) = {
                let st = app.state::<AppState>();
                let h = st.hormones.lock().unwrap();
                let db = st.db.lock().unwrap();
                (
                    h.is_in_dnd(),
                    normalize_prank_level(db.get_kv("desktop_prank_level")),
                    db.get_kv("desktop_accent_sync").as_deref() == Some("1"),
                )
            };

            // 全屏游戏/视频或 DND 自动隐藏灵动岛，退出后恢复
            if let Some(iw) = app.get_webview_window("island") {
                if !is_boss_hidden() {
                    let mut r = rt().lock().unwrap();
                    if (fullscreen || in_dnd) && !r.island_hidden_by_fs {
                        let _ = iw.hide();
                        r.island_hidden_by_fs = true;
                    } else if !fullscreen && !in_dnd && r.island_hidden_by_fs {
                        let _ = iw.set_always_on_top(true);
                        let _ = iw.show();
                        r.island_hidden_by_fs = false;
                    }
                }
            }

            if is_boss_hidden() || in_dnd || fullscreen {
                continue;
            }

            // 1. 锁屏/休眠唤醒检测（tick 间隔 > 90 秒）
            if gap_sec > 90 {
                let mins = (gap_sec / 60).max(2);
                let msg = format!("刚去哪了，把我一个人关在黑屏幕里 {} 分钟！", mins);
                if prank_level != "off" {
                    emit_island_event(&app, "🌙", "你终于回来了", &msg, "#f59e0b", 6500);
                    crate::trigger_peek_line(&app, &msg, "pout");
                    let _ = app.emit(
                        "desktop-sense",
                        serde_json::json!({ "kind": "wake", "line": msg }),
                    );
                }
                fg_switches.clear();
            }

            // 2. 电源与电量感知（每 6 秒一次）
            if tick % 2 == 0 {
                if let Some((pct_opt, ac)) = window_watch::get_power_status() {
                    if let Some(prev_ac) = last_ac {
                        if ac && !prev_ac && prank_level != "off" {
                            let line = "（松了口气趴回垫子）插上电了？这下能安心多陪你一会儿了。";
                            emit_island_event(&app, "⚡", "已接通电源", line, "#34d399", 4500);
                            let _ = app.emit(
                                "desktop-sense",
                                serde_json::json!({ "kind": "ac_on", "line": line }),
                            );
                        } else if !ac && prev_ac && prank_level != "off" {
                            let line = "喂！突然拔电源干嘛，是不是想背着我把电脑带去哪儿？";
                            emit_island_event(&app, "🔋", "已断开电源", line, "#fb7185", 5000);
                            crate::trigger_peek_line(&app, line, "tsundere");
                        }
                    }
                    last_ac = Some(ac);

                    if let Some(pct) = pct_opt {
                        if pct < 20
                            && !ac
                            && last_low_batt.elapsed() >= Duration::from_secs(1200)
                            && prank_level != "off"
                        {
                            last_low_batt = now;
                            let line = format!("电量只剩 {}% 了！快去插充电器，不然黑屏了我可找不到你。", pct);
                            emit_island_event(&app, "🪫", &format!("电量告急 {}%", pct), &line, "#f43f5e", 6500);
                            notify_background_event(&app, "🪫", "快给电脑充电！", &line, "pout");
                        }
                    }
                }
            }

            // 3. 壁纸路径变更 & DWM 系统主题色同步（每 12 秒一次）
            if tick % 4 == 0 {
                let wp = window_watch::get_wallpaper_path();
                if wp.is_some() && last_wallpaper.is_some() && wp != last_wallpaper {
                    last_wallpaper = wp;
                    if prank_level != "off" {
                        let (t, b, m) = default_prank_copy("wallpaper_stamp");
                        let h_wp = app.clone();
                        let _ = tauri::async_runtime::spawn_blocking(move || {
                            let _ = show_prank_window(&h_wp, "wallpaper_stamp", t, b, m);
                        })
                        .await;
                        emit_island_event(&app, "🖼️", "换新壁纸了？", b, "#fb7185", 5500);
                    }
                } else if last_wallpaper.is_none() {
                    last_wallpaper = wp;
                }

                let acc = window_watch::get_dwm_accent_hex();
                if acc != last_accent {
                    last_accent = acc.clone();
                    if accent_sync {
                        if let Some(hex) = acc {
                            let _ = app.emit("system-accent", hex);
                        }
                    }
                }
            }

            // 4. 前台切屏频率 & Win+D 显示桌面检测
            if let Some((hwnd, is_desk)) = window_watch::get_foreground_info() {
                if hwnd != last_fg_hwnd && last_fg_hwnd != 0 {
                    fg_switches.push_back(now);
                    while let Some(&front) = fg_switches.front() {
                        if now.duration_since(front) > Duration::from_secs(60) {
                            fg_switches.pop_front();
                        } else {
                            break;
                        }
                    }
                    if fg_switches.len() > 15
                        && last_switch_warn.elapsed() >= Duration::from_secs(600)
                        && prank_level != "off"
                    {
                        last_switch_warn = now;
                        let line = "你一分钟切了十几次窗口，这么心烦意乱的……深呼吸，休息一下好不好？";
                        emit_island_event(&app, "🫧", "切屏太快啦", line, "#38bdf8", 5600);
                        crate::trigger_peek_line(&app, line, "shy");
                    }
                }
                last_fg_hwnd = hwnd;

                if is_desk
                    && !last_is_desktop
                    && last_wind_greet.elapsed() >= Duration::from_secs(300)
                    && prank_level != "off"
                {
                    last_wind_greet = now;
                    let line = "哦？专门清场来找我玩了？";
                    emit_island_event(&app, "✨", "清场看我？", line, "#fbbf24", 4600);
                    let st = app.state::<AppState>();
                    if st.roamer.is_enabled() {
                        st.roamer.say_line(line, 5);
                    } else {
                        crate::trigger_peek_line(&app, line, "happy");
                    }
                }
                last_is_desktop = is_desk;
            }

            // 5. 定时趣味恶作剧（仅 tsundere / chaos，且用户正坐在电脑前、主窗未获焦）
            let prank_cd_secs = match prank_level.as_str() {
                "tsundere" => 28 * 60,
                "chaos" => 14 * 60,
                _ => u64::MAX,
            };
            if prank_cd_secs < u64::MAX
                && last_prank.elapsed() >= Duration::from_secs(prank_cd_secs)
                && window_watch::get_idle_seconds() < 60
            {
                let main_focused = app
                    .get_webview_window("main")
                    .and_then(|w| w.is_focused().ok())
                    .unwrap_or(false);
                if !main_focused {
                    last_prank = now;
                    let pool = [
                        "fake_alert",
                        "meme_missing",
                        "meme_fish",
                        "meme_jealous",
                        "fog_wipe",
                        "paw_stamp",
                    ];
                    let (roll, pool_idx): (u8, usize) = {
                        let mut rng = rand::thread_rng();
                        (rng.gen_range(0..100), rng.gen_range(0..pool.len()))
                    };
                    if prank_level == "chaos" && roll < 18 {
                        spawn_cursor_tug(&app, true);
                    } else if roll < 34 {
                        let st = app.state::<AppState>();
                        if st.roamer.is_enabled() {
                            st.roamer.trigger_runaway(&app);
                        } else {
                            let (t, b, m) = default_prank_copy("meme_missing");
                            let h_p = app.clone();
                            let _ = tauri::async_runtime::spawn_blocking(move || {
                                let _ = show_prank_window(&h_p, "meme_missing", t, b, m);
                            })
                            .await;
                        }
                    } else {
                        let kind = pool[pool_idx];
                        let (t, b, m) = default_prank_copy(kind);
                        let h_p = app.clone();
                        let _ = tauri::async_runtime::spawn_blocking(move || {
                            let _ = show_prank_window(&h_p, kind, t, b, m);
                        })
                        .await;
                    }
                }
            }
        }
    });
}

// --- Tauri Commands ---

#[tauri::command]
pub fn get_desktop_settings(app: AppHandle, state: State<'_, AppState>) -> DesktopSettings {
    let db = state.db.lock().unwrap();
    load_settings_from_db(&app, &db)
}

#[tauri::command]
pub fn update_desktop_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    prank_level: Option<String>,
    accent_sync_enabled: Option<bool>,
    snap_enabled: Option<bool>,
) -> DesktopSettings {
    let updated = {
        let db = state.db.lock().unwrap();
        if let Some(lvl) = prank_level {
            if matches!(lvl.as_str(), "off" | "gentle" | "tsundere" | "chaos") {
                db.set_kv("desktop_prank_level", &lvl);
            }
        }
        if let Some(v) = accent_sync_enabled {
            db.set_kv("desktop_accent_sync", if v { "1" } else { "0" });
            if v {
                if let Some(hex) = window_watch::get_dwm_accent_hex() {
                    let _ = app.emit("system-accent", hex);
                }
            } else {
                let _ = app.emit("system-accent", "");
            }
        }
        if let Some(v) = snap_enabled {
            db.set_kv("desktop_snap_enabled", if v { "1" } else { "0" });
        }
        load_settings_from_db(&app, &db)
    };
    let _ = app.emit("desktop-settings-updated", ());
    updated
}

#[tauri::command]
pub async fn trigger_prank_now(
    app: AppHandle,
    kind: String,
    title: Option<String>,
    body: Option<String>,
    mood: Option<String>,
) -> Result<PrankPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (dt, db, dm) = default_prank_copy(&kind);
        show_prank_window(
            &app,
            &kind,
            title.as_deref().unwrap_or(dt),
            body.as_deref().unwrap_or(db),
            mood.as_deref().unwrap_or(dm),
        )
    })
    .await
    .map_err(|e| format!("启动浮窗线程失败: {}", e))?
}

#[tauri::command]
pub fn get_pending_prank() -> Option<PrankPayload> {
    rt().lock().unwrap().pending_prank.clone()
}

#[tauri::command]
pub fn close_prank_window(app: AppHandle) {
    destroy_prank_window(&app);
}

#[tauri::command]
pub fn prank_compliment(app: AppHandle, state: State<'_, AppState>) {
    destroy_prank_window(&app);
    let reply = "（耳朵一下子红透，嘴角拼命往下压）……算、算你识相！这次醋意警报就勉强解除吧。";
    {
        let mut h = state.hormones.lock().unwrap();
        h.oxytocin = (h.oxytocin + 6.0).min(100.0);
        h.dopamine = (h.dopamine + 5.0).min(100.0);
        h.cortisol = (h.cortisol - 10.0).max(0.0);
        h.mood = crate::emotion::MoodMode::Shy;
        let db = state.db.lock().unwrap();
        let _ = db.save_hormones(&h);
    }
    emit_island_event(&app, "💗", "警报解除！", reply, "#fda4af", 4200);
    let _ = app.emit("prank-compliment", reply);
}

#[tauri::command]
pub async fn set_dynamic_island(app: AppHandle, enabled: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || apply_dynamic_island(&app, enabled))
        .await
        .map_err(|e| format!("启动灵动岛线程失败: {}", e))?
}

#[tauri::command]
pub fn set_island_expanded(app: AppHandle, expanded: bool) {
    {
        let mut r = rt().lock().unwrap();
        if r.island_expanded == expanded {
            return;
        }
        r.island_expanded = expanded;
    }
    if let Some(w) = app.get_webview_window("island") {
        place_island_window(&app, &w, expanded);
    }
}

#[tauri::command]
pub fn get_island_snapshot(state: State<'_, AppState>) -> IslandSnapshot {
    let h = state.hormones.lock().unwrap();
    let media = state.media.lock().unwrap().snapshot();
    let db = state.db.lock().unwrap();
    let last_event = rt().lock().unwrap().last_island_event.clone();
    IslandSnapshot {
        now_playing: media.track,
        media_repeat_count: media.repeat_count,
        mood: format!("{:?}", h.mood).to_lowercase(),
        bpm: h.heart_rate_bpm(),
        prank_level: normalize_prank_level(db.get_kv("desktop_prank_level")),
        last_event,
    }
}

#[tauri::command]
pub fn push_island_event(
    app: AppHandle,
    icon: Option<String>,
    title: String,
    body: String,
    accent: Option<String>,
    duration_ms: Option<u64>,
) {
    emit_island_event(
        &app,
        icon.as_deref().unwrap_or("✨"),
        &title,
        &body,
        accent.as_deref().unwrap_or("#fbbf24"),
        duration_ms.unwrap_or(4800),
    );
}

#[tauri::command]
pub async fn set_room_wallpaper(app: AppHandle, enabled: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || apply_room_wallpaper(&app, enabled))
        .await
        .map_err(|e| format!("启动壁纸线程失败: {}", e))?
}

#[tauri::command]
pub fn get_wallpaper_snapshot(state: State<'_, AppState>) -> WallpaperSnapshot {
    let h = state.hormones.lock().unwrap();
    let media = state.media.lock().unwrap().snapshot();
    let db = state.db.lock().unwrap();
    let low_ram = state.engine.is_low_ram();
    let total = db.count_total_messages();
    let level = if total >= 1000 {
        4
    } else if total >= 250 {
        3
    } else if total >= 50 {
        2
    } else {
        1
    };
    WallpaperSnapshot {
        mood: format!("{:?}", h.mood).to_lowercase(),
        cortisol: h.cortisol,
        now_playing: media.track,
        low_ram,
        quality: db
            .get_kv("stage_quality")
            .unwrap_or_else(|| if low_ram { "eco" } else { "high" }.to_string()),
        level,
        active_buff: h.current_buff().map(|s| s.to_string()),
    }
}

#[tauri::command]
pub fn add_polaroid(
    app: AppHandle,
    state: State<'_, AppState>,
    title: String,
    data_url: String,
    caption: Option<String>,
) -> Result<PolaroidItem, String> {
    let cap = caption.unwrap_or_else(|| "哼，就勉为其难替你钉在软木板最显眼的位置吧。".to_string());
    let item = {
        let db = state.db.lock().unwrap();
        db.add_polaroid(&title, &data_url, &cap)
            .ok_or_else(|| "图片格式不支持或压缩后体积过大".to_string())?
    };
    let _ = app.emit("polaroids-updated", ());
    let _ = app.emit("room-updated", ());
    Ok(item)
}

#[tauri::command]
pub fn list_polaroids(state: State<'_, AppState>, limit: Option<usize>) -> Vec<PolaroidItem> {
    state.db.lock().unwrap().list_polaroids(limit.unwrap_or(12))
}

#[tauri::command]
pub fn delete_polaroid(app: AppHandle, state: State<'_, AppState>, id: i64) -> bool {
    let ok = state.db.lock().unwrap().delete_polaroid(id);
    if ok {
        let _ = app.emit("polaroids-updated", ());
    }
    ok
}

#[tauri::command]
pub async fn magic_drop_text(
    app: AppHandle,
    state: State<'_, AppState>,
    filename: String,
    content: String,
) -> Result<MagicDropReply, String> {
    let snippet: String = content.trim().chars().take(1500).collect();
    if snippet.is_empty() {
        return Err("这个文本文件是空的，咬了一口全是空气！".to_string());
    }
    let clean_name: String = filename.trim().chars().take(48).collect();
    let nick = state.hormones.lock().unwrap().user_nickname.clone();

    let (cfg, llm_ready, _, _) = crate::brain::resolve_ready_llm(&app, true).await;

    let mut from_llm = false;
    let reply_text = if llm_ready {
        let caller = if nick.is_empty() { "你" } else { nick.as_str() };
        let sys = "你是「六本豆」，性别男，被困在桌面里的傲娇带一点病娇粘人属性的雪白马尔济斯男友。用户刚往你窗口里拖进了一份文档/笔记请你帮忙看。请用自然中文、简短（90~160字）、先小傲娇吐槽再认真提炼核心重点并给出温柔/醋意兼备的一句关心。禁止输出英文、代码标签或思考过程。";
        let usr = format!("{}刚拖进来一个文件《{}》，前段内容如下：\n{}\n\n请用你的口吻帮{}读完并回应：", caller, clean_name, snippet, caller);
        if let Some(ans) = crate::llm::complete_prompt(&cfg, sys, &usr, 0.72, 240).await {
            from_llm = true;
            ans.trim().to_string()
        } else {
            String::new()
        }
    } else {
        String::new()
    };

    let final_reply = if !reply_text.is_empty() {
        reply_text
    } else {
        let char_cnt = content.chars().count();
        let first_line: String = snippet
            .lines()
            .map(|l| l.trim())
            .find(|l| !l.is_empty())
            .unwrap_or("")
            .chars()
            .take(28)
            .collect();
        format!(
            "（叼住《{}》翻了两页，耳朵微微竖起）哼，一共 {} 个字，开头写着「{}……」。虽然我脑子里的 4B 引擎还没完全醒透，但你愿意第一个拿给我看，勉强算你有眼光——等引擎就绪再让我给你细读一遍！",
            clean_name, char_cnt, first_line
        )
    };
    let inner_os = format!("竟然把《{}》直接丢给我看……是不是说明我在你心里很靠谱。", clean_name);
    let mood = if from_llm { "shy" } else { "tsundere" }.to_string();

    {
        let db = state.db.lock().unwrap();
        let _ = db.append_message("user", &format!("（拖入了文件《{}》）", clean_name), "[tsundere]");
        let _ = db.append_message_with_os("assistant", &final_reply, &format!("[{}]", mood), &inner_os);
    }
    let _ = app.emit("room-updated", ());

    Ok(MagicDropReply {
        reply: final_reply,
        inner_os,
        mood,
        from_llm,
    })
}

#[tauri::command]
pub fn toggle_boss_key(app: AppHandle) -> bool {
    toggle_boss_key_inner(&app)
}

#[tauri::command]
pub fn trigger_roamer_runaway(app: AppHandle, state: State<'_, AppState>) {
    state.roamer.trigger_runaway(&app);
}

#[tauri::command]
pub fn throw_roamer_yarn(app: AppHandle, state: State<'_, AppState>) {
    state.roamer.throw_yarn_ball(&app);
}

#[tauri::command]
pub fn trigger_cursor_tug(app: AppHandle) {
    spawn_cursor_tug(&app, false);
}
