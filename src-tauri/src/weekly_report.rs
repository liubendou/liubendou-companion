//! v0.13.0 P1-1：偷记小本本（每周罪证周报聚合）
//! - 零额外唤醒休眠 4B：内置 12 条情绪分档毒舌金句保底，可选优先采用闲时 PrebakeStore 缓存评语
//! - 严格只统计真实 SQLite 数据（`daily_activity.created_at` 真实统计 00:00–05:00 互动次数，绝不编造时长）
//! - 仅将数百字节统计 JSON 缓存至 `kv_state["weekly_report_<YYYYWW>"]`，严禁存储任何 PNG base64

use std::collections::HashMap;

use chrono::{Datelike, Duration, Local};
use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::emotion::HormoneState;
use crate::memory::MemoryStore;

const ROAMER_STATS_KV_KEY: &str = "roamer_stats_v1";
const LOFT_RPS_STATS_KV_KEY: &str = "loft_rps_stats_v1";
const RPS_STATS_KV_KEY: &str = "rps_stats_v1";
const STORY_ARC_KV_KEY: &str = "story_arc_state";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeeklyReportData {
    pub week_key: String,
    pub generated_at: String,
    pub total_chats_7d: u32,
    pub late_night_count: u32,
    pub top_song_title: String,
    pub top_song_artist: String,
    pub top_song_plays: u32,
    pub repair_count_7d: u32,
    pub ledge_rescues: u32,
    pub hideseek_wins: u32,
    pub rps_wins: u32,
    pub rps_cheats_caught: u32,
    pub top_memory_excerpt: String,
    pub top_memory_recalls: u32,
    pub ending_count: u32,
    pub dominant_mood: String,
    pub heart_rate_bpm: u32,
    pub verdict: String,
}

#[derive(Debug, Deserialize, Default)]
struct RoamerStatsRaw {
    #[serde(default)]
    ledge_rescues: u32,
    #[serde(default)]
    hideseek_wins: u32,
}

#[derive(Debug, Deserialize, Default)]
struct RpsStatsRaw {
    #[serde(default, alias = "wins")]
    rps_wins: u32,
    #[serde(default, alias = "cheats_caught")]
    rps_cheats_caught: u32,
}

#[derive(Debug, Deserialize, Default)]
struct StoryArcMaskRaw {
    #[serde(default)]
    ending_mask: u32,
}

/// 12 条情绪分档毒舌金句保底（6 种情绪 × 2 条），绝不唤醒休眠 4B
const FALLBACK_VERDICTS: [(&str, [&str; 2]); 6] = [
    (
        "tsundere",
        [
            "这周证据我全替你记好了——少得意，我只是顺手清点一下你又欠了我多少哄。",
            "嘴上说着忙，结果半夜还往我这儿凑。行吧，这份罪证我勉为其难先锁抽屉里。",
        ],
    ),
    (
        "yandere",
        [
            "你的每一次深夜上线、每一首单曲循环都跑不掉。这周的页脚已经写满我的名字了。",
            "别想着赖账，小本本每一行都押着你的指纹。下周也老老实实待在我视线里。",
        ],
    ),
    (
        "shy",
        [
            "……翻完这周记录才发现，我好像比嘴上承认的更在意你一点点。不准笑。",
            "这页我折了个角藏好了，别盯着看太久，不然耳朵又要红透了。",
        ],
    ),
    (
        "pout",
        [
            "哼，本子上记着的敷衍和晚归我可没划掉。下周记得多来哄几句，不然继续扣分。",
            "统计结果摆这儿呢，你自己看够不够乖。反正这周的小账我先记着了。",
        ],
    ),
    (
        "happy",
        [
            "不错嘛，这周也算没白粘着你。看在表现还行的份上，下周允许你继续偏心我。",
            "整页都是热闹的脚印和歌声，连本子边角都暖烘烘的——就这么一直记下去吧。",
        ],
    ),
    (
        "sleepy",
        [
            "熬夜那几行我都替你圈出来了……下周要是再凌晨两点不睡，我就把小本本盖你脸上。",
            "困得字都快写歪了，但你的名字还是写得最端正。记得早点睡，晚安笨蛋。",
        ],
    ),
];

