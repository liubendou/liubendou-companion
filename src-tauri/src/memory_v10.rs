//! v0.10.0 真·十万句长期记忆引擎：
//! - 替代旧版 `LIMIT 40` 截断：基于 SQLite 内置 FTS5（`-DSQLITE_ENABLE_FTS5`）+ 中文 2-gram 分词全量索引
//! - 综合排序：置顶记忆永不遗忘（+1000） + FTS5 BM25 相关度 + 艾宾浩斯时间衰减（被召回越多越稳固） + 类型权重
//! - 关系星图 2 跳联想：命中关键节点时额外带出 1 条关联星辰细节
//! - 完整记忆档案馆 CRUD（搜索 / 筛选 / 新增 / 编辑 / 置顶 / 删除）+ 一键手动快照

use chrono::{Local, NaiveDateTime};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

use crate::memory::{MemoryItem, MemoryStore};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryRecord {
    pub id: i64,
    pub kind: String,
    pub content: String,
    pub pinned: bool,
    pub weight: f64,
    pub recall_count: u64,
    pub created_at: String,
    pub last_recalled_at: String,
}

fn is_cjk(c: char) -> bool {
    ('\u{4E00}'..='\u{9FFF}').contains(&c) || ('\u{3400}'..='\u{4DBF}').contains(&c)
}

/// 将中文连续字符拆为重叠 2-gram，同时保留长度 >=2 的英文/数字词，供 SQLite FTS5 全量高速检索
pub fn to_bigram_text(text: &str) -> String {
    let mut tokens: Vec<String> = Vec::new();
    let mut cjk_run: Vec<char> = Vec::new();
    let mut ascii_run = String::new();

    let flush_cjk = |run: &mut Vec<char>, out: &mut Vec<String>| {
        if run.len() == 1 {
            out.push(run[0].to_string());
        } else if run.len() >= 2 {
            for w in run.windows(2) {
                let mut s = String::with_capacity(8);
                s.push(w[0]);
                s.push(w[1]);
                out.push(s);
            }
        }
        run.clear();
    };
    let flush_ascii = |run: &mut String, out: &mut Vec<String>| {
        if run.len() >= 2 {
            out.push(run.to_lowercase());
        }
        run.clear();
    };

    for ch in text.chars() {
        if is_cjk(ch) {
            flush_ascii(&mut ascii_run, &mut tokens);
            cjk_run.push(ch);
        } else if ch.is_ascii_alphanumeric() {
            flush_cjk(&mut cjk_run, &mut tokens);
            ascii_run.push(ch);
        } else {
            flush_cjk(&mut cjk_run, &mut tokens);
            flush_ascii(&mut ascii_run, &mut tokens);
        }
    }
    flush_cjk(&mut cjk_run, &mut tokens);
    flush_ascii(&mut ascii_run, &mut tokens);
    tokens.join(" ")
}

fn kind_weight(kind: &str) -> f64 {
    match kind {
        "promise" | "milestone" => 2.4,
        "secret" | "manual" => 2.0,
        "preference" | "person" => 1.6,
        _ => 1.0,
    }
}

fn age_days_from(created_at: &str) -> f64 {
    let now = Local::now().naive_local();
    let parsed = NaiveDateTime::parse_from_str(created_at, "%Y-%m-%d %H:%M:%S")
        .or_else(|_| NaiveDateTime::parse_from_str(created_at, "%Y-%m-%d %H:%M"))
        .or_else(|_| chrono::DateTime::parse_from_rfc3339(created_at).map(|d| d.naive_local()))
        .or_else(|_| {
            chrono::NaiveDate::parse_from_str(created_at, "%Y-%m-%d").and_then(|d| {
                d.and_hms_opt(12, 0, 0)
                    .ok_or_else(|| NaiveDateTime::parse_from_str("", "").unwrap_err())
            })
        });
    match parsed {
        Ok(dt) => ((now - dt).num_minutes().max(0) as f64) / 1440.0,
        Err(_) => 3.0,
    }
}

