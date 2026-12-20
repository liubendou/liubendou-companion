//! v0.10.0 统一安全动态窗口管理器
//! - 统一封装 `WebviewWindowBuilder` 并在 `spawn_blocking` 中串行创建，彻底杜绝 Windows WebView2 重入死锁（wry#583）与双击竞态
//! - 所有动态窗口（stage / studio / island / prank / wallpaper）均按需创建、关闭即销毁，闲置 0 MB 内存

use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::diag;

static GLOBAL_WIN_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

/// 全局唯一建窗/毁窗互斥锁（供 winmgr / desktop / music 共用，彻底消除 wry#583 WebView2 并发建窗死锁）
pub fn lock_window_builder() -> std::sync::MutexGuard<'static, ()> {
    GLOBAL_WIN_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

pub struct WindowSpec<'a> {
    pub label: &'a str,
    pub title: &'a str,
    pub url: &'a str,
    pub width: f64,
    pub height: f64,
    pub min_width: Option<f64>,
    pub min_height: Option<f64>,
    pub resizable: bool,
    pub decorations: bool,
    pub transparent: bool,
    pub shadow: bool,
    pub always_on_top: bool,
    pub skip_taskbar: bool,
    pub focused: bool,
    pub visible: bool,
    pub center: bool,
    pub position: Option<(f64, f64)>,
    pub disable_drag_drop: bool,
}

/// 在独立阻塞线程中执行建窗闭包（串行加锁 + 诊断日志）
pub fn open_or_focus_blocking(app: &AppHandle, spec: &WindowSpec<'_>) -> Result<WebviewWindow, String> {
    let _guard = GLOBAL_WIN_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap();

    if let Some(existing) = app.get_webview_window(spec.label) {
        let _ = existing.unminimize();
        if spec.visible {
            let _ = existing.show();
        }
        if spec.focused {
            let _ = existing.set_focus();
        }
        diag::info("winmgr", format!("聚焦已存在窗口: {}", spec.label));
        return Ok(existing);
    }

    let mut builder = WebviewWindowBuilder::new(
        app,
        spec.label,
        WebviewUrl::App(spec.url.into()),
    )
    .title(spec.title)
    .inner_size(spec.width, spec.height)
    .resizable(spec.resizable)
    .decorations(spec.decorations)
    .transparent(spec.transparent)
    .shadow(spec.shadow)
    .always_on_top(spec.always_on_top)
    .skip_taskbar(spec.skip_taskbar)
    .focused(spec.focused)
    .visible(spec.visible);

    if let (Some(mw), Some(mh)) = (spec.min_width, spec.min_height) {
        builder = builder.min_inner_size(mw, mh);
    }
    if spec.center {
        builder = builder.center();
    } else if let Some((x, y)) = spec.position {
        builder = builder.position(x, y);
    }
    if spec.disable_drag_drop {
        builder = builder.disable_drag_drop_handler();
    }

    match builder.build() {
        Ok(win) => {
            if spec.visible {
                let _ = win.show();
            }
            if spec.focused {
                let _ = win.set_focus();
            }
            diag::info("winmgr", format!("创建窗口成功: {} ({}x{})", spec.label, spec.width as i32, spec.height as i32));
            Ok(win)
        }
        Err(e) => {
            let msg = format!("创建窗口 {} 失败: {}", spec.label, e);
            diag::error("winmgr", &msg);
            Err(msg)
        }
    }
}

/// 打开/聚焦独立的「控制中心与记忆档案馆」窗口（studio）
pub fn open_studio_blocking(app: &AppHandle, initial_tab: Option<&str>) -> Result<(), String> {
    let tab = initial_tab.unwrap_or("companion");
    let url = format!("index.html?mode=studio&tab={}", tab);
    let win = open_or_focus_blocking(
        app,
        &WindowSpec {
            label: "studio",
            title: "六本豆 · 控制中心与记忆档案",
            url: &url,
            width: 860.0,
            height: 600.0,
            min_width: Some(680.0),
            min_height: Some(480.0),
            resizable: true,
            decorations: false,
            transparent: false,
            shadow: true,
            always_on_top: false,
            skip_taskbar: false,
            focused: true,
            visible: true,
            center: true,
            position: None,
            disable_drag_drop: true,
        },
    )?;
    let _ = win.emit("studio-switch-tab", tab);
    Ok(())
}

pub fn spawn_open_studio(app: AppHandle, tab: Option<String>) {
    tauri::async_runtime::spawn_blocking(move || {
        let _ = open_studio_blocking(&app, tab.as_deref());
    });
}
