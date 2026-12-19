use chrono::{Local, Timelike};

#[derive(Debug, Clone)]
pub struct WindowContext {
    pub title: String,
    pub category: &'static str, // "social" | "game" | "video" | "music" | "work" | "late_night" | "other"
}

/// 零损耗获取当前 Windows 键鼠空闲秒数（用于识别“离开电脑去倒水/回来了”触发手写便签）
#[cfg(target_os = "windows")]
pub fn get_idle_seconds() -> u64 {
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    unsafe {
        let mut lii = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut lii) == 0 {
            return 0;
        }
        let now = GetTickCount();
        let elapsed_ms = now.wrapping_sub(lii.dwTime);
        (elapsed_ms / 1000) as u64
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_idle_seconds() -> u64 {
    0
}

/// 严格隐私过滤：仅保留 2~48 字的单行中文短句（用于吃醋吐槽），自动跳过密码/Token/链接/路径/卡号/验证码/代码
pub fn is_safe_clipboard_snippet(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains(['\n', '\r', '\t']) {
        return None;
    }
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() < 2 || chars.len() > 48 {
        return None;
    }
    let cjk_count = chars
        .iter()
        .filter(|&&c| ('\u{4E00}'..='\u{9FFF}').contains(&c))
        .count();
    if cjk_count < 2 {
        return None;
    }
    let lower = trimmed.to_lowercase();
    for bad in [
        "://", "http", "www.", "@", "\\", "sk-", "ghp_", "eyj", "bearer",
        "password", "passwd", "secret", "token", "begin ", "select ", "c:", "{", "}", "=",
    ] {
        if lower.contains(bad) {
            return None;
        }
    }
    let mut digit_run = 0usize;
    for &c in &chars {
        if c.is_ascii_digit() {
            digit_run += 1;
            if digit_run >= 6 {
                return None;
            }
        } else {
            digit_run = 0;
        }
    }
    Some(trimmed.to_string())
}

/// 仅当剪贴板序列号变化时读取一次（不占锁、纯内存、不落盘）
#[cfg(target_os = "windows")]
pub fn get_clipboard_change(last_seq: &mut u32) -> Option<String> {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, GetClipboardSequenceNumber, OpenClipboard,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    const CF_UNICODETEXT: u32 = 13;
    unsafe {
        let seq = GetClipboardSequenceNumber();
        if seq == 0 || seq == *last_seq {
            return None;
        }
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            // 剪贴板正被源程序占用：不推进 last_seq，下个周期安全重试
            return None;
        }
        *last_seq = seq;
        let mut result = None;
        let handle = GetClipboardData(CF_UNICODETEXT);
        if !handle.is_null() {
            let byte_size = GlobalSize(handle as _);
            let max_u16 = (byte_size / 2).min(161);
            if max_u16 >= 2 {
                let ptr = GlobalLock(handle as _) as *const u16;
                if !ptr.is_null() {
                    let mut len = 0usize;
                    let mut nul_found = false;
                    while len < max_u16 {
                        if *ptr.add(len) == 0 {
                            nul_found = true;
                            break;
                        }
                        len += 1;
                    }
                    if nul_found && len < 160 {
                        let slice = std::slice::from_raw_parts(ptr, len);
                        let text = String::from_utf16_lossy(slice);
                        result = is_safe_clipboard_snippet(&text);
                    }
                    GlobalUnlock(handle as _);
                }
            }
        }
        CloseClipboard();
        result
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_clipboard_change(_last_seq: &mut u32) -> Option<String> {
    None
}

/// 零损耗获取当前 Windows 前台窗口标题并分类
#[cfg(target_os = "windows")]
pub fn get_active_window() -> Option<WindowContext> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowTextW};

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut buf = [0u16; 256];
        let len = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if len <= 0 {
            return None;
        }
        let title = String::from_utf16_lossy(&buf[..len as usize]).trim().to_string();
        if title.is_empty() || title.starts_with("六本豆") {
            return None;
        }
        let category = classify_window(&title);
        Some(WindowContext { title, category })
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_active_window() -> Option<WindowContext> {
    let hour = Local::now().hour();
    if hour >= 23 || hour < 5 {
        Some(WindowContext {
            title: "深夜桌面".to_string(),
            category: "late_night",
        })
    } else {
        None
    }
}

/// 零弹窗、零外部依赖：双通道扫描窗口识别正在播放的音乐/视频
/// 1) 优先匹配可见音乐播放器窗口
/// 2) 再匹配已最小化到系统托盘的隐藏音乐播放器窗口（网易云/QQ音乐/酷狗/汽水/Spotify/Apple Music/foobar/MusicBee）
/// 3) 最后匹配可见视频网站/播放器窗口（B站/YouTube/PotPlayer/爱奇艺/腾讯视频）
#[cfg(target_os = "windows")]
pub fn get_now_playing() -> Option<String> {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
        IsWindowVisible,
    };

    struct Collected {
        self_pid: u32,
        visible: Vec<String>,
        hidden: Vec<String>,
    }

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let col = &mut *(lparam as *mut Collected);
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == col.self_pid {
            // 跳过本进程 Tauri 窗口，彻底规避同进程跨线程同步 WM_GETTEXT 死锁
            return 1;
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 3 || len > 240 {
            return 1;
        }
        let mut buf = vec![0u16; (len + 1) as usize];
        let copied = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if copied <= 0 {
            return 1;
        }
        let title = String::from_utf16_lossy(&buf[..copied as usize]);
        if IsWindowVisible(hwnd) != 0 {
            col.visible.push(title);
        } else {
            col.hidden.push(title);
        }
        1
    }

    let mut col = Collected {
        self_pid: std::process::id(),
        visible: Vec::with_capacity(64),
        hidden: Vec::with_capacity(128),
    };
    unsafe {
        EnumWindows(Some(enum_cb), &mut col as *mut Collected as LPARAM);
    }

    // Pass 1: 可见音乐播放器
    for t in &col.visible {
        if let Some(parsed) = parse_media_title(t, true) {
            return Some(parsed);
        }
    }
    // Pass 2: 托盘最小化的隐藏音乐播放器（严格后缀匹配，杜绝误抓系统隐藏窗）
    for t in &col.hidden {
        if let Some(parsed) = parse_media_title(t, true) {
            return Some(parsed);
        }
    }
    // Pass 3: 可见视频窗口
    for t in &col.visible {
        if let Some(parsed) = parse_media_title(t, false) {
            return Some(parsed);
        }
    }
    None
}

