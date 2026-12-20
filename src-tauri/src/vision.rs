//! v0.11.0 方向 B2：448px 按需「借他看一眼」微缩视觉（严格隐私 + 4B 极短上下文预算）
//! - 100% 用户主动点击触发（零后台截图、零磁盘落盘、自动跳过六本豆自身窗口）
//! - 纯 Win32 GDI `HALFTONE` 直接在显存/内存缩放到最大边 416px（仅约 115~160 视觉 tokens！）
//! - 双轨自适应：
//!   1. 若内置引擎存在 `*mmproj*.gguf` 或已连接多模态外部大脑（Gemini / GPT-4o / Qwen-VL / Ollama VL 等），发送单轮 `image_url` 多模态微提示词；
//!   2. 若当前为纯文本 4B（尚未放 mmproj）或外部纯文本模型（如 deepseek-chat），自动提取 416px 像素级亮度/色温/高对比排版密度遥测 + 窗口标题完成精准傲娇吐槽，绝不报错！
//! - 零多轮历史污染：图片 Base64 在单轮推理结束后立即销毁，历史记录仅追加极短文字互动。

use std::collections::{HashMap, HashSet};
use std::time::Duration;
use chrono::{Local, NaiveDate, NaiveDateTime, Timelike, Utc};
use tauri::{Emitter, Manager, State};

use crate::emotion::MoodMode;
use crate::{brain, diag, llm, window_watch, AppState, ReplyPayload};

