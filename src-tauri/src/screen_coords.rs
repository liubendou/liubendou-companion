//! v0.14.0《破壁与呼吸》多屏 DPI 统一坐标与全屏/忙碌守卫
//! - Windows 使用 EnumDisplayMonitors + GetMonitorInfoW（支持副屏负坐标）
//! - 每显示器 DPI 通过动态加载 shcore.dll::GetDpiForMonitor 获取（兼容 Win8.1+，零额外 Cargo.lock 依赖）
//! - 全屏/忙碌守卫组合 window_watch::is_fullscreen_app_active() 与 shell32.dll::SHQueryUserNotificationState
//! - 非 Windows 提供安全 stub 与纯逻辑单元测试覆盖

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MonitorRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    pub work_left: i32,
    pub work_top: i32,
    pub work_right: i32,
    pub work_bottom: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

impl MonitorRect {
    pub fn default_primary() -> Self {
        Self {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1080,
            work_left: 0,
            work_top: 0,
            work_right: 1920,
            work_bottom: 1040,
            scale_factor: 1.0,
            is_primary: true,
        }
    }

    #[inline]
    pub fn width(&self) -> i32 {
        (self.right - self.left).max(1)
    }

    #[inline]
    pub fn height(&self) -> i32 {
        (self.bottom - self.top).max(1)
    }

    #[inline]
    pub fn work_width(&self) -> i32 {
        (self.work_right - self.work_left).max(1)
    }

    #[inline]
    pub fn work_height(&self) -> i32 {
        (self.work_bottom - self.work_top).max(1)
    }

    #[inline]
    pub fn contains_point(&self, x: i32, y: i32) -> bool {
        x >= self.left && x < self.right && y >= self.top && y < self.bottom
    }

    #[inline]
    pub fn safe_scale(&self) -> f64 {
        if self.scale_factor.is_finite() && self.scale_factor >= 0.5 {
            self.scale_factor
        } else {
            1.0
        }
    }

    #[inline]
    pub fn work_area_tuple(&self) -> (i32, i32, i32, i32) {
        (self.work_left, self.work_top, self.work_right, self.work_bottom)
    }

