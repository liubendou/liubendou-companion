//! v0.15.0《活镜与撕页》爪间活镜（Win32 DWM 60fps 零拷贝缩略图）+ 未保存关窗小救星
//! - 零新增 Cargo 依赖（保持 `--locked`）：动态加载 `dwmapi.dll` 与 `kernel32.dll`
//! - 避开 `UpdateLayeredWindow` 与 `DwmRegisterThumbnail` 互斥：极小 `WS_POPUP` 穿透伴生窗（<= 240×160）
//!   专门承载 DWM 缩略图，上层由 `layered_fx::polaroid_mirror_frame`（<= 320×260）绘制挖空拍立得相框与抓框小爪子
//! - 严格隐私黑名单：严禁镜像密码管理器/银行/支付/无痕浏览器/登录/UAC（标题 + 进程名双检）
//! - 绝不拦截点击、绝不调用 `SetCursorPos`、绝不在 Mutex 锁内调用 Win32 API 或 `app.emit`

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

pub const DWM_MIRROR_EVENT_NAME: &str = "dwm-mirror-event";
pub const CLOSE_RESCUE_EVENT_NAME: &str = "close-rescue-event";

pub const MAX_MIRROR_W: i32 = 240;
pub const MAX_MIRROR_H: i32 = 160;
pub const DEFAULT_MIRROR_MS: u32 = 12_000;
pub const MIN_MIRROR_MS: u32 = 2_000;
pub const MAX_MIRROR_MS: u32 = 30_000;
#[allow(dead_code)]
const CLOSE_RESCUE_COOLDOWN_SECS: u64 = 45;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DwmMirrorStatus {
    pub active: bool,
    pub source_title: String,
    pub width: u32,
    pub height: u32,
    pub remaining_ms: u32,
    pub blocked_reason: String,
}