#[cfg(not(target_os = "windows"))]
pub fn get_now_playing() -> Option<String> {
    None
}

pub fn parse_media_title(raw: &str, music_only: bool) -> Option<String> {
    let t = raw.trim();
    if t.is_empty() {
        return None;
    }

    let music_suffixes = [
        (" - 网易云音乐", "网易云"),
        (" - QQ音乐", "QQ音乐"),
        (" - 酷狗音乐", "酷狗"),
        (" - 酷我音乐", "酷我"),
        (" - 汽水音乐", "汽水音乐"),
        (" - Apple Music", "Apple Music"),
        (" - MusicBee", "MusicBee"),
        (" - foobar2000", "foobar"),
    ];

    for (suf, src) in music_suffixes {
        if let Some(track) = t.strip_suffix(suf) {
            let clean = track.trim();
            if !clean.is_empty()
                && !matches!(
                    clean,
                    "网易云音乐"
                        | "QQ音乐"
                        | "酷狗音乐"
                        | "酷我音乐"
                        | "汽水音乐"
                        | "迷你模式"
                        | "桌面歌词"
                        | "发现音乐"
                        | "音乐馆"
                )
            {
                return Some(format!("{} · {}", truncate_chars(clean, 88), src));
            }
        }
    }

    if t.contains(" - Spotify") {
        let clean = t.split(" - Spotify").next().unwrap_or("").trim();
        if !clean.is_empty() && clean != "Spotify" && !clean.starts_with("Spotify ") {
            return Some(format!("{} · Spotify", truncate_chars(clean, 88)));
        }
    }

    if music_only {
        return None;
    }

    let video_markers = [
        ("_哔哩哔哩_bilibili", "B站"),
        (" - 哔哩哔哩", "B站"),
        (" - YouTube", "YouTube"),
        (" - PotPlayer", "PotPlayer"),
        (" - 爱奇艺", "爱奇艺"),
        (" - 腾讯视频", "腾讯视频"),
    ];

    for (marker, src) in video_markers {
        if let Some(idx) = t.find(marker) {
            let clean = t[..idx].trim();
            if !clean.is_empty()
                && !matches!(clean, "哔哩哔哩" | "YouTube" | "PotPlayer" | "首页" | "动态首页")
            {
                return Some(format!("{} · {}", truncate_chars(clean, 64), src));
            }
        }
    }

    None
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max_chars {
        s.to_string()
    } else {
        let mut out: String = chars[..max_chars.saturating_sub(1)].iter().collect();
        out.push('…');
        out
    }
}