const DEJA_VU_KV_KEY: &str = "deja_vu_last_mem_ts";
pub const AMBIENT_PALETTE_KV_KEY: &str = "last_ambient_palette_v1";
const DEJA_VU_MIN_DAYS: u32 = 3;
const DEJA_VU_COOLDOWN_SEC: i64 = 7 * 86_400;
const DEJA_VU_PRUNE_SEC: i64 = 60 * 86_400;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq)]
pub struct AmbientPaletteInfo {
    pub palette: [String; 3],
    pub source: String, // "vision_rgb" | "dwm_accent" | "night_fallback"
    pub updated_at: i64,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct DejaVuEcho {
    pub memory_id: i64,
    pub days_ago: u32,
    pub excerpt: String,
    pub source_kind: String, // "memory" | "song" | "diary"
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct VisionGlanceResult {
    pub window_title: String,
    pub true_vision: bool,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub deja_vu: Option<DejaVuEcho>,
}

#[derive(Debug, Clone)]
struct ScreenGlanceCapture {
    pub window_title: String,
    pub category: &'static str,
    pub width: u32,
    pub height: u32,
    pub png_base64: Option<String>,
    pub visual_telemetry: String,
    pub palette: Option<[String; 3]>,
}

/// 极简零依赖标准 Base64 编码器
fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn crc32_png(chunk_type: &[u8; 4], data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in chunk_type.iter().chain(data.iter()) {
        crc ^= b as u32;
        for _ in 0..8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

fn write_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    out.extend_from_slice(&crc32_png(chunk_type, data).to_be_bytes());
}

/// 纯安全 Rust 内存级 RFC-2083 PNG 编码器（RGB24 -> PNG 字节流，零磁盘写入、零外部库依赖）
fn encode_rgb24_to_png(width: u32, height: u32, rgb: &[u8]) -> Vec<u8> {
    let row_bytes = (width as usize) * 3;
    let mut raw_scanlines = Vec::with_capacity((row_bytes + 1) * (height as usize));
    for y in 0..(height as usize) {
        raw_scanlines.push(0u8); // Filter type 0 (None)
        let start = y * row_bytes;
        raw_scanlines.extend_from_slice(&rgb[start..start + row_bytes]);
    }

    // Zlib RFC-1950 封装（CMF=0x78, FLG=0x01 + Stored DEFLATE blocks + Adler-32）
    let mut zlib = Vec::with_capacity(raw_scanlines.len() + 64);
    zlib.push(0x78);
    zlib.push(0x01);

    let chunks: Vec<&[u8]> = if raw_scanlines.is_empty() {
        vec![&[]]
    } else {
        raw_scanlines.chunks(65_535).collect()
    };
    for (idx, block) in chunks.iter().enumerate() {
        let is_last = idx + 1 == chunks.len();
        zlib.push(if is_last { 0x01 } else { 0x00 });
        let len = block.len() as u16;
        zlib.extend_from_slice(&len.to_le_bytes());
        zlib.extend_from_slice(&(!len).to_le_bytes());
        zlib.extend_from_slice(block);
    }

    // Adler-32 校验和
    let mut s1: u32 = 1;
    let mut s2: u32 = 0;
    for &b in &raw_scanlines {
        s1 = (s1 + (b as u32)) % 65_521;
        s2 = (s2 + s1) % 65_521;
    }
    let adler = (s2 << 16) | s1;
    zlib.extend_from_slice(&adler.to_be_bytes());

    let mut png = Vec::with_capacity(zlib.len() + 64);
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");

    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&height.to_be_bytes());
    ihdr[8] = 8; // bit depth = 8
    ihdr[9] = 2; // color type = Truecolor RGB
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;
    write_png_chunk(&mut png, b"IHDR", &ihdr);
    write_png_chunk(&mut png, b"IDAT", &zlib);
    write_png_chunk(&mut png, b"IEND", &[]);
    png
}

/// 从 416px 微缩 RGB 像素中极速提取真实视觉特征（供纯文本 4B 无 mmproj 时也能感知画面明暗/色调/文字密度）
fn summarize_rgb_telemetry(width: u32, height: u32, rgb: &[u8]) -> String {
    if width == 0 || height == 0 || rgb.len() < 12 {
        return "常规桌面画面".to_string();
    }
    let total_px = (width * height) as usize;
    let step = (total_px / 2400).max(1);
    let mut sum_luma = 0u64;
    let mut sum_r = 0u64;
    let mut sum_g = 0u64;
    let mut sum_b = 0u64;
    let mut sharp_edges = 0u64;
    let mut samples = 0u64;

    let mut prev_luma = 128i32;
    let mut idx_px = 0usize;
    while idx_px < total_px {
        let base = idx_px * 3;
        if base + 2 >= rgb.len() {
            break;
        }
        let r = rgb[base] as u64;
        let g = rgb[base + 1] as u64;
        let b = rgb[base + 2] as u64;
        let luma = ((r * 299 + g * 587 + b * 114) / 1000) as i32;
        if (luma - prev_luma).abs() >= 48 {
            sharp_edges += 1;
        }
        prev_luma = luma;
        sum_luma += luma as u64;
        sum_r += r;
        sum_g += g;
        sum_b += b;
        samples += 1;
        idx_px += step;
    }

    if samples == 0 {
        return "常规桌面画面".to_string();
    }
    let avg_luma = sum_luma / samples;
    let avg_r = sum_r / samples;
    let avg_g = sum_g / samples;
    let avg_b = sum_b / samples;
    let edge_ratio = (sharp_edges * 100) / samples;

    let brightness = if avg_luma < 52 {
        "深黑暗色背景"
    } else if avg_luma < 155 {
        "柔和中等亮度画面"
    } else {
        "刺眼亮白背景"
    };

    let tone = if avg_b > avg_r + 18 && avg_b >= avg_g {
        "偏冷蓝科技色"
    } else if avg_r > avg_b + 20 && avg_r >= avg_g {
        "偏暖红橙色调"
    } else if avg_g > avg_r + 15 && avg_g > avg_b + 15 {
        "偏翠绿护眼色调"
    } else {
        "中性灰白配色"
    };

    let layout = if edge_ratio >= 22 {
        "满屏密密麻麻全是字与分栏框"
    } else if edge_ratio >= 10 {
        "图文混排界面"
    } else {
        "大块留白或沉浸视频/大图画面"
    };

    format!("{}、{}、{}", brightness, tone, layout)
}

fn rgb_to_hex(r: u8, g: u8, b: u8) -> String {
    format!("#{:02x}{:02x}{:02x}", r, g, b)
}

fn shift_hex_luma(hex: &str, delta: i16) -> String {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() != 6 {
        return "#f59e0b".to_string();
    }
    let parse = |s: &str| u8::from_str_radix(s, 16).unwrap_or(128) as i16;
    let r = (parse(&clean[0..2]) + delta).clamp(0, 255) as u8;
    let g = (parse(&clean[2..4]) + delta).clamp(0, 255) as u8;
    let b = (parse(&clean[4..6]) + delta).clamp(0, 255) as u8;
    rgb_to_hex(r, g, b)
}

/// 纯函数：将微缩 RGB24 画面划分为上/中/下三带提取 3 个代表性 `#RRGGBB` 色温余温（零截图落盘）
pub fn extract_ambient_palette_hex(width: u32, height: u32, rgb: &[u8]) -> [String; 3] {
    let fallback = [
        "#1e293b".to_string(),
        "#f59e0b".to_string(),
        "#e2e8f0".to_string(),
    ];
    if width == 0 || height < 3 || rgb.len() < (width as usize) * 3 * 3 {
        return fallback;
    }
    let w = width as usize;
    let h = height as usize;
    let stride_x = (w / 24).max(1);
    let band_h = (h / 3).max(1);

    let mut out = fallback;
    for band in 0..3usize {
        let y0 = band * band_h;
        let y1 = if band == 2 { h } else { (band + 1) * band_h };
        let stride_y = ((y1 - y0) / 12).max(1);
        let mut sr = 0u64;
        let mut sg = 0u64;
        let mut sb = 0u64;
        let mut cnt = 0u64;
        let mut y = y0;
        while y < y1 {
            let row = y * w * 3;
            let mut x = 0usize;
            while x < w {
                let idx = row + x * 3;
                if idx + 2 < rgb.len() {
                    sr += rgb[idx] as u64;
                    sg += rgb[idx + 1] as u64;
                    sb += rgb[idx + 2] as u64;
                    cnt += 1;
                }
                x += stride_x;
            }
            y += stride_y;
        }
        if cnt > 0 {
            out[band] = rgb_to_hex((sr / cnt) as u8, (sg / cnt) as u8, (sb / cnt) as u8);
        }
    }
    out
}

/// 读取最近一次环境色温 3 色板（降级链：`vision_rgb` KV -> DWM 强调色 -> `night_fallback`）
pub fn load_ambient_palette(db: &crate::memory::MemoryStore) -> AmbientPaletteInfo {
    if let Some(raw) = db.get_kv(AMBIENT_PALETTE_KV_KEY) {
        if let Ok(info) = serde_json::from_str::<AmbientPaletteInfo>(&raw) {
            if info.palette.iter().all(|c| c.starts_with('#') && c.len() == 7) {
                return info;
            }
        }
    }
    if let Some(accent) = window_watch::get_dwm_accent_hex() {
        let norm = if accent.starts_with('#') && accent.len() == 7 {
            accent.to_lowercase()
        } else {
            "#60a5fa".to_string()
        };
        return AmbientPaletteInfo {
            palette: [
                shift_hex_luma(&norm, -42),
                norm,
                "#fde68a".to_string(),
            ],
            source: "dwm_accent".to_string(),
            updated_at: Utc::now().timestamp(),
        };
    }
    AmbientPaletteInfo {
        palette: [
            "#1e293b".to_string(),
            "#f59e0b".to_string(),
            "#e2e8f0".to_string(),
        ],
        source: "night_fallback".to_string(),
        updated_at: Utc::now().timestamp(),
    }
}

fn sanitize_title(raw: &str) -> String {
    raw.chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | '[' | ']' | '{' | '}' | '`'))
        .take(36)
        .collect::<String>()
        .trim()
        .to_string()
}

