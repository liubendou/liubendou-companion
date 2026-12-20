//! v0.10.0 多脑引擎配置：
//! - `embedded`：默认内置 Qwen3.5-4B（100% 离线，开箱即用，8GB 省电兜底）
//! - `lan`：局域网另一台主机（如 RTX 5070 llama-server）或本机 Ollama，回家自动变聪明，出门失联自动回退 4B
//! - `api`：任意 OpenAI 兼容云端 API（DeepSeek / Gemini / OpenAI / 硅基流动 / 自定义），不填绝不联网

use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

use crate::llm::LlmConfig;
use crate::memory::MemoryStore;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrainConfig {
    pub mode: String, // "embedded" | "lan" | "api"
    pub lan_url: String,
    pub lan_model: String,
    pub lan_api_key: String,
    pub api_url: String,
    pub api_model: String,
    pub api_key: String,
    pub fallback_to_embedded: bool,
}

impl Default for BrainConfig {
    fn default() -> Self {
        Self {
            mode: "embedded".to_string(),
            lan_url: "http://127.0.0.1:11434/v1".to_string(),
            lan_model: "qwen3:8b".to_string(),
            lan_api_key: String::new(),
            api_url: "https://api.deepseek.com/v1".to_string(),
            api_model: "deepseek-chat".to_string(),
            api_key: String::new(),
            fallback_to_embedded: true,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct BrainTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub detail: String,
}

pub fn load_brain_config(db: &MemoryStore) -> BrainConfig {
    let def = BrainConfig::default();
    let mode = match db.get_kv("brain_mode").as_deref() {
        Some("lan") => "lan",
        Some("api") => "api",
        _ => "embedded",
    }
    .to_string();
    BrainConfig {
        mode,
        lan_url: db
            .get_kv("brain_lan_url")
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(def.lan_url),
        lan_model: db
            .get_kv("brain_lan_model")
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(def.lan_model),
        lan_api_key: db.get_kv("brain_lan_key").unwrap_or_default(),
        api_url: db
            .get_kv("brain_api_url")
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(def.api_url),
        api_model: db
            .get_kv("brain_api_model")
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(def.api_model),
        api_key: db.get_kv("brain_api_key").unwrap_or_default(),
        fallback_to_embedded: db.get_kv("brain_fallback_embedded").as_deref() != Some("0"),
    }
}

pub fn save_brain_config(db: &MemoryStore, cfg: &BrainConfig) -> BrainConfig {
    let mode = match cfg.mode.as_str() {
        "lan" => "lan",
        "api" => "api",
        _ => "embedded",
    };
    db.set_kv("brain_mode", mode);
    db.set_kv("brain_lan_url", cfg.lan_url.trim().trim_end_matches('/'));
    db.set_kv("brain_lan_model", cfg.lan_model.trim());
    db.set_kv("brain_lan_key", cfg.lan_api_key.trim());
    db.set_kv("brain_api_url", cfg.api_url.trim().trim_end_matches('/'));
    db.set_kv("brain_api_model", cfg.api_model.trim());
    db.set_kv("brain_api_key", cfg.api_key.trim());
    db.set_kv(
        "brain_fallback_embedded",
        if cfg.fallback_to_embedded { "1" } else { "0" },
    );
    load_brain_config(db)
}

/// 返回 (待调用的 LlmConfig, 是否外部大脑, 可读标签)
pub fn resolve_llm_target(
    brain: &BrainConfig,
    embedded_url: Option<String>,
) -> (LlmConfig, bool, String) {
    match brain.mode.as_str() {
        "lan" if !brain.lan_url.trim().is_empty() => {
            let url = normalize_v1_url(&brain.lan_url);
            let is_llama = url.contains(":8080") || url.contains(":8081");
            (
                LlmConfig {
                    base_url: url,
                    model: if brain.lan_model.trim().is_empty() {
                        "local-model".to_string()
                    } else {
                        brain.lan_model.trim().to_string()
                    },
                    api_key: brain.lan_api_key.trim().to_string(),
                    is_llama_cpp: is_llama,
                },
                true,
                format!("LAN·{}", brain.lan_model.trim()),
            )
        }
        "api" if !brain.api_url.trim().is_empty() && !brain.api_key.trim().is_empty() => {
            let url = normalize_v1_url(&brain.api_url);
            (
                LlmConfig {
                    base_url: url,
                    model: if brain.api_model.trim().is_empty() {
                        "deepseek-chat".to_string()
                    } else {
                        brain.api_model.trim().to_string()
                    },
                    api_key: brain.api_key.trim().to_string(),
                    is_llama_cpp: false,
                },
                true,
                format!("API·{}", brain.api_model.trim()),
            )
        }
        _ => (
            LlmConfig {
                base_url: embedded_url.unwrap_or_else(|| "http://127.0.0.1:18080/v1".to_string()),
                model: "liubendou-embedded".to_string(),
                api_key: String::new(),
                is_llama_cpp: true,
            },
            false,
            "内置 4B".to_string(),
        ),
    }
}

pub fn active_brain_label(brain: &BrainConfig) -> String {
    match brain.mode.as_str() {
        "lan" => {
            let m = brain.lan_model.trim();
            if m.is_empty() { "局域网大脑".to_string() } else { format!("LAN · {}", m) }
        }
        "api" if !brain.api_key.trim().is_empty() => {
            let m = brain.api_model.trim();
            if m.is_empty() { "云端 API".to_string() } else { format!("API · {}", m) }
        }
        _ => "内置 4B".to_string(),
    }
}

fn normalize_v1_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.ends_with("/chat/completions") {
        trimmed.trim_end_matches("/chat/completions").to_string()
    } else if trimmed.ends_with("/v1")
        || trimmed.ends_with("/openai")
        || trimmed.ends_with("/v1beta")
        || trimmed.ends_with("/v4")
    {
        trimmed.to_string()
    } else {
        format!("{}/v1", trimmed)
    }
}

pub async fn test_connection(base_url: &str, api_key: &str, model: &str) -> BrainTestResult {
    let norm = normalize_v1_url(base_url);
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return BrainTestResult {
                ok: false,
                latency_ms: 0,
                detail: format!("创建客户端失败: {}", e),
            };
        }
    };

    let t0 = Instant::now();
    // 1. 先尝试轻量 GET /models
    let models_url = format!("{}/models", norm);
    let mut req = client.get(&models_url);
    if !api_key.trim().is_empty() {
        req = req.bearer_auth(api_key.trim());
    }
    if let Ok(resp) = req.send().await {
        let ms = t0.elapsed().as_millis() as u64;
        if resp.status().is_success() {
            let body = resp.text().await.unwrap_or_default();
            let count = body.matches("\"id\"").count();
            return BrainTestResult {
                ok: true,
                latency_ms: ms,
                detail: format!("连接成功（{} ms，检测到约 {} 个模型，目标：{}）", ms, count.max(1), model),
            };
        }
        let code = resp.status();
        if code.as_u16() == 401 || code.as_u16() == 403 {
            return BrainTestResult {
                ok: false,
                latency_ms: ms,
                detail: format!("鉴权失败（HTTP {}），请检查 API Key", code.as_u16()),
            };
        }
    }

    // 2. 兜底发极短 1-token 对话探测（兼容部分未开放 /models 的服务）
    let chat_url = format!("{}/chat/completions", norm);
    let payload = serde_json::json!({
        "model": if model.trim().is_empty() { "default" } else { model.trim() },
        "messages": [{"role": "user", "content": "hi"}],
        "max_tokens": 4
    });
    let mut req2 = client.post(&chat_url).json(&payload);
    if !api_key.trim().is_empty() {
        req2 = req2.bearer_auth(api_key.trim());
    }
    match req2.send().await {
        Ok(resp) => {
            let ms = t0.elapsed().as_millis() as u64;
            if resp.status().is_success() {
                BrainTestResult {
                    ok: true,
                    latency_ms: ms,
                    detail: format!("对话接口通畅（{} ms，模型：{}）", ms, model),
                }
            } else {
                let st = resp.status().as_u16();
                let txt = resp.text().await.unwrap_or_default();
                let snip: String = txt.chars().take(120).collect();
                BrainTestResult {
                    ok: false,
                    latency_ms: ms,
                    detail: format!("HTTP {}：{}", st, snip),
                }
            }
        }
        Err(e) => BrainTestResult {
            ok: false,
            latency_ms: t0.elapsed().as_millis() as u64,
            detail: format!("无法连接（请确认地址与防火墙）：{}", e),
        },
    }
}

