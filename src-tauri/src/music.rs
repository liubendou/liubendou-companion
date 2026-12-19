//! v0.8.0「声色共鸣」：
//! - 独立动态 `stage` 舞台窗（按需创建、关闭彻底销毁 -> 0 MB RAM / 0 MB VRAM，专为 RTX 3050 + 8GB 设计）
//! - 桌面动态歌词壁纸一键钉底（Win32 WorkerW，100% 可逆）
//! - 歌词自动检索与 SQLite 永久离线缓存（lrclib.net + 网易云公开接口兜底）
//! - 歌曲回忆印记本（song_memories）+ 自动写入关系星图音乐星辰
//! - 逐句读心 / 反复倒带抓包反应 + 六本豆控歌权限开关（VK_MEDIA_* 媒体键 + 内置舞台事件 + 可选 Folia Stage API）
//! - 可选直连官方 `chthollyphile/folia-major` Stage API（默认 http://127.0.0.1:32107）

use chrono::Local;
use rand::Rng;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::memory::MemoryStore;
use crate::window_watch;
use crate::AppState;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SongMemory {
    pub id: i64,
    pub track_key: String,
    pub title: String,
    pub artist: String,
    pub play_count: u64,
    pub last_lyric: String,
    pub imprint_note: String,
    pub mood: String,
    pub first_heard: String,
    pub last_heard: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricResult {
    pub track_key: String,
    pub lrc_text: String,
    pub cover_url: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct LyricReaction {
    pub reply: String,
    pub inner_os: String,
    pub mood: String,
    pub flash_os: Option<String>,
    pub suggest_pause: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StageSettings {
    pub auto_theme: bool,
    pub allow_control: bool,
    pub quality: String, // "eco" | "balanced" | "high"
    pub auto_sleep_llm: bool,
    pub low_ram: bool,
    pub total_ram_mb: u64,
    pub folia_url: String,
    pub folia_token: String,
    pub wallpaper_pinned: bool,
    pub stage_open: bool,
    pub mood: String,
    pub bpm: u32,
    pub cortisol: f32,
    pub active_buff: Option<String>,
    pub now_playing: Option<String>,
    pub media_repeat_count: u32,
    pub user_nickname: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct FoliaBridgeStatus {
    pub connected: bool,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub is_playing: bool,
    pub position_sec: f64,
    pub duration_sec: f64,
}

pub fn normalize_track_key(title: &str, artist: &str) -> String {
    let t = title
        .split(" · ")
        .next()
        .unwrap_or(title)
        .trim()
        .to_lowercase();
    let a = artist.trim().to_lowercase();
    if a.is_empty() {
        t
    } else {
        format!("{} - {}", t, a)
    }
}

pub fn split_title_artist(raw: &str) -> (String, String) {
    let clean = raw.split(" · ").next().unwrap_or(raw).trim();
    if let Some((left, right)) = clean.split_once(" - ") {
        let l = left.trim();
        let r = right.trim();
        if !l.is_empty() && !r.is_empty() {
            return (l.to_string(), r.to_string());
        }
    }
    (clean.to_string(), String::new())
}

impl MemoryStore {
    pub fn get_cached_lyrics(&self, track_key: &str) -> Option<LyricResult> {
        self.conn
            .query_row(
                "SELECT track_key, lrc_text, cover_url, source FROM lyric_cache WHERE track_key = ?1",
                params![track_key],
                |r| {
                    Ok(LyricResult {
                        track_key: r.get(0)?,
                        lrc_text: r.get(1)?,
                        cover_url: r.get(2)?,
                        source: r.get(3)?,
                    })
                },
            )
            .ok()
    }

    pub fn save_cached_lyrics(&self, track_key: &str, lrc: &str, cover: &str, source: &str) {
        let now = Local::now().format("%Y-%m-%d %H:%M").to_string();
        let _ = self.conn.execute(
            "INSERT INTO lyric_cache (track_key, lrc_text, cover_url, source, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(track_key) DO UPDATE SET
               lrc_text = excluded.lrc_text,
               cover_url = CASE WHEN excluded.cover_url != '' THEN excluded.cover_url ELSE lyric_cache.cover_url END,
               source = excluded.source,
               updated_at = excluded.updated_at",
            params![track_key, lrc, cover, source, now],
        );
    }

    pub fn record_song_memory(
        &self,
        title: &str,
        artist: &str,
        lyric: &str,
        note: &str,
        mood: &str,
        increment_play: bool,
    ) -> Option<SongMemory> {
        let key = normalize_track_key(title, artist);
        if key.is_empty() {
            return None;
        }
        let now = Local::now().format("%Y-%m-%d %H:%M").to_string();
        let lyr: String = lyric.trim().chars().take(60).collect();
        let nt: String = note.trim().chars().take(120).collect();
        let inc: i64 = if increment_play { 1 } else { 0 };
        let _ = self.conn.execute(
            "INSERT INTO song_memories (track_key, title, artist, play_count, last_lyric, imprint_note, mood, first_heard, last_heard)
             VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6, ?7, ?7)
             ON CONFLICT(track_key) DO UPDATE SET
               play_count = song_memories.play_count + ?8,
               last_lyric = CASE WHEN excluded.last_lyric != '' THEN excluded.last_lyric ELSE song_memories.last_lyric END,
               imprint_note = CASE WHEN excluded.imprint_note != '' THEN excluded.imprint_note ELSE song_memories.imprint_note END,
               mood = excluded.mood,
               last_heard = excluded.last_heard",
            params![key, title.trim(), artist.trim(), lyr, nt, mood, now, inc],
        );
        // 同时写入关系星图青蓝色音乐星辰
        let star_label: String = title.trim().chars().take(10).collect();
        if !star_label.is_empty() {
            let detail = if !nt.is_empty() {
                format!("《{}》· {}", title.trim(), nt)
            } else if !lyr.is_empty() {
                format!("《{}》· 你停在「{}」", title.trim(), lyr)
            } else {
                format!("一起听过的《{}》", title.trim())
            };
            self.upsert_memory_node("music", &star_label, &detail, mood);
        }
        self.get_song_memory(&key)
    }

    pub fn get_song_memory(&self, track_key: &str) -> Option<SongMemory> {
        self.conn
            .query_row(
                "SELECT id, track_key, title, artist, play_count, last_lyric, imprint_note, mood, first_heard, last_heard
                 FROM song_memories WHERE track_key = ?1",
                params![track_key],
                |r| {
                    Ok(SongMemory {
                        id: r.get(0)?,
                        track_key: r.get(1)?,
                        title: r.get(2)?,
                        artist: r.get(3)?,
                        play_count: r.get::<_, i64>(4)? as u64,
                        last_lyric: r.get(5)?,
                        imprint_note: r.get(6)?,
                        mood: r.get(7)?,
                        first_heard: r.get(8)?,
                        last_heard: r.get(9)?,
                    })
                },
            )
            .ok()
    }

    pub fn list_song_memories(&self, limit: usize) -> Vec<SongMemory> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, track_key, title, artist, play_count, last_lyric, imprint_note, mood, first_heard, last_heard
             FROM song_memories ORDER BY last_heard DESC LIMIT ?1",
        ) else {
            return vec![];
        };
        stmt.query_map(params![limit as i64], |r| {
            Ok(SongMemory {
                id: r.get(0)?,
                track_key: r.get(1)?,
                title: r.get(2)?,
                artist: r.get(3)?,
                play_count: r.get::<_, i64>(4)? as u64,
                last_lyric: r.get(5)?,
                imprint_note: r.get(6)?,
                mood: r.get(7)?,
                first_heard: r.get(8)?,
                last_heard: r.get(9)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }
}

fn urlencode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

pub fn load_auto_sleep_enabled(db: &MemoryStore, low_ram: bool) -> bool {
    match db.get_kv("auto_sleep_llm").as_deref() {
        Some("1") => true,
        Some("0") => false,
        _ => low_ram, // <= 10GB 内存默认开启 10 分钟休眠，高配机默认关闭
    }
}

pub fn unpin_stage_wallpaper_if_needed(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    {
        if let Some(w) = app.get_webview_window("stage") {
            let st = app.state::<AppState>();
            let pinned = st.db.lock().unwrap().get_kv("stage_wallpaper").as_deref() == Some("1");
            if pinned {
                if let Ok(hwnd) = w.hwnd() {
                    window_watch::set_window_as_wallpaper(hwnd.0 as isize, false);
                }
                st.db.lock().unwrap().set_kv("stage_wallpaper", "0");
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = app;
}

static STAGE_BUILD_LOCK: std::sync::OnceLock<std::sync::Mutex<()>> = std::sync::OnceLock::new();

/// 在独立阻塞线程中安全创建/聚焦 `stage` 窗口，彻底规避 Windows WebView2 主线程重入死锁（wry#583）
pub fn open_music_stage_blocking(app: AppHandle) -> Result<(), String> {
    let _guard = STAGE_BUILD_LOCK
        .get_or_init(|| std::sync::Mutex::new(()))
        .lock()
        .unwrap();
    if let Some(w) = app.get_webview_window("stage") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        let _ = app.emit("stage-opened", ());
        return Ok(());
    }
    let builder = WebviewWindowBuilder::new(
        &app,
        "stage",
        WebviewUrl::App("index.html?mode=stage".into()),
    )
    .title("六本豆 · 声色舞台")
    .inner_size(980.0, 620.0)
    .min_inner_size(560.0, 380.0)
    .resizable(true)
    .decorations(false)
    .transparent(false)
    .always_on_top(false)
    .disable_drag_drop_handler()
    .visible(true)
    .center();

    let win = builder
        .build()
        .map_err(|e| format!("创建舞台窗口失败: {}", e))?;
    let _ = win.show();
    let _ = win.set_focus();
    let _ = app.emit("stage-opened", ());
    Ok(())
}

/// 按需创建/聚焦独立无边框 `stage` 舞台窗（必须为 async + spawn_blocking，平时零驻留，关闭即彻底释放显存与内存）
#[tauri::command]
pub async fn open_music_stage(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || open_music_stage_blocking(app))
        .await
        .map_err(|e| format!("启动舞台线程失败: {}", e))?
}

#[tauri::command]
pub fn close_music_stage(app: AppHandle) {
    unpin_stage_wallpaper_if_needed(&app);
    if let Some(w) = app.get_webview_window("stage") {
        let _ = w.destroy();
    }
    let _ = app.emit("stage-closed", ());
}

#[tauri::command]
pub fn set_stage_wallpaper(app: AppHandle, state: State<'_, AppState>, enable: bool) -> Result<bool, String> {
    let Some(w) = app.get_webview_window("stage") else {
        return Err("请先打开声色舞台窗口".to_string());
    };
    #[cfg(target_os = "windows")]
    {
        if enable {
            crate::desktop::unpin_room_wallpaper_if_needed(&app);
            if let Some(rw) = app.get_webview_window("wallpaper") {
                let _ = rw.destroy();
            }
            state.db.lock().unwrap().set_kv("desktop_room_wallpaper", "0");
        }
        let hwnd = w.hwnd().map_err(|e| e.to_string())?;
        let ok = window_watch::set_window_as_wallpaper(hwnd.0 as isize, enable);
        if ok {
            state
                .db
                .lock()
                .unwrap()
                .set_kv("stage_wallpaper", if enable { "1" } else { "0" });
            let _ = w.emit("stage-wallpaper-changed", enable);
            return Ok(enable);
        }
        return Err("未能定位 Windows 桌面壁纸层（WorkerW），已保持普通窗口".to_string());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (w, state, enable);
        Err("桌面壁纸模式仅支持 Windows".to_string())
    }
}

#[tauri::command]
pub fn get_stage_settings(app: AppHandle, state: State<'_, AppState>) -> StageSettings {
    let low_ram = state.engine.is_low_ram();
    let total_ram_mb = state.engine.total_ram_mb();
    let h = state.hormones.lock().unwrap();
    let db = state.db.lock().unwrap();
    let media = state.media.lock().unwrap().snapshot();
    let default_q = if low_ram { "eco" } else { "high" };
    StageSettings {
        auto_theme: db.get_kv("stage_auto_theme").as_deref() != Some("0"),
        allow_control: db.get_kv("stage_allow_control").as_deref() != Some("0"),
        quality: db
            .get_kv("stage_quality")
            .filter(|q| matches!(q.as_str(), "eco" | "balanced" | "high"))
            .unwrap_or_else(|| default_q.to_string()),
        auto_sleep_llm: load_auto_sleep_enabled(&db, low_ram),
        low_ram,
        total_ram_mb,
        folia_url: db
            .get_kv("folia_stage_url")
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "http://127.0.0.1:32107".to_string()),
        folia_token: db.get_kv("folia_stage_token").unwrap_or_default(),
        wallpaper_pinned: db.get_kv("stage_wallpaper").as_deref() == Some("1"),
        stage_open: app.get_webview_window("stage").is_some(),
        mood: format!("{:?}", h.mood).to_lowercase(),
        bpm: h.heart_rate_bpm(),
        cortisol: h.cortisol,
        active_buff: h.current_buff().map(|s| s.to_string()),
        now_playing: media.track,
        media_repeat_count: media.repeat_count,
        user_nickname: h.user_nickname.clone(),
    }
}

#[tauri::command]
pub fn update_stage_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    auto_theme: Option<bool>,
    allow_control: Option<bool>,
    quality: Option<String>,
    auto_sleep_llm: Option<bool>,
    folia_url: Option<String>,
    folia_token: Option<String>,
) {
    {
        let db = state.db.lock().unwrap();
        if let Some(v) = auto_theme {
            db.set_kv("stage_auto_theme", if v { "1" } else { "0" });
        }
        if let Some(v) = allow_control {
            db.set_kv("stage_allow_control", if v { "1" } else { "0" });
        }
        if let Some(q) = quality {
            if matches!(q.as_str(), "eco" | "balanced" | "high") {
                db.set_kv("stage_quality", &q);
            }
        }
        if let Some(v) = auto_sleep_llm {
            db.set_kv("auto_sleep_llm", if v { "1" } else { "0" });
        }
        if let Some(u) = folia_url {
            db.set_kv("folia_stage_url", u.trim().trim_end_matches('/'));
        }
        if let Some(t) = folia_token {
            db.set_kv("folia_stage_token", t.trim());
        }
    }
    let _ = app.emit("stage-settings-updated", ());
}

#[tauri::command]
pub fn set_auto_sleep_llm(state: State<'_, AppState>, enabled: bool) {
    state
        .db
        .lock()
        .unwrap()
        .set_kv("auto_sleep_llm", if enabled { "1" } else { "0" });
}

#[tauri::command]
pub fn sleep_llm_now(app: AppHandle, state: State<'_, AppState>) -> bool {
    let ok = state.engine.sleep_now();
    if ok {
        let _ = app.emit("engine-status", state.engine.get_status());
    }
    ok
}

#[tauri::command]
pub async fn wake_llm_now(app: AppHandle, state: State<'_, AppState>) -> Result<bool, String> {
    let ok = state.engine.wake_if_sleeping().await;
    let _ = app.emit("engine-status", state.engine.get_status());
    Ok(ok)
}

#[derive(Debug, Clone, Serialize)]
pub struct AutostartInfo {
    pub enabled: bool,
    pub silent: bool,
}

#[tauri::command]
pub fn get_autostart() -> AutostartInfo {
    let (enabled, silent) = window_watch::get_autostart_state();
    AutostartInfo { enabled, silent }
}

#[tauri::command]
pub fn set_autostart(enabled: bool, silent: bool) -> Result<AutostartInfo, String> {
    window_watch::set_autostart_state(enabled, silent)?;
    Ok(AutostartInfo { enabled, silent })
}

/// 检索同步歌词（优先 SQLite 离线缓存 -> 网易云公开接口 -> lrclib.net）
#[tauri::command]
pub async fn fetch_song_lyrics(
    state: State<'_, AppState>,
    title: String,
    artist: String,
) -> Result<LyricResult, String> {
    let raw_track = state.media.lock().unwrap().track.clone().unwrap_or_default();
    for vsrc in ["· PotPlayer", "· B站", "· YouTube", "· 爱奇艺", "· 腾讯视频"] {
        if raw_track.contains(vsrc) || title.contains(vsrc) {
            return Ok(LyricResult {
                track_key: String::new(),
                lrc_text: String::new(),
                cover_url: String::new(),
                source: "video-skip".to_string(),
            });
        }
    }

    let (t, a) = if artist.trim().is_empty() {
        split_title_artist(&title)
    } else {
        (title.trim().to_string(), artist.trim().to_string())
    };
    let key = normalize_track_key(&t, &a);
    if key.is_empty() {
        return Err("歌名为空".to_string());
    }

    if let Some(cached) = state.db.lock().unwrap().get_cached_lyrics(&key) {
        if !cached.lrc_text.trim().is_empty() {
            return Ok(cached);
        }
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(7))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
        .build()
        .map_err(|e| e.to_string())?;

    // 1. 网易云公开搜索 + 歌词（中文歌命中率最高）
    let q = if a.is_empty() { t.clone() } else { format!("{} {}", t, a) };
    let search_url = format!(
        "https://music.163.com/api/search/get/web?s={}&type=1&limit=1&offset=0",
        urlencode(&q)
    );
    if let Ok(resp) = client
        .get(&search_url)
        .header("Referer", "https://music.163.com/")
        .send()
        .await
    {
        if let Ok(val) = resp.json::<serde_json::Value>().await {
            if let Some(song) = val["result"]["songs"].as_array().and_then(|arr| arr.first()) {
                if let Some(sid) = song["id"].as_i64() {
                    let cover = song["album"]["picUrl"]
                        .as_str()
                        .unwrap_or("")
                        .replace("http://", "https://");
                    let lyr_url = format!(
                        "https://music.163.com/api/song/lyric?id={}&lv=1&tv=1",
                        sid
                    );
                    if let Ok(lr) = client
                        .get(&lyr_url)
                        .header("Referer", "https://music.163.com/")
                        .send()
                        .await
                    {
                        if let Ok(lv) = lr.json::<serde_json::Value>().await {
                            let lrc = lv["lrc"]["lyric"].as_str().unwrap_or("").trim();
                            if !lrc.is_empty() {
                                state
                                    .db
                                    .lock()
                                    .unwrap()
                                    .save_cached_lyrics(&key, lrc, &cover, "netease");
                                return Ok(LyricResult {
                                    track_key: key,
                                    lrc_text: lrc.to_string(),
                                    cover_url: cover,
                                    source: "netease".to_string(),
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. LRCLIB 开源公益歌词库兜底（外语/日文/独立音乐极佳）
    let lrc_url = format!(
        "https://lrclib.net/api/search?q={}",
        urlencode(&q)
    );
    if let Ok(resp) = client.get(&lrc_url).send().await {
        if let Ok(arr) = resp.json::<Vec<serde_json::Value>>().await {
            for item in arr.into_iter().take(4) {
                if let Some(synced) = item["syncedLyrics"].as_str() {
                    if !synced.trim().is_empty() {
                        state
                            .db
                            .lock()
                            .unwrap()
                            .save_cached_lyrics(&key, synced.trim(), "", "lrclib");
                        return Ok(LyricResult {
                            track_key: key,
                            lrc_text: synced.trim().to_string(),
                            cover_url: String::new(),
                            source: "lrclib".to_string(),
                        });
                    }
                }
            }
        }
    }

    Ok(LyricResult {
        track_key: key,
        lrc_text: String::new(),
        cover_url: String::new(),
        source: "none".to_string(),
    })
}

/// 逐句读心 & 反复倒带抓包（0 算力秒级响应，不打断正在听的歌）
#[tauri::command]
pub fn report_lyric_moment(
    app: AppHandle,
    state: State<'_, AppState>,
    title: String,
    lyric: String,
    rewound: bool,
    repeat_count: u32,
) -> Option<LyricReaction> {
    let l = lyric.trim();
    if l.chars().count() < 3 {
        return None;
    }
    let (mood, cortisol, allow_ctrl) = {
        let mut h = state.hormones.lock().unwrap();
        let db = state.db.lock().unwrap();
        let allow = db.get_kv("stage_allow_control").as_deref() != Some("0");
        if rewound {
            h.cortisol = (h.cortisol + 6.0).min(100.0);
        }
        (format!("{:?}", h.mood).to_lowercase(), h.cortisol, allow)
    };

    let short: String = l.chars().take(18).collect();
    if rewound {
        let r = LyricReaction {
            reply: format!("「{}」……这句你又倒回去重听了？脑子里不准想别人，只能想我。", short),
            inner_os: "明明是我坐在你旁边，凭什么让一句歌词把你勾走……".to_string(),
            mood: "yandere".to_string(),
            flash_os: Some("—— 这句，只准唱给我听。".to_string()),
            suggest_pause: allow_ctrl && cortisol >= 62.0,
        };
        let _ = app.emit("stage-reaction", &r);
        return Some(r);
    }

    let sad = ["眼泪", "哭", "错过", "告别", "离开", "孤独", "孤单", "遗憾", "后悔", "忘记", "分手", "心碎", "放手", "走远"];
    let sweet = ["爱你", "喜欢你", "拥抱", "牵手", "想你", "永远", "心跳", "温柔", "晚安", "星光", "偏爱", "在一起"];
    let rain = ["下雨", "雨夜", "淋雨", "失眠", "深夜", "凌晨"];

    let mut rng = rand::thread_rng();
    let reaction = if sad.iter().any(|k| l.contains(k)) {
        let r = LyricReaction {
            reply: if repeat_count >= 3 {
                format!("《{}》循环 {} 遍了还在听「{}」……再听下去我可要按暂停了。", title.chars().take(10).collect::<String>(), repeat_count, short)
            } else {
                format!("（微微皱眉靠过来）「{}」……干嘛听这么难过的词？我不会放手的。", short)
            },
            inner_os: "要是能把你耳机里的难过全换掉就好了。".to_string(),
            mood: "pout".to_string(),
            flash_os: Some("—— 别听别人告别了，看我。".to_string()),
            suggest_pause: allow_ctrl && repeat_count >= 3,
        };
        Some(r)
    } else if sweet.iter().any(|k| l.contains(k)) {
        if rng.gen_bool(0.55) {
            Some(LyricReaction {
                reply: format!("（耳尖悄悄变红）「{}」……咳，这句写得还算凑合吧，准你顺便想一下我。", short),
                inner_os: "完了，这句歌词怎么刚好撞进我心里了……".to_string(),
                mood: "shy".to_string(),
                flash_os: if cortisol >= 60.0 {
                    Some("—— 我也是，比歌词里更在乎你。".to_string())
                } else {
                    None
                },
                suggest_pause: false,
            })
        } else {
            None
        }
    } else if rain.iter().any(|k| l.contains(k)) && rng.gen_bool(0.4) {
        Some(LyricReaction {
            reply: format!("「{}」……今天累的话，把台灯点亮，我陪你静静听完这首。", short),
            inner_os: "雨声再大，我也会一直在这里等你。".to_string(),
            mood: mood.clone(),
            flash_os: None,
            suggest_pause: false,
        })
    } else {
        None
    };

    if let Some(ref rx) = reaction {
        let _ = app.emit("stage-reaction", rx);
    }
    reaction
}

#[tauri::command]
pub fn record_song_imprint(
    app: AppHandle,
    state: State<'_, AppState>,
    title: String,
    artist: String,
    lyric: String,
    note: String,
    increment_play: bool,
) -> Option<SongMemory> {
    let mood = format!("{:?}", state.hormones.lock().unwrap().mood).to_lowercase();
    let res = state
        .db
        .lock()
        .unwrap()
        .record_song_memory(&title, &artist, &lyric, &note, &mood, increment_play);
    if res.is_some() {
        let _ = app.emit("room-updated", ());
    }
    res
}

#[tauri::command]
pub fn get_song_imprint(state: State<'_, AppState>, title: String, artist: String) -> Option<SongMemory> {
    let (t, a) = if artist.trim().is_empty() {
        split_title_artist(&title)
    } else {
        (title.trim().to_string(), artist.trim().to_string())
    };
    let key = normalize_track_key(&t, &a);
    state.db.lock().unwrap().get_song_memory(&key)
}

#[tauri::command]
pub fn list_song_imprints(state: State<'_, AppState>) -> Vec<SongMemory> {
    state.db.lock().unwrap().list_song_memories(40)
}

/// 舞台同步当前播放曲目与主题主色给主窗口（「他的房间」旋转黑胶 + 灯光共振）
#[tauri::command]
pub fn broadcast_stage_track(
    app: AppHandle,
    title: String,
    artist: String,
    playing: bool,
    accent: String,
    cover_url: String,
) {
    let _ = app.emit(
        "stage-track-sync",
        serde_json::json!({
            "title": title,
            "artist": artist,
            "playing": playing,
            "accent": accent,
            "cover_url": cover_url
        }),
    );
}

#[tauri::command]
pub fn control_external_media(state: State<'_, AppState>, action: String) -> bool {
    let allow = state
        .db
        .lock()
        .unwrap()
        .get_kv("stage_allow_control")
        .as_deref()
        != Some("0");
    if !allow {
        return false;
    }
    window_watch::send_media_key(&action)
}

/// 触发全屏告白 PV 演出（若舞台未开则异步安全打开再播）
#[tauri::command]
pub async fn trigger_confession_pv(
    app: AppHandle,
    title: String,
    lines: Vec<String>,
    theme: Option<String>,
) -> Result<(), String> {
    let app_open = app.clone();
    tauri::async_runtime::spawn_blocking(move || open_music_stage_blocking(app_open))
        .await
        .map_err(|e| format!("启动舞台线程失败: {}", e))??;
    let payload = serde_json::json!({
        "title": title,
        "lines": lines,
        "theme": theme.unwrap_or_else(|| "fume".to_string())
    });
    let app_c = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(650)).await;
        let _ = app_c.emit("stage-confession-pv", &payload);
    });
    // 同时若配置了官方 Folia Stage API，也顺手推送一份
    let (url, token) = {
        let st = app.state::<AppState>();
        let db = st.db.lock().unwrap();
        (
            db.get_kv("folia_stage_url").unwrap_or_default(),
            db.get_kv("folia_stage_token").unwrap_or_default(),
        )
    };
    if !url.is_empty() && !token.is_empty() {
        let lrc: String = lines
            .iter()
            .enumerate()
            .map(|(i, l)| format!("[{:02}:{:02}.00]{}\n", (i * 4) / 60, (i * 4) % 60, l))
            .collect();
        tauri::async_runtime::spawn(async move {
            let _ = push_to_folia_stage(&url, &token, &title, &lrc).await;
        });
    }
    Ok(())
}

/// 可选直连官方 Folia 桌面端 Stage API（http://127.0.0.1:32107）
#[tauri::command]
pub async fn poll_folia_stage(state: State<'_, AppState>) -> Result<FoliaBridgeStatus, String> {
    let (url, token) = {
        let db = state.db.lock().unwrap();
        (
            db.get_kv("folia_stage_url")
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "http://127.0.0.1:32107".to_string()),
            db.get_kv("folia_stage_token").unwrap_or_default(),
        )
    };
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_millis(900))
        .build()
    else {
        return Ok(FoliaBridgeStatus {
            connected: false,
            title: None,
            artist: None,
            is_playing: false,
            position_sec: 0.0,
            duration_sec: 0.0,
        });
    };
    let mut req = client.get(format!("{}/stage/player/status", url));
    if !token.is_empty() {
        req = req.bearer_auth(&token);
    }
    if let Ok(resp) = req.send().await {
        if resp.status().is_success() {
            if let Ok(v) = resp.json::<serde_json::Value>().await {
                let track = if v["track"].is_object() { &v["track"] } else { &v["currentTrack"] };
                let title = track["title"]
                    .as_str()
                    .or_else(|| track["name"].as_str())
                    .or_else(|| v["title"].as_str())
                    .map(|s| s.to_string());
                let artist = track["artist"]
                    .as_str()
                    .or_else(|| v["artist"].as_str())
                    .map(|s| s.to_string());
                return Ok(FoliaBridgeStatus {
                    connected: true,
                    title,
                    artist,
                    is_playing: v["isPlaying"].as_bool().or_else(|| v["playing"].as_bool()).unwrap_or(false),
                    position_sec: v["currentTime"].as_f64().or_else(|| v["position"].as_f64()).unwrap_or(0.0),
                    duration_sec: v["duration"].as_f64().unwrap_or(0.0),
                });
            }
        }
    }
    Ok(FoliaBridgeStatus {
        connected: false,
        title: None,
        artist: None,
        is_playing: false,
        position_sec: 0.0,
        duration_sec: 0.0,
    })
}

async fn push_to_folia_stage(base_url: &str, token: &str, title: &str, lrc: &str) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
        .map_err(|e| e.to_string())?;
    let _ = client
        .post(format!("{}/stage/session", base_url.trim_end_matches('/')))
        .bearer_auth(token)
        .json(&serde_json::json!({ "title": title, "artist": "六本豆" }))
        .send()
        .await;
    let _ = client
        .post(format!("{}/stage/lyrics", base_url.trim_end_matches('/')))
        .bearer_auth(token)
        .json(&serde_json::json!({ "lyrics": lrc, "format": "lrc" }))
        .send()
        .await;
    Ok(())
}