    fn dist_sq_to_point(&self, x: i32, y: i32) -> i64 {
        let dx = if x < self.left {
            (self.left - x) as i64
        } else if x >= self.right {
            (x - self.right + 1) as i64
        } else {
            0
        };
        let dy = if y < self.top {
            (self.top - y) as i64
        } else if y >= self.bottom {
            (y - self.bottom + 1) as i64
        } else {
            0
        };
        dx * dx + dy * dy
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VirtualScreenBounds {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    pub monitors: Vec<MonitorRect>,
}

impl VirtualScreenBounds {
    pub fn from_monitors(monitors: Vec<MonitorRect>) -> Self {
        if monitors.is_empty() {
            let m = MonitorRect::default_primary();
            return Self {
                left: m.left,
                top: m.top,
                right: m.right,
                bottom: m.bottom,
                monitors: vec![m],
            };
        }
        let mut left = monitors[0].left;
        let mut top = monitors[0].top;
        let mut right = monitors[0].right;
        let mut bottom = monitors[0].bottom;
        for m in &monitors[1..] {
            left = left.min(m.left);
            top = top.min(m.top);
            right = right.max(m.right);
            bottom = bottom.max(m.bottom);
        }
        Self {
            left,
            top,
            right,
            bottom,
            monitors,
        }
    }

    #[inline]
    pub fn width(&self) -> i32 {
        (self.right - self.left).max(1)
    }

    #[inline]
    pub fn height(&self) -> i32 {
        (self.bottom - self.top).max(1)
    }

    pub fn primary(&self) -> &MonitorRect {
        self.monitors
            .iter()
            .find(|m| m.is_primary)
            .unwrap_or(&self.monitors[0])
    }
}

/// 纯函数：在给定虚拟屏集合中定位包含 (x, y) 的显示器；若越界则取最近显示器
pub fn monitor_for_point_in(bounds: &VirtualScreenBounds, x: i32, y: i32) -> MonitorRect {
    if let Some(hit) = bounds.monitors.iter().find(|m| m.contains_point(x, y)) {
        return hit.clone();
    }
    bounds
        .monitors
        .iter()
        .min_by_key(|m| m.dist_sq_to_point(x, y))
        .cloned()
        .unwrap_or_else(MonitorRect::default_primary)
}

/// 定位包含屏幕物理坐标 (x, y) 的显示器矩形与缩放系数
pub fn monitor_for_point(x: i32, y: i32) -> MonitorRect {
    let bounds = get_virtual_bounds();
    monitor_for_point_in(&bounds, x, y)
}

/// 返回指定物理点所在显示器的 (work_left, work_top, work_right, work_bottom, scale_factor)
pub fn work_area_for_point(x: i32, y: i32) -> (i32, i32, i32, i32, f64) {
    let m = monitor_for_point(x, y);
    (
        m.work_left,
        m.work_top,
        m.work_right,
        m.work_bottom,
        m.safe_scale(),
    )
}

/// 将任意虚拟屏物理 X 坐标（支持副屏负坐标）线性映射为 3D 空间声像 [-0.92, 0.92]
pub fn normalize_x_to_pan(x: f64, bounds: &VirtualScreenBounds) -> f32 {
    let span = (bounds.right - bounds.left) as f64;
    if !x.is_finite() || !span.is_finite() || span <= 1.0 {
        return 0.0;
    }
    let ratio = ((x - bounds.left as f64) / span).clamp(0.0, 1.0);
    let pan = ratio * 2.0 - 1.0;
    (pan * 0.92).clamp(-0.92, 0.92) as f32
}

/// 组合全屏窗口检测与 Windows SHQueryUserNotificationState（演示模式/D3D 全屏/忙碌）
pub fn is_fullscreen_or_busy() -> bool {
    if crate::window_watch::is_fullscreen_app_active() {
        return true;
    }
    #[cfg(target_os = "windows")]
    {
        if win32_impl::is_user_notification_busy() {
            return true;
        }
    }
    false
}

/// 枚举当前系统全部显示器与虚拟屏边界（支持多屏负坐标与每屏 DPI）
pub fn get_virtual_bounds() -> VirtualScreenBounds {
    #[cfg(target_os = "windows")]
    {
        let monitors = win32_impl::enum_monitors();
        VirtualScreenBounds::from_monitors(monitors)
    }
    #[cfg(not(target_os = "windows"))]
    {
        VirtualScreenBounds::from_monitors(vec![MonitorRect::default_primary()])
    }
}

#[cfg(target_os = "windows")]
mod win32_impl {
    use super::MonitorRect;
    use core::ffi::c_void;
    use windows_sys::Win32::Foundation::{BOOL, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO,
    };

    const MONITORINFOF_PRIMARY: u32 = 1;
    const MDT_EFFECTIVE_DPI: i32 = 0;

    // QUNS_BUSY = 2, QUNS_RUNNING_D3D_FULL_SCREEN = 3, QUNS_PRESENTATION_MODE = 4
    const QUNS_BUSY: i32 = 2;
    const QUNS_RUNNING_D3D_FULL_SCREEN: i32 = 3;
    const QUNS_PRESENTATION_MODE: i32 = 4;

    type GetDpiForMonitorFn =
        unsafe extern "system" fn(HMONITOR, i32, *mut u32, *mut u32) -> i32;
    type SHQueryUserNotificationStateFn = unsafe extern "system" fn(*mut i32) -> i32;

    #[link(name = "kernel32")]
    extern "system" {
        fn LoadLibraryW(lp_lib_file_name: *const u16) -> *mut c_void;
        fn GetProcAddress(h_module: *mut c_void, lp_proc_name: *const u8) -> *mut c_void;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn monitor_scale_factor(hmon: HMONITOR) -> f64 {
        use std::sync::OnceLock;
        static DPI_FN: OnceLock<Option<GetDpiForMonitorFn>> = OnceLock::new();
        let func = *DPI_FN.get_or_init(|| unsafe {
            let dll = to_wide("shcore.dll");
            let hmod = LoadLibraryW(dll.as_ptr());
            if hmod.is_null() {
                return None;
            }
            let proc = GetProcAddress(hmod, b"GetDpiForMonitor\0".as_ptr());
            if proc.is_null() {
                None
            } else {
                Some(std::mem::transmute::<*mut c_void, GetDpiForMonitorFn>(proc))
            }
        });
        if let Some(f) = func {
            let mut dpi_x: u32 = 96;
            let mut dpi_y: u32 = 96;
            let hr = unsafe { f(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) };
            if hr >= 0 && dpi_x >= 48 && dpi_x <= 480 {
                return (dpi_x as f64 / 96.0).clamp(1.0, 4.0);
            }
        }
        1.0
    }

    pub fn is_user_notification_busy() -> bool {
        use std::sync::OnceLock;
        static QUNS_FN: OnceLock<Option<SHQueryUserNotificationStateFn>> = OnceLock::new();
        let func = *QUNS_FN.get_or_init(|| unsafe {
            let dll = to_wide("shell32.dll");
            let hmod = LoadLibraryW(dll.as_ptr());
            if hmod.is_null() {
                return None;
            }
            let proc = GetProcAddress(hmod, b"SHQueryUserNotificationState\0".as_ptr());
            if proc.is_null() {
                None
            } else {
                Some(std::mem::transmute::<*mut c_void, SHQueryUserNotificationStateFn>(proc))
            }
        });
        let Some(f) = func else {
            return false;
        };
        let mut state: i32 = 0;
        let hr = unsafe { f(&mut state) };
        hr >= 0
            && matches!(
                state,
                QUNS_BUSY | QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE
            )
    }

    unsafe extern "system" fn enum_cb(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        lparam: LPARAM,
    ) -> BOOL {
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            rcMonitor: RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            },
            rcWork: RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            },
            dwFlags: 0,
        };
        if GetMonitorInfoW(hmon, &mut mi) != 0 {
            let out = &mut *(lparam as *mut Vec<MonitorRect>);
            out.push(MonitorRect {
                left: mi.rcMonitor.left,
                top: mi.rcMonitor.top,
                right: mi.rcMonitor.right,
                bottom: mi.rcMonitor.bottom,
                work_left: mi.rcWork.left,
                work_top: mi.rcWork.top,
                work_right: mi.rcWork.right,
                work_bottom: mi.rcWork.bottom,
                scale_factor: monitor_scale_factor(hmon),
                is_primary: (mi.dwFlags & MONITORINFOF_PRIMARY) != 0,
            });
        }
        1
    }

