//! v0.13.0 P0-2：纯 Win32 `UpdateLayeredWindow` 零 WebView2 桌面特效覆盖层
//! - 严禁全屏 `CreateDIBSection`（1920×1080 实吃 8.29 MB）；强制动态紧包围盒 <= 420×420（峰值 <= 705 KB BGRA 预乘 Alpha）
//! - 静止 / 超时 / 老板键 / 全屏应用触发时立即隐藏并释放 DIB 与 HWND（闲置 0 KB / 0% CPU）
//! - `WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE` + `WS_POPUP` + `SW_SHOWNOACTIVATE`
//! - 锁序铁律：严禁在任何 Mutex 内调用 Win32 API 或 Tauri 事件发射

use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use tauri::{AppHandle, Emitter};

pub const LAYERED_FX_EVENT_NAME: &str = "layered-fx-event";

#[allow(dead_code)]
const MAX_RECT_W: i32 = 420;
#[allow(dead_code)]
const MAX_RECT_H: i32 = 420;
#[allow(dead_code)]
const MIN_DURATION_MS: u32 = 1_500;
#[allow(dead_code)]
const MAX_DURATION_MS: u32 = 14_000;

#[derive(Debug, Clone, Serialize)]
pub struct LayeredFxEvent {
    pub kind: String,
    pub phase: String, // "start" | "bounce" | "catch" | "end"
    pub bounces: u32,
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
struct TriggerReq {
    gen: u64,
    kind: String,
    duration_ms: u32,
    app: AppHandle,
}

#[allow(dead_code)]
struct SharedState {
    pending: Option<TriggerReq>,
    stop_flag: bool,
}

struct LayeredFxInner {
    #[allow(dead_code)]
    state: Mutex<SharedState>,
    #[allow(dead_code)]
    cv: Condvar,
    #[allow(dead_code)]
    app_handle: Mutex<Option<AppHandle>>,
    started: AtomicBool,
    #[allow(dead_code)]
    gen: AtomicU64,
}

#[derive(Clone)]
pub struct LayeredFxController {
    inner: Arc<LayeredFxInner>,
}

impl Default for LayeredFxController {
    fn default() -> Self {
        Self::new()
    }
}

fn validate_kind(kind: &str) -> Result<&'static str, String> {
    match kind {
        "ribbon_tether" => Ok("ribbon_tether"),
        "desktop_ball" => Ok("desktop_ball"),
        _ => Err(format!("不支持的桌面覆盖层特效类型: {}", kind)),
    }
}

fn clamp_duration_ms(duration_ms: u32) -> u32 {
    duration_ms.clamp(MIN_DURATION_MS, MAX_DURATION_MS)
}

#[allow(dead_code)]
fn emit_fx_event(app: &AppHandle, kind: &str, phase: &str, bounces: u32) {
    let ev = LayeredFxEvent {
        kind: kind.to_string(),
        phase: phase.to_string(),
        bounces,
    };
    let _ = app.emit(LAYERED_FX_EVENT_NAME, &ev);
}

impl LayeredFxController {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(LayeredFxInner {
                state: Mutex::new(SharedState {
                    pending: None,
                    stop_flag: false,
                }),
                cv: Condvar::new(),
                app_handle: Mutex::new(None),
                started: AtomicBool::new(false),
                gen: AtomicU64::new(0),
            }),
        }
    }

    /// 绑定 `AppHandle` 并按需启动后台待命线程（闲置时不创建 HWND、不分配 DIB，0 KB / 0% CPU）。
    pub fn start(&self, app: AppHandle) {
        {
            let mut slot = self.inner.app_handle.lock().unwrap();
            *slot = Some(app);
        }
        if !self.inner.started.swap(true, Ordering::SeqCst) {
            #[cfg(target_os = "windows")]
            {
                let inner = Arc::clone(&self.inner);
                let _ = std::thread::Builder::new()
                    .name("layered-fx".to_string())
                    .spawn(move || win32_impl::worker_loop(inner));
            }
        }
    }

    /// 触发指定纯 Win32 紧包围盒覆盖层特效：
    /// - 白名单：`ribbon_tether` | `desktop_ball`
    /// - 时长钳制：`1500..=14000` ms
    pub fn trigger(&self, app: &AppHandle, kind: &str, duration_ms: u32) -> Result<String, String> {
        let canonical = validate_kind(kind)?;
        let clamped_ms = clamp_duration_ms(duration_ms);

        // 锁外检查老板键与全屏状态
        if crate::desktop::is_boss_hidden() {
            return Err("老板键已开启，已静默".to_string());
        }
        if crate::window_watch::is_fullscreen_app_active() {
            return Err("检测到全屏应用，已自动避让".to_string());
        }

        // 确保工作线程已就绪（无副作用、零资源预分配）
        self.start(app.clone());

        #[cfg(target_os = "windows")]
        {
            let gen = self.inner.gen.fetch_add(1, Ordering::SeqCst) + 1;
            {
                let mut st = self.inner.state.lock().unwrap();
                st.stop_flag = false;
                st.pending = Some(TriggerReq {
                    gen,
                    kind: canonical.to_string(),
                    duration_ms: clamped_ms,
                    app: app.clone(),
                });
            }
            self.inner.cv.notify_one();
            Ok(canonical.to_string())
        }

        #[cfg(not(target_os = "windows"))]
        {
            let _ = clamped_ms;
            let _ = canonical;
            Err("纯 Win32 桌面覆盖层仅支持 Windows".to_string())
        }
    }

    /// 立即请求隐藏并销毁当前覆盖层 HWND 与 DIB（老板键 / 全屏应用 / 手动取消通用）。
    pub fn hide(&self) {
        #[cfg(target_os = "windows")]
        {
            self.inner.gen.fetch_add(1, Ordering::SeqCst);
            {
                let mut st = self.inner.state.lock().unwrap();
                st.pending = None;
                st.stop_flag = true;
            }
            self.inner.cv.notify_one();
        }
    }
}