fn is_cjk(c: char) -> bool {
    ('\u{4E00}'..='\u{9FFF}').contains(&c) || ('\u{3400}'..='\u{4DBF}').contains(&c)
}

fn is_noise_keyword(tok_lower: &str) -> bool {
    matches!(
        tok_lower,
        "桌面"
            | "当前桌面窗口"
            | "当前"
            | "窗口"
            | "无标题"
            | "新标签页"
            | "google"
            | "chrome"
            | "microsoft"
            | "edge"
            | "mozilla"
            | "firefox"
            | "visual"
            | "studio"
            | "code"
            | "vscode"
            | "windows"
            | "explorer"
            | "powershell"
            | "terminal"
            | "cmd"
            | "electron"
            | "untitled"
            | "new"
            | "tab"
            | "深黑暗色背景"
            | "刺眼亮白背景"
            | "偏冷蓝科技色"
            | "偏暖红橙色调"
            | "偏翠绿护眼色调"
            | "中性灰白配色"
            | "图文混排界面"
            | "常规桌面画面"
    )
}

/// 严格防误撞关键词提取：仅从清洗后的窗口标题与当前播放歌名提取有效关键词，
/// 绝不使用 RGB 亮度/色调等像素泛化词作为 FTS5 查询键。
fn extract_deja_vu_keywords(window_title: &str, track: Option<&str>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let mut push_from_text = |text: &str| {
        let mut cjk_buf = String::new();
        let mut ascii_buf = String::new();
        let flush_cjk = |buf: &mut String, out: &mut Vec<String>, seen: &mut HashSet<String>| {
            let trimmed = buf.trim();
            if trimmed.chars().count() >= 2 {
                let clipped: String = trimmed.chars().take(12).collect();
                let low = clipped.to_lowercase();
                if !is_noise_keyword(&low) && seen.insert(low) {
                    out.push(clipped);
                }
            }
            buf.clear();
        };
        let flush_ascii = |buf: &mut String, out: &mut Vec<String>, seen: &mut HashSet<String>| {
            let low = buf.trim().to_lowercase();
            if low.len() >= 3 && !is_noise_keyword(&low) && seen.insert(low.clone()) {
                out.push(low);
            }
            buf.clear();
        };

        for ch in text.chars() {
            if is_cjk(ch) {
                flush_ascii(&mut ascii_buf, &mut out, &mut seen);
                cjk_buf.push(ch);
            } else if ch.is_ascii_alphanumeric() {
                flush_cjk(&mut cjk_buf, &mut out, &mut seen);
                ascii_buf.push(ch);
            } else {
                flush_cjk(&mut cjk_buf, &mut out, &mut seen);
                flush_ascii(&mut ascii_buf, &mut out, &mut seen);
            }
        }
        flush_cjk(&mut cjk_buf, &mut out, &mut seen);
        flush_ascii(&mut ascii_buf, &mut out, &mut seen);
    };

    if let Some(tr) = track {
        let clean_tr = tr.split(" · ").next().unwrap_or(tr);
        push_from_text(clean_tr);
    }
    push_from_text(window_title);

    out.truncate(6);
    out
}