impl Default for DwmMirrorStatus {
    fn default() -> Self {
        Self {
            active: false,
            source_title: String::new(),
            width: 0,
            height: 0,
            remaining_ms: 0,
            blocked_reason: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DwmMirrorEvent {
    pub phase: String, // "start" | "blocked" | "end"
    pub source_title: String,
    pub blocked_reason: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CloseRescueEvent {
    pub window_title: String,
    pub demo: bool,
}

#[allow(dead_code)]
struct RuntimeState {
    active: bool,
    source_title: String,
    width: u32,
    height: u32,
    deadline: Option<Instant>,
    blocked_reason: String,
}

impl Default for RuntimeState {
    fn default() -> Self {
        Self {
            active: false,
            source_title: String::new(),
            width: 0,
            height: 0,
            deadline: None,
            blocked_reason: String::new(),
        }
    }
}

struct MirrorInner {
    state: Mutex<RuntimeState>,
    gen: AtomicU64,
    #[allow(dead_code)]
    stop_flag: AtomicBool,
}

#[derive(Clone)]
pub struct DwmMirrorController {
    inner: Arc<MirrorInner>,
}

impl Default for DwmMirrorController {
    fn default() -> Self {
        Self::new()
    }
}

// ============================================================================
// 纯逻辑函数（平台无关，便于单元测试全覆盖）
// ============================================================================

/// 窗口类是否为桌面壳或不应镜像的系统窗口
pub fn is_shell_window_class(cls: &str) -> bool {
    matches!(
        cls,
        "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "Windows.UI.Core.CoreWindow"
    )
}

/// 严格隐私黑名单（标题 + 进程名双检，大小写不敏感）
pub fn is_privacy_blocked(title: &str, proc_name: &str) -> Option<&'static str> {
    let t = title.to_lowercase();
    let p = proc_name.to_lowercase();
    let rules: [(&str, &[&str]); 4] = [
        (
            "password_manager",
            &[
                "1password",
                "bitwarden",
                "keepass",
                "lastpass",
                "dashlane",
                "enpass",
                "nordpass",
                "roboform",
                "keypass",
                "密码管理器",
            ],
        ),
        (
            "finance_payment",
            &[
                "bank",
                "银行",
                "alipay",
                "支付宝",
                "wechat pay",
                "微信支付",
                "paypal",
                "stripe",
                "网银",
                "收银台",
                "付款",
                "交易密码",
            ],
        ),
        (
            "private_browser",
            &[
                "inprivate",
                "incognito",
                "无痕",
                "隐私浏览",
                "private browsing",
                "tor browser",
            ],
        ),
        (
            "auth_uac",
            &[
                "consent.exe",
                "用户账户控制",
                "user account control",
                "sign in",
                "log in",
                "登录",
                "密码",
                "password",
                "credential",
                "两步验证",
                "验证码",
                "passkey",
            ],
        ),
    ];
    for (reason, keywords) in rules {
        if keywords.iter().any(|k| t.contains(k) || p.contains(k)) {
            return Some(reason);
        }
    }
    None
}

/// 判断枚举到的窗口是否适合作为「爪间活镜」候选源（过滤自身 PID、不可见、最小化、cloaked 与桌面壳）
#[allow(clippy::too_many_arguments)]
pub fn should_pick_window(
    pid: u32,
    self_pid: u32,
    visible: bool,
    iconic: bool,
    cloaked: bool,
    cls: &str,
    title: &str,
    w: i32,
    h: i32,
) -> bool {
    if pid == 0 || pid == self_pid || !visible || iconic || cloaked {
        return false;
    }
    if is_shell_window_class(cls) {
        return false;
    }
    let clean = title.trim();
    if clean.is_empty() || clean.starts_with("六本豆") || clean == "Program Manager" {
        return false;
    }
    w >= 160 && h >= 120
}

/// 按源窗口宽高比计算严格 `<= 240×160` 的活镜缩略图尺寸
pub fn compute_mirror_size(src_w: i32, src_h: i32) -> (i32, i32) {
    if src_w <= 0 || src_h <= 0 {
        return (MAX_MIRROR_W, MAX_MIRROR_H);
    }
    let scale = (MAX_MIRROR_W as f64 / src_w as f64)
        .min(MAX_MIRROR_H as f64 / src_h as f64)
        .min(2.0);
    let w = (src_w as f64 * scale).round() as i32;
    let h = (src_h as f64 * scale).round() as i32;
    (w.clamp(80, MAX_MIRROR_W), h.clamp(60, MAX_MIRROR_H))
}

/// 计算活镜窗口与拍立得外框的屏幕摆放坐标（基于光标所在显示器工作区，兼容副屏负坐标）
pub fn compute_mirror_placement(
    mon: &crate::screen_coords::MonitorRect,
    mirror_w: i32,
    mirror_h: i32,
    crop_corner: Option<&str>,
) -> (i32, i32) {
    let pad_x = 30;
    let pad_top = 34;
    let pad_bottom = 48;
    let corner = crop_corner.unwrap_or("auto").trim().to_ascii_lowercase();
    let margin = (26.0 * mon.safe_scale()).round() as i32;
    let min_x = mon.work_left + pad_x + 8;
    let max_x = (mon.work_right - mirror_w - pad_x - 8).max(min_x);
    let min_y = mon.work_top + pad_top + 8;
    let max_y = (mon.work_bottom - mirror_h - pad_bottom - 8).max(min_y);

    match corner.as_str() {
        "top-left" | "tl" => (min_x.max(mon.work_left + margin), min_y.max(mon.work_top + margin)),
        "top-right" | "tr" => (max_x, min_y.max(mon.work_top + margin)),
        "bottom-left" | "bl" => (min_x.max(mon.work_left + margin), max_y),
        _ => (max_x, (max_y - 12).max(min_y)),
    }
}

/// 纯函数：识别标题中是否含有常见的「未保存文档」标记
pub fn is_unsaved_editor_title(title: &str) -> bool {
    let t = title.trim();
    if t.is_empty() {
        return false;
    }
    let lower = t.to_lowercase();
    // 常见编辑器未保存圆点/星号/文字特征
    if t.contains('•') || t.contains('●') || t.contains('★') {
        return true;
    }
    if lower.contains("unsaved") || lower.contains("未保存") || lower.contains("已修改") {
        return true;
    }
    if t.starts_with('*') || t.starts_with("* ") {
        return true;
    }
    if t.contains(" * ") || t.contains("*-") || t.ends_with(" *") {
        return true;
    }
    if t.ends_with('*') && t.chars().count() >= 3 {
        return true;
    }
    // 记事本/文档默认未命名特征
    let is_editor = [
        "notepad", "记事本", "code", "word", "wps", "typora", "obsidian", "sublime", "vim",
        "notepad++", "cursor", "visual studio",
    ]
    .iter()
    .any(|k| lower.contains(k));
    is_editor && (lower.contains("untitled") || lower.contains("无标题"))
}

/// 纯函数：检测鼠标是否进入窗口右上角 `46×32` 关闭热区外扩 `56px` 范围内（按屏 DPI 缩放）
pub fn is_near_close_hotspot(
    cursor: (i32, i32),
    rect: (i32, i32, i32, i32),
    scale: f64,
) -> bool {
    let (cx, cy) = cursor;
    let (left, top, right, bottom) = rect;
    if right - left < 120 || bottom - top < 80 {
        return false;
    }
    let s = if scale.is_finite() && scale >= 0.5 {
        scale
    } else {
        1.0
    };
    let close_w = (46.0 * s).round() as i32;
    let close_h = (32.0 * s).round() as i32;
    let halo = (56.0 * s).round() as i32;
    let hx0 = right - close_w - halo;
    let hx1 = right + halo;
    let hy0 = top - halo;
    let hy1 = top + close_h + halo;
    cx >= hx0 && cx <= hx1 && cy >= hy0 && cy <= hy1
}

// ============================================================================
// 控制器公共 API
// ============================================================================

fn emit_mirror_event(
    app: &AppHandle,
    phase: &str,
    source_title: &str,
    blocked_reason: &str,
    width: u32,
    height: u32,
) {
    let ev = DwmMirrorEvent {
        phase: phase.to_string(),
        source_title: source_title.to_string(),
        blocked_reason: blocked_reason.to_string(),
        width,
        height,
    };
    let _ = app.emit(DWM_MIRROR_EVENT_NAME, &ev);
}

impl DwmMirrorController {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(MirrorInner {
                state: Mutex::new(RuntimeState::default()),
                gen: AtomicU64::new(0),
                stop_flag: AtomicBool::new(false),
            }),
        }
    }

    pub fn get_status(&self) -> DwmMirrorStatus {
        let st = self.inner.state.lock().unwrap();
        let remaining_ms = if st.active {
            st.deadline
                .map(|d| d.saturating_duration_since(Instant::now()).as_millis().min(u32::MAX as u128) as u32)
                .unwrap_or(0)
        } else {
            0
        };
        DwmMirrorStatus {
            active: st.active,
            source_title: st.source_title.clone(),
            width: st.width,
            height: st.height,
            remaining_ms,
            blocked_reason: st.blocked_reason.clone(),
        }
    }

    pub fn stop_mirror(&self, app: &AppHandle) -> DwmMirrorStatus {
        self.inner.gen.fetch_add(1, Ordering::SeqCst);
        self.inner.stop_flag.store(true, Ordering::SeqCst);
        let prev_title = {
            let mut st = self.inner.state.lock().unwrap();
            let t = st.source_title.clone();
            st.active = false;
            st.deadline = None;
            st.width = 0;
            st.height = 0;
            st.blocked_reason.clear();
            t
        };
        if let Some(app_st) = app.try_state::<crate::AppState>() {
            app_st.layered_fx.hide();
        }
        emit_mirror_event(app, "end", &prev_title, "", 0, 0);
        self.get_status()
    }

    pub fn start_mirror(
        &self,
        app: &AppHandle,
        duration_ms: u32,
        crop_corner: Option<String>,
    ) -> Result<DwmMirrorStatus, String> {
        let clamped_ms = duration_ms.clamp(MIN_MIRROR_MS, MAX_MIRROR_MS);
        if crate::desktop::is_boss_hidden() {
            return Err("老板键已开启，已静默".to_string());
        }
        if crate::screen_coords::is_fullscreen_or_busy() {
            return Err("检测到全屏或演示模式，已自动避让".to_string());
        }

        #[cfg(target_os = "windows")]
        {
            let target = win32_impl::find_mirror_target()?;
            if let Some(reason) = target.blocked_reason {
                {
                    let mut st = self.inner.state.lock().unwrap();
                    st.active = false;
                    st.source_title = target.title.clone();
                    st.blocked_reason = reason.to_string();
                    st.width = 0;
                    st.height = 0;
                    st.deadline = None;
                }
                emit_mirror_event(app, "blocked", &target.title, reason, 0, 0);
                return Ok(self.get_status());
            }

            let (mw, mh) = compute_mirror_size(target.rect_w, target.rect_h);
            let cursor = crate::window_watch::get_cursor_pos().unwrap_or((960, 540));
            let mon = crate::screen_coords::monitor_for_point(cursor.0, cursor.1);
            let (mx, my) = compute_mirror_placement(&mon, mw, mh, crop_corner.as_deref());

            let gen = self.inner.gen.fetch_add(1, Ordering::SeqCst) + 1;
            self.inner.stop_flag.store(false, Ordering::SeqCst);
            let deadline = Instant::now() + Duration::from_millis(clamped_ms as u64);
            {
                let mut st = self.inner.state.lock().unwrap();
                st.active = true;
                st.source_title = target.title.clone();
                st.width = mw as u32;
                st.height = mh as u32;
                st.deadline = Some(deadline);
                st.blocked_reason.clear();
            }

            // 仅先登记运行态，待 dwm-mirror 线程完成建窗 + Register + Update + ShowWindow 成功后再弹拍立得相框与发 start 事件（保证相框 TOPMOST 稳压活镜之上）
            let inner = Arc::clone(&self.inner);
            let app_bg = app.clone();
            let title_bg = target.title.clone();
            let hwnd_src = target.hwnd_raw;
            let _ = std::thread::Builder::new()
                .name("dwm-mirror".to_string())
                .spawn(move || {
                    win32_impl::run_mirror_session(
                        inner,
                        app_bg,
                        gen,
                        hwnd_src,
                        title_bg,
                        mx,
                        my,
                        mw,
                        mh,
                        clamped_ms,
                        deadline,
                    );
                });

            Ok(self.get_status())
        }

        #[cfg(not(target_os = "windows"))]
        {
            let _ = (clamped_ms, crop_corner);
            Err("爪间活镜（DWM Thumbnail）仅支持 Windows 10/11".to_string())
        }
    }

    /// 现场试玩：立即触发关窗小救星举牌特效并发射 `close-rescue-event`（`demo: true`）
    pub fn trigger_close_rescue_demo(&self, app: &AppHandle) -> Result<String, String> {
        if crate::desktop::is_boss_hidden() {
            return Err("老板键已开启，已静默".to_string());
        }
        let demo_title = "未命名草稿.md * — 试演".to_string();
        if let Some(app_st) = app.try_state::<crate::AppState>() {
            let _ = app_st.layered_fx.trigger_close_rescue_sign(app, 2_600);
        }
        let _ = app.emit(
            CLOSE_RESCUE_EVENT_NAME,
            &CloseRescueEvent {
                window_title: demo_title.clone(),
                demo: true,
            },
        );
        Ok(demo_title)
    }

    /// 后台只读热区守护（45s 冷却、全屏/老板键/开关关闭时 0Hz 休眠、严禁拦截点击或 SetCursorPos）
    pub fn spawn_close_rescue_loop(app: AppHandle) {
        #[cfg(target_os = "windows")]
        {
            tauri::async_runtime::spawn(async move {
                let mut last_fire = Instant::now() - Duration::from_secs(CLOSE_RESCUE_COOLDOWN_SECS);
                let mut interval = tokio::time::interval(Duration::from_millis(650));
                loop {
                    interval.tick().await;
                    let enabled = app
                        .try_state::<crate::AppState>()
                        .and_then(|s| s.v15_config.lock().ok().map(|c| c.close_rescue_enabled))
                        .unwrap_or(false);
                    if !enabled
                        || crate::desktop::is_boss_hidden()
                        || crate::screen_coords::is_fullscreen_or_busy()
                    {
                        tokio::time::sleep(Duration::from_millis(800)).await;
                        continue;
                    }
                    if last_fire.elapsed() < Duration::from_secs(CLOSE_RESCUE_COOLDOWN_SECS) {
                        continue;
                    }
                    let Some(fg) = win32_impl::active_window_rect_and_title() else {
                        continue;
                    };
                    if !is_unsaved_editor_title(&fg.title) {
                        continue;
                    }
                    let Some(cursor) = crate::window_watch::get_cursor_pos() else {
                        continue;
                    };
                    let mon = crate::screen_coords::monitor_for_point(cursor.0, cursor.1);
                    if is_near_close_hotspot(cursor, fg.rect, mon.safe_scale()) {
                        last_fire = Instant::now();
                        if let Some(app_st) = app.try_state::<crate::AppState>() {
                            let _ = app_st.layered_fx.trigger_close_rescue_sign(&app, 2_600);
                        }
                        let _ = app.emit(
                            CLOSE_RESCUE_EVENT_NAME,
                            &CloseRescueEvent {
                                window_title: fg.title,
                                demo: false,
                            },
                        );
                    }
                }
            });
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = app;
        }
    }
}

// ============================================================================
// Windows 动态加载 `dwmapi.dll` + 零拷贝 DWM Thumbnail 完整实现
// ============================================================================

#[cfg(target_os = "windows")]
mod win32_impl {
    use super::*;
    use core::ffi::c_void;
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::{
        BOOL, ERROR_CLASS_ALREADY_EXISTS, GetLastError, HINSTANCE, HWND, LPARAM, LRESULT, RECT,
        SIZE, WPARAM,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, EnumWindows,
        GetClassNameW, GetForegroundWindow, GetWindowRect, GetWindowTextLengthW, GetWindowTextW,
        GetWindowThreadProcessId, HTTRANSPARENT, IsIconic, IsWindow, IsWindowVisible, MSG,
        PM_REMOVE, PeekMessageW, RegisterClassExW, ShowWindow, TranslateMessage, WNDCLASSEXW,
        WM_NCHITTEST, SW_HIDE, SW_SHOWNOACTIVATE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP, CS_HREDRAW, CS_VREDRAW,
    };