    pub fn enum_monitors() -> Vec<MonitorRect> {
        let mut list: Vec<MonitorRect> = Vec::with_capacity(4);
        unsafe {
            EnumDisplayMonitors(
                std::ptr::null_mut(),
                std::ptr::null(),
                Some(enum_cb),
                &mut list as *mut Vec<MonitorRect> as LPARAM,
            );
        }
        list
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dual_monitor_fixture() -> VirtualScreenBounds {
        // 副屏在左侧（负坐标 -1920..0，125% DPI），主屏在右侧（0..2560，150% DPI）
        VirtualScreenBounds::from_monitors(vec![
            MonitorRect {
                left: -1920,
                top: -120,
                right: 0,
                bottom: 960,
                work_left: -1920,
                work_top: -120,
                work_right: 0,
                work_bottom: 920,
                scale_factor: 1.25,
                is_primary: false,
            },
            MonitorRect {
                left: 0,
                top: 0,
                right: 2560,
                bottom: 1440,
                work_left: 0,
                work_top: 0,
                work_right: 2560,
                work_bottom: 1392,
                scale_factor: 1.5,
                is_primary: true,
            },
        ])
    }

    #[test]
    fn test_virtual_bounds_negative_coords() {
        let bounds = dual_monitor_fixture();
        assert_eq!(bounds.left, -1920);
        assert_eq!(bounds.top, -120);
        assert_eq!(bounds.right, 2560);
        assert_eq!(bounds.bottom, 1440);
        assert_eq!(bounds.width(), 4480);
        assert_eq!(bounds.height(), 1560);
        assert!(bounds.primary().is_primary);
        assert_eq!(bounds.primary().scale_factor, 1.5);
    }

    #[test]
    fn test_monitor_for_point_in_multi_screen() {
        let bounds = dual_monitor_fixture();
        let left_mon = monitor_for_point_in(&bounds, -900, 300);
        assert!(!left_mon.is_primary);
        assert_eq!(left_mon.scale_factor, 1.25);

        let right_mon = monitor_for_point_in(&bounds, 1280, 720);
        assert!(right_mon.is_primary);
        assert_eq!(right_mon.scale_factor, 1.5);

        // 越界坐标应吸附到最近的显示器
        let clamped_left = monitor_for_point_in(&bounds, -2500, 200);
        assert_eq!(clamped_left.left, -1920);
    }

    #[test]
    fn test_normalize_x_to_pan() {
        let bounds = dual_monitor_fixture();
        let p_left = normalize_x_to_pan(-1920.0, &bounds);
        let p_mid = normalize_x_to_pan((-1920.0 + 2560.0) * 0.5, &bounds);
        let p_right = normalize_x_to_pan(2560.0, &bounds);
        assert!((p_left - (-0.92)).abs() < 1e-4);
        assert!(p_mid.abs() < 1e-4);
        assert!((p_right - 0.92).abs() < 1e-4);
        // 越界钳制
        assert!((normalize_x_to_pan(-9999.0, &bounds) - (-0.92)).abs() < 1e-4);
        assert!((normalize_x_to_pan(9999.0, &bounds) - 0.92).abs() < 1e-4);
        // NaN 与零宽保护
        assert_eq!(normalize_x_to_pan(f64::NAN, &bounds), 0.0);
        let zero = VirtualScreenBounds {
            left: 100,
            top: 0,
            right: 100,
            bottom: 1080,
            monitors: vec![],
        };
        assert_eq!(normalize_x_to_pan(100.0, &zero), 0.0);
    }

    #[test]
    fn test_non_windows_fullscreen_guard_safe() {
        // 确认 stub 可安全调用且不 panic
        let _ = is_fullscreen_or_busy();
        let bounds = get_virtual_bounds();
        assert!(bounds.width() > 0 && bounds.height() > 0);
    }
}
