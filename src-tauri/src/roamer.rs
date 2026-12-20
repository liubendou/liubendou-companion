//! v0.7.0 身体革命：寄生整个 Windows 桌面的活体物理小狗引擎
//! - 320×210 透明置顶无阴影窗口（index.html?mode=roamer）
//! - 透明区域全点击穿透，仅在鼠标进入小狗身体/叼着的纸团/捉迷藏露出耳尾热区时动态关闭穿透
//! - 真实窗口边界感知：任务栏巡逻 -> 抛物线跳上真实窗口标题栏 -> 跟随窗口拖动 -> 急刹悬崖吊单杠 -> 多级坠落弹跳
//! - v0.12.0 P0-2：悬崖吊单杠托救、高皮质醇侧边框偷瞄（WallPeek）、掀窗捉迷藏（HideSeek）、WASAPI 电平律动响应
//! - 拎后颈皮交互：GetAsyncKeyState(VK_LBUTTON) 丝滑跟手 + 摆锤倾角 + 松手重力落回最近窗台/任务栏
//! - 100% 安全无害：绝不触碰任何真实文件；全屏游戏/视频自动缩回右下角打盹；关闭时 0% CPU 休眠

use rand::Rng;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};

use crate::window_watch::{self, WindowRect};
use crate::AppState;

const WIN_W_LOGICAL: f64 = 320.0;
const WIN_H_LOGICAL: f64 = 210.0;
// 小狗脚底在窗口内的逻辑坐标（居中偏下，上方留给气泡，左右留给肉垫脚印）
const FOOT_X_LOGICAL: f64 = 160.0;
const FOOT_Y_LOGICAL: f64 = 188.0;
const ROAMER_STATS_KV_KEY: &str = "roamer_stats_v1";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RoamerStats {
    pub ledge_rescues: u32,
    pub hideseek_wins: u32,
}

pub fn get_roamer_stats(db: &crate::memory::MemoryStore) -> RoamerStats {
    db.get_kv(ROAMER_STATS_KV_KEY)
        .and_then(|s| serde_json::from_str::<RoamerStats>(&s).ok())
        .unwrap_or_default()
}

fn record_roamer_stat(app: &AppHandle, rescue: bool, hideseek: bool) -> RoamerStats {
    let st = app.state::<AppState>();
    let db = st.db.lock().unwrap();
    let mut stats = get_roamer_stats(&db);
    if rescue {
        stats.ledge_rescues = stats.ledge_rescues.saturating_add(1);
    }
    if hideseek {
        stats.hideseek_wins = stats.hideseek_wins.saturating_add(1);
    }
    if let Ok(json) = serde_json::to_string(&stats) {
        db.set_kv(ROAMER_STATS_KV_KEY, &json);
    }
    stats
}

fn pick_hideseek_reward(app: &AppHandle) -> (String, String) {
    // 严格只从已烘焙 PrebakeStore 缓存或安全内置实话池取词；严禁唤醒休眠 4B、严禁剧透未解锁 Tier3 秘密！
    let prebaked = {
        let st = app.state::<AppState>();
        let mut pb = st.prebake.lock().unwrap();
        if let Some(reward) = pb.pop_reward_line() {
            Some((
                reward,
                "被掀出来那一下心跳好快……这句夸夸只给你听。".to_string(),
            ))
        } else if let Some(t) = pb.pop_touch("head") {
            Some((t.reply, t.inner_os))
        } else {
            pb.pop_peek().map(|p| {
                (
                    p,
                    "糟了，耳朵还是露太多了…被你找到其实有点开心。".to_string(),
                )
            })
        }
    };
    if let Some((cap, os)) = prebaked {
        return (cap, os);
    }
    const SAFE_POOL: [(&str, &str); 5] = [
        (
            "（瞬间捂脸爆红）作、作弊！你肯定偷看我尾巴了！",
            "明明藏得那么好……被掀窗找到的那一下心跳超快。",
        ),
        (
            "哼，算你眼尖！这局让你赢，下一局我换个更刁钻的窗！",
            "才不是故意把耳朵留在外边等你来找的。",
        ),
        (
            "呜啊别盯着我看——耳尖都藏不住了还怎么当高冷小狗！",
            "一被你找到就忍不住摇尾巴，真没出息。",
        ),
        (
            "（假装淡定整理毛发）咳，我本来就打算出来了。",
            "幸好你真的有在找我，不是随便滑过去。",
        ),
        (
            "被抓现行啦……那作为奖励，摸头次数先给你赊一笔。",
            "每次被你从窗口后面揪出来，都觉得被认真偏爱着。",
        ),
    ];
    let idx = rand::thread_rng().gen_range(0..SAFE_POOL.len());
    (SAFE_POOL[idx].0.to_string(), SAFE_POOL[idx].1.to_string())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RoamMode {
    Patrol,
    Jump,
    Perch,
    Dragged,
    Sleep,
    Runaway,
    Yarn,
    LedgeHang,
    WallPeek,
    HideSeek,
    PortalSqueeze,
    PortalInPhone,
    PortalReturn,
}

impl RoamMode {
    fn as_str(self) -> &'static str {
        match self {
            RoamMode::Patrol => "patrol",
            RoamMode::Jump => "jump",
            RoamMode::Perch => "perch",
            RoamMode::Dragged => "dragged",
            RoamMode::Sleep => "sleep",
            RoamMode::Runaway => "runaway",
            RoamMode::Yarn => "yarn",
            RoamMode::LedgeHang => "ledge_hang",
            RoamMode::WallPeek => "wall_peek",
            RoamMode::HideSeek => "hide_seek",
            RoamMode::PortalSqueeze => "portal_squeeze",
            RoamMode::PortalInPhone => "portal_in_phone",
            RoamMode::PortalReturn => "portal_return",
        }
    }
}