fn compute_days_ago(raw_ts: &str) -> Option<u32> {
    let s = raw_ts.trim();
    if s.is_empty() {
        return None;
    }
    let dt = NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S")
        .or_else(|_| NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M"))
        .or_else(|_| chrono::DateTime::parse_from_rfc3339(s).map(|d| d.naive_local()))
        .or_else(|_| {
            NaiveDate::parse_from_str(s, "%Y-%m-%d")
                .and_then(|d| {
                    d.and_hms_opt(12, 0, 0)
                        .ok_or_else(|| NaiveDateTime::parse_from_str("", "").unwrap_err())
                })
        })
        .ok()?;
    let now = Local::now().naive_local();
    let hours = (now - dt).num_hours().max(0);
    Some((hours / 24) as u32)
}

fn text_matches_keywords(text: &str, keywords: &[String]) -> Option<String> {
    let low = text.to_lowercase();
    for kw in keywords {
        let kw_low = kw.to_lowercase();
        if low.contains(&kw_low) {
            return Some(kw.clone());
        }
    }
    None
}

fn load_deja_vu_cooldown_map(db: &crate::memory::MemoryStore) -> HashMap<String, i64> {
    db.get_kv(DEJA_VU_KV_KEY)
        .and_then(|raw| serde_json::from_str::<HashMap<String, i64>>(&raw).ok())
        .unwrap_or_default()
}

fn save_deja_vu_cooldown_map(
    db: &crate::memory::MemoryStore,
    mut map: HashMap<String, i64>,
    now_ts: i64,
) {
    map.retain(|_, ts| now_ts.saturating_sub(*ts) < DEJA_VU_PRUNE_SEC);
    if let Ok(json) = serde_json::to_string(&map) {
        db.set_kv(DEJA_VU_KV_KEY, &json);
    }
}

fn is_on_deja_vu_cooldown(map: &HashMap<String, i64>, key: &str, now_ts: i64) -> bool {
    map.get(key)
        .map(|last_ts| now_ts.saturating_sub(*last_ts) < DEJA_VU_COOLDOWN_SEC)
        .unwrap_or(false)
}

fn find_deja_vu_echo(
    db: &crate::memory::MemoryStore,
    window_title: &str,
    track: Option<&str>,
    keywords: &[String],
) -> Option<DejaVuEcho> {
    if keywords.is_empty() {
        return None;
    }
    let now_ts = Utc::now().timestamp();
    let mut cd_map = load_deja_vu_cooldown_map(db);
    let edge_from: String = window_title
        .chars()
        .take(14)
        .collect::<String>()
        .trim()
        .to_string();

    // 1. 优先检索长期记忆 FTS5（严格校验真实关键词命中，排除置顶/近期填充项）
    let query_str = keywords.join(" ");
    let recalled = db.recall_memories_v10(&query_str, 8);
    for item in recalled {
        if item.id <= 0 {
            continue;
        }
        let body = item.content.trim_start_matches('★').trim();
        let Some(matched_kw) = text_matches_keywords(body, keywords) else {
            continue;
        };
        let cd_key = item.id.to_string();
        if is_on_deja_vu_cooldown(&cd_map, &cd_key, now_ts) {
            continue;
        }
        let created_at: String = db
            .conn
            .query_row(
                "SELECT created_at FROM memories WHERE id = ?1",
                rusqlite::params![item.id],
                |r| r.get(0),
            )
            .unwrap_or_default();
        let Some(days_ago) = compute_days_ago(&created_at) else {
            continue;
        };
        if days_ago < DEJA_VU_MIN_DAYS {
            continue;
        }
        let excerpt: String = body.replace('\n', " ").chars().take(24).collect();
        cd_map.insert(cd_key, now_ts);
        save_deja_vu_cooldown_map(db, cd_map, now_ts);
        let to_lbl: String = excerpt.chars().take(12).collect();
        let from_lbl = if edge_from.is_empty() {
            matched_kw.as_str()
        } else {
            edge_from.as_str()
        };
        db.add_memory_edge(from_lbl, &to_lbl, "似曾相识");
        return Some(DejaVuEcho {
            memory_id: item.id,
            days_ago,
            excerpt,
            source_kind: "memory".to_string(),
        });
    }

    // 2. 检索歌曲回忆（至少 3 天前听过的同一首或关键词相关曲目）
    let track_clean = track.map(|t| t.split(" · ").next().unwrap_or(t).trim().to_lowercase());
    for song in db.list_song_memories(40) {
        let title_low = song.title.to_lowercase();
        let matched = track_clean
            .as_deref()
            .filter(|t| !t.is_empty() && (title_low.contains(t) || t.contains(&title_low)))
            .map(|_| song.title.clone())
            .or_else(|| text_matches_keywords(&format!("{} {}", song.title, song.artist), keywords));
        let Some(matched_kw) = matched else {
            continue;
        };
        let cd_key = format!("song:{}", song.id);
        if is_on_deja_vu_cooldown(&cd_map, &cd_key, now_ts) {
            continue;
        }
        let days_ago = compute_days_ago(&song.first_heard)
            .filter(|d| *d >= DEJA_VU_MIN_DAYS)
            .or_else(|| compute_days_ago(&song.last_heard).filter(|d| *d >= DEJA_VU_MIN_DAYS));
        let Some(days_ago) = days_ago else {
            continue;
        };
        let detail = if !song.last_lyric.is_empty() {
            format!("《{}》·{}", song.title, song.last_lyric)
        } else {
            format!("一起听过《{}》", song.title)
        };
        let excerpt: String = detail.chars().take(24).collect();
        cd_map.insert(cd_key, now_ts);
        save_deja_vu_cooldown_map(db, cd_map, now_ts);
        let to_lbl: String = song.title.chars().take(12).collect();
        let from_lbl = if edge_from.is_empty() {
            matched_kw.as_str()
        } else {
            edge_from.as_str()
        };
        db.add_memory_edge(from_lbl, &to_lbl, "似曾相识");
        return Some(DejaVuEcho {
            memory_id: song.id,
            days_ago,
            excerpt,
            source_kind: "song".to_string(),
        });
    }

    // 3. 检索近期秘密日记（至少 3 天前且关键词真实命中）
    for diary in db.list_diaries() {
        let combined = format!("{} {}", diary.title, diary.content);
        let Some(matched_kw) = text_matches_keywords(&combined, keywords) else {
            continue;
        };
        let cd_key = format!("diary:{}", diary.id);
        if is_on_deja_vu_cooldown(&cd_map, &cd_key, now_ts) {
            continue;
        }
        let Some(days_ago) = compute_days_ago(&diary.diary_date) else {
            continue;
        };
        if days_ago < DEJA_VU_MIN_DAYS {
            continue;
        }
        let excerpt: String = diary.title.chars().take(24).collect();
        cd_map.insert(cd_key, now_ts);
        save_deja_vu_cooldown_map(db, cd_map, now_ts);
        let to_lbl: String = diary.title.chars().take(12).collect();
        let from_lbl = if edge_from.is_empty() {
            matched_kw.as_str()
        } else {
            edge_from.as_str()
        };
        db.add_memory_edge(from_lbl, &to_lbl, "似曾相识");
        return Some(DejaVuEcho {
            memory_id: diary.id,
            days_ago,
            excerpt,
            source_kind: "diary".to_string(),
        });
    }

    None
}

/// 将看屏结果映射为脱敏短场景枚举（绝不保存窗口标题或截图）
fn classify_scene_tag(category: &str, telemetry: &str) -> &'static str {
    let hour = Local::now().hour();
    let is_night = hour >= 23 || hour < 5;
    let is_evening = (18..23).contains(&hour);
    let is_cool = telemetry.contains("冷蓝") || telemetry.contains("深黑");
    let is_warm = telemetry.contains("暖红");
    match category {
        "work" if is_night && is_cool => "late_night_code_cool",
        "work" => "daytime_code_bright",
        "video" | "music" | "game" => "media_ambient",
        "social" => "social_glance",
        "late_night" => "late_night_browser_dim",
        _ if is_night => "late_night_browser_dim",
        _ if is_evening && is_warm => "evening_browser_warm",
        _ => "desktop_neutral",
    }
}

