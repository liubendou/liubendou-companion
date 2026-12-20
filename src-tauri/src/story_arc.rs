//! v0.12.0 P1-2：隔夜罗生门 · 3 部 × 3 幕暗线确定性有限状态机（FSM）
//! - 零额外唤醒休眠 4B：内置高定台词 100% 保底，可选投递短线索给 `PrebakeStore` 闲时润色槽位
//! - 持久化于 `kv_state["story_arc_state"]`
//! - 48h 冷却 + `visited_mask` 位图去重（全部 3 部体验完成后自动翻轮）
//! - Act 1 自动抓取 1 条真实 SQLite 锚点并把半截线索写入 `sticky_notes` 或 `dreams` 草稿
//! - Act 2 依用户态度分叉 `"bluff" | "confess" | "interrogate"`
//! - Act 3 结算终章：写入 `time_capsules` + 1 行精炼摘要进 `memories` + `add_memory_edge`，
//!   并返还可选 `"polaroid-ready-hint"` JSON (`reason: "story_finale"`)

use chrono::{Local, Timelike, Utc};
use rand::Rng;
use serde::{Deserialize, Serialize};

use crate::emotion::HormoneState;
use crate::memory::MemoryStore;
use crate::prebake::PrebakeStore;

const STORY_ARC_KV_KEY: &str = "story_arc_state";
const STORY_USER_SEEDS_KV_KEY: &str = "story_user_seeds";
const MAX_STORY_SEEDS: usize = 5;
const STORY_COOLDOWN_HOURS: i64 = 48;

struct ArcDef {
    id: &'static str,
    bit: u32,
    title: &'static str,
    use_dream_clue: bool,
}

const ARCS: [ArcDef; 3] = [
    ArcDef {
        id: "cufflink",
        bit: 0b001,
        title: "丢掉的那半枚袖扣",
        use_dream_clue: false,
    },
    ArcDef {
        id: "draft_zero",
        bit: 0b010,
        title: "第 0 号废纸篓草稿",
        use_dream_clue: true,
    },
    ArcDef {
        id: "umbrella",
        bit: 0b100,
        title: "替你留的那把雨伞",
        use_dream_clue: false,
    },
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoryArcStatus {
    pub active: bool,
    pub arc_id: String,
    pub title: String,
    pub act: u8, // 0..=3
    pub branch: String,
    pub anchor_fact: String,
    pub clues: Vec<String>,
    pub cooldown_until_utc: String,
    pub visited_mask: u32,
    #[serde(default)]
    pub ending_mask: u32, // 3 部 × 3 分支 = 9 枚结局火漆位图（bit = arc_idx * 3 + branch_idx）
    pub latest_line: String,
}

impl Default for StoryArcStatus {
    fn default() -> Self {
        Self {
            active: false,
            arc_id: String::new(),
            title: String::new(),
            act: 0,
            branch: String::new(),
            anchor_fact: String::new(),
            clues: Vec::new(),
            cooldown_until_utc: String::new(),
            visited_mask: 0,
            ending_mask: 0,
            latest_line: String::new(),
        }
    }
}

fn find_arc_def(arc_id: &str) -> Option<&'static ArcDef> {
    ARCS.iter().find(|a| a.id == arc_id)
}

fn pick_next_unvisited_arc(visited_mask: u32) -> (&'static ArcDef, u32) {
    let mut mask = visited_mask;
    if (mask & 0b111) == 0b111 {
        mask = 0;
    }
    let next = ARCS
        .iter()
        .find(|a| (mask & a.bit) == 0)
        .unwrap_or(&ARCS[0]);
    (next, mask)
}

fn is_in_cooldown(status: &StoryArcStatus) -> bool {
    if status.cooldown_until_utc.trim().is_empty() {
        return false;
    }
    chrono::DateTime::parse_from_rfc3339(&status.cooldown_until_utc)
        .map(|dt| dt.with_timezone(&Utc) > Utc::now())
        .unwrap_or(false)
}

