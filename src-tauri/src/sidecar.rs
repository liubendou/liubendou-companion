use std::fs::OpenOptions;
use std::io::Write;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

use crate::llm::{count_cjk, extract_mood_and_reply, is_degenerate_text};
use crate::emotion::MoodMode;
use crate::persona::LOCKED_PERSONA_CORE;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[cfg(target_os = "windows")]
mod win_job {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;

    #[repr(C)]
    #[derive(Default)]
    struct IoCounters {
        read_op: u64,
        write_op: u64,
        other_op: u64,
        read_bytes: u64,
        write_bytes: u64,
        other_bytes: u64,
    }

    #[repr(C)]
    #[derive(Default)]
    struct JobObjectBasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *mut c_void, lp_name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(
            h_job: *mut c_void,
            job_object_info_class: i32,
            lp_job_object_info: *const c_void,
            cb_job_object_info_length: u32,
        ) -> i32;
        fn AssignProcessToJobObject(h_job: *mut c_void, h_process: *mut c_void) -> i32;
    }

    /// 绑定内核级 Job Object（父进程异常崩溃/abort/任务管理器强杀时，Windows 内核自动回收 llama-server.exe，零显存残留）
    pub fn attach_kill_on_close(child: &Child) {
        static JOB_HANDLE: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
        let job = *JOB_HANDLE.get_or_init(|| unsafe {
            let h = CreateJobObjectW(std::ptr::null_mut(), std::ptr::null());
            if !h.is_null() {
                let mut info = JobObjectExtendedLimitInformation::default();
                info.basic_limit_information.limit_flags = 0x00002000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                let _ = SetInformationJobObject(
                    h,
                    9, // JobObjectExtendedLimitInformation
                    &info as *const _ as *const c_void,
                    std::mem::size_of::<JobObjectExtendedLimitInformation>() as u32,
                );
            }
            h as usize
        });
        if job != 0 {
            unsafe {
                let _ = AssignProcessToJobObject(
                    job as *mut c_void,
                    child.as_raw_handle() as *mut c_void,
                );
            }
        }
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct EngineStatus {
    pub state: String,       // "starting" | "ready" | "sleeping" | "fallback" | "error"
    pub backend: String,     // "vulkan-safe" | "vulkan-fp32" | "cpu" | "none"
    pub port: u16,
    pub model_name: String,
    pub detail: String,
    pub low_ram: bool,
    pub total_ram_mb: u64,
}

#[derive(Clone, Copy)]
enum BackendProfile {
    VulkanSafe,
    VulkanFp32,
    Cpu,
}

impl BackendProfile {
    fn name(self) -> &'static str {
        match self {
            BackendProfile::VulkanSafe => "vulkan-safe",
            BackendProfile::VulkanFp32 => "vulkan-fp32",
            BackendProfile::Cpu => "cpu",
        }
    }

    fn gpu_layers(self) -> u32 {
        match self {
            BackendProfile::VulkanSafe | BackendProfile::VulkanFp32 => 99,
            BackendProfile::Cpu => 0,
        }
    }

    fn hint(self) -> &'static str {
        match self {
            BackendProfile::VulkanSafe => "正在用显卡安全模式唤醒六本豆...",
            BackendProfile::VulkanFp32 => "正在切换显卡高精度 FP32 模式唤醒六本豆...",
            BackendProfile::Cpu => "正在切换通用 CPU 模式唤醒六本豆...",
        }
    }
}

struct LaunchPaths {
    bin: PathBuf,
    model: PathBuf,
    mmproj: Option<PathBuf>,
    log_path: PathBuf,
    model_name: String,
    verified_profile: Option<BackendProfile>,
}

pub struct EmbeddedLlmManager {
    child: Mutex<Option<Child>>,
    status: Mutex<EngineStatus>,
    launch_paths: Mutex<Option<LaunchPaths>>,
    wake_lock: tokio::sync::Mutex<()>,
    low_ram: bool,
    total_ram_mb: u64,
}

impl EmbeddedLlmManager {
    pub fn new() -> Self {
        let total_ram_mb = crate::window_watch::get_total_ram_mb();
        let low_ram = crate::window_watch::is_low_ram_machine();
        Self {
            child: Mutex::new(None),
            status: Mutex::new(EngineStatus {
                state: "starting".to_string(),
                backend: "detecting".to_string(),
                port: 0,
                model_name: String::new(),
                detail: if low_ram {
                    "检测到轻量内存机型，正以低显存安全模式唤醒六本豆...".to_string()
                } else {
                    "正在唤醒六本豆的大脑...".to_string()
                },
                low_ram,
                total_ram_mb,
            }),
            launch_paths: Mutex::new(None),
            wake_lock: tokio::sync::Mutex::new(()),
            low_ram,
            total_ram_mb,
        }
    }