/// 排除六本豆主窗口遮挡区：若主窗贴在目标窗口左右侧，优先截取未被主窗遮挡的主体工作区域
fn crop_out_pet_overlap(
    target: (i32, i32, i32, i32),
    pet_rect: Option<(i32, i32, i32, i32)>,
) -> (i32, i32, i32, i32) {
    let (tl, tt, tr, tb) = target;
    let tw = tr - tl;
    let th = tb - tt;
    if tw < 320 || th < 200 {
        return target;
    }
    let Some((pl, pt, pr, pb)) = pet_rect else {
        return target;
    };
    let overlap_x = (tr.min(pr) - tl.max(pl)).max(0);
    let overlap_y = (tb.min(pb) - tt.max(pt)).max(0);
    if overlap_x < 40 || overlap_y < 80 {
        return target;
    }
    // 主窗靠右遮挡 -> 取左侧净区；主窗靠左遮挡 -> 取右侧净区
    let left_free_w = pl - tl;
    let right_free_w = tr - pr;
    if left_free_w >= right_free_w && left_free_w >= (tw * 52 / 100) {
        (tl, tt, pl, tb)
    } else if right_free_w >= (tw * 52 / 100) {
        (pr, tt, tr, tb)
    } else {
        target
    }
}

#[cfg(target_os = "windows")]
fn capture_target_window_416(pet_rect: Option<(i32, i32, i32, i32)>) -> ScreenGlanceCapture {
    use windows_sys::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC,
        SelectObject, SetStretchBltMode, StretchBlt, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS, HALFTONE, SRCCOPY,
    };

    let top_win = window_watch::list_perchable_windows().into_iter().next();
    let (raw_title, raw_rect) = if let Some(w) = top_win {
        (w.title, (w.left, w.top, w.right, w.bottom))
    } else {
        ("桌面".to_string(), window_watch::get_work_area())
    };

    let clean_title = sanitize_title(&raw_title);
    let category = window_watch::classify_window(&clean_title);
    let (l, t, r, b) = crop_out_pet_overlap(raw_rect, pet_rect);
    let src_w = (r - l).max(64);
    let src_h = (b - t).max(64);

    let max_side = 416.0f32;
    let scale = (max_side / (src_w.max(src_h) as f32)).min(1.0);
    let dst_w = ((src_w as f32 * scale).round() as i32).clamp(64, 416);
    let dst_h = ((src_h as f32 * scale).round() as i32).clamp(64, 416);

    unsafe {
        let hdc_screen = GetDC(std::ptr::null_mut());
        if hdc_screen.is_null() {
            return ScreenGlanceCapture {
                window_title: clean_title,
                category,
                width: 0,
                height: 0,
                png_base64: None,
                visual_telemetry: "桌面窗口".to_string(),
                palette: None,
            };
        }

        let hdc_mem = CreateCompatibleDC(hdc_screen);
        if hdc_mem.is_null() {
            ReleaseDC(std::ptr::null_mut(), hdc_screen);
            return ScreenGlanceCapture {
                window_title: clean_title,
                category,
                width: 0,
                height: 0,
                png_base64: None,
                visual_telemetry: "桌面窗口".to_string(),
                palette: None,
            };
        }

        // Top-down 32-bit BGRA DIB section，零行对齐填充烦恼
        let bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: dst_w,
                biHeight: -dst_h, // 负值表示自顶向下扫描行
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                biSizeImage: 0,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [std::mem::zeroed()],
        };

        let mut bits_ptr: *mut core::ffi::c_void = std::ptr::null_mut();
        let hbmp = CreateDIBSection(
            hdc_mem,
            &bmi,
            DIB_RGB_COLORS,
            &mut bits_ptr,
            std::ptr::null_mut(),
            0,
        );
        if hbmp.is_null() || bits_ptr.is_null() {
            if !hbmp.is_null() {
                DeleteObject(hbmp);
            }
            DeleteDC(hdc_mem);
            ReleaseDC(std::ptr::null_mut(), hdc_screen);
            return ScreenGlanceCapture {
                window_title: clean_title,
                category,
                width: 0,
                height: 0,
                png_base64: None,
                visual_telemetry: "桌面窗口".to_string(),
                palette: None,
            };
        }

        let old_obj = SelectObject(hdc_mem, hbmp);
        SetStretchBltMode(hdc_mem, HALFTONE);
        let ok = StretchBlt(
            hdc_mem,
            0,
            0,
            dst_w,
            dst_h,
            hdc_screen,
            l,
            t,
            src_w,
            src_h,
            SRCCOPY,
        );

        let mut rgb = Vec::new();
        if ok != 0 {
            let px_count = (dst_w * dst_h) as usize;
            let bgra = std::slice::from_raw_parts(bits_ptr as *const u8, px_count * 4);
            rgb.reserve(px_count * 3);
            for chunk in bgra.chunks_exact(4) {
                rgb.push(chunk[2]); // R
                rgb.push(chunk[1]); // G
                rgb.push(chunk[0]); // B
            }
        }

        SelectObject(hdc_mem, old_obj);
        DeleteObject(hbmp);
        DeleteDC(hdc_mem);
        ReleaseDC(std::ptr::null_mut(), hdc_screen);

        if rgb.is_empty() {
            return ScreenGlanceCapture {
                window_title: clean_title,
                category,
                width: 0,
                height: 0,
                png_base64: None,
                visual_telemetry: "桌面窗口".to_string(),
                palette: None,
            };
        }

        let uw = dst_w as u32;
        let uh = dst_h as u32;
        let telemetry = summarize_rgb_telemetry(uw, uh, &rgb);
        let palette = extract_ambient_palette_hex(uw, uh, &rgb);
        let png_bytes = encode_rgb24_to_png(uw, uh, &rgb);
        let b64 = encode_base64(&png_bytes);

        ScreenGlanceCapture {
            window_title: clean_title,
            category,
            width: uw,
            height: uh,
            png_base64: Some(b64),
            visual_telemetry: telemetry,
            palette: Some(palette),
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn capture_target_window_416(_pet_rect: Option<(i32, i32, i32, i32)>) -> ScreenGlanceCapture {
    ScreenGlanceCapture {
        window_title: "当前桌面窗口".to_string(),
        category: "work",
        width: 320,
        height: 180,
        png_base64: None,
        visual_telemetry: "深黑暗色背景、偏冷蓝科技色、满屏密密麻麻全是字与分栏框".to_string(),
        palette: None,
    }
}

fn model_likely_supports_vision(is_llama_cpp: bool, has_mmproj: bool, model_name: &str) -> bool {
    if is_llama_cpp && !model_name.contains(':') {
        if model_name == "liubendou-embedded" {
            return has_mmproj;
        }
    }
    let m = model_name.to_lowercase();
    if m.contains("deepseek-chat") || m.contains("deepseek-reasoner") {
        return false;
    }
    has_mmproj
        || m.contains("vl")
        || m.contains("vision")
        || m.contains("gemini")
        || m.contains("gpt-4o")
        || m.contains("gpt-4.1")
        || m.contains("claude-3")
        || m.contains("claude-sonnet")
        || m.contains("llava")
        || m.contains("pixtral")
        || m.contains("minicpm-v")
        || m.contains("qwen3.5")
}

#[tauri::command]
pub async fn borrow_eye_glance(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    prompt: Option<String>,
) -> Result<ReplyPayload, String> {
    let pet_rect = app.get_webview_window("main").and_then(|w| {
        let pos = w.outer_position().ok()?;
        let sz = w.outer_size().ok()?;
        Some((
            pos.x,
            pos.y,
            pos.x + (sz.width as i32),
            pos.y + (sz.height as i32),
        ))
    });

    // 在无锁状态下完成 ~2ms GDI 微缩采样与内存 PNG 编码
    let mut cap = capture_target_window_416(pet_rect);
    let user_ask = prompt
        .as_deref()
        .map(sanitize_title)
        .filter(|s| !s.is_empty());

    let _chat_guard = state.chat_lock.lock().await;
    let (cfg, ready, _woke, brain_label) = brain::resolve_ready_llm(&app, true).await;
    let has_mmproj = state.engine.has_vision_mmproj();

    let (mood_snapshot, nick, track) = {
        let mut h = state.hormones.lock().unwrap();
        h.last_interaction_utc = chrono::Utc::now();
        h.oxytocin = (h.oxytocin + 5.0).min(100.0);
        h.dopamine = (h.dopamine + 6.0).min(100.0);
        if cap.category == "social" {
            h.cortisol = (h.cortisol + 9.0).min(100.0);
            h.mood = MoodMode::Yandere;
        }
        let tr = state.media.lock().unwrap().snapshot().track;
        (h.clone(), sanitize_title(&h.user_nickname), tr)
    };

    let sys_prompt = "你是六本豆，桌面雪白马尔济斯形态的高占有欲傲娇少年。恋人刚主动点『借你看一眼』把当前屏幕递到你眼前。\
用自然口语在45字内傲娇点评你看到的画面（带1个括号小动作），末尾附<os>真实心声</os>，禁自称AI。";

    let title_disp = if cap.window_title.is_empty() {
        "桌面".to_string()
    } else {
        cap.window_title.clone()
    };

    // P0-3 瞳孔回音：仅用清洗后的窗口标题 + 当前歌名检索（严禁用 RGB/亮度泛化词），且独立短锁在 await 前释放
    let deja_vu_keywords = extract_deja_vu_keywords(&title_disp, track.as_deref());
    let deja_vu: Option<DejaVuEcho> = {
        let db = state.db.lock().unwrap();
        find_deja_vu_echo(&db, &title_disp, track.as_deref(), &deja_vu_keywords)
    };

    let mut desc = format!("窗口《{}》({})", title_disp, cap.visual_telemetry);
    if let Some(ref tr) = track {
        let short_tr: String = tr.chars().take(18).collect();
        desc.push_str(&format!("｜正听:{}", short_tr));
    }
    if !nick.is_empty() {
        desc.push_str(&format!("｜称呼TA:{}", nick));
    }
    if let Some(ref q) = user_ask {
        let short_q: String = q.chars().take(24).collect();
        desc.push_str(&format!("｜TA问:{}", short_q));
    }
    if let Some(ref echo) = deja_vu {
        let short_ex: String = echo.excerpt.chars().take(18).collect();
        desc.push_str(&format!("\n[历史回音]{}天前:{}", echo.days_ago, short_ex));
    }

    // 取出图片 Base64，推理结束立即释放，绝不写入历史或长期持有
    let png_base64 = cap.png_base64.take();
    let try_multimodal = ready
        && png_base64.is_some()
        && model_likely_supports_vision(cfg.is_llama_cpp, has_mmproj, &cfg.model);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(24))
        .build()
        .map_err(|e| e.to_string())?;

    let mut raw_answer: Option<String> = None;
    let mut used_true_vision = false;

    if ready {
        let url = format!("{}/chat/completions", cfg.base_url.trim_end_matches('/'));

        // 1. 优先尝试真多模态 416px image_url（仅 ~140 视觉 tokens，绝不撑爆小模型上下文）
        if try_multimodal {
            if let Some(ref b64) = png_base64 {
                let data_uri = format!("data:image/png;base64,{}", b64);
                let mut body = serde_json::json!({
                    "model": cfg.model,
                    "messages": [
                        { "role": "system", "content": sys_prompt },
                        {
                            "role": "user",
                            "content": [
                                { "type": "image_url", "image_url": { "url": data_uri } },
                                { "type": "text", "text": format!("这是TA递给你看的屏幕（{}），快点评一句。", desc) }
                            ]
                        }
                    ],
                    "temperature": 0.78,
                    "max_tokens": 105,
                    "stream": false
                });
                if cfg.is_llama_cpp {
                    body["chat_template_kwargs"] = serde_json::json!({ "enable_thinking": false });
                }
                let mut req = client.post(&url).json(&body);
                if !cfg.api_key.trim().is_empty() {
                    req = req.bearer_auth(cfg.api_key.trim());
                }
                if let Ok(resp) = req.send().await {
                    if resp.status().is_success() {
                        if let Ok(j) = resp.json::<serde_json::Value>().await {
                            if let Some(txt) = j.pointer("/choices/0/message/content").and_then(|v| v.as_str()) {
                                let clean = llm::strip_thinking_blocks(txt);
                                if !llm::is_degenerate_text(&clean) && llm::count_cjk(&clean) >= 4 {
                                    raw_answer = Some(clean);
                                    used_true_vision = true;
                                }
                            }
                        }
                    }
                }
            }
        }

        // 2. 无缝回退：纯文本 4B + 416px 像素级亮度/色温/排版遥测微提示词（<= 145 tokens）
        if raw_answer.is_none() {
            let mut body = serde_json::json!({
                "model": cfg.model,
                "messages": [
                    { "role": "system", "content": sys_prompt },
                    { "role": "user", "content": format!("TA把屏幕凑给你看：{}", desc) }
                ],
                "temperature": 0.8,
                "max_tokens": 105,
                "stream": false
            });
            if cfg.is_llama_cpp {
                body["chat_template_kwargs"] = serde_json::json!({ "enable_thinking": false });
                body["repeat_penalty"] = serde_json::json!(1.12);
            }
            let mut req = client.post(&url).json(&body);
            if !cfg.api_key.trim().is_empty() {
                req = req.bearer_auth(cfg.api_key.trim());
            }
            if let Ok(resp) = req.send().await {
                if resp.status().is_success() {
                    if let Ok(j) = resp.json::<serde_json::Value>().await {
                        if let Some(txt) = j.pointer("/choices/0/message/content").and_then(|v| v.as_str()) {
                            let clean = llm::strip_thinking_blocks(txt);
                            if !llm::is_degenerate_text(&clean) && llm::count_cjk(&clean) >= 4 {
                                raw_answer = Some(clean);
                            }
                        }
                    }
                }
            }
        }
    }
    // 推理结束立刻销毁 Base64 图像内存
    drop(png_base64);

    let (reply, inner_os) = if let Some(ans) = raw_answer {
        let (b, os_opt) = llm::extract_os_block(&ans);
        let os = os_opt
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| llm::fallback_inner_os(mood_snapshot.mood, &mood_snapshot));
        (b, os)
    } else if let Some(ref echo) = deja_vu {
        (
            format!(
                "（前爪按住窗口边缘微微眯眼）……《{}》这画面有点眼熟，{}天前你也留过「{}」。",
                title_disp,
                echo.days_ago,
                echo.excerpt.chars().take(16).collect::<String>()
            ),
            "我记性可好了，才不会漏掉任何跟你有关的瞬间。".to_string(),
        )
    } else {
        (
            format!(
                "（前爪扒着窗口边凑近盯了一眼《{}》）{}……看这么入神，记得顺手揉我一下再继续。",
                title_disp, cap.visual_telemetry
            ),
            "肯主动把屏幕凑给我看，算你心里还有我。".to_string(),
        )
    };

    // 延迟后劲（+0 次额外 LLM 调用）：仅存脱敏短场景枚举，绝不存标题或截图
    let scene_tag = classify_scene_tag(cap.category, &cap.visual_telemetry);
    state
        .prebake
        .lock()
        .unwrap()
        .set_deja_vu_scene_tag(scene_tag.to_string());

    diag::info(
        "vision",
        format!(
            "借眼微缩扫视《{}》({}x{}, true_vision={}, deja_vu={})",
            title_disp,
            cap.width,
            cap.height,
            used_true_vision,
            deja_vu.is_some()
        ),
    );

    // 仅把极短文本写入历史，彻底释放 Base64 图像内存，杜绝多轮上下文膨胀
    let user_line = format!("（借他看了一眼《{}》）", title_disp);
    let final_h = state.hormones.lock().unwrap().clone();
    let (total_messages, unlocked_milestones, milestone_triggered, secrets_count) = {
        let db = state.db.lock().unwrap();
        let _ = db.append_message("user", &user_line, final_h.mood.tag());
        let _ = db.append_message_with_os("assistant", &reply, final_h.mood.tag(), &inner_os);
        let ms = db.check_and_unlock_milestone();
        let _ = db.save_hormones(&final_h);
        if let Some(ref pal) = cap.palette {
            let info = AmbientPaletteInfo {
                palette: pal.clone(),
                source: "vision_rgb".to_string(),
                updated_at: Utc::now().timestamp(),
            };
            if let Ok(json) = serde_json::to_string(&info) {
                db.set_kv(AMBIENT_PALETTE_KV_KEY, &json);
            }
        }
        (
            db.count_total_messages(),
            db.load_unlocked_milestones(),
            ms,
            db.count_secrets(),
        )
    };
    let media = state.media.lock().unwrap().snapshot();
    let brain_tag = if used_true_vision {
        format!("{}·真视觉", brain_label)
    } else {
        format!("{}·微遥测", brain_label)
    };

    if let Some(ref echo) = deja_vu {
        let caption = format!(
            "✨ {}天前的画面回音：{}",
            echo.days_ago,
            echo.excerpt.chars().take(18).collect::<String>()
        );
        let _ = app.emit(
            "polaroid-ready-hint",
            serde_json::json!({
                "reason": "deja_vu",
                "memory_id": echo.memory_id,
                "days_ago": echo.days_ago,
                "source_kind": echo.source_kind,
                "excerpt": echo.excerpt,
                "caption": caption,
                "os_line": inner_os,
            }),
        );
    }

    let _ = app.emit(
        "vision-glance-meta",
        serde_json::json!({
            "window_title": title_disp,
            "true_vision": used_true_vision,
            "width": cap.width,
            "height": cap.height,
            "deja_vu": deja_vu,
        }),
    );

    Ok(ReplyPayload {
        reply,
        inner_os,
        recalled_secret: None,
        mood: format!("{:?}", final_h.mood).to_lowercase(),
        mood_label: final_h.mood.label_zh().to_string(),
        heart_rate_bpm: final_h.heart_rate_bpm(),
        interrogation_left: final_h.interrogation_left,
        fake_block_remaining_sec: final_h.fake_block_remaining_sec(),
        active_buff: final_h.current_buff().map(|s| s.to_string()),
        buff_remaining_sec: final_h.buff_remaining_sec(),
        truth_serum_charges: final_h.truth_serum_charges,
        trust_base: final_h.trust_base,
        repair_count: final_h.repair_count,
        hormones: final_h,
        from_llm: ready,
        total_messages,
        unlocked_milestones,
        milestone_triggered,
        now_playing: media.track,
        media_repeat_count: media.repeat_count,
        secrets_count,
        interrogation_event: "none".to_string(),
        glitch_event: false,
        forced_choice: None,
        celebration_event: false,
        learned_catchphrase: None,
        reminder_saved: None,
        brain_used: brain_tag,
        aborted: false,
        streamed: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_ambient_palette_hex_bands() {
        let w = 12u32;
        let h = 9u32;
        let mut rgb = Vec::with_capacity((w * h * 3) as usize);
        for y in 0..h {
            for _x in 0..w {
                if y < 3 {
                    rgb.extend_from_slice(&[20, 40, 80]);
                } else if y < 6 {
                    rgb.extend_from_slice(&[220, 140, 30]);
                } else {
                    rgb.extend_from_slice(&[230, 235, 245]);
                }
            }
        }
        let pal = extract_ambient_palette_hex(w, h, &rgb);
        assert_eq!(pal[0], "#142850");
        assert_eq!(pal[1], "#dc8c1e");
        assert_eq!(pal[2], "#e6ebf5");
        assert!(pal.iter().all(|c| c.starts_with('#') && c.len() == 7));
    }

    #[test]
    fn test_extract_ambient_palette_hex_empty_fallback() {
        let pal = extract_ambient_palette_hex(0, 0, &[]);
        assert_eq!(pal.len(), 3);
        assert!(pal.iter().all(|c| c.starts_with('#') && c.len() == 7));
    }
}