    type HThumbnail = isize;

    const DWM_TNP_RECTDESTINATION: u32 = 0x0000_0001;
    const DWM_TNP_OPACITY: u32 = 0x0000_0004;
    const DWM_TNP_VISIBLE: u32 = 0x0000_0008;
    const DWM_TNP_SOURCECLIENTAREAONLY: u32 = 0x0000_0010;
    const DWMWA_CLOAKED: u32 = 14;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const CLASS_NAME: &str = "LiubendouDwmMirrorWnd";

    /// Windows SDK `dwmapi.h` 使用 `#include <pshpack1.h>`，必须 1 字节打包为严格 45 bytes！
    #[repr(C, packed)]
    #[derive(Clone, Copy)]
    pub(crate) struct DwmThumbnailProperties {
        pub dw_flags: u32,
        pub rc_destination: RECT,
        pub rc_source: RECT,
        pub opacity: u8,
        pub f_visible: BOOL,
        pub f_source_client_area_only: BOOL,
    }

    type DwmRegisterThumbnailFn =
        unsafe extern "system" fn(HWND, HWND, *mut HThumbnail) -> i32;
    type DwmUnregisterThumbnailFn = unsafe extern "system" fn(HThumbnail) -> i32;
    type DwmUpdateThumbnailPropertiesFn =
        unsafe extern "system" fn(HThumbnail, *const DwmThumbnailProperties) -> i32;
    type DwmQueryThumbnailSourceSizeFn =
        unsafe extern "system" fn(HThumbnail, *mut SIZE) -> i32;
    type DwmGetWindowAttributeFn =
        unsafe extern "system" fn(HWND, u32, *mut c_void, u32) -> i32;

