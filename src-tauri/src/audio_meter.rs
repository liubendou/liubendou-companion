//! v0.12.0 P0-1：WASAPI 标量电平律动后端（零录音、零麦克风权限、零 PCM、零 FFT）
//! - 仅读取系统默认播放端点 `IAudioMeterInformation::GetPeakValue` 单标量峰值（0.0..=1.0）
//! - 独立 OS 线程运行 `CoInitializeEx(null, COINIT_MULTITHREADED)`，退出时 `CoUninitialize()`（严禁在 Tokio 线程初始化 COM）
//! - 遇 `AUDCLNT_E_DEVICE_INVALIDATED` (0x88890004) 或任意 COM 错误时自动释放接口并退避重连，耳机热插拔自愈
//! - 非 Windows 或 COM 永久失败时安全降级休眠不 panic；隐身/全屏/全窗隐藏时 700ms 休眠且 0Hz

#[cfg(target_os = "windows")]
use std::collections::VecDeque;
#[cfg(not(target_os = "windows"))]
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use chrono::{Local, Timelike};
use serde::Serialize;
#[cfg(target_os = "windows")]
use tauri::Emitter;
use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
const SAMPLE_INTERVAL_MS: u64 = 65;
const IDLE_SLEEP_MS: u64 = 700;
#[cfg(target_os = "windows")]
const EMIT_MIN_INTERVAL_MS: u64 = 84; // <= ~11.9 Hz (< 12 Hz)
const SHORT_WINDOW_SAMPLES: usize = 2; // ~130 ms
const LONG_WINDOW_SAMPLES: usize = 25; // ~1.625 s
const BEAT_COOLDOWN_MS: u64 = 220;
const SILENCE_COOLDOWN_SECS: u64 = 90;
const LATE_NIGHT_COOLDOWN_SECS: u64 = 600;
const STARTLE_SILENCE_SECS: u64 = 20;
const STARTLE_QUIET_THRESHOLD: f32 = 0.015;
const STARTLE_SPIKE_THRESHOLD: f32 = 0.55;
const STARTLE_COOLDOWN_SECS: u64 = 30;
#[cfg(target_os = "windows")]
const RIPPLE_COOLDOWN_SECS: u64 = 8;
const RECENT_EVENT_TTL_SECS: u64 = 3;

#[derive(Debug, Clone, Serialize)]
pub struct AudioMeterPulse {
    pub peak: f32,
    pub beat: bool,
    pub event: String,  // "none" | "beat_drop" | "sudden_silence" | "late_night_spike" | "sudden_startle"
    pub source: String, // "wasapi" | "fallback"
}

pub struct AudioMeterState {
    enabled: AtomicBool,
    latest_peak_bits: AtomicU32,
    last_event: Mutex<Option<(String, Instant)>>,
}

impl AudioMeterState {
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled: AtomicBool::new(enabled),
            latest_peak_bits: AtomicU32::new(0.0f32.to_bits()),
            last_event: Mutex::new(None),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    pub fn set_enabled(&self, v: bool) {
        self.enabled.store(v, Ordering::Relaxed);
        if !v {
            self.latest_peak_bits.store(0.0f32.to_bits(), Ordering::Relaxed);
            if let Ok(mut ev) = self.last_event.lock() {
                *ev = None;
            }
        }
    }

    pub fn latest_peak(&self) -> f32 {
        f32::from_bits(self.latest_peak_bits.load(Ordering::Relaxed))
    }

    pub fn take_recent_event(&self) -> Option<String> {
        let mut guard = self.last_event.lock().ok()?;
        let (ev, at) = guard.take()?;
        if at.elapsed() <= Duration::from_secs(RECENT_EVENT_TTL_SECS) {
            Some(ev)
        } else {
            None
        }
    }

    #[cfg(target_os = "windows")]
    fn set_peak(&self, peak: f32) {
        let clamped = if peak.is_finite() {
            peak.clamp(0.0, 1.0)
        } else {
            0.0
        };
        self.latest_peak_bits.store(clamped.to_bits(), Ordering::Relaxed);
    }

    #[cfg(not(target_os = "windows"))]
    fn set_peak(&self, _peak: f32) {
        self.latest_peak_bits.store(0.0f32.to_bits(), Ordering::Relaxed);
    }