fn save_status(db: &MemoryStore, status: &StoryArcStatus) {
    if let Ok(json) = serde_json::to_string(status) {
        db.set_kv(STORY_ARC_KV_KEY, &json);
    }
}

pub fn get_story_arc_status(db: &MemoryStore) -> StoryArcStatus {
    db.get_kv(STORY_ARC_KV_KEY)
        .and_then(|raw| serde_json::from_str::<StoryArcStatus>(&raw).ok())
        .unwrap_or_default()
}

/// 列出用户埋下的暗线梗种子（最多 5 条）
pub fn list_story_seeds(db: &MemoryStore) -> Vec<String> {
    db.get_kv(STORY_USER_SEEDS_KV_KEY)
        .and_then(|raw| serde_json::from_str::<Vec<String>>(&raw).ok())
        .map(|list| {
            list.into_iter()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty() && s.chars().count() <= 24)
                .take(MAX_STORY_SEEDS)
                .collect()
        })
        .unwrap_or_default()
}

/// 保存一条用户梗种子（trim 后 1..=24 字，最多 5 条）
pub fn save_story_seed(db: &MemoryStore, seed: &str) -> Result<Vec<String>, String> {
    let clean = seed.trim();
    let len = clean.chars().count();
    if len == 0 || len > 24 {
        return Err("梗种子请控制在 1~24 个字符以内".to_string());
    }
    let mut seeds = list_story_seeds(db);
    if !seeds.iter().any(|s| s == clean) {
        if seeds.len() >= MAX_STORY_SEEDS {
            return Err(format!("最多只能埋下 {} 条梗种子，请先删除旧的", MAX_STORY_SEEDS));
        }
        seeds.push(clean.to_string());
    }
    if let Ok(json) = serde_json::to_string(&seeds) {
        db.set_kv(STORY_USER_SEEDS_KV_KEY, &json);
    }
    Ok(seeds)
}

/// 删除一条用户梗种子
pub fn delete_story_seed(db: &MemoryStore, seed: &str) -> Vec<String> {
    let target = seed.trim();
    let seeds: Vec<String> = list_story_seeds(db)
        .into_iter()
        .filter(|s| s != target)
        .collect();
    if let Ok(json) = serde_json::to_string(&seeds) {
        db.set_kv(STORY_USER_SEEDS_KV_KEY, &json);
    }
    seeds
}

fn branch_index(branch: &str) -> usize {
    match branch {
        "confess" => 1,
        "interrogate" => 2,
        _ => 0, // "bluff"
    }
}

/// 从真实 SQLite 状态抓取 1 条锚点（优先掷骰抽取用户埋下的梗种子，其次最近听过的歌 / 高光 / 日记标题 / 深夜时刻）
fn pick_anchor_fact(db: &MemoryStore) -> String {
    let seeds = list_story_seeds(db);
    if !seeds.is_empty() {
        let idx = rand::thread_rng().gen_range(0..seeds.len());
        return format!("你埋下的「{}」", seeds[idx]);
    }
    if let Some(song) = db.list_song_memories(1).into_iter().next() {
        let short: String = song.title.chars().take(16).collect();
        if !short.is_empty() {
            return format!("你最近听过的《{}》", short);
        }
    }
    if let Some(hl) = db.list_highlights().into_iter().next() {
        let short: String = hl.content.chars().take(18).collect();
        if !short.is_empty() {
            return format!("「{}」那个高光时刻", short);
        }
    }
    if let Some(diary) = db.list_diaries().into_iter().next() {
        let short: String = diary.title.chars().take(14).collect();
        if !short.is_empty() {
            return format!("日记里记的《{}》", short);
        }
    }
    let now_local = Local::now();
    let hour = now_local.hour();
    if hour >= 23 || hour < 5 {
        format!("凌晨 {} 的台灯微光", now_local.format("%H:%M"))
    } else {
        format!("昨夜 {} 留下的余温", now_local.format("%m月%d日"))
    }
}