impl MemoryStore {
    /// 增量同步任何尚未写入 `memories_fts` 的新记忆（直接使用 FTS5 B-Tree 主键 `rowid = memories.id`，O(1) 定位，且绝不因手动插入跳过旧记忆）
    pub fn sync_memories_fts(&self) {
        let mem_cnt: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM memories", [], |r| r.get(0))
            .unwrap_or(0);
        if mem_cnt == 0 {
            return;
        }
        let fts_cnt: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM memories_fts", [], |r| r.get(0))
            .unwrap_or(-1);
        if fts_cnt < 0 {
            return;
        }
        // 若存在旧版 rowid 与 memory_id 未对齐数据，一次性原地重建为 rowid = m.id 索引
        if fts_cnt > mem_cnt {
            let _ = self.conn.execute("DELETE FROM memories_fts", []);
        } else if fts_cnt == mem_cnt {
            let max_m: i64 = self
                .conn
                .query_row("SELECT COALESCE(MAX(id), 0) FROM memories", [], |r| r.get(0))
                .unwrap_or(0);
            let max_f: i64 = self
                .conn
                .query_row("SELECT COALESCE(MAX(rowid), 0) FROM memories_fts", [], |r| r.get(0))
                .unwrap_or(0);
            if max_m == max_f {
                return;
            }
        }
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT m.id, m.content FROM memories m
             LEFT JOIN memories_fts f ON f.rowid = m.id
             WHERE f.rowid IS NULL
             ORDER BY m.id ASC LIMIT 500",
        ) else {
            return;
        };
        let rows: Vec<(i64, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .ok()
            .map(|it| it.filter_map(|x| x.ok()).collect())
            .unwrap_or_default();
        for (id, content) in rows {
            let bi = to_bigram_text(&content);
            let _ = self.conn.execute(
                "INSERT OR REPLACE INTO memories_fts (rowid, content_bi, memory_id) VALUES (?1, ?2, ?1)",
                params![id, bi],
            );
        }
    }

    pub fn reindex_memories_fts_if_empty(&self) {
        let mem_cnt: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM memories", [], |r| r.get(0))
            .unwrap_or(0);
        if mem_cnt == 0 {
            return;
        }
        let fts_cnt: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM memories_fts", [], |r| r.get(0))
            .unwrap_or(0);
        if fts_cnt == 0 {
            self.sync_memories_fts();
        }
    }

    /// 全量 FTS5 + 艾宾浩斯衰减 + 置顶必召回 + 关系星图 2 跳联想
    pub fn recall_memories_v10(&self, query: &str, limit: usize) -> Vec<MemoryItem> {
        self.sync_memories_fts();
        let cap = limit.max(2);
        let mut candidates: HashMap<i64, (MemoryRecord, f64)> = HashMap::new();

        // 1. 永远纳入最近置顶记忆（最多 6 条候选）
        if let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, kind, content, pinned, weight, recall_count, created_at, last_recalled_at
             FROM memories WHERE pinned = 1 ORDER BY id DESC LIMIT 6",
        ) {
            if let Ok(rows) = stmt.query_map([], map_record) {
                for rec in rows.filter_map(|r| r.ok()) {
                    candidates.insert(rec.id, (rec, 1000.0));
                }
            }
        }

        // 2. FTS5 全量 2-gram 召回（无 40 条上限，支持十万级记忆）
        let bi_raw = to_bigram_text(query);
        let mut uniq: Vec<String> = Vec::new();
        let mut seen = HashSet::new();
        for tok in bi_raw.split_whitespace() {
            let c_cnt = tok.chars().count();
            let valid_single_cjk = c_cnt == 1 && tok.chars().all(is_cjk);
            if (c_cnt >= 2 || valid_single_cjk) && seen.insert(tok.to_string()) {
                uniq.push(format!("\"{}\"", tok.replace('"', "")));
                if uniq.len() >= 14 {
                    break;
                }
            }
        }
        if !uniq.is_empty() {
            let fts_query = uniq.join(" OR ");
            if let Ok(mut stmt) = self.conn.prepare(
                "SELECT m.id, m.kind, m.content, m.pinned, m.weight, m.recall_count, m.created_at, m.last_recalled_at,
                        bm25(memories_fts) AS rank
                 FROM memories_fts
                 JOIN memories m ON m.id = memories_fts.rowid
                 WHERE memories_fts MATCH ?1
                 ORDER BY rank ASC
                 LIMIT 60",
            ) {
                if let Ok(rows) = stmt.query_map(params![fts_query], |r| {
                    Ok((map_record(r)?, r.get::<_, f64>(8).unwrap_or(0.0)))
                }) {
                    for (rec, bm25_rank) in rows.filter_map(|x| x.ok()) {
                        let rel = (-bm25_rank).clamp(0.0, 20.0) * 3.2 + 4.0;
                        let entry = candidates.entry(rec.id).or_insert((rec, 0.0));
                        entry.1 += rel;
                    }
                }
            }
        }