    #[cfg(target_os = "windows")]
    fn store_event(&self, event: &str) {
        if let Ok(mut guard) = self.last_event.lock() {
            *guard = Some((event.to_string(), Instant::now()));
        }
    }
}

#[allow(dead_code)]
struct PulseDetector {
    short_win: VecDeque<f32>,
    long_win: VecDeque<f32>,
    last_beat: Option<Instant>,
    loud_since: Option<Instant>,
    was_sustained_loud: bool,
    last_loud_at: Option<Instant>,
    silence_since: Option<Instant>,
    last_silence_event: Option<Instant>,
    spike_since: Option<Instant>,
    last_spike_event: Option<Instant>,
    // v0.14.0：静音持续 >=20s 后突发高音量尖峰惊吓检测
    quiet_since: Option<Instant>,
    last_startle_event: Option<Instant>,
}

#[allow(dead_code)]
impl PulseDetector {
    fn new() -> Self {
        Self {
            short_win: VecDeque::with_capacity(SHORT_WINDOW_SAMPLES + 1),
            long_win: VecDeque::with_capacity(LONG_WINDOW_SAMPLES + 1),
            last_beat: None,
            loud_since: None,
            was_sustained_loud: false,
            last_loud_at: None,
            silence_since: None,
            last_silence_event: None,
            spike_since: None,
            last_spike_event: None,
            quiet_since: None,
            last_startle_event: None,
        }
    }

    fn reset(&mut self) {
        self.short_win.clear();
        self.long_win.clear();
        self.loud_since = None;
        self.was_sustained_loud = false;
        self.last_loud_at = None;
        self.silence_since = None;
        self.spike_since = None;
        self.quiet_since = None;
    }

    fn push(&mut self, raw_peak: f32, now: Instant) -> (bool, &'static str) {
        let peak = if raw_peak.is_finite() {
            raw_peak.clamp(0.0, 1.0)
        } else {
            0.0
        };

        if self.short_win.len() >= SHORT_WINDOW_SAMPLES {
            self.short_win.pop_front();
        }
        self.short_win.push_back(peak);

        if self.long_win.len() >= LONG_WINDOW_SAMPLES {
            self.long_win.pop_front();
        }
        self.long_win.push_back(peak);

        let short_avg =
            self.short_win.iter().sum::<f32>() / (self.short_win.len().max(1) as f32);
        let long_avg = self.long_win.iter().sum::<f32>() / (self.long_win.len().max(1) as f32);

        // 0) sudden_startle：静音持续 >=20s 后突发高音量尖峰（>=0.55，30s 冷却）
        let mut sudden_startle = false;
        if peak < STARTLE_QUIET_THRESHOLD {
            self.quiet_since.get_or_insert(now);
        } else {
            if let Some(q_start) = self.quiet_since {
                let quiet_dur = now.duration_since(q_start);
                let cd_ok = self
                    .last_startle_event
                    .map(|t| now.duration_since(t) >= Duration::from_secs(STARTLE_COOLDOWN_SECS))
                    .unwrap_or(true);
                if quiet_dur >= Duration::from_secs(STARTLE_SILENCE_SECS)
                    && peak >= STARTLE_SPIKE_THRESHOLD
                    && cd_ok
                {
                    sudden_startle = true;
                    self.last_startle_event = Some(now);
                }
            }
            if peak >= STARTLE_QUIET_THRESHOLD * 1.8 || sudden_startle {
                self.quiet_since = None;
            }
        }

        // 1) beat_drop：短窗(130ms) / 长窗(1.6s) 能量比 + 220ms 冷却
        let beat_ready = self
            .last_beat
            .map(|t| now.duration_since(t) >= Duration::from_millis(BEAT_COOLDOWN_MS))
            .unwrap_or(true);
        let is_beat = beat_ready
            && self.long_win.len() >= 8
            && short_avg > 0.14
            && long_avg > 0.02
            && (short_avg / long_avg) > 1.55
            && (short_avg - long_avg) > 0.05;
        if is_beat {
            self.last_beat = Some(now);
        }

        // 2) sudden_silence：持续 >0.10 后跌破 0.012 达 2s（90s 冷却）
        let mut sudden_silence = false;
        if peak > 0.10 {
            self.silence_since = None;
            self.last_loud_at = Some(now);
            let start = self.loud_since.get_or_insert(now);
            if now.duration_since(*start) >= Duration::from_millis(1200) {
                self.was_sustained_loud = true;
            }
        } else {
            self.loud_since = None;
            if peak < 0.012 {
                if self.was_sustained_loud {
                    let s_start = self.silence_since.get_or_insert(now);
                    let cd_ok = self
                        .last_silence_event
                        .map(|t| now.duration_since(t) >= Duration::from_secs(SILENCE_COOLDOWN_SECS))
                        .unwrap_or(true);
                    if now.duration_since(*s_start) >= Duration::from_secs(2) && cd_ok {
                        sudden_silence = true;
                        self.last_silence_event = Some(now);
                        self.was_sustained_loud = false;
                        self.silence_since = None;
                    }
                }
            } else {
                self.silence_since = None;
                if let Some(last_loud) = self.last_loud_at {
                    if now.duration_since(last_loud) > Duration::from_secs(8) {
                        self.was_sustained_loud = false;
                    }
                }
            }
        }

        // 3) late_night_spike：00:00–05:00 峰值 >0.85 持续 0.5s（10m 冷却）
        let mut late_night_spike = false;
        let hour = Local::now().hour();
        if hour < 5 && peak > 0.85 {
            let sp_start = self.spike_since.get_or_insert(now);
            let cd_ok = self
                .last_spike_event
                .map(|t| now.duration_since(t) >= Duration::from_secs(LATE_NIGHT_COOLDOWN_SECS))
                .unwrap_or(true);
            if now.duration_since(*sp_start) >= Duration::from_millis(500) && cd_ok {
                late_night_spike = true;
                self.last_spike_event = Some(now);
                self.spike_since = None;
            }
        } else {
            self.spike_since = None;
        }

        let event = if sudden_startle {
            "sudden_startle"
        } else if late_night_spike {
            "late_night_spike"
        } else if sudden_silence {
            "sudden_silence"
        } else if is_beat {
            "beat_drop"
        } else {
            "none"
        };

        (is_beat, event)
    }
}