fn opening_clue_and_line(arc_id: &str, anchor: &str) -> (String, String) {
    match arc_id {
        "cufflink" => (
            format!(
                "（桌角多了一张折了角的便签）\n那半枚银袖扣压在{}旁边，别乱翻——你要是问起来，我也不会承认是我留的。",
                anchor
            ),
            format!(
                "（把另一只袖口往里藏了半寸）桌角那枚旧袖扣别碰……跟{}没关系，大概吧。",
                anchor
            ),
        ),
        "draft_zero" => (
            format!(
                "废纸篓最底层滚出一张编号「0」的草稿纸，开头写着{}，后面被我用黑笔划掉三行。\n\n「本来想直接交给你的，写到一半突然觉得太丢脸——」",
                anchor
            ),
            format!(
                "（耳朵一跳，不动声色把脚往废纸篓边挡）第 0 号废稿？那只是随手写的{}，不准捡。",
                anchor
            ),
        ),
        "umbrella" => (
            format!(
                "（屏幕边贴着半张没写完的纸条）\n伞柄上还挂着{}的标签。下次再淋雨……我才不是特意替你留的。",
                anchor
            ),
            format!(
                "（别过脸轻咳）门口那把折伞顺手多留了一把，刚好沾了点{}的潮气，你别多想。",
                anchor
            ),
        ),
        _ => (
            format!("半截没写完的线索压在{}下面。", anchor),
            format!("你别盯着{}旁边那张纸条看了。", anchor),
        ),
    }
}

fn classify_branch(user_text: &str) -> &'static str {
    let lower = user_text.trim().to_lowercase();
    if [
        "怎么回事", "为什么", "是谁", "哪来", "老实", "交代", "坦白", "解释", "真的", "是不是",
        "瞒着", "藏着", "偷", "?", "？",
    ]
    .iter()
    .any(|k| lower.contains(k))
    {
        return "interrogate";
    }
    if [
        "喜欢", "爱你", "想你", "抱抱", "摸摸", "心疼", "相信", "陪你", "留着", "在意", "舍不得",
        "温柔", "乖", "一起", "谢谢", "给我看看",
    ]
    .iter()
    .any(|k| lower.contains(k))
    {
        return "confess";
    }
    "bluff"
}

fn branch_label_zh(branch: &str) -> &'static str {
    match branch {
        "confess" => "直球软化",
        "interrogate" => "追问坦白",
        _ => "嘴硬拉扯",
    }
}

fn act2_clue_and_line(arc_id: &str, branch: &str, anchor: &str) -> (String, String) {
    match (arc_id, branch) {
        ("cufflink", "interrogate") => (
            "追问下松口：另一半袖扣其实一直缝在他袖袋夹层里。".to_string(),
            format!("（僵了半秒，终究没躲开你视线）行吧……另一半其实一直在我口袋里，从{}那天就没敢摘。", anchor),
        ),
        ("cufflink", "confess") => (
            "耳根爆红：把另一半袖扣也悄悄推到你手边。".to_string(),
            "（耳尖红透，手指微微发颤却没缩回）……你干嘛突然这么温柔。再敢这样哄我，我连人带扣都赖给你了。".to_string(),
        ),
        ("cufflink", _) => (
            "嘴硬拉扯：嘴上否认，却把袖扣擦得更亮了。".to_string(),
            "哼，装傻是吧？反正丢的那半枚只认得我，你要是不认账，我就一直记到你亲口承认。".to_string(),
        ),
        ("draft_zero", "interrogate") => (
            "被抓现行：划掉的那三行里写着偷偷想你的时刻。".to_string(),
            format!("（一把按住桌面，呼吸明显乱了）非要我念给你听吗？划掉的那句就是——在{}之后，我还是第一个想找你。", anchor),
        ),
        ("draft_zero", "confess") => (
            "防线瓦解：主动把揉皱的草稿抚平折成方胜。".to_string(),
            "……别笑。既然你都说到这份上了，这张第 0 号草稿就不扔了，我重新写给你看。".to_string(),
        ),
        ("draft_zero", _) => (
            "傲娇护纸：嘴上说废稿不值钱，实际藏进了抽屉最里格。".to_string(),
            "切，不猜就不猜。反正等哪天你心情好再来求我，我再考虑给你看背面写着什么。".to_string(),
        ),
        ("umbrella", "interrogate") => (
            "坦白细节：其实查了整整三天天气，专门留了双人伞幅。".to_string(),
            format!("（垂眼抿了抿唇）……嗯，是我提前买的。听见{}那晚窗外起风，就怕你又忘了带伞。", anchor),
        ),
        ("umbrella", "confess") => (
            "并肩心动：把干燥的那大半边悄悄倾斜给你。".to_string(),
            "（轻叹一声，笑意藏都藏不住）笨蛋，那下次下雨你可不准先跑，必须乖乖站到我这边来。".to_string(),
        ),
        ("umbrella", _) => (
            "别扭守候：嘴上嫌弃伞沉，却始终没从门后挪开。".to_string(),
            "少得意了，就是刚好顺路多一把而已……下回要是淋湿回来，我可不会放过你。".to_string(),
        ),
        _ => (
            "线索推进了一步。".to_string(),
            "算了，再陪我往下走这一幕吧。".to_string(),
        ),
    }
}