    struct DwmApi {
        register: DwmRegisterThumbnailFn,
        unregister: DwmUnregisterThumbnailFn,
        update: DwmUpdateThumbnailPropertiesFn,
        query_size: Option<DwmQueryThumbnailSourceSizeFn>,
        get_attr: Option<DwmGetWindowAttributeFn>,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> HINSTANCE;
        fn LoadLibraryW(lp_lib_file_name: *const u16) -> *mut c_void;
        fn GetProcAddress(h_module: *mut c_void, lp_proc_name: *const u8) -> *mut c_void;
        fn OpenProcess(desired_access: u32, inherit_handle: BOOL, process_id: u32) -> *mut c_void;
        fn QueryFullProcessImageNameW(
            h_process: *mut c_void,
            dw_flags: u32,
            lp_exe_name: *mut u16,
            lpdw_size: *mut u32,
        ) -> BOOL;
        fn CloseHandle(h_object: *mut c_void) -> BOOL;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn load_dwm_api() -> Option<&'static DwmApi> {
        static API: OnceLock<Option<DwmApi>> = OnceLock::new();
        API.get_or_init(|| unsafe {
            let dll = to_wide("dwmapi.dll");
            let hmod = LoadLibraryW(dll.as_ptr());
            if hmod.is_null() {
                return None;
            }
            let reg_p = GetProcAddress(hmod, b"DwmRegisterThumbnail\0".as_ptr());
            let unreg_p = GetProcAddress(hmod, b"DwmUnregisterThumbnail\0".as_ptr());
            let upd_p = GetProcAddress(hmod, b"DwmUpdateThumbnailProperties\0".as_ptr());
            if reg_p.is_null() || unreg_p.is_null() || upd_p.is_null() {
                return None;
            }
            let qsz_p = GetProcAddress(hmod, b"DwmQueryThumbnailSourceSize\0".as_ptr());
            let attr_p = GetProcAddress(hmod, b"DwmGetWindowAttribute\0".as_ptr());
            Some(DwmApi {
                register: std::mem::transmute::<*mut c_void, DwmRegisterThumbnailFn>(reg_p),
                unregister: std::mem::transmute::<*mut c_void, DwmUnregisterThumbnailFn>(unreg_p),
                update: std::mem::transmute::<*mut c_void, DwmUpdateThumbnailPropertiesFn>(upd_p),
                query_size: if qsz_p.is_null() {
                    None
                } else {
                    Some(std::mem::transmute::<*mut c_void, DwmQueryThumbnailSourceSizeFn>(qsz_p))
                },
                get_attr: if attr_p.is_null() {
                    None
                } else {
                    Some(std::mem::transmute::<*mut c_void, DwmGetWindowAttributeFn>(attr_p))
                },
            })
        })
        .as_ref()
    }

