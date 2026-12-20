//! 应用内一键自动更新引擎 + v0.7.0 主动推送（SSE 秒级唤醒 + 10 分钟兜底轮询）
//! - 更新源：通过编译期环境变量 `LIUBENDOU_UPDATE_MANIFEST_URL` 注入（默认空，纯离线不发起请求）
//! - SSE 推送：通过编译期环境变量 `LIUBENDOU_EVENTS_SSE_URL` 注入（未配置、断网或 404 时静默退避）
//! - 通道自动隔离：检测同目录是否存在官方通道标记 -> official / friend
//! - 完整安全校验：复用 crate::crypto::Sha256（FIPS-180-4），通过后才释放引擎并拉起新版安装器

use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

use crate::crypto::Sha256;
use crate::sidecar::EmbeddedLlmManager;

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const UPDATE_MANIFEST_URL: &str = match option_env!("LIUBENDOU_UPDATE_MANIFEST_URL") {
    Some(v) => v,
    None => "",
};
pub const EVENTS_SSE_URL: &str = match option_env!("LIUBENDOU_EVENTS_SSE_URL") {
    Some(v) => v,
    None => "",
};

#[derive(Debug, Clone, Deserialize)]
struct ManifestChannel {
    version: String,
    url: String,
    sha256: String,
    #[serde(default)]
    size: u64,
    #[serde(default)]
    notes: Vec<String>,
    #[serde(default)]
    pub_date: String,
    #[serde(default = "default_true")]
    notify: bool,
    #[serde(default)]
    force: bool,
    #[serde(default)]
    push_message: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize)]
struct UpdateManifest {
    official: ManifestChannel,
    friend: ManifestChannel,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateInfo {
    pub has_update: bool,
    pub current_version: String,
    pub latest_version: String,
    pub channel: String,
    pub url: String,
    pub sha256: String,
    pub size: u64,
    pub notes: Vec<String>,
    pub pub_date: String,
    pub notify: bool,
    pub force: bool,
    pub push_message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: u64,
    pub percent: f64,
    pub stage: String,
}

pub fn detect_channel() -> &'static str {
    let is_official = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("UninstallGuard.exe").exists()))
        .unwrap_or(true);
    if is_official {
        "official"
    } else {
        "friend"
    }
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches('v');
    let mut parts = clean.split('.').map(|s| s.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

pub async fn check_update() -> Result<UpdateInfo, String> {
    let channel = detect_channel();
    if UPDATE_MANIFEST_URL.is_empty() {
        return Ok(UpdateInfo {
            has_update: false,
            current_version: APP_VERSION.to_string(),
            latest_version: APP_VERSION.to_string(),
            channel: channel.to_string(),
            url: String::new(),
            sha256: String::new(),
            size: 0,
            notes: vec!["当前为纯离线开源构建，未配置远端更新源（可在 GitHub Releases 查看新版）".to_string()],
            pub_date: String::new(),
            notify: false,
            force: false,
            push_message: String::new(),
        });
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(7))
        .build()
        .map_err(|e| e.to_string())?;

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let url = format!("{}?t={}", UPDATE_MANIFEST_URL, ts);

    let resp = client
        .get(&url)
        .header("Cache-Control", "no-cache, no-store")
        .header("Pragma", "no-cache")
        .send()
        .await
        .map_err(|e| format!("无法连接更新服务器: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("更新清单状态码异常: {}", resp.status()));
    }

    let manifest: UpdateManifest = resp
        .json()
        .await
        .map_err(|e| format!("更新清单解析失败: {}", e))?;

    let entry = if channel == "official" {
        manifest.official
    } else {
        manifest.friend
    };

    let has_update = parse_semver(&entry.version) > parse_semver(APP_VERSION);
    Ok(UpdateInfo {
        has_update,
        current_version: APP_VERSION.to_string(),
        latest_version: entry.version,
        channel: channel.to_string(),
        url: entry.url,
        sha256: entry.sha256,
        size: entry.size,
        notes: entry.notes,
        pub_date: entry.pub_date,
        notify: entry.notify,
        force: entry.force,
        push_message: entry.push_message,
    })
}

/// 主动推送双引擎：
/// 1) 轻量 SSE 长连接：服务端发布新版或传呼机有新消息时 <1 秒唤醒客户端
/// 2) 10 分钟兜底定时轮询：即使中途代理掐断长连接或 SSE 未启用，仍会自动发现新版并主动弹窗
pub fn spawn_update_push_listener(app: AppHandle) {
    if UPDATE_MANIFEST_URL.is_empty() && EVENTS_SSE_URL.is_empty() {
        return;
    }
    // 1. 兜底 10 分钟定时检查（首次在启动后 6 秒）
    let app_poll = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(6)).await;
        let mut interval = tokio::time::interval(Duration::from_secs(600));
        loop {
            interval.tick().await;
            if let Ok(info) = check_update().await {
                if info.has_update {
                    let _ = app_poll.emit("update-available", &info);
                    let body = if info.push_message.trim().is_empty() {
                        "点击回主窗口一键更新"
                    } else {
                        info.push_message.as_str()
                    };
                    crate::desktop::notify_background_event(
                        &app_poll,
                        "✨",
                        &format!("新版本 v{} 已送达", info.latest_version),
                        body,
                        "happy",
                    );
                }
            }
        }
    });

    // 2. 秒级 SSE 推送监听（未配置 / 断网 / 404 时指数退避静默重连）
    if EVENTS_SSE_URL.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let mut backoff_sec: u64 = 5;
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(8))
            .build()
            .unwrap_or_default();

        loop {
            let conn = client
                .get(EVENTS_SSE_URL)
                .header("Accept", "text/event-stream")
                .header("Cache-Control", "no-cache")
                .send()
                .await;

            match conn {
                Ok(mut resp) if resp.status().is_success() => {
                    backoff_sec = 5;
                    let mut byte_buf: Vec<u8> = Vec::with_capacity(512);
                    let mut cur_event = String::new();
                    loop {
                        match tokio::time::timeout(Duration::from_secs(120), resp.chunk()).await {
                            Ok(Ok(Some(bytes))) => {
                                if byte_buf.len() + bytes.len() > 32_768 {
                                    byte_buf.clear();
                                }
                                byte_buf.extend_from_slice(&bytes);
                                while let Some(nl) = byte_buf.iter().position(|&b| b == b'\n') {
                                    let raw_line: Vec<u8> = byte_buf.drain(..=nl).collect();
                                    let line = String::from_utf8_lossy(&raw_line)
                                        .trim_end_matches(['\r', '\n'])
                                        .to_string();
                                    if let Some(ev) = line.strip_prefix("event:") {
                                        cur_event = ev.trim().to_string();
                                    } else if let Some(data) = line.strip_prefix("data:") {
                                        let payload = data.trim();
                                        if cur_event == "update" || payload.contains("\"update\"") {
                                            if let Ok(info) = check_update().await {
                                                if info.has_update {
                                                    let _ = app.emit("update-available", &info);
                                                    let body = if info.push_message.trim().is_empty() {
                                                        "点击回主窗口一键更新"
                                                    } else {
                                                        info.push_message.as_str()
                                                    };
                                                    crate::desktop::notify_background_event(
                                                        &app,
                                                        "✨",
                                                        &format!("新版本 v{} 已送达", info.latest_version),
                                                        body,
                                                        "happy",
                                                    );
                                                }
                                            }
                                        } else if cur_event == "mailbox" || cur_event == "friend" {
                                            let _ = app.emit("relay-wakeup", payload.to_string());
                                        }
                                        cur_event.clear();
                                    } else if line.is_empty() {
                                        cur_event.clear();
                                    }
                                }
                            }
                            _ => break,
                        }
                    }
                }
                _ => {}
            }

            tokio::time::sleep(Duration::from_secs(backoff_sec)).await;
            backoff_sec = (backoff_sec * 2).min(90);
        }
    });
}