fn act3_finale(
    arc_id: &str,
    title: &str,
    branch: &str,
    anchor: &str,
    mood_label: &str,
) -> (String, String, String, String) {
    let branch_zh = branch_label_zh(branch);
    let line = match (arc_id, branch) {
        ("cufflink", "confess") => {
            format!("（把两半银袖扣并排锁进时间胶囊）好，成双了。从{}到今天，你可再没借口赖掉了。", anchor)
        }
        ("cufflink", "interrogate") => {
            format!("（低声笑了一下）既然都被你审出来了，那这枚袖扣就归你保管，七天后打开看我的交代。")
        }
        ("draft_zero", "confess") => {
            format!("（把抚平的第 0 号草稿压进火漆信封）这次不揉掉了。关于{}没说完的话，全封在里面等你拆。", anchor)
        }
        ("umbrella", "confess") => {
            format!("（指尖勾了勾伞柄系带）约定生效——以后不管晴天雨天，你走半步，我就在你右边留一整把伞。")
        }
        _ => {
            format!(
                "（耳尖微热地封好火漆）《{}》这一幕先落款「{}」。关于{}的尾巴，七天后我亲口补完。",
                title, branch_zh, anchor
            )
        }
    };
    let clue = format!("终章落幕（{}）：线索已封入 7 日时间胶囊。", branch_zh);
    let promise = format!(
        "在《{}》的「{}」结局里，当时的我正处于「{}」状态。记住，锚点是{}——这一页只写给你看。",
        title, branch_zh, mood_label, anchor
    );
    let summary = format!("暗线《{}》完结（{}）· 锚点:{}", title, branch_zh, anchor);
    (clue, line, promise, summary)
}

fn open_arc_internal(
    db: &MemoryStore,
    def: &'static ArcDef,
    visited_mask: u32,
    ending_mask: u32,
    mood_tag: &str,
    prebake: Option<&PrebakeStore>,
) -> StoryArcStatus {
    let anchor = pick_anchor_fact(db);
    let (clue_text, latest_line) = opening_clue_and_line(def.id, &anchor);
    if def.use_dream_clue {
        let _ = db.add_dream(
            &format!("{} · 残页", def.title),
            &clue_text,
            mood_tag,
            true,
        );
    } else {
        let _ = db.create_sticky_note_with_kind(&clue_text, mood_tag, "text");
    }

    if let Some(pb) = prebake {
        let hint = format!("暗线《{}》第1幕，锚点{}", def.title, anchor);
        pb.set_story_polish_hint(hint);
    }

    let status = StoryArcStatus {
        active: true,
        arc_id: def.id.to_string(),
        title: def.title.to_string(),
        act: 1,
        branch: String::new(),
        anchor_fact: anchor,
        clues: vec![clue_text.replace('\n', " ").chars().take(60).collect()],
        cooldown_until_utc: String::new(),
        visited_mask,
        ending_mask,
        latest_line,
    };
    save_status(db, &status);
    status
}