/// 统一全链路多脑路由器（供日记、潜意识做梦、手机传呼机、魔法拖入、预烘焙与视觉借眼共用）：
/// 返回 `(可用 LlmConfig, 是否已就绪可调, 是否本次临时唤醒了休眠的内置 4B, 大脑可读标签)`
pub async fn resolve_ready_llm(
    app: &tauri::AppHandle,
    wake_embedded_if_sleeping: bool,
) -> (LlmConfig, bool, bool, String) {
    use tauri::{Emitter, Manager};
    let state = app.state::<crate::AppState>();
    let brain_cfg = {
        let db = state.db.lock().unwrap();
        load_brain_config(&db)
    };
    let (primary_cfg, is_external, label) =
        resolve_llm_target(&brain_cfg, state.engine.endpoint_url());
    if is_external {
        return (primary_cfg, true, false, label);
    }

    let mut woke_from_sleep = false;
    if wake_embedded_if_sleeping && state.engine.is_sleeping() {
        let _ = app.emit("engine-status", state.engine.get_status());
        if state.engine.wake_if_sleeping().await {
            woke_from_sleep = true;
        }
        let _ = app.emit("engine-status", state.engine.get_status());
    }

    if let Some(url) = state.engine.endpoint_url() {
        (
            LlmConfig {
                base_url: url,
                model: "liubendou-embedded".to_string(),
                api_key: String::new(),
                is_llama_cpp: true,
            },
            true,
            woke_from_sleep,
            "内置 4B".to_string(),
        )
    } else {
        (primary_cfg, false, false, label)
    }
}
