//! v0.7.0 时空革命：零知识端到端加密（E2E）中继客户端
//! - 手机免装 App「口袋传呼机」（PWA）：手机与本机电脑用 ChaCha20-Poly1305 互通，服务端只存密文
//! - 「双机同魂」跨电脑记忆合并：两台 Windows 输入同一私人口令，幂等合并聊天/梦境/星图/胶囊/激素
//! - 「好友 10 秒串门」（可选开关）：互换 8 位串门码互寄调皮明信片，零聊天隐私泄露

use chrono::{Local, Timelike, Utc};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

use crate::crypto::{self, from_hex, open_b64, seal_b64, to_hex};
use crate::llm;
use crate::memory::MemoryStore;
use crate::memory_v7::SyncBundle;
use crate::AppState;

pub const RELAY_API_BASE: &str = match option_env!("LIUBENDOU_RELAY_API_BASE") {
    Some(v) => v,
    None => "",
};
pub const PAGER_WEB_URL: &str = match option_env!("LIUBENDOU_PAGER_WEB_URL") {
    Some(v) => v,
    None => "",
};
const NIGHT_PACT_KV_KEY: &str = "shared_night_pact_v1";
const HEARTBEAT_GUARD_KV_KEY: &str = "heartbeat_push_guard_v1";
const PAGER_CMD_COOLDOWN_SEC: u64 = 10;
const HEARTBEAT_MIN_BPM: u32 = 115;
const HEARTBEAT_COOLDOWN_SEC: i64 = 30 * 60;
const HEARTBEAT_DAILY_MAX: u32 = 3;