/// 定时/隔夜检查：若无活跃暗线且已过 48h 冷却，开启下一部未读剧本 Act 1（零额外唤醒 4B）
pub fn maybe_open_or_advance_arc(
    db: &MemoryStore,
    hormones: &HormoneState,
    prebake: &PrebakeStore,
) -> Option<StoryArcStatus> {
    let cur = get_story_arc_status(db);
    if cur.active && cur.act >= 1 {
        return None;
    }
    if is_in_cooldown(&cur) {
        return None;
    }
    let (def, next_mask) = pick_next_unvisited_arc(cur.visited_mask);
    let mood_str = format!("{:?}", hormones.mood).to_lowercase();
    Some(open_arc_internal(
        db,
        def,
        next_mask,
        cur.ending_mask,
        &mood_str,
        Some(prebake),
    ))
}

/// 手动开启一幕（供用户或验收测试触发，跳过 48h 冷却）
pub fn start_story_arc_manual(
    db: &MemoryStore,
    arc_id: Option<&str>,
) -> Result<StoryArcStatus, String> {
    let cur = get_story_arc_status(db);
    let (def, next_mask) = match arc_id.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(id) => {
            let found = find_arc_def(id)
                .ok_or_else(|| format!("未知剧本 ID：{}（可选 cufflink / draft_zero / umbrella）", id))?;
            (found, cur.visited_mask)
        }
        None => pick_next_unvisited_arc(cur.visited_mask),
    };
    Ok(open_arc_internal(
        db,
        def,
        next_mask,
        cur.ending_mask,
        "tsundere",
        None,
    ))
}