pub fn classify_window(title: &str) -> &'static str {
    let t = title.to_lowercase();
    if ["微信", "wechat", "qq", "telegram", "discord", "小红书", "微博", "知乎"]
        .iter()
        .any(|k| t.contains(k))
    {
        "social"
    } else if ["steam", "genshin", "原神", "崩坏", "valorant", "league", "minecraft", "黑神话", "游戏"]
        .iter()
        .any(|k| t.contains(k))
    {
        "game"
    } else if ["网易云", "qq音乐", "酷狗", "酷我", "汽水音乐", "spotify", "apple music"]
        .iter()
        .any(|k| t.contains(k))
    {
        "music"
    } else if ["bilibili", "youtube", "抖音", "爱奇艺", "腾讯视频", "哔哩哔哩", "potplayer"]
        .iter()
        .any(|k| t.contains(k))
    {
        "video"
    } else if ["code", "visual studio", "word", "excel", "wps", "idea", "terminal"]
        .iter()
        .any(|k| t.contains(k))
    {
        "work"
    } else {
        let hour = Local::now().hour();
        if hour >= 23 || hour < 5 {
            "late_night"
        } else {
            "other"
        }
    }
}

/// v0.7.0：供活体物理桌面小狗感知的真实窗口矩形与屏幕几何（物理像素）
#[derive(Debug, Clone)]
pub struct WindowRect {
    pub hwnd_id: usize,
    pub title: String,
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[cfg(target_os = "windows")]
pub fn get_work_area() -> (i32, i32, i32, i32) {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETWORKAREA};
    unsafe {
        let mut r = RECT {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1040,
        };
        if SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut r as *mut RECT as _, 0) != 0 {
            (r.left, r.top, r.right, r.bottom)
        } else {
            (0, 0, 1920, 1040)
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_work_area() -> (i32, i32, i32, i32) {
    (0, 0, 1920, 1040)
}

#[cfg(target_os = "windows")]
pub fn get_cursor_pos() -> Option<(i32, i32)> {
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
    unsafe {
        let mut pt = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut pt) != 0 {
            Some((pt.x, pt.y))
        } else {
            None
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_cursor_pos() -> Option<(i32, i32)> {
    None
}

#[cfg(target_os = "windows")]
pub fn is_lbutton_down() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    unsafe { (GetAsyncKeyState(VK_LBUTTON as i32) as u16 & 0x8000) != 0 }
}

#[cfg(not(target_os = "windows"))]
pub fn is_lbutton_down() -> bool {
    false
}

#[cfg(target_os = "windows")]
pub fn get_window_rect_by_id(hwnd_id: usize) -> Option<(i32, i32, i32, i32)> {
    use windows_sys::Win32::Foundation::{HWND, RECT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetWindowRect, IsIconic, IsWindow, IsWindowVisible};
    if hwnd_id == 0 {
        return None;
    }
    let hwnd = hwnd_id as HWND;
    unsafe {
        if IsWindow(hwnd) == 0 || IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return None;
        }
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(hwnd, &mut r) == 0 {
            return None;
        }
        Some((r.left + 8, r.top, r.right - 8, r.bottom - 8))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_window_rect_by_id(_hwnd_id: usize) -> Option<(i32, i32, i32, i32)> {
    None
}

/// 检测前台是否正在运行全屏游戏/视频（用于自动躲角落打盹 & 跳过后台做梦推理）
#[cfg(target_os = "windows")]
pub fn is_fullscreen_app_active() -> bool {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowRect, GetWindowTextW,
    };
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return false;
        }
        let mut cls = [0u16; 64];
        let clen = GetClassNameW(hwnd, cls.as_mut_ptr(), cls.len() as i32);
        if clen > 0 {
            let cname = String::from_utf16_lossy(&cls[..clen as usize]);
            if matches!(cname.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
                return false;
            }
        }
        let mut title = [0u16; 64];
        let tlen = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
        if tlen > 0 {
            let t = String::from_utf16_lossy(&title[..tlen as usize]);
            if t.starts_with("六本豆") {
                return false;
            }
        }
        let mut wr = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(hwnd, &mut wr) == 0 {
            return false;
        }
        let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            rcMonitor: RECT { left: 0, top: 0, right: 0, bottom: 0 },
            rcWork: RECT { left: 0, top: 0, right: 0, bottom: 0 },
            dwFlags: 0,
        };
        if GetMonitorInfoW(mon, &mut mi) == 0 {
            return false;
        }
        let mw = (mi.rcMonitor.right - mi.rcMonitor.left).max(1);
        let mh = (mi.rcMonitor.bottom - mi.rcMonitor.top).max(1);
        let ww = wr.right - wr.left;
        let wh = wr.bottom - wr.top;
        ww >= mw - 4 && wh >= mh - 4
    }
}