// ============================================================================
// 共享软绘数学与像素合成器（预乘 Alpha BGRA，平台无关便于单测核验）
// ============================================================================

#[allow(dead_code)]
#[inline]
fn clamp01(v: f32) -> f32 {
    v.clamp(0.0, 1.0)
}

#[allow(dead_code)]
#[inline]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let denom = edge1 - edge0;
    if denom.abs() < 1e-6 {
        return if x >= edge1 { 1.0 } else { 0.0 };
    }
    let t = clamp01((x - edge0) / denom);
    t * t * (3.0 - 2.0 * t)
}

/// 将直通 RGB + alpha(0..=1) 以 Porter-Duff Source-Over 混入预乘 Alpha BGRA 缓冲区
#[allow(dead_code)]
#[inline]
fn blend_premul(
    buf: &mut [u8],
    stride_px: usize,
    w: usize,
    h: usize,
    x: i32,
    y: i32,
    r: u8,
    g: u8,
    b: u8,
    alpha: f32,
) {
    if x < 0 || y < 0 || x as usize >= w || y as usize >= h || alpha <= 0.002 {
        return;
    }
    let sa = (alpha.min(1.0) * 255.0 + 0.5) as u32;
    if sa == 0 {
        return;
    }
    let sr = (r as u32 * sa + 127) / 255;
    let sg = (g as u32 * sa + 127) / 255;
    let sb = (b as u32 * sa + 127) / 255;
    let idx = (y as usize * stride_px + x as usize) * 4;
    if idx + 3 >= buf.len() {
        return;
    }
    if sa >= 255 {
        buf[idx] = sb as u8;
        buf[idx + 1] = sg as u8;
        buf[idx + 2] = sr as u8;
        buf[idx + 3] = 255;
    } else {
        let inv = 255 - sa;
        buf[idx] = (sb + (buf[idx] as u32 * inv + 127) / 255).min(255) as u8;
        buf[idx + 1] = (sg + (buf[idx + 1] as u32 * inv + 127) / 255).min(255) as u8;
        buf[idx + 2] = (sr + (buf[idx + 2] as u32 * inv + 127) / 255).min(255) as u8;
        buf[idx + 3] = (sa + (buf[idx + 3] as u32 * inv + 127) / 255).min(255) as u8;
    }
}

#[allow(dead_code)]
fn draw_aa_disc(
    buf: &mut [u8],
    stride_px: usize,
    w: usize,
    h: usize,
    cx: f32,
    cy: f32,
    radius: f32,
    feather: f32,
    r: u8,
    g: u8,
    b: u8,
    alpha: f32,
) {
    let pad = radius + feather + 1.0;
    let x0 = (cx - pad).floor().max(0.0) as i32;
    let y0 = (cy - pad).floor().max(0.0) as i32;
    let x1 = (cx + pad).ceil().min((w as i32 - 1) as f32) as i32;
    let y1 = (cy + pad).ceil().min((h as i32 - 1) as f32) as i32;
    for py in y0..=y1 {
        let dy = py as f32 + 0.5 - cy;
        for px in x0..=x1 {
            let dx = px as f32 + 0.5 - cx;
            let d = (dx * dx + dy * dy).sqrt();
            if d <= radius + feather {
                let cov = 1.0 - smoothstep(radius - feather * 0.35, radius + feather, d);
                blend_premul(buf, stride_px, w, h, px, py, r, g, b, alpha * cov);
            }
        }
    }
}

