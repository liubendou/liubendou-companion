//! v0.7.0 身体革命：寄生整个 Windows 桌面的活体物理小狗引擎
//! - 320×210 透明置顶无阴影窗口（index.html?mode=roamer）
//! - 透明区域全点击穿透，仅在鼠标进入小狗身体或叼着的纸团热区时动态关闭穿透
//! - 真实窗口边界感知：任务栏巡逻 -> 抛物线跳上真实窗口标题栏 -> 跟随窗口拖动（拖太快会打滑吐槽）
//! - 拎后颈皮交互：GetAsyncKeyState(VK_LBUTTON) 丝滑跟手 + 摆锤倾角 + 松手重力落回最近窗台/任务栏
//! - 100% 安全无害：绝不触碰任何真实文件；全屏游戏/视频自动缩回右下角打盹；关闭时 0% CPU 休眠

use rand::Rng;
use serde::Serialize;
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RoamMode {
    Patrol,
    Jump,
    Perch,
    Dragged,
    Sleep,
    Runaway,
    Yarn,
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
        }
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
    yarn_world_x: f64,
    yarn_world_y: f64,
    yarn_vx: f64,
    yarn_vy: f64,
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
            yarn_world_x: 900.0,
            yarn_world_y: 900.0,
            yarn_vx: 0.0,
            yarn_vy: 0.0,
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

            let (wa_l, wa_t, wa_r, wa_b) = window_watch::get_work_area();
            let cursor = window_watch::get_cursor_pos();
            let lbtn = window_watch::is_lbutton_down();
            let fullscreen = if frame_count % 12 == 0 {
                window_watch::is_fullscreen_app_active()
            } else {
                false
            };

            let (mood_str, bpm, is_dnd, is_jealous, is_listening) = {
                let st = app.state::<AppState>();
                let h = st.hormones.lock().unwrap();
                let media_on = st.media.lock().unwrap().track.is_some()
                    || app.get_webview_window("stage").is_some();
                (
                    format!("{:?}", h.mood).to_lowercase(),
                    h.heart_rate_bpm(),
                    h.is_in_dnd(),
                    h.cortisol >= 66.0 || h.current_buff() == Some("lemon"),
                    media_on,
                )
            };

            if is_dnd {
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

                if now >= st.next_window_scan {
                    st.cached_windows = window_watch::list_perchable_windows();
                    st.next_window_scan = now + Duration::from_millis(650);
                }

                if fullscreen && st.mode != RoamMode::Dragged {
                    st.mode = RoamMode::Sleep;
                    st.x = (wa_r as f64) - 74.0 * scale;
                    st.y = wa_b as f64;
                    st.vx = 0.0;
                    st.vy = 0.0;
                } else if st.mode == RoamMode::Sleep && !fullscreen && frame_count % 30 == 0 {
                    st.mode = RoamMode::Patrol;
                    st.mode_until = now + Duration::from_secs(8);
                }

                // 若在拖拽中但鼠标左键已松开，立刻切回重力下落
                if st.drag_grabbed && !lbtn {
                    st.drag_grabbed = false;
                    st.mode = RoamMode::Jump;
                    st.vy = 30.0 * scale;
                }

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
                        }
                        squash_x = 0.88;
                        squash_y = 1.14;
                    }
                    RoamMode::Patrol => {
                        st.swing_deg *= 0.8;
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
                            // 寻找下方可起跳的真实窗口标题栏
                            let candidates: Vec<WindowRect> = st
                                .cached_windows
                                .iter()
                                .filter(|w| {
                                    (w.top as f64) >= (wa_t as f64) + 86.0 * scale
                                        && (w.top as f64) <= (wa_b as f64) - 60.0 * scale
                                })
                                .cloned()
                                .collect();
                            if !candidates.is_empty() && rng.gen_bool(if is_listening { 0.72 } else { 0.55 }) {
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
                                let target = music_win.unwrap_or_else(|| &candidates[rng.gen_range(0..candidates.len())]);
                                let tx = rng.gen_range(
                                    (target.left as f64 + 60.0 * scale)
                                        ..=((target.right as f64 - 60.0 * scale).max(target.left as f64 + 61.0 * scale)),
                                );
                                let ty = target.top as f64;
                                let flight = 0.62;
                                let g = 1850.0 * scale;
                                st.vx = (tx - st.x) / flight;
                                st.vy = (ty - st.y - 0.5 * g * flight * flight) / flight;
                                st.facing = if st.vx >= 0.0 { 1 } else { -1 };
                                st.perch_hwnd = target.hwnd_id;
                                st.perch_offset_x = tx - (target.left as f64);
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
                    RoamMode::Jump => {
                        st.swing_deg *= 0.85;
                        let g = 1850.0 * scale;
                        let prev_y = st.y;
                        st.vy += g * dt;
                        st.x += st.vx * dt;
                        st.y += st.vy * dt;
                        squash_x = 0.92;
                        squash_y = 1.1;

                        // 下落时优先检测目标或任意可见窗口标题栏
                        if st.vy > 0.0 {
                            let mut landed: Option<(usize, i32, i32, f64)> = None;
                            for w in &st.cached_windows {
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
                                st.mode = RoamMode::Perch;
                                st.perch_hwnd = hid;
                                st.perch_offset_x = off_x;
                                st.last_perch_x = wl;
                                st.last_perch_y = wt;
                                st.y = wt as f64;
                                st.vx = 0.0;
                                st.vy = 0.0;
                                st.mode_until = now + Duration::from_secs(rand::thread_rng().gen_range(12..26));
                                squash_x = 1.16;
                                squash_y = 0.84;
                            } else if st.y >= wa_b as f64 {
                                st.y = wa_b as f64;
                                st.vx = (st.facing as f64) * 62.0 * scale;
                                st.vy = 0.0;
                                st.perch_hwnd = 0;
                                st.mode = RoamMode::Patrol;
                                st.mode_until = now + Duration::from_secs(rand::thread_rng().gen_range(6..12));
                                squash_x = 1.18;
                                squash_y = 0.82;
                            }
                        }
                        let min_x = (wa_l as f64) + 50.0 * scale;
                        let max_x = (wa_r as f64) - 50.0 * scale;
                        st.x = st.x.clamp(min_x, max_x);
                    }
                    RoamMode::Perch => {
                        st.swing_deg *= 0.82;
                        if let Some((wl, wt, wr, _wb)) = window_watch::get_window_rect_by_id(st.perch_hwnd) {
                            let dx = (wl - st.last_perch_x) as f64;
                            let dy = (wt - st.last_perch_y) as f64;
                            let win_speed = (dx * dx + dy * dy).sqrt() / dt;
                            st.last_perch_x = wl;
                            st.last_perch_y = wt;
                            let clamped_off = st
                                .perch_offset_x
                                .clamp(40.0 * scale, ((wr - wl) as f64 - 40.0 * scale).max(40.0 * scale));
                            st.x = (wl as f64) + clamped_off;
                            st.y = wt as f64;
                            if win_speed > 520.0 * scale && st.last_slip_bubble.elapsed() >= Duration::from_secs(7) {
                                st.swing_deg = if dx >= 0.0 { -20.0 } else { 20.0 };
                                st.last_slip_bubble = now;
                                st.say("喂！慢点拖窗口，甩下去算你的！", 3);
                            }
                            if now >= st.mode_until || (wt as f64) < (wa_t as f64) + 46.0 * scale {
                                st.mode = RoamMode::Jump;
                                st.perch_hwnd = 0;
                                st.vx = (if rand::thread_rng().gen_bool(0.5) { 1.0 } else { -1.0 }) * 140.0 * scale;
                                st.vy = -260.0 * scale;
                            }
                        } else {
                            // 窗口被关掉或最小化了 -> 自然跳落
                            st.mode = RoamMode::Jump;
                            st.perch_hwnd = 0;
                            st.vy = -120.0 * scale;
                        }
                    }
                    RoamMode::Sleep => {
                        st.swing_deg = 0.0;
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

                        // 毛线球弹跳物理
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

                        // 小狗兴奋追球并扑拍
                        let diff = st.yarn_world_x - st.x;
                        let chase_speed = 152.0 * scale;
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
                        if diff.abs() <= 40.0 * scale && st.yarn_world_y >= floor_y - 36.0 * scale {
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
                            st.yarn_active = false;
                            st.mode = RoamMode::Patrol;
                            st.mode_until = now + Duration::from_secs(9);
                            st.say("呼…玩累了，勉强陪你继续干活。", 4);
                        }
                    }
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

                // 仅在小狗身体圆形热区（含气泡/纸团）内允许鼠标交互，其余 100% 穿透
                let in_hit = if st.drag_grabbed {
                    true
                } else if let Some((cx, cy)) = cursor {
                    let bx = (cx as f64) - st.x;
                    let by = (cy as f64) - (st.y - 48.0 * scale);
                    let in_body = (bx * bx + by * by) <= (58.0 * scale).powi(2);
                    let in_note = st.carrying_note && bx.abs() <= 76.0 * scale && by.abs() <= 54.0 * scale;
                    in_body || in_note
                } else {
                    false
                };
                let want_ignore = !in_hit;
                let ignore_changed = want_ignore != st.ignoring_cursor;
                if ignore_changed {
                    st.ignoring_cursor = want_ignore;
                }

                let need_show = !st.window_shown;
                if need_show {
                    st.window_shown = true;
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
                };
                maybe_emit = Some((wx, wy, ignore_changed, frame, need_show));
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