#[cfg(not(target_os = "windows"))]
pub fn is_fullscreen_app_active() -> bool {
    false
}

/// 枚举可供六本豆跳上去趴着的真实可见窗口（过滤自身窗口、最小化、工具窗和桌面壳）
#[cfg(target_os = "windows")]
pub fn list_perchable_windows() -> Vec<WindowRect> {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowLongW, GetWindowRect, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE,
        WS_EX_TOOLWINDOW,
    };

    unsafe extern "system" fn cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == std::process::id() {
            return 1;
        }
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return 1;
        }
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (ex & WS_EX_TOOLWINDOW) != 0 {
            return 1;
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 || len > 200 {
            return 1;
        }
        let mut cls = [0u16; 64];
        let clen = GetClassNameW(hwnd, cls.as_mut_ptr(), cls.len() as i32);
        if clen > 0 {
            let cname = String::from_utf16_lossy(&cls[..clen as usize]);
            if matches!(
                cname.as_str(),
                "Progman" | "WorkerW" | "Shell_TrayWnd" | "Windows.UI.Core.CoreWindow" | "ApplicationFrameWindow"
            ) && cname != "ApplicationFrameWindow"
            {
                return 1;
            }
        }
        let mut buf = vec![0u16; (len + 1) as usize];
        let copied = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if copied <= 0 {
            return 1;
        }
        let title = String::from_utf16_lossy(&buf[..copied as usize]).trim().to_string();
        if title.is_empty()
            || (title.starts_with("六本豆") && !title.contains("声色舞台"))
            || title == "Program Manager"
            || title == "Windows 输入体验"
            || title == "Microsoft Text Input Application"
        {
            return 1;
        }
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        if GetWindowRect(hwnd, &mut r) == 0 {
            return 1;
        }
        let w = r.right - r.left;
        let h = r.bottom - r.top;
        if w < 280 || h < 140 || r.top < 56 {
            return 1;
        }
        let out = &mut *(lparam as *mut Vec<WindowRect>);
        out.push(WindowRect {
            hwnd_id: hwnd as usize,
            title,
            left: r.left + 8,
            top: r.top,
            right: r.right - 8,
            bottom: r.bottom - 8,
        });
        if out.len() >= 16 {
            0
        } else {
            1
        }
    }

    let mut list: Vec<WindowRect> = Vec::with_capacity(16);
    unsafe {
        EnumWindows(Some(cb), &mut list as *mut Vec<WindowRect> as LPARAM);
    }
    list
}

#[cfg(not(target_os = "windows"))]
pub fn list_perchable_windows() -> Vec<WindowRect> {
    vec![]
}