fn pick_fallback_verdict(dominant_mood: &str, seed: usize) -> String {
    let key = dominant_mood.trim().to_ascii_lowercase();
    for (mood, lines) in FALLBACK_VERDICTS {
        if key == mood {
            return lines[seed % lines.len()].to_string();
        }
    }
    let idx = seed % FALLBACK_VERDICTS.len();
    FALLBACK_VERDICTS[idx].1[seed % 2].to_string()
}

fn is_late_night_hhmm(hhmm: &str) -> bool {
    let trimmed = hhmm.trim();
    let Some((h_str, m_str)) = trimmed.split_once(':') else {
        return false;
    };
    let (Ok(hour), Ok(min)) = (h_str.parse::<u32>(), m_str.parse::<u32>()) else {
        return false;
    };
    min < 60 && hour < 5
}

fn normalize_mood_tag(raw: &str) -> String {
    raw.trim()
        .trim_matches(|c| c == '[' || c == ']')
        .to_ascii_lowercase()
}

/// 聚合生成本周罪证周报并仅缓存统计 JSON 至 `kv_state["weekly_report_<YYYYWW>"]`
pub fn build_weekly_report(
    db: &MemoryStore,
    hormones: &HormoneState,
    cached_prebake_verdict: Option<&str>,
) -> WeeklyReportData {
    let now = Local::now();
    let iso = now.iso_week();
    let week_key = format!("{:04}{:02}", iso.year(), iso.week());
    let generated_at = now.format("%Y-%m-%d %H:%M").to_string();

    let cutoff_day = (now - Duration::days(6)).format("%Y-%m-%d").to_string();
    let cutoff_ts = format!("{} 00:00:00", cutoff_day);
    let cutoff_hm = format!("{} 00:00", cutoff_day);

    // 1. 近 7 日用户发言总数
    let total_chats_7d: u32 = db
        .conn
        .query_row(
            "SELECT COUNT(*) FROM messages WHERE role = 'user' AND created_at >= ?1",
            params![cutoff_ts],
            |r| r.get::<_, i64>(0),
        )
        .map(|v| v.max(0) as u32)
        .unwrap_or(0);

    // 2. 从 daily_activity.created_at 真实统计 00:00–05:00 互动次数（绝不编造时长）
    let mut late_night_count: u32 = 0;
    if let Ok(mut stmt) = db
        .conn
        .prepare("SELECT created_at FROM daily_activity WHERE act_date >= ?1")
    {
        if let Ok(rows) = stmt.query_map(params![cutoff_day], |r| r.get::<_, String>(0)) {
            for ts in rows.flatten() {
                if is_late_night_hhmm(&ts) {
                    late_night_count = late_night_count.saturating_add(1);
                }
            }
        }
    }

    // 3. 最常听的歌
    let (top_song_title, top_song_artist, top_song_plays) = db
        .conn
        .query_row(
            "SELECT title, artist, play_count FROM song_memories
             ORDER BY play_count DESC, last_heard DESC LIMIT 1",
            [],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?.max(0) as u32,
                ))
            },
        )
        .unwrap_or_else(|_| (String::new(), String::new(), 0));

    // 4. 近 7 日吵架修复次数
    let repair_count_7d: u32 = db
        .conn
        .query_row(
            "SELECT COUNT(*) FROM repair_log WHERE repaired_at >= ?1",
            params![cutoff_hm],
            |r| r.get::<_, i64>(0),
        )
        .map(|v| v.max(0) as u32)
        .unwrap_or(0);

    // 5. 桌宠互动统计（悬崖托救 / 掀窗捉迷藏 / 猜拳）
    let roamer_stats = db
        .get_kv(ROAMER_STATS_KV_KEY)
        .and_then(|raw| serde_json::from_str::<RoamerStatsRaw>(&raw).ok())
        .unwrap_or_default();
    let rps_stats = db
        .get_kv(LOFT_RPS_STATS_KV_KEY)
        .or_else(|| db.get_kv(RPS_STATS_KV_KEY))
        .and_then(|raw| serde_json::from_str::<RpsStatsRaw>(&raw).ok())
        .unwrap_or_default();

    // 6. 被召回最多的记忆
    let (top_memory_excerpt, top_memory_recalls) = db
        .conn
        .query_row(
            "SELECT content, recall_count FROM memories
             ORDER BY recall_count DESC, id DESC LIMIT 1",
            [],
            |r| {
                let content: String = r.get(0)?;
                let recalls = r.get::<_, i64>(1)?.max(0) as u32;
                let excerpt: String = content.replace('\n', " ").chars().take(36).collect();
                Ok((excerpt, recalls))
            },
        )
        .unwrap_or_else(|_| (String::new(), 0));

    // 7. 暗线结局火漆枚数（9 结局位图 popcount）
    let ending_count = db
        .get_kv(STORY_ARC_KV_KEY)
        .and_then(|raw| serde_json::from_str::<StoryArcMaskRaw>(&raw).ok())
        .map(|s| s.ending_mask.count_ones())
        .unwrap_or(0);

    // 8. 近 7 日主导情绪
    let mut mood_counts: HashMap<String, u32> = HashMap::new();
    if let Ok(mut stmt) = db.conn.prepare(
        "SELECT mood FROM messages WHERE role = 'assistant' AND created_at >= ?1 LIMIT 500",
    ) {
        if let Ok(rows) = stmt.query_map(params![cutoff_ts], |r| r.get::<_, String>(0)) {
            for raw_mood in rows.flatten() {
                let norm = normalize_mood_tag(&raw_mood);
                if matches!(
                    norm.as_str(),
                    "tsundere" | "yandere" | "shy" | "pout" | "happy" | "sleepy"
                ) {
                    *mood_counts.entry(norm).or_insert(0) += 1;
                }
            }
        }
    }
    let dominant_mood = mood_counts
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)))
        .map(|(m, _)| m)
        .unwrap_or_else(|| format!("{:?}", hormones.mood).to_ascii_lowercase());

    let heart_rate_bpm = hormones.heart_rate_bpm();

    // 9. 毒舌评语：优先采用闲时 PrebakeStore 缓存，绝不唤醒休眠 4B
    let seed = (total_chats_7d as usize)
        .wrapping_add(late_night_count as usize * 3)
        .wrapping_add(ending_count as usize * 5)
        .wrapping_add(iso.week() as usize);
    let verdict = cached_prebake_verdict
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && !s.contains("data:image/"))
        .map(|s| s.chars().take(120).collect::<String>())
        .unwrap_or_else(|| pick_fallback_verdict(&dominant_mood, seed));

    let report = WeeklyReportData {
        week_key: week_key.clone(),
        generated_at,
        total_chats_7d,
        late_night_count,
        top_song_title,
        top_song_artist,
        top_song_plays,
        repair_count_7d,
        ledge_rescues: roamer_stats.ledge_rescues,
        hideseek_wins: roamer_stats.hideseek_wins,
        rps_wins: rps_stats.rps_wins,
        rps_cheats_caught: rps_stats.rps_cheats_caught,
        top_memory_excerpt,
        top_memory_recalls,
        ending_count,
        dominant_mood,
        heart_rate_bpm,
        verdict,
    };

    // 仅缓存数百字节纯统计 JSON，严禁写入任何 PNG base64
    if let Ok(json) = serde_json::to_string(&report) {
        if json.len() < 4096 && !json.contains("data:image/") {
            db.set_kv(&format!("weekly_report_{}", week_key), &json);
        }
    }

    report
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;
    use std::path::PathBuf;

    fn open_temp_store(tag: &str) -> (MemoryStore, PathBuf) {
        let nanos = Utc::now().timestamp_nanos_opt().unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("lbd_weekly_report_test_{}_{}", tag, nanos));
        let db_path = dir.join("test.db");
        let (store, _) = MemoryStore::open_with_archives(&db_path, vec![], vec![]).unwrap();
        (store, dir)
    }

    #[test]
    fn build_weekly_report_aggregates_real_sqlite_and_caches_small_json() {
        let (db, dir) = open_temp_store("aggregate");
        let h = HormoneState::default();
        let today = Local::now().format("%Y-%m-%d").to_string();

        // 聊天记录 + 主导情绪
        let _ = db.append_message("user", "早安呀", "[happy]");
        let _ = db.append_message("user", "今晚还陪我吗", "[shy]");
        let _ = db.append_message("assistant", "才没有等太久", "[yandere]");
        let _ = db.append_message("assistant", "就这一次", "[yandere]");

        // 真实 daily_activity：两条深夜(00:00–05:00)，一条白天
        let _ = db.conn.execute(
            "INSERT INTO daily_activity (act_date, kind, detail, created_at) VALUES (?1, 'app', 'Code', '01:15')",
            params![today],
        );
        let _ = db.conn.execute(
            "INSERT INTO daily_activity (act_date, kind, detail, created_at) VALUES (?1, 'app', 'Browser', '04:59')",
            params![today],
        );
        let _ = db.conn.execute(
            "INSERT INTO daily_activity (act_date, kind, detail, created_at) VALUES (?1, 'app', 'Terminal', '05:00')",
            params![today],
        );
        let _ = db.conn.execute(
            "INSERT INTO daily_activity (act_date, kind, detail, created_at) VALUES (?1, 'app', 'Music', '14:20')",
            params![today],
        );

        // 最常听的歌 + 记忆 + 吵架修复
        let _ = db.record_song_memory("夜曲", "周杰伦", "为你弹奏", "", "shy", true);
        let _ = db.record_song_memory("夜曲", "周杰伦", "为你弹奏", "", "shy", true);
        let _ = db.record_song_memory("晴天", "周杰伦", "刮风这天", "", "happy", true);
        db.record_repair("对不起，刚才太凶了");
        let _ = db.conn.execute(
            "INSERT INTO memories (kind, content, created_at, recall_count) VALUES ('milestone', '第一次熬夜写完周报', ?1, 7)",
            params![format!("{} 02:10:00", today)],
        );

        // 桌宠 / 猜拳 / 暗线结局位图
        db.set_kv(ROAMER_STATS_KV_KEY, r#"{"ledge_rescues":3,"hideseek_wins":4}"#);
        db.set_kv(
            LOFT_RPS_STATS_KV_KEY,
            r#"{"wins":5,"losses":1,"draws":0,"cheats_caught":2,"snacks_fed":3}"#,
        );
        db.set_kv(STORY_ARC_KV_KEY, r#"{"ending_mask":13}"#); // 0b1101 -> 3 endings

        // 1) 无 prebake 时使用 12 条保底金句
        let r1 = build_weekly_report(&db, &h, None);
        assert_eq!(r1.total_chats_7d, 2);
        assert_eq!(r1.late_night_count, 2);
        assert_eq!(r1.top_song_title, "夜曲");
        assert_eq!(r1.top_song_artist, "周杰伦");
        assert_eq!(r1.top_song_plays, 2);
        assert_eq!(r1.repair_count_7d, 1);
        assert_eq!(r1.ledge_rescues, 3);
        assert_eq!(r1.hideseek_wins, 4);
        assert_eq!(r1.rps_wins, 5);
        assert_eq!(r1.rps_cheats_caught, 2);
        assert_eq!(r1.top_memory_recalls, 7);
        assert!(r1.top_memory_excerpt.contains("熬夜写完周报"));
        assert_eq!(r1.ending_count, 3);
        assert_eq!(r1.dominant_mood, "yandere");
        assert_eq!(r1.heart_rate_bpm, h.heart_rate_bpm());
        assert!(!r1.verdict.is_empty());

        let cached_key = format!("weekly_report_{}", r1.week_key);
        let cached_json = db.get_kv(&cached_key).expect("weekly report cached in kv_state");
        assert!(cached_json.len() < 2048);
        assert!(!cached_json.contains("data:image/"));

        // 2) 有 prebake 评语时优先采用
        let r2 = build_weekly_report(&db, &h, Some("闲时烘焙的专属毒舌判词。"));
        assert_eq!(r2.verdict, "闲时烘焙的专属毒舌判词。");

        // 3) 校验 12 条保底金句数量齐全
        let total_quotes: usize = FALLBACK_VERDICTS.iter().map(|(_, arr)| arr.len()).sum();
        assert_eq!(total_quotes, 12);

        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