    fn is_window_cloaked(hwnd: HWND) -> bool {
        let Some(api) = load_dwm_api() else {
            return false;
        };
        let Some(get_attr) = api.get_attr else {
            return false;
        };
        let mut cloaked: u32 = 0;
        let hr = unsafe {
            get_attr(
                hwnd,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut c_void,
                std::mem::size_of::<u32>() as u32,
            )
        };
        hr >= 0 && cloaked != 0
    }

    fn get_process_basename(pid: u32) -> String {
        if pid == 0 {
            return String::new();
        }
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return String::new();
            }
            let mut buf = [0u16; 260];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len);
            CloseHandle(h);
            if ok == 0 || len == 0 {
                return String::new();
            }
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            full.rsplit(['\\', '/']).next().unwrap_or("").to_string()
        }
    }

    fn window_title_and_class(hwnd: HWND) -> (String, String) {
        unsafe {
            let mut cls_buf = [0u16; 64];
            let clen = GetClassNameW(hwnd, cls_buf.as_mut_ptr(), cls_buf.len() as i32);
            let cls = if clen > 0 {
                String::from_utf16_lossy(&cls_buf[..clen as usize])
            } else {
                String::new()
            };
            let tlen = GetWindowTextLengthW(hwnd);
            let title = if tlen > 0 && tlen <= 240 {
                let mut tbuf = vec![0u16; (tlen + 1) as usize];
                let copied = GetWindowTextW(hwnd, tbuf.as_mut_ptr(), tbuf.len() as i32);
                if copied > 0 {
                    String::from_utf16_lossy(&tbuf[..copied as usize])
                } else {
                    String::new()
                }
            } else {
                String::new()
            };
            (title, cls)
        }
    }

    pub struct MirrorTarget {
        pub hwnd_raw: isize,
        pub title: String,
        pub rect_w: i32,
        pub rect_h: i32,
        pub blocked_reason: Option<&'static str>,
    }

    pub struct ActiveWindowInfo {
        pub title: String,
        pub rect: (i32, i32, i32, i32),
    }

    pub fn active_window_rect_and_title() -> Option<ActiveWindowInfo> {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() {
                return None;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == std::process::id() {
                return None;
            }
            let (title, cls) = window_title_and_class(hwnd);
            if is_shell_window_class(&cls) || title.trim().is_empty() {
                return None;
            }
            let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            if GetWindowRect(hwnd, &mut r) == 0 {
                return None;
            }
            Some(ActiveWindowInfo {
                title,
                rect: (r.left, r.top, r.right, r.bottom),
            })
        }
    }

    pub fn find_mirror_target() -> Result<MirrorTarget, String> {
        let _ = load_dwm_api().ok_or_else(|| "当前系统不支持 dwmapi.dll 缩略图接口".to_string())?;
        let self_pid = std::process::id();

        // 若前台窗口不是自身且符合条件，优先抓它
        unsafe {
            let fg = GetForegroundWindow();
            if !fg.is_null() {
                let mut pid = 0u32;
                GetWindowThreadProcessId(fg, &mut pid);
                let visible = IsWindowVisible(fg) != 0;
                let iconic = IsIconic(fg) != 0;
                let cloaked = is_window_cloaked(fg);
                let (title, cls) = window_title_and_class(fg);
                let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
                let got_rect = GetWindowRect(fg, &mut r) != 0;
                if got_rect
                    && should_pick_window(
                        pid,
                        self_pid,
                        visible,
                        iconic,
                        cloaked,
                        &cls,
                        &title,
                        r.right - r.left,
                        r.bottom - r.top,
                    )
                {
                    let proc_name = get_process_basename(pid);
                    let blocked = is_privacy_blocked(&title, &proc_name);
                    return Ok(MirrorTarget {
                        hwnd_raw: fg as isize,
                        title: title.chars().take(48).collect(),
                        rect_w: r.right - r.left,
                        rect_h: r.bottom - r.top,
                        blocked_reason: blocked,
                    });
                }
            }
        }

        // 否则（如刚点了 StudioApp 按钮）按 Z-order 向下查找最近可见非自身真实应用窗
        struct EnumCtx {
            self_pid: u32,
            found: Option<MirrorTarget>,
        }
        unsafe extern "system" fn cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam as *mut EnumCtx);
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            let visible = IsWindowVisible(hwnd) != 0;
            let iconic = IsIconic(hwnd) != 0;
            if !visible || iconic || pid == ctx.self_pid {
                return 1;
            }
            let cloaked = is_window_cloaked(hwnd);
            let (title, cls) = window_title_and_class(hwnd);
            let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            if GetWindowRect(hwnd, &mut r) == 0 {
                return 1;
            }
            if !should_pick_window(
                pid,
                ctx.self_pid,
                visible,
                iconic,
                cloaked,
                &cls,
                &title,
                r.right - r.left,
                r.bottom - r.top,
            ) {
                return 1;
            }
            let proc_name = get_process_basename(pid);
            let blocked = is_privacy_blocked(&title, &proc_name);
            ctx.found = Some(MirrorTarget {
                hwnd_raw: hwnd as isize,
                title: title.chars().take(48).collect(),
                rect_w: r.right - r.left,
                rect_h: r.bottom - r.top,
                blocked_reason: blocked,
            });
            0
        }

        let mut ctx = EnumCtx {
            self_pid,
            found: None,
        };
        unsafe {
            EnumWindows(Some(cb), &mut ctx as *mut EnumCtx as LPARAM);
        }
        ctx.found
            .ok_or_else(|| "未找到可镜像的身后应用窗口".to_string())
    }

    unsafe extern "system" fn mirror_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_NCHITTEST {
            return HTTRANSPARENT as LRESULT;
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    fn ensure_class(class_w: &[u16], hinst: HINSTANCE) -> bool {
        unsafe {
            let wc = WNDCLASSEXW {
                cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                style: CS_HREDRAW | CS_VREDRAW,
                lpfnWndProc: Some(mirror_wnd_proc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: hinst,
                hIcon: std::ptr::null_mut(),
                hCursor: std::ptr::null_mut(),
                hbrBackground: std::ptr::null_mut(),
                lpszMenuName: std::ptr::null(),
                lpszClassName: class_w.as_ptr(),
                hIconSm: std::ptr::null_mut(),
            };
            let atom = RegisterClassExW(&wc);
            atom != 0 || GetLastError() == ERROR_CLASS_ALREADY_EXISTS
        }
    }

    fn pump_messages() {
        unsafe {
            let mut msg: MSG = std::mem::zeroed();
            while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }

    fn cleanup_and_finalize(
        inner: &MirrorInner,
        app: &AppHandle,
        my_gen: u64,
        title: &str,
        fail_reason: Option<&str>,
    ) {
        let is_current = {
            let mut st = inner.state.lock().unwrap();
            if inner.gen.load(Ordering::Relaxed) == my_gen {
                st.active = false;
                st.deadline = None;
                st.width = 0;
                st.height = 0;
                if let Some(reason) = fail_reason {
                    st.blocked_reason = reason.to_string();
                }
                true
            } else {
                false
            }
        };
        if is_current {
            if let Some(app_st) = app.try_state::<crate::AppState>() {
                app_st.layered_fx.hide();
            }
            if let Some(reason) = fail_reason {
                emit_mirror_event(app, "blocked", title, reason, 0, 0);
            } else {
                emit_mirror_event(app, "end", title, "", 0, 0);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn run_mirror_session(
        inner: Arc<MirrorInner>,
        app: AppHandle,
        my_gen: u64,
        src_hwnd_raw: isize,
        title: String,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        duration_ms: u32,
        deadline: Instant,
    ) {
        let Some(api) = load_dwm_api() else {
            cleanup_and_finalize(&inner, &app, my_gen, &title, Some("dwmapi_unavailable"));
            return;
        };
        let class_w = to_wide(CLASS_NAME);
        let hinst = unsafe { GetModuleHandleW(std::ptr::null()) };
        if !ensure_class(&class_w, hinst) {
            cleanup_and_finalize(&inner, &app, my_gen, &title, Some("class_register_failed"));
            return;
        }
        let win_title_w = to_wide("六本豆爪间活镜");
        // 注意：绝不添加 WS_EX_LAYERED / 绝不调用 UpdateLayeredWindow，规避与 DWM Thumbnail 互斥
        let ex_style = WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT;
        let hwnd_dst = unsafe {
            CreateWindowExW(
                ex_style,
                class_w.as_ptr(),
                win_title_w.as_ptr(),
                WS_POPUP,
                x,
                y,
                w,
                h,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                hinst,
                std::ptr::null(),
            )
        };
        if hwnd_dst.is_null() {
            cleanup_and_finalize(&inner, &app, my_gen, &title, Some("create_window_failed"));
            return;
        }

        let src_hwnd = src_hwnd_raw as HWND;
        let mut thumb: HThumbnail = 0;
        let hr = unsafe { (api.register)(hwnd_dst, src_hwnd, &mut thumb) };
        if hr < 0 || thumb == 0 {
            unsafe {
                DestroyWindow(hwnd_dst);
            }
            cleanup_and_finalize(&inner, &app, my_gen, &title, Some("register_failed"));
            return;
        }

        let mut dst_w = w;
        let mut dst_h = h;
        if let Some(qsz) = api.query_size {
            let mut sz = SIZE { cx: 0, cy: 0 };
            if unsafe { qsz(thumb, &mut sz) } >= 0 && sz.cx > 0 && sz.cy > 0 {
                let (fit_w, fit_h) = compute_mirror_size(sz.cx, sz.cy);
                dst_w = fit_w.min(w);
                dst_h = fit_h.min(h);
            }
        }
        let props = DwmThumbnailProperties {
            dw_flags: DWM_TNP_RECTDESTINATION
                | DWM_TNP_OPACITY
                | DWM_TNP_VISIBLE
                | DWM_TNP_SOURCECLIENTAREAONLY,
            rc_destination: RECT {
                left: (w - dst_w) / 2,
                top: (h - dst_h) / 2,
                right: (w - dst_w) / 2 + dst_w,
                bottom: (h - dst_h) / 2 + dst_h,
            },
            rc_source: RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            },
            opacity: 255,
            f_visible: 1,
            f_source_client_area_only: 1,
        };
        let upd_hr = unsafe { (api.update)(thumb, &props) };
        if upd_hr < 0 {
            unsafe {
                let _ = (api.unregister)(thumb);
                DestroyWindow(hwnd_dst);
            }
            cleanup_and_finalize(&inner, &app, my_gen, &title, Some("update_failed"));
            return;
        }

        // 先显示活镜伴生窗，再触发上层拍立得镂空相框与 start 事件（确保纸框与爪子稳压在活镜上方）
        unsafe {
            ShowWindow(hwnd_dst, SW_SHOWNOACTIVATE);
        }
        if inner.gen.load(Ordering::Relaxed) == my_gen && !inner.stop_flag.load(Ordering::Relaxed) {
            if let Some(app_st) = app.try_state::<crate::AppState>() {
                let _ = app_st.layered_fx.trigger_polaroid_mirror_frame(
                    &app,
                    x,
                    y,
                    w,
                    h,
                    duration_ms,
                );
            }
            emit_mirror_event(&app, "start", &title, "", w as u32, h as u32);
        }

        while Instant::now() < deadline {
            pump_messages();
            if inner.gen.load(Ordering::Relaxed) != my_gen
                || inner.stop_flag.load(Ordering::Relaxed)
                || crate::desktop::is_boss_hidden()
                || crate::screen_coords::is_fullscreen_or_busy()
                || unsafe { IsWindow(src_hwnd) == 0 }
            {
                break;
            }
            std::thread::sleep(Duration::from_millis(45));
        }

        unsafe {
            let _ = (api.unregister)(thumb);
            ShowWindow(hwnd_dst, SW_HIDE);
            DestroyWindow(hwnd_dst);
        }

        // 所有退出路径均同步隐藏空相框并发射 end 事件（仅当前代次执行，锁外调用）
        cleanup_and_finalize(&inner, &app, my_gen, &title, None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_privacy_blacklist_blocks_sensitive_windows() {
        assert!(is_privacy_blocked("1Password — Vault", "1password.exe").is_some());
        assert!(is_privacy_blocked("我的账单 - 支付宝", "chrome.exe").is_some());
        assert!(is_privacy_blocked("InPrivate 浏览", "msedge.exe").is_some());
        assert!(is_privacy_blocked("Sign in to GitHub", "chrome.exe").is_some());
        assert!(is_privacy_blocked("系统设置", "consent.exe").is_some());
        assert!(is_privacy_blocked("main.rs - Visual Studio Code", "Code.exe").is_none());
        assert!(is_privacy_blocked("网易云音乐", "cloudmusic.exe").is_none());
    }

    #[test]
    fn test_should_pick_window_filters_self_and_shells() {
        assert!(!should_pick_window(100, 100, true, false, false, "Chrome", "App", 800, 600));
        assert!(!should_pick_window(200, 100, false, false, false, "Chrome", "App", 800, 600));
        assert!(!should_pick_window(200, 100, true, true, false, "Chrome", "App", 800, 600));
        assert!(!should_pick_window(200, 100, true, false, true, "Chrome", "App", 800, 600));
        assert!(!should_pick_window(200, 100, true, false, false, "Progman", "Program Manager", 1920, 1080));
        assert!(!should_pick_window(200, 100, true, false, false, "Tao", "六本豆 Studio", 800, 600));
        assert!(should_pick_window(200, 100, true, false, false, "Chrome", "Bilibili", 1280, 720));
    }

    #[test]
    fn test_unsaved_editor_title_detection() {
        assert!(is_unsaved_editor_title("● draft.rs - Visual Studio Code"));
        assert!(is_unsaved_editor_title("*notes.txt - 记事本"));
        assert!(is_unsaved_editor_title("report.md * — Typora"));
        assert!(is_unsaved_editor_title("Untitled - Notepad"));
        assert!(is_unsaved_editor_title("方案（未保存） - WPS"));
        assert!(!is_unsaved_editor_title("main.rs - Visual Studio Code"));
        assert!(!is_unsaved_editor_title("Bilibili - Google Chrome"));
    }

    #[test]
    fn test_close_hotspot_multi_monitor_and_dpi() {
        // 副屏负坐标 150% DPI，窗口右边缘位于 x = -200, 顶边 y = 100
        let rect = (-1200, 100, -200, 800);
        // 光标刚好在右上角关闭按钮旁（-230, 118）
        assert!(is_near_close_hotspot((-230, 118), rect, 1.5));
        // 光标在窗口左下角远离关闭热区
        assert!(!is_near_close_hotspot((-1100, 750), rect, 1.5));
        // 1.5x DPI 下外扩 56*1.5 = 84px，(-200 + 80, 100) 仍算接近
        assert!(is_near_close_hotspot((-120, 100), rect, 1.5));
        // 超过 84px 范围则不算
        assert!(!is_near_close_hotspot((-80, 100), rect, 1.5));
    }

    #[test]
    fn test_mirror_size_caps_at_240x160() {
        let (w, h) = compute_mirror_size(1920, 1080);
        assert!(w <= MAX_MIRROR_W && h <= MAX_MIRROR_H);
        assert!(w == 240 && h == 135);
        let (w2, h2) = compute_mirror_size(500, 1000);
        assert!(w2 <= MAX_MIRROR_W && h2 <= MAX_MIRROR_H);
        assert_eq!(h2, 160);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn test_dwm_thumbnail_properties_abi_packed_45_bytes() {
        use win32_impl::DwmThumbnailProperties;
        assert_eq!(std::mem::size_of::<DwmThumbnailProperties>(), 45);
        assert_eq!(std::mem::offset_of!(DwmThumbnailProperties, opacity), 36);
        assert_eq!(std::mem::offset_of!(DwmThumbnailProperties, f_visible), 37);
        assert_eq!(
            std::mem::offset_of!(DwmThumbnailProperties, f_source_client_area_only),
            41
        );
    }
}