/// v0.8.0：读取本机物理总内存（MB），用于为 8GB / RTX 3050 自动启用低显存/省电休眠档
#[cfg(target_os = "windows")]
pub fn get_total_ram_mb() -> u64 {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    unsafe {
        let mut ms = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            dwMemoryLoad: 0,
            ullTotalPhys: 0,
            ullAvailPhys: 0,
            ullTotalPageFile: 0,
            ullAvailPageFile: 0,
            ullTotalVirtual: 0,
            ullAvailVirtual: 0,
            ullAvailExtendedVirtual: 0,
        };
        if GlobalMemoryStatusEx(&mut ms) != 0 {
            ms.ullTotalPhys / (1024 * 1024)
        } else {
            16384
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_total_ram_mb() -> u64 {
    16384
}

pub fn is_low_ram_machine() -> bool {
    get_total_ram_mb() <= 10_752
}

/// 发送标准系统媒体键（仅在用户开启「允许他控歌」后调用，兼容网易云/QQ/酷狗/汽水/Spotify/Folia）
#[cfg(target_os = "windows")]
pub fn send_media_key(action: &str) -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        keybd_event, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VK_MEDIA_NEXT_TRACK,
        VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
    };
    let vk: u8 = match action {
        "toggle" | "pause" | "play" => VK_MEDIA_PLAY_PAUSE as u8,
        "next" => VK_MEDIA_NEXT_TRACK as u8,
        "prev" => VK_MEDIA_PREV_TRACK as u8,
        _ => return false,
    };
    unsafe {
        keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY, 0);
        keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, 0);
    }
    true
}

#[cfg(not(target_os = "windows"))]
pub fn send_media_key(_action: &str) -> bool {
    false
}