    pub fn is_low_ram(&self) -> bool {
        self.low_ram
    }

    pub fn total_ram_mb(&self) -> u64 {
        self.total_ram_mb
    }

    pub fn is_sleeping(&self) -> bool {
        self.status.lock().unwrap().state == "sleeping"
    }

    pub fn is_ready(&self) -> bool {
        self.status.lock().unwrap().state == "ready"
    }

    pub fn has_vision_mmproj(&self) -> bool {
        self.launch_paths
            .lock()
            .unwrap()
            .as_ref()
            .and_then(|p| p.mmproj.as_ref())
            .is_some()
    }

    pub fn get_status(&self) -> EngineStatus {
        self.status.lock().unwrap().clone()
    }

    pub fn endpoint_url(&self) -> Option<String> {
        let st = self.status.lock().unwrap();
        if st.state == "ready" && st.port > 0 {
            Some(format!("http://127.0.0.1:{}/v1", st.port))
        } else {
            None
        }
    }

    fn set_status(&self, st: EngineStatus) {
        *self.status.lock().unwrap() = st;
    }

    /// 查找内置的 llama-server 可执行文件、主 GGUF 模型与可选视觉 mmproj 模型
    pub fn locate_embedded_assets(
        resource_dir: &Path,
    ) -> (Option<PathBuf>, Option<PathBuf>, Option<PathBuf>) {
        let bin_name = if cfg!(target_os = "windows") {
            "llama-server.exe"
        } else {
            "llama-server"
        };

        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()));

        let mut bin_candidates = Vec::new();
        let mut model_dirs = Vec::new();

        if let Some(ref ed) = exe_dir {
            bin_candidates.push(ed.join("resources").join("bin").join(bin_name));
            bin_candidates.push(ed.join("bin").join(bin_name));
            model_dirs.push(ed.join("resources").join("models"));
            model_dirs.push(ed.join("models"));
        }
        bin_candidates.push(resource_dir.join("bin").join(bin_name));
        bin_candidates.push(resource_dir.join("resources").join("bin").join(bin_name));
        bin_candidates.push(PathBuf::from("resources").join("bin").join(bin_name));

        model_dirs.push(resource_dir.join("models"));
        model_dirs.push(resource_dir.join("resources").join("models"));
        model_dirs.push(PathBuf::from("models"));

        let server_bin = bin_candidates.into_iter().find(|p| p.exists());

        let mut model_file = None;
        let mut mmproj_file = None;
        for dir in model_dirs {
            if let Ok(entries) = std::fs::read_dir(&dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    let is_gguf = path
                        .extension()
                        .and_then(|e| e.to_str())
                        .map(|e| e.eq_ignore_ascii_case("gguf"))
                        .unwrap_or(false);
                    if !is_gguf {
                        continue;
                    }
                    let fname_lower = path
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_lowercase();
                    if fname_lower.contains("mmproj") {
                        if mmproj_file.is_none() {
                            mmproj_file = Some(path);
                        }
                    } else if model_file.is_none() {
                        model_file = Some(path);
                    }
                }
            }
            if model_file.is_some() {
                break;
            }
        }

        (server_bin, model_file, mmproj_file)
    }

    fn pick_free_port() -> u16 {
        TcpListener::bind("127.0.0.1:0")
            .and_then(|l| l.local_addr())
            .map(|a| a.port())
            .unwrap_or(18080)
    }

    fn append_canary_log(log_path: &Path, line: &str) {
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(log_path) {
            let _ = writeln!(f, "[liubendou-canary] {}", line);
        }
    }

    fn spawn_server(
        bin: &Path,
        model: &Path,
        mmproj: Option<&Path>,
        port: u16,
        profile: BackendProfile,
        log_path: Option<&Path>,
    ) -> std::io::Result<Child> {
        let threads = std::thread::available_parallelism()
            .map(|n| n.get().clamp(2, 8))
            .unwrap_or(4);

        let mut cmd = Command::new(bin);
        if let Some(bin_dir) = bin.parent() {
            cmd.current_dir(bin_dir);
        }

        // Qwen3.5 混合 Gated DeltaNet 架构（仅 8 层全注意力，每 1024 token KV 仅占 32MB）：
        // 8GB 机型安全升级为 3072 上下文，彻底避免多轮长对话触发 HTTP 400 上下文溢出
        let low_ram = crate::window_watch::is_low_ram_machine();
        let ctx_len = if low_ram { "3072" } else { "4096" };

        cmd.arg("-m")
            .arg(model);
        if let Some(mp) = mmproj {
            cmd.arg("--mmproj").arg(mp);
        }
        cmd.arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(port.to_string())
            .arg("-c")
            .arg(ctx_len)
            .arg("-ngl")
            .arg(profile.gpu_layers().to_string())
            .arg("-sm")
            .arg("none")
            .arg("-fa")
            .arg("off")
            .arg("-t")
            .arg(threads.to_string())
            .arg("--jinja")
            .arg("--no-webui")
            .stdout(Stdio::null());

        if low_ram {
            // RTX 3050 4GB / 8GB RAM 机型缩小 KV 与批处理缓冲，节省 ~400-550MB 显存/内存
            cmd.arg("-b").arg("256").arg("-ub").arg("128");
        }

        match profile {
            BackendProfile::VulkanSafe => {
                // 屏蔽 RTX 50 系 / AMD / Intel Windows Vulkan 驱动上已知会诱发 Qwen3.5 乱码的实验着色器
                cmd.env("GGML_VK_DISABLE_COOPMAT", "1")
                    .env("GGML_VK_DISABLE_COOPMAT2", "1")
                    .env("GGML_VK_DISABLE_GDN_CHUNKED", "1")
                    .env("GGML_VK_DISABLE_FP8_MATMUL", "1")
                    .env("GGML_VK_DISABLE_FP8_NATIVE", "1");
            }
            BackendProfile::VulkanFp32 => {
                // 纯 FP32 Vulkan 精度兜底：根治半精度溢出
                cmd.env("GGML_VK_DISABLE_COOPMAT", "1")
                    .env("GGML_VK_DISABLE_COOPMAT2", "1")
                    .env("GGML_VK_DISABLE_GDN_CHUNKED", "1")
                    .env("GGML_VK_DISABLE_FP8_MATMUL", "1")
                    .env("GGML_VK_DISABLE_FP8_NATIVE", "1")
                    .env("GGML_VK_DISABLE_F16", "1")
                    .env("GGML_VK_DISABLE_BFLOAT16", "1")
                    .env("GGML_VK_DISABLE_FUSION", "1");
            }
            BackendProfile::Cpu => {}
        }

        let stderr_cfg = log_path
            .and_then(|p| OpenOptions::new().create(true).write(true).truncate(true).open(p).ok())
            .map(Stdio::from)
            .unwrap_or_else(Stdio::null);
        cmd.stderr(stderr_cfg);

        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let child = cmd.spawn()?;
        #[cfg(target_os = "windows")]
        win_job::attach_kill_on_close(&child);
        Ok(child)
    }

    /// 真实中文吐字金丝雀自检：
    /// 用完整人设系统提示词跑一次真实推理，彻底杜绝某块显卡 Vulkan 驱动虽能通过 /health 却吐英文/俄文乱码的情况
    async fn verify_backend_canary(&self, port: u16, log_path: &Path, backend_name: &str) -> bool {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(35))
            .build()
            .unwrap_or_default();
        let url = format!("http://127.0.0.1:{}/v1/chat/completions", port);

        let body = serde_json::json!({
            "model": "liubendou-embedded",
            "messages": [
                {
                    "role": "system",
                    "content": format!(
                        "{}\n\n[抓包感知] 对方此刻电脑前台正开着窗口：「桌面」",
                        LOCKED_PERSONA_CORE
                    )
                },
                {
                    "role": "user",
                    "content": "你好呀六本豆，只用一句简短中文跟我打招呼。"
                }
            ],
            "temperature": 0.35,
            "top_p": 0.80,
            "top_k": 20,
            "min_p": 0.0,
            "repeat_penalty": 1.05,
            "max_tokens": 48,
            "stop": ["<|im_end|>", "<|endoftext|>", "<|im_start|>"],
            "chat_template_kwargs": { "enable_thinking": false }
        });

        let Ok(resp) = client.post(&url).json(&body).send().await else {
            Self::append_canary_log(log_path, &format!("{}: canary HTTP failed", backend_name));
            return false;
        };
        if !resp.status().is_success() {
            Self::append_canary_log(
                log_path,
                &format!("{}: canary HTTP status {}", backend_name, resp.status()),
            );
            return false;
        }
        let Ok(val) = resp.json::<serde_json::Value>().await else {
            Self::append_canary_log(log_path, &format!("{}: canary JSON parse failed", backend_name));
            return false;
        };
        let raw = val["choices"][0]["message"]["content"]
            .as_str()
            .unwrap_or_default();
        let (_, cleaned) = extract_mood_and_reply(raw, MoodMode::Tsundere);
        let ok = !is_degenerate_text(&cleaned) && count_cjk(&cleaned) >= 4;
        Self::append_canary_log(
            log_path,
            &format!("{}: ok={} sample={:?}", backend_name, ok, cleaned),
        );
        ok
    }

    /// 三级全 Windows 硬件自适应启动 + 实测中文吐字金丝雀自检：
    /// 1) Vulkan 安全加速 -> 2) Vulkan 纯 FP32 高精度 -> 3) 纯 CPU 绝对稳定模式
    pub async fn start_auto(&self, resource_dir: PathBuf, data_dir: PathBuf) {
        let _guard = self.wake_lock.lock().await;
        let (bin_opt, model_opt, mmproj_opt) = Self::locate_embedded_assets(&resource_dir);
        let (Some(bin), Some(model)) = (bin_opt, model_opt) else {
            self.set_status(EngineStatus {
                state: "fallback".to_string(),
                backend: "none".to_string(),
                port: 0,
                model_name: "未检测到内置 GGUF".to_string(),
                detail: "未找到内置模型文件（resources/models/*.gguf），当前已启用离线人格演示模式。".to_string(),
                low_ram: self.low_ram,
                total_ram_mb: self.total_ram_mb,
            });
            return;
        };

        let model_name = model
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("liubendou.gguf")
            .to_string();
        let log_path = data_dir.join("llama-server.log");

        *self.launch_paths.lock().unwrap() = Some(LaunchPaths {
            bin: bin.clone(),
            model: model.clone(),
            mmproj: mmproj_opt.clone(),
            log_path: log_path.clone(),
            model_name: model_name.clone(),
            verified_profile: None,
        });

        let profiles = [
            BackendProfile::VulkanSafe,
            BackendProfile::VulkanFp32,
            BackendProfile::Cpu,
        ];

        for profile in profiles {
            if self
                .try_launch_profile(
                    &bin,
                    &model,
                    mmproj_opt.as_deref(),
                    &model_name,
                    &log_path,
                    profile,
                    false,
                )
                .await
            {
                if let Some(lp) = self.launch_paths.lock().unwrap().as_mut() {
                    lp.verified_profile = Some(profile);
                }
                return;
            }
        }

        self.stop();
        self.set_status(EngineStatus {
            state: "error".to_string(),
            backend: "none".to_string(),
            port: 0,
            model_name,
            detail: "推理引擎启动失败（请查看本地日志或确认已安装 VC++ 运行库）。".to_string(),
            low_ram: self.low_ram,
            total_ram_mb: self.total_ram_mb,
        });
    }

    /// 优雅休眠：释放 llama-server 占用的 ~3 GB 显存/内存（保留路径以便打字秒唤醒）
    pub fn sleep_now(&self) -> bool {
        let cur = self.status.lock().unwrap().clone();
        if cur.state != "ready" {
            return false;
        }
        self.stop();
        self.set_status(EngineStatus {
            state: "sleeping".to_string(),
            backend: cur.backend,
            port: 0,
            model_name: cur.model_name,
            detail: "已小睡省电（已释放显存/内存，发消息立即唤醒）".to_string(),
            low_ram: self.low_ram,
            total_ram_mb: self.total_ram_mb,
        });
        true
    }

    /// 若处于休眠态则自动使用上次已验证通过的后端快速重启唤醒（跳过重复金丝雀以缩短等待）
    pub async fn wake_if_sleeping(&self) -> bool {
        if !self.is_sleeping() {
            return self.is_ready();
        }
        let _guard = self.wake_lock.lock().await;
        if !self.is_sleeping() {
            return self.is_ready();
        }
        let info = {
            let lp = self.launch_paths.lock().unwrap();
            lp.as_ref().map(|p| {
                (
                    p.bin.clone(),
                    p.model.clone(),
                    p.mmproj.clone(),
                    p.model_name.clone(),
                    p.log_path.clone(),
                    p.verified_profile,
                )
            })
        };
        let Some((bin, model, mmproj, model_name, log_path, verified)) = info else {
            return false;
        };
        if let Some(prof) = verified {
            if self
                .try_launch_profile(
                    &bin,
                    &model,
                    mmproj.as_deref(),
                    &model_name,
                    &log_path,
                    prof,
                    true,
                )
                .await
            {
                return true;
            }
        }
        for prof in [
            BackendProfile::VulkanSafe,
            BackendProfile::VulkanFp32,
            BackendProfile::Cpu,
        ] {
            if self
                .try_launch_profile(
                    &bin,
                    &model,
                    mmproj.as_deref(),
                    &model_name,
                    &log_path,
                    prof,
                    false,
                )
                .await
            {
                if let Some(lp) = self.launch_paths.lock().unwrap().as_mut() {
                    lp.verified_profile = Some(prof);
                }
                return true;
            }
        }
        false
    }

    async fn try_launch_profile(
        &self,
        bin: &Path,
        model: &Path,
        mmproj: Option<&Path>,
        model_name: &str,
        log_path: &Path,
        profile: BackendProfile,
        skip_canary: bool,
    ) -> bool {
        self.stop();
        let port = Self::pick_free_port();
        self.set_status(EngineStatus {
            state: "starting".to_string(),
            backend: profile.name().to_string(),
            port,
            model_name: model_name.to_string(),
            detail: profile.hint().to_string(),
            low_ram: self.low_ram,
            total_ram_mb: self.total_ram_mb,
        });

        let Ok(child) = Self::spawn_server(bin, model, mmproj, port, profile, Some(log_path)) else {
            return false;
        };
        *self.child.lock().unwrap() = Some(child);

        if !self.wait_until_healthy(port, Duration::from_secs(45)).await {
            return false;
        }

        let ok = if skip_canary {
            true
        } else {
            self.set_status(EngineStatus {
                state: "starting".to_string(),
                backend: profile.name().to_string(),
                port,
                model_name: model_name.to_string(),
                detail: "正在校验大脑语言稳定性...".to_string(),
                low_ram: self.low_ram,
                total_ram_mb: self.total_ram_mb,
            });
            self.verify_backend_canary(port, log_path, profile.name()).await
        };

        if ok {
            let tag = if self.low_ram {
                format!("{}-ECO", profile.name().to_uppercase())
            } else {
                profile.name().to_uppercase()
            };
            self.set_status(EngineStatus {
                state: "ready".to_string(),
                backend: profile.name().to_string(),
                port,
                model_name: model_name.to_string(),
                detail: format!("内置 4B 已就绪 ({})", tag),
                low_ram: self.low_ram,
                total_ram_mb: self.total_ram_mb,
            });
            return true;
        }
        false
    }

    /// 运行期自动自愈：若 GPU 模式下某次长对话突发显卡驱动精度异常，自动热切换到纯 CPU 模式并持久化记录
    pub async fn force_cpu_fallback(&self) -> bool {
        let _guard = self.wake_lock.lock().await;
        {
            let st = self.status.lock().unwrap();
            if st.backend == "cpu" {
                return false;
            }
        }
        let paths = {
            let guard = self.launch_paths.lock().unwrap();
            guard.as_ref().map(|p| {
                (
                    p.bin.clone(),
                    p.model.clone(),
                    p.mmproj.clone(),
                    p.model_name.clone(),
                    p.log_path.clone(),
                )
            })
        };
        let Some((bin, model, mmproj, model_name, log_path)) = paths else {
            return false;
        };
        let ok = self
            .try_launch_profile(
                &bin,
                &model,
                mmproj.as_deref(),
                &model_name,
                &log_path,
                BackendProfile::Cpu,
                false,
            )
            .await;
        if ok {
            if let Some(lp) = self.launch_paths.lock().unwrap().as_mut() {
                lp.verified_profile = Some(BackendProfile::Cpu);
            }
        }
        ok
    }

    async fn wait_until_healthy(&self, port: u16, timeout: Duration) -> bool {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(2))
            .build()
            .unwrap_or_default();
        let url = format!("http://127.0.0.1:{}/health", port);
        let start = std::time::Instant::now();

        while start.elapsed() < timeout {
            {
                let mut guard = self.child.lock().unwrap();
                if let Some(ref mut c) = *guard {
                    if let Ok(Some(_)) = c.try_wait() {
                        return false;
                    }
                } else {
                    return false;
                }
            }

            if let Ok(resp) = client.get(&url).send().await {
                if resp.status().is_success() {
                    let body = resp.text().await.unwrap_or_default();
                    let still_alive = self
                        .child
                        .lock()
                        .unwrap()
                        .as_mut()
                        .map(|c| matches!(c.try_wait(), Ok(None)))
                        .unwrap_or(false);
                    if still_alive && body.contains("ok") {
                        return true;
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(450)).await;
        }
        false
    }

    pub fn stop(&self) {
        if let Some(mut child) = self.child.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Drop for EmbeddedLlmManager {
    fn drop(&mut self) {
        self.stop();
    }
}