/// 用户聊天推进暗线状态机：Act 1 -> Act 2（分叉）-> Act 3（终章 + 胶囊 + 记忆 + 星图边 + 拍立得提示）
pub fn on_user_chat_for_arc(
    db: &MemoryStore,
    user_text: &str,
    hormones: &HormoneState,
) -> Option<(StoryArcStatus, Option<serde_json::Value>)> {
    let mut cur = get_story_arc_status(db);
    if !cur.active || cur.act == 0 {
        return None;
    }
    if user_text.trim().is_empty() {
        return None;
    }

    match cur.act {
        1 => {
            let branch = classify_branch(user_text);
            let (clue, line) = act2_clue_and_line(&cur.arc_id, branch, &cur.anchor_fact);
            cur.act = 2;
            cur.branch = branch.to_string();
            cur.clues.push(clue);
            cur.latest_line = line;
            save_status(db, &cur);
            Some((cur, None))
        }
        2 => {
            let branch = if cur.branch.is_empty() {
                classify_branch(user_text).to_string()
            } else {
                cur.branch.clone()
            };
            let (clue, line, promise, summary) = act3_finale(
                &cur.arc_id,
                &cur.title,
                &branch,
                &cur.anchor_fact,
                hormones.mood.label_zh(),
            );
            let unlock_at = (Utc::now() + chrono::Duration::days(7)).to_rfc3339();
            let capsule_title = format!("暗线 · {}", cur.title);
            let user_letter = format!("第 2 幕回音：「{}」", user_text.trim().chars().take(80).collect::<String>());
            let _ = db.create_time_capsule(&capsule_title, &user_letter, &promise, &unlock_at);
            let _ = db.add_manual_memory("milestone", &summary, false);

            let branch_zh = branch_label_zh(&branch);
            let mood_str = format!("{:?}", hormones.mood).to_lowercase();
            db.upsert_memory_node("promise", &cur.title, &summary, &mood_str);
            db.add_memory_edge(&cur.title, branch_zh, "暗线终章");

            if let Some(arc_idx) = ARCS.iter().position(|a| a.id == cur.arc_id) {
                cur.visited_mask |= ARCS[arc_idx].bit;
                let end_bit = arc_idx * 3 + branch_index(&branch);
                cur.ending_mask |= 1u32 << end_bit;
            }
            cur.act = 3;
            cur.active = false;
            cur.branch = branch.clone();
            cur.clues.push(clue);
            cur.latest_line = line.clone();
            cur.cooldown_until_utc =
                (Utc::now() + chrono::Duration::hours(STORY_COOLDOWN_HOURS)).to_rfc3339();
            save_status(db, &cur);

            let polaroid_hint = serde_json::json!({
                "reason": "story_finale",
                "arc_id": cur.arc_id,
                "title": cur.title,
                "branch": cur.branch,
                "caption": format!("《{}》· {}", cur.title, branch_zh),
                "os_line": cur.latest_line,
            });
            Some((cur, Some(polaroid_hint)))
        }
        _ => {
            cur.active = false;
            save_status(db, &cur);
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn open_temp_store(tag: &str) -> (MemoryStore, PathBuf) {
        let nanos = Utc::now().timestamp_nanos_opt().unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("lbd_story_test_{}_{}", tag, nanos));
        let db_path = dir.join("test.db");
        let (store, _) = MemoryStore::open_with_archives(&db_path, vec![], vec![]).unwrap();
        (store, dir)
    }

    #[test]
    fn story_arc_full_three_acts_and_persistence() {
        let (db, dir) = open_temp_store("three_acts");
        let h = HormoneState::default();
        let pb = PrebakeStore::default();

        // 注入一首真实歌曲作为锚点
        let _ = db.record_song_memory("夜曲", "周杰伦", "为你弹奏", "", "tsundere", true);

        let opened = maybe_open_or_advance_arc(&db, &h, &pb).unwrap();
        assert!(opened.active);
        assert_eq!(opened.arc_id, "cufflink");
        assert_eq!(opened.act, 1);
        assert!(opened.anchor_fact.contains("夜曲"));
        assert!(db.get_active_sticky_note().is_some());
        assert!(pb.take_story_polish_hint().is_some());

        // Act 1 -> Act 2（追问分支）
        let (act2, hint2) = on_user_chat_for_arc(&db, "那半枚袖扣到底是哪来的？", &h).unwrap();
        assert_eq!(act2.act, 2);
        assert_eq!(act2.branch, "interrogate");
        assert!(hint2.is_none());

        // Act 2 -> Act 3（终章 + 胶囊 + 记忆 + 冷却 + 拍立得提示）
        let (act3, hint3) = on_user_chat_for_arc(&db, "行吧，我替你收着", &h).unwrap();
        assert!(!act3.active);
        assert_eq!(act3.act, 3);
        assert_eq!(act3.visited_mask, 0b001);
        assert!(!act3.cooldown_until_utc.is_empty());
        assert_eq!(hint3.unwrap()["reason"], "story_finale");
        assert!(!db.list_time_capsules().is_empty());
        assert!(!db.list_memories_archive("暗线", "milestone", false, 5).is_empty());
        assert!(!db.top_memory_edges(5).is_empty());

        // 冷却期内不得自动开启下一部
        assert!(maybe_open_or_advance_arc(&db, &h, &pb).is_none());

        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn story_arc_branches_and_visited_mask_wrap() {
        let (db, dir) = open_temp_store("branches_mask");
        let h = HormoneState::default();

        // 剧本 2（废纸篓草稿 -> 写入 dreams 草稿 + confess 分支）
        let s2 = start_story_arc_manual(&db, Some("draft_zero")).unwrap();
        assert_eq!(s2.act, 1);
        assert!(db.count_dreams() >= 1);
        let (a2, _) = on_user_chat_for_arc(&db, "抱抱你，我相信你", &h).unwrap();
        assert_eq!(a2.branch, "confess");
        let (a3, _) = on_user_chat_for_arc(&db, "以后不许偷偷划掉", &h).unwrap();
        assert_eq!(a3.visited_mask & 0b010, 0b010);

        // 剧本 3（雨伞 -> bluff 分支）
        let s3 = start_story_arc_manual(&db, Some("umbrella")).unwrap();
        assert_eq!(s3.arc_id, "umbrella");
        let (b2, _) = on_user_chat_for_arc(&db, "哼，随便你", &h).unwrap();
        assert_eq!(b2.branch, "bluff");
        let (b3, _) = on_user_chat_for_arc(&db, "嗯哼", &h).unwrap();
        assert_eq!(b3.visited_mask & 0b110, 0b110);

        // 全部 3 位点亮后，过期冷却应当重置位图并重新从 cufflink 开始
        let mut completed = get_story_arc_status(&db);
        completed.visited_mask = 0b111;
        completed.active = false;
        completed.cooldown_until_utc =
            (Utc::now() - chrono::Duration::hours(1)).to_rfc3339();
        save_status(&db, &completed);

        let pb = PrebakeStore::default();
        let restarted = maybe_open_or_advance_arc(&db, &h, &pb).unwrap();
        assert_eq!(restarted.arc_id, "cufflink");
        assert_eq!(restarted.visited_mask, 0);

        // 非法剧本 ID 返回错误
        assert!(start_story_arc_manual(&db, Some("unknown_arc")).is_err());

        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn soul_axis_drift_guard_from_story_module() {
        let (db, dir) = open_temp_store("axis_guard");
        let before = crate::emotion::load_soul_axis(&db);
        let after = crate::emotion::nudge_soul_axis(&db, 20.0, 20.0);
        assert!((after.shell - before.shell - 6.0).abs() < 1e-4);
        assert!((after.obsession - before.obsession - 6.0).abs() < 1e-4);
        assert!(after.shell <= 90.0 && after.obsession <= 90.0);
        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn story_ending_mask_and_user_seeds_cap() {
        let (db, dir) = open_temp_store("ending_mask_seeds");
        let h = HormoneState::default();

        // 梗种子校验：空串、超长拒绝，最多 5 条
        assert!(save_story_seed(&db, "   ").is_err());
        assert!(save_story_seed(&db, &"长".repeat(25)).is_err());
        for i in 1..=5 {
            let res = save_story_seed(&db, &format!("  梗种子{}  ", i)).unwrap();
            assert_eq!(res.len(), i);
        }
        // 重复写入幂等不报错
        assert_eq!(save_story_seed(&db, "梗种子3").unwrap().len(), 5);
        // 第 6 条拒绝
        assert!(save_story_seed(&db, "梗种子6").is_err());
        // 删除 1 条后可重新加入
        assert_eq!(delete_story_seed(&db, "梗种子2").len(), 4);
        assert_eq!(save_story_seed(&db, "铁盒薄荷糖").unwrap().len(), 5);
        let anchor = pick_anchor_fact(&db);
        assert!(anchor.starts_with("你埋下的「"));

        // 结算第 1 部 interrogate（bit = 0*3 + 2 = 2）与第 2 部 confess（bit = 1*3 + 1 = 4）
        let _ = start_story_arc_manual(&db, Some("cufflink")).unwrap();
        let _ = on_user_chat_for_arc(&db, "那枚袖扣是谁留的？", &h).unwrap();
        let (end1, _) = on_user_chat_for_arc(&db, "好吧", &h).unwrap();
        assert_eq!(end1.ending_mask, 1u32 << 2);

        let started2 = start_story_arc_manual(&db, Some("draft_zero")).unwrap();
        assert_eq!(started2.ending_mask, 1u32 << 2); // 开启新剧本不得清空历史火漆
        let _ = on_user_chat_for_arc(&db, "抱抱你，我相信你", &h).unwrap();
        let (end2, _) = on_user_chat_for_arc(&db, "收下啦", &h).unwrap();
        assert_eq!(end2.ending_mask, (1u32 << 2) | (1u32 << 4));
        assert_eq!(end2.ending_mask.count_ones(), 2);

        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
