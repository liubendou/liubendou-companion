//! v0.7.0 时空革命：零知识端到端加密（E2E）中继客户端
//! - 手机免装 App「口袋传呼机」（PWA）：手机与本机电脑用 ChaCha20-Poly1305 互通，服务端只存密文
//! - 「双机同魂」跨电脑记忆合并：两台 Windows 输入同一私人口令，幂等合并聊天/梦境/星图/胶囊/激素
//! - 「好友 10 秒串门」（可选开关）：互换 8 位串门码互寄调皮明信片，零聊天隐私泄露

use chrono::Local;
use serde::{Deserialize, Serialize};
use std::time::Duration;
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
    text: String,
    #[serde(default)]
    inner_os: String,
    #[serde(default)]
    mood: String,
    #[serde(default)]
    ts: String,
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
}

fn default_mood() -> String {
    "happy".to_string()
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
            let plain = open_b64(&key, &parsed.blob).ok_or_else(|| {
                "远端存在不同暗号或旧版格式的加密存档，为保护远端记忆已中止覆盖".to_string()
            })?;
            let bundle = serde_json::from_slice::<SyncBundle>(&plain).map_err(|_| {
                "远端加密快照结构无法解析，已中止覆盖".to_string()
            })?;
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
    if RELAY_API_BASE.is_empty() {
        return Err("未配置自建中继服务（LIUBENDOU_RELAY_API_BASE）".to_string());
    }
    let (mb, key) = {
        let st = app.state::<AppState>();
        let db = st.db.lock().unwrap();
        load_credentials(&db).ok_or_else(|| "尚未绑定私人暗号".to_string())?
    };
    let plain = PagerPlain {
        role: "assistant".to_string(),
        text: text.to_string(),
        inner_os: inner_os.to_string(),
        mood: mood.to_string(),
        ts: Local::now().format("%H:%M").to_string(),
    };
    let cipher = seal_b64(&key, &serde_json::to_vec(&plain).unwrap_or_default());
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

pub async fn send_friend_postcard(to_code: &str, from_name: &str, message: &str) -> Result<(), String> {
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
            "mood": "happy"
        }))
        .send()
        .await
        .map_err(|e| format!("寄出失败：{}", e))?;
    if !resp.status().is_success() {
        return Err(format!("中继返回 HTTP {}", resp.status()));
    }
    Ok(())
}

/// 后台轮询手机端传呼机加密消息（每 10 秒，未绑定时跳过）& 可选好友明信片（每 40 秒）
pub fn spawn_relay_poll_loop(app: AppHandle) {
    if RELAY_API_BASE.is_empty() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_default();
        let mut tick: u64 = 0;

        loop {
            tokio::time::sleep(Duration::from_secs(10)).await;
            tick = tick.wrapping_add(1);

            // 1. 手机传呼机消息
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
                                let user_text = plain.text.trim().to_string();
                                if user_text.is_empty() {
                                    continue;
                                }
                                handle_incoming_pager_message(&app, &user_text).await;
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

            // 2. 可选好友串门明信片（每 40 秒）
            if tick % 4 == 0 {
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
                                        if let Some(saved) =
                                            db.add_friend_postcard(pc.id, &pc.from_name, &pc.message, &pc.mood)
                                        {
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

async fn handle_incoming_pager_message(app: &AppHandle, user_text: &str) {
    let (h_snap, memories, past, mut cfg, idiolect) = {
        let st = app.state::<AppState>();
        let mut h = st.hormones.lock().unwrap();
        h.tick();
        let _ = h.on_user_message(user_text);
        let db = st.db.lock().unwrap();
        let past = db.recent_messages(6).unwrap_or_default();
        let _ = db.append_message("user", &format!("📱 {}", user_text), h.mood.tag());
        let memories = db.recall_relevant_memories(user_text, 3);
        let idiolect: Vec<(String, String, String)> = db
            .list_idiolect()
            .into_iter()
            .map(|i| (i.phrase, i.meaning, i.source))
            .collect();
        let cfg = st.llm_cfg.lock().unwrap().clone();
        (h.clone(), memories, past, cfg, idiolect)
    };
    {
        let st = app.state::<AppState>();
        if st.engine.is_sleeping() {
            let _ = st.engine.wake_if_sleeping().await;
            let _ = app.emit("engine-status", st.engine.get_status());
        }
        if let Some(u) = st.engine.endpoint_url() {
            cfg.base_url = u;
            cfg.model = "liubendou-embedded".to_string();
        }
    }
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
        "proactive-ping",
        serde_json::json!({
            "reply": format!("（刚从手机传呼机回复你）{}", gen.reply),
            "inner_os": gen.inner_os,
            "mood": mood_str,
            "hormones": h_after,
            "heart_rate_bpm": bpm,
            "total_messages": total
        }),
    );
    let _ = app.emit("room-updated", ());
}