#[cfg(target_os = "windows")]
fn any_companion_window_visible(app: &AppHandle) -> bool {
    for label in ["main", "roamer", "island", "stage"] {
        if let Some(w) = app.get_webview_window(label) {
            if w.is_visible().unwrap_or(false) {
                return true;
            }
        }
    }
    false
}

#[cfg(target_os = "windows")]
mod wasapi {
    use core::ffi::c_void;
    use windows_sys::core::{GUID, HRESULT};
    use windows_sys::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    const S_OK: HRESULT = 0;
    const S_FALSE: HRESULT = 1;
    const AUDCLNT_E_DEVICE_INVALIDATED: HRESULT = 0x8889_0004_u32 as i32;
    const E_RENDER: i32 = 0;
    const E_CONSOLE: i32 = 0;

    // {BCDE0395-E52F-467C-8E3D-C4579291692E}
    const CLSID_MMDEVICE_ENUMERATOR: GUID = GUID {
        data1: 0xBCDE_0395,
        data2: 0xE52F,
        data3: 0x467C,
        data4: [0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E],
    };
    // {A95664D2-9614-4F35-A746-DE8DB63617E6}
    const IID_IMMDEVICE_ENUMERATOR: GUID = GUID {
        data1: 0xA956_64D2,
        data2: 0x9614,
        data3: 0x4F35,
        data4: [0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6],
    };
    // {C02216F6-8C67-4B5B-9D00-D008E73E0064}
    const IID_IAUDIO_METER_INFORMATION: GUID = GUID {
        data1: 0xC022_16F6,
        data2: 0x8C67,
        data3: 0x4B5B,
        data4: [0x9D, 0x00, 0xD0, 0x08, 0xE7, 0x3E, 0x00, 0x64],
    };

    #[repr(C)]
    #[allow(dead_code)]
    struct IUnknownVtbl {
        query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
        add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
        release: unsafe extern "system" fn(*mut c_void) -> u32,
    }