pub async fn download_and_install(
    app: &AppHandle,
    engine: &EmbeddedLlmManager,
) -> Result<(), String> {
    let info = check_update().await?;
    if !info.has_update {
        return Err("当前已是最新版本".to_string());
    }
    let clean_ver = info.latest_version.trim().trim_start_matches('v');
    if clean_ver.is_empty()
        || clean_ver.len() > 16
        || !clean_ver.chars().all(|c| c.is_ascii_digit() || c == '.')
    {
        return Err("更新清单版本号格式非法，已安全拦截".to_string());
    }
    let expected_sha = info.sha256.trim();
    if expected_sha.len() != 64 || !expected_sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("更新清单缺少有效的 64 位 SHA-256 校验值，已拒绝下载".to_string());
    }

    let _ = app.emit(
        "update-progress",
        UpdateProgress {
            downloaded: 0,
            total: info.size,
            percent: 0.0,
            stage: "正在连接更新节点...".to_string(),
        },
    );

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())?;

    let mut resp = client
        .get(&info.url)
        .send()
        .await
        .map_err(|e| format!("下载更新包失败: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("下载返回 HTTP {}", resp.status()));
    }

    let total = resp.content_length().unwrap_or(info.size);
    let out_path: PathBuf = std::env::temp_dir().join(format!(
        "liubendou_update_{}_{}.exe",
        info.channel, clean_ver
    ));
    let mut file =
        std::fs::File::create(&out_path).map_err(|e| format!("无法创建临时更新文件: {}", e))?;

    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_emit = std::time::Instant::now();

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("下载中断: {}", e))?
    {
        file.write_all(&chunk)
            .map_err(|e| format!("写入失败: {}", e))?;
        hasher.update(&chunk);
        downloaded += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(120) || (total > 0 && downloaded >= total) {
            let pct = if total > 0 {
                ((downloaded as f64 / total as f64) * 100.0).min(100.0)
            } else {
                0.0
            };
            let _ = app.emit(
                "update-progress",
                UpdateProgress {
                    downloaded,
                    total,
                    percent: pct,
                    stage: format!("正在下载 v{} 更新包（{:.0}%）...", info.latest_version, pct),
                },
            );
            last_emit = std::time::Instant::now();
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);

    let _ = app.emit(
        "update-progress",
        UpdateProgress {
            downloaded,
            total,
            percent: 100.0,
            stage: "正在进行 SHA-256 安全校验...".to_string(),
        },
    );

    let digest = hasher.finalize_hex();
    if !digest.eq_ignore_ascii_case(expected_sha) {
        let _ = std::fs::remove_file(&out_path);
        return Err("更新包 SHA-256 校验未通过，已自动拦截删除".to_string());
    }

    engine.stop();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;

        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(
                hwnd: *mut std::ffi::c_void,
                lp_operation: *const u16,
                lp_file: *const u16,
                lp_parameters: *const u16,
                lp_directory: *const u16,
                n_show_cmd: i32,
            ) -> isize;
        }

        const SW_SHOWNORMAL: i32 = 1;
        let verb: Vec<u16> = "open\0".encode_utf16().collect();
        let file_w: Vec<u16> = out_path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let rc = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                file_w.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if rc <= 32 {
            return Err(format!("启动安装程序失败（ShellExecuteW={}）", rc));
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = out_path;
        return Err("当前为非 Windows 预览环境，已下载并校验更新包。".to_string());
    }

    app.exit(0);
    Ok(())
}
