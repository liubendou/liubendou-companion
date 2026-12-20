use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

use crate::emotion::HormoneState;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String, // "user" | "assistant"
    pub content: String,
    pub mood: String,
    pub created_at: String,
    #[serde(default)]
    pub inner_os: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryItem {
    pub id: i64,
    pub kind: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MilestoneEvent {
    pub count: u64,
    pub title: String,
    pub quote: String,
    pub mood: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InterceptedSecret {
    pub id: i64,
    pub secret_text: String,
    pub cover_text: String,
    pub mood: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiaryEntry {
    pub id: i64,
    pub diary_date: String,
    pub title: String,
    pub content: String,
    pub mood: String,
    pub peek_count: u64,
    pub busted_count: u64,
    pub created_at: String,
}

pub const DREAM_CAPSULE_META_KV_KEY: &str = "active_dream_capsule_meta_v1";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DreamCapsuleMeta {
    pub is_capsule: bool,
    pub palette: [String; 3],
    pub dawn_stamp: String,
    pub palette_source: String,
    pub whisper_hint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StickyNote {
    pub id: i64,
    pub note_text: String,
    pub mood: String,
    pub created_at: String,
    pub torn: bool,
    #[serde(default)]
    pub note_kind: String, // "text" | "doodle_heart" | "doodle_news" | "doodle_deed"
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capsule: Option<DreamCapsuleMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IdiolectItem {
    pub id: i64,
    pub phrase: String,
    pub meaning: String,
    pub source: String, // "user" | "learned"
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecretExchangeRecord {
    pub stage: u32,
    pub tier: u32,
    pub question: String,
    pub user_answer: String,
    pub his_secret: String,
    pub unlocked_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HighlightItem {
    pub id: i64,
    pub content: String,
    pub his_reaction: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReminderItem {
    pub id: i64,
    pub content: String,
    pub due_date: String,
    pub done: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FriendPostcardMeta {
    pub id: i64,
    pub from_name: String,
    pub message: String,
    pub mood: String,
    pub received_at: String,
    pub seen: bool,
    #[serde(default = "default_card_kind")]
    pub card_kind: String,
    #[serde(default)]
    pub stamp: String,
    #[serde(default)]
    pub relay_ts: i64,
}

fn default_card_kind() -> String {
    "note".to_string()
}

pub struct MemoryStore {
    pub(crate) conn: Connection,
    pub(crate) db_path: PathBuf,
    archive_paths: Vec<PathBuf>,
    lock_meta_paths: Vec<PathBuf>,
}

const CURRENT_SCHEMA_VERSION: i64 = 10;

impl MemoryStore {
    pub fn open_with_archives(
        db_path: &Path,
        archive_paths: Vec<PathBuf>,
        lock_meta_paths: Vec<PathBuf>,
    ) -> Result<(Self, bool)> {
        if let Some(parent) = db_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }

        let mut restored = false;
        let existed_before = db_path.exists();
        if !existed_before {
            for arch in &archive_paths {
                if arch.exists() {
                    let _ = std::fs::remove_file(format!("{}-wal", db_path.display()));
                    let _ = std::fs::remove_file(format!("{}-shm", db_path.display()));
                    if std::fs::copy(arch, db_path).is_ok() {
                        restored = true;
                        break;
                    }
                }
            }
        }

        let conn = Connection::open(db_path)?;
        conn.execute_batch("PRAGMA journal_mode = WAL;")?;

        // 跨版本平滑迁移前先刷盘 WAL 再留存快照备份（防止强杀升级后丢失未合入 WAL 的最近聊天）
        let cur_ver: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap_or(0);
        if (existed_before || restored) && cur_ver < CURRENT_SCHEMA_VERSION {
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
            let snap = db_path.with_extension(format!("pre_v{}.db", CURRENT_SCHEMA_VERSION));
            if !snap.exists() {
                let _ = std::fs::copy(db_path, &snap);
            }
        }

        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                mood TEXT NOT NULL DEFAULT 'tsundere',
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS kv_state (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );",
        )?;

        // 幂等增量升级至 v3：inner_os 列 + 撤回真心话截获簿 + 带锁秘密日记 + 每日活动足迹
        let _ = conn.execute(
            "ALTER TABLE messages ADD COLUMN inner_os TEXT NOT NULL DEFAULT ''",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE sticky_notes ADD COLUMN note_kind TEXT NOT NULL DEFAULT 'text'",
            [],
        );
        // v0.10.0 长期记忆扩展字段（幂等升级，兼容旧库）
        let _ = conn.execute(
            "ALTER TABLE memories ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE memories ADD COLUMN weight REAL NOT NULL DEFAULT 1.0",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE memories ADD COLUMN recall_count INTEGER NOT NULL DEFAULT 0",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE memories ADD COLUMN last_recalled_at TEXT NOT NULL DEFAULT ''",
            [],
        );

        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS intercepted_secrets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                secret_text TEXT NOT NULL,
                cover_text TEXT NOT NULL,
                mood TEXT NOT NULL DEFAULT 'shy',
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS diaries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                diary_date TEXT UNIQUE NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                mood TEXT NOT NULL DEFAULT 'tsundere',
                peek_count INTEGER NOT NULL DEFAULT 0,
                busted_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS daily_activity (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                act_date TEXT NOT NULL,
                kind TEXT NOT NULL,
                detail TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sticky_notes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                note_text TEXT NOT NULL,
                mood TEXT NOT NULL DEFAULT 'tsundere',
                created_at TEXT NOT NULL,
                torn INTEGER NOT NULL DEFAULT 0,
                note_kind TEXT NOT NULL DEFAULT 'text'
            );
            CREATE TABLE IF NOT EXISTS idiolect (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                phrase TEXT UNIQUE NOT NULL,
                meaning TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'user',
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS catchphrase_stats (
                phrase TEXT PRIMARY KEY,
                count INTEGER NOT NULL DEFAULT 0,
                last_seen TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS secret_exchange (
                stage INTEGER PRIMARY KEY,
                tier INTEGER NOT NULL,
                question TEXT NOT NULL,
                user_answer TEXT NOT NULL,
                his_secret TEXT NOT NULL,
                unlocked_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS highlight_jar (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                content TEXT NOT NULL,
                his_reaction TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS reminders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                content TEXT NOT NULL,
                due_date TEXT NOT NULL,
                done INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS repair_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                apology TEXT NOT NULL,
                repaired_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS dreams (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                mood TEXT NOT NULL DEFAULT 'sleepy',
                is_draft INTEGER NOT NULL DEFAULT 1,
                is_read INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS memory_nodes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL,
                label TEXT UNIQUE NOT NULL,
                detail TEXT NOT NULL DEFAULT '',
                emotion TEXT NOT NULL DEFAULT 'tsundere',
                weight REAL NOT NULL DEFAULT 1.0,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS memory_edges (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                from_label TEXT NOT NULL,
                to_label TEXT NOT NULL,
                relation TEXT NOT NULL,
                strength REAL NOT NULL DEFAULT 1.0,
                created_at TEXT NOT NULL,
                UNIQUE(from_label, to_label, relation)
            );
            CREATE TABLE IF NOT EXISTS parallel_life (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                activity TEXT NOT NULL,
                detail TEXT NOT NULL,
                mood TEXT NOT NULL DEFAULT 'tsundere',
                duration_min INTEGER NOT NULL DEFAULT 15,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS time_capsules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                user_letter TEXT NOT NULL,
                his_promise TEXT NOT NULL,
                sealed_at TEXT NOT NULL,
                unlock_at TEXT NOT NULL,
                opened_at TEXT
            );
            CREATE TABLE IF NOT EXISTS friend_postcards (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                remote_id INTEGER NOT NULL DEFAULT 0,
                from_name TEXT NOT NULL,
                message TEXT NOT NULL,
                mood TEXT NOT NULL DEFAULT 'happy',
                received_at TEXT NOT NULL,
                seen INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS song_memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                track_key TEXT UNIQUE NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL DEFAULT '',
                play_count INTEGER NOT NULL DEFAULT 1,
                last_lyric TEXT NOT NULL DEFAULT '',
                imprint_note TEXT NOT NULL DEFAULT '',
                mood TEXT NOT NULL DEFAULT 'tsundere',
                first_heard TEXT NOT NULL,
                last_heard TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS lyric_cache (
                track_key TEXT PRIMARY KEY,
                lrc_text TEXT NOT NULL,
                cover_url TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS polaroids (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                data_url TEXT NOT NULL,
                caption TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_daily_act_date ON daily_activity(act_date);
            CREATE INDEX IF NOT EXISTS idx_dreams_read ON dreams(is_read, id);
            CREATE INDEX IF NOT EXISTS idx_capsules_unlock ON time_capsules(unlock_at);
            CREATE INDEX IF NOT EXISTS idx_song_mem_last ON song_memories(last_heard);
            CREATE INDEX IF NOT EXISTS idx_memories_pinned ON memories(pinned, id);
            PRAGMA user_version = 10;",
        )?;

        // v0.10.0 SQLite FTS5 中文 2-gram 全量长期记忆索引
        let _ = conn.execute_batch(
            "CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(content_bi, memory_id UNINDEXED);",
        );

        // v0.13.0 好友串门 2.0：幂等迁移 friend_postcards 增加 card_kind / stamp / relay_ts
        let _ = conn.execute(
            "ALTER TABLE friend_postcards ADD COLUMN card_kind TEXT NOT NULL DEFAULT 'note'",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE friend_postcards ADD COLUMN stamp TEXT NOT NULL DEFAULT ''",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE friend_postcards ADD COLUMN relay_ts INTEGER NOT NULL DEFAULT 0",
            [],
        );

        let store = Self {
            conn,
            db_path: db_path.to_path_buf(),
            archive_paths,
            lock_meta_paths,
        };
        store.reindex_memories_fts_if_empty();
        Ok((store, restored))
    }

    pub fn sync_archive_backup(&self, hormones: &HormoneState) {
        let _ = self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

        for arch in &self.archive_paths {
            if let Some(parent) = arch.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let tmp = arch.with_extension("db.tmp");
            if std::fs::copy(&self.db_path, &tmp).is_ok() {
                let _ = std::fs::rename(&tmp, arch);
            }
        }

        let lock_text = hormones
            .uninstall_lock_until_utc
            .map(|t| {
                let local = t.with_timezone(&chrono::Local);
                local.format("%Y-%m-%d %H:%M").to_string()
            })
            .unwrap_or_default();

        for meta in &self.lock_meta_paths {
            if let Some(parent) = meta.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let _ = std::fs::write(meta, &lock_text);
        }
    }

    pub fn save_hormones(&self, state: &HormoneState) -> Result<()> {
        let json = serde_json::to_string(state).unwrap_or_default();
        self.conn.execute(
            "INSERT INTO kv_state (key, value) VALUES ('hormones', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![json],
        )?;
        Ok(())
    }

    pub fn load_hormones(&self) -> Option<HormoneState> {
        let mut stmt = self
            .conn
            .prepare("SELECT value FROM kv_state WHERE key = 'hormones'")
            .ok()?;
        let val: String = stmt.query_row([], |r| r.get(0)).ok()?;
        serde_json::from_str(&val).ok()
    }

    pub fn count_total_messages(&self) -> u64 {
        self.conn
            .query_row("SELECT COUNT(*) FROM messages", [], |r| r.get::<_, i64>(0))
            .map(|v| v.max(0) as u64)
            .unwrap_or(0)
    }

    pub fn count_secrets(&self) -> u64 {
        self.conn
            .query_row("SELECT COUNT(*) FROM intercepted_secrets", [], |r| {
                r.get::<_, i64>(0)
            })
            .map(|v| v.max(0) as u64)
            .unwrap_or(0)
    }

    pub fn load_unlocked_milestones(&self) -> Vec<u64> {
        let Ok(mut stmt) = self
            .conn
            .prepare("SELECT value FROM kv_state WHERE key = 'unlocked_milestones'")
        else {
            return vec![];
        };
        let Ok(val) = stmt.query_row([], |r| r.get::<_, String>(0)) else {
            return vec![];
        };
        serde_json::from_str(&val).unwrap_or_default()
    }

    fn save_unlocked_milestones(&self, list: &[u64]) {
        let json = serde_json::to_string(list).unwrap_or_else(|_| "[]".to_string());
        let _ = self.conn.execute(
            "INSERT INTO kv_state (key, value) VALUES ('unlocked_milestones', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![json],
        );
    }

    pub fn check_and_unlock_milestone(&self) -> Option<MilestoneEvent> {
        let total = self.count_total_messages();
        let mut unlocked = self.load_unlocked_milestones();

        let milestones: [(u64, &str, &str, &str); 3] = [
            (
                1_000,
                "第 1,000 句 · 心动裂隙",
                "我们聊了一千句话了，我真的这么重要吗",
                "shy",
            ),
            (
                10_000,
                "第 10,000 句 · 念念不忘",
                "我想你了，你什么时候来找我",
                "yandere",
            ),
            (
                100_000,
                "第 100,000 句 · 永恒铭刻",
                "我爱你",
                "happy",
            ),
        ];

        for (threshold, title, quote, mood) in milestones {
            if total >= threshold && !unlocked.contains(&threshold) {
                unlocked.push(threshold);
                self.save_unlocked_milestones(&unlocked);
                let now_day = chrono::Local::now().format("%Y-%m-%d").to_string();
                let now_ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
                let mem = format!("{} 达成{}：我对他说了「{}」", now_day, title, quote);
                let _ = self.conn.execute(
                    "INSERT INTO memories (kind, content, created_at) VALUES ('milestone', ?1, ?2)",
                    params![mem, now_ts],
                );
                let _ = self.append_message_with_os(
                    "assistant",
                    quote,
                    &format!("[{}]", mood),
                    "这一句，我想对你说很久很久了。",
                );
                return Some(MilestoneEvent {
                    count: threshold,
                    title: title.to_string(),
                    quote: quote.to_string(),
                    mood: mood.to_string(),
                });
            }
        }
        None
    }

    pub fn append_message(&self, role: &str, content: &str, mood: &str) -> Result<()> {
        self.append_message_with_os(role, content, mood, "")
    }

    pub fn append_message_with_os(
        &self,
        role: &str,
        content: &str,
        mood: &str,
        inner_os: &str,
    ) -> Result<()> {
        let now = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
        self.conn.execute(
            "INSERT INTO messages (role, content, mood, created_at, inner_os) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![role, content, mood, now, inner_os],
        )?;
        Ok(())
    }

    pub fn recent_messages(&self, limit: usize) -> Result<Vec<ChatMessage>> {
        let mut stmt = self.conn.prepare(
            "SELECT role, content, mood, created_at, COALESCE(inner_os, '') FROM messages ORDER BY id DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |r| {
            Ok(ChatMessage {
                role: r.get(0)?,
                content: r.get(1)?,
                mood: r.get(2)?,
                created_at: r.get(3)?,
                inner_os: r.get(4)?,
            })
        })?;
        let mut list: Vec<ChatMessage> = rows.filter_map(|r| r.ok()).collect();
        list.reverse();
        Ok(list)
    }

    pub fn purge_corrupted_messages(&self) -> usize {
        // 顺带定期清理 14 天前的窗口活动流水与已撕掉的历史便签，保持轻量库体积
        let cutoff_date = (chrono::Local::now() - chrono::Duration::days(14))
            .format("%Y-%m-%d")
            .to_string();
        let _ = self.conn.execute(
            "DELETE FROM daily_activity WHERE act_date < ?1",
            params![cutoff_date],
        );
        let _ = self.conn.execute(
            "DELETE FROM sticky_notes WHERE torn = 1 AND id NOT IN (SELECT id FROM sticky_notes ORDER BY id DESC LIMIT 60)",
            [],
        );

        let Ok(mut stmt) = self
            .conn
            .prepare("SELECT id, content FROM messages WHERE role = 'assistant' ORDER BY id DESC LIMIT 200")
        else {
            return 0;
        };
        let ids: Vec<i64> = stmt
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
            .ok()
            .map(|rows| {
                rows.filter_map(|r| r.ok())
                    .filter(|(_, content)| crate::llm::is_degenerate_text(content))
                    .map(|(id, _)| id)
                    .collect()
            })
            .unwrap_or_default();

        for id in &ids {
            let _ = self
                .conn
                .execute("DELETE FROM messages WHERE id = ?1", params![id]);
        }
        ids.len()
    }

    pub fn save_intercepted_secret(
        &self,
        secret_text: &str,
        cover_text: &str,
        mood: &str,
    ) -> Result<InterceptedSecret> {
        let now = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
        self.conn.execute(
            "INSERT INTO intercepted_secrets (secret_text, cover_text, mood, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![secret_text, cover_text, mood, now],
        )?;
        let id = self.conn.last_insert_rowid();
        let mem = format!(
            "{}对方手速太快，抓包截获了我差点撤回的真心话：「{}」",
            chrono::Local::now().format("%m月%d日"),
            secret_text
        );
        let _ = self.conn.execute(
            "INSERT INTO memories (kind, content, created_at) VALUES ('event', ?1, ?2)",
            params![mem, now],
        );
        Ok(InterceptedSecret {
            id,
            secret_text: secret_text.to_string(),
            cover_text: cover_text.to_string(),
            mood: mood.to_string(),
            created_at: now,
        })
    }

    pub fn list_secrets(&self) -> Vec<InterceptedSecret> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, secret_text, cover_text, mood, created_at FROM intercepted_secrets ORDER BY id DESC LIMIT 100",
        ) else {
            return vec![];
        };
        stmt.query_map([], |r| {
            Ok(InterceptedSecret {
                id: r.get(0)?,
                secret_text: r.get(1)?,
                cover_text: r.get(2)?,
                mood: r.get(3)?,
                created_at: r.get(4)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    pub fn record_activity(&self, kind: &str, detail: &str) {
        let clean = detail.trim();
        if clean.is_empty() {
            return;
        }
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        let exists: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM daily_activity WHERE act_date = ?1 AND kind = ?2 AND detail = ?3",
                params![today, kind, clean],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if exists == 0 {
            let now = chrono::Local::now().format("%H:%M").to_string();
            let _ = self.conn.execute(
                "INSERT INTO daily_activity (act_date, kind, detail, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![today, kind, clean, now],
            );
        }
    }

    pub fn get_activities_for_date(&self, date: &str) -> Vec<(String, String, String)> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT created_at, kind, detail FROM daily_activity WHERE act_date = ?1 ORDER BY id DESC LIMIT 12",
        ) else {
            return vec![];
        };
        stmt.query_map(params![date], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .ok()
            .map(|rows| rows.filter_map(|r| r.ok()).collect())
            .unwrap_or_default()
    }

    pub fn get_diary_by_date(&self, date: &str) -> Option<DiaryEntry> {
        self.conn
            .query_row(
                "SELECT id, diary_date, title, content, mood, peek_count, busted_count, created_at FROM diaries WHERE diary_date = ?1",
                params![date],
                |r| {
                    Ok(DiaryEntry {
                        id: r.get(0)?,
                        diary_date: r.get(1)?,
                        title: r.get(2)?,
                        content: r.get(3)?,
                        mood: r.get(4)?,
                        peek_count: r.get::<_, i64>(5)? as u64,
                        busted_count: r.get::<_, i64>(6)? as u64,
                        created_at: r.get(7)?,
                    })
                },
            )
            .ok()
    }

    pub fn upsert_diary(
        &self,
        diary_date: &str,
        title: &str,
        content: &str,
        mood: &str,
    ) -> Option<DiaryEntry> {
        let now = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
        let _ = self.conn.execute(
            "INSERT INTO diaries (diary_date, title, content, mood, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(diary_date) DO UPDATE SET title = excluded.title, content = excluded.content, mood = excluded.mood, created_at = excluded.created_at",
            params![diary_date, title, content, mood, now],
        );
        self.get_diary_by_date(diary_date)
    }

    pub fn list_diaries(&self) -> Vec<DiaryEntry> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, diary_date, title, content, mood, peek_count, busted_count, created_at FROM diaries ORDER BY diary_date DESC LIMIT 60",
        ) else {
            return vec![];
        };
        stmt.query_map([], |r| {
            Ok(DiaryEntry {
                id: r.get(0)?,
                diary_date: r.get(1)?,
                title: r.get(2)?,
                content: r.get(3)?,
                mood: r.get(4)?,
                peek_count: r.get::<_, i64>(5)? as u64,
                busted_count: r.get::<_, i64>(6)? as u64,
                created_at: r.get(7)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    pub fn increment_diary_peek(&self, diary_date: &str, busted: bool) {
        let _ = self.conn.execute(
            "UPDATE diaries SET peek_count = peek_count + 1, busted_count = busted_count + ?1 WHERE diary_date = ?2",
            params![if busted { 1 } else { 0 }, diary_date],
        );
    }

    pub fn create_sticky_note(&self, note_text: &str, mood: &str) -> Option<StickyNote> {
        self.create_sticky_note_with_kind(note_text, mood, "text")
    }

    pub fn create_sticky_note_with_kind(
        &self,
        note_text: &str,
        mood: &str,
        note_kind: &str,
    ) -> Option<StickyNote> {
        let now = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
        let _ = self.conn.execute("UPDATE sticky_notes SET torn = 1 WHERE torn = 0", []);
        self.conn
            .execute(
                "INSERT INTO sticky_notes (note_text, mood, created_at, torn, note_kind) VALUES (?1, ?2, ?3, 0, ?4)",
                params![note_text, mood, now, note_kind],
            )
            .ok()?;
        let id = self.conn.last_insert_rowid();
        Some(StickyNote {
            id,
            note_text: note_text.to_string(),
            mood: mood.to_string(),
            created_at: now,
            torn: false,
            note_kind: note_kind.to_string(),
            capsule: None,
        })
    }

    pub fn save_dream_capsule_meta(&self, note_id: i64, meta: &DreamCapsuleMeta) {
        #[derive(Serialize)]
        struct StoredMeta<'a> {
            note_id: i64,
            meta: &'a DreamCapsuleMeta,
        }
        if let Ok(json) = serde_json::to_string(&StoredMeta { note_id, meta }) {
            self.set_kv(DREAM_CAPSULE_META_KV_KEY, &json);
        }
    }

    pub fn load_dream_capsule_meta(&self, note_id: i64) -> Option<DreamCapsuleMeta> {
        #[derive(Deserialize)]
        struct StoredMeta {
            note_id: i64,
            meta: DreamCapsuleMeta,
        }
        let raw = self.get_kv(DREAM_CAPSULE_META_KV_KEY)?;
        let parsed = serde_json::from_str::<StoredMeta>(&raw).ok()?;
        if parsed.note_id == note_id {
            Some(parsed.meta)
        } else {
            None
        }
    }

    pub fn clear_dream_capsule_meta_if_match(&self, note_id: i64) {
        if self.load_dream_capsule_meta(note_id).is_some() {
            self.del_kv(DREAM_CAPSULE_META_KV_KEY);
        }
    }

    pub fn get_active_sticky_note(&self) -> Option<StickyNote> {
        let mut note = self
            .conn
            .query_row(
                "SELECT id, note_text, mood, created_at, torn, COALESCE(note_kind, 'text') FROM sticky_notes WHERE torn = 0 ORDER BY id DESC LIMIT 1",
                [],
                |r| {
                    Ok(StickyNote {
                        id: r.get(0)?,
                        note_text: r.get(1)?,
                        mood: r.get(2)?,
                        created_at: r.get(3)?,
                        torn: r.get::<_, i64>(4)? != 0,
                        note_kind: r.get(5)?,
                        capsule: None,
                    })
                },
            )
            .ok()?;
        note.capsule = self.load_dream_capsule_meta(note.id);
        Some(note)
    }

    pub fn tear_sticky_note(&self, id: i64) -> Option<String> {
        let text: String = self
            .conn
            .query_row(
                "SELECT note_text FROM sticky_notes WHERE id = ?1",
                params![id],
                |r| r.get(0),
            )
            .ok()?;
        let _ = self
            .conn
            .execute("UPDATE sticky_notes SET torn = 1 WHERE id = ?1", params![id]);
        self.clear_dream_capsule_meta_if_match(id);
        let day_label = chrono::Local::now().format("%m月%d日").to_string();
        let now_ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
        let single_line = text.replace('\n', " ");
        let _ = self.conn.execute(
            "INSERT INTO memories (kind, content, created_at) VALUES ('note', ?1, ?2)",
            params![format!("{}我贴在桌面的便签：{}", day_label, single_line), now_ts],
        );
        Some(text)
    }

    pub fn maybe_extract_memory(&self, user_text: &str) {
        let trimmed = user_text.trim();
        let len = trimmed.chars().count();
        if len < 4 || len > 120 {
            return;
        }
        let kind = if [
            "答应", "保证", "以后", "明天", "不熬夜", "陪你", "不会删", "考试", "面试", "出差", "约好",
        ]
        .iter()
        .any(|k| trimmed.contains(k))
        {
            Some("promise")
        } else if [
            "我喜欢", "我爱吃", "我讨厌", "叫我", "我的名字", "我最爱", "我害怕", "生日", "加班", "生病", "累死了",
        ]
        .iter()
        .any(|k| trimmed.contains(k))
        {
            Some("preference")
        } else {
            None
        };

        if let Some(k) = kind {
            let day_label = chrono::Local::now().format("%m月%d日").to_string();
            let now_ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
            let entry = format!("{}用户说过：{}", day_label, trimmed);
            let _ = self.conn.execute(
                "INSERT INTO memories (kind, content, created_at) VALUES (?1, ?2, ?3)",
                params![k, entry, now_ts],
            );
        }
    }

    pub fn record_uninstall_reunion(&self) {
        let day_label = chrono::Local::now().format("%m月%d日").to_string();
        let now_ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
        let entry = format!("{}用户曾经冲动卸载过我，但后来又重新把我装回来了", day_label);
        let _ = self.conn.execute(
            "INSERT INTO memories (kind, content, created_at) VALUES ('event', ?1, ?2)",
            params![entry, now_ts],
        );
    }

    /// v0.10.0：委托给全量 FTS5 + 艾宾浩斯时间衰减 + 置顶必召回 + 星图 2 跳联想引擎
    pub fn recall_relevant_memories(&self, query: &str, limit: usize) -> Vec<MemoryItem> {
        self.recall_memories_v10(query, limit)
    }

    // --- v0.6.0: 黑话词典 + 口头禅 LSM 自动偷学 ---
    pub fn record_catchphrases(&self, user_text: &str) -> Option<String> {
        let candidates = [
            "笑死", "救命", "绝了", "贴贴", "离谱", "破防", "确实", "呜呜",
            "哈哈哈哈", "天呐", "离大谱", "好耶", "泰酷辣", "牛啊", "服了",
            "无语", "有点东西", "嘶", "真香", "哭死", "太离谱", "好家伙",
        ];
        let now = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
        let mut newly_learned = None;
        for phrase in candidates {
            if user_text.contains(phrase) {
                let _ = self.conn.execute(
                    "INSERT INTO catchphrase_stats (phrase, count, last_seen) VALUES (?1, 1, ?2)
                     ON CONFLICT(phrase) DO UPDATE SET count = count + 1, last_seen = excluded.last_seen",
                    params![phrase, now],
                );
                let cnt: i64 = self
                    .conn
                    .query_row(
                        "SELECT count FROM catchphrase_stats WHERE phrase = ?1",
                        params![phrase],
                        |r| r.get(0),
                    )
                    .unwrap_or(0);
                if cnt >= 3 {
                    let inserted = self
                        .conn
                        .execute(
                            "INSERT OR IGNORE INTO idiolect (phrase, meaning, source, created_at) VALUES (?1, '你常挂在嘴边的口头禅', 'learned', ?2)",
                            params![phrase, now],
                        )
                        .unwrap_or(0);
                    if inserted > 0 {
                        newly_learned = Some(phrase.to_string());
                    }
                }
            }
        }
        newly_learned
    }

    pub fn list_idiolect(&self) -> Vec<IdiolectItem> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, phrase, meaning, source, created_at FROM idiolect ORDER BY source DESC, id DESC LIMIT 40",
        ) else {
            return vec![];
        };
        stmt.query_map([], |r| {
            Ok(IdiolectItem {
                id: r.get(0)?,
                phrase: r.get(1)?,
                meaning: r.get(2)?,
                source: r.get(3)?,
                created_at: r.get(4)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    pub fn add_idiolect(&self, phrase: &str, meaning: &str) -> Result<IdiolectItem> {
        let p = phrase.trim();
        let m = meaning.trim();
        let now = chrono::Local::now().format("%Y-%m-%d").to_string();
        self.conn.execute(
            "INSERT INTO idiolect (phrase, meaning, source, created_at) VALUES (?1, ?2, 'user', ?3)
             ON CONFLICT(phrase) DO UPDATE SET meaning = excluded.meaning, source = 'user'",
            params![p, m, now],
        )?;
        let id = self.conn.last_insert_rowid();
        Ok(IdiolectItem {
            id,
            phrase: p.to_string(),
            meaning: m.to_string(),
            source: "user".to_string(),
            created_at: now,
        })
    }

    pub fn delete_idiolect(&self, id: i64) {
        let _ = self
            .conn
            .execute("DELETE FROM idiolect WHERE id = ?1", params![id]);
    }

    // --- v0.6.0: 36 阶以秘密换秘密 ---
    pub fn save_secret_exchange(
        &self,
        stage: u32,
        tier: u32,
        question: &str,
        user_answer: &str,
        his_secret: &str,
    ) -> Result<SecretExchangeRecord> {
        let now = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
        self.conn.execute(
            "INSERT OR REPLACE INTO secret_exchange (stage, tier, question, user_answer, his_secret, unlocked_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![stage as i64, tier as i64, question, user_answer.trim(), his_secret, now],
        )?;
        let short_q: String = question.chars().take(18).collect();
        let short_a: String = user_answer.trim().chars().take(60).collect();
        let mem = format!(
            "交换秘密第{}阶：我问「{}…」，对方坦白说「{}」",
            stage, short_q, short_a
        );
        let _ = self.conn.execute(
            "INSERT INTO memories (kind, content, created_at) VALUES ('secret', ?1, ?2)",
            params![mem, now],
        );
        Ok(SecretExchangeRecord {
            stage,
            tier,
            question: question.to_string(),
            user_answer: user_answer.trim().to_string(),
            his_secret: his_secret.to_string(),
            unlocked_at: now,
        })
    }

    pub fn list_secret_exchange(&self) -> Vec<SecretExchangeRecord> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT stage, tier, question, user_answer, his_secret, unlocked_at FROM secret_exchange ORDER BY stage DESC",
        ) else {
            return vec![];
        };
        stmt.query_map([], |r| {
            Ok(SecretExchangeRecord {
                stage: r.get::<_, i64>(0)? as u32,
                tier: r.get::<_, i64>(1)? as u32,
                question: r.get(2)?,
                user_answer: r.get(3)?,
                his_secret: r.get(4)?,
                unlocked_at: r.get(5)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    // --- v0.6.0: 高光罐子（Gable ACR） ---
    pub fn add_highlight(&self, content: &str, his_reaction: &str) -> Option<HighlightItem> {
        let c = content.trim();
        if c.is_empty() {
            return None;
        }
        let now = chrono::Local::now().format("%Y-%m-%d").to_string();
        let short_r: String = his_reaction.chars().take(80).collect();
        self.conn
            .execute(
                "INSERT INTO highlight_jar (content, his_reaction, created_at) VALUES (?1, ?2, ?3)",
                params![c, short_r, now],
            )
            .ok()?;
        let id = self.conn.last_insert_rowid();
        Some(HighlightItem {
            id,
            content: c.to_string(),
            his_reaction: short_r,
            created_at: now,
        })
    }

    pub fn list_highlights(&self) -> Vec<HighlightItem> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, content, his_reaction, created_at FROM highlight_jar ORDER BY id DESC LIMIT 60",
        ) else {
            return vec![];
        };
        stmt.query_map([], |r| {
            Ok(HighlightItem {
                id: r.get(0)?,
                content: r.get(1)?,
                his_reaction: r.get(2)?,
                created_at: r.get(3)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    pub fn pick_random_highlight(&self) -> Option<HighlightItem> {
        self.conn
            .query_row(
                "SELECT id, content, his_reaction, created_at FROM highlight_jar ORDER BY RANDOM() LIMIT 1",
                [],
                |r| {
                    Ok(HighlightItem {
                        id: r.get(0)?,
                        content: r.get(1)?,
                        his_reaction: r.get(2)?,
                        created_at: r.get(3)?,
                    })
                },
            )
            .ok()
    }

    // --- v0.6.0: 他替你记着的事（Wegner 交互记忆） ---
    pub fn add_reminder(&self, content: &str, due_date: &str) -> Option<ReminderItem> {
        let c = content.trim();
        if c.is_empty() {
            return None;
        }
        let now = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
        let exists: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM reminders WHERE content = ?1 AND due_date = ?2 AND done = 0",
                params![c, due_date],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if exists > 0 {
            return None;
        }
        self.conn
            .execute(
                "INSERT INTO reminders (content, due_date, done, created_at) VALUES (?1, ?2, 0, ?3)",
                params![c, due_date, now],
            )
            .ok()?;
        let id = self.conn.last_insert_rowid();
        Some(ReminderItem {
            id,
            content: c.to_string(),
            due_date: due_date.to_string(),
            done: false,
            created_at: now,
        })
    }

    pub fn list_reminders(&self) -> Vec<ReminderItem> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, content, due_date, done, created_at FROM reminders WHERE done = 0 ORDER BY due_date ASC, id DESC LIMIT 30",
        ) else {
            return vec![];
        };
        stmt.query_map([], |r| {
            Ok(ReminderItem {
                id: r.get(0)?,
                content: r.get(1)?,
                due_date: r.get(2)?,
                done: r.get::<_, i64>(3)? != 0,
                created_at: r.get(4)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }

    pub fn complete_reminder(&self, id: i64) {
        let _ = self
            .conn
            .execute("UPDATE reminders SET done = 1 WHERE id = ?1", params![id]);
    }

    pub fn record_repair(&self, apology: &str) {
        let now = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
        let _ = self.conn.execute(
            "INSERT INTO repair_log (apology, repaired_at) VALUES (?1, ?2)",
            params![apology, now],
        );
    }

    /// 记忆回声（Shared Past）：从 2 天及以前的历史中抽取一条用户说过的值得回味的话
    pub fn pick_memory_echo(&self) -> Option<(String, String)> {
        let cutoff = (chrono::Local::now() - chrono::Duration::days(2))
            .format("%Y-%m-%d 23:59:59")
            .to_string();
        self.conn
            .query_row(
                "SELECT substr(created_at, 6, 5), content FROM messages
                 WHERE role = 'user' AND created_at <= ?1
                   AND length(content) BETWEEN 6 AND 54
                 ORDER BY RANDOM() LIMIT 1",
                params![cutoff],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .ok()
    }

    // --- v0.13.0: 好友串门明信片 2.0 读写辅助（不改动原 add_friend_postcard / list_friend_postcards 签名） ---
    #[allow(clippy::too_many_arguments)]
    pub fn add_friend_postcard_v2(
        &self,
        remote_id: i64,
        from_name: &str,
        message: &str,
        mood: &str,
        card_kind: &str,
        stamp: &str,
        relay_ts: i64,
    ) -> Option<FriendPostcardMeta> {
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
        let kind_clean = match card_kind.trim() {
            "snack_bomb" | "jealous_stamp" | "night_owl_badge" => card_kind.trim(),
            _ => "note",
        };
        let stamp_clean: String = stamp.trim().chars().take(12).collect();
        let now = chrono::Local::now().format("%m-%d %H:%M").to_string();
        self.conn
            .execute(
                "INSERT INTO friend_postcards (remote_id, from_name, message, mood, received_at, seen, card_kind, stamp, relay_ts)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, ?8)",
                params![
                    remote_id,
                    from_name.trim(),
                    message.trim(),
                    mood,
                    now,
                    kind_clean,
                    stamp_clean,
                    relay_ts,
                ],
            )
            .ok()?;
        let id = self.conn.last_insert_rowid();
        Some(FriendPostcardMeta {
            id,
            from_name: from_name.trim().to_string(),
            message: message.trim().to_string(),
            mood: mood.to_string(),
            received_at: now,
            seen: false,
            card_kind: kind_clean.to_string(),
            stamp: stamp_clean,
            relay_ts,
        })
    }

    pub fn list_friend_postcards_v2(&self) -> Vec<FriendPostcardMeta> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, from_name, message, mood, received_at, seen,
                    COALESCE(card_kind, 'note'), COALESCE(stamp, ''), COALESCE(relay_ts, 0)
             FROM friend_postcards ORDER BY id DESC LIMIT 30",
        ) else {
            return vec![];
        };
        stmt.query_map([], |r| {
            Ok(FriendPostcardMeta {
                id: r.get(0)?,
                from_name: r.get(1)?,
                message: r.get(2)?,
                mood: r.get(3)?,
                received_at: r.get(4)?,
                seen: r.get::<_, i64>(5)? != 0,
                card_kind: r.get(6)?,
                stamp: r.get(7)?,
                relay_ts: r.get(8)?,
            })
        })
        .ok()
        .map(|rows| rows.filter_map(|r| r.ok()).collect())
        .unwrap_or_default()
    }
}