pub const PORTAL_ACK_TIMEOUT_MS: u64 = 2500;
pub const PORTAL_EDGE_HOLD_MS: u64 = 350;
const SPATIAL_EMIT_MIN_MS: u64 = 80;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SpatialAudioPayload {
    pub source: String, // "roamer" | "peek" | "note" | "main" | "portal"
    pub pan: f32,
    pub occluded: bool,
    pub occlusion_ratio: f32,
    pub screen_x_ratio: f32,
    pub screen_y_ratio: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PortalTransitionPayload {
    pub phase: String, // "squeeze" | "depart" | "in_phone" | "timeout_bonk" | "returning" | "arrived"
    pub edge: String,  // "left" | "right"
    pub y_ratio: f32,
    pub squeeze: f32,
    pub note_preview: Option<String>,
    pub latency_ms: Option<u32>,
    pub portal_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PortalStatus {
    pub in_phone: bool,
    pub edge: String,
    pub portal_id: String,
    pub last_latency_ms: u32,
    pub paired: bool,
    pub phase: String,
}

#[derive(Debug, Clone)]
pub struct PortalState {
    pub phase: String,
    pub edge: String,
    pub y_ratio: f32,
    pub squeeze: f32,
    pub portal_id: Option<String>,
    pub depart_at: Option<Instant>,
    /// 仅在 E2E `send_portal_jump` 实际返回 `Ok(())` 后武装超时计时，避免慢网络 POST 误吃 ACK 预算
    pub ack_armed_at: Option<Instant>,
    pub last_latency_ms: Option<u32>,
    pub note_preview: Option<String>,
}

impl Default for PortalState {
    fn default() -> Self {
        Self {
            phase: "idle".to_string(),
            edge: "right".to_string(),
            y_ratio: 0.72,
            squeeze: 0.0,
            portal_id: None,
            depart_at: None,
            ack_armed_at: None,
            last_latency_ms: None,
            note_preview: None,
        }
    }
}

impl PortalState {
    pub fn begin_squeeze(&mut self, edge: &str, y_ratio: f32, squeeze: f32) -> PortalTransitionPayload {
        self.phase = "squeeze".to_string();
        self.edge = normalize_portal_edge(edge).to_string();
        self.y_ratio = y_ratio.clamp(0.12, 0.88);
        self.squeeze = squeeze.clamp(0.0, 1.0);
        PortalTransitionPayload {
            phase: "squeeze".to_string(),
            edge: self.edge.clone(),
            y_ratio: self.y_ratio,
            squeeze: self.squeeze,
            note_preview: self.note_preview.clone(),
            latency_ms: None,
            portal_id: self.portal_id.clone().unwrap_or_default(),
        }
    }

    pub fn depart(
        &mut self,
        portal_id: String,
        edge: &str,
        y_ratio: f32,
        note: Option<String>,
        now: Instant,
    ) -> PortalTransitionPayload {
        self.phase = "depart".to_string();
        self.edge = normalize_portal_edge(edge).to_string();
        self.y_ratio = y_ratio.clamp(0.12, 0.88);
        self.squeeze = 1.0;
        self.portal_id = Some(portal_id.clone());
        self.depart_at = Some(now);
        self.ack_armed_at = None;
        self.last_latency_ms = None;
        self.note_preview = note.map(|s| s.trim().chars().take(48).collect::<String>()).filter(|s| !s.is_empty());
        PortalTransitionPayload {
            phase: "depart".to_string(),
            edge: self.edge.clone(),
            y_ratio: self.y_ratio,
            squeeze: 1.0,
            note_preview: self.note_preview.clone(),
            latency_ms: None,
            portal_id,
        }
    }

    /// `send_portal_jump` 返回 `Ok(())` 后武装 2500ms ACK 超时倒计时（不覆盖已收到 ACK 的状态）
    pub fn mark_depart_sent(&mut self, portal_id: &str, now: Instant) {
        if self.phase == "depart" && self.portal_id.as_deref() == Some(portal_id) {
            self.depart_at = Some(now);
            self.ack_armed_at = Some(now);
        }
    }

    /// 2500ms 内收到 ACK 时返回 Some(PortalTransitionPayload)（phase = "in_phone"）
    pub fn on_ack(&mut self, ack_id: Option<&str>, now: Instant) -> Option<PortalTransitionPayload> {
        if self.phase != "depart" && self.phase != "in_phone" {
            return None;
        }
        if let (Some(expected), Some(got)) = (self.portal_id.as_deref(), ack_id.filter(|s| !s.is_empty())) {
            if expected != got {
                return None;
            }
        }
        let latency_ms = self
            .depart_at
            .map(|t| now.duration_since(t).as_millis().min(u32::MAX as u128) as u32)
            .unwrap_or(0);
        self.phase = "in_phone".to_string();
        self.last_latency_ms = Some(latency_ms);
        self.depart_at = None;
        self.ack_armed_at = None;
        Some(PortalTransitionPayload {
            phase: "in_phone".to_string(),
            edge: self.edge.clone(),
            y_ratio: self.y_ratio,
            squeeze: 1.0,
            note_preview: self.note_preview.clone(),
            latency_ms: Some(latency_ms),
            portal_id: self.portal_id.clone().unwrap_or_default(),
        })
    }

    /// 强制撞玻璃复位（用于未配对或 `send_portal_jump` 发送失败）
    pub fn force_timeout_bonk(&mut self, portal_id: &str) -> Option<PortalTransitionPayload> {
        if self.phase != "depart" || self.portal_id.as_deref() != Some(portal_id) {
            return None;
        }
        self.phase = "timeout_bonk".to_string();
        self.depart_at = None;
        self.ack_armed_at = None;
        self.squeeze = 0.0;
        let pid = self.portal_id.clone().unwrap_or_default();
        Some(PortalTransitionPayload {
            phase: "timeout_bonk".to_string(),
            edge: self.edge.clone(),
            y_ratio: self.y_ratio,
            squeeze: 0.0,
            note_preview: self.note_preview.clone(),
            latency_ms: None,
            portal_id: pid,
        })
    }

    /// 超时检查：depart 状态在 `ack_armed_at` 武装后经过 >= timeout_ms 未收到 ACK 则触发 timeout_bonk
    pub fn check_timeout(&mut self, now: Instant, timeout_ms: u64) -> Option<PortalTransitionPayload> {
        if self.phase != "depart" {
            return None;
        }
        let armed_at = self.ack_armed_at?;
        if now.duration_since(armed_at) < Duration::from_millis(timeout_ms) {
            return None;
        }
        self.phase = "timeout_bonk".to_string();
        self.depart_at = None;
        self.ack_armed_at = None;
        self.squeeze = 0.0;
        let pid = self.portal_id.clone().unwrap_or_default();
        Some(PortalTransitionPayload {
            phase: "timeout_bonk".to_string(),
            edge: self.edge.clone(),
            y_ratio: self.y_ratio,
            squeeze: 0.0,
            note_preview: self.note_preview.clone(),
            latency_ms: None,
            portal_id: pid,
        })
    }

    pub fn begin_return(
        &mut self,
        edge: &str,
        y_ratio: f32,
        reply_note: Option<String>,
    ) -> PortalTransitionPayload {
        self.phase = "returning".to_string();
        self.edge = normalize_portal_edge(edge).to_string();
        self.y_ratio = y_ratio.clamp(0.12, 0.88);
        self.squeeze = 0.8;
        self.depart_at = None;
        self.ack_armed_at = None;
        self.note_preview = reply_note
            .map(|s| s.trim().chars().take(48).collect::<String>())
            .filter(|s| !s.is_empty());
        PortalTransitionPayload {
            phase: "returning".to_string(),
            edge: self.edge.clone(),
            y_ratio: self.y_ratio,
            squeeze: 0.8,
            note_preview: self.note_preview.clone(),
            latency_ms: self.last_latency_ms,
            portal_id: self.portal_id.clone().unwrap_or_default(),
        }
    }

    pub fn arrive(&mut self) -> PortalTransitionPayload {
        self.phase = "arrived".to_string();
        self.squeeze = 0.0;
        self.depart_at = None;
        self.ack_armed_at = None;
        let payload = PortalTransitionPayload {
            phase: "arrived".to_string(),
            edge: self.edge.clone(),
            y_ratio: self.y_ratio,
            squeeze: 0.0,
            note_preview: self.note_preview.clone(),
            latency_ms: self.last_latency_ms,
            portal_id: self.portal_id.clone().unwrap_or_default(),
        };
        self.phase = "idle".to_string();
        self.portal_id = None;
        payload
    }

    pub fn snapshot(&self) -> PortalStatus {
        PortalStatus {
            in_phone: self.phase == "in_phone" || self.phase == "depart",
            edge: self.edge.clone(),
            portal_id: self.portal_id.clone().unwrap_or_default(),
            last_latency_ms: self.last_latency_ms.unwrap_or(0),
            paired: false,
            phase: self.phase.clone(),
        }
    }
}

pub fn normalize_portal_edge(raw: &str) -> &'static str {
    if raw.trim().eq_ignore_ascii_case("left") {
        "left"
    } else {
        "right"
    }
}

pub fn compute_spatial_audio_payload(
    source: &str,
    x: f64,
    y: f64,
    bounds: &crate::screen_coords::VirtualScreenBounds,
    occluded: bool,
) -> SpatialAudioPayload {
    let pan = crate::screen_coords::normalize_x_to_pan(x, bounds);
    let sx = ((x - bounds.left as f64) / bounds.width() as f64).clamp(0.0, 1.0) as f32;
    let sy = ((y - bounds.top as f64) / bounds.height() as f64).clamp(0.0, 1.0) as f32;
    SpatialAudioPayload {
        source: source.to_string(),
        pan,
        occluded,
        occlusion_ratio: if occluded { 0.85 } else { 0.0 },
        screen_x_ratio: sx,
        screen_y_ratio: sy,
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct RoamerFrame {
    pub state: String,
    pub facing: i8, // 1 right, -1 left
    pub mood: String,
    pub bpm: u32,
    pub squash_x: f32,
    pub squash_y: f32,
    pub swing_deg: f32,
    pub gaze_x: f32, // -1.0 .. 1.0
    pub gaze_y: f32, // -1.0 .. 1.0
    pub bubble: Option<String>,
    pub bubble_seq: u64,
    pub carrying_note: bool,
    pub note_text: Option<String>,
    pub paw_seq: u64,
    pub asleep: bool,
    pub listening: bool,
    pub bundle: bool,
    pub yarn_x: Option<f32>,
    pub yarn_y: Option<f32>,
    pub peeking_part: Option<String>, // "ear" | "tail"
    pub hide_progress: f32,           // 0.0 ..= 1.0
    pub hide_revealed: bool,
    pub ledge_danger: f32,            // 0.0 ..= 1.0
    pub audio_beat: bool,
    pub audio_peak: f32,
}

struct RoamerInner {
    mode: RoamMode,
    // 脚底中心点（物理像素）
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
    facing: i8,
    perch_hwnd: usize,
    perch_offset_x: f64,
    last_perch_x: i32,
    last_perch_y: i32,
    mode_until: Instant,
    next_window_scan: Instant,
    cached_windows: Vec<WindowRect>,
    bubble: Option<String>,
    bubble_until: Instant,
    bubble_seq: u64,
    last_slip_bubble: Instant,
    carrying_note: bool,
    note_text: Option<String>,
    last_note_spawn: Instant,
    paw_seq: u64,
    paw_dist: f64,
    drag_grabbed: bool,
    last_drag_x: f64,
    swing_deg: f32,
    ignoring_cursor: bool,
    window_shown: bool,
    initialized: bool,
    runaway_dir: i8,
    runaway_next_peek: Instant,
    runaway_peek_until: Instant,
    runaway_step: u8,
    yarn_active: bool,
    desktop_ball_active: bool,
    yarn_world_x: f64,
    yarn_world_y: f64,
    yarn_vx: f64,
    yarn_vy: f64,
    // v0.12.0 P0-2：悬崖吊单杠 & 多级坠落
    last_perch_vx: f64,
    ledge_started_at: Instant,
    ledge_duration: Duration,
    ledge_danger: f32,
    ledge_cooldown_until: Instant,
    ledge_pending_rescue_stat: bool,
    falling_from_ledge: bool,
    last_fall_from_hwnd: usize,
    bounces_left: u8,
    // v0.12.0 P0-2：侧边框半脸偷瞄（WallPeek）
    wall_peek_hwnd: usize,
    wall_peek_side: i8, // -1 left edge, 1 right edge
    wall_peek_ratio_y: f64,
    last_wall_peek: Instant,
    // v0.12.0 P0-2：掀窗捉迷藏（HideSeek）
    hide_hwnd: usize,
    hide_origin_x: i32,
    hide_origin_y: i32,
    hide_side: i8, // -1 left, 1 right, 0 top
    hide_anchor_offset_y: f64,
    hide_anchor_offset_x: f64,
    peeking_part: Option<String>, // "ear" | "tail"
    hide_started_at: Instant,
    hide_duration: Duration,
    hide_progress: f32,
    hide_revealed: bool,
    hide_reveal_until: Instant,
    hide_pending_reward: bool,
    // v0.12.0 P0-1：WASAPI 律动反应
    beat_hop_until: Instant,
    last_silence_bubble: Instant,
    last_spike_bubble: Instant,
    // v0.14.0：破壁穿屏 & 3D 空间声场遥测
    edge_hold_edge: Option<&'static str>,
    edge_hold_since: Option<Instant>,
    portal_squeeze_started: Instant,
    portal_edge: &'static str,
    portal_y_ratio: f32,
    portal_ripple_fired: bool,
    portal_return_note: Option<String>,
    portal_return_started: Instant,
    portal_local: PortalState,
    last_spatial_emit: Instant,
    last_spatial_mode: &'static str,
    last_spatial_occluded: bool,
}

impl Default for RoamerInner {
    fn default() -> Self {
        let now = Instant::now();
        Self {
            mode: RoamMode::Patrol,
            x: 1100.0,
            y: 960.0,
            vx: -58.0,
            vy: 0.0,
            facing: -1,
            perch_hwnd: 0,
            perch_offset_x: 120.0,
            last_perch_x: 0,
            last_perch_y: 0,
            mode_until: now + Duration::from_secs(7),
            next_window_scan: now,
            cached_windows: vec![],
            bubble: None,
            bubble_until: now,
            bubble_seq: 0,
            last_slip_bubble: now - Duration::from_secs(60),
            carrying_note: false,
            note_text: None,
            last_note_spawn: now,
            paw_seq: 0,
            paw_dist: 0.0,
            drag_grabbed: false,
            last_drag_x: 0.0,
            swing_deg: 0.0,
            ignoring_cursor: true,
            window_shown: false,
            initialized: false,
            runaway_dir: 1,
            runaway_next_peek: now,
            runaway_peek_until: now,
            runaway_step: 0,
            yarn_active: false,
            desktop_ball_active: false,
            yarn_world_x: 900.0,
            yarn_world_y: 900.0,
            yarn_vx: 0.0,
            yarn_vy: 0.0,
            last_perch_vx: 0.0,
            ledge_started_at: now,
            ledge_duration: Duration::from_millis(2500),
            ledge_danger: 0.0,
            ledge_cooldown_until: now,
            ledge_pending_rescue_stat: false,
            falling_from_ledge: false,
            last_fall_from_hwnd: 0,
            bounces_left: 0,
            wall_peek_hwnd: 0,
            wall_peek_side: 1,
            wall_peek_ratio_y: 0.35,
            last_wall_peek: now - Duration::from_secs(60),
            hide_hwnd: 0,
            hide_origin_x: 0,
            hide_origin_y: 0,
            hide_side: 1,
            hide_anchor_offset_y: 90.0,
            hide_anchor_offset_x: 120.0,
            peeking_part: None,
            hide_started_at: now,
            hide_duration: Duration::from_secs(45),
            hide_progress: 0.0,
            hide_revealed: false,
            hide_reveal_until: now,
            hide_pending_reward: false,
            beat_hop_until: now,
            last_silence_bubble: now - Duration::from_secs(120),
            last_spike_bubble: now - Duration::from_secs(120),
            edge_hold_edge: None,
            edge_hold_since: None,
            portal_squeeze_started: now,
            portal_edge: "right",
            portal_y_ratio: 0.72,
            portal_ripple_fired: false,
            portal_return_note: None,
            portal_return_started: now,
            portal_local: PortalState::default(),
            last_spatial_emit: now - Duration::from_secs(5),
            last_spatial_mode: "patrol",
            last_spatial_occluded: false,
        }
    }
}

pub struct RoamerController {
    enabled: AtomicBool,
    inner: Mutex<RoamerInner>,
}

impl RoamerController {
    pub fn new(initial_enabled: bool) -> Self {
        Self {
            enabled: AtomicBool::new(initial_enabled),
            inner: Mutex::new(RoamerInner::default()),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    pub fn set_enabled(&self, app: &AppHandle, on: bool) {
        self.enabled.store(on, Ordering::Relaxed);
        let mut st = self.inner.lock().unwrap();
        if on {
            st.initialized = false;
            st.mode = RoamMode::Patrol;
            st.perch_hwnd = 0;
            st.wall_peek_hwnd = 0;
            st.hide_hwnd = 0;
            st.peeking_part = None;
            st.hide_progress = 0.0;
            st.hide_revealed = false;
            st.hide_pending_reward = false;
            st.ledge_danger = 0.0;
            st.ledge_pending_rescue_stat = false;
            st.falling_from_ledge = false;
            st.desktop_ball_active = false;
            st.yarn_active = false;
            st.say("出来巡逻啦，别想背着我偷懒。", 4);
        } else if let Some(w) = app.get_webview_window("roamer") {
            let _ = w.hide();
            st.window_shown = false;
            st.drag_grabbed = false;
        }
    }

    pub fn set_dragging(&self, dragging: bool) {
        let mut st = self.inner.lock().unwrap();
        if dragging {
            st.drag_grabbed = true;
            st.mode = RoamMode::Dragged;
            st.perch_hwnd = 0;
            st.wall_peek_hwnd = 0;
            st.hide_hwnd = 0;
            st.peeking_part = None;
            st.hide_revealed = false;
            st.hide_progress = 0.0;
            st.hide_pending_reward = false;
            st.ledge_danger = 0.0;
            st.falling_from_ledge = false;
            st.desktop_ball_active = false;
            st.yarn_active = false;
            st.vx = 0.0;
            st.vy = 0.0;
            if let Some((cx, _)) = window_watch::get_cursor_pos() {
                st.last_drag_x = cx as f64;
            }
            let lines = [
                "放、放我下来！拎后颈很丢脸的！",
                "喂！别像拎小猫一样晃我！",
                "再晃下去我待会儿就咬你鼠标光标！",
            ];
            let pick = lines[rand::thread_rng().gen_range(0..lines.len())];
            st.say(pick, 3);
        } else if st.drag_grabbed {
            st.drag_grabbed = false;
            st.mode = RoamMode::Jump;
            st.vy = 40.0;
        }
    }

    pub fn on_pet_click(&self) -> Option<String> {
        let mut st = self.inner.lock().unwrap();
        let now = Instant::now();
        if st.mode == RoamMode::HideSeek && !st.hide_revealed {
            st.hide_revealed = true;
            st.hide_pending_reward = true;
            st.hide_reveal_until = now + Duration::from_secs(4);
            st.hide_progress = 1.0;
            st.say("（瞬间捂脸爆红）被、被抓现行了！", 4);
            return None;
        }
        if st.mode == RoamMode::LedgeHang {
            st.mode = RoamMode::Perch;
            st.ledge_danger = 0.0;
            st.mode_until = now + Duration::from_secs(12);
            st.ledge_cooldown_until = now + Duration::from_secs(8);
            st.ledge_pending_rescue_stat = true;
            st.say("（耳根瞬间红透）谁、谁要你拉了！我自己爬得上来！", 4);
            return None;
        }
        if st.mode == RoamMode::WallPeek {
            st.wall_peek_hwnd = 0;
            st.mode = RoamMode::Jump;
            st.vy = -180.0;
            st.vx = -(st.wall_peek_side as f64) * 90.0;
            st.say("（猛地缩回尾巴）…被发现了，不许笑。", 4);
            return None;
        }
        if st.mode == RoamMode::Runaway {
            st.mode = RoamMode::Patrol;
            st.facing = -st.runaway_dir;
            st.mode_until = Instant::now() + Duration::from_secs(9);
            st.say("（瞬间把小包袱藏到身后，耳根爆红）…既然你挽留我了，那就勉强留下来吧！", 5);
            return None;
        }
        if st.carrying_note {
            let txt = st.note_text.take().unwrap_or_else(|| "不准只看别的窗口，偶尔也要看我一眼。".into());
            st.carrying_note = false;
            st.say("哼，这才发现我叼给你的纸条。", 4);
            return Some(txt);
        }
        let lines = [
            "干嘛突然戳我……算了，多摸一下。",
            "爪子借你摸两秒，不许收回去。",
            "别光顾着忙，记得喝口水。",
            "（耳朵悄悄往你掌心蹭）……才没有很开心。",
        ];
        let pick = lines[rand::thread_rng().gen_range(0..lines.len())];
        st.say(pick, 4);
        None
    }

    pub fn offer_note(&self, text: String) {
        let mut st = self.inner.lock().unwrap();
        if !st.carrying_note {
            st.carrying_note = true;
            st.note_text = Some(text);
            st.last_note_spawn = Instant::now();
            st.say("叼了张纸条给你，点我拆开。", 6);
        }
    }

    pub fn say_line(&self, msg: &str, secs: u64) {
        let mut st = self.inner.lock().unwrap();
        st.say(msg, secs);
    }

    /// v0.9.0：假装背着红布包袱蜗牛速「离家出走」，每 2 秒回头偷看你拦不拦他
    pub fn trigger_runaway(&self, app: &AppHandle) {
        let was_off = !self.enabled.swap(true, Ordering::Relaxed);
        let (wa_l, _wa_t, wa_r, wa_b) = window_watch::get_work_area();
        let now = Instant::now();
        {
            let mut st = self.inner.lock().unwrap();
            if was_off || !st.initialized {
                st.x = ((wa_l + wa_r) as f64) * 0.56;
                st.y = wa_b as f64;
                st.initialized = true;
            }
            let mid = ((wa_l + wa_r) as f64) * 0.5;
            st.runaway_dir = if st.x >= mid { 1 } else { -1 };
            st.facing = st.runaway_dir;
            st.perch_hwnd = 0;
            st.yarn_active = false;
            st.desktop_ball_active = false;
            st.drag_grabbed = false;
            st.y = wa_b as f64;
            st.mode = RoamMode::Runaway;
            st.runaway_step = 0;
            st.runaway_next_peek = now + Duration::from_millis(2100);
            st.runaway_peek_until = now;
            st.mode_until = now + Duration::from_secs(24);
            st.say("哼，我离家出走了…你真不拦我吗？", 5);
        }
        if was_off {
            let _ = app.emit("roamer-toggled", true);
        }
    }

    /// v0.9.0：丢出一颗弹跳红毛线球，让小狗在任务栏上开心追逐 ~15 秒
    pub fn throw_yarn_ball(&self, app: &AppHandle) {
        let was_off = !self.enabled.swap(true, Ordering::Relaxed);
        let (wa_l, _wa_t, wa_r, wa_b) = window_watch::get_work_area();
        let scale = app
            .get_webview_window("roamer")
            .and_then(|w| w.scale_factor().ok())
            .unwrap_or(1.0)
            .max(1.0);
        let now = Instant::now();
        {
            let mut st = self.inner.lock().unwrap();
            if was_off || !st.initialized {
                st.x = ((wa_l + wa_r) as f64) * 0.52;
                st.y = wa_b as f64;
                st.initialized = true;
            }
            let dir = if st.x > (wa_l + wa_r) as f64 * 0.65 { -1.0 } else { 1.0 };
            st.facing = dir as i8;
            st.perch_hwnd = 0;
            st.drag_grabbed = false;
            st.y = wa_b as f64;
            st.mode = RoamMode::Yarn;
            st.desktop_ball_active = false;
            st.yarn_active = true;
            st.yarn_world_x = (st.x + dir * 92.0 * scale).clamp(wa_l as f64 + 60.0 * scale, wa_r as f64 - 60.0 * scale);
            st.yarn_world_y = wa_b as f64 - 68.0 * scale;
            st.yarn_vx = dir * 190.0 * scale;
            st.yarn_vy = -380.0 * scale;
            st.mode_until = now + Duration::from_secs(15);
            st.say("喂！丢红毛线球干嘛……（爪子已经冲出去了）", 4);
        }
        if was_off {
            let _ = app.emit("roamer-toggled", true);
        }
    }

    /// v0.13.0 P0-2：短锁快照真实窗口矩形与当前小狗脚底物理坐标（严禁锁内调用 Win32）
    pub fn snapshot_windows_and_pos(&self) -> (Vec<crate::window_watch::WindowRect>, f64, f64) {
        let st = self.inner.lock().unwrap();
        (st.cached_windows.clone(), st.x, st.y)
    }

    /// v0.13.0 P0-2：联动纯 Win32 `desktop_ball` 弹跳覆盖层，避免与内置 `throw_yarn_ball` 双球穿帮
    pub fn on_desktop_ball_update(&self, _app: &AppHandle, x: f64, y: f64, caught: bool) {
        if !self.is_enabled() {
            return;
        }
        let now = Instant::now();
        let mut st = self.inner.lock().unwrap();
        if matches!(
            st.mode,
            RoamMode::Dragged | RoamMode::HideSeek | RoamMode::LedgeHang | RoamMode::Sleep
        ) {
            return;
        }
        if caught {
            st.desktop_ball_active = false;
            st.yarn_active = false;
            st.mode = RoamMode::Patrol;
            st.facing = if x >= st.x { 1 } else { -1 };
            st.mode_until = now + Duration::from_secs(9);
            st.say("哼，接住啦！下次丢远点！", 4);
            return;
        }
        let entering = !st.desktop_ball_active || st.mode != RoamMode::Yarn;
        st.perch_hwnd = 0;
        st.wall_peek_hwnd = 0;
        st.hide_hwnd = 0;
        st.peeking_part = None;
        st.ledge_danger = 0.0;
        st.falling_from_ledge = false;
        st.desktop_ball_active = true;
        // 关键：关闭 roamer WebView2 内置毛线球渲染，彻底杜绝双球穿帮
        st.yarn_active = false;
        st.mode = RoamMode::Yarn;
        st.yarn_world_x = x;
        st.yarn_world_y = y;
        st.mode_until = now + Duration::from_millis(1200);
        if entering {
            st.facing = if x >= st.x { 1 } else { -1 };
            st.say("喂！这球怎么弹满屏幕……（爪子冲出去了）", 3);
        }
    }

    /// v0.12.0 P0-2：发起「掀窗捉迷藏」— 优先挑非最大化可见窗外边框露 32% 耳/尾，拖动>=48px/最小化/关闭/点耳尖即抓出！
    pub fn start_hide_and_seek(&self, app: &AppHandle) -> Result<String, String> {
        // 锁外调用 Win32，杜绝跨线程死锁
        let (wa_l, wa_t, wa_r, wa_b) = window_watch::get_work_area();
        let wa_w = (wa_r - wa_l).max(640);
        let wa_h = (wa_b - wa_t).max(480);
        let wins = window_watch::list_perchable_windows();
        let scale = app
            .get_webview_window("roamer")
            .and_then(|w| w.scale_factor().ok())
            .unwrap_or(1.0)
            .max(1.0);

        let mut rng = rand::thread_rng();
        let part = if rng.gen_bool(0.55) { "ear" } else { "tail" };

        // 优先挑选非最大化且某一条外边框有足够露边空间的可见窗口
        let mut chosen: Option<(WindowRect, i8, f64, f64)> = None;
        let margin_side = (52.0 * scale) as i32;
        let margin_top = (64.0 * scale) as i32;

        let mut non_max: Vec<WindowRect> = wins
            .into_iter()
            .filter(|w| {
                let ww = w.right - w.left;
                let wh = w.bottom - w.top;
                let is_maximized = ww >= (wa_w as f64 * 0.94) as i32 && wh >= (wa_h as f64 * 0.94) as i32;
                !is_maximized && ww >= (260.0 * scale) as i32 && wh >= (180.0 * scale) as i32
            })
            .collect();
        if !non_max.is_empty() {
            let start_idx = rng.gen_range(0..non_max.len());
            for i in 0..non_max.len() {
                let w = &non_max[(start_idx + i) % non_max.len()];
                let can_left = w.left - wa_l >= margin_side;
                let can_right = wa_r - w.right >= margin_side;
                let can_top = w.top - wa_t >= margin_top;
                let side = if can_right && (!can_left || rng.gen_bool(0.5)) {
                    Some(1i8)
                } else if can_left {
                    Some(-1i8)
                } else if can_top {
                    Some(0i8)
                } else {
                    None
                };
                if let Some(s) = side {
                    let wh = (w.bottom - w.top).max(160) as f64;
                    let ww = (w.right - w.left).max(260) as f64;
                    let oy = if part == "ear" {
                        (wh * 0.28).clamp(58.0 * scale, (wh - 42.0 * scale).max(58.0 * scale))
                    } else {
                        (wh * 0.62).clamp(64.0 * scale, (wh - 30.0 * scale).max(64.0 * scale))
                    };
                    let ox = rng.gen_range((64.0 * scale)..=((ww - 64.0 * scale).max(65.0 * scale)));
                    chosen = Some((w.clone(), s, ox, oy));
                    break;
                }
            }
            non_max.clear();
        }

        let was_off = !self.enabled.swap(true, Ordering::Relaxed);
        let now = Instant::now();
        let challenge_msg: String;
        {
            let mut st = self.inner.lock().unwrap();
            st.perch_hwnd = 0;
            st.wall_peek_hwnd = 0;
            st.yarn_active = false;
            st.desktop_ball_active = false;
            st.drag_grabbed = false;
            st.ledge_danger = 0.0;
            st.falling_from_ledge = false;
            st.mode = RoamMode::HideSeek;
            st.peeking_part = Some(part.to_string());
            st.hide_started_at = now;
            st.hide_duration = Duration::from_secs(45);
            st.hide_progress = 0.0;
            st.hide_revealed = false;
            st.hide_pending_reward = false;
            st.hide_reveal_until = now;
            st.initialized = true;

            if let Some((win, side, ox, oy)) = chosen {
                let title_short: String = win.title.chars().take(12).collect();
                st.hide_hwnd = win.hwnd_id;
                st.hide_origin_x = win.left;
                st.hide_origin_y = win.top;
                st.hide_side = side;
                st.hide_anchor_offset_x = ox;
                st.hide_anchor_offset_y = oy;
                match side {
                    -1 => {
                        st.x = (win.left as f64) - 24.0 * scale;
                        st.y = (win.top as f64) + oy;
                        st.facing = -1;
                    }
                    1 => {
                        st.x = (win.right as f64) + 24.0 * scale;
                        st.y = (win.top as f64) + oy;
                        st.facing = 1;
                    }
                    _ => {
                        st.x = (win.left as f64) + ox;
                        st.y = (win.top as f64) + 24.0 * scale;
                        st.facing = if rng.gen_bool(0.5) { 1 } else { -1 };
                    }
                }
                challenge_msg = format!(
                    "我藏好啦！才不会告诉你我躲在「{}」边上露了一点{}呢——拖开窗口或点出来我就认输！",
                    title_short,
                    if part == "ear" { "耳尖" } else { "尾尖" }
                );
            } else {
                // 回退模式：锚定在侧边任务栏上方，避免最大化窗底边贴死遮挡
                let side = if rng.gen_bool(0.5) { 1i8 } else { -1i8 };
                st.hide_hwnd = 0;
                st.hide_origin_x = wa_l;
                st.hide_origin_y = wa_b;
                st.hide_side = side;
                st.x = if side > 0 {
                    (wa_r as f64) - 22.0 * scale
                } else {
                    (wa_l as f64) + 22.0 * scale
                };
                st.y = (wa_b as f64) - 56.0 * scale;
                st.facing = if side > 0 { -1 } else { 1 };
                challenge_msg = format!(
                    "屏幕被你占满啦，我只好躲在{}边上偷露一点{}，快来揪我！",
                    if side > 0 { "右" } else { "左" },
                    if part == "ear" { "耳尖" } else { "尾尖" }
                );
            }
            st.say(
                if part == "ear" {
                    "（偷偷把耳尖露在边上…）找不到我吧！"
                } else {
                    "（尾巴不小心露出来一点…）不准偷看！"
                },
                5,
            );
        }

        if was_off {
            let _ = app.emit("roamer-toggled", true);
        }
        Ok(challenge_msg)
    }

    // --- v0.14.0：破壁穿屏状态机外部接口 ---

    pub fn get_portal_status(&self) -> PortalStatus {
        let st = self.inner.lock().unwrap();
        st.portal_local.snapshot()
    }

    pub fn trigger_portal_jump(
        &self,
        app: &AppHandle,
        edge: Option<String>,
        y_ratio: Option<f32>,
        note: Option<String>,
    ) -> Result<String, String> {
        let norm_edge = edge
            .as_deref()
            .map(normalize_portal_edge)
            .unwrap_or("right");
        let yr = y_ratio.unwrap_or(0.72).clamp(0.12, 0.88);
        let carried = note
            .or_else(|| {
                let st = self.inner.lock().unwrap();
                if st.carrying_note {
                    st.note_text.clone()
                } else {
                    None
                }
            })
            .map(|s| s.trim().chars().take(48).collect::<String>())
            .filter(|s| !s.is_empty());

        let portal_id = format!(
            "ptl-{}-{}",
            chrono::Utc::now().timestamp_millis(),
            rand::thread_rng().gen_range(1000u32..9999u32)
        );
        let now = Instant::now();
        let (depart_payload, vx_f, vy_f) = {
            let mut st = self.inner.lock().unwrap();
            st.mode = RoamMode::PortalInPhone;
            st.drag_grabbed = false;
            st.edge_hold_edge = None;
            st.edge_hold_since = None;
            st.portal_edge = norm_edge;
            st.portal_y_ratio = yr;
            st.portal_ripple_fired = false;
            let p = st
                .portal_local
                .depart(portal_id.clone(), norm_edge, yr, carried.clone(), now);
            let vx = if norm_edge == "right" { 380.0_f32 } else { -380.0_f32 };
            (p, vx, -140.0_f32)
        };

        let portal_snap = self.inner.lock().unwrap().portal_local.clone();
        if let Some(app_st) = app.try_state::<AppState>() {
            let mut ps = app_st.portal_state.lock().unwrap();
            *ps = portal_snap;
        }

        // 锁外隐藏 roamer 窗口并发射事件 + 涟漪 + E2E 发送
        if let Some(w) = app.get_webview_window("roamer") {
            let _ = w.hide();
        }
        {
            let mut st = self.inner.lock().unwrap();
            st.window_shown = false;
        }
        if let Some(app_st) = app.try_state::<AppState>() {
            let _ = app_st
                .layered_fx
                .trigger_portal_edge_ripple(app, norm_edge, yr, 1800);
        }
        let _ = app.emit("portal-transition", &depart_payload);

        spawn_portal_send_and_guard(
            app.clone(),
            portal_id.clone(),
            norm_edge.to_string(),
            yr,
            vx_f,
            vy_f,
            carried,
        );

        Ok(portal_id)
    }

    pub fn mark_depart_sent(&self, portal_id: &str, now: Instant) {
        let mut st = self.inner.lock().unwrap();
        st.portal_local.mark_depart_sent(portal_id, now);
    }

    /// 独立触发 `timeout_bonk`（供发送失败立即反弹与 2500ms tokio 守护定时器共用，巡逻窗关闭时也能安全复位）
    pub fn trigger_timeout_bonk_if_pending(&self, app: &AppHandle, portal_id: &str, force: bool) {
        let now = Instant::now();
        let roamer_on = self.is_enabled();
        let bonk_opt = {
            let mut st = self.inner.lock().unwrap();
            let ev = if force {
                st.portal_local.force_timeout_bonk(portal_id)
            } else {
                st.portal_local.check_timeout(now, PORTAL_ACK_TIMEOUT_MS)
            };
            if ev.is_some() {
                let bounds = crate::screen_coords::get_virtual_bounds();
                let mon = bounds.primary();
                let scale = mon.safe_scale();
                let (wa_l, wa_t, wa_r, wa_b) = mon.work_area_tuple();
                let dir = if st.portal_edge == "right" { -1.0 } else { 1.0 };
                st.x = if st.portal_edge == "right" {
                    (wa_r as f64) - 48.0 * scale
                } else {
                    (wa_l as f64) + 48.0 * scale
                };
                st.y = (wa_t as f64 + (wa_b - wa_t) as f64 * st.portal_y_ratio as f64)
                    .clamp(wa_t as f64 + 60.0 * scale, wa_b as f64);
                st.vx = dir * 220.0 * scale;
                st.vy = -190.0 * scale;
                st.facing = dir as i8;
                st.swing_deg = -dir as f32 * 22.0;
                st.mode = RoamMode::Jump;
                st.say("（咚！）手机门没开，撞玻璃上捂鼻子……", 4);
                st.window_shown = roamer_on;
            }
            ev
        };

        if let Some(bonk) = bonk_opt {
            let portal_snap = self.inner.lock().unwrap().portal_local.clone();
            if let Some(app_st) = app.try_state::<AppState>() {
                let mut ps = app_st.portal_state.lock().unwrap();
                *ps = portal_snap;
            }
            if roamer_on {
                if let Some(w) = app.get_webview_window("roamer") {
                    let _ = w.set_always_on_top(true);
                    let _ = w.show();
                }
            }
            let _ = app.emit("portal-transition", &bonk);
        }
    }

    pub fn on_portal_ack(&self, app: &AppHandle, portal_id: Option<&str>) {
        let now = Instant::now();
        let ack_payload = {
            let mut st = self.inner.lock().unwrap();
            st.portal_local.on_ack(portal_id, now)
        };
        if let Some(payload) = ack_payload {
            let portal_snap = self.inner.lock().unwrap().portal_local.clone();
            if let Some(app_st) = app.try_state::<AppState>() {
                let mut ps = app_st.portal_state.lock().unwrap();
                *ps = portal_snap;
            }
            let _ = app.emit("portal-transition", &payload);
        }
    }

    pub fn on_portal_return(
        &self,
        app: &AppHandle,
        edge: &str,
        y_ratio: f32,
        vx: f32,
        vy: f32,
        reply_note: Option<String>,
    ) {
        let norm_edge = normalize_portal_edge(edge);
        let yr = if y_ratio.is_finite() {
            y_ratio.clamp(0.12, 0.88)
        } else {
            0.72
        };
        let bounds = crate::screen_coords::get_virtual_bounds();
        let mon = bounds.primary();
        let scale = mon.safe_scale();
        let start_x = if norm_edge == "right" {
            mon.right as f64 - 28.0 * scale
        } else {
            mon.left as f64 + 28.0 * scale
        };
        let start_y = (mon.top as f64 + mon.height() as f64 * yr as f64)
            .clamp(mon.work_top as f64 + 60.0 * scale, mon.work_bottom as f64);
        let in_vx = if vx.is_finite() && vx.abs() > 20.0 {
            if norm_edge == "right" {
                -vx.abs() as f64
            } else {
                vx.abs() as f64
            }
        } else if norm_edge == "right" {
            -260.0 * scale
        } else {
            260.0 * scale
        };
        let in_vy = if vy.is_finite() {
            vy.clamp(-420.0, -60.0) as f64
        } else {
            -200.0 * scale
        };

        let ret_payload = {
            let mut st = self.inner.lock().unwrap();
            st.x = start_x;
            st.y = start_y;
            st.vx = in_vx;
            st.vy = in_vy;
            st.facing = if norm_edge == "right" { -1 } else { 1 };
            st.portal_edge = norm_edge;
            st.portal_y_ratio = yr;
            st.portal_return_started = Instant::now();
            st.portal_return_note = reply_note
                .clone()
                .map(|s| s.trim().chars().take(60).collect::<String>())
                .filter(|s| !s.is_empty());
            st.mode = RoamMode::PortalReturn;
            st.initialized = true;
            st.portal_local.begin_return(norm_edge, yr, reply_note)
        };

        self.enabled.store(true, Ordering::Relaxed);
        let portal_snap = self.inner.lock().unwrap().portal_local.clone();
        if let Some(app_st) = app.try_state::<AppState>() {
            {
                let mut ps = app_st.portal_state.lock().unwrap();
                *ps = portal_snap;
            }
            let _ = app_st
                .layered_fx
                .trigger_portal_edge_ripple(app, norm_edge, yr, 1800);
        }
        let _ = app.emit("portal-transition", &ret_payload);
        if let Some(w) = app.get_webview_window("roamer") {
            let _ = w.set_always_on_top(true);
            let _ = w.show();
        }
        {
            let mut st = self.inner.lock().unwrap();
            st.window_shown = true;
        }
    }
}

fn spawn_portal_send_and_guard(
    app: AppHandle,
    portal_id: String,
    edge: String,
    y_ratio: f32,
    vx_f: f32,
    vy_f: f32,
    carried_note: Option<String>,
) {
    tauri::async_runtime::spawn(async move {
        let send_res = crate::sync::send_portal_jump(
            &app,
            &portal_id,
            &edge,
            y_ratio,
            vx_f,
            vy_f,
            carried_note.as_deref(),
        )
        .await;

        if send_res.is_err() {
            if let Some(app_st) = app.try_state::<AppState>() {
                let roamer = app_st.roamer.clone();
                roamer.trigger_timeout_bonk_if_pending(&app, &portal_id, true);
            }
            return;
        }

        if let Some(app_st) = app.try_state::<AppState>() {
            app_st
                .roamer
                .mark_depart_sent(&portal_id, Instant::now());
        }

        tokio::time::sleep(Duration::from_millis(PORTAL_ACK_TIMEOUT_MS)).await;

        if let Some(app_st) = app.try_state::<AppState>() {
            let roamer = app_st.roamer.clone();
            roamer.trigger_timeout_bonk_if_pending(&app, &portal_id, false);
        }
    });
}

impl RoamerInner {
    fn say(&mut self, msg: &str, secs: u64) {
        self.bubble = Some(msg.to_string());
        self.bubble_until = Instant::now() + Duration::from_secs(secs);
        self.bubble_seq = self.bubble_seq.wrapping_add(1);
    }
}

pub fn spawn_roamer_loop(app: AppHandle, ctrl: Arc<RoamerController>) {
    tauri::async_runtime::spawn(async move {
        let mut last_tick = Instant::now();
        let mut frame_count: u64 = 0;

        loop {
            if !ctrl.is_enabled() || crate::desktop::is_boss_hidden() {
                tokio::time::sleep(Duration::from_millis(380)).await;
                last_tick = Instant::now();
                continue;
            }

            let dt = last_tick.elapsed().as_secs_f64().clamp(0.016, 0.08);
            last_tick = Instant::now();
            frame_count = frame_count.wrapping_add(1);

            let Some(win) = app.get_webview_window("roamer") else {
                tokio::time::sleep(Duration::from_millis(500)).await;
                continue;
            };
            let scale = win.scale_factor().unwrap_or(1.0).max(1.0);
            let win_w_px = WIN_W_LOGICAL * scale;
            let win_h_px = WIN_H_LOGICAL * scale;
            let foot_x_px = FOOT_X_LOGICAL * scale;
            let foot_y_px = FOOT_Y_LOGICAL * scale;

            let vbounds = crate::screen_coords::get_virtual_bounds();
            let cursor = window_watch::get_cursor_pos();
            let (cur_px, cur_py) = {
                let st = ctrl.inner.lock().unwrap();
                (st.x as i32, st.y as i32)
            };
            let active_mon = if let Some((cx, cy)) = cursor {
                if ctrl.inner.lock().unwrap().drag_grabbed {
                    crate::screen_coords::monitor_for_point_in(&vbounds, cx, cy)
                } else {
                    crate::screen_coords::monitor_for_point_in(&vbounds, cur_px, cur_py)
                }
            } else {
                crate::screen_coords::monitor_for_point_in(&vbounds, cur_px, cur_py)
            };
            let (wa_l, wa_t, wa_r, wa_b) = active_mon.work_area_tuple();
            let lbtn = window_watch::is_lbutton_down();
            let fullscreen = if frame_count % 12 == 0 {
                crate::screen_coords::is_fullscreen_or_busy()
            } else {
                false
            };

            let (mood_str, bpm, is_dnd, is_jealous) = {
                let st = app.state::<AppState>();
                let h = st.hormones.lock().unwrap();
                (
                    format!("{:?}", h.mood).to_lowercase(),
                    h.heart_rate_bpm(),
                    h.is_in_dnd(),
                    h.cortisol >= 66.0 || h.current_buff() == Some("lemon"),
                )
            };
            let is_listening = {
                let st = app.state::<AppState>();
                let has_track = st.media.lock().unwrap().track.is_some();
                has_track || app.get_webview_window("stage").is_some()
            };

            if is_dnd || crate::desktop::is_boss_hidden() {
                let mut hide_needed = false;
                {
                    let mut st = ctrl.inner.lock().unwrap();
                    if st.window_shown {
                        st.window_shown = false;
                        hide_needed = true;
                    }
                }
                if hide_needed {
                    let _ = win.hide();
                }
                tokio::time::sleep(Duration::from_millis(500)).await;
                continue;
            }

            // 先在锁外读取需扫描/查询的窗口句柄，杜绝持锁调用 EnumWindows / GetWindowRect 造成跨线程死锁
            let (need_scan, cur_perch_hwnd, cur_hide_hwnd, cur_wall_hwnd, cur_mode) = {
                let st = ctrl.inner.lock().unwrap();
                (
                    Instant::now() >= st.next_window_scan,
                    st.perch_hwnd,
                    st.hide_hwnd,
                    st.wall_peek_hwnd,
                    st.mode,
                )
            };
            let scanned_windows = if need_scan {
                Some(window_watch::list_perchable_windows())
            } else {
                None
            };
            let perch_rect = if matches!(cur_mode, RoamMode::Perch | RoamMode::LedgeHang)
                && cur_perch_hwnd != 0
            {
                window_watch::get_window_rect_by_id(cur_perch_hwnd)
            } else {
                None
            };
            let hide_rect = if cur_mode == RoamMode::HideSeek && cur_hide_hwnd != 0 {
                window_watch::get_window_rect_by_id(cur_hide_hwnd)
            } else {
                None
            };
            let wall_rect = if cur_mode == RoamMode::WallPeek && cur_wall_hwnd != 0 {
                window_watch::get_window_rect_by_id(cur_wall_hwnd)
            } else {
                None
            };

            // 锁外读取 WASAPI 标量电平律动状态
            let (audio_peak, audio_event) =
                if let Some(am) = app.try_state::<crate::audio_meter::AudioMeterState>() {
                    (am.latest_peak(), am.take_recent_event())
                } else {
                    (0.0, None)
                };

            let mut need_ledge_rescue_reward = false;
            let mut need_hideseek_reward = false;
            let mut portal_event_to_emit: Option<PortalTransitionPayload> = None;
            let mut portal_ripple_to_fire: Option<(&'static str, f32)> = None;
            let mut portal_depart_to_send: Option<(String, &'static str, f32, f32, f32, Option<String>)> = None;
            let mut portal_hide_win = false;
            let mut spatial_to_emit: Option<SpatialAudioPayload> = None;
            let spatial_enabled = app
                .try_state::<AppState>()
                .and_then(|s| s.v14_fx_config.lock().ok().map(|c| c.spatial_audio_enabled))
                .unwrap_or(true);
            let maybe_emit: Option<(i32, i32, bool, RoamerFrame, bool)>;
            {
                let mut st = ctrl.inner.lock().unwrap();
                let now = Instant::now();

                if !st.initialized {
                    st.x = (wa_r as f64) - 180.0 * scale;
                    st.y = wa_b as f64;
                    st.vx = -62.0 * scale;
                    st.vy = 0.0;
                    st.facing = -1;
                    st.initialized = true;
                }

                if now >= st.bubble_until {
                    st.bubble = None;
                }

                if let Some(wins) = scanned_windows {
                    st.cached_windows = wins;
                    st.next_window_scan = now + Duration::from_millis(650);
                }

                if fullscreen && st.mode != RoamMode::Dragged {
                    st.mode = RoamMode::Sleep;
                    st.x = (wa_r as f64) - 74.0 * scale;
                    st.y = wa_b as f64;
                    st.vx = 0.0;
                    st.vy = 0.0;
                    st.ledge_danger = 0.0;
                    st.hide_progress = 0.0;
                    st.hide_revealed = false;
                    st.peeking_part = None;
                    st.falling_from_ledge = false;
                    st.desktop_ball_active = false;
                    st.yarn_active = false;
                } else if st.mode == RoamMode::Sleep && !fullscreen && frame_count % 30 == 0 {
                    st.mode = RoamMode::Patrol;
                    st.mode_until = now + Duration::from_secs(8);
                }

                // 若在拖拽中但鼠标左键已松开，立刻切回重力下落
                if st.drag_grabbed && !lbtn {
                    st.drag_grabbed = false;
                    st.edge_hold_edge = None;
                    st.edge_hold_since = None;
                    st.mode = RoamMode::Jump;
                    st.vy = 30.0 * scale;
                }

                // 消费由 on_pet_click() 标记的悬崖托救统计
                if st.ledge_pending_rescue_stat {
                    st.ledge_pending_rescue_stat = false;
                    need_ledge_rescue_reward = true;
                }

                // 响应 WASAPI 标量电平事件（beat_drop 小跳 / sudden_silence 定格气泡 / late_night_spike 炸毛捂耳）
                if let Some(ev) = audio_event.as_deref() {
                    match ev {
                        "beat_drop" => {
                            if matches!(st.mode, RoamMode::Patrol | RoamMode::Perch | RoamMode::Yarn) {
                                st.beat_hop_until = now + Duration::from_millis(190);
                            }
                        }
                        "sudden_silence" => {
                            if !matches!(
                                st.mode,
                                RoamMode::Sleep | RoamMode::Dragged | RoamMode::HideSeek | RoamMode::LedgeHang
                            ) && st.last_silence_bubble.elapsed() >= Duration::from_secs(30)
                            {
                                st.last_silence_bubble = now;
                                st.say("（耳朵一竖）……怎么突然没声了？", 4);
                            }
                        }
                        "late_night_spike" => {
                            if !matches!(
                                st.mode,
                                RoamMode::Sleep | RoamMode::Dragged | RoamMode::HideSeek
                            ) && st.last_spike_bubble.elapsed() >= Duration::from_secs(60)
                            {
                                st.last_spike_bubble = now;
                                st.swing_deg = if st.facing >= 0 { -16.0 } else { 16.0 };
                                st.say("（吓到炸毛捂耳）这么晚放这么大声干嘛！", 4);
                            }
                        }
                        _ => {}
                    }
                }
                let audio_beat_now = now < st.beat_hop_until;

                // 偶尔叼一张纸条过来找你（至少间隔 9 分钟，且处于巡逻状态）
                if !st.carrying_note
                    && st.mode == RoamMode::Patrol
                    && st.last_note_spawn.elapsed() >= Duration::from_secs(540)
                    && frame_count % 60 == 0
                {
                    let note_pool = [
                        "刚才路过你任务栏，顺手塞张小纸条：记得想我。",
                        "废纸篓里可能有我偷偷写废的信，要不要翻翻他的房间？",
                        "盯着屏幕那么久了，抬头眨眨眼，再点开我一下。",
                    ];
                    let pick = note_pool[rand::thread_rng().gen_range(0..note_pool.len())];
                    st.carrying_note = true;
                    st.note_text = Some(pick.to_string());
                    st.last_note_spawn = now;
                    st.say("叼了张纸条给你，点我！", 6);
                }

                let mut squash_x: f32 = 1.0;
                let mut squash_y: f32 = 1.0;

                match st.mode {
                    RoamMode::Dragged => {
                        if let Some((cx, cy)) = cursor {
                            let dx = (cx as f64) - st.last_drag_x;
                            st.last_drag_x = cx as f64;
                            st.vx = (dx / dt).clamp(-900.0 * scale, 900.0 * scale);
                            let target_swing = ((-dx / scale) * 2.1).clamp(-34.0, 34.0) as f32;
                            st.swing_deg = st.swing_deg * 0.72 + target_swing * 0.28;
                            // 鼠标正好拎在后颈处（脚底上方约 74 逻辑像素）
                            st.x = cx as f64;
                            st.y = (cy as f64) + 74.0 * scale;

                            // 破壁穿屏边缘持续贴紧检测（>= 350ms 进入 PortalSqueeze）
                            let edge_thresh = (22.0 * scale) as i32;
                            let near_edge = if cx <= vbounds.left + edge_thresh {
                                Some("left")
                            } else if cx >= vbounds.right - edge_thresh {
                                Some("right")
                            } else {
                                None
                            };
                            if let Some(edge) = near_edge {
                                if st.edge_hold_edge == Some(edge) {
                                    if let Some(since) = st.edge_hold_since {
                                        if now.duration_since(since) >= Duration::from_millis(PORTAL_EDGE_HOLD_MS) {
                                            let yr = ((st.y - vbounds.top as f64) / vbounds.height() as f64)
                                                .clamp(0.12, 0.88) as f32;
                                            st.mode = RoamMode::PortalSqueeze;
                                            st.portal_edge = edge;
                                            st.portal_y_ratio = yr;
                                            st.portal_squeeze_started = now;
                                            st.portal_ripple_fired = false;
                                            portal_event_to_emit = Some(st.portal_local.begin_squeeze(edge, yr, 0.1));
                                        }
                                    }
                                } else {
                                    st.edge_hold_edge = Some(edge);
                                    st.edge_hold_since = Some(now);
                                }
                            } else {
                                st.edge_hold_edge = None;
                                st.edge_hold_since = None;
                            }
                        }
                        squash_x = 0.88;
                        squash_y = 1.14;
                    }
                    RoamMode::PortalSqueeze => {
                        let elapsed_ms = now.duration_since(st.portal_squeeze_started).as_millis() as f32;
                        let prog = (elapsed_ms / 520.0).clamp(0.0, 1.0);
                        if !st.portal_ripple_fired {
                            st.portal_ripple_fired = true;
                            portal_ripple_to_fire = Some((st.portal_edge, st.portal_y_ratio));
                        }
                        squash_x = 1.0 - prog * 0.62;
                        squash_y = 1.0 + prog * 0.42;
                        st.swing_deg = if st.portal_edge == "right" { 14.0 * prog } else { -14.0 * prog };
                        if !lbtn || prog >= 1.0 {
                            let pid = format!(
                                "ptl-{}-{}",
                                chrono::Utc::now().timestamp_millis(),
                                rand::thread_rng().gen_range(1000u32..9999u32)
                            );
                            let note = if st.carrying_note {
                                st.note_text.clone()
                            } else {
                                None
                            };
                            let edge_val = st.portal_edge;
                            let yr_val = st.portal_y_ratio;
                            let p = st.portal_local.depart(
                                pid.clone(),
                                edge_val,
                                yr_val,
                                note.clone(),
                                now,
                            );
                            portal_event_to_emit = Some(p);
                            let vx_f = if edge_val == "right" { 380.0_f32 } else { -380.0_f32 };
                            portal_depart_to_send = Some((pid, edge_val, yr_val, vx_f, -140.0_f32, note));
                            st.mode = RoamMode::PortalInPhone;
                            st.drag_grabbed = false;
                            st.edge_hold_edge = None;
                            st.edge_hold_since = None;
                            st.window_shown = false;
                            portal_hide_win = true;
                        } else {
                            let edge_val = st.portal_edge;
                            let yr_val = st.portal_y_ratio;
                            portal_event_to_emit = Some(
                                st.portal_local
                                    .begin_squeeze(edge_val, yr_val, prog),
                            );
                        }
                    }
                    RoamMode::PortalInPhone => {
                        // 1200ms ACK 超时守护：超时自动弹出反向反弹并播 timeout_bonk（绝不卡死消失！）
                        if let Some(bonk) = st.portal_local.check_timeout(now, PORTAL_ACK_TIMEOUT_MS) {
                            portal_event_to_emit = Some(bonk);
                            let dir = if st.portal_edge == "right" { -1.0 } else { 1.0 };
                            st.x = if st.portal_edge == "right" {
                                (wa_r as f64) - 48.0 * scale
                            } else {
                                (wa_l as f64) + 48.0 * scale
                            };
                            st.y = (wa_t as f64 + (wa_b - wa_t) as f64 * st.portal_y_ratio as f64)
                                .clamp(wa_t as f64 + 60.0 * scale, wa_b as f64);
                            st.vx = dir * 220.0 * scale;
                            st.vy = -190.0 * scale;
                            st.facing = dir as i8;
                            st.swing_deg = -dir as f32 * 22.0;
                            st.mode = RoamMode::Jump;
                            st.say("（咚！）手机门没开，撞玻璃上捂鼻子……", 4);
                        }
                    }
                    RoamMode::PortalReturn => {
                        let g = 1650.0 * scale;
                        st.vy += g * dt;
                        st.x += st.vx * dt;
                        st.y += st.vy * dt;
                        squash_x = 0.90;
                        squash_y = 1.12;
                        let min_x = (wa_l as f64) + 60.0 * scale;
                        let max_x = (wa_r as f64) - 60.0 * scale;
                        st.x = st.x.clamp(min_x, max_x);
                        if st.y >= wa_b as f64 || st.portal_return_started.elapsed() >= Duration::from_secs(3) {
                            st.y = wa_b as f64;
                            st.vy = 0.0;
                            st.vx = (st.facing as f64) * 62.0 * scale;
                            st.mode = RoamMode::Patrol;
                            st.mode_until = now + Duration::from_secs(9);
                            squash_x = 1.2;
                            squash_y = 0.82;
                            let reply_note = st.portal_return_note.take();
                            if let Some(txt) = reply_note {
                                st.say(&format!("从手机跳回来啦！带回：「{}」", txt), 5);
                            } else {
                                st.say("（啪嗒落地抖抖毛）从手机那边穿回来啦！", 4);
                            }
                            portal_event_to_emit = Some(st.portal_local.arrive());
                        }
                    }
                    RoamMode::Patrol => {
                        st.swing_deg *= 0.8;
                        st.ledge_danger = 0.0;
                        st.hide_progress = 0.0;
                        st.hide_revealed = false;
                        st.peeking_part = None;
                        let speed = if is_jealous { 96.0 } else { 62.0 } * scale;
                        if st.vx.abs() < 10.0 {
                            st.vx = (st.facing as f64) * speed;
                        }
                        st.x += st.vx * dt;
                        st.y = wa_b as f64;
                        let min_x = (wa_l as f64) + 84.0 * scale;
                        let max_x = (wa_r as f64) - 84.0 * scale;
                        if st.x <= min_x {
                            st.x = min_x;
                            st.vx = speed;
                            st.facing = 1;
                        } else if st.x >= max_x {
                            st.x = max_x;
                            st.vx = -speed;
                            st.facing = -1;
                        }
                        st.paw_dist += (st.vx * dt).abs();
                        if st.paw_dist >= 38.0 * scale {
                            st.paw_dist = 0.0;
                            st.paw_seq = st.paw_seq.wrapping_add(1);
                        }
                        let hop = (frame_count as f32 * 0.34).sin().abs();
                        squash_x = 1.0 - hop * 0.05;
                        squash_y = 1.0 + hop * 0.06;

                        if now >= st.mode_until {
                            let mut rng = rand::thread_rng();
                            // 高皮质醇/病娇偶发贴侧边框半脸偷瞄（WallPeek）
                            if is_jealous
                                && st.last_wall_peek.elapsed() >= Duration::from_secs(75)
                                && rng.gen_bool(0.32)
                            {
                                let peek_cands: Vec<&WindowRect> = st
                                    .cached_windows
                                    .iter()
                                    .filter(|w| {
                                        (w.bottom - w.top) >= (180.0 * scale) as i32
                                            && ((w.left - wa_l >= (56.0 * scale) as i32)
                                                || (wa_r - w.right >= (56.0 * scale) as i32))
                                    })
                                    .collect();
                                if !peek_cands.is_empty() {
                                    let target = peek_cands[rng.gen_range(0..peek_cands.len())];
                                    let side = if target.left - wa_l >= (56.0 * scale) as i32 {
                                        -1i8
                                    } else {
                                        1i8
                                    };
                                    st.wall_peek_hwnd = target.hwnd_id;
                                    st.wall_peek_side = side;
                                    st.wall_peek_ratio_y = rng.gen_range(0.30..0.55);
                                    st.last_wall_peek = now;
                                    st.mode = RoamMode::WallPeek;
                                    st.mode_until = now + Duration::from_secs(rng.gen_range(5..9));
                                    st.facing = if side < 0 { 1 } else { -1 };
                                    st.say("（贴在边框后偷瞄半张脸）……不准看别的。", 4);
                                } else {
                                    st.mode_until = now + Duration::from_secs(rng.gen_range(5..10));
                                }
                            } else {
                                // 寻找上方可起跳的真实窗口标题栏
                                let candidates: Vec<WindowRect> = st
                                    .cached_windows
                                    .iter()
                                    .filter(|w| {
                                        (w.top as f64) >= (wa_t as f64) + 86.0 * scale
                                            && (w.top as f64) <= (wa_b as f64) - 60.0 * scale
                                    })
                                    .cloned()
                                    .collect();
                                if !candidates.is_empty()
                                    && rng.gen_bool(if is_listening { 0.72 } else { 0.55 })
                                {
                                    let music_win = if is_listening {
                                        candidates.iter().find(|w| {
                                            w.title.contains("声色舞台")
                                                || w.title.to_lowercase().contains("folia")
                                                || w.title.contains("音乐")
                                                || w.title.contains("Spotify")
                                        })
                                    } else {
                                        None
                                    };
                                    let target = music_win
                                        .unwrap_or_else(|| &candidates[rng.gen_range(0..candidates.len())]);
                                    let tx = rng.gen_range(
                                        (target.left as f64 + 60.0 * scale)
                                            ..=((target.right as f64 - 60.0 * scale)
                                                .max(target.left as f64 + 61.0 * scale)),
                                    );
                                    let ty = target.top as f64;
                                    let flight = 0.62;
                                    let g = 1850.0 * scale;
                                    st.vx = (tx - st.x) / flight;
                                    st.vy = (ty - st.y - 0.5 * g * flight * flight) / flight;
                                    st.facing = if st.vx >= 0.0 { 1 } else { -1 };
                                    st.perch_hwnd = target.hwnd_id;
                                    st.perch_offset_x = tx - (target.left as f64);
                                    st.last_perch_x = target.left;
                                    st.last_perch_y = target.top;
                                    st.last_perch_vx = 0.0;
                                    st.falling_from_ledge = false;
                                    st.bounces_left = 0;
                                    st.mode = RoamMode::Jump;
                                } else {
                                    // 随机换方向巡逻
                                    if rng.gen_bool(0.45) {
                                        st.facing = -st.facing;
                                        st.vx = (st.facing as f64) * speed;
                                    }
                                    st.mode_until = now + Duration::from_secs(rng.gen_range(5..11));
                                }
                            }
                        }
                    }
                    RoamMode::Jump => {
                        st.swing_deg *= 0.85;
                        let g = 1850.0 * scale;
                        let prev_y = st.y;
                        st.vy += g * dt;
                        st.x += st.vx * dt;
                        st.y += st.vy * dt;
                        squash_x = 0.92;
                        squash_y = 1.1;

                        // 下落时优先检测目标或任意下方可见窗口标题栏（坠落时避开刚摔落的同一扇窗）
                        if st.vy > 0.0 {
                            let mut landed: Option<(usize, i32, i32, f64)> = None;
                            for w in &st.cached_windows {
                                if st.falling_from_ledge && w.hwnd_id == st.last_fall_from_hwnd {
                                    continue;
                                }
                                let top = w.top as f64;
                                if prev_y <= top + 14.0 * scale
                                    && st.y >= top
                                    && st.x >= (w.left as f64) + 28.0 * scale
                                    && st.x <= (w.right as f64) - 28.0 * scale
                                {
                                    landed = Some((w.hwnd_id, w.left, w.top, st.x - (w.left as f64)));
                                    break;
                                }
                            }
                            if let Some((hid, wl, wt, off_x)) = landed {
                                if st.falling_from_ledge && st.bounces_left > 0 {
                                    st.y = wt as f64;
                                    st.vy = -(st.vy.abs() * 0.42).max(160.0 * scale);
                                    st.vx *= 0.65;
                                    st.bounces_left = st.bounces_left.saturating_sub(1);
                                    squash_x = 1.24;
                                    squash_y = 0.76;
                                } else {
                                    let was_fall = st.falling_from_ledge;
                                    st.falling_from_ledge = false;
                                    st.bounces_left = 0;
                                    st.last_fall_from_hwnd = 0;
                                    st.mode = RoamMode::Perch;
                                    st.perch_hwnd = hid;
                                    st.perch_offset_x = off_x;
                                    st.last_perch_x = wl;
                                    st.last_perch_y = wt;
                                    st.last_perch_vx = 0.0;
                                    st.y = wt as f64;
                                    st.vx = 0.0;
                                    st.vy = 0.0;
                                    st.mode_until =
                                        now + Duration::from_secs(rand::thread_rng().gen_range(12..26));
                                    squash_x = 1.18;
                                    squash_y = 0.82;
                                    if was_fall {
                                        st.say("（啪嗒弹了一下抖抖毛）…刚才那是战略性换窗台！", 4);
                                    }
                                }
                            } else if st.y >= wa_b as f64 {
                                if st.falling_from_ledge && st.bounces_left > 0 {
                                    st.y = wa_b as f64;
                                    st.vy = -(st.vy.abs() * 0.42).max(170.0 * scale);
                                    st.vx *= 0.65;
                                    st.bounces_left = st.bounces_left.saturating_sub(1);
                                    squash_x = 1.26;
                                    squash_y = 0.74;
                                } else {
                                    let was_fall = st.falling_from_ledge;
                                    st.falling_from_ledge = false;
                                    st.bounces_left = 0;
                                    st.last_fall_from_hwnd = 0;
                                    st.y = wa_b as f64;
                                    st.vx = (st.facing as f64) * 62.0 * scale;
                                    st.vy = 0.0;
                                    st.perch_hwnd = 0;
                                    st.mode = RoamMode::Patrol;
                                    st.mode_until =
                                        now + Duration::from_secs(rand::thread_rng().gen_range(6..12));
                                    squash_x = 1.18;
                                    squash_y = 0.82;
                                    if was_fall {
                                        st.say("呜…屁股摔痛了，你居然没接住我！", 4);
                                    }
                                }
                            }
                        }
                        let min_x = (wa_l as f64) + 50.0 * scale;
                        let max_x = (wa_r as f64) - 50.0 * scale;
                        st.x = st.x.clamp(min_x, max_x);
                    }
                    RoamMode::Perch => {
                        st.swing_deg *= 0.82;
                        st.ledge_danger = 0.0;
                        if let Some((wl, wt, wr, _wb)) = perch_rect {
                            let dx = (wl - st.last_perch_x) as f64;
                            let dy = (wt - st.last_perch_y) as f64;
                            let prev_vx = st.last_perch_vx;
                            let win_vx = dx / dt;
                            let dvx = win_vx - prev_vx;
                            let win_speed = (dx * dx + dy * dy).sqrt() / dt;
                            st.last_perch_x = wl;
                            st.last_perch_y = wt;
                            st.last_perch_vx = win_vx;

                            let clamped_off = st.perch_offset_x.clamp(
                                40.0 * scale,
                                ((wr - wl) as f64 - 40.0 * scale).max(40.0 * scale),
                            );
                            st.x = (wl as f64) + clamped_off;
                            st.y = wt as f64;

                            // 急刹突变检测：触发 2.5s 悬崖吊单杠（LedgeHang）
                            let sudden_brake = dvx.abs() > 680.0 * scale
                                && (prev_vx.abs() > 260.0 * scale || win_vx.abs() > 480.0 * scale);
                            if (sudden_brake || win_speed > 980.0 * scale)
                                && now >= st.ledge_cooldown_until
                            {
                                st.mode = RoamMode::LedgeHang;
                                st.ledge_started_at = now;
                                st.ledge_duration = Duration::from_millis(2500);
                                st.ledge_danger = 0.02;
                                st.swing_deg = if dvx >= 0.0 { -18.0 } else { 18.0 };
                                st.y = (wt as f64) + 54.0 * scale;
                                st.say("呜哇抓不住了！快把鼠标垫到我脚下托一把！", 3);
                            } else if win_speed > 520.0 * scale
                                && st.last_slip_bubble.elapsed() >= Duration::from_secs(7)
                            {
                                st.swing_deg = if dx >= 0.0 { -20.0 } else { 20.0 };
                                st.last_slip_bubble = now;
                                st.say("喂！慢点拖窗口，甩下去算你的！", 3);
                            } else if now >= st.mode_until || (wt as f64) < (wa_t as f64) + 46.0 * scale
                            {
                                st.mode = RoamMode::Jump;
                                st.perch_hwnd = 0;
                                st.vx = (if rand::thread_rng().gen_bool(0.5) {
                                    1.0
                                } else {
                                    -1.0
                                }) * 140.0
                                    * scale;
                                st.vy = -260.0 * scale;
                            }
                        } else {
                            // 窗口被关掉或最小化了 -> 自然跳落
                            st.mode = RoamMode::Jump;
                            st.perch_hwnd = 0;
                            st.vy = -120.0 * scale;
                        }
                    }
                    RoamMode::LedgeHang => {
                        let elapsed = now.duration_since(st.ledge_started_at);
                        let prog = (elapsed.as_secs_f32() / st.ledge_duration.as_secs_f32())
                            .clamp(0.0, 1.0);
                        st.ledge_danger = prog;
                        let wiggle = (frame_count as f32 * 0.95).sin() * (8.0 + prog * 10.0);
                        st.swing_deg = wiggle;
                        squash_x = 0.90;
                        squash_y = 1.12;

                        if let Some((wl, wt, wr, _wb)) = perch_rect {
                            st.last_perch_x = wl;
                            st.last_perch_y = wt;
                            let clamped_off = st.perch_offset_x.clamp(
                                40.0 * scale,
                                ((wr - wl) as f64 - 40.0 * scale).max(40.0 * scale),
                            );
                            st.x = (wl as f64) + clamped_off;
                            st.y = (wt as f64) + 54.0 * scale;

                            // 光标凑到脚下托住（x±64px, y∈[pet_bottom-20, pet_bottom+72]）
                            let pet_bottom = st.y;
                            let rescued = cursor.map_or(false, |(cx, cy)| {
                                ((cx as f64) - st.x).abs() <= 64.0 * scale
                                    && (cy as f64) >= pet_bottom - 20.0 * scale
                                    && (cy as f64) <= pet_bottom + 72.0 * scale
                            });
                            if rescued {
                                st.mode = RoamMode::Perch;
                                st.y = wt as f64;
                                st.vx = 0.0;
                                st.vy = 0.0;
                                st.last_perch_vx = 0.0;
                                st.ledge_danger = 0.0;
                                st.swing_deg = 0.0;
                                st.mode_until = now + Duration::from_secs(12);
                                st.ledge_cooldown_until = now + Duration::from_secs(8);
                                need_ledge_rescue_reward = true;
                                squash_x = 1.16;
                                squash_y = 0.84;
                                let rescue_lines = [
                                    "（耳根瞬间红透）谁、谁要你托了！我自己爬得上来！",
                                    "哼…算你手脚还算快，这次就勉强记你一功。",
                                    "（紧紧抱住鼠标边沿又迅速松开）…手心有点暖。",
                                ];
                                let pick =
                                    rescue_lines[rand::thread_rng().gen_range(0..rescue_lines.len())];
                                st.say(pick, 4);
                            } else if elapsed >= st.ledge_duration {
                                // 没托住 -> 多级坠落并弹跳到下方另一扇窗口标题栏或任务栏
                                st.last_fall_from_hwnd = st.perch_hwnd;
                                st.perch_hwnd = 0;
                                st.falling_from_ledge = true;
                                st.bounces_left = 1;
                                st.ledge_danger = 0.0;
                                st.ledge_cooldown_until = now + Duration::from_secs(6);
                                st.mode = RoamMode::Jump;
                                st.vx = if st.facing >= 0 { 42.0 } else { -42.0 } * scale;
                                st.vy = 110.0 * scale;
                                st.say("呀啊啊——要掉下去了——！", 3);
                            }
                        } else {
                            // 窗口被关闭/最小化 -> 直接坠落
                            st.last_fall_from_hwnd = st.perch_hwnd;
                            st.perch_hwnd = 0;
                            st.falling_from_ledge = true;
                            st.bounces_left = 1;
                            st.ledge_danger = 0.0;
                            st.mode = RoamMode::Jump;
                            st.vy = 80.0 * scale;
                        }
                    }
                    RoamMode::WallPeek => {
                        st.swing_deg = (frame_count as f32 * 0.12).sin() * 2.5;
                        st.ledge_danger = 0.0;
                        if let Some((wl, wt, wr, wb)) = wall_rect {
                            let wh = (wb - wt).max(120) as f64;
                            st.y = (wt as f64) + (wh * st.wall_peek_ratio_y).clamp(72.0 * scale, wh - 24.0 * scale);
                            if st.wall_peek_side < 0 {
                                st.x = (wl as f64) - 24.0 * scale;
                                st.facing = 1;
                            } else {
                                st.x = (wr as f64) + 24.0 * scale;
                                st.facing = -1;
                            }
                            if now >= st.mode_until {
                                st.wall_peek_hwnd = 0;
                                st.mode = RoamMode::Jump;
                                st.vy = -210.0 * scale;
                                st.vx = (st.wall_peek_side as f64) * 90.0 * scale;
                            }
                        } else {
                            st.wall_peek_hwnd = 0;
                            st.mode = RoamMode::Patrol;
                            st.y = wa_b as f64;
                            st.mode_until = now + Duration::from_secs(7);
                        }
                    }
                    RoamMode::HideSeek => {
                        st.ledge_danger = 0.0;
                        if st.hide_revealed {
                            st.swing_deg = (frame_count as f32 * 0.8).sin() * 5.0;
                            squash_x = 1.06;
                            squash_y = 0.94;
                            if st.hide_pending_reward {
                                st.hide_pending_reward = false;
                                need_hideseek_reward = true;
                            }
                            if now >= st.hide_reveal_until {
                                st.mode = RoamMode::Jump;
                                st.hide_hwnd = 0;
                                st.hide_revealed = false;
                                st.hide_progress = 0.0;
                                st.peeking_part = None;
                                st.vy = -240.0 * scale;
                                st.vx = if st.facing >= 0 { -60.0 } else { 60.0 } * scale;
                            }
                        } else {
                            let elapsed = now.duration_since(st.hide_started_at);
                            st.hide_progress = (elapsed.as_secs_f32()
                                / st.hide_duration.as_secs_f32())
                            .clamp(0.0, 1.0);
                            st.swing_deg = (frame_count as f32 * 0.22).sin() * 3.0;

                            if st.hide_hwnd != 0 {
                                if let Some((wl, wt, wr, _wb)) = hide_rect {
                                    match st.hide_side {
                                        -1 => {
                                            st.x = (wl as f64) - 24.0 * scale;
                                            st.y = (wt as f64) + st.hide_anchor_offset_y;
                                        }
                                        1 => {
                                            st.x = (wr as f64) + 24.0 * scale;
                                            st.y = (wt as f64) + st.hide_anchor_offset_y;
                                        }
                                        _ => {
                                            st.x = (wl as f64) + st.hide_anchor_offset_x;
                                            st.y = (wt as f64) + 24.0 * scale;
                                        }
                                    }
                                    let moved = (((wl - st.hide_origin_x) as f64).powi(2)
                                        + ((wt - st.hide_origin_y) as f64).powi(2))
                                    .sqrt();
                                    if moved >= 48.0 * scale {
                                        st.hide_revealed = true;
                                        st.hide_pending_reward = false;
                                        st.hide_reveal_until = now + Duration::from_secs(4);
                                        st.hide_progress = 1.0;
                                        need_hideseek_reward = true;
                                        squash_x = 0.88;
                                        squash_y = 1.16;
                                    }
                                } else {
                                    // 窗口被最小化或关闭 -> 立刻被掀出来！
                                    st.hide_revealed = true;
                                    st.hide_pending_reward = false;
                                    st.hide_reveal_until = now + Duration::from_secs(4);
                                    st.hide_progress = 1.0;
                                    need_hideseek_reward = true;
                                    squash_x = 0.88;
                                    squash_y = 1.16;
                                }
                            }

                            if !st.hide_revealed && elapsed >= st.hide_duration {
                                // 超时未发现，自己委屈溜出（不计胜场）
                                st.mode = RoamMode::Patrol;
                                st.hide_hwnd = 0;
                                st.hide_progress = 0.0;
                                st.peeking_part = None;
                                st.y = wa_b as f64;
                                st.mode_until = now + Duration::from_secs(8);
                                st.say("（垂着耳朵自己溜出来）哼，你根本没认真找我…", 4);
                            }
                        }
                    }
                    RoamMode::Sleep => {
                        st.swing_deg = 0.0;
                        st.ledge_danger = 0.0;
                    }
                    RoamMode::Runaway => {
                        st.swing_deg *= 0.8;
                        st.y = wa_b as f64;
                        let peeking = now < st.runaway_peek_until;
                        if peeking {
                            st.facing = -st.runaway_dir;
                            st.vx = 0.0;
                            squash_x = 1.03;
                            squash_y = 0.97;
                        } else if now >= st.runaway_next_peek {
                            st.runaway_peek_until = now + Duration::from_millis(950);
                            st.runaway_next_peek = now + Duration::from_millis(2900);
                            st.runaway_step = st.runaway_step.wrapping_add(1);
                            let line = match st.runaway_step % 4 {
                                1 => "走得这么慢才不是在等你点我…",
                                2 => "真的一点都不挽留？…行吧再给你 5 秒。",
                                3 => "（委屈回头偷瞄）点我一下我就回来…",
                                _ => "哼，我离家出走了…你真不拦我吗？",
                            };
                            st.say(line, 4);
                        } else {
                            st.facing = st.runaway_dir;
                            let snail = 15.0 * scale;
                            st.vx = (st.runaway_dir as f64) * snail;
                            st.x += st.vx * dt;
                            st.paw_dist += (st.vx * dt).abs();
                            if st.paw_dist >= 32.0 * scale {
                                st.paw_dist = 0.0;
                                st.paw_seq = st.paw_seq.wrapping_add(1);
                            }
                            let hop = (frame_count as f32 * 0.14).sin().abs();
                            squash_x = 1.02;
                            squash_y = 0.96 + hop * 0.03;
                        }
                        let min_x = (wa_l as f64) + 74.0 * scale;
                        let max_x = (wa_r as f64) - 74.0 * scale;
                        if st.x <= min_x || st.x >= max_x || now >= st.mode_until {
                            st.x = st.x.clamp(min_x, max_x);
                            st.mode = RoamMode::Patrol;
                            st.facing = -st.runaway_dir;
                            st.mode_until = now + Duration::from_secs(10);
                            st.say("算了算了，外面风太大，回去继续盯你。", 4);
                        }
                    }
                    RoamMode::Yarn => {
                        st.swing_deg *= 0.78;
                        st.y = wa_b as f64;
                        let min_x = (wa_l as f64) + 64.0 * scale;
                        let max_x = (wa_r as f64) - 64.0 * scale;
                        let floor_y = (wa_b as f64) - 14.0 * scale;

                        if !st.desktop_ball_active {
                            // 毛线球弹跳物理（仅内置 throw_yarn_ball 模式运行；desktop_ball 由 layered_fx 驱动）
                            st.yarn_vy += 1380.0 * scale * dt;
                            st.yarn_world_x += st.yarn_vx * dt;
                            st.yarn_world_y += st.yarn_vy * dt;
                            st.yarn_vx *= 0.992;
                            if st.yarn_world_x <= min_x {
                                st.yarn_world_x = min_x;
                                st.yarn_vx = st.yarn_vx.abs().max(110.0 * scale) * 0.85;
                            } else if st.yarn_world_x >= max_x {
                                st.yarn_world_x = max_x;
                                st.yarn_vx = -st.yarn_vx.abs().max(110.0 * scale) * 0.85;
                            }
                            if st.yarn_world_y >= floor_y {
                                st.yarn_world_y = floor_y;
                                if st.yarn_vy.abs() > 75.0 * scale {
                                    st.yarn_vy = -st.yarn_vy.abs() * 0.74;
                                } else {
                                    st.yarn_vy = 0.0;
                                }
                            }
                        }

                        // 小狗兴奋追球并扑拍
                        let diff = st.yarn_world_x - st.x;
                        let chase_speed = if st.desktop_ball_active {
                            184.0 * scale
                        } else {
                            152.0 * scale
                        };
                        if diff.abs() > 14.0 * scale {
                            st.facing = if diff >= 0.0 { 1 } else { -1 };
                            st.vx = (st.facing as f64) * chase_speed;
                            st.x = (st.x + st.vx * dt).clamp(min_x, max_x);
                            st.paw_dist += (st.vx * dt).abs();
                            if st.paw_dist >= 34.0 * scale {
                                st.paw_dist = 0.0;
                                st.paw_seq = st.paw_seq.wrapping_add(1);
                            }
                        }
                        if !st.desktop_ball_active
                            && diff.abs() <= 40.0 * scale
                            && st.yarn_world_y >= floor_y - 36.0 * scale
                        {
                            let mut rng = rand::thread_rng();
                            let kick_dir = if st.x > (min_x + max_x) * 0.72 {
                                -1.0
                            } else if st.x < (min_x + max_x) * 0.28 {
                                1.0
                            } else if rng.gen_bool(0.5) {
                                1.0
                            } else {
                                -1.0
                            };
                            st.yarn_vx = kick_dir * rng.gen_range(160.0..260.0) * scale;
                            st.yarn_vy = -rng.gen_range(310.0..430.0) * scale;
                            squash_x = 1.15;
                            squash_y = 0.85;
                        } else {
                            let hop = (frame_count as f32 * 0.52).sin().abs();
                            squash_x = 1.0 - hop * 0.08;
                            squash_y = 1.0 + hop * 0.1;
                        }

                        if now >= st.mode_until {
                            let was_desktop_ball = st.desktop_ball_active;
                            st.yarn_active = false;
                            st.desktop_ball_active = false;
                            st.mode = RoamMode::Patrol;
                            st.mode_until = now + Duration::from_secs(9);
                            if !was_desktop_ball {
                                st.say("呼…玩累了，勉强陪你继续干活。", 4);
                            }
                        }
                    }
                }

                // 踩点小跳叠加弹性形变
                if audio_beat_now
                    && matches!(st.mode, RoamMode::Patrol | RoamMode::Perch | RoamMode::Yarn)
                {
                    squash_x *= 0.92;
                    squash_y *= 1.11;
                }

                let wx = (st.x - foot_x_px).round() as i32;
                let wy = (st.y - foot_y_px).round() as i32;

                // 计算鼠标相对小狗眼睛的方向向量（实现眼神实时追踪真实光标）
                let eye_x = st.x;
                let eye_y = st.y - 52.0 * scale;
                let (gaze_x, gaze_y) = if let Some((cx, cy)) = cursor {
                    let dx = (cx as f64) - eye_x;
                    let dy = (cy as f64) - eye_y;
                    let dist = (dx * dx + dy * dy).sqrt().max(1.0);
                    let mag = (dist / (320.0 * scale)).min(1.0);
                    (((dx / dist) * mag) as f32, ((dy / dist) * mag) as f32)
                } else {
                    (0.0, 0.0)
                };

                // 仅在小狗身体圆形热区（含气泡/纸团）内允许鼠标交互；捉迷藏未揭晓时仅在露出的 32% 耳/尾热区可点，绝不挡住操作原窗
                let in_hit = if st.drag_grabbed {
                    true
                } else if let Some((cx, cy)) = cursor {
                    let bx = (cx as f64) - st.x;
                    let by = (cy as f64) - (st.y - 48.0 * scale);
                    if st.mode == RoamMode::HideSeek && !st.hide_revealed {
                        let peek_shift_x = match st.hide_side {
                            -1 => -10.0 * scale,
                            1 => 10.0 * scale,
                            _ => 0.0,
                        };
                        let peek_shift_y = if st.peeking_part.as_deref() == Some("ear") {
                            -18.0 * scale
                        } else {
                            12.0 * scale
                        };
                        let px = bx - peek_shift_x;
                        let py = by - peek_shift_y;
                        (px * px + py * py) <= (36.0 * scale).powi(2)
                    } else if st.mode == RoamMode::WallPeek {
                        let px = bx;
                        let py = by;
                        (px * px + py * py) <= (40.0 * scale).powi(2)
                    } else {
                        let in_body = (bx * bx + by * by) <= (58.0 * scale).powi(2);
                        let in_note =
                            st.carrying_note && bx.abs() <= 76.0 * scale && by.abs() <= 54.0 * scale;
                        in_body || in_note
                    }
                } else {
                    false
                };
                let want_ignore = !in_hit;
                let ignore_changed = want_ignore != st.ignoring_cursor;
                if ignore_changed {
                    st.ignoring_cursor = want_ignore;
                }

                let need_show = !st.window_shown && st.mode != RoamMode::PortalInPhone && !portal_hide_win;
                if need_show {
                    st.window_shown = true;
                }

                // 3D 空间声场遥测：>=80ms 节流或状态/遮挡变化立即发射
                if spatial_enabled {
                    let occluded = st.mode == RoamMode::HideSeek && !st.hide_revealed;
                    let mode_tag = st.mode.as_str();
                    let changed = mode_tag != st.last_spatial_mode || occluded != st.last_spatial_occluded;
                    if changed || now.duration_since(st.last_spatial_emit) >= Duration::from_millis(SPATIAL_EMIT_MIN_MS) {
                        st.last_spatial_emit = now;
                        st.last_spatial_mode = mode_tag;
                        st.last_spatial_occluded = occluded;
                        let src = if matches!(
                            st.mode,
                            RoamMode::PortalSqueeze | RoamMode::PortalInPhone | RoamMode::PortalReturn
                        ) {
                            "portal"
                        } else {
                            "roamer"
                        };
                        spatial_to_emit = Some(compute_spatial_audio_payload(
                            src, st.x, st.y, &vbounds, occluded,
                        ));
                    }
                }

                let _ = (win_w_px, win_h_px);
                let (yarn_x, yarn_y) = if st.yarn_active {
                    let lx = ((st.yarn_world_x - st.x) / scale + FOOT_X_LOGICAL) as f32;
                    let ly = ((st.yarn_world_y - st.y) / scale + FOOT_Y_LOGICAL) as f32;
                    if (-20.0..=WIN_W_LOGICAL as f32 + 20.0).contains(&lx) {
                        (Some(lx), Some(ly.clamp(16.0, WIN_H_LOGICAL as f32 - 8.0)))
                    } else {
                        (None, None)
                    }
                } else {
                    (None, None)
                };
                let frame = RoamerFrame {
                    state: st.mode.as_str().to_string(),
                    facing: st.facing,
                    mood: mood_str,
                    bpm,
                    squash_x,
                    squash_y,
                    swing_deg: st.swing_deg,
                    gaze_x,
                    gaze_y,
                    bubble: st.bubble.clone(),
                    bubble_seq: st.bubble_seq,
                    carrying_note: st.carrying_note,
                    note_text: st.note_text.clone(),
                    paw_seq: st.paw_seq,
                    asleep: st.mode == RoamMode::Sleep,
                    listening: is_listening,
                    bundle: st.mode == RoamMode::Runaway,
                    yarn_x,
                    yarn_y,
                    peeking_part: st.peeking_part.clone(),
                    hide_progress: st.hide_progress,
                    hide_revealed: st.hide_revealed,
                    ledge_danger: st.ledge_danger,
                    audio_beat: audio_beat_now,
                    audio_peak,
                };
                maybe_emit = if st.mode == RoamMode::PortalInPhone || portal_hide_win {
                    None
                } else {
                    Some((wx, wy, ignore_changed, frame, need_show))
                };
            }

            // 锁外执行破壁穿屏副作用 & 空间声场发射
            if portal_hide_win {
                let _ = win.hide();
            }
            if let Some((edge, yr)) = portal_ripple_to_fire {
                if let Some(app_st) = app.try_state::<AppState>() {
                    let _ = app_st
                        .layered_fx
                        .trigger_portal_edge_ripple(&app, edge, yr, 1800);
                }
            }
            if let Some(ref pev) = portal_event_to_emit {
                let portal_snap = ctrl.inner.lock().unwrap().portal_local.clone();
                if let Some(app_st) = app.try_state::<AppState>() {
                    let mut ps = app_st.portal_state.lock().unwrap();
                    *ps = portal_snap;
                }
                let _ = app.emit("portal-transition", pev);
            }
            if let Some((pid, edge, yr, vx_f, vy_f, note)) = portal_depart_to_send {
                spawn_portal_send_and_guard(
                    app.clone(),
                    pid,
                    edge.to_string(),
                    yr,
                    vx_f,
                    vy_f,
                    note,
                );
            }
            if let Some(sp) = spatial_to_emit {
                let _ = app.emit("pet-spatial-audio", &sp);
            }

            // 锁外持久化战绩、读取 PrebakeStore 安全奖励句并发射事件（绝不持 ctrl.inner 锁）
            if need_ledge_rescue_reward {
                record_roamer_stat(&app, true, false);
                let _ = app.emit(
                    "polaroid-ready-hint",
                    serde_json::json!({
                        "reason": "ledge_rescue",
                        "caption": "差点从窗台摔下去，还好被你用光标接住了。",
                        "os_line": "刚才是故意的吗…才没有，只是被你托住的那一下有点心慌。"
                    }),
                );
            }
            if need_hideseek_reward {
                record_roamer_stat(&app, false, true);
                let (caption, os_line) = pick_hideseek_reward(&app);
                ctrl.say_line(&caption, 5);
                let _ = app.emit(
                    "polaroid-ready-hint",
                    serde_json::json!({
                        "reason": "hideseek",
                        "caption": caption,
                        "os_line": os_line
                    }),
                );
            }

            if let Some((wx, wy, ignore_changed, frame, need_show)) = maybe_emit {
                let _ = win.set_position(PhysicalPosition::new(wx, wy));
                if need_show {
                    let _ = win.set_always_on_top(true);
                    let _ = win.show();
                    let _ = win.set_ignore_cursor_events(true);
                } else if ignore_changed {
                    let want = ctrl.inner.lock().unwrap().ignoring_cursor;
                    let _ = win.set_ignore_cursor_events(want);
                }
                let _ = win.emit("roamer-frame", &frame);
            }

            tokio::time::sleep(Duration::from_millis(33)).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::screen_coords::{MonitorRect, VirtualScreenBounds};

    #[test]
    fn test_portal_state_ack_within_timeout() {
        assert_eq!(PORTAL_ACK_TIMEOUT_MS, 2500);
        let mut ps = PortalState::default();
        let t0 = Instant::now();
        let sq = ps.begin_squeeze("right", 0.65, 0.5);
        assert_eq!(sq.phase, "squeeze");
        assert_eq!(sq.edge, "right");

        let dep = ps.depart("ptl-1".to_string(), "right", 0.65, Some("纸条".to_string()), t0);
        assert_eq!(dep.phase, "depart");
        assert!(ps.snapshot().in_phone);
        assert_eq!(ps.snapshot().portal_id, "ptl-1");
        assert_eq!(ps.snapshot().last_latency_ms, 0);
        assert!(!ps.snapshot().paired);

        // 发送成功前不误触发超时
        assert!(ps.check_timeout(t0 + Duration::from_millis(5000), PORTAL_ACK_TIMEOUT_MS).is_none());

        // send_portal_jump 成功后武装超时计时
        ps.mark_depart_sent("ptl-1", t0 + Duration::from_millis(100));

        // 400ms 内收到 ACK -> 进入 in_phone 并带回 latency_ms
        let ack = ps.on_ack(Some("ptl-1"), t0 + Duration::from_millis(500));
        assert!(ack.is_some());
        let ack_p = ack.unwrap();
        assert_eq!(ack_p.phase, "in_phone");
        assert_eq!(ack_p.latency_ms, Some(400));
        assert_eq!(ps.snapshot().last_latency_ms, 400);

        // 已 ACK 后不会再触发超时撞玻璃
        assert!(ps.check_timeout(t0 + Duration::from_millis(5000), PORTAL_ACK_TIMEOUT_MS).is_none());

        // 返回 -> 抵达
        let ret = ps.begin_return("left", 0.5, Some("回信".to_string()));
        assert_eq!(ret.phase, "returning");
        let arr = ps.arrive();
        assert_eq!(arr.phase, "arrived");
        assert!(!ps.snapshot().in_phone);
        assert_eq!(ps.snapshot().portal_id, "");
    }

    #[test]
    fn test_portal_state_timeout_bonk_and_force() {
        let mut ps = PortalState::default();
        let t0 = Instant::now();
        ps.depart("ptl-2".to_string(), "left", 0.7, None, t0);
        ps.mark_depart_sent("ptl-2", t0);
        assert!(ps.check_timeout(t0 + Duration::from_millis(2000), PORTAL_ACK_TIMEOUT_MS).is_none());
        let bonk = ps.check_timeout(t0 + Duration::from_millis(2500), PORTAL_ACK_TIMEOUT_MS);
        assert!(bonk.is_some());
        assert_eq!(bonk.unwrap().phase, "timeout_bonk");
        assert_eq!(ps.phase, "timeout_bonk");
        assert!(!ps.snapshot().in_phone);

        // 发送失败/未配对立即强制撞玻璃
        let mut ps2 = PortalState::default();
        ps2.depart("ptl-3".to_string(), "right", 0.6, None, t0);
        let forced = ps2.force_timeout_bonk("ptl-3");
        assert!(forced.is_some());
        assert_eq!(forced.unwrap().phase, "timeout_bonk");
        assert!(!ps2.snapshot().in_phone);
    }

    #[test]
    fn test_spatial_audio_occlusion_flip() {
        let bounds = VirtualScreenBounds::from_monitors(vec![MonitorRect::default_primary()]);
        let hidden = compute_spatial_audio_payload("roamer", 1920.0, 540.0, &bounds, true);
        assert!(hidden.occluded);
        assert!((hidden.occlusion_ratio - 0.85).abs() < 1e-4);
        assert!((hidden.pan - 0.92).abs() < 1e-4);

        let revealed = compute_spatial_audio_payload("roamer", 0.0, 540.0, &bounds, false);
        assert!(!revealed.occluded);
        assert_eq!(revealed.occlusion_ratio, 0.0);
        assert!((revealed.pan - (-0.92)).abs() < 1e-4);
    }
}
