//! v0.10.0 轻量环形诊断日志缓冲（纯内存 200 条，零磁盘膨胀，自动脱敏 API Key / 口令）

use chrono::Local;
use serde::Serialize;
use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};

const MAX_ENTRIES: usize = 200;

#[derive(Debug, Clone, Serialize)]
pub struct DiagEntry {
    pub ts: String,
    pub level: String, // "INFO" | "WARN" | "ERROR"
    pub module: String,
    pub message: String,
}

static LOG_BUF: OnceLock<Mutex<VecDeque<DiagEntry>>> = OnceLock::new();

fn buf() -> &'static Mutex<VecDeque<DiagEntry>> {
    LOG_BUF.get_or_init(|| Mutex::new(VecDeque::with_capacity(MAX_ENTRIES + 8)))
}

fn sanitize(msg: &str) -> String {
    let mut out = String::with_capacity(msg.len().min(360));
    let mut redact_next = false;
    for word in msg.split_whitespace() {
        if !out.is_empty() {
            out.push(' ');
        }
        let lower = word.to_lowercase();
        if redact_next {
            redact_next = false;
            out.push_str("***");
        } else if lower == "bearer" {
            out.push_str(word);
            redact_next = true;
        } else if (lower.starts_with("sk-")
            || lower.starts_with("aiza")
            || lower.starts_with("ghp_")
            || lower.starts_with("hf_")
            || lower.starts_with("eyj")
            || lower.starts_with("bearer:"))
            && word.len() > 8
        {
            out.push_str(&word.chars().take(5).collect::<String>());
            out.push_str("***");
        } else {
            out.push_str(word);
        }
        if out.len() >= 360 {
            out.push_str("…");
            break;
        }
    }
    out
}

pub fn push(level: &str, module: &str, msg: impl AsRef<str>) {
    let entry = DiagEntry {
        ts: Local::now().format("%H:%M:%S").to_string(),
        level: level.to_string(),
        module: module.to_string(),
        message: sanitize(msg.as_ref()),
    };
    if let Ok(mut q) = buf().lock() {
        if q.len() >= MAX_ENTRIES {
            q.pop_front();
        }
        q.push_back(entry);
    }
}

pub fn info(module: &str, msg: impl AsRef<str>) {
    push("INFO", module, msg);
}

pub fn warn(module: &str, msg: impl AsRef<str>) {
    push("WARN", module, msg);
}

pub fn error(module: &str, msg: impl AsRef<str>) {
    push("ERROR", module, msg);
}

pub fn snapshot(limit: usize) -> Vec<DiagEntry> {
    let Ok(q) = buf().lock() else {
        return vec![];
    };
    let take = limit.clamp(1, MAX_ENTRIES);
    q.iter().rev().take(take).cloned().collect::<Vec<_>>().into_iter().rev().collect()
}

pub fn clear() {
    if let Ok(mut q) = buf().lock() {
        q.clear();
    }
}
