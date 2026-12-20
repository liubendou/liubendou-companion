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
    text_hint: Option<String>,
    edge: Option<String>,
    y_ratio: Option<f32>,
    frame_rect: Option<(i32, i32, i32, i32)>, // inner DWM mirror (x, y, w, h)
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
        "breath_fog" => Ok("breath_fog"),
        "cursor_elastic_leash" => Ok("cursor_elastic_leash"),
        "beat_glass_ripple" => Ok("beat_glass_ripple"),
        "portal_edge_ripple" => Ok("portal_edge_ripple"),
        "polaroid_mirror_frame" => Ok("polaroid_mirror_frame"),
        "close_rescue_sign" => Ok("close_rescue_sign"),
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
    /// - 白名单：`ribbon_tether` | `desktop_ball` | `breath_fog` | `cursor_elastic_leash` | `beat_glass_ripple` | `portal_edge_ripple`
    /// - 时长钳制：`1500..=14000` ms
    pub fn trigger(&self, app: &AppHandle, kind: &str, duration_ms: u32) -> Result<String, String> {
        self.trigger_internal(app, kind, duration_ms, None, None, None)
    }

    /// 触发纯 Win32 雾面哈气层（默认 320×260，12s 自然蒸发，擦除 >=55% 发 `catch`）
    pub fn trigger_breath_fog(
        &self,
        app: &AppHandle,
        text_hint: Option<String>,
        duration_ms: u32,
    ) -> Result<String, String> {
        let clamped_hint = text_hint
            .map(|s| s.trim().chars().take(24).collect::<String>())
            .filter(|s| !s.is_empty());
        let ms = if duration_ms == 0 { 12_000 } else { duration_ms };
        self.trigger_internal(app, "breath_fog", ms, clamped_hint, None, None)
    }

    /// 触发边缘玻璃水波纹脉冲（供破壁穿屏 `roamer` 触发）
    pub fn trigger_portal_edge_ripple(
        &self,
        app: &AppHandle,
        edge: &str,
        y_ratio: f32,
        duration_ms: u32,
    ) -> Result<String, String> {
        let norm_edge = if edge.eq_ignore_ascii_case("left") {
            "left".to_string()
        } else {
            "right".to_string()
        };
        let norm_y = if y_ratio.is_finite() {
            y_ratio.clamp(0.1, 0.9)
        } else {
            0.5
        };
        let ms = duration_ms.clamp(MIN_DURATION_MS, 3_000);
        self.trigger_internal(app, "portal_edge_ripple", ms, None, Some(norm_edge), Some(norm_y))
    }

    /// 触发音频节拍/惊吓玻璃同心涟漪（1.5s–2.6s 极简短脉冲）
    pub fn trigger_beat_glass_ripple(
        &self,
        app: &AppHandle,
        duration_ms: u32,
    ) -> Result<String, String> {
        let ms = duration_ms.clamp(MIN_DURATION_MS, 2_600);
        self.trigger_internal(app, "beat_glass_ripple", ms, None, None, None)
    }

    /// 触发胡克定律弹簧红线（鼠标快甩绷断爆出纸片/星尘，绝不劫持鼠标）
    pub fn trigger_elastic_leash(
        &self,
        app: &AppHandle,
        duration_ms: u32,
    ) -> Result<String, String> {
        let ms = duration_ms.clamp(MIN_DURATION_MS, 10_000);
        self.trigger_internal(app, "cursor_elastic_leash", ms, None, None, None)
    }

    /// v0.15.0：触发「爪间活镜」拍立得镂空纸相框（<= 320×260，中央完全透明露出下方 DWM Thumbnail）
    pub fn trigger_polaroid_mirror_frame(
        &self,
        app: &AppHandle,
        inner_x: i32,
        inner_y: i32,
        inner_w: i32,
        inner_h: i32,
        duration_ms: u32,
    ) -> Result<String, String> {
        let ms = duration_ms.clamp(MIN_DURATION_MS, 30_000);
        self.trigger_internal_with_rect(
            app,
            "polaroid_mirror_frame",
            ms,
            None,
            None,
            None,
            Some((inner_x, inner_y, inner_w, inner_h)),
        )
    }

    /// v0.15.0：触发「未保存关窗小救星」暖黄举牌 `Ctrl+S!`（<= 280×160，2.6s 自动淡出释放 0 KB）
    pub fn trigger_close_rescue_sign(
        &self,
        app: &AppHandle,
        duration_ms: u32,
    ) -> Result<String, String> {
        let ms = duration_ms.clamp(MIN_DURATION_MS, 4_000);
        self.trigger_internal(app, "close_rescue_sign", ms, None, None, None)
    }

    fn trigger_internal(
        &self,
        app: &AppHandle,
        kind: &str,
        duration_ms: u32,
        text_hint: Option<String>,
        edge: Option<String>,
        y_ratio: Option<f32>,
    ) -> Result<String, String> {
        self.trigger_internal_with_rect(app, kind, duration_ms, text_hint, edge, y_ratio, None)
    }

    #[allow(clippy::too_many_arguments)]
    fn trigger_internal_with_rect(
        &self,
        app: &AppHandle,
        kind: &str,
        duration_ms: u32,
        text_hint: Option<String>,
        edge: Option<String>,
        y_ratio: Option<f32>,
        frame_rect: Option<(i32, i32, i32, i32)>,
    ) -> Result<String, String> {
        let canonical = validate_kind(kind)?;
        let clamped_ms = if canonical == "polaroid_mirror_frame" {
            duration_ms.clamp(MIN_DURATION_MS, 30_000)
        } else {
            clamp_duration_ms(duration_ms)
        };

        // 锁外检查老板键与全屏/忙碌状态
        if crate::desktop::is_boss_hidden() {
            return Err("老板键已开启，已静默".to_string());
        }
        if crate::screen_coords::is_fullscreen_or_busy() {
            return Err("检测到全屏或演示模式，已自动避让".to_string());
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
                    text_hint,
                    edge,
                    y_ratio,
                    frame_rect,
                    app: app.clone(),
                });
            }
            self.inner.cv.notify_one();
            Ok(canonical.to_string())
        }

        #[cfg(not(target_os = "windows"))]
        {
            let _ = (clamped_ms, canonical, text_hint, edge, y_ratio, frame_rect);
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
// v0.14.0《破壁与呼吸》纯 Rust 零字体软绘引擎：
// - `clamp_tight_bbox`：强制 <= 420×420 紧包围盒（<= 705 KB BGRA）
// - `BreathFogSim`：320×260 单通道雾浓度场 + 心形/爪印/短痕印记 + 擦除笔刷 + 3~8 颗重力水滴
// - `ElasticLeashSim`：胡克定律弹簧红线 + 高张力/快甩绷断 + 12~20 颗纸片/星尘粒子
// - `render_glass_ripples_bgra`：节拍/穿屏边缘透明玻璃同心涟漪
// ============================================================================

#[allow(dead_code)]
pub(crate) const DEFAULT_FOG_W: usize = 320;
#[allow(dead_code)]
pub(crate) const DEFAULT_FOG_H: usize = 260;

#[allow(dead_code)]
#[inline]
pub(crate) fn clamp_tight_bbox(
    min_x: f32,
    min_y: f32,
    max_x: f32,
    max_y: f32,
    pad: i32,
) -> (i32, i32, i32, i32) {
    let rect_x = min_x.floor() as i32 - pad;
    let rect_y = min_y.floor() as i32 - pad;
    let raw_w = (max_x.ceil() as i32 + pad) - rect_x;
    let raw_h = (max_y.ceil() as i32 + pad) - rect_y;
    let w = raw_w.clamp(32, MAX_RECT_W);
    let h = raw_h.clamp(32, MAX_RECT_H);
    (rect_x, rect_y, w, h)
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub(crate) struct FogDrop {
    pub x: f32,
    pub y: f32,
    pub vy: f32,
    pub radius: f32,
    pub wobble_phase: f32,
}

#[allow(dead_code)]
pub(crate) struct BreathFogSim {
    pub w: usize,
    pub h: usize,
    pub density: Vec<u8>,
    pub stamp_mask: Vec<u8>,
    pub initial_sum: u64,
    pub drops: Vec<FogDrop>,
    pub cleared_emitted: bool,
    pub evap_factor: f32,
}

#[allow(dead_code)]
impl BreathFogSim {
    pub fn new(req_w: usize, req_h: usize, text_hint: Option<&str>) -> Self {
        let w = req_w.clamp(64, MAX_RECT_W as usize);
        let h = req_h.clamp(64, MAX_RECT_H as usize);
        let mut density = vec![0u8; w * h];
        let cx = w as f32 * 0.5;
        let cy = h as f32 * 0.5;
        let rx = (w as f32 * 0.46).max(1.0);
        let ry = (h as f32 * 0.44).max(1.0);

        let mut initial_sum: u64 = 0;
        for y in 0..h {
            let ny = (y as f32 + 0.5 - cy) / ry;
            for x in 0..w {
                let nx = (x as f32 + 0.5 - cx) / rx;
                // 柔和椭圆雾团 + 轻微有机波纹边界
                let wave = 0.06 * ((nx * 4.2 + ny * 2.1).sin() + (ny * 3.7 - nx * 1.9).cos());
                let d = (nx * nx + ny * ny).sqrt() + wave;
                if d < 1.05 {
                    let core = 1.0 - smoothstep(0.45, 1.04, d);
                    let tex = 0.90 + 0.10 * ((x as f32 * 0.17).sin() * (y as f32 * 0.19).cos());
                    let val = (core * tex * 228.0).clamp(0.0, 238.0) as u8;
                    density[y * w + x] = val;
                    initial_sum += val as u64;
                }
            }
        }

        // 纯内置轻量印记：顶部小爪印 + 居中柔心形 + 底部根据 text_hint 长度生成的短痕笔迹（零外部字体依赖）
        let mut stamp_mask = vec![0u8; w * h];
        Self::stamp_heart(&mut stamp_mask, w, h, cx, h as f32 * 0.46, 22.0);
        Self::stamp_paw(&mut stamp_mask, w, h, cx - 58.0, h as f32 * 0.36, 9.0);
        Self::stamp_paw(&mut stamp_mask, w, h, cx + 60.0, h as f32 * 0.38, 8.0);
        Self::stamp_hint_strokes(&mut stamp_mask, w, h, text_hint.unwrap_or("想你了"));

        // 3..=8 颗重力滑落水滴粒子
        let seed_len = text_hint.map(|s| s.chars().count()).unwrap_or(4);
        let drop_count = 3 + (seed_len % 6); // 严格落在 3..=8
        let mut drops = Vec::with_capacity(drop_count);
        for i in 0..drop_count {
            let frac = (i as f32 + 0.5) / drop_count as f32;
            let dx = w as f32 * (0.20 + frac * 0.60);
            let dy = h as f32 * (0.24 + ((i * 37) % 10) as f32 * 0.032);
            drops.push(FogDrop {
                x: dx,
                y: dy,
                vy: 9.0 + (i % 3) as f32 * 5.5,
                radius: 2.3 + (i % 3) as f32 * 0.85,
                wobble_phase: i as f32 * 1.4,
            });
        }

        Self {
            w,
            h,
            density,
            stamp_mask,
            initial_sum: initial_sum.max(1),
            drops,
            cleared_emitted: false,
            evap_factor: 1.0,
        }
    }

    fn stamp_heart(mask: &mut [u8], w: usize, h: usize, cx: f32, cy: f32, scale: f32) {
        let pad = (scale * 1.7) as i32;
        let x0 = (cx as i32 - pad).max(0);
        let x1 = (cx as i32 + pad).min(w as i32 - 1);
        let y0 = (cy as i32 - pad).max(0);
        let y1 = (cy as i32 + pad).min(h as i32 - 1);
        for py in y0..=y1 {
            let ny = -((py as f32 + 0.5 - cy) / scale);
            for px in x0..=x1 {
                let nx = (px as f32 + 0.5 - cx) / scale;
                // 心形隐式曲线 (x^2 + y^2 - 1)^3 - x^2 y^3 <= 0
                let a = nx * nx + ny * ny - 1.0;
                let v = a * a * a - nx * nx * ny * ny * ny;
                if v <= 0.0 && v >= -0.85 {
                    mask[py as usize * w + px as usize] = 175;
                }
            }
        }
    }

    fn stamp_paw(mask: &mut [u8], w: usize, h: usize, cx: f32, cy: f32, r: f32) {
        let pads = [
            (0.0, 0.25, 0.62),
            (-0.62, -0.58, 0.30),
            (-0.20, -0.84, 0.29),
            (0.24, -0.82, 0.29),
            (0.64, -0.52, 0.28),
        ];
        for (ox, oy, rr) in pads {
            let px0 = cx + ox * r * 1.5;
            let py0 = cy + oy * r * 1.4;
            let pr = r * rr;
            let x0 = (px0 - pr - 1.0).floor().max(0.0) as i32;
            let x1 = (px0 + pr + 1.0).ceil().min(w as f32 - 1.0) as i32;
            let y0 = (py0 - pr - 1.0).floor().max(0.0) as i32;
            let y1 = (py0 + pr + 1.0).ceil().min(h as f32 - 1.0) as i32;
            for py in y0..=y1 {
                for px in x0..=x1 {
                    let dx = px as f32 + 0.5 - px0;
                    let dy = py as f32 + 0.5 - py0;
                    if dx * dx + dy * dy <= pr * pr {
                        mask[py as usize * w + px as usize] = 165;
                    }
                }
            }
        }
    }

    fn stamp_hint_strokes(mask: &mut [u8], w: usize, h: usize, hint: &str) {
        let count = hint.chars().count().clamp(2, 10);
        let y_base = (h as f32 * 0.72) as i32;
        let seg_w = 14i32;
        let gap = 6i32;
        let total_w = count as i32 * seg_w + (count as i32 - 1) * gap;
        let start_x = ((w as i32 - total_w) / 2).max(20);
        for (i, ch) in hint.chars().take(count).enumerate() {
            let x0 = start_x + i as i32 * (seg_w + gap);
            let h_seed = ((ch as u32) % 5) as i32;
            // 绘制简洁几何短痕（指尖在雾气上划出的字迹印象，无外部字体依赖）
            for dx in 0..seg_w {
                let wave_y = y_base + (((dx + h_seed * 2) as f32 * 0.45).sin() * 2.5) as i32;
                for t in -1..=1 {
                    let py = wave_y + t;
                    let px = x0 + dx;
                    if px >= 0 && px < w as i32 && py >= 0 && py < h as i32 {
                        mask[py as usize * w + px as usize] = 185;
                    }
                }
            }
            if h_seed % 2 == 0 {
                let cx = x0 + seg_w / 2;
                for dy in -5..=4 {
                    let py = y_base + dy;
                    if cx >= 0 && cx < w as i32 && py >= 0 && py < h as i32 {
                        mask[py as usize * w + cx as usize] = 155;
                    }
                }
            }
        }
    }

    /// 圆形笔刷擦除雾浓度；首次达到 >= 55% 擦除率时返回 `true`（应发射 `catch` 事件）
    pub fn erase_circle(&mut self, cx: f32, cy: f32, radius: f32, strength: f32) -> bool {
        let r = radius.clamp(6.0, 56.0);
        let s = strength.clamp(0.15, 1.0);
        let x0 = (cx - r).floor().max(0.0) as i32;
        let x1 = (cx + r).ceil().min(self.w as f32 - 1.0) as i32;
        let y0 = (cy - r).floor().max(0.0) as i32;
        let y1 = (cy + r).ceil().min(self.h as f32 - 1.0) as i32;
        let r2 = r * r;
        let mut changed = false;

        for py in y0..=y1 {
            let dy = py as f32 + 0.5 - cy;
            let row = py as usize * self.w;
            for px in x0..=x1 {
                let dx = px as f32 + 0.5 - cx;
                let d2 = dx * dx + dy * dy;
                if d2 <= r2 {
                    let idx = row + px as usize;
                    let cur = self.density[idx];
                    if cur > 0 {
                        let falloff = 1.0 - (d2.sqrt() / r);
                        let sub = (falloff * s * 220.0).ceil() as u8;
                        self.density[idx] = cur.saturating_sub(sub);
                        changed = true;
                    }
                }
            }
        }

        if changed && !self.cleared_emitted && self.cleared_ratio() >= 0.55 {
            self.cleared_emitted = true;
            return true;
        }
        false
    }

    pub fn cleared_ratio(&self) -> f32 {
        let remaining: u64 = self.density.iter().map(|&v| v as u64).sum();
        if remaining >= self.initial_sum {
            0.0
        } else {
            ((self.initial_sum - remaining) as f32 / self.initial_sum as f32).clamp(0.0, 1.0)
        }
    }

    pub fn cleared_pct(&self) -> u32 {
        (self.cleared_ratio() * 100.0).round().clamp(0.0, 100.0) as u32
    }

    pub fn step(&mut self, dt: f32, elapsed_ms: u32, duration_ms: u32) {
        let dt_c = dt.clamp(0.008, 0.05);
        let dur = duration_ms.max(MIN_DURATION_MS) as f32;
        let prog = (elapsed_ms as f32 / dur).clamp(0.0, 1.0);
        // 前 60% 缓慢变淡，后 40% 自然蒸发收尾
        self.evap_factor = if prog < 0.6 {
            1.0 - prog * 0.20
        } else {
            (0.88 * (1.0 - (prog - 0.6) / 0.4)).max(0.0)
        };

        // 推进重力滑落水滴，并在雾面留下细微竖痕
        for drop in &mut self.drops {
            drop.wobble_phase += dt_c * 3.8;
            drop.vy = (drop.vy + 22.0 * dt_c).min(68.0);
            drop.y += drop.vy * dt_c;
            drop.x += drop.wobble_phase.sin() * 4.5 * dt_c;
            if drop.y >= self.h as f32 - 8.0 {
                drop.y = self.h as f32 * 0.22;
                drop.vy = 10.0;
            }
            let ix = drop.x.round() as i32;
            let iy = drop.y.round() as i32;
            if ix >= 1 && ix < self.w as i32 - 1 && iy >= 1 && iy < self.h as i32 - 1 {
                let idx = iy as usize * self.w + ix as usize;
                self.density[idx] = self.density[idx].saturating_sub(26);
            }
        }
    }

    pub fn render_bgra(&self, buf: &mut [u8], stride_px: usize, w: usize, h: usize) {
        let rw = self.w.min(w);
        let rh = self.h.min(h);
        let evap = self.evap_factor;
        if evap <= 0.01 {
            return;
        }
        for y in 0..rh {
            let src_row = y * self.w;
            for x in 0..rw {
                let idx = src_row + x;
                let d = self.density[idx];
                if d == 0 {
                    continue;
                }
                let stamp = self.stamp_mask[idx] as f32 / 255.0;
                // 雾面底色：柔白淡蓝玻璃霜感；印记区域透出微暖淡粉光晕
                let alpha = (d as f32 / 255.0) * 0.78 * evap * (1.0 - stamp * 0.42);
                if alpha > 0.004 {
                    let r = (232.0 + stamp * 22.0).min(255.0) as u8;
                    let g = (239.0 - stamp * 24.0).clamp(0.0, 255.0) as u8;
                    let b = (249.0 - stamp * 14.0).clamp(0.0, 255.0) as u8;
                    blend_premul(buf, stride_px, w, h, x as i32, y as i32, r, g, b, alpha);
                }
            }
        }
        // 水滴高光珠
        for drop in &self.drops {
            draw_aa_disc(
                buf,
                stride_px,
                w,
                h,
                drop.x,
                drop.y,
                drop.radius + 1.0,
                1.4,
                191,
                219,
                254,
                0.35 * evap,
            );
            draw_aa_disc(
                buf,
                stride_px,
                w,
                h,
                drop.x - 0.6,
                drop.y - 0.7,
                drop.radius * 0.45,
                0.7,
                255,
                255,
                255,
                0.85 * evap,
            );
        }
    }
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub(crate) struct LeashParticle {
    pub x: f32,
    pub y: f32,
    pub vx: f32,
    pub vy: f32,
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub life: f32,
    pub max_life: f32,
    pub size: f32,
}

#[allow(dead_code)]
pub(crate) struct ElasticLeashSim {
    pub anchor_x: f32,
    pub anchor_y: f32,
    pub end_x: f32,
    pub end_y: f32,
    pub snapped: bool,
    pub tension: f32,
    pub particles: Vec<LeashParticle>,
}

#[allow(dead_code)]
impl ElasticLeashSim {
    pub const REST_LEN: f32 = 90.0;
    pub const SPRING_K: f32 = 0.012;
    pub const SNAP_TENSION: f32 = 2.65;
    pub const SNAP_SPEED: f32 = 1650.0;

    pub fn new(anchor_x: f32, anchor_y: f32) -> Self {
        Self {
            anchor_x,
            anchor_y,
            end_x: anchor_x - 100.0,
            end_y: anchor_y - 40.0,
            snapped: false,
            tension: 0.0,
            particles: Vec::new(),
        }
    }

    /// 步进弹簧红线（绝不调用 SetCursorPos）；绷断瞬间返回 `true` 并炸出 12..=20 颗粒子
    pub fn step(&mut self, cursor_x: f32, cursor_y: f32, cursor_speed: f32, dt: f32) -> bool {
        let dt_c = dt.clamp(0.008, 0.05);
        if self.snapped {
            for p in &mut self.particles {
                p.vy += 420.0 * dt_c;
                p.x += p.vx * dt_c;
                p.y += p.vy * dt_c;
                p.vx *= 0.96;
                p.life = (p.life - dt_c).max(0.0);
            }
            self.particles.retain(|p| p.life > 0.01);
            return false;
        }

        // 动态裁剪端点使包围盒始终 <= 420×420
        let dx = cursor_x - self.anchor_x;
        let dy = cursor_y - self.anchor_y;
        let dist = (dx * dx + dy * dy).sqrt();
        let max_span = 360.0f32;
        if dist > max_span && dist > 1e-3 {
            let s = max_span / dist;
            self.end_x = self.anchor_x + dx * s;
            self.end_y = self.anchor_y + dy * s;
        } else {
            self.end_x = cursor_x;
            self.end_y = cursor_y;
        }

        let stretch = (dist - Self::REST_LEN).max(0.0);
        self.tension = stretch * Self::SPRING_K;

        if self.tension >= Self::SNAP_TENSION || (cursor_speed >= Self::SNAP_SPEED && dist > 120.0) {
            self.snapped = true;
            self.spawn_snap_particles(16);
            return true;
        }
        false
    }

    fn spawn_snap_particles(&mut self, count: usize) {
        let n = count.clamp(12, 20);
        let mx = (self.anchor_x + self.end_x) * 0.5;
        let my = (self.anchor_y + self.end_y) * 0.5;
        let palette = [
            (251u8, 113u8, 133u8),
            (254, 205, 211),
            (244, 63, 94),
            (253, 224, 71),
            (255, 241, 242),
        ];
        self.particles.clear();
        for i in 0..n {
            let angle = (i as f32 / n as f32) * std::f32::consts::TAU + (i % 3) as f32 * 0.21;
            let spd = 95.0 + ((i * 29) % 140) as f32;
            let (r, g, b) = palette[i % palette.len()];
            self.particles.push(LeashParticle {
                x: mx,
                y: my,
                vx: angle.cos() * spd,
                vy: angle.sin() * spd - 65.0,
                r,
                g,
                b,
                life: 0.72 + (i % 4) as f32 * 0.14,
                max_life: 1.15,
                size: 2.2 + (i % 3) as f32 * 1.1,
            });
        }
    }

    pub fn tight_bbox(&self, pad: i32) -> (i32, i32, i32, i32) {
        let mut min_x = self.anchor_x.min(self.end_x);
        let mut max_x = self.anchor_x.max(self.end_x);
        let mut min_y = self.anchor_y.min(self.end_y);
        let mut max_y = self.anchor_y.max(self.end_y);
        for p in &self.particles {
            min_x = min_x.min(p.x - p.size);
            max_x = max_x.max(p.x + p.size);
            min_y = min_y.min(p.y - p.size);
            max_y = max_y.max(p.y + p.size);
        }
        clamp_tight_bbox(min_x, min_y, max_x, max_y, pad)
    }

    pub fn render_bgra(&self, buf: &mut [u8], stride_px: usize, w: usize, h: usize, rect_x: i32, rect_y: i32, t_sec: f32) {
        if !self.snapped {
            let ax = (self.anchor_x - rect_x as f32).clamp(4.0, (w as f32) - 5.0);
            let ay = (self.anchor_y - rect_y as f32).clamp(4.0, (h as f32) - 5.0);
            let bx = (self.end_x - rect_x as f32).clamp(4.0, (w as f32) - 5.0);
            let by = (self.end_y - rect_y as f32).clamp(4.0, (h as f32) - 5.0);
            let stress = (self.tension / Self::SNAP_TENSION).clamp(0.0, 1.0);
            let sag = (1.0 - stress) * 28.0;
            let vibe = if stress > 0.65 { (t_sec * 48.0).sin() * 3.8 * stress } else { 0.0 };
            let segs = 12;
            let mut prev = (ax, ay);
            for i in 1..=segs {
                let f = i as f32 / segs as f32;
                let curve = (f * std::f32::consts::PI).sin();
                let nx = ax + (bx - ax) * f;
                let ny = ay + (by - ay) * f + curve * sag + curve * vibe;
                let thick = 2.4 - stress * 0.85;
                let glow_a = 0.24 + stress * 0.22;
                draw_aa_capsule(buf, stride_px, w, h, prev.0, prev.1, nx, ny, thick + 2.0, 3.0, 244, 63, 94, glow_a);
                draw_aa_capsule(buf, stride_px, w, h, prev.0, prev.1, nx, ny, thick, 1.1, 225, 29, 72, 0.94);
                prev = (nx, ny);
            }
            draw_aa_disc(buf, stride_px, w, h, ax, ay, 5.0, 2.2, 255, 241, 242, 0.92);
            draw_aa_disc(buf, stride_px, w, h, bx, by, 4.2, 2.0, 254, 205, 211, 0.90);
        } else {
            for p in &self.particles {
                let lx = p.x - rect_x as f32;
                let ly = p.y - rect_y as f32;
                let alpha = (p.life / p.max_life).clamp(0.0, 1.0);
                draw_aa_disc(buf, stride_px, w, h, lx, ly, p.size, 1.1, p.r, p.g, p.b, alpha * 0.95);
            }
        }
    }
}

/// 节拍/破壁边缘透明玻璃同心涟漪软绘（<= 3 圈）
#[allow(dead_code)]
pub(crate) fn render_glass_ripples_bgra(
    buf: &mut [u8],
    stride_px: usize,
    w: usize,
    h: usize,
    cx: f32,
    cy: f32,
    t_sec: f32,
    duration_sec: f32,
    ring_count: usize,
    is_edge: bool,
    edge_right: bool,
) {
    let rings = ring_count.clamp(1, 3);
    let dur = duration_sec.max(0.5);
    let max_r = (w.min(h) as f32 * if is_edge { 0.85 } else { 0.46 }).max(24.0);
    for i in 0..rings {
        let phase = ((t_sec / dur) * 1.15 - i as f32 * 0.22).clamp(0.0, 1.0);
        if phase <= 0.005 || phase >= 0.995 {
            continue;
        }
        let eased = 1.0 - (1.0 - phase).powi(2);
        let radius = 14.0 + eased * max_r;
        let thickness = 3.2 * (1.0 - phase * 0.65);
        let alpha = (1.0 - phase).powf(1.35) * if is_edge { 0.72 } else { 0.58 };
        let (cr, cg, cb) = if is_edge {
            (186u8, 230u8, 253u8)
        } else {
            (251u8, 113u8, 133u8)
        };
        let pad = radius + thickness + 3.0;
        let x0 = (cx - pad).floor().max(0.0) as i32;
        let x1 = (cx + pad).ceil().min(w as f32 - 1.0) as i32;
        let y0 = (cy - pad).floor().max(0.0) as i32;
        let y1 = (cy + pad).ceil().min(h as f32 - 1.0) as i32;
        for py in y0..=y1 {
            let dy = py as f32 + 0.5 - cy;
            for px in x0..=x1 {
                let dx = px as f32 + 0.5 - cx;
                if is_edge {
                    if edge_right && dx > 2.0 {
                        continue;
                    }
                    if !edge_right && dx < -2.0 {
                        continue;
                    }
                }
                let d = (dx * dx + dy * dy).sqrt();
                let dist_ring = (d - radius).abs();
                if dist_ring <= thickness + 1.8 {
                    let cov = 1.0 - smoothstep(thickness * 0.35, thickness + 1.8, dist_ring);
                    blend_premul(buf, stride_px, w, h, px, py, cr, cg, cb, alpha * cov);
                }
            }
        }
    }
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
        if frame % 10 == 0 && crate::screen_coords::is_fullscreen_or_busy() {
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
            if crate::desktop::is_boss_hidden() || crate::screen_coords::is_fullscreen_or_busy() {
                continue;
            }
            match req.kind.as_str() {
                "ribbon_tether" => run_ribbon_session(&inner, &class_w, hinst, &req),
                "desktop_ball" => run_ball_session(&inner, &class_w, hinst, &req),
                "breath_fog" => run_breath_fog_session(&inner, &class_w, hinst, &req),
                "cursor_elastic_leash" => run_elastic_leash_session(&inner, &class_w, hinst, &req),
                "beat_glass_ripple" => run_glass_ripple_session(&inner, &class_w, hinst, &req, false),
                "portal_edge_ripple" => run_glass_ripple_session(&inner, &class_w, hinst, &req, true),
                "polaroid_mirror_frame" => run_polaroid_mirror_frame_session(&inner, &class_w, hinst, &req),
                "close_rescue_sign" => run_close_rescue_sign_session(&inner, &class_w, hinst, &req),
                _ => {}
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

    fn run_breath_fog_session(
        inner: &LayeredFxInner,
        class_w: &[u16],
        hinst: HINSTANCE,
        req: &TriggerReq,
    ) {
        let Some(mut win) = LayeredWindow::create(class_w, hinst) else {
            return;
        };
        let fog_w = DEFAULT_FOG_W as i32;
        let fog_h = DEFAULT_FOG_H as i32;
        let Some(mut dib) = DibSurface::new(fog_w, fog_h) else {
            return;
        };

        let (_, pet_x, pet_y, roamer_on) = snapshot_roamer(&req.app);
        let anchor_pt = crate::window_watch::get_cursor_pos()
            .unwrap_or_else(|| {
                if roamer_on {
                    (pet_x as i32, pet_y as i32)
                } else {
                    (960, 520)
                }
            });
        let mon = crate::screen_coords::monitor_for_point(anchor_pt.0, anchor_pt.1);
        let rect_x = (mon.work_left + (mon.work_width() - fog_w) / 2).clamp(mon.left, (mon.right - fog_w).max(mon.left));
        let rect_y = (mon.work_top + (mon.work_height() - fog_h) / 2).clamp(mon.top, (mon.bottom - fog_h).max(mon.top));

        let mut sim = BreathFogSim::new(DEFAULT_FOG_W, DEFAULT_FOG_H, req.text_hint.as_deref());
        let duration_ms = req.duration_ms.clamp(MIN_DURATION_MS, MAX_DURATION_MS);

        emit_fx_event(&req.app, "breath_fog", "start", 0);
        win.ensure_shown_no_activate();

        let start = Instant::now();
        let deadline = start + Duration::from_millis(duration_ms as u64);
        let mut last_tick = start;
        let mut last_cursor = crate::window_watch::get_cursor_pos();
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
            let elapsed_ms = now.duration_since(start).as_millis() as u32;

            if let Some((cx, cy)) = crate::window_watch::get_cursor_pos() {
                let speed = if let Some((lx, ly)) = last_cursor {
                    (((cx - lx) as f32).powi(2) + ((cy - ly) as f32).powi(2)).sqrt() / dt
                } else {
                    0.0
                };
                last_cursor = Some((cx, cy));
                let lx = (cx - rect_x) as f32;
                let ly = (cy - rect_y) as f32;
                if lx >= -24.0 && lx <= (fog_w + 24) as f32 && ly >= -24.0 && ly <= (fog_h + 24) as f32 {
                    let brush_r = (20.0 + (speed / 900.0) * 18.0).clamp(18.0, 42.0);
                    let strength = (0.35 + (speed / 1200.0) * 0.55).clamp(0.32, 0.92);
                    if sim.erase_circle(lx, ly, brush_r, strength) {
                        emit_fx_event(&req.app, "breath_fog", "catch", sim.cleared_pct());
                    }
                }
            }

            sim.step(dt, elapsed_ms, duration_ms);
            let (buf, w, h) = dib.clear_and_slice();
            sim.render_bgra(buf, w, w, h);
            dib.present(win.hwnd, rect_x, rect_y);
            std::thread::sleep(Duration::from_millis(28));
        }

        let cleared_pct = sim.cleared_pct();
        drop(dib);
        drop(win);
        emit_fx_event(&req.app, "breath_fog", "end", cleared_pct);
    }

    fn run_elastic_leash_session(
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

        let (_, pet_x, pet_y, roamer_on) = snapshot_roamer(&req.app);
        let mon = crate::screen_coords::monitor_for_point(pet_x as i32, pet_y as i32);
        let mut anchor_x = if roamer_on { pet_x as f32 } else { (mon.work_right - 180) as f32 };
        let mut anchor_y = if roamer_on { (pet_y - 46.0) as f32 } else { (mon.work_bottom - 90) as f32 };
        let mut sim = ElasticLeashSim::new(anchor_x, anchor_y);

        emit_fx_event(&req.app, "cursor_elastic_leash", "start", 0);
        win.ensure_shown_no_activate();

        let start = Instant::now();
        let deadline = start + Duration::from_millis(req.duration_ms.clamp(MIN_DURATION_MS, 10_000) as u64);
        let mut last_tick = start;
        let mut last_cursor = crate::window_watch::get_cursor_pos();
        let mut snap_at: Option<Instant> = None;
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

            if frame % 6 == 0 && !sim.snapped {
                let (_, rx, ry, r_on) = snapshot_roamer(&req.app);
                if r_on {
                    anchor_x = rx as f32;
                    anchor_y = (ry - 46.0) as f32;
                    sim.anchor_x = anchor_x;
                    sim.anchor_y = anchor_y;
                }
            }

            let (cx, cy, speed) = if let Some((px, py)) = crate::window_watch::get_cursor_pos() {
                let spd = if let Some((lx, ly)) = last_cursor {
                    (((px - lx) as f32).powi(2) + ((py - ly) as f32).powi(2)).sqrt() / dt
                } else {
                    0.0
                };
                last_cursor = Some((px, py));
                (px as f32, py as f32, spd)
            } else {
                (anchor_x - 120.0, anchor_y - 60.0, 0.0)
            };

            if sim.step(cx, cy, speed, dt) {
                snap_at = Some(now);
                emit_fx_event(&req.app, "cursor_elastic_leash", "catch", 1);
            }
            if let Some(st_at) = snap_at {
                if now.duration_since(st_at) >= Duration::from_millis(900) || sim.particles.is_empty() {
                    break;
                }
            }

            let (rect_x, rect_y, need_w, need_h) = sim.tight_bbox(24);
            if !dib.ensure_size(need_w, need_h) {
                break;
            }
            let (buf, w, h) = dib.clear_and_slice();
            sim.render_bgra(buf, w, w, h, rect_x, rect_y, t_sec);
            dib.present(win.hwnd, rect_x, rect_y);
            std::thread::sleep(Duration::from_millis(24));
        }

        let snapped_flag = u32::from(sim.snapped);
        drop(dib);
        drop(win);
        emit_fx_event(&req.app, "cursor_elastic_leash", "end", snapped_flag);
    }

    fn run_glass_ripple_session(
        inner: &LayeredFxInner,
        class_w: &[u16],
        hinst: HINSTANCE,
        req: &TriggerReq,
        is_edge: bool,
    ) {
        let Some(mut win) = LayeredWindow::create(class_w, hinst) else {
            return;
        };
        let box_w: i32 = if is_edge { 220 } else { 280 };
        let box_h: i32 = if is_edge { 320 } else { 280 };
        let Some(mut dib) = DibSurface::new(box_w, box_h) else {
            return;
        };

        let (_, pet_x, pet_y, roamer_on) = snapshot_roamer(&req.app);
        let mon = crate::screen_coords::monitor_for_point(pet_x as i32, pet_y as i32);
        let edge_right = req.edge.as_deref() != Some("left");
        let y_ratio = req.y_ratio.unwrap_or(0.5).clamp(0.1, 0.9);

        let (rect_x, rect_y, cx, cy) = if is_edge {
            let cy_screen = mon.top as f32 + mon.height() as f32 * y_ratio;
            let ry = (cy_screen as i32 - box_h / 2).clamp(mon.top, (mon.bottom - box_h).max(mon.top));
            if edge_right {
                (mon.right - box_w, ry, box_w as f32 - 2.0, box_h as f32 * 0.5)
            } else {
                (mon.left, ry, 2.0, box_h as f32 * 0.5)
            }
        } else {
            let ax = if roamer_on { pet_x as i32 } else { mon.work_right - 180 };
            let ay = if roamer_on { (pet_y - 48.0) as i32 } else { mon.work_bottom - 120 };
            let rx = (ax - box_w / 2).clamp(mon.left, (mon.right - box_w).max(mon.left));
            let ry = (ay - box_h / 2).clamp(mon.top, (mon.bottom - box_h).max(mon.top));
            (rx, ry, box_w as f32 * 0.5, box_h as f32 * 0.5)
        };

        let dur_ms = req.duration_ms.clamp(MIN_DURATION_MS, 2_600);
        let dur_sec = dur_ms as f32 / 1000.0;
        let kind_name = if is_edge { "portal_edge_ripple" } else { "beat_glass_ripple" };

        emit_fx_event(&req.app, kind_name, "start", 0);
        win.ensure_shown_no_activate();

        let start = Instant::now();
        let deadline = start + Duration::from_millis(dur_ms as u64);
        let mut frame: u64 = 0;

        while Instant::now() < deadline {
            pump_messages();
            if should_abort(inner, req.gen, frame) {
                break;
            }
            frame = frame.wrapping_add(1);
            let t_sec = start.elapsed().as_secs_f32();
            let (buf, w, h) = dib.clear_and_slice();
            render_glass_ripples_bgra(buf, w, w, h, cx, cy, t_sec, dur_sec, 3, is_edge, edge_right);
            dib.present(win.hwnd, rect_x, rect_y);
            std::thread::sleep(Duration::from_millis(28));
        }

        drop(dib);
        drop(win);
        emit_fx_event(&req.app, kind_name, "end", 0);
    }

    fn run_polaroid_mirror_frame_session(
        inner: &LayeredFxInner,
        class_w: &[u16],
        hinst: HINSTANCE,
        req: &TriggerReq,
    ) {
        let Some(mut win) = LayeredWindow::create(class_w, hinst) else {
            return;
        };
        let (ix, iy, iw, ih) = req.frame_rect.unwrap_or((800, 420, 240, 135));
        let (outer_x, outer_y, outer_w, outer_h, hole_lx, hole_ly, hole_w, hole_h) =
            compute_polaroid_frame_layout(ix, iy, iw, ih);
        let Some(mut dib) = DibSurface::new(outer_w, outer_h) else {
            return;
        };

        emit_fx_event(&req.app, "polaroid_mirror_frame", "start", 0);
        win.ensure_shown_no_activate();

        let start = Instant::now();
        let deadline = start + Duration::from_millis(req.duration_ms.clamp(MIN_DURATION_MS, 30_000) as u64);
        let mut frame: u64 = 0;

        while Instant::now() < deadline {
            pump_messages();
            if should_abort(inner, req.gen, frame) {
                break;
            }
            frame = frame.wrapping_add(1);
            let t_sec = start.elapsed().as_secs_f32();
            let (buf, w, h) = dib.clear_and_slice();
            render_polaroid_mirror_frame_bgra(buf, w, w, h, hole_lx, hole_ly, hole_w, hole_h, t_sec);
            dib.present(win.hwnd, outer_x, outer_y);
            std::thread::sleep(Duration::from_millis(45));
        }

        drop(dib);
        drop(win);
        emit_fx_event(&req.app, "polaroid_mirror_frame", "end", 0);
    }

    fn run_close_rescue_sign_session(
        inner: &LayeredFxInner,
        class_w: &[u16],
        hinst: HINSTANCE,
        req: &TriggerReq,
    ) {
        let Some(mut win) = LayeredWindow::create(class_w, hinst) else {
            return;
        };
        let sign_w = CLOSE_RESCUE_W;
        let sign_h = CLOSE_RESCUE_H;
        let Some(mut dib) = DibSurface::new(sign_w, sign_h) else {
            return;
        };

        let cursor = crate::window_watch::get_cursor_pos().unwrap_or((960, 260));
        let mon = crate::screen_coords::monitor_for_point(cursor.0, cursor.1);
        let rect_x = (cursor.0 - sign_w - 10).clamp(mon.work_left + 8, (mon.work_right - sign_w - 8).max(mon.work_left + 8));
        let rect_y = (cursor.1 + 18).clamp(mon.work_top + 8, (mon.work_bottom - sign_h - 8).max(mon.work_top + 8));

        let dur_ms = req.duration_ms.clamp(MIN_DURATION_MS, 4_000);
        let dur_sec = dur_ms as f32 / 1000.0;

        emit_fx_event(&req.app, "close_rescue_sign", "start", 0);
        win.ensure_shown_no_activate();

        let start = Instant::now();
        let deadline = start + Duration::from_millis(dur_ms as u64);
        let mut frame: u64 = 0;

        while Instant::now() < deadline {
            pump_messages();
            if should_abort(inner, req.gen, frame) {
                break;
            }
            frame = frame.wrapping_add(1);
            let t_sec = start.elapsed().as_secs_f32();
            let (buf, w, h) = dib.clear_and_slice();
            render_close_rescue_sign_bgra(buf, w, w, h, t_sec, dur_sec);
            dib.present(win.hwnd, rect_x, rect_y);
            std::thread::sleep(Duration::from_millis(32));
        }

        drop(dib);
        drop(win);
        emit_fx_event(&req.app, "close_rescue_sign", "end", 0);
    }
}

// ============================================================================
// v0.15.0《活镜与撕页》纯 Rust 软绘：
// - `polaroid_mirror_frame`（<= 320×260，中央挖空 alpha == 0 露出下方 DWM Thumbnail）
// - `close_rescue_sign`（<= 280×160，暖黄警告牌 + 内置点阵 `Ctrl+S!` + 小爪子）
// ============================================================================

#[allow(dead_code)]
pub(crate) const MAX_POLAROID_W: i32 = 320;
#[allow(dead_code)]
pub(crate) const MAX_POLAROID_H: i32 = 260;
#[allow(dead_code)]
pub(crate) const CLOSE_RESCUE_W: i32 = 200;
#[allow(dead_code)]
pub(crate) const CLOSE_RESCUE_H: i32 = 104;

/// 计算拍立得相框外框与挖空洞局部坐标（严格 `<= 320×260`）
#[allow(dead_code)]
pub(crate) fn compute_polaroid_frame_layout(
    inner_x: i32,
    inner_y: i32,
    inner_w: i32,
    inner_h: i32,
) -> (i32, i32, i32, i32, usize, usize, usize, usize) {
    let hw = inner_w.clamp(80, 240);
    let hh = inner_h.clamp(60, 160);
    let pad_side = 18;
    let pad_top = 26;
    let pad_bottom = 44;
    let outer_w = (hw + pad_side * 2).clamp(120, MAX_POLAROID_W);
    let outer_h = (hh + pad_top + pad_bottom).clamp(120, MAX_POLAROID_H);
    let hole_lx = ((outer_w - hw) / 2).max(8) as usize;
    let hole_ly = pad_top.min(outer_h - hh - 12).max(8) as usize;
    (
        inner_x - hole_lx as i32,
        inner_y - hole_ly as i32,
        outer_w,
        outer_h,
        hole_lx,
        hole_ly,
        hw as usize,
        hh as usize,
    )
}

#[allow(dead_code)]
fn draw_filled_round_rect(
    buf: &mut [u8],
    stride_px: usize,
    w: usize,
    h: usize,
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    radius: f32,
    r: u8,
    g: u8,
    b: u8,
    alpha: f32,
) {
    let ix0 = x0.floor().max(0.0) as i32;
    let iy0 = y0.floor().max(0.0) as i32;
    let ix1 = x1.ceil().min(w as f32 - 1.0) as i32;
    let iy1 = y1.ceil().min(h as f32 - 1.0) as i32;
    let cx = (x0 + x1) * 0.5;
    let cy = (y0 + y1) * 0.5;
    let hw = ((x1 - x0) * 0.5 - radius).max(0.0);
    let hh = ((y1 - y0) * 0.5 - radius).max(0.0);
    for py in iy0..=iy1 {
        let dy = (py as f32 + 0.5 - cy).abs() - hh;
        for px in ix0..=ix1 {
            let dx = (px as f32 + 0.5 - cx).abs() - hw;
            let qx = dx.max(0.0);
            let qy = dy.max(0.0);
            let sdf = (qx * qx + qy * qy).sqrt() + dx.max(dy).min(0.0) - radius;
            if sdf <= 1.2 {
                let cov = 1.0 - smoothstep(-0.6, 1.2, sdf);
                blend_premul(buf, stride_px, w, h, px, py, r, g, b, alpha * cov);
            }
        }
    }
}

#[allow(dead_code)]
fn draw_cute_paw(buf: &mut [u8], stride_px: usize, w: usize, h: usize, cx: f32, cy: f32, scale: f32, alpha: f32) {
    // 软白毛绒爪轮廓
    draw_aa_disc(buf, stride_px, w, h, cx, cy, 11.0 * scale, 1.6, 255, 250, 245, alpha);
    // 粉红肉垫
    draw_aa_disc(buf, stride_px, w, h, cx, cy + 2.0 * scale, 5.2 * scale, 1.1, 251, 146, 168, alpha * 0.92);
    for (ox, oy) in [(-5.4, -3.5), (-1.9, -5.6), (1.9, -5.6), (5.4, -3.5)] {
        draw_aa_disc(
            buf,
            stride_px,
            w,
            h,
            cx + ox * scale,
            cy + oy * scale,
            2.3 * scale,
            0.9,
            251,
            146,
            168,
            alpha * 0.90,
        );
    }
}

/// 拍立得挖空纸相框：四周暖白纸边 + 顶部半透明胶带 + 底部抓框小爪子；**中央洞内强制清零 alpha == 0**
#[allow(dead_code)]
pub(crate) fn render_polaroid_mirror_frame_bgra(
    buf: &mut [u8],
    stride_px: usize,
    w: usize,
    h: usize,
    hole_x: usize,
    hole_y: usize,
    hole_w: usize,
    hole_h: usize,
    t_sec: f32,
) {
    let pulse = 0.88 + 0.12 * (t_sec * 3.1).sin();
    // 1) 柔和外边框阴影层
    draw_filled_round_rect(buf, stride_px, w, h, 3.0, 10.0, w as f32 - 3.0, h as f32 - 2.0, 12.0, 15, 23, 42, 0.24);
    // 2) 拍立得暖白纸框
    draw_filled_round_rect(buf, stride_px, w, h, 6.0, 12.0, w as f32 - 6.0, h as f32 - 6.0, 10.0, 252, 249, 242, 0.97);
    // 3) 内缘微金边线
    draw_filled_round_rect(
        buf,
        stride_px,
        w,
        h,
        hole_x as f32 - 2.0,
        hole_y as f32 - 2.0,
        (hole_x + hole_w) as f32 + 2.0,
        (hole_y + hole_h) as f32 + 2.0,
        3.0,
        244,
        114,
        142,
        0.52 * pulse,
    );

    // 4) 关键：中央活镜窗口严格挖空为完全透明（alpha == 0），零遮挡透出下方 DWM Thumbnail
    let hx_end = (hole_x + hole_w).min(w);
    let hy_end = (hole_y + hole_h).min(h);
    for py in hole_y..hy_end {
        for px in hole_x..hx_end {
            let idx = (py * stride_px + px) * 4;
            if idx + 3 < buf.len() {
                buf[idx] = 0;
                buf[idx + 1] = 0;
                buf[idx + 2] = 0;
                buf[idx + 3] = 0;
            }
        }
    }

    // 5) 顶部半透明和纸胶带
    let tape_cx = w as f32 * 0.5;
    draw_filled_round_rect(
        buf,
        stride_px,
        w,
        h,
        tape_cx - 34.0,
        3.0,
        tape_cx + 34.0,
        19.0,
        3.0,
        253,
        230,
        138,
        0.78,
    );

    // 6) 底部左右抓框小爪子（微幅呼吸轻晃）
    let bob = (t_sec * 4.2).sin() * 1.4;
    let paw_y = (hole_y + hole_h + 18) as f32 + bob;
    draw_cute_paw(buf, stride_px, w, h, w as f32 * 0.24, paw_y, 1.05, 0.98);
    draw_cute_paw(buf, stride_px, w, h, w as f32 * 0.76, paw_y - bob * 0.6, 1.05, 0.98);
}

#[allow(dead_code)]
fn glyph_5x7(ch: char) -> [u8; 7] {
    match ch {
        'C' => [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
        't' => [0b00100, 0b00100, 0b11110, 0b00100, 0b00100, 0b00101, 0b00010],
        'r' => [0b00000, 0b00000, 0b10110, 0b11001, 0b10000, 0b10000, 0b10000],
        'l' => [0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
        '+' => [0b00000, 0b00100, 0b00100, 0b11111, 0b00100, 0b00100, 0b00000],
        'S' => [0b01110, 0b10001, 0b10000, 0b01110, 0b00001, 0b10001, 0b01110],
        '!' => [0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00000, 0b00100],
        _ => [0; 7],
    }
}

/// 暖黄手绘感「Ctrl+S!」小举牌（内置 5×7 点阵字，零外部字体依赖）
#[allow(dead_code)]
pub(crate) fn render_close_rescue_sign_bgra(
    buf: &mut [u8],
    stride_px: usize,
    w: usize,
    h: usize,
    t_sec: f32,
    dur_sec: f32,
) {
    let dur = dur_sec.max(0.8);
    let fade = if t_sec < 0.2 {
        (t_sec / 0.2).clamp(0.0, 1.0)
    } else if t_sec > dur - 0.45 {
        ((dur - t_sec) / 0.45).clamp(0.0, 1.0)
    } else {
        1.0
    };
    if fade <= 0.01 {
        return;
    }
    let bob = (t_sec * 10.5).sin() * 2.8;
    // 阴影
    draw_filled_round_rect(buf, stride_px, w, h, 10.0, 10.0 + bob, w as f32 - 8.0, 68.0 + bob, 11.0, 15, 23, 42, 0.26 * fade);
    // 暖黄警告牌主体
    draw_filled_round_rect(buf, stride_px, w, h, 8.0, 6.0 + bob, w as f32 - 12.0, 64.0 + bob, 11.0, 254, 240, 138, 0.96 * fade);
    // 琥珀边框条纹
    draw_filled_round_rect(buf, stride_px, w, h, 14.0, 12.0 + bob, w as f32 - 18.0, 58.0 + bob, 8.0, 253, 224, 71, 0.92 * fade);
    // 内置点阵 `Ctrl+S!`
    let label = "Ctrl+S!";
    let scale = 3i32;
    let char_adv = 6 * scale;
    let total_w = label.chars().count() as i32 * char_adv;
    let start_x = ((w as i32 - total_w) / 2).max(16);
    let start_y = (25.0 + bob).round() as i32;
    for (ci, ch) in label.chars().enumerate() {
        let rows = glyph_5x7(ch);
        let gx0 = start_x + ci as i32 * char_adv;
        for (ry, bits) in rows.iter().enumerate() {
            for rx in 0..5 {
                if (bits & (1 << (4 - rx))) != 0 {
                    for sy in 0..scale {
                        for sx in 0..scale {
                            blend_premul(
                                buf,
                                stride_px,
                                w,
                                h,
                                gx0 + rx * scale + sx,
                                start_y + ry as i32 * scale + sy,
                                120,
                                53,
                                15,
                                0.96 * fade,
                            );
                        }
                    }
                }
            }
        }
    }
    // 牌底撑牌小爪子
    draw_cute_paw(buf, stride_px, w, h, w as f32 * 0.5, 76.0 + bob * 0.85, 1.0, 0.96 * fade);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_kind_all_eight_and_reject_unknown() {
        for k in [
            "ribbon_tether",
            "desktop_ball",
            "breath_fog",
            "cursor_elastic_leash",
            "beat_glass_ripple",
            "portal_edge_ripple",
            "polaroid_mirror_frame",
            "close_rescue_sign",
        ] {
            assert_eq!(validate_kind(k).unwrap(), k);
        }
        assert!(validate_kind("unknown_fx").is_err());
    }

    #[test]
    fn test_polaroid_mirror_frame_center_cutout_transparent() {
        let (_, _, ow, oh, hx, hy, hw, hh) = compute_polaroid_frame_layout(800, 400, 240, 135);
        assert!(ow <= MAX_POLAROID_W && oh <= MAX_POLAROID_H);
        let w = ow as usize;
        let h = oh as usize;
        let mut buf = vec![0u8; w * h * 4];
        render_polaroid_mirror_frame_bgra(&mut buf, w, w, h, hx, hy, hw, hh, 0.4);
        // 中央挖空区域任意像素必须 alpha == 0
        for py in (hy + 2)..(hy + hh - 2) {
            for px in (hx + 2)..(hx + hw - 2) {
                let alpha = buf[(py * w + px) * 4 + 3];
                assert_eq!(alpha, 0, "hole pixel ({},{}) must stay transparent", px, py);
            }
        }
        // 外框底部与顶部胶带区必须有可见像素
        let bottom_alpha = buf[((hy + hh + 12) * w + w / 2) * 4 + 3];
        assert!(bottom_alpha > 200, "polaroid bottom paper border should be opaque");
    }

    #[test]
    fn test_close_rescue_sign_bbox_and_pixels() {
        assert!(CLOSE_RESCUE_W <= 280 && CLOSE_RESCUE_H <= 160);
        let w = CLOSE_RESCUE_W as usize;
        let h = CLOSE_RESCUE_H as usize;
        let mut buf = vec![0u8; w * h * 4];
        render_close_rescue_sign_bgra(&mut buf, w, w, h, 0.6, 2.6);
        let painted = buf.chunks_exact(4).filter(|px| px[3] > 180).count();
        assert!(painted > 1500, "close rescue sign should paint solid card & glyphs");
    }

    #[test]
    fn test_clamp_tight_bbox_never_exceeds_420() {
        let (_, _, w, h) = clamp_tight_bbox(-100.0, -50.0, 900.0, 800.0, 24);
        assert!(w <= 420 && h <= 420);
        let (_, _, w2, h2) = clamp_tight_bbox(10.0, 10.0, 12.0, 12.0, 2);
        assert!(w2 >= 32 && h2 >= 32 && w2 <= 420 && h2 <= 420);
        // 420 * 420 * 4 = 705_600 bytes (<= 705 KB strict cap)
        assert_eq!((MAX_RECT_W * MAX_RECT_H * 4) as usize, 705_600);
    }

    #[test]
    fn test_breath_fog_erase_catch_and_drops() {
        let mut sim = BreathFogSim::new(DEFAULT_FOG_W, DEFAULT_FOG_H, Some("想你了"));
        assert_eq!(sim.w, 320);
        assert_eq!(sim.h, 260);
        assert!((3..=8).contains(&sim.drops.len()));
        assert_eq!(sim.cleared_pct(), 0);

        let initial_drop_y = sim.drops[0].y;
        sim.step(0.033, 500, 12_000);
        assert!(sim.drops[0].y > initial_drop_y, "droplet should fall with gravity");

        // 大面积擦除雾面直到 >=55% 触发一次 catch
        let mut caught_count = 0;
        for gy in (20..240).step_by(34) {
            for gx in (20..300).step_by(34) {
                if sim.erase_circle(gx as f32, gy as f32, 34.0, 1.0) {
                    caught_count += 1;
                }
            }
        }
        assert!(sim.cleared_pct() >= 55);
        assert_eq!(caught_count, 1, "catch event must fire exactly once");

        // 自然蒸发到末尾应趋近 0
        sim.step(0.033, 12_000, 12_000);
        assert!(sim.evap_factor <= 0.01);
    }

    #[test]
    fn test_elastic_leash_snap_and_particles() {
        let mut sim = ElasticLeashSim::new(500.0, 500.0);
        assert!(!sim.snapped);
        // 轻拉不断裂
        let snapped_soft = sim.step(600.0, 520.0, 120.0, 0.033);
        assert!(!snapped_soft);
        assert!(!sim.snapped);
        // 超大张力触发绷断
        let snapped_hard = sim.step(980.0, 500.0, 600.0, 0.033);
        assert!(snapped_hard);
        assert!(sim.snapped);
        assert!((12..=20).contains(&sim.particles.len()));

        let (_, _, bw, bh) = sim.tight_bbox(24);
        assert!(bw <= 420 && bh <= 420);

        let p0_y = sim.particles[0].y;
        sim.step(980.0, 500.0, 0.0, 0.033);
        assert!(sim.particles[0].y != p0_y);
    }

    #[test]
    fn test_glass_ripples_render_writes_alpha() {
        let w = 128usize;
        let h = 128usize;
        let mut buf = vec![0u8; w * h * 4];
        render_glass_ripples_bgra(&mut buf, w, w, h, 64.0, 64.0, 0.5, 1.8, 3, false, false);
        let non_zero_alpha = buf.chunks_exact(4).filter(|px| px[3] > 0).count();
        assert!(non_zero_alpha > 50);
    }
}