    #[repr(C)]
    #[allow(dead_code)]
    struct IMMDeviceEnumeratorVtbl {
        base: IUnknownVtbl,
        enum_audio_endpoints: unsafe extern "system" fn(*mut c_void, i32, u32, *mut *mut c_void) -> HRESULT,
        get_default_audio_endpoint: unsafe extern "system" fn(*mut c_void, i32, i32, *mut *mut c_void) -> HRESULT,
    }

    #[repr(C)]
    struct IMMDeviceVtbl {
        base: IUnknownVtbl,
        activate: unsafe extern "system" fn(*mut c_void, *const GUID, u32, *mut c_void, *mut *mut c_void) -> HRESULT,
    }

    #[repr(C)]
    struct IAudioMeterInformationVtbl {
        base: IUnknownVtbl,
        get_peak_value: unsafe extern "system" fn(*mut c_void, *mut f32) -> HRESULT,
    }

    #[inline]
    unsafe fn com_release(ptr: *mut c_void) {
        if !ptr.is_null() {
            let vtbl = *(ptr as *mut *const IUnknownVtbl);
            ((*vtbl).release)(ptr);
        }
    }

    pub struct ComGuard {
        should_uninit: bool,
    }

    impl ComGuard {
        pub fn init_mta() -> Result<Self, HRESULT> {
            let hr = unsafe { CoInitializeEx(core::ptr::null(), COINIT_MULTITHREADED as u32) };
            if hr == S_OK || hr == S_FALSE {
                Ok(Self { should_uninit: true })
            } else if hr == 0x8001_0106_u32 as i32 {
                // RPC_E_CHANGED_MODE：当前线程已用其他套间初始化，不匹配地调用 CoUninitialize
                Ok(Self { should_uninit: false })
            } else {
                Err(hr)
            }
        }
    }

    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.should_uninit {
                unsafe { CoUninitialize() };
            }
        }
    }

    pub struct MeterSession {
        meter: *mut c_void,
    }

    impl MeterSession {
        pub fn open() -> Result<Self, HRESULT> {
            unsafe {
                let mut enumerator: *mut c_void = core::ptr::null_mut();
                let hr = CoCreateInstance(
                    &CLSID_MMDEVICE_ENUMERATOR,
                    core::ptr::null_mut(),
                    CLSCTX_ALL,
                    &IID_IMMDEVICE_ENUMERATOR,
                    &mut enumerator,
                );
                if hr < 0 || enumerator.is_null() {
                    return Err(hr);
                }

                let mut device: *mut c_void = core::ptr::null_mut();
                let enum_vtbl = *(enumerator as *mut *const IMMDeviceEnumeratorVtbl);
                let hr = ((*enum_vtbl).get_default_audio_endpoint)(
                    enumerator,
                    E_RENDER,
                    E_CONSOLE,
                    &mut device,
                );
                com_release(enumerator);
                if hr < 0 || device.is_null() {
                    return Err(hr);
                }

                let mut meter: *mut c_void = core::ptr::null_mut();
                let dev_vtbl = *(device as *mut *const IMMDeviceVtbl);
                let hr = ((*dev_vtbl).activate)(
                    device,
                    &IID_IAUDIO_METER_INFORMATION,
                    CLSCTX_ALL,
                    core::ptr::null_mut(),
                    &mut meter,
                );
                com_release(device);
                if hr < 0 || meter.is_null() {
                    return Err(hr);
                }

                Ok(Self { meter })
            }
        }

        pub fn peak(&self) -> Result<f32, (HRESULT, bool)> {
            let mut val: f32 = 0.0;
            let hr = unsafe {
                let vtbl = *(self.meter as *mut *const IAudioMeterInformationVtbl);
                ((*vtbl).get_peak_value)(self.meter, &mut val)
            };
            if hr < 0 {
                Err((hr, hr == AUDCLNT_E_DEVICE_INVALIDATED))
            } else if val.is_finite() {
                Ok(val.clamp(0.0, 1.0))
            } else {
                Ok(0.0)
            }
        }
    }

    impl Drop for MeterSession {
        fn drop(&mut self) {
            unsafe { com_release(self.meter) };
            self.meter = core::ptr::null_mut();
        }
    }
}

