//! v0.7.0 数据层扩展：梦境/废纸篓草稿、因果记忆星图、平行日程、真实日历时间胶囊、
//! 好友串门明信片、他的房间聚合快照、双机同魂幂等合并包。

use chrono::{Local, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

use crate::emotion::HormoneState;
use crate::memory::{ChatMessage, MemoryStore};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DreamItem {
    pub id: i64,
    pub title: String,
    pub content: String,
    pub mood: String,
    pub is_draft: bool,
    pub is_read: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StarNode {
    pub id: String,
    pub kind: String, // "dream" | "highlight" | "secret" | "memory" | "music" | "diary" | "promise" | "person" | "topic"
    pub label: String,
    pub detail: String,
    pub emotion: String,
    pub weight: f64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StarEdge {
    pub from: String,
    pub to: String,
    pub relation: String,
    pub strength: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConstellationGraph {
    pub nodes: Vec<StarNode>,
    pub edges: Vec<StarEdge>,
    pub dream_count: usize,
    pub last_dream_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParallelActivity {
    pub id: i64,
    pub activity: String,
    pub detail: String,
    pub mood: String,
    pub duration_min: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimeCapsule {
    pub id: i64,
    pub title: String,
    pub user_letter: String,
    pub his_promise: String,
    pub sealed_at: String,
    pub unlock_at: String,
    pub opened_at: Option<String>,
    pub can_open: bool,
    pub remaining_sec: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FriendPostcard {
    pub id: i64,
    pub from_name: String,
    pub message: String,
    pub mood: String,
    pub received_at: String,
    pub seen: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CorkPin {
    pub kind: String, // "secret" | "note"
    pub snippet: String,
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoomSummary {
    pub level: u32,
    pub level_title: String,
    pub next_level_messages: u64,
    pub total_messages: u64,
    pub trust_base: f32,
    pub highlights_count: usize,
    pub secrets_count: u64,
    pub diaries_count: usize,
    pub exchange_completed: usize,
    pub reminders_count: usize,
    pub unread_drafts: usize,
    pub total_dreams: usize,
    pub ready_capsules: usize,
    pub sealed_capsules: usize,
    pub next_capsule_days: Option<i64>,
    pub unread_postcards: usize,
    pub star_count: usize,
    pub total_unread: usize,
    pub paired: bool,
    pub pins: Vec<CorkPin>,
    pub latest_activity: Option<ParallelActivity>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncBundle {
    pub schema: u32,
    pub device_id: String,
    pub exported_utc: String,
    pub hormones: HormoneState,
    pub messages: Vec<ChatMessage>,
    pub memories: Vec<(String, String, String)>,
    pub highlights: Vec<(String, String, String)>,
    pub idiolect: Vec<(String, String, String, String)>,
    pub dreams: Vec<(String, String, String, bool, bool, String)>,
    pub capsules: Vec<(String, String, String, String, String, Option<String>)>,
    pub nodes: Vec<(String, String, String, String, f64, String)>,
    pub edges: Vec<(String, String, String, f64, String)>,
    pub secrets_36: Vec<(u32, u32, String, String, String, String)>,
    pub intercepted: Vec<(String, String, String, String)>,
}

impl MemoryStore {
    pub fn get_kv(&self, key: &str) -> Option<String> {
        self.conn
            .query_row("SELECT value FROM kv_state WHERE key = ?1", params![key], |r| r.get(0))
            .ok()
    }

    pub fn set_kv(&self, key: &str, value: &str) {
        let _ = self.conn.execute(
            "INSERT INTO kv_state (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        );
    }

    pub fn del_kv(&self, key: &str) {
        let _ = self
            .conn
            .execute("DELETE FROM kv_state WHERE key = ?1", params![key]);
    }

    pub fn get_or_create_device_id(&self) -> String {
        if let Some(id) = self.get_kv("device_id") {
            if !id.is_empty() {
                return id;
            }
        }
        use rand::RngCore;
        let mut raw = [0u8; 8];
        rand::thread_rng().fill_bytes(&mut raw);
        let id = format!("pc-{}", crate::crypto::to_hex(&raw));
        self.set_kv("device_id", &id);
        id
    }

    pub fn get_or_create_friend_code(&self) -> String {
        if let Some(c) = self.get_kv("friend_code") {
            if c.len() == 8 {
                return c;
            }
        }
        use rand::Rng;
        const ALPH: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        let mut rng = rand::thread_rng();
        let code: String = (0..8)
            .map(|_| ALPH[rng.gen_range(0..ALPH.len())] as char)
            .collect();
        self.set_kv("friend_code", &code);
        code
    }

    // --- 梦境 & 废纸篓揉碎草稿 ---
    pub fn add_dream(&self, title: &str, content: &str, mood: &str, is_draft: bool) -> Option<DreamItem> {
        let t = title.trim();
        let c = content.trim();
        if t.is_empty() || c.is_empty() {
            return None;
        }
        let now = Local::now().format("%Y-%m-%d %H:%M").to_string();
        self.conn
            .execute(
                "INSERT INTO dreams (title, content, mood, is_draft, is_read, created_at)
                 VALUES (?1, ?2, ?3, ?4, 0, ?5)",
                params![t, c, mood, if is_draft { 1 } else { 0 }, now],
            )
            .ok()?;
        let id = self.conn.last_insert_rowid();
        self.set_kv("last_dream_utc", &Utc::now().to_rfc3339());
        self.set_kv("last_dream_msg_count", &self.count_total_messages().to_string());
        Some(DreamItem {
            id,
            title: t.to_string(),
            content: c.to_string(),
            mood: mood.to_string(),
            is_draft,
            is_read: false,
            created_at: now,
        })
    }

    pub fn list_dreams(&self, limit: usize) -> Vec<DreamItem> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, title, content, mood, is_draft, is_read, created_at
             FROM dreams ORDER BY id DESC LIMIT ?1",
        ) else {
            return vec![];
        };
        stmt.query_map(params![limit as i64], |r| {
            Ok(DreamItem {
                id: r.get(0)?,
                title: r.get(1)?,
                content: r.get(2)?,
                mood: r.get(3)?,
                is_draft: r.get::<_, i64>(4)? != 0,
                is_read: r.get::<_, i64>(5)? != 0,
                created_at: r.get(6)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    pub fn mark_dream_read(&self, id: i64) {
        let _ = self
            .conn
            .execute("UPDATE dreams SET is_read = 1 WHERE id = ?1", params![id]);
    }

    pub fn count_unread_dreams(&self) -> usize {
        self.conn
            .query_row("SELECT COUNT(*) FROM dreams WHERE is_read = 0", [], |r| r.get::<_, i64>(0))
            .map(|v| v.max(0) as usize)
            .unwrap_or(0)
    }

    pub fn count_dreams(&self) -> usize {
        self.conn
            .query_row("SELECT COUNT(*) FROM dreams", [], |r| r.get::<_, i64>(0))
            .map(|v| v.max(0) as usize)
            .unwrap_or(0)
    }

    pub fn latest_unread_dream(&self) -> Option<DreamItem> {
        self.conn
            .query_row(
                "SELECT id, title, content, mood, is_draft, is_read, created_at
                 FROM dreams WHERE is_read = 0 ORDER BY id DESC LIMIT 1",
                [],
                |r| {
                    Ok(DreamItem {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        content: r.get(2)?,
                        mood: r.get(3)?,
                        is_draft: r.get::<_, i64>(4)? != 0,
                        is_read: false,
                        created_at: r.get(6)?,
                    })
                },
            )
            .ok()
    }

    // --- 因果记忆星图 ---
    pub fn upsert_memory_node(&self, kind: &str, label: &str, detail: &str, emotion: &str) {
        let lbl: String = label.trim().chars().take(18).collect();
        let det: String = detail.trim().chars().take(120).collect();
        if lbl.is_empty() {
            return;
        }
        let now = Local::now().format("%Y-%m-%d").to_string();
        let _ = self.conn.execute(
            "INSERT INTO memory_nodes (kind, label, detail, emotion, weight, created_at)
             VALUES (?1, ?2, ?3, ?4, 1.2, ?5)
             ON CONFLICT(label) DO UPDATE SET
               weight = MIN(4.0, memory_nodes.weight + 0.35),
               detail = CASE WHEN length(excluded.detail) > length(memory_nodes.detail) THEN excluded.detail ELSE memory_nodes.detail END,
               emotion = excluded.emotion",
            params![kind, lbl, det, emotion, now],
        );
    }

    pub fn add_memory_edge(&self, from_label: &str, to_label: &str, relation: &str) {
        let f: String = from_label.trim().chars().take(18).collect();
        let t: String = to_label.trim().chars().take(18).collect();
        let rel: String = relation.trim().chars().take(16).collect();
        if f.is_empty() || t.is_empty() || f == t || rel.is_empty() {
            return;
        }
        let now = Local::now().format("%Y-%m-%d").to_string();
        let _ = self.conn.execute(
            "INSERT INTO memory_edges (from_label, to_label, relation, strength, created_at)
             VALUES (?1, ?2, ?3, 1.0, ?4)
             ON CONFLICT(from_label, to_label, relation) DO UPDATE SET
               strength = MIN(3.0, memory_edges.strength + 0.4)",
            params![f, t, rel, now],
        );
    }

    pub fn top_memory_edges(&self, limit: usize) -> Vec<(String, String, String)> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT from_label, to_label, relation FROM memory_edges
             ORDER BY strength DESC, id DESC LIMIT ?1",
        ) else {
            return vec![];
        };
        stmt.query_map(params![limit as i64], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .ok()
            .map(|rows| rows.filter_map(|r| r.ok()).collect())
            .unwrap_or_default()
    }

    /// 合并真实图谱节点 + 历史记忆/高光/秘密/梦境/日记/歌曲，老用户首次打开即见满天星图
    pub fn build_constellation_graph(&self) -> ConstellationGraph {
        let mut nodes: Vec<StarNode> = Vec::new();
        let mut edges: Vec<StarEdge> = Vec::new();
        let mut label_to_id: std::collections::HashMap<String, String> = std::collections::HashMap::new();
        let mut seen_ids: HashSet<String> = HashSet::new();

        // 中心主星：你与六本豆
        nodes.push(StarNode {
            id: "core".to_string(),
            kind: "core".to_string(),
            label: "你与六本豆".to_string(),
            detail: format!("已共同走过 {} 句对话。所有记忆与梦境都围绕这颗星旋转。", self.count_total_messages()),
            emotion: "happy".to_string(),
            weight: 3.6,
            created_at: "永远".to_string(),
        });
        seen_ids.insert("core".to_string());

        // 1. NREM 图谱节点
        if let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, kind, label, detail, emotion, weight, created_at
             FROM memory_nodes ORDER BY weight DESC, id DESC LIMIT 32",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, f64>(5)?,
                    r.get::<_, String>(6)?,
                ))
            }) {
                for (id, kind, label, detail, emotion, weight, created_at) in rows.flatten() {
                    let sid = format!("mn_{}", id);
                    label_to_id.insert(label.clone(), sid.clone());
                    seen_ids.insert(sid.clone());
                    nodes.push(StarNode { id: sid, kind, label, detail, emotion, weight, created_at });
                }
            }
        }

        // 2. 梦境 / 废纸篓草稿
        for d in self.list_dreams(10) {
            let sid = format!("dr_{}", d.id);
            if seen_ids.insert(sid.clone()) {
                let lbl: String = d.title.chars().take(12).collect();
                label_to_id.entry(lbl.clone()).or_insert_with(|| sid.clone());
                nodes.push(StarNode {
                    id: sid.clone(),
                    kind: "dream".to_string(),
                    label: lbl,
                    detail: d.content,
                    emotion: d.mood,
                    weight: if d.is_draft { 2.0 } else { 2.4 },
                    created_at: d.created_at,
                });
                edges.push(StarEdge {
                    from: "core".to_string(),
                    to: sid,
                    relation: if d.is_draft { "揉碎草稿" } else { "梦见" }.to_string(),
                    strength: 1.0,
                });
            }
        }

        // 3. 高光罐子
        for hl in self.list_highlights().into_iter().take(10) {
            let sid = format!("hl_{}", hl.id);
            if seen_ids.insert(sid.clone()) {
                let lbl: String = hl.content.chars().take(10).collect();
                nodes.push(StarNode {
                    id: sid.clone(),
                    kind: "highlight".to_string(),
                    label: lbl,
                    detail: format!("{}\n\n他的反应：{}", hl.content, hl.his_reaction),
                    emotion: "happy".to_string(),
                    weight: 2.1,
                    created_at: hl.created_at,
                });
                edges.push(StarEdge {
                    from: "core".to_string(),
                    to: sid,
                    relation: "高光时刻".to_string(),
                    strength: 1.2,
                });
            }
        }

        // 4. 36 阶交换秘密
        for sec in self.list_secret_exchange().into_iter().take(8) {
            let sid = format!("se_{}", sec.stage);
            if seen_ids.insert(sid.clone()) {
                nodes.push(StarNode {
                    id: sid.clone(),
                    kind: "secret".to_string(),
                    label: format!("秘密#{}", sec.stage),
                    detail: format!("问：{}\n你的回答：{}\n他的秘密：{}", sec.question, sec.user_answer, sec.his_secret),
                    emotion: "shy".to_string(),
                    weight: 2.2,
                    created_at: sec.unlocked_at,
                });
                edges.push(StarEdge {
                    from: "core".to_string(),
                    to: sid,
                    relation: "交换秘密".to_string(),
                    strength: 1.3,
                });
            }
        }

        // 5. 截获真心话
        for ic in self.list_secrets().into_iter().take(8) {
            let sid = format!("ic_{}", ic.id);
            if seen_ids.insert(sid.clone()) {
                let lbl: String = ic.secret_text.chars().take(10).collect();
                nodes.push(StarNode {
                    id: sid.clone(),
                    kind: "secret".to_string(),
                    label: lbl,
                    detail: format!("撤回前：「{}」\n改口后：「{}」", ic.secret_text, ic.cover_text),
                    emotion: ic.mood,
                    weight: 1.8,
                    created_at: ic.created_at,
                });
                edges.push(StarEdge {
                    from: "core".to_string(),
                    to: sid,
                    relation: "截获真心话".to_string(),
                    strength: 0.9,
                });
            }
        }

        // 6. 长期记忆 + 日记
        if let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, kind, content, created_at FROM memories ORDER BY id DESC LIMIT 12",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            }) {
                for (id, kind, content, created_at) in rows.flatten() {
                    let sid = format!("mm_{}", id);
                    if seen_ids.insert(sid.clone()) {
                        let lbl: String = content.chars().take(10).collect();
                        nodes.push(StarNode {
                            id: sid.clone(),
                            kind: if kind == "milestone" { "promise" } else { "memory" }.to_string(),
                            label: lbl,
                            detail: content,
                            emotion: "tsundere".to_string(),
                            weight: if kind == "milestone" { 2.7 } else { 1.4 },
                            created_at,
                        });
                        edges.push(StarEdge {
                            from: "core".to_string(),
                            to: sid,
                            relation: if kind == "milestone" { "里程碑" } else { "记住" }.to_string(),
                            strength: 0.8,
                        });
                    }
                }
            }
        }

        for di in self.list_diaries().into_iter().take(6) {
            let sid = format!("di_{}", di.id);
            if seen_ids.insert(sid.clone()) {
                nodes.push(StarNode {
                    id: sid.clone(),
                    kind: "diary".to_string(),
                    label: di.title.chars().take(10).collect(),
                    detail: di.content,
                    emotion: di.mood,
                    weight: 2.0,
                    created_at: di.diary_date,
                });
                edges.push(StarEdge {
                    from: "core".to_string(),
                    to: sid,
                    relation: "偷写日记".to_string(),
                    strength: 1.0,
                });
            }
        }

        // 7. 因果连边（NREM 提炼）
        if let Ok(mut stmt) = self.conn.prepare(
            "SELECT from_label, to_label, relation, strength FROM memory_edges ORDER BY strength DESC LIMIT 48",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, f64>(3)?,
                ))
            }) {
                for (fl, tl, rel, strength) in rows.flatten() {
                    if let (Some(fid), Some(tid)) = (label_to_id.get(&fl), label_to_id.get(&tl)) {
                        edges.push(StarEdge {
                            from: fid.clone(),
                            to: tid.clone(),
                            relation: rel,
                            strength,
                        });
                    }
                }
            }
        }

        // 给孤立的 memory_nodes 轻连向中心主星
        let connected: HashSet<String> = edges
            .iter()
            .flat_map(|e| [e.from.clone(), e.to.clone()])
            .collect();
        for n in &nodes {
            if n.id != "core" && !connected.contains(&n.id) {
                edges.push(StarEdge {
                    from: "core".to_string(),
                    to: n.id.clone(),
                    relation: "线索".to_string(),
                    strength: 0.7,
                });
            }
        }

        let dream_count = self.count_dreams();
        let last_dream_at = self.conn
            .query_row("SELECT created_at FROM dreams ORDER BY id DESC LIMIT 1", [], |r| r.get(0))
            .ok();

        ConstellationGraph {
            nodes,
            edges,
            dream_count,
            last_dream_at,
        }
    }

    // --- 平行日程 ---
    pub fn add_parallel_activity(&self, activity: &str, detail: &str, mood: &str, duration_min: i64) {
        let now = Local::now().format("%m-%d %H:%M").to_string();
        let _ = self.conn.execute(
            "INSERT INTO parallel_life (activity, detail, mood, duration_min, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![activity, detail, mood, duration_min.max(1), now],
        );
    }

    pub fn list_parallel_activities(&self, limit: usize) -> Vec<ParallelActivity> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, activity, detail, mood, duration_min, created_at
             FROM parallel_life ORDER BY id DESC LIMIT ?1",
        ) else {
            return vec![];
        };
        stmt.query_map(params![limit as i64], |r| {
            Ok(ParallelActivity {
                id: r.get(0)?,
                activity: r.get(1)?,
                detail: r.get(2)?,
                mood: r.get(3)?,
                duration_min: r.get(4)?,
                created_at: r.get(5)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    // --- 真实日历时间胶囊 ---
    pub fn create_time_capsule(&self, title: &str, user_letter: &str, his_promise: &str, unlock_at: &str) -> Option<TimeCapsule> {
        let t = title.trim();
        let l = user_letter.trim();
        if t.is_empty() || l.is_empty() {
            return None;
        }
        let sealed_at = Utc::now().to_rfc3339();
        self.conn
            .execute(
                "INSERT INTO time_capsules (title, user_letter, his_promise, sealed_at, unlock_at, opened_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, NULL)",
                params![t, l, his_promise.trim(), sealed_at, unlock_at],
            )
            .ok()?;
        let id = self.conn.last_insert_rowid();
        self.list_time_capsules().into_iter().find(|c| c.id == id)
    }

    pub fn list_time_capsules(&self) -> Vec<TimeCapsule> {
        let now = Utc::now();
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, title, user_letter, his_promise, sealed_at, unlock_at, opened_at
             FROM time_capsules ORDER BY opened_at IS NOT NULL ASC, unlock_at ASC",
        ) else {
            return vec![];
        };
        stmt.query_map([], |r| {
            let unlock_str: String = r.get(5)?;
            let opened_at: Option<String> = r.get(6)?;
            let unlock_dt = chrono::DateTime::parse_from_rfc3339(&unlock_str)
                .map(|d| d.with_timezone(&Utc))
                .unwrap_or(now);
            let remaining = (unlock_dt - now).num_seconds();
            let can_open = opened_at.is_none() && remaining <= 0;
            // 未到日期时在后端直接隐藏正文，确保真正按真实日历封存
            let revealed = opened_at.is_some();
            Ok(TimeCapsule {
                id: r.get(0)?,
                title: r.get(1)?,
                user_letter: if revealed { r.get(2)? } else { String::new() },
                his_promise: if revealed { r.get(3)? } else { String::new() },
                sealed_at: r.get(4)?,
                unlock_at: unlock_str,
                opened_at,
                can_open,
                remaining_sec: remaining.max(0),
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    pub fn open_time_capsule(&self, id: i64) -> Result<TimeCapsule, String> {
        let now = Utc::now();
        let row: (String, String, String, String, String, Option<String>) = self
            .conn
            .query_row(
                "SELECT title, user_letter, his_promise, sealed_at, unlock_at, opened_at
                 FROM time_capsules WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .map_err(|_| "找不到这封时间胶囊".to_string())?;
        let unlock_dt = chrono::DateTime::parse_from_rfc3339(&row.4)
            .map(|d| d.with_timezone(&Utc))
            .unwrap_or(now);
        if row.5.is_none() && unlock_dt > now {
            let days = ((unlock_dt - now).num_seconds() + 86399) / 86400;
            return Err(format!("火漆还没到解封日期哦，还要再等 {} 天。", days.max(1)));
        }
        let opened = row.5.unwrap_or_else(|| now.to_rfc3339());
        let _ = self.conn.execute(
            "UPDATE time_capsules SET opened_at = ?1 WHERE id = ?2",
            params![opened, id],
        );
        Ok(TimeCapsule {
            id,
            title: row.0,
            user_letter: row.1,
            his_promise: row.2,
            sealed_at: row.3,
            unlock_at: row.4,
            opened_at: Some(opened),
            can_open: false,
            remaining_sec: 0,
        })
    }

    // --- 好友串门明信片 ---
    pub fn add_friend_postcard(&self, remote_id: i64, from_name: &str, message: &str, mood: &str) -> Option<FriendPostcard> {
        if remote_id > 0 {
            let dup: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM friend_postcards WHERE remote_id = ?1",
                    params![remote_id],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if dup > 0 {
                return None;
            }
        }
        let now = Local::now().format("%m-%d %H:%M").to_string();
        self.conn
            .execute(
                "INSERT INTO friend_postcards (remote_id, from_name, message, mood, received_at, seen)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0)",
                params![remote_id, from_name.trim(), message.trim(), mood, now],
            )
            .ok()?;
        let id = self.conn.last_insert_rowid();
        Some(FriendPostcard {
            id,
            from_name: from_name.trim().to_string(),
            message: message.trim().to_string(),
            mood: mood.to_string(),
            received_at: now,
            seen: false,
        })
    }

    pub fn list_friend_postcards(&self) -> Vec<FriendPostcard> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, from_name, message, mood, received_at, seen
             FROM friend_postcards ORDER BY id DESC LIMIT 30",
        ) else {
            return vec![];
        };
        stmt.query_map([], |r| {
            Ok(FriendPostcard {
                id: r.get(0)?,
                from_name: r.get(1)?,
                message: r.get(2)?,
                mood: r.get(3)?,
                received_at: r.get(4)?,
                seen: r.get::<_, i64>(5)? != 0,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    pub fn mark_postcards_seen(&self) {
        let _ = self.conn.execute("UPDATE friend_postcards SET seen = 1", []);
    }

    pub fn count_unread_postcards(&self) -> usize {
        self.conn
            .query_row("SELECT COUNT(*) FROM friend_postcards WHERE seen = 0", [], |r| r.get::<_, i64>(0))
            .map(|v| v.max(0) as usize)
            .unwrap_or(0)
    }

    // --- 他的房间聚合快照 ---
    pub fn get_room_summary(&self, trust_base: f32) -> RoomSummary {
        let total_messages = self.count_total_messages();
        let (level, level_title, next_level_messages) = if total_messages >= 1000 || trust_base >= 78.0 {
            (4, "星光阁楼 · 归宿", 10_000)
        } else if total_messages >= 250 || trust_base >= 50.0 {
            (3, "红线书房 · 满墙回忆", 1_000)
        } else if total_messages >= 50 || trust_base >= 28.0 {
            (2, "暖灯角落 · 毛毯与罐", 250)
        } else {
            (1, "纸箱与旧桌 · 初遇", 50)
        };

        let highlights_count = self.list_highlights().len();
        let secrets = self.list_secrets();
        let secrets_count = self.count_secrets();
        let diaries_count = self.list_diaries().len();
        let exchange_completed = self.list_secret_exchange().len();
        let reminders_count = self.list_reminders().len();
        let unread_drafts = self.count_unread_dreams();
        let total_dreams = self.count_dreams();
        let capsules = self.list_time_capsules();
        let ready_capsules = capsules.iter().filter(|c| c.can_open).count();
        let sealed_capsules = capsules.iter().filter(|c| c.opened_at.is_none()).count();
        let next_capsule_days = capsules
            .iter()
            .filter(|c| c.opened_at.is_none() && c.remaining_sec > 0)
            .map(|c| (c.remaining_sec + 86399) / 86400)
            .min();
        let unread_postcards = self.count_unread_postcards();

        let mut pins: Vec<CorkPin> = Vec::new();
        for s in secrets.into_iter().take(4) {
            pins.push(CorkPin {
                kind: "secret".to_string(),
                snippet: s.secret_text.chars().take(12).collect(),
                date: s.created_at,
            });
        }
        if let Ok(mut stmt) = self.conn.prepare(
            "SELECT note_text, created_at FROM sticky_notes ORDER BY id DESC LIMIT 3",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) {
                for (txt, dt) in rows.flatten() {
                    if pins.len() >= 5 {
                        break;
                    }
                    pins.push(CorkPin {
                        kind: "note".to_string(),
                        snippet: txt.chars().take(12).collect(),
                        date: dt,
                    });
                }
            }
        }

        let node_cnt: usize = self
            .conn
            .query_row("SELECT COUNT(*) FROM memory_nodes", [], |r| r.get::<_, i64>(0))
            .map(|v| v.max(0) as usize)
            .unwrap_or(0);
        let star_count = 1 + node_cnt + total_dreams.min(10) + highlights_count.min(10) + exchange_completed.min(8);
        let paired = self.get_kv("relay_mailbox_id").map(|s| !s.is_empty()).unwrap_or(false);
        let latest_activity = self.list_parallel_activities(1).into_iter().next();
        let total_unread = unread_drafts + ready_capsules + unread_postcards;

        RoomSummary {
            level,
            level_title: level_title.to_string(),
            next_level_messages,
            total_messages,
            trust_base,
            highlights_count,
            secrets_count,
            diaries_count,
            exchange_completed,
            reminders_count,
            unread_drafts,
            total_dreams,
            ready_capsules,
            sealed_capsules,
            next_capsule_days,
            unread_postcards,
            star_count,
            total_unread,
            paired,
            pins,
            latest_activity,
        }
    }

    // --- 双机同魂：幂等导出与合并 ---
    pub fn export_sync_bundle(&self, hormones: &HormoneState) -> SyncBundle {
        let device_id = self.get_or_create_device_id();
        let messages = self.recent_messages(200).unwrap_or_default();
        let memories = self
            .conn
            .prepare("SELECT kind, content, created_at FROM memories ORDER BY id DESC LIMIT 120")
            .ok()
            .and_then(|mut s| {
                s.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                    .ok()
                    .map(|rows| rows.flatten().collect())
            })
            .unwrap_or_default();
        let highlights = self
            .list_highlights()
            .into_iter()
            .map(|h| (h.content, h.his_reaction, h.created_at))
            .collect();
        let idiolect = self
            .list_idiolect()
            .into_iter()
            .map(|i| (i.phrase, i.meaning, i.source, i.created_at))
            .collect();
        let dreams = self
            .list_dreams(40)
            .into_iter()
            .map(|d| (d.title, d.content, d.mood, d.is_draft, d.is_read, d.created_at))
            .collect();
        let capsules = self
            .conn
            .prepare("SELECT title, user_letter, his_promise, sealed_at, unlock_at, opened_at FROM time_capsules")
            .ok()
            .and_then(|mut s| {
                s.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))
                    .ok()
                    .map(|rows| rows.flatten().collect())
            })
            .unwrap_or_default();
        let nodes = self
            .conn
            .prepare("SELECT kind, label, detail, emotion, weight, created_at FROM memory_nodes LIMIT 80")
            .ok()
            .and_then(|mut s| {
                s.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))
                    .ok()
                    .map(|rows| rows.flatten().collect())
            })
            .unwrap_or_default();
        let edges = self
            .conn
            .prepare("SELECT from_label, to_label, relation, strength, created_at FROM memory_edges LIMIT 120")
            .ok()
            .and_then(|mut s| {
                s.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
                    .ok()
                    .map(|rows| rows.flatten().collect())
            })
            .unwrap_or_default();
        let secrets_36 = self
            .list_secret_exchange()
            .into_iter()
            .map(|s| (s.stage, s.tier, s.question, s.user_answer, s.his_secret, s.unlocked_at))
            .collect();
        let intercepted = self
            .list_secrets()
            .into_iter()
            .map(|s| (s.secret_text, s.cover_text, s.mood, s.created_at))
            .collect();

        SyncBundle {
            schema: 1,
            device_id,
            exported_utc: Utc::now().to_rfc3339(),
            hormones: hormones.clone(),
            messages,
            memories,
            highlights,
            idiolect,
            dreams,
            capsules,
            nodes,
            edges,
            secrets_36,
            intercepted,
        }
    }

    /// 幂等合并远端灵魂包，绝不覆盖丢弃本地历史；返回新合入的条数及是否来自另一台设备
    pub fn import_sync_bundle(&self, bundle: &SyncBundle, local_h: &mut HormoneState) -> (usize, bool) {
        let local_dev = self.get_or_create_device_id();
        let from_other = !bundle.device_id.is_empty() && bundle.device_id != local_dev;
        let mut merged = 0usize;

        for m in &bundle.messages {
            let exists: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM messages WHERE role = ?1 AND content = ?2 AND created_at = ?3",
                    params![m.role, m.content, m.created_at],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if exists == 0 {
                if self
                    .conn
                    .execute(
                        "INSERT INTO messages (role, content, mood, created_at, inner_os) VALUES (?1, ?2, ?3, ?4, ?5)",
                        params![m.role, m.content, m.mood, m.created_at, m.inner_os],
                    )
                    .is_ok()
                {
                    merged += 1;
                }
            }
        }
        for (kind, content, dt) in &bundle.memories {
            let exists: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM memories WHERE content = ?1",
                    params![content],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if exists == 0 {
                let _ = self.conn.execute(
                    "INSERT INTO memories (kind, content, created_at) VALUES (?1, ?2, ?3)",
                    params![kind, content, dt],
                );
                merged += 1;
            }
        }
        for (content, react, dt) in &bundle.highlights {
            let exists: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM highlight_jar WHERE content = ?1",
                    params![content],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if exists == 0 {
                let _ = self.conn.execute(
                    "INSERT INTO highlight_jar (content, his_reaction, created_at) VALUES (?1, ?2, ?3)",
                    params![content, react, dt],
                );
                merged += 1;
            }
        }
        for (phrase, meaning, source, dt) in &bundle.idiolect {
            let _ = self.conn.execute(
                "INSERT OR IGNORE INTO idiolect (phrase, meaning, source, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![phrase, meaning, source, dt],
            );
        }
        for (title, content, mood, is_draft, is_read, dt) in &bundle.dreams {
            let exists: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM dreams WHERE title = ?1 AND created_at = ?2",
                    params![title, dt],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if exists == 0 {
                let _ = self.conn.execute(
                    "INSERT INTO dreams (title, content, mood, is_draft, is_read, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![title, content, mood, if *is_draft { 1 } else { 0 }, if *is_read { 1 } else { 0 }, dt],
                );
                merged += 1;
            }
        }
        for (title, ul, hp, sa, ua, oa) in &bundle.capsules {
            let exists: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM time_capsules WHERE title = ?1 AND sealed_at = ?2",
                    params![title, sa],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if exists == 0 {
                let _ = self.conn.execute(
                    "INSERT INTO time_capsules (title, user_letter, his_promise, sealed_at, unlock_at, opened_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![title, ul, hp, sa, ua, oa],
                );
                merged += 1;
            }
        }
        for (kind, label, detail, emotion, _, _) in &bundle.nodes {
            self.upsert_memory_node(kind, label, detail, emotion);
        }
        for (fl, tl, rel, _, _) in &bundle.edges {
            self.add_memory_edge(fl, tl, rel);
        }
        for (st, tier, q, ua, hs, dt) in &bundle.secrets_36 {
            let _ = self.conn.execute(
                "INSERT OR IGNORE INTO secret_exchange (stage, tier, question, user_answer, his_secret, unlocked_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![*st as i64, *tier as i64, q, ua, hs, dt],
            );
        }
        for (st, ct, mood, dt) in &bundle.intercepted {
            let exists: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM intercepted_secrets WHERE secret_text = ?1",
                    params![st],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            if exists == 0 {
                let _ = self.conn.execute(
                    "INSERT INTO intercepted_secrets (secret_text, cover_text, mood, created_at) VALUES (?1, ?2, ?3, ?4)",
                    params![st, ct, mood, dt],
                );
            }
        }

        // 激素与长期羁绊：保留更高的长期成长指标，并用更新的交互时刻同步实时情绪
        let r = &bundle.hormones;
        local_h.trust_base = local_h.trust_base.max(r.trust_base);
        local_h.intimacy = local_h.intimacy.max(r.intimacy);
        local_h.repair_count = local_h.repair_count.max(r.repair_count);
        if local_h.user_nickname.is_empty() && !r.user_nickname.is_empty() {
            local_h.user_nickname = r.user_nickname.clone();
        }
        if r.last_interaction_utc > local_h.last_interaction_utc {
            local_h.dopamine = r.dopamine;
            local_h.oxytocin = r.oxytocin;
            local_h.serotonin = r.serotonin;
            local_h.cortisol = r.cortisol;
            local_h.adrenaline = r.adrenaline;
            local_h.endorphin = r.endorphin;
            local_h.melatonin = r.melatonin;
            local_h.mood = r.mood;
            local_h.last_interaction_utc = r.last_interaction_utc;
        }
        let _ = self.save_hormones(local_h);
        (merged, from_other)
    }
}