#[allow(dead_code)]
fn draw_aa_capsule(
    buf: &mut [u8],
    stride_px: usize,
    w: usize,
    h: usize,
    ax: f32,
    ay: f32,
    bx: f32,
    by: f32,
    half_width: f32,
    feather: f32,
    r: u8,
    g: u8,
    b: u8,
    alpha: f32,
) {
    let pad = half_width + feather + 1.5;
    let x0 = ax.min(bx) - pad;
    let y0 = ay.min(by) - pad;
    let x1 = ax.max(bx) + pad;
    let y1 = ay.max(by) + pad;
    let ix0 = x0.floor().max(0.0) as i32;
    let iy0 = y0.floor().max(0.0) as i32;
    let ix1 = x1.ceil().min((w as i32 - 1) as f32) as i32;
    let iy1 = y1.ceil().min((h as i32 - 1) as f32) as i32;

    let vx = bx - ax;
    let vy = by - ay;
    let len_sq = vx * vx + vy * vy;

    for py in iy0..=iy1 {
        let fy = py as f32 + 0.5;
        for px in ix0..=ix1 {
            let fx = px as f32 + 0.5;
            let t = if len_sq > 1e-4 {
                (((fx - ax) * vx + (fy - ay) * vy) / len_sq).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let dx = fx - (ax + t * vx);
            let dy = fy - (ay + t * vy);
            let d = (dx * dx + dy * dy).sqrt();
            if d <= half_width + feather {
                let cov = 1.0 - smoothstep(half_width - feather * 0.4, half_width + feather, d);
                blend_premul(buf, stride_px, w, h, px, py, r, g, b, alpha * cov);
            }
        }
    }
}

/// 10 节点 Verlet 绯红丝带软绘（所有节点已转换为紧包围盒局部坐标）
#[allow(dead_code)]
fn render_ribbon_bgra(buf: &mut [u8], stride_px: usize, w: usize, h: usize, pts: &[(f32, f32); 10], t_sec: f32) {
    // 1) 柔和外发光层
    for i in 0..9 {
        let (ax, ay) = pts[i];
        let (bx, by) = pts[i + 1];
        draw_aa_capsule(buf, stride_px, w, h, ax, ay, bx, by, 4.2, 3.6, 244, 63, 94, 0.22);
    }
    // 2) 绯红天鹅绒主丝带
    for i in 0..9 {
        let (ax, ay) = pts[i];
        let (bx, by) = pts[i + 1];
        let taper = 2.4 - (i as f32 / 9.0) * 0.45;
        draw_aa_capsule(buf, stride_px, w, h, ax, ay, bx, by, taper, 1.25, 225, 29, 72, 0.94);
    }
    // 3) 细丝缎高光
    for i in 0..9 {
        let (ax, ay) = pts[i];
        let (bx, by) = pts[i + 1];
        draw_aa_capsule(
            buf,
            stride_px,
            w,
            h,
            ax - 0.5,
            ay - 0.7,
            bx - 0.5,
            by - 0.7,
            0.7,
            0.85,
            253,
            164,
            175,
            0.62,
        );
    }
    // 4) 锚点呼吸光结 & 末梢光珠
    let pulse = 0.85 + 0.15 * (t_sec * 5.2).sin();
    let (sx, sy) = pts[0];
    draw_aa_disc(buf, stride_px, w, h, sx, sy, 6.2, 3.0, 244, 63, 94, 0.34 * pulse);
    draw_aa_disc(buf, stride_px, w, h, sx, sy, 3.4, 1.0, 255, 241, 242, 0.95);
    let (ex, ey) = pts[9];
    draw_aa_disc(buf, stride_px, w, h, ex, ey, 5.2, 2.8, 225, 29, 72, 0.32 * pulse);
    draw_aa_disc(buf, stride_px, w, h, ex, ey, 2.8, 0.9, 254, 205, 211, 0.95);
}

/// 绯红毛线球 + 稀疏拖尾点（<= 12 颗）软绘
#[allow(dead_code)]
fn render_ball_bgra(
    buf: &mut [u8],
    stride_px: usize,
    w: usize,
    h: usize,
    ball_lx: f32,
    ball_ly: f32,
    radius: f32,
    spin: f32,
    trail_local: &[(f32, f32)],
) {
    // 1) 稀疏渐隐拖尾（最多 12 颗）
    let n = trail_local.len().min(12);
    for (i, &(tx, ty)) in trail_local.iter().take(n).enumerate() {
        let frac = (i as f32 + 1.0) / (n.max(1) as f32);
        let tr = 1.6 + frac * 4.4;
        let ta = 0.05 + frac * 0.32;
        draw_aa_disc(buf, stride_px, w, h, tx, ty, tr, 1.4, 251, 113, 133, ta);
    }

    // 2) 外柔光晕
    draw_aa_disc(buf, stride_px, w, h, ball_lx, ball_ly, radius + 3.0, 5.0, 225, 29, 72, 0.25);

    // 3) 径向着色球体
    let pad = radius + 1.5;
    let x0 = (ball_lx - pad).floor().max(0.0) as i32;
    let y0 = (ball_ly - pad).floor().max(0.0) as i32;
    let x1 = (ball_lx + pad).ceil().min((w as i32 - 1) as f32) as i32;
    let y1 = (ball_ly + pad).ceil().min((h as i32 - 1) as f32) as i32;
    let lx_dir = -0.45f32;
    let ly_dir = -0.55f32;

    for py in y0..=y1 {
        let dy = py as f32 + 0.5 - ball_ly;
        for px in x0..=x1 {
            let dx = px as f32 + 0.5 - ball_lx;
            let d = (dx * dx + dy * dy).sqrt();
            if d > radius + 1.2 {
                continue;
            }
            let cov = 1.0 - smoothstep(radius - 0.5, radius + 1.1, d);
            let nx = dx / radius;
            let ny = dy / radius;
            let nz = (1.0 - (nx * nx + ny * ny).min(1.0)).sqrt();
            let diff = clamp01(nx * lx_dir + ny * ly_dir + nz * 0.72);

            // 旋转毛线纹理条纹（3 组斜向交织）
            let s1 = ((nx * spin.cos() - ny * spin.sin()) * 9.5 + (ny * spin.cos() + nx * spin.sin()) * 2.2).sin();
            let s2 = ((nx * (spin + 1.05).cos() - ny * (spin + 1.05).sin()) * 8.5).sin();
            let groove = 0.86 + 0.14 * (s1 * 0.6 + s2 * 0.4);

            let base_r = (136.0 + 112.0 * diff) * groove;
            let base_g = (19.0 + 78.0 * diff * diff) * groove;
            let base_b = (55.0 + 76.0 * diff * diff) * groove;
            let spec = (diff - 0.82).max(0.0) / 0.18;
            let spec_boost = spec * spec * 115.0;

            let r = (base_r + spec_boost).clamp(0.0, 255.0) as u8;
            let g = (base_g + spec_boost * 0.92).clamp(0.0, 255.0) as u8;
            let b = (base_b + spec_boost * 0.95).clamp(0.0, 255.0) as u8;
            blend_premul(buf, stride_px, w, h, px, py, r, g, b, cov);
        }
    }

    // 4) 顶部小高光珠
    draw_aa_disc(
        buf,
        stride_px,
        w,
        h,
        ball_lx - radius * 0.34,
        ball_ly - radius * 0.36,
        2.1,
        1.1,
        255,
        241,
        242,
        0.72,
    );
}

// ============================================================================
// Windows 纯 Win32 `UpdateLayeredWindow` 完整实现
// ============================================================================

#[cfg(target_os = "windows")]
mod win32_impl {
    use super::*;
    use rand::Rng;
    use std::collections::VecDeque;
    use std::time::{Duration, Instant};
    use tauri::Manager;
    use windows_sys::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, POINT, SIZE, WPARAM, ERROR_CLASS_ALREADY_EXISTS, GetLastError};
    use windows_sys::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC,
        SelectObject, AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        BLENDFUNCTION, DIB_RGB_COLORS, HBITMAP, HDC, HGDIOBJ,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, PeekMessageW,
        RegisterClassExW, ShowWindow, TranslateMessage, UpdateLayeredWindow, CS_HREDRAW,
        CS_VREDRAW, HTTRANSPARENT, MSG, PM_REMOVE, SW_HIDE, SW_SHOWNOACTIVATE, ULW_ALPHA,
        WNDCLASSEXW, WM_NCHITTEST, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
    };

    // Cargo.toml 未启用 Win32_System_LibraryLoader；直接链接标准系统库 kernel32 获取模块句柄
    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> HINSTANCE;
    }

    const CLASS_NAME: &str = "LiubendouLayeredFxWnd";
    const MAX_TRAIL: usize = 12;
    const RIBBON_NODES: usize = 10;
    const RIBBON_MAX_SPAN: f32 = 316.0;
    const RIBBON_PAD: i32 = 22;
    const BALL_RADIUS: f32 = 13.0;
    const BALL_PAD: i32 = 24;

    unsafe extern "system" fn layered_wnd_proc(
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

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn ensure_window_class(class_w: &[u16], hinst: HINSTANCE) -> bool {
        unsafe {
            let wc = WNDCLASSEXW {
                cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                style: CS_HREDRAW | CS_VREDRAW,
                lpfnWndProc: Some(layered_wnd_proc),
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
            if atom != 0 {
                true
            } else {
                GetLastError() == ERROR_CLASS_ALREADY_EXISTS
            }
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

    /// RAII 托管的纯 Win32 顶置穿透分层窗口（退出作用域自动 Hide + DestroyWindow）
    struct LayeredWindow {
        hwnd: HWND,
        shown: bool,
    }

    impl LayeredWindow {
        fn create(class_w: &[u16], hinst: HINSTANCE) -> Option<Self> {
            let title_w = to_wide("六本豆覆盖层");
            let ex_style = WS_EX_LAYERED
                | WS_EX_TRANSPARENT
                | WS_EX_TOOLWINDOW
                | WS_EX_TOPMOST
                | WS_EX_NOACTIVATE;
            unsafe {
                let hwnd = CreateWindowExW(
                    ex_style,
                    class_w.as_ptr(),
                    title_w.as_ptr(),
                    WS_POPUP,
                    0,
                    0,
                    1,
                    1,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    hinst,
                    std::ptr::null(),
                );
                if hwnd.is_null() {
                    None
                } else {
                    Some(Self { hwnd, shown: false })
                }
            }
        }

        fn ensure_shown_no_activate(&mut self) {
            if !self.shown && !self.hwnd.is_null() {
                unsafe {
                    ShowWindow(self.hwnd, SW_SHOWNOACTIVATE);
                }
                self.shown = true;
            }
        }
    }

    impl Drop for LayeredWindow {
        fn drop(&mut self) {
            if !self.hwnd.is_null() {
                unsafe {
                    ShowWindow(self.hwnd, SW_HIDE);
                    DestroyWindow(self.hwnd);
                }
                self.hwnd = std::ptr::null_mut();
                self.shown = false;
            }
        }
    }

    /// RAII 托管的紧包围盒 32-bit BGRA `CreateDIBSection`（严禁超过 420×420，Drop 全配对释放）
    struct DibSurface {
        hdc_screen: HDC,
        hdc_mem: HDC,
        hbmp: HBITMAP,
        old_obj: HGDIOBJ,
        bits: *mut u8,
        w: i32,
        h: i32,
    }

    impl DibSurface {
        fn new(req_w: i32, req_h: i32) -> Option<Self> {
            let w = req_w.clamp(32, MAX_RECT_W);
            let h = req_h.clamp(32, MAX_RECT_H);
            unsafe {
                let hdc_screen = GetDC(std::ptr::null_mut());
                if hdc_screen.is_null() {
                    return None;
                }
                let hdc_mem = CreateCompatibleDC(hdc_screen);
                if hdc_mem.is_null() {
                    ReleaseDC(std::ptr::null_mut(), hdc_screen);
                    return None;
                }
                let bmi = BITMAPINFO {
                    bmiHeader: BITMAPINFOHEADER {
                        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                        biWidth: w,
                        biHeight: -h, // 自顶向下扫描行
                        biPlanes: 1,
                        biBitCount: 32,
                        biCompression: BI_RGB,
                        biSizeImage: (w * h * 4) as u32,
                        biXPelsPerMeter: 0,
                        biYPelsPerMeter: 0,
                        biClrUsed: 0,
                        biClrImportant: 0,
                    },
                    bmiColors: [std::mem::zeroed()],
                };
                let mut raw_bits: *mut core::ffi::c_void = std::ptr::null_mut();
                let hbmp = CreateDIBSection(
                    hdc_mem,
                    &bmi,
                    DIB_RGB_COLORS,
                    &mut raw_bits,
                    std::ptr::null_mut(),
                    0,
                );
                if hbmp.is_null() || raw_bits.is_null() {
                    if !hbmp.is_null() {
                        DeleteObject(hbmp);
                    }
                    DeleteDC(hdc_mem);
                    ReleaseDC(std::ptr::null_mut(), hdc_screen);
                    return None;
                }
                let old_obj = SelectObject(hdc_mem, hbmp);
                Some(Self {
                    hdc_screen,
                    hdc_mem,
                    hbmp,
                    old_obj,
                    bits: raw_bits as *mut u8,
                    w,
                    h,
                })
            }
        }

        fn ensure_size(&mut self, need_w: i32, need_h: i32) -> bool {
            let tw = need_w.clamp(32, MAX_RECT_W);
            let th = need_h.clamp(32, MAX_RECT_H);
            if tw <= self.w && th <= self.h {
                return true;
            }
            let nw = ((tw + 31) & !31).min(MAX_RECT_W);
            let nh = ((th + 31) & !31).min(MAX_RECT_H);
            if let Some(next) = Self::new(nw.max(self.w), nh.max(self.h)) {
                *self = next;
                true
            } else {
                false
            }
        }

        fn clear_and_slice(&mut self) -> (&mut [u8], usize, usize) {
            let byte_len = (self.w as usize) * (self.h as usize) * 4;
            unsafe {
                std::ptr::write_bytes(self.bits, 0, byte_len);
                (
                    std::slice::from_raw_parts_mut(self.bits, byte_len),
                    self.w as usize,
                    self.h as usize,
                )
            }
        }

        fn present(&self, hwnd: HWND, dst_x: i32, dst_y: i32) {
            let pt_dst = POINT { x: dst_x, y: dst_y };
            let pt_src = POINT { x: 0, y: 0 };
            // 始终传 DIB 实际宽高 (self.w, self.h) 以匹配扫描行 stride，矩形外像素 alpha 均为 0
            let sz = SIZE {
                cx: self.w,
                cy: self.h,
            };
            let blend = BLENDFUNCTION {
                BlendOp: AC_SRC_OVER as u8,
                BlendFlags: 0,
                SourceConstantAlpha: 255,
                AlphaFormat: AC_SRC_ALPHA as u8,
            };
            unsafe {
                let _ = UpdateLayeredWindow(
                    hwnd,
                    self.hdc_screen,
                    &pt_dst,
                    &sz,
                    self.hdc_mem,
                    &pt_src,
                    0,
                    &blend,
                    ULW_ALPHA,
                );
            }
        }
    }

    impl Drop for DibSurface {
        fn drop(&mut self) {
            unsafe {
                if !self.old_obj.is_null() && !self.hdc_mem.is_null() {
                    SelectObject(self.hdc_mem, self.old_obj);
                    self.old_obj = std::ptr::null_mut();
                }
                if !self.hbmp.is_null() {
                    DeleteObject(self.hbmp);
                    self.hbmp = std::ptr::null_mut();
                }
                if !self.hdc_mem.is_null() {
                    DeleteDC(self.hdc_mem);
                    self.hdc_mem = std::ptr::null_mut();
                }
                if !self.hdc_screen.is_null() {
                    ReleaseDC(std::ptr::null_mut(), self.hdc_screen);
                    self.hdc_screen = std::ptr::null_mut();
                }
            }
        }
    }

    fn snapshot_roamer(app: &AppHandle) -> (Vec<crate::window_watch::WindowRect>, f64, f64, bool) {
        let st = app.state::<crate::AppState>();
        let enabled = st.roamer.is_enabled();
        let (wins, px, py) = st.roamer.snapshot_windows_and_pos();
        (wins, px, py, enabled)
    }

    fn should_abort(inner: &LayeredFxInner, my_gen: u64, frame: u64) -> bool {
        if inner.gen.load(Ordering::Relaxed) != my_gen {
            return true;
        }
        if crate::desktop::is_boss_hidden() {
            return true;
        }
        if frame % 10 == 0 && crate::window_watch::is_fullscreen_app_active() {
            return true;
        }
        false
    }

    pub fn worker_loop(inner: Arc<LayeredFxInner>) {
        let class_w = to_wide(CLASS_NAME);
        let hinst = unsafe { GetModuleHandleW(std::ptr::null()) };
        if !ensure_window_class(&class_w, hinst) {
            return;
        }

        loop {
            // 闲置休眠：0 HWND、0 DIB、0% CPU
            let req = {
                let mut st = inner.state.lock().unwrap();
                while st.pending.is_none() {
                    st.stop_flag = false;
                    st = inner.cv.wait(st).unwrap();
                }
                st.stop_flag = false;
                st.pending.take().unwrap()
            };

            // 锁外执行会话；离开作用域自动 Hide + DestroyWindow + 释放全部 GDI 对象
            if crate::desktop::is_boss_hidden() || crate::window_watch::is_fullscreen_app_active() {
                continue;
            }
            if req.kind == "ribbon_tether" {
                run_ribbon_session(&inner, &class_w, hinst, &req);
            } else if req.kind == "desktop_ball" {
                run_ball_session(&inner, &class_w, hinst, &req);
            }
        }
    }

    fn run_ribbon_session(
        inner: &LayeredFxInner,
        class_w: &[u16],
        hinst: HINSTANCE,
        req: &TriggerReq,
    ) {
        let Some(mut win) = LayeredWindow::create(class_w, hinst) else {
            return;
        };
        let Some(mut dib) = DibSurface::new(224, 224) else {
            return;
        };

        let (wa_l, wa_t, wa_r, wa_b) = crate::window_watch::get_work_area();
        let (_, pet_x, pet_y, roamer_on) = snapshot_roamer(&req.app);
        let mut anchor_x = if roamer_on && pet_x >= wa_l as f64 && pet_x <= wa_r as f64 {
            pet_x as f32
        } else {
            (wa_r - 180) as f32
        };
        let mut anchor_y = if roamer_on && pet_y >= wa_t as f64 && pet_y <= wa_b as f64 + 20.0 {
            (pet_y - 46.0) as f32
        } else {
            (wa_b - 90) as f32
        };

        let init_target = crate::window_watch::get_cursor_pos()
            .map(|(cx, cy)| (cx as f32, cy as f32))
            .unwrap_or((anchor_x - 160.0, anchor_y - 90.0));
        let clamp_target = |ax: f32, ay: f32, tx: f32, ty: f32| -> (f32, f32) {
            let dx = tx - ax;
            let dy = ty - ay;
            let dist = (dx * dx + dy * dy).sqrt();
            if dist > RIBBON_MAX_SPAN && dist > 1e-3 {
                let s = RIBBON_MAX_SPAN / dist;
                (ax + dx * s, ay + dy * s)
            } else if dist < 48.0 {
                (ax - 120.0, ay - 60.0)
            } else {
                (tx, ty)
            }
        };

        let (tx0, ty0) = clamp_target(anchor_x, anchor_y, init_target.0, init_target.1);
        let mut px = [0.0f32; RIBBON_NODES];
        let mut py = [0.0f32; RIBBON_NODES];
        let mut opx = [0.0f32; RIBBON_NODES];
        let mut opy = [0.0f32; RIBBON_NODES];
        for i in 0..RIBBON_NODES {
            let f = i as f32 / (RIBBON_NODES - 1) as f32;
            px[i] = anchor_x + (tx0 - anchor_x) * f;
            py[i] = anchor_y + (ty0 - anchor_y) * f + (f * std::f32::consts::PI).sin() * 26.0;
            opx[i] = px[i];
            opy[i] = py[i];
        }

        emit_fx_event(&req.app, "ribbon_tether", "start", 0);
        win.ensure_shown_no_activate();

        let start = Instant::now();
        let deadline = start + Duration::from_millis(req.duration_ms as u64);
        let mut last_tick = start;
        let mut frame: u64 = 0;

        while Instant::now() < deadline {
            pump_messages();
            if should_abort(inner, req.gen, frame) {
                break;
            }
            frame = frame.wrapping_add(1);
            let now = Instant::now();
            let dt = now.duration_since(last_tick).as_secs_f32().clamp(0.012, 0.04);
            last_tick = now;
            let t_sec = now.duration_since(start).as_secs_f32();

            // 每 6 帧同步一次锚点与光标方向（锁外）
            if frame % 6 == 0 {
                let (_, rx, ry, r_on) = snapshot_roamer(&req.app);
                if r_on && rx >= wa_l as f64 && rx <= wa_r as f64 && ry >= wa_t as f64 && ry <= wa_b as f64 + 20.0 {
                    anchor_x = rx as f32;
                    anchor_y = (ry - 46.0) as f32;
                }
            }
            let (raw_tx, raw_ty) = crate::window_watch::get_cursor_pos()
                .map(|(cx, cy)| (cx as f32, cy as f32))
                .unwrap_or((anchor_x - 160.0, anchor_y - 90.0));
            let (target_x, target_y) = clamp_target(anchor_x, anchor_y, raw_tx, raw_ty);

            // Verlet 积分 + 弹性微颤
            let damp = 0.89f32;
            let grav = 560.0f32 * dt * dt;
            for i in 1..(RIBBON_NODES - 1) {
                let vx = (px[i] - opx[i]) * damp;
                let vy = (py[i] - opy[i]) * damp;
                let tremor = (t_sec * 9.5 + i as f32 * 0.9).sin() * 0.42;
                opx[i] = px[i];
                opy[i] = py[i];
                px[i] += vx + tremor * 0.35;
                py[i] += vy + grav + tremor;
            }

            let span = ((target_x - anchor_x).powi(2) + (target_y - anchor_y).powi(2)).sqrt();
            let seg_len = (span * 1.07 / (RIBBON_NODES - 1) as f32).clamp(14.0, 41.0);

            for _ in 0..6 {
                px[0] = anchor_x;
                py[0] = anchor_y;
                px[RIBBON_NODES - 1] = target_x;
                py[RIBBON_NODES - 1] = target_y;
                for i in 0..(RIBBON_NODES - 1) {
                    let dx = px[i + 1] - px[i];
                    let dy = py[i + 1] - py[i];
                    let d = (dx * dx + dy * dy).sqrt().max(1e-4);
                    let diff = (d - seg_len) / d;
                    let w0 = if i == 0 { 0.0 } else { 0.5 };
                    let w1 = if i + 1 == RIBBON_NODES - 1 { 0.0 } else { 0.5 };
                    let wsum = w0 + w1;
                    if wsum > 0.0 {
                        px[i] += dx * diff * (w0 / wsum);
                        py[i] += dy * diff * (w0 / wsum);
                        px[i + 1] -= dx * diff * (w1 / wsum);
                        py[i + 1] -= dy * diff * (w1 / wsum);
                    }
                }
            }

            // 计算动态紧包围盒，并硬钳制 <= 420×420
            let mut min_x = px[0];
            let mut max_x = px[0];
            let mut min_y = py[0];
            let mut max_y = py[0];
            for i in 1..RIBBON_NODES {
                min_x = min_x.min(px[i]);
                max_x = max_x.max(px[i]);
                min_y = min_y.min(py[i]);
                max_y = max_y.max(py[i]);
            }
            let rect_x = min_x.floor() as i32 - RIBBON_PAD;
            let rect_y = min_y.floor() as i32 - RIBBON_PAD;
            let need_w = ((max_x.ceil() as i32 + RIBBON_PAD) - rect_x).clamp(32, MAX_RECT_W);
            let need_h = ((max_y.ceil() as i32 + RIBBON_PAD) - rect_y).clamp(32, MAX_RECT_H);
            if !dib.ensure_size(need_w, need_h) {
                break;
            }

            let mut local_pts = [(0.0f32, 0.0f32); RIBBON_NODES];
            for i in 0..RIBBON_NODES {
                local_pts[i] = (
                    (px[i] - rect_x as f32).clamp(2.0, (dib.w - 3) as f32),
                    (py[i] - rect_y as f32).clamp(2.0, (dib.h - 3) as f32),
                );
            }

            let (buf, w, h) = dib.clear_and_slice();
            render_ribbon_bgra(buf, w, w, h, &local_pts, t_sec);
            dib.present(win.hwnd, rect_x, rect_y);

            std::thread::sleep(Duration::from_millis(24));
        }

        // 显式先隐藏销毁再发结束事件，确保屏幕零残影
        drop(dib);
        drop(win);
        emit_fx_event(&req.app, "ribbon_tether", "end", 0);
    }

    fn run_ball_session(
        inner: &LayeredFxInner,
        class_w: &[u16],
        hinst: HINSTANCE,
        req: &TriggerReq,
    ) {
        let Some(mut win) = LayeredWindow::create(class_w, hinst) else {
            return;
        };
        let Some(mut dib) = DibSurface::new(192, 192) else {
            return;
        };

        let (wa_l, wa_t, wa_r, wa_b) = crate::window_watch::get_work_area();
        let (mut wins, mut pet_x, mut pet_y, mut roamer_on) = snapshot_roamer(&req.app);
        let mut rng = rand::thread_rng();

        let start_x = if roamer_on && pet_x >= (wa_l + 40) as f64 && pet_x <= (wa_r - 40) as f64 {
            pet_x as f32
        } else {
            ((wa_l + wa_r) as f32) * 0.5
        };
        let start_y = if roamer_on && pet_y >= (wa_t + 80) as f64 && pet_y <= wa_b as f64 + 10.0 {
            (pet_y - 78.0) as f32
        } else {
            ((wa_t + wa_b) as f32) * 0.42
        };

        let dir = if start_x > (wa_l + wa_r) as f32 * 0.58 {
            -1.0f32
        } else {
            1.0f32
        };
        let mut bx = start_x + dir * 28.0;
        let mut by = start_y;
        let mut vx = dir * rng.gen_range(240.0..320.0);
        let mut vy = -rng.gen_range(380.0..500.0);
        let mut spin = 0.0f32;
        let mut trail: VecDeque<(f32, f32)> = VecDeque::with_capacity(MAX_TRAIL);
        let mut bounces: u32 = 0;
        let mut caught = false;

        let min_x = wa_l as f32 + BALL_RADIUS + 4.0;
        let max_x = wa_r as f32 - BALL_RADIUS - 4.0;
        let min_y = wa_t as f32 + BALL_RADIUS + 4.0;
        let floor_y = wa_b as f32 - BALL_RADIUS - 2.0;

        emit_fx_event(&req.app, "desktop_ball", "start", 0);
        win.ensure_shown_no_activate();

        let start = Instant::now();
        let deadline = start + Duration::from_millis(req.duration_ms as u64);
        let mut last_tick = start;
        let mut last_trail = start;
        let mut last_roamer_sync = start - Duration::from_millis(120);
        let mut last_win_snap = start;
        let mut last_bounce_emit = start - Duration::from_millis(200);
        let mut frame: u64 = 0;

        while Instant::now() < deadline {
            pump_messages();
            if should_abort(inner, req.gen, frame) {
                break;
            }
            frame = frame.wrapping_add(1);
            let now = Instant::now();
            let dt = now.duration_since(last_tick).as_secs_f32().clamp(0.012, 0.04);
            last_tick = now;
            let elapsed_ms = now.duration_since(start).as_millis() as u64;

            if now.duration_since(last_win_snap) >= Duration::from_millis(250) {
                let (w_snap, px_snap, py_snap, on_snap) = snapshot_roamer(&req.app);
                wins = w_snap;
                pet_x = px_snap;
                pet_y = py_snap;
                roamer_on = on_snap;
                last_win_snap = now;
            }

            let prev_y = by;
            vy += 1320.0 * dt;
            bx += vx * dt;
            by += vy * dt;
            vx *= 0.996;
            spin += vx * dt * 0.045;

            let mut bounced_now = false;

            // 左右墙面与顶部反弹
            if bx <= min_x {
                bx = min_x;
                vx = vx.abs() * 0.82;
                bounced_now = true;
            } else if bx >= max_x {
                bx = max_x;
                vx = -vx.abs() * 0.82;
                bounced_now = true;
            }
            if by <= min_y {
                by = min_y;
                vy = vy.abs() * 0.72;
                bounced_now = true;
            }

            // 真实窗口标题栏矩形弹性碰撞
            if vy > 0.0 {
                for wr in &wins {
                    let top = wr.top as f32;
                    let left = wr.left as f32;
                    let right = wr.right as f32;
                    if prev_y + BALL_RADIUS <= top + 12.0
                        && by + BALL_RADIUS >= top
                        && bx >= left + 4.0
                        && bx <= right - 4.0
                    {
                        by = top - BALL_RADIUS;
                        if vy.abs() > 90.0 {
                            vy = -vy.abs() * 0.78;
                            vx += rng.gen_range(-26.0..26.0);
                            bounced_now = true;
                        } else {
                            vy = 0.0;
                            vx *= 0.94;
                        }
                        break;
                    }
                }
            }

            // 任务栏底边反弹
            if by >= floor_y {
                by = floor_y;
                if vy.abs() > 95.0 {
                    vy = -vy.abs() * 0.74;
                    vx *= 0.96;
                    bounced_now = true;
                } else {
                    vy = 0.0;
                    vx *= 0.92;
                }
            }

            if bounced_now {
                bounces = bounces.saturating_add(1);
                if now.duration_since(last_bounce_emit) >= Duration::from_millis(90) {
                    emit_fx_event(&req.app, "desktop_ball", "bounce", bounces);
                    last_bounce_emit = now;
                }
            }

            // 记录稀疏拖尾点（上限 12 颗）
            if now.duration_since(last_trail) >= Duration::from_millis(28) {
                if trail.len() >= MAX_TRAIL {
                    trail.pop_front();
                }
                trail.push_back((bx, by));
                last_trail = now;
            }

            // 联动巡逻小狗追球（节流 60ms，锁外调用）
            if now.duration_since(last_roamer_sync) >= Duration::from_millis(60) {
                let st = req.app.state::<crate::AppState>();
                st.roamer.on_desktop_ball_update(&req.app, bx as f64, by as f64, false);
                last_roamer_sync = now;
            }

            // 判定小狗接住或自然停稳（仅在 roamer 开启时触发接球判定，避免隐形误接）
            let near_dog = roamer_on
                && ((bx as f64) - pet_x).abs() <= 54.0
                && by >= (pet_y as f32 - 58.0).min(floor_y - 32.0);
            if near_dog && (bounces >= 2 || elapsed_ms >= 2200) && elapsed_ms >= 900 {
                caught = true;
                break;
            }
            if elapsed_ms >= 2600 && by >= floor_y - 3.0 && vx.abs() < 26.0 && vy.abs() < 26.0 {
                break;
            }

            // 动态紧包围盒：以球为核心，只收纳落在 <= 420×420 内的拖尾点
            let mut min_bx = bx - BALL_RADIUS;
            let mut max_bx = bx + BALL_RADIUS;
            let mut min_by = by - BALL_RADIUS;
            let mut max_by = by + BALL_RADIUS;
            for &(tx, ty) in &trail {
                let cand_min_x = min_bx.min(tx - 6.0);
                let cand_max_x = max_bx.max(tx + 6.0);
                let cand_min_y = min_by.min(ty - 6.0);
                let cand_max_y = max_by.max(ty + 6.0);
                if (cand_max_x - cand_min_x) + (BALL_PAD * 2) as f32 <= MAX_RECT_W as f32
                    && (cand_max_y - cand_min_y) + (BALL_PAD * 2) as f32 <= MAX_RECT_H as f32
                {
                    min_bx = cand_min_x;
                    max_bx = cand_max_x;
                    min_by = cand_min_y;
                    max_by = cand_max_y;
                }
            }

            let rect_x = min_bx.floor() as i32 - BALL_PAD;
            let rect_y = min_by.floor() as i32 - BALL_PAD;
            let need_w = ((max_bx.ceil() as i32 + BALL_PAD) - rect_x).clamp(64, MAX_RECT_W);
            let need_h = ((max_by.ceil() as i32 + BALL_PAD) - rect_y).clamp(64, MAX_RECT_H);
            if !dib.ensure_size(need_w, need_h) {
                break;
            }

            let ball_lx = (bx - rect_x as f32).clamp(BALL_RADIUS, (dib.w as f32) - BALL_RADIUS);
            let ball_ly = (by - rect_y as f32).clamp(BALL_RADIUS, (dib.h as f32) - BALL_RADIUS);
            let mut trail_local: Vec<(f32, f32)> = Vec::with_capacity(MAX_TRAIL);
            for &(tx, ty) in &trail {
                let lx = tx - rect_x as f32;
                let ly = ty - rect_y as f32;
                if lx >= 4.0 && ly >= 4.0 && lx <= (dib.w - 5) as f32 && ly <= (dib.h - 5) as f32 {
                    trail_local.push((lx, ly));
                }
            }

            let (buf, w, h) = dib.clear_and_slice();
            render_ball_bgra(buf, w, w, h, ball_lx, ball_ly, BALL_RADIUS, spin, &trail_local);
            dib.present(win.hwnd, rect_x, rect_y);

            std::thread::sleep(Duration::from_millis(22));
        }

        // 先隐藏销毁 GDI/HWND 资源（0 KB 闲置）
        drop(dib);
        drop(win);

        if caught {
            {
                let st = req.app.state::<crate::AppState>();
                st.roamer.on_desktop_ball_update(&req.app, bx as f64, by as f64, true);
            }
            emit_fx_event(&req.app, "desktop_ball", "catch", bounces);
        }
        emit_fx_event(&req.app, "desktop_ball", "end", bounces);
    }
}