/// 将指定窗口安全钉到 Windows 桌面图标层（WorkerW）下方或还原（100% 可逆，同时兼容 Win10 / Win11 23H2 及 Win11 24H2+ 新 Progman 子窗口架构）
#[cfg(target_os = "windows")]
pub fn set_window_as_wallpaper(hwnd_raw: isize, enable: bool) -> bool {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetSystemMetrics, GetWindowLongW,
        SendMessageTimeoutW, SetParent, SetWindowLongW, SetWindowPos, GWL_STYLE, HWND_TOP,
        SMTO_NORMAL, SM_CXSCREEN, SM_CYSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_CHILD, WS_POPUP,
    };

    let hwnd = hwnd_raw as HWND;
    if hwnd.is_null() {
        return false;
    }

    let to_wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() };

    unsafe {
        if !enable {
            SetParent(hwnd, std::ptr::null_mut());
            let cur_style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
            let restored_style = (cur_style & !WS_CHILD) | WS_POPUP;
            SetWindowLongW(hwnd, GWL_STYLE, restored_style as i32);
            let sw = GetSystemMetrics(SM_CXSCREEN).max(1280);
            let sh = GetSystemMetrics(SM_CYSCREEN).max(720);
            let w = (sw as f32 * 0.72) as i32;
            let h = (sh as f32 * 0.72) as i32;
            let x = (sw - w) / 2;
            let y = (sh - h) / 2;
            SetWindowPos(hwnd, HWND_TOP, x, y, w, h, SWP_FRAMECHANGED | SWP_SHOWWINDOW);
            return true;
        }

        let progman_w = to_wide("Progman");
        let progman = FindWindowW(progman_w.as_ptr(), std::ptr::null());
        if progman.is_null() {
            return false;
        }
        let mut _res: usize = 0;
        // 兼容 Win10/11 传统架构与 Win11 24H2+ Raised Desktop 架构触发 WorkerW
        SendMessageTimeoutW(progman, 0x052C, 0xD, 1, SMTO_NORMAL, 1000, &mut _res);
        SendMessageTimeoutW(progman, 0x052C, 0, 0, SMTO_NORMAL, 1000, &mut _res);

        struct FindCtx {
            worker: HWND,
        }
        unsafe extern "system" fn enum_cb(top: HWND, lparam: LPARAM) -> BOOL {
            let def_name: Vec<u16> = "SHELLDLL_DefView".encode_utf16().chain(std::iter::once(0)).collect();
            let worker_name: Vec<u16> = "WorkerW".encode_utf16().chain(std::iter::once(0)).collect();
            let def = FindWindowExW(top, std::ptr::null_mut(), def_name.as_ptr(), std::ptr::null());
            if !def.is_null() {
                let w = FindWindowExW(std::ptr::null_mut(), top, worker_name.as_ptr(), std::ptr::null());
                if !w.is_null() {
                    (*(lparam as *mut FindCtx)).worker = w;
                    return 0;
                }
            }
            1
        }

        let mut ctx = FindCtx {
            worker: std::ptr::null_mut(),
        };
        EnumWindows(Some(enum_cb), &mut ctx as *mut FindCtx as LPARAM);

        // Windows 11 24H2+ (Build 26100+) 回退：WorkerW 位于 Progman 内部作为直接子窗口
        if ctx.worker.is_null() {
            let worker_name = to_wide("WorkerW");
            let child_worker = FindWindowExW(
                progman,
                std::ptr::null_mut(),
                worker_name.as_ptr(),
                std::ptr::null(),
            );
            if !child_worker.is_null() {
                ctx.worker = child_worker;
            }
        }

        if ctx.worker.is_null() {
            return false;
        }

        let cur_style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        let child_style = (cur_style & !WS_POPUP) | WS_CHILD;
        SetWindowLongW(hwnd, GWL_STYLE, child_style as i32);
        SetParent(hwnd, ctx.worker);

        let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let sw = GetSystemMetrics(SM_CXSCREEN).max(1280);
        let sh = GetSystemMetrics(SM_CYSCREEN).max(720);
        SetWindowPos(
            hwnd,
            HWND_TOP,
            -vx,
            -vy,
            sw,
            sh,
            SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
        );
        true
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_window_as_wallpaper(_hwnd_raw: isize, _enable: bool) -> bool {
    false
}

/// 纯 Win32 注册表读写 HKCU\...\Run\LiubendouCompanion（零子进程、与 NSIS 安装器键名完全一致）
#[cfg(target_os = "windows")]
pub fn get_autostart_state() -> (bool, bool) {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
    };
    let sub: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Run"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let val: Vec<u16> = "LiubendouCompanion"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let mut hkey: HKEY = std::ptr::null_mut();
        if RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
            return (false, false);
        }
        let mut buf = [0u16; 512];
        let mut bytes: u32 = (buf.len() * 2) as u32;
        let rc = RegQueryValueExW(
            hkey,
            val.as_ptr(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            buf.as_mut_ptr() as *mut u8,
            &mut bytes,
        );
        RegCloseKey(hkey);
        if rc != 0 {
            return (false, false);
        }
        let len = (bytes as usize / 2).min(buf.len());
        let s = String::from_utf16_lossy(&buf[..len])
            .trim_end_matches('\0')
            .to_string();
        (!s.is_empty(), s.contains("--autostart-silent"))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_autostart_state() -> (bool, bool) {
    (false, false)
}

#[cfg(target_os = "windows")]
pub fn set_autostart_state(enable: bool, silent: bool) -> Result<(), String> {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyW, RegDeleteValueW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        REG_SZ,
    };
    let sub: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Run"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let val: Vec<u16> = "LiubendouCompanion"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let mut hkey: HKEY = std::ptr::null_mut();
        let rc = RegCreateKeyW(HKEY_CURRENT_USER, sub.as_ptr(), &mut hkey);
        if rc != 0 {
            return Err(format!("无法打开启动项注册表（错误码 {}）", rc));
        }
        let res = if !enable {
            let _ = RegDeleteValueW(hkey, val.as_ptr());
            Ok(())
        } else {
            let exe = std::env::current_exe()
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .to_string();
            let cmd = if silent {
                format!("\"{}\" --autostart-silent", exe)
            } else {
                format!("\"{}\"", exe)
            };
            let wide: Vec<u16> = cmd.encode_utf16().chain(std::iter::once(0)).collect();
            let wrc = RegSetValueExW(
                hkey,
                val.as_ptr(),
                0,
                REG_SZ,
                wide.as_ptr() as *const u8,
                (wide.len() * 2) as u32,
            );
            if wrc == 0 {
                Ok(())
            } else {
                Err(format!("写入开机启动项失败（错误码 {}）", wrc))
            }
        };
        RegCloseKey(hkey);
        res
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_autostart_state(_enable: bool, _silent: bool) -> Result<(), String> {
    Ok(())
}

/// v0.9.0：纯 Win32 只读电源状态 (battery_pct: 0..=100 or None if desktop, ac_plugged)
#[cfg(target_os = "windows")]
pub fn get_power_status() -> Option<(Option<u8>, bool)> {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut s = SYSTEM_POWER_STATUS {
        ACLineStatus: 255,
        BatteryFlag: 255,
        BatteryLifePercent: 255,
        SystemStatusFlag: 0,
        BatteryLifeTime: 0,
        BatteryFullLifeTime: 0,
    };
    unsafe {
        if GetSystemPowerStatus(&mut s) == 0 {
            return None;
        }
    }
    let has_battery = (s.BatteryFlag & 128) == 0 && s.BatteryLifePercent <= 100;
    let pct = if has_battery { Some(s.BatteryLifePercent) } else { None };
    let ac = s.ACLineStatus == 1;
    Some((pct, ac))
}

#[cfg(not(target_os = "windows"))]
pub fn get_power_status() -> Option<(Option<u8>, bool)> {
    None
}

/// 读取当前 Windows 桌面壁纸路径（只读，绝不修改）
#[cfg(target_os = "windows")]
pub fn get_wallpaper_path() -> Option<String> {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
    };
    let sub: Vec<u16> = "Control Panel\\Desktop".encode_utf16().chain(std::iter::once(0)).collect();
    let val: Vec<u16> = "WallPaper".encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let mut hkey: HKEY = std::ptr::null_mut();
        if RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
            return None;
        }
        let mut buf = [0u16; 520];
        let mut bytes: u32 = (buf.len() * 2) as u32;
        let rc = RegQueryValueExW(
            hkey,
            val.as_ptr(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            buf.as_mut_ptr() as *mut u8,
            &mut bytes,
        );
        RegCloseKey(hkey);
        if rc != 0 {
            return None;
        }
        let len = (bytes as usize / 2).min(buf.len());
        let s = String::from_utf16_lossy(&buf[..len]).trim_end_matches('\0').to_string();
        if s.is_empty() { None } else { Some(s) }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_wallpaper_path() -> Option<String> {
    None
}

/// 读取 Windows DWM 系统主题色 (#rrggbb)
#[cfg(target_os = "windows")]
pub fn get_dwm_accent_hex() -> Option<String> {
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
    };
    let sub: Vec<u16> = "Software\\Microsoft\\Windows\\DWM".encode_utf16().chain(std::iter::once(0)).collect();
    let val: Vec<u16> = "AccentColor".encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let mut hkey: HKEY = std::ptr::null_mut();
        if RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
            return None;
        }
        let mut abgr: u32 = 0;
        let mut bytes: u32 = 4;
        let rc = RegQueryValueExW(
            hkey,
            val.as_ptr(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut abgr as *mut u32 as *mut u8,
            &mut bytes,
        );
        RegCloseKey(hkey);
        if rc != 0 {
            return None;
        }
        let r = abgr & 0xff;
        let g = (abgr >> 8) & 0xff;
        let b = (abgr >> 16) & 0xff;
        Some(format!("#{:02x}{:02x}{:02x}", r, g, b))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_dwm_accent_hex() -> Option<String> {
    None
}

/// 返回前台窗口 (hwnd_id, is_desktop_shell) 用于统计切屏频率与 Win+D 识别（绝不记录按键内容）
#[cfg(target_os = "windows")]
pub fn get_foreground_info() -> Option<(usize, bool)> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow};
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut cls = [0u16; 64];
        let len = GetClassNameW(hwnd, cls.as_mut_ptr(), cls.len() as i32);
        let cname = if len > 0 {
            String::from_utf16_lossy(&cls[..len as usize])
        } else {
            String::new()
        };
        let is_desk = matches!(cname.as_str(), "Progman" | "WorkerW");
        Some((hwnd as usize, is_desk))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_foreground_info() -> Option<(usize, bool)> {
    None
}

/// 仅在「彻底放飞」档用于 0.8s 温柔轻拽鼠标（<=60px，检测到用户移动立即中止）
#[cfg(target_os = "windows")]
pub fn set_cursor_pos(x: i32, y: i32) {
    use windows_sys::Win32::UI::WindowsAndMessaging::SetCursorPos;
    unsafe {
        let _ = SetCursorPos(x, y);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_cursor_pos(_x: i32, _y: i32) {}