pub fn spawn_audio_meter_thread(app: AppHandle) {
    std::thread::spawn(move || {
        #[cfg(not(target_os = "windows"))]
        {
            loop {
                if let Some(meter) = app.try_state::<AudioMeterState>() {
                    meter.set_peak(0.0);
                }
                std::thread::sleep(Duration::from_millis(IDLE_SLEEP_MS * 2));
            }
        }

        #[cfg(target_os = "windows")]
        {
            let Ok(_com_guard) = wasapi::ComGuard::init_mta() else {
                // COM 永久不可用时安全降级休眠，绝不 panic
                loop {
                    if let Some(meter) = app.try_state::<AudioMeterState>() {
                        meter.set_peak(0.0);
                    }
                    std::thread::sleep(Duration::from_secs(30));
                }
            };

            let mut session: Option<wasapi::MeterSession> = None;
            let mut detector = PulseDetector::new();
            let mut last_emit = Instant::now() - Duration::from_secs(1);
            let mut was_active_audio = false;
            let mut pending_beat = false;
            let mut pending_event: Option<&'static str> = None;
            let mut tick_count: u64 = 0;
            let mut cached_fullscreen = false;
            let mut reconnect_backoff_ms: u64 = 1200;
            let mut next_reconnect_at = Instant::now();
            let mut last_ripple_at: Option<Instant> = None;

            loop {
                let Some(meter) = app.try_state::<AudioMeterState>() else {
                    std::thread::sleep(Duration::from_millis(IDLE_SLEEP_MS));
                    continue;
                };

                tick_count = tick_count.wrapping_add(1);
                if tick_count % 12 == 1 {
                    cached_fullscreen = crate::screen_coords::is_fullscreen_or_busy();
                }

                let should_sleep = !meter.is_enabled()
                    || crate::desktop::is_boss_hidden()
                    || cached_fullscreen
                    || !any_companion_window_visible(&app);

                if should_sleep {
                    meter.set_peak(0.0);
                    detector.reset();
                    pending_beat = false;
                    pending_event = None;
                    if was_active_audio {
                        was_active_audio = false;
                        let pulse = AudioMeterPulse {
                            peak: 0.0,
                            beat: false,
                            event: "none".to_string(),
                            source: if session.is_some() {
                                "wasapi".to_string()
                            } else {
                                "fallback".to_string()
                            },
                        };
                        let _ = app.emit("audio-meter-pulse", &pulse);
                    }
                    std::thread::sleep(Duration::from_millis(IDLE_SLEEP_MS));
                    cached_fullscreen = crate::screen_coords::is_fullscreen_or_busy();
                    continue;
                }

                let now = Instant::now();
                if session.is_none() {
                    if now < next_reconnect_at {
                        meter.set_peak(0.0);
                        std::thread::sleep(Duration::from_millis(250));
                        continue;
                    }
                    match wasapi::MeterSession::open() {
                        Ok(s) => {
                            session = Some(s);
                            reconnect_backoff_ms = 1200;
                        }
                        Err(_) => {
                            meter.set_peak(0.0);
                            next_reconnect_at = now + Duration::from_millis(reconnect_backoff_ms);
                            reconnect_backoff_ms = (reconnect_backoff_ms * 2).min(8000);
                            std::thread::sleep(Duration::from_millis(IDLE_SLEEP_MS));
                            continue;
                        }
                    }
                }

                let sample_res = session.as_ref().unwrap().peak();
                match sample_res {
                    Ok(peak) => {
                        meter.set_peak(peak);
                        let (beat, event) = detector.push(peak, now);
                        if event != "none" {
                            meter.store_event(event);
                            // v0.14.0：beat_drop 或 sudden_startle 触发纯 Win32 玻璃同心涟漪（8s 冷却，绝不在锁内触发）
                            if matches!(event, "beat_drop" | "sudden_startle") {
                                let cd_ok = last_ripple_at
                                    .map(|t| now.duration_since(t) >= Duration::from_secs(RIPPLE_COOLDOWN_SECS))
                                    .unwrap_or(true);
                                if cd_ok
                                    && !crate::desktop::is_boss_hidden()
                                    && !cached_fullscreen
                                {
                                    if let Some(st) = app.try_state::<crate::AppState>() {
                                        let ripple_on = st
                                            .v14_fx_config
                                            .lock()
                                            .map(|c| c.beat_ripple_enabled)
                                            .unwrap_or(false);
                                        if ripple_on {
                                            last_ripple_at = Some(now);
                                            let _ = st.layered_fx.trigger_beat_glass_ripple(&app, 1800);
                                        }
                                    }
                                }
                            }
                        }

                        let is_silent = peak < 0.008 && event == "none" && !pending_beat && pending_event.is_none();
                        if is_silent {
                            if was_active_audio
                                && now.duration_since(last_emit)
                                    >= Duration::from_millis(EMIT_MIN_INTERVAL_MS)
                            {
                                was_active_audio = false;
                                last_emit = now;
                                let pulse = AudioMeterPulse {
                                    peak: 0.0,
                                    beat: false,
                                    event: "none".to_string(),
                                    source: "wasapi".to_string(),
                                };
                                let _ = app.emit("audio-meter-pulse", &pulse);
                            }
                        } else {
                            was_active_audio = true;
                            if beat {
                                pending_beat = true;
                            }
                            if event != "none" {
                                pending_event = Some(match (pending_event, event) {
                                    (Some("sudden_startle"), _) => "sudden_startle",
                                    (_, "sudden_startle") => "sudden_startle",
                                    (Some("late_night_spike"), _) => "late_night_spike",
                                    (_, "late_night_spike") => "late_night_spike",
                                    (Some("sudden_silence"), _) => "sudden_silence",
                                    (_, "sudden_silence") => "sudden_silence",
                                    _ => event,
                                });
                            }
                            if now.duration_since(last_emit)
                                >= Duration::from_millis(EMIT_MIN_INTERVAL_MS)
                            {
                                last_emit = now;
                                let emit_beat = pending_beat;
                                let emit_event = pending_event.take().unwrap_or("none");
                                pending_beat = false;
                                let pulse = AudioMeterPulse {
                                    peak,
                                    beat: emit_beat,
                                    event: emit_event.to_string(),
                                    source: "wasapi".to_string(),
                                };
                                let _ = app.emit("audio-meter-pulse", &pulse);
                            }
                        }
                    }
                    Err((_hr, invalidated)) => {
                        // 设备拔插或任意 COM 错误：释放接口并退避重连，自愈恢复
                        session = None;
                        detector.reset();
                        meter.set_peak(0.0);
                        was_active_audio = false;
                        pending_beat = false;
                        pending_event = None;
                        let delay = if invalidated { 600 } else { reconnect_backoff_ms };
                        next_reconnect_at = now + Duration::from_millis(delay);
                        reconnect_backoff_ms = (reconnect_backoff_ms * 2).min(5000);
                    }
                }

                std::thread::sleep(Duration::from_millis(SAMPLE_INTERVAL_MS));
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sudden_startle_after_20s_silence() {
        let mut det = PulseDetector::new();
        let t0 = Instant::now();
        // 静音 10s 后突然大声：不应触发 sudden_startle
        let (_, ev_early_q) = det.push(0.004, t0);
        assert_eq!(ev_early_q, "none");
        let (_, ev_early_spike) = det.push(0.75, t0 + Duration::from_secs(10));
        assert_ne!(ev_early_spike, "sudden_startle");

        // 静音满 21s 后突然尖峰 >= 0.55：应触发 sudden_startle
        let (_, _) = det.push(0.005, t0 + Duration::from_secs(20));
        let (_, ev_startle) = det.push(0.72, t0 + Duration::from_secs(41));
        assert_eq!(ev_startle, "sudden_startle");

        // 冷却期内不应重复触发
        let (_, _) = det.push(0.003, t0 + Duration::from_secs(42));
        let (_, ev_cd) = det.push(0.80, t0 + Duration::from_secs(63));
        assert_ne!(ev_cd, "sudden_startle");
    }

    #[test]
    fn test_beat_drop_detection() {
        let mut det = PulseDetector::new();
        let t0 = Instant::now();
        for i in 0..10 {
            det.push(0.06, t0 + Duration::from_millis(i * 65));
        }
        let (beat, ev) = det.push(0.45, t0 + Duration::from_millis(12 * 65));
        assert!(beat);
        assert_eq!(ev, "beat_drop");
    }
}