static LAST_PAGER_CMD_AT: OnceLock<Mutex<Option<Instant>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize)]
pub struct SyncStatus {
    pub paired: bool,
    pub mailbox_short: String,
    pub pager_url: String,
    pub friend_code: String,
    pub friend_visit_enabled: bool,
    pub last_sync_at: Option<String>,
    pub unread_postcards: usize,
    pub relay_reachable: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct SyncResult {
    pub merged_count: usize,
    pub from_other_device: bool,
    pub synced_at: String,
}

#[derive(Debug, Deserialize)]
struct SyncGetResp {
    exists: bool,
    #[serde(default)]
    blob: String,
}

#[derive(Debug, Deserialize)]
struct PagerItem {
    id: i64,
    direction: String, // "phone" | "pc"
    cipher: String,
}

#[derive(Debug, Deserialize)]
struct PagerListResp {
    items: Vec<PagerItem>,
}

#[derive(Debug, Serialize, Deserialize)]
struct PagerPlain {
    role: String, // "user" | "assistant"
    #[serde(default)]
    text: String,
    #[serde(default)]
    inner_os: String,
    #[serde(default)]
    mood: String,
    #[serde(default)]
    ts: String,
    #[serde(default)]
    kind: String, // "" | "chat" | "cmd" | "heartbeat" | "status_snap"
    #[serde(default)]
    payload: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
struct FriendInboxResp {
    items: Vec<RemotePostcard>,
}

#[derive(Debug, Deserialize)]
struct RemotePostcard {
    id: i64,
    from_name: String,
    message: String,
    #[serde(default = "default_mood")]
    mood: String,
    #[serde(default)]
    ts: i64,
    #[serde(default)]
    card_kind: String,
    #[serde(default)]
    stamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct NightPactState {
    #[serde(default)]
    night_key: String,
    #[serde(default)]
    deadline_ts: i64,
    #[serde(default)]
    extends: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct HeartbeatPushGuard {
    #[serde(default)]
    date: String,
    #[serde(default)]
    count: u32,
    #[serde(default)]
    last_push_ts: i64,
}

fn default_mood() -> String {
    "happy".to_string()
}

pub fn sse_channel_for_mailbox(mb: &str) -> String {
    let digest = crypto::sha256(format!("lbd-sse-chan-v2:{}", mb).as_bytes());
    to_hex(&digest)[..32].to_string()
}

fn normalize_card_kind(raw: Option<&str>) -> &'static str {
    match raw.map(|s| s.trim()).unwrap_or("") {
        "snack_bomb" => "snack_bomb",
        "jealous_stamp" => "jealous_stamp",
        "night_owl_badge" => "night_owl_badge",
        _ => "note",
    }
}

fn is_allowed_pager_cmd(cmd: &str) -> bool {
    matches!(
        cmd,
        "knock_glass"
            | "tuck_in"
            | "toss_ball"
            | "check_in"
            | "calm_heartbeat"
            | "night_pact_25m"
            | "portal_ack"
            | "portal_return"
    )
}

fn current_night_key() -> String {
    let now = Local::now();
    if now.hour() < 6 {
        (now - chrono::Duration::days(1))
            .format("%Y-%m-%d")
            .to_string()
    } else {
        now.format("%Y-%m-%d").to_string()
    }
}

pub fn load_credentials(db: &MemoryStore) -> Option<(String, [u8; 32])> {
    let mb = db.get_kv("relay_mailbox_id")?;
    let kh = db.get_kv("relay_key_hex")?;
    let bytes = from_hex(&kh)?;
    if mb.len() < 16 || bytes.len() != 32 {
        return None;
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&bytes);
    Some((mb, key))
}

pub fn save_passphrase(db: &MemoryStore, passphrase: &str) -> Result<String, String> {
    let clean = passphrase.trim();
    if clean.chars().count() < 4 {
        return Err("私人暗号至少需要 4 个字符".to_string());
    }
    let (mb, key) = crypto::derive_soul_credentials(clean);
    db.set_kv("relay_mailbox_id", &mb);
    db.set_kv("relay_key_hex", &to_hex(&key));
    db.set_kv("last_pager_id", "0");
    Ok(mb)
}

pub fn clear_credentials(db: &MemoryStore) {
    db.del_kv("relay_mailbox_id");
    db.del_kv("relay_key_hex");
    db.del_kv("last_sync_at");
}

pub async fn check_relay_health() -> bool {
    if RELAY_API_BASE.is_empty() {
        return false;
    }
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
    else {
        return false;
    };
    client
        .get(format!("{}/health", RELAY_API_BASE))
        .send()
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false)
}

pub fn build_status_snapshot(db: &MemoryStore, relay_reachable: bool) -> SyncStatus {
    let creds = load_credentials(db);
    let mailbox_short = creds
        .as_ref()
        .map(|(mb, _)| format!("{}…{}", &mb[..4], &mb[mb.len().saturating_sub(4)..]))
        .unwrap_or_default();
    SyncStatus {
        paired: creds.is_some(),
        mailbox_short,
        pager_url: PAGER_WEB_URL.to_string(),
        friend_code: db.get_or_create_friend_code(),
        friend_visit_enabled: db.get_kv("friend_visit_enabled").as_deref() == Some("1"),
        last_sync_at: db.get_kv("last_sync_at"),
        unread_postcards: db.count_unread_postcards(),
        relay_reachable,
    }
}

/// 双向端到端同步（先拉取远端密文合并，再回推本地最新密文快照）
pub async fn sync_soul_now(app: &AppHandle) -> Result<SyncResult, String> {
    if RELAY_API_BASE.is_empty() {
        return Err("未配置自建中继服务（编译时设置 LIUBENDOU_RELAY_API_BASE，详见 .env.example）".to_string());
    }
    let (mb, key, device_id) = {
        let st = app.state::<AppState>();
        let db = st.db.lock().unwrap();
        let (mb, key) = load_credentials(&db).ok_or_else(|| "尚未绑定私人暗号".to_string())?;
        let dev = db.get_or_create_device_id();
        (mb, key, dev)
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;

    let mut merged_count = 0usize;
    let mut from_other = false;

    // 1. 拉取远端密文并尝试解密合并
    let get_url = format!("{}/sync/{}", RELAY_API_BASE, mb);
    let resp = client
        .get(&get_url)
        .send()
        .await
        .map_err(|e| format!("无法连接中继节点：{}", e))?;
    if !resp.status().is_success() {
        return Err(format!("中继服务返回 HTTP {}（若尚未推送服务端中继，请先推送）", resp.status()));
    }
    if let Ok(parsed) = resp.json::<SyncGetResp>().await {
        if parsed.exists && !parsed.blob.is_empty() {
            let Some(plain) = open_b64(&key, &parsed.blob) else {
                return Err("远端存档密钥不匹配或密文异常，已中止上传以保护云端存档".to_string());
            };
            let bundle = serde_json::from_slice::<SyncBundle>(&plain)
                .map_err(|_| "远端存档结构解析失败，已中止覆盖".to_string())?;
            let st = app.state::<AppState>();
            let mut h = st.hormones.lock().unwrap();
            let db = st.db.lock().unwrap();
            let (m, other) = db.import_sync_bundle(&bundle, &mut h);
            merged_count = m;
            from_other = other;
        }
    }

    // 2. 打包加密本地合并后的快照并上传
    let blob = {
        let st = app.state::<AppState>();
        let h = st.hormones.lock().unwrap();
        let db = st.db.lock().unwrap();
        let bundle = db.export_sync_bundle(&h);
        let raw = serde_json::to_vec(&bundle).map_err(|e| e.to_string())?;
        seal_b64(&key, &raw)
    };
    let post_resp = client
        .post(&get_url)
        .json(&serde_json::json!({ "device_id": device_id, "blob": blob }))
        .send()
        .await
        .map_err(|e| format!("上传加密快照失败：{}", e))?;
    if !post_resp.status().is_success() {
        return Err(format!("上传失败 HTTP {}", post_resp.status()));
    }

    let now_str = Local::now().format("%m-%d %H:%M:%S").to_string();
    {
        let st = app.state::<AppState>();
        let db = st.db.lock().unwrap();
        db.set_kv("last_sync_at", &now_str);
    }

    if from_other && merged_count > 0 {
        let _ = app.emit("soul-synced", serde_json::json!({ "merged": merged_count, "from_other": true }));
    }
    let _ = app.emit("room-updated", ());

    Ok(SyncResult {
        merged_count,
        from_other_device: from_other,
        synced_at: now_str,
    })
}

pub async fn push_pager_reply_from_pc(app: &AppHandle, text: &str, inner_os: &str, mood: &str) -> Result<(), String> {
    let plain = PagerPlain {
        role: "assistant".to_string(),
        text: text.to_string(),
        inner_os: inner_os.to_string(),
        mood: mood.to_string(),
        ts: Local::now().format("%H:%M").to_string(),
        kind: "chat".to_string(),
        payload: None,
    };
    push_pager_plain_from_pc(app, &plain).await
}

async fn push_pager_plain_from_pc(app: &AppHandle, plain: &PagerPlain) -> Result<(), String> {
    if RELAY_API_BASE.is_empty() {
        return Err("未配置自建中继服务（LIUBENDOU_RELAY_API_BASE）".to_string());
    }
    let (mb, key) = {
        let st = app.state::<AppState>();
        let db = st.db.lock().unwrap();
        load_credentials(&db).ok_or_else(|| "尚未绑定私人暗号".to_string())?
    };
    let cipher = seal_b64(&key, &serde_json::to_vec(plain).unwrap_or_default());
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .post(format!("{}/pager/{}/reply", RELAY_API_BASE, mb))
        .json(&serde_json::json!({ "cipher": cipher }))
        .send()
        .await
        .map_err(|e| format!("发送失败：{}", e))?;
    if !resp.status().is_success() {
        return Err(format!("中继返回 HTTP {}", resp.status()));
    }
    Ok(())
}

/// v0.14.0：通过现有 E2E ChaCha20-Poly1305 通道向手机传呼机发送破壁穿屏指令 `portal_jump`
pub async fn send_portal_jump(
    app: &AppHandle,
    portal_id: &str,
    edge: &str,
    y_ratio: f32,
    vx: f32,
    vy: f32,
    carried_note: Option<&str>,
) -> Result<(), String> {
    let norm_edge = if edge.trim().eq_ignore_ascii_case("left") {
        "left"
    } else {
        "right"
    };
    let plain = PagerPlain {
        role: "assistant".to_string(),
        text: String::new(),
        inner_os: String::new(),
        mood: "happy".to_string(),
        ts: Local::now().format("%H:%M").to_string(),
        kind: "portal_jump".to_string(),
        payload: Some(serde_json::json!({
            "portal_id": portal_id,
            "edge": norm_edge,
            "y_ratio": y_ratio.clamp(0.12, 0.88),
            "vx": vx,
            "vy": vy,
            "carried_note": carried_note.map(|s| s.chars().take(48).collect::<String>()),
            "ts_ms": Utc::now().timestamp_millis(),
        })),
    };
    push_pager_plain_from_pc(app, &plain).await
}

fn handle_incoming_portal_ack(app: &AppHandle, payload: Option<&serde_json::Value>) {
    let portal_id = payload
        .and_then(|v| v.get("portal_id"))
        .and_then(|v| v.as_str());
    let st = app.state::<AppState>();
    st.roamer.on_portal_ack(app, portal_id);
}

fn handle_incoming_portal_return(app: &AppHandle, payload: Option<&serde_json::Value>) {
    let edge = payload
        .and_then(|v| v.get("edge"))
        .and_then(|v| v.as_str())
        .unwrap_or("right");
    let y_ratio = payload
        .and_then(|v| v.get("y_ratio"))
        .and_then(|v| v.as_f64())
        .unwrap_or(0.72) as f32;
    let vx = payload
        .and_then(|v| v.get("vx"))
        .and_then(|v| v.as_f64())
        .unwrap_or(260.0) as f32;
    let vy = payload
        .and_then(|v| v.get("vy"))
        .and_then(|v| v.as_f64())
        .unwrap_or(-200.0) as f32;
    let reply_note = payload
        .and_then(|v| v.get("reply_note"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let st = app.state::<AppState>();
    st.roamer
        .on_portal_return(app, edge, y_ratio, vx, vy, reply_note);
}

/// v0.13.0 P0-3：高心率远程求救推送（阈值 bpm >= 115，30min 冷却 + 单日上限 3 次，保护中继 LIMIT 200）
pub async fn maybe_push_heartbeat_rescue(
    app: &AppHandle,
    bpm: u32,
    mood: &str,
    track_title: &str,
) {
    if bpm < HEARTBEAT_MIN_BPM {
        return;
    }
    let today = Local::now().format("%Y-%m-%d").to_string();
    let now_ts = Utc::now().timestamp();
    let should_send = {
        let st = app.state::<AppState>();
        let db = st.db.lock().unwrap();
        if load_credentials(&db).is_none() {
            return;
        }
        let mut guard = db
            .get_kv(HEARTBEAT_GUARD_KV_KEY)
            .and_then(|raw| serde_json::from_str::<HeartbeatPushGuard>(&raw).ok())
            .unwrap_or_default();
        if guard.date != today {
            guard.date = today.clone();
            guard.count = 0;
        }
        let cooled = now_ts.saturating_sub(guard.last_push_ts) >= HEARTBEAT_COOLDOWN_SEC;
        if guard.count < HEARTBEAT_DAILY_MAX && cooled {
            guard.count = guard.count.saturating_add(1);
            guard.last_push_ts = now_ts;
            if let Ok(json) = serde_json::to_string(&guard) {
                db.set_kv(HEARTBEAT_GUARD_KV_KEY, &json);
            }
            true
        } else {
            false
        }
    };
    if !should_send {
        return;
    }

    let safe_title: String = track_title.trim().chars().take(40).collect();
    let plain = PagerPlain {
        role: "assistant".to_string(),
        text: format!("💓 心率飙到 {} BPM 了，有空的话敲敲玻璃安抚我一下嘛…", bpm),
        inner_os: String::new(),
        mood: mood.trim().to_ascii_lowercase(),
        ts: Local::now().format("%H:%M").to_string(),
        kind: "heartbeat".to_string(),
        payload: Some(serde_json::json!({
            "bpm": bpm,
            "mood": mood.trim().to_ascii_lowercase(),
            "track_title": safe_title,
            "ts": now_ts,
        })),
    };
    let _ = push_pager_plain_from_pc(app, &plain).await;
}

pub async fn send_friend_postcard(to_code: &str, from_name: &str, message: &str) -> Result<(), String> {
    send_friend_postcard_v2(to_code, from_name, message, None, None).await
}

pub async fn send_friend_postcard_v2(
    to_code: &str,
    from_name: &str,
    message: &str,
    card_kind: Option<String>,
    stamp: Option<String>,
) -> Result<(), String> {
    if RELAY_API_BASE.is_empty() {
        return Err("未配置自建中继服务（编译时设置 LIUBENDOU_RELAY_API_BASE）".to_string());
    }
    let code = to_code.trim().to_uppercase();
    let msg = message.trim();
    if code.len() != 8 {
        return Err("请输入对方的 8 位串门码".to_string());
    }
    if msg.is_empty() || msg.chars().count() > 100 {
        return Err("明信片留言请控制在 1~100 字".to_string());
    }
    let clean_kind = normalize_card_kind(card_kind.as_deref());
    let clean_stamp = stamp.unwrap_or_default().trim().to_string();
    if clean_stamp.chars().count() > 12 {
        return Err("印章文字请控制在 12 字以内".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .post(format!("{}/friend/send", RELAY_API_BASE))
        .json(&serde_json::json!({
            "to_code": code,
            "from_name": if from_name.trim().is_empty() { "隔壁家的小狗" } else { from_name.trim() },
            "message": msg,
            "mood": "happy",
            "card_kind": clean_kind,
            "stamp": clean_stamp,
        }))
        .send()
        .await
        .map_err(|e| format!("寄出失败：{}", e))?;
    if !resp.status().is_success() {
        return Err(format!("中继返回 HTTP {}", resp.status()));
    }
    Ok(())
}

/// 并发 SSE 监听：已配对时订阅专属 sha256 频道实现 <1s 唤醒拉取，断网/未配对时静默退避
fn spawn_pager_sse_wakeup_loop(app: AppHandle, wakeup: Arc<tokio::sync::Notify>) {
    if RELAY_API_BASE.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let mut backoff_sec: u64 = 5;
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(8))
            .build()
            .unwrap_or_default();

        loop {
            let mb_opt = {
                let st = app.state::<AppState>();
                let db = st.db.lock().unwrap();
                load_credentials(&db).map(|(mb, _)| mb)
            };
            let Some(mb) = mb_opt else {
                tokio::time::sleep(Duration::from_secs(15)).await;
                continue;
            };
            let chan = sse_channel_for_mailbox(&mb);
            let url = format!("{}/events?ch={}", RELAY_API_BASE, chan);
            let conn = client
                .get(&url)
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
                        match tokio::time::timeout(Duration::from_secs(90), resp.chunk()).await {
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
                                        if cur_event == "mailbox" || payload.contains("\"pager\"") {
                                            wakeup.notify_one();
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
                    // 检查配对信箱是否已变更；若变更则立即切换频道
                    let latest_mb = {
                        let st = app.state::<AppState>();
                        let db = st.db.lock().unwrap();
                        load_credentials(&db).map(|(m, _)| m)
                    };
                    if latest_mb.as_deref() == Some(mb.as_str()) {
                        tokio::time::sleep(Duration::from_secs(backoff_sec)).await;
                        backoff_sec = (backoff_sec * 2).min(60);
                    }
                }
                _ => {
                    tokio::time::sleep(Duration::from_secs(backoff_sec)).await;
                    backoff_sec = (backoff_sec * 2).min(60);
                }
            }
        }
    });
}

/// 后台 SSE 秒级唤醒 + 45 秒兜底轮询手机传呼机加密消息 & 好友串门明信片
pub fn spawn_relay_poll_loop(app: AppHandle) {
    if RELAY_API_BASE.is_empty() {
        return;
    }
    let wakeup = Arc::new(tokio::sync::Notify::new());
    spawn_pager_sse_wakeup_loop(app.clone(), wakeup.clone());

    tauri::async_runtime::spawn(async move {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_default();
        let mut last_friend_poll: Option<Instant> = None;

        loop {
            tokio::select! {
                _ = wakeup.notified() => {},
                _ = tokio::time::sleep(Duration::from_secs(45)) => {},
            }

            // 1. 手机传呼机消息（聊天 + 零 Token 远控指令）
            let creds = {
                let st = app.state::<AppState>();
                let db = st.db.lock().unwrap();
                load_credentials(&db).map(|(mb, key)| {
                    let after = db
                        .get_kv("last_pager_id")
                        .and_then(|s| s.parse::<i64>().ok())
                        .unwrap_or(0);
                    (mb, key, after)
                })
            };

            if let Some((mb, key, after)) = creds {
                let url = format!("{}/pager/{}?after={}", RELAY_API_BASE, mb, after);
                if let Ok(resp) = client.get(&url).send().await {
                    if resp.status().is_success() {
                        if let Ok(list) = resp.json::<PagerListResp>().await {
                            let mut max_id = after;
                            for item in list.items {
                                if item.id > max_id {
                                    max_id = item.id;
                                }
                                if item.direction != "phone" {
                                    continue;
                                }
                                let Some(plain_bytes) = open_b64(&key, &item.cipher) else {
                                    continue;
                                };
                                let Ok(plain) = serde_json::from_slice::<PagerPlain>(&plain_bytes) else {
                                    continue;
                                };
                                match plain.kind.trim() {
                                    "portal_ack" => {
                                        handle_incoming_portal_ack(&app, plain.payload.as_ref());
                                    }
                                    "portal_return" => {
                                        handle_incoming_portal_return(&app, plain.payload.as_ref());
                                    }
                                    "cmd" => {
                                        handle_incoming_pager_cmd(&app, &plain).await;
                                    }
                                    "" | "chat" => {
                                        let user_text = plain.text.trim().to_string();
                                        if !user_text.is_empty() {
                                            handle_incoming_pager_message(&app, &user_text).await;
                                        }
                                    }
                                    _ => {}
                                }
                            }
                            if max_id > after {
                                let st = app.state::<AppState>();
                                let db = st.db.lock().unwrap();
                                db.set_kv("last_pager_id", &max_id.to_string());
                            }
                        }
                    }
                }
            }

            // 2. 可选好友串门明信片（>= 40 秒兜底拉取一次）
            let friend_due = last_friend_poll
                .map(|t| t.elapsed() >= Duration::from_secs(40))
                .unwrap_or(true);
            if friend_due {
                last_friend_poll = Some(Instant::now());
                let friend_cfg = {
                    let st = app.state::<AppState>();
                    let db = st.db.lock().unwrap();
                    if db.get_kv("friend_visit_enabled").as_deref() == Some("1") {
                        let code = db.get_or_create_friend_code();
                        let after = db
                            .get_kv("last_friend_id")
                            .and_then(|s| s.parse::<i64>().ok())
                            .unwrap_or(0);
                        Some((code, after))
                    } else {
                        None
                    }
                };
                if let Some((code, after)) = friend_cfg {
                    let url = format!("{}/friend/inbox/{}?after={}", RELAY_API_BASE, code, after);
                    if let Ok(resp) = client.get(&url).send().await {
                        if resp.status().is_success() {
                            if let Ok(list) = resp.json::<FriendInboxResp>().await {
                                let mut max_id = after;
                                let mut newest = None;
                                {
                                    let st = app.state::<AppState>();
                                    let db = st.db.lock().unwrap();
                                    for pc in list.items {
                                        if pc.id > max_id {
                                            max_id = pc.id;
                                        }
                                        let kind = normalize_card_kind(Some(&pc.card_kind));
                                        let stamp: String = pc.stamp.trim().chars().take(12).collect();
                                        if let Some(saved) = db.add_friend_postcard_v2(
                                            pc.id,
                                            &pc.from_name,
                                            &pc.message,
                                            &pc.mood,
                                            kind,
                                            &stamp,
                                            pc.ts,
                                        ) {
                                            newest = Some(saved);
                                        }
                                    }
                                    if max_id > after {
                                        db.set_kv("last_friend_id", &max_id.to_string());
                                    }
                                }
                                if let Some(pc) = newest {
                                    let _ = app.emit("friend-visit", &pc);
                                    let _ = app.emit("room-updated", ());
                                    crate::desktop::notify_background_event(
                                        &app,
                                        "🐾",
                                        &format!("{} 探头串门", pc.from_name),
                                        &pc.message,
                                        "happy",
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }
    });
}

/// 处理零 Token 远控传呼指令（白名单 + 10s 冷却防连点 + 脱敏 status_snap 回推）
async fn handle_incoming_pager_cmd(app: &AppHandle, plain: &PagerPlain) {
    let cmd = plain
        .payload
        .as_ref()
        .and_then(|v| v.get("cmd"))
        .and_then(|v| v.as_str())
        .unwrap_or_else(|| plain.text.as_str())
        .trim()
        .to_string();
    if !is_allowed_pager_cmd(&cmd) {
        return;
    }

    // 破壁穿屏 ACK / Return 免除 10s 通用指令冷却，保证 <1200ms 实时接力
    if cmd == "portal_ack" {
        handle_incoming_portal_ack(app, plain.payload.as_ref());
        return;
    }
    if cmd == "portal_return" {
        handle_incoming_portal_return(app, plain.payload.as_ref());
        return;
    }

    // 10s 冷却防连点（避免耗尽中继 LIMIT 200）
    {
        let lock = LAST_PAGER_CMD_AT.get_or_init(|| Mutex::new(None));
        let mut last = lock.lock().unwrap();
        let now = Instant::now();
        if let Some(prev) = *last {
            if now.duration_since(prev) < Duration::from_secs(PAGER_CMD_COOLDOWN_SEC) {
                return;
            }
        }
        *last = Some(now);
    }

    let now_ts = Utc::now().timestamp();
    let track_title: String = {
        let st = app.state::<AppState>();
        let m = st.media.lock().unwrap();
        m.track.clone().unwrap_or_default()
    };

    // 严格遵守 hormones -> db 锁序，绝不跨 .await 持锁
    let (mood_str, bpm, today_count, pact_deadline_ts, safe_track) = {
        let st = app.state::<AppState>();
        let mut h = st.hormones.lock().unwrap();
        let db = st.db.lock().unwrap();

        let mut pact = db
            .get_kv(NIGHT_PACT_KV_KEY)
            .and_then(|raw| serde_json::from_str::<NightPactState>(&raw).ok())
            .unwrap_or_default();

        match cmd.as_str() {
            "calm_heartbeat" => {
                h.cortisol = (h.cortisol - 18.0).clamp(0.0, 100.0);
                h.adrenaline = (h.adrenaline - 10.0).clamp(0.0, 100.0);
                h.oxytocin = (h.oxytocin + 8.0).clamp(0.0, 100.0);
                h.interrogation_left = 0;
                h.tick();
                let _ = db.save_hormones(&h);
            }
            "night_pact_25m" => {
                let night_key = current_night_key();
                if pact.night_key != night_key {
                    pact.night_key = night_key;
                    pact.extends = 0;
                    pact.deadline_ts = now_ts + 25 * 60;
                } else if pact.extends < 2 {
                    pact.extends = pact.extends.saturating_add(1);
                    pact.deadline_ts = now_ts + 25 * 60;
                }
                if let Ok(json) = serde_json::to_string(&pact) {
                    db.set_kv(NIGHT_PACT_KV_KEY, &json);
                }
            }
            _ => {}
        }

        let today_prefix = format!("{}%", Local::now().format("%Y-%m-%d"));
        let today_count: u32 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM messages WHERE role = 'user' AND created_at LIKE ?1",
                rusqlite::params![today_prefix],
                |r| r.get::<_, i64>(0),
            )
            .map(|v| v.max(0) as u32)
            .unwrap_or(0);

        let fallback_track = if track_title.trim().is_empty() {
            db.list_song_memories(1)
                .into_iter()
                .next()
                .map(|s| s.title)
                .unwrap_or_default()
        } else {
            track_title.clone()
        };
        let safe_track: String = fallback_track.trim().chars().take(40).collect();

        let mood_str = format!("{:?}", h.mood).to_ascii_lowercase();
        let bpm = h.heart_rate_bpm();
        let pact_deadline = if pact.deadline_ts > now_ts {
            pact.deadline_ts
        } else {
            0
        };
        (mood_str, bpm, today_count, pact_deadline, safe_track)
    };

    let status_snap = serde_json::json!({
        "mood": mood_str,
        "bpm": bpm,
        "track_title": safe_track,
        "today_count": today_count,
        "pact_deadline_ts": pact_deadline_ts,
    });

    let _ = app.emit(
        "pager-cmd",
        serde_json::json!({
            "cmd": cmd,
            "payload": plain.payload,
            "ts": now_ts,
        }),
    );
    let _ = app.emit("pager-status-synced", &status_snap);

    // 回推加密 status_snap（严禁包含截屏、窗口标题或聊天正文）
    let reply = PagerPlain {
        role: "assistant".to_string(),
        text: String::new(),
        inner_os: String::new(),
        mood: mood_str,
        ts: Local::now().format("%H:%M").to_string(),
        kind: "status_snap".to_string(),
        payload: Some(status_snap),
    };
    let _ = push_pager_plain_from_pc(app, &reply).await;
}

async fn handle_incoming_pager_message(app: &AppHandle, user_text: &str) {
    let st_ref = app.state::<AppState>();
    let _turn_guard = st_ref.chat_lock.lock().await;
    let user_line = format!("📱 {}", user_text);
    let (h_snap, memories, past, idiolect) = {
        let mut h = st_ref.hormones.lock().unwrap();
        h.tick();
        let _ = h.on_user_message(user_text);
        let db = st_ref.db.lock().unwrap();
        let past = db.recent_messages(6).unwrap_or_default();
        let _ = db.append_message("user", &user_line, h.mood.tag());
        let memories = db.recall_memories_v10(user_text, 3);
        let idiolect: Vec<(String, String, String)> = db
            .list_idiolect()
            .into_iter()
            .map(|i| (i.phrase, i.meaning, i.source))
            .collect();
        (h.clone(), memories, past, idiolect)
    };
    let (cfg, _ready, _woke, _label) = crate::brain::resolve_ready_llm(app, true).await;
    let gen = llm::generate_reply(
        &cfg,
        &h_snap,
        &memories,
        &past,
        &format!("（对方正在外面用手机传呼机给你发消息）{}", user_text),
        None,
        None,
        0,
        &idiolect,
        false,
        false,
        None,
    )
    .await;

    let mood_str = format!("{:?}", gen.mood).to_lowercase();
    let (h_after, bpm, total) = {
        let st = app.state::<AppState>();
        let mut h = st.hormones.lock().unwrap();
        h.mood = gen.mood;
        let db = st.db.lock().unwrap();
        let _ = db.append_message_with_os("assistant", &gen.reply, gen.mood.tag(), &gen.inner_os);
        let _ = db.save_hormones(&h);
        (h.clone(), h.heart_rate_bpm(), db.count_total_messages())
    };

    let _ = push_pager_reply_from_pc(app, &gen.reply, &gen.inner_os, &mood_str).await;
    // 手机传呼机远程点歌/切歌联动
    if user_text.contains("换一首") || user_text.contains("下一首") {
        let _ = app.emit("stage-music-command", serde_json::json!({ "action": "next", "reason": "手机传呼机切歌" }));
    } else if user_text.contains("暂停") && (user_text.contains("歌") || user_text.contains("音乐")) {
        let _ = app.emit("stage-music-command", serde_json::json!({ "action": "pause", "reason": "手机传呼机暂停" }));
    } else if user_text.contains("放首歌") || user_text.contains("放首") || user_text.contains("一起听") {
        let _ = app.emit("stage-music-command", serde_json::json!({ "action": "play_mood", "query": user_text }));
    }
    let _ = app.emit(
        "chat-turn-synced",
        serde_json::json!({
            "origin": "pager",
            "user_text": user_line,
            "reply": gen.reply,
            "inner_os": gen.inner_os,
            "mood": mood_str,
            "hormones": h_after,
            "heart_rate_bpm": bpm,
            "total_messages": total
        }),
    );
    let _ = app.emit("room-updated", ());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_portal_commands_in_pager_whitelist() {
        assert!(is_allowed_pager_cmd("portal_ack"));
        assert!(is_allowed_pager_cmd("portal_return"));
        assert!(is_allowed_pager_cmd("knock_glass"));
        assert!(!is_allowed_pager_cmd("rm_rf"));
        assert!(!is_allowed_pager_cmd("portal_unknown"));
    }
}