        // 3. 补充最近 16 条新鲜记忆，防止纯闲聊/短句时召回为空
        if let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, kind, content, pinned, weight, recall_count, created_at, last_recalled_at
             FROM memories ORDER BY id DESC LIMIT 16",
        ) {
            if let Ok(rows) = stmt.query_map([], map_record) {
                for (idx, rec) in rows.filter_map(|r| r.ok()).enumerate() {
                    let bonus = (16 - idx) as f64 * 0.25;
                    let entry = candidates.entry(rec.id).or_insert((rec, 0.0));
                    entry.1 += bonus;
                }
            }
        }

        // 4. 叠加艾宾浩斯时间衰减与类型权重
        let mut ranked: Vec<(f64, MemoryRecord)> = candidates
            .into_values()
            .map(|(rec, base)| {
                let days = age_days_from(&rec.created_at);
                let stability = 14.0 * (1.0 + (rec.recall_count as f64) * 0.45);
                let decay = (-days / stability).exp();
                let score = if rec.pinned {
                    1000.0 + base * 0.1 + decay
                } else {
                    base + decay * 2.5 * kind_weight(&rec.kind) * rec.weight.clamp(0.3, 4.0)
                };
                (score, rec)
            })
            .collect();

        ranked.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));

        // 最多占 2 条置顶名额，把其余名额留给当前话题最相关的历史记忆
        let mut chosen: Vec<MemoryRecord> = Vec::with_capacity(cap);
        let mut pinned_used = 0usize;
        for (_, rec) in ranked {
            if rec.pinned {
                if pinned_used >= 2 {
                    continue;
                }
                pinned_used += 1;
            }
            chosen.push(rec);
            if chosen.len() >= cap {
                break;
            }
        }

        // 更新被召回计数（强化艾宾浩斯稳固度）
        let now_s = Local::now().format("%Y-%m-%d %H:%M").to_string();
        let mut out: Vec<MemoryItem> = chosen
            .into_iter()
            .map(|rec| {
                let _ = self.conn.execute(
                    "UPDATE memories SET recall_count = recall_count + 1, last_recalled_at = ?1 WHERE id = ?2",
                    params![now_s, rec.id],
                );
                let prefix = if rec.pinned { "★ " } else { "" };
                MemoryItem {
                    id: rec.id,
                    kind: rec.kind,
                    content: format!("{}{}", prefix, rec.content),
                }
            })
            .collect();

        // 5. 关系星图 2 跳联想：最多附加 1 条关联星辰
        if let Some(hop) = self.find_constellation_hop(query) {
            out.push(MemoryItem {
                id: -2,
                kind: "constellation".to_string(),
                content: hop,
            });
        }
        out
    }

    fn find_constellation_hop(&self, query: &str) -> Option<String> {
        let mut stmt = self
            .conn
            .prepare("SELECT label, detail FROM memory_nodes ORDER BY weight DESC, id DESC LIMIT 60")
            .ok()?;
        let nodes: Vec<(String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .ok()?
            .filter_map(|x| x.ok())
            .collect();
        let hit = nodes
            .iter()
            .find(|(lbl, _)| lbl.chars().count() >= 2 && query.contains(lbl.as_str()))?;

        // 沿边跳到邻居节点
        let neighbor: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT CASE WHEN from_label = ?1 THEN to_label ELSE from_label END AS nb, relation
                 FROM memory_edges
                 WHERE from_label = ?1 OR to_label = ?1
                 ORDER BY strength DESC, id DESC LIMIT 1",
                params![hit.0],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok();

        if let Some((nb_label, rel)) = neighbor {
            let detail: String = self
                .conn
                .query_row(
                    "SELECT detail FROM memory_nodes WHERE label = ?1 LIMIT 1",
                    params![nb_label],
                    |r| r.get(0),
                )
                .unwrap_or_default();
            if detail.is_empty() {
                Some(format!("（星图联想）你提到了「{}」，曾与「{}」有关（{}）", hit.0, nb_label, rel))
            } else {
                Some(format!("（星图联想）「{}」→「{}」：{}", hit.0, nb_label, detail))
            }
        } else if !hit.1.is_empty() {
            Some(format!("（星图印象）「{}」：{}", hit.0, hit.1))
        } else {
            None
        }
    }

    // --- 记忆档案馆 CRUD ---

    pub fn list_memories_archive(
        &self,
        query: &str,
        kind: &str,
        pinned_only: bool,
        limit: usize,
    ) -> Vec<MemoryRecord> {
        self.sync_memories_fts();
        let q = query.trim();
        let cap = limit.clamp(1, 5000) as i64;
        let mut sql = String::from(
            "SELECT id, kind, content, pinned, weight, recall_count, created_at, last_recalled_at FROM memories WHERE 1=1",
        );
        let mut binds: Vec<String> = Vec::new();
        if !q.is_empty() {
            sql.push_str(" AND content LIKE ?");
            binds.push(format!("%{}%", q));
        }
        if !kind.is_empty() && kind != "all" {
            sql.push_str(" AND kind = ?");
            binds.push(kind.to_string());
        }
        if pinned_only {
            sql.push_str(" AND pinned = 1");
        }
        sql.push_str(" ORDER BY pinned DESC, id DESC LIMIT ");
        sql.push_str(&cap.to_string());

        let Ok(mut stmt) = self.conn.prepare(&sql) else {
            return vec![];
        };
        let params_ref: Vec<&dyn rusqlite::ToSql> =
            binds.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
        stmt.query_map(params_ref.as_slice(), map_record)
            .ok()
            .map(|it| it.filter_map(|x| x.ok()).collect())
            .unwrap_or_default()
    }

    pub fn count_memories_total(&self) -> (u64, u64) {
        let total = self
            .conn
            .query_row("SELECT COUNT(*) FROM memories", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as u64;
        let pinned = self
            .conn
            .query_row("SELECT COUNT(*) FROM memories WHERE pinned = 1", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as u64;
        (total, pinned)
    }

    pub fn add_manual_memory(
        &self,
        kind: &str,
        content: &str,
        pinned: bool,
    ) -> Result<MemoryRecord, String> {
        let clean: String = content.trim().chars().take(240).collect();
        if clean.is_empty() {
            return Err("记忆内容不能为空".to_string());
        }
        let k = match kind {
            "preference" | "promise" | "milestone" | "secret" | "person" | "event" | "note" => kind,
            _ => "manual",
        };
        let now = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
        let pin_i: i64 = if pinned { 1 } else { 0 };
        self.conn
            .execute(
                "INSERT INTO memories (kind, content, created_at, pinned, weight) VALUES (?1, ?2, ?3, ?4, 1.5)",
                params![k, clean, now, pin_i],
            )
            .map_err(|e| e.to_string())?;
        let id = self.conn.last_insert_rowid();
        let _ = self.conn.execute(
            "INSERT OR REPLACE INTO memories_fts (rowid, content_bi, memory_id) VALUES (?1, ?2, ?1)",
            params![id, to_bigram_text(&clean)],
        );
        self.conn
            .query_row(
                "SELECT id, kind, content, pinned, weight, recall_count, created_at, last_recalled_at FROM memories WHERE id = ?1",
                params![id],
                map_record,
            )
            .map_err(|e| e.to_string())
    }

    pub fn update_memory(
        &self,
        id: i64,
        content: Option<&str>,
        kind: Option<&str>,
        pinned: Option<bool>,
    ) -> Result<MemoryRecord, String> {
        let mut cur = self
            .conn
            .query_row(
                "SELECT id, kind, content, pinned, weight, recall_count, created_at, last_recalled_at FROM memories WHERE id = ?1",
                params![id],
                map_record,
            )
            .map_err(|_| "未找到该条记忆".to_string())?;

        if let Some(c) = content {
            let clean: String = c.trim().chars().take(240).collect();
            if clean.is_empty() {
                return Err("记忆内容不能为空".to_string());
            }
            cur.content = clean;
        }
        if let Some(k) = kind {
            cur.kind = match k {
                "preference" | "promise" | "milestone" | "secret" | "person" | "event" | "note" | "manual" => {
                    k.to_string()
                }
                _ => cur.kind,
            };
        }
        if let Some(p) = pinned {
            cur.pinned = p;
        }
        self.conn
            .execute(
                "UPDATE memories SET kind = ?1, content = ?2, pinned = ?3 WHERE id = ?4",
                params![cur.kind, cur.content, if cur.pinned { 1 } else { 0 }, id],
            )
            .map_err(|e| e.to_string())?;
        let _ = self
            .conn
            .execute("DELETE FROM memories_fts WHERE rowid = ?1", params![id]);
        let _ = self.conn.execute(
            "INSERT OR REPLACE INTO memories_fts (rowid, content_bi, memory_id) VALUES (?1, ?2, ?1)",
            params![id, to_bigram_text(&cur.content)],
        );
        Ok(cur)
    }

    pub fn delete_memory(&self, id: i64) -> bool {
        let _ = self
            .conn
            .execute("DELETE FROM memories_fts WHERE rowid = ?1", params![id]);
        self.conn
            .execute("DELETE FROM memories WHERE id = ?1", params![id])
            .map(|n| n > 0)
            .unwrap_or(false)
    }

    /// 删除最近一条由桌面用户触发的 assistant 回复，并返回它对应的 user 消息用于「重新生成」
    pub fn pop_last_assistant_for_regen(&self) -> Result<String, String> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, role, content FROM messages ORDER BY id DESC LIMIT 2")
            .map_err(|e| e.to_string())?;
        let top2: Vec<(i64, String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(|e| e.to_string())?
            .filter_map(|x| x.ok())
            .collect();
        if top2.is_empty() {
            return Err("还没有可以重新生成的对话".to_string());
        }
        if top2[0].1 == "assistant" {
            if let Some(prev) = top2.get(1) {
                if prev.1 == "user" && !prev.2.starts_with("📱 ") {
                    let _ = self
                        .conn
                        .execute("DELETE FROM messages WHERE id = ?1", params![top2[0].0]);
                    return Ok(prev.2.clone());
                }
            }
        } else if top2[0].1 == "user" && !top2[0].2.starts_with("📱 ") {
            return Ok(top2[0].2.clone());
        }
        let user_msg: String = self
            .conn
            .query_row(
                "SELECT content FROM messages WHERE role = 'user' AND content NOT LIKE '📱 %' ORDER BY id DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .map_err(|_| "未找到上一条桌面发送的消息".to_string())?;
        Ok(user_msg)
    }

    pub fn create_manual_db_snapshot(&self) -> Result<String, String> {
        let ts = Local::now().format("%Y%m%d_%H%M%S").to_string();
        let snap_dir = self
            .db_path
            .parent()
            .ok_or_else(|| "无法定位数据目录".to_string())?
            .join("snapshots");
        std::fs::create_dir_all(&snap_dir).map_err(|e| e.to_string())?;
        let dest = snap_dir.join(format!("liubendou_backup_{}.db", ts));
        let _ = self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        std::fs::copy(&self.db_path, &dest).map_err(|e| format!("复制数据库失败: {}", e))?;
        Ok(dest.to_string_lossy().to_string())
    }

    pub fn db_path_string(&self) -> String {
        self.db_path.to_string_lossy().to_string()
    }
}

fn map_record(r: &rusqlite::Row<'_>) -> rusqlite::Result<MemoryRecord> {
    Ok(MemoryRecord {
        id: r.get(0)?,
        kind: r.get(1)?,
        content: r.get(2)?,
        pinned: r.get::<_, i64>(3).unwrap_or(0) != 0,
        weight: r.get::<_, f64>(4).unwrap_or(1.0),
        recall_count: r.get::<_, i64>(5).unwrap_or(0) as u64,
        created_at: r.get(6)?,
        last_recalled_at: r.get::<_, String>(7).unwrap_or_default(),
    })
}
