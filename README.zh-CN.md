<div align="center">
  <h1>六本豆 · Liubendou Companion</h1>
  <p><strong>基于 Tauri 2、React 19 与 llama.cpp（本地 4B GGUF）的本地优先 Windows 8 窗口桌面 AI 伴侣。</strong></p>
  <p>
    <a href="https://github.com/liubendou/liubendou-companion/releases"><img src="https://img.shields.io/github/v/release/liubendou/liubendou-companion?include_prereleases&style=flat-square" alt="Release"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/AGPL--3.0-blue?style=flat-square" alt="AGPL-3.0"></a>
    <img src="https://img.shields.io/badge/Windows_10/11_x64-0078D6?style=flat-square" alt="Windows">
    <a href="README.md"><img src="https://img.shields.io/badge/Docs-English-informational?style=flat-square" alt="English"></a>
  </p>

  <p>
    <img src="./assets/demo-showcase.gif" alt="六本豆 v0.9.1 功能演示" width="760">
  </p>
</div>

**六本豆（Liubendou Companion）** 是一个使用 **Rust（Tauri 2）** 与 **TypeScript（React 19）** 编写的开源本地 Windows 桌面 AI 伴侣，通过 **llama.cpp**（优先 `Vulkan` 显卡加速，自动降级 CPU，闲置自动休眠释放 ~3 GB 显存/内存）在本地离线运行 **4B GGUF** 模型。完整终版 **`v0.9.1`** 共 **27,717 行代码**（前端主包 `153.91 kB` gzip，**8 种透明/分层窗口模式**，4 个按需懒加载子窗均由 `SubWindowErrorBoundary` 兜底），集合 6 表情水彩风雪白马尔济斯桌宠（**252.2 KB** WebP）、**7 大仿生激素**、实时心电图心率条、纯本地前台窗口感知、边缘偷看 & 手写便签浮窗、36 阶深夜交换秘密与秘密抽屉、台灯细雨陪伴、暗夜阁楼（**64.3 KB** WebP）与关系星图/梦境/时光胶囊、物理跳窗巡逻小狗、**4 套音频律动声色歌词舞台**（浮名 / 流光 / 莫奈 / 经典）与可逆 `WorkerW` 动态壁纸、**4 档桌面大捣蛋** + 老板键（`Ctrl+Shift+H`）、顶部**灵动岛**、魔法拖入、**可选 ChaCha20-Poly1305 端到端加密手机传呼机 PWA**（自托管 Python 中继）与免密码 NSIS 安装器。**桌面主程序默认零后台外联请求**。

> **最新版本：`v0.15.0`（《活镜与撕页》/ Project ANIMA Stage 2）** — `v0.10.0`–`v0.15.0` 完整变更见 [`CHANGELOG.md`](./CHANGELOG.md)（Studio 控制中心、FTS5 混合记忆、WASAPI 音频律动、跨设备破壁双向穿屏、纯 Win32 哈气雾面与弹性红线、3D 空间声场、Win32 DWM 60fps 爪间活镜、凌晨三点手撕时光便签、关窗未保存小救星）。下文部分体量与构建数据为 `v0.9.1` 基线实测。

---

## 使用前后对比（Before / After）

| 常规方案（Before） | 使用六本豆 `v0.9.1`（After） |
| :--- | :--- |
| 依赖云端 API Key、聊天记录上传第三方；传统 Electron 桌面壳体积大、内存高。 | **100% 本地 4B 离线推理**（主程序默认零外联，闲置自动休眠释放显存）；`153.91 kB` gzip 主包 + `2.13`–`18.77 kB` 懒加载子窗；**8 窗口全域共生**（聊天 / 偷看 / 便签 / 物理巡逻 / 4 套声色舞台 / 灵动岛 / 桌面大捣蛋 / 阁楼动态壁纸）；7 激素 + 36 阶秘密 + 暗夜阁楼 + 可选 E2E 手机传呼机 + 免密码 NSIS 安装器 + 本地 SQLite 持久化。 |

---

## 最快上手：让你的 AI 帮你装

把下面这句话发给 **Claude Code / Cursor / Codex / Antigravity**：

> 帮我克隆并配置 `https://github.com/liubendou/liubendou-companion`，执行 `python3 scripts/liubendou_cli.py --json --yes doctor` 检查环境、校验内置桌宠素材包，并确认 `npm run build` 能成功。

或安装自带 Agent Skill：

```bash
npx skills add liubendou/liubendou-companion
```

### 30 秒本地构建（Windows 10/11 64 位）

```bash
git clone https://github.com/liubendou/liubendou-companion.git
cd liubendou-companion
npm install
npm run build
# 将 llama-server.exe（及配套 DLL）放入 src-tauri/resources/bin/
# 将任意 4B GGUF 模型放入 src-tauri/resources/models/（详见 docs/quickstart.md）
# 也可在应用右上角设置里直接填写本地 Ollama / OpenAI 兼容接口
npm run tauri dev
```

---

## `v0.9.1` 全量核心能力

- **8 窗口全域共生 & `SubWindowErrorBoundary`（`src/main.tsx` / `desktop.rs` / `lib.rs`）**：
  - `main`：无边框可拖拽主窗 + 纯桌宠模式 + 系统托盘。
  - `peek`（`PeekOverlay.tsx`）：主窗失焦/最小化时从屏幕右侧边缘侧身偷看。
  - `note`（`StickyNoteOverlay.tsx`）：可拖拽火漆封蜡手写便签 & 3 款手绘卡片 + 离座回归自动贴条。
  - `roamer`（`RoamerOverlay.tsx` / `roamer.rs`）：物理跳窗巡逻小狗，沿桌面可见窗口标题栏奔跑跳跃，支持拖拽抛扔、逗毛线球与递纸条。
  - `stage`（`src/stage/*` / `music.rs`，懒加载 `18.77 kB` gzip）：4 套音频律动**声色歌词舞台**（浮名 / 流光 / 莫奈 / 经典），支持 LRC 同步、歌曲记忆烙印、表白 PV、原生拖入音频与可逆 `WorkerW` 歌词壁纸。
  - `island`（`DynamicIslandOverlay.tsx`，懒加载 `3.08 kB` gzip）：屏幕顶部居中灵动岛胶囊，实时展示通知、播放曲目与情绪脉搏。
  - `prank`（`PrankOverlay.tsx`，懒加载 `3.57 kB` gzip）：4 档非破坏性桌面大捣蛋（梅花爪印 / 红丝带围屏 / 情书轰炸 / 抢注意力）+ 全局老板键 **`Ctrl+Shift+H`** 一键全隐并还原壁纸。
  - `wallpaper`（`RoomWallpaperView.tsx`，懒加载 `2.13 kB` gzip）：可逆 `WorkerW` 暗夜阁楼动态桌面壁纸，随昼夜光线与心情同步变化。
- **离线 4B 侧车 + 3050 省电休眠（`sidecar.rs` / `llm.rs`）**：本地 `127.0.0.1` 自动拉起 `llama-server.exe`（Vulkan 加速 + CPU 自动降级），支持闲置自动休眠释放约 3 GB 显存/内存，唤醒秒级恢复。
- **7 大仿生激素、`<os>` 反差内心独白 & 实时心率条**：多巴胺/催产素/血清素/皮质醇/肾上腺素/内啡肽/褪黑素（`66`–`148` bpm 心电图）、长按偷看 `<os>`、吃醋审讯室、5 分钟假装拉黑、整活道具箱、10 秒对视赌约、四角红丝带、删字抓包与可选剪贴板吃醋（默认关闭）。
- **36 阶深夜交换秘密、秘密抽屉 & 台灯细雨陪伴（`v0.6.0`）**：3 档递进交换秘密永久提升信任基线，5 页秘密抽屉（AI 秘密日记与偷看抓包、截获簿、黑话本、高光罐子、提醒事项）与台灯细雨专注计时器。
- **暗夜阁楼、关系星图、潜意识做梦 & 时光胶囊（`v0.7.0`）**：可交互暗夜阁楼（`64.3 KB` WebP，含黑胶机热区）、关系星图、离线睡眠做梦与定时开启的时光胶囊。
- **可选 ChaCha20-Poly1305 E2E 手机传呼机 & 验签更新器（`server/` / `public-web/pager/`）**：纯 Rust + WebCrypto RFC 8439 AEAD 端到端加密手机 PWA 传呼机（零依赖 Python 自托管中继 `LIUBENDOU_RELAY_URL`）与可选 SHA-256 校验更新（`LIUBENDOU_UPDATE_URL`），未配置时零外联。
- **魔法拖入 & 免密码 NSIS 安装器**：支持图片拍立得装裱、文本朗读吐槽、音频直开声色舞台；配备免密码 64 位 NSIS 安装脚本与原生 Win32 断点续传下载器。

---

## 已完成开源里程碑（`v0.1.0` → `v0.15.0`）

- [x] **`v0.15.0`** — Project ANIMA Stage 2《活镜与撕页》：Win32 DWM 60fps 零拷贝爪间活镜（45 字节 packed ABI、隐私避让与拍立得纸框）、凌晨三点手撕时光便签与 3 色余温色卡、关窗未保存 `Ctrl+S` 小救星、Studio 实验室与 Web 冒烟校验（`scripts/test_v15_web.mjs`）

- [x] **`v0.14.0`** — Project ANIMA Stage 1《破壁与呼吸》：跨设备 E2E 破壁双向穿屏（2500ms ACK 守护）、纯 Win32 哈气雾面与弹性红线牵引、声波玻璃涟漪、3D 空间声场、多 DPI 坐标助手、Studio 实验室与 Web 冒烟校验（`scripts/test_v14_web.mjs`）
- [x] **`v0.13.0`** — v0.10–v0.13 累积同步：Studio 控制中心、FTS5 混合记忆与周报、2.5D 预烘焙与拍立得、WASAPI 律动、紧致矩形 Win32 分层特效、传呼机 2.0 与三幕结局

- [x] **`v0.1.0`** — 离线 4B 核心、7 激素引擎、`<os>` 内心独白、6 表情马尔济斯 + 6 款头饰、SQLite 记忆、CLI/MCP/Skill
- [x] **`v0.2.0`** — 原生 Win32 断点续传模型下载器、免密码 NSIS 安装器、里程碑剧场
- [x] **`v0.3.0`** — 实时心率条、前台窗口感知、冷战与哄人破防机制
- [x] **`v0.4.0`** — 边缘偷看浮窗与 5 分钟假装拉黑彩蛋
- [x] **`v0.5.0`** — 删字抓包、可选剪贴板吃醋、整活道具箱、10 秒对视赌约、手写便签与红丝带
- [x] **`v0.6.0`** — 36 阶深夜交换秘密、黑话本、高光罐子、秘密抽屉与台灯细雨陪伴
- [x] **`v0.7.0`** — 暗夜阁楼、物理跳窗巡逻小狗、潜意识做梦、关系星图、时光胶囊与可选 E2E 手机传呼机 PWA
- [x] **`v0.8.0`** — 4 套声色歌词舞台（浮名 / 流光 / 莫奈 / 经典）、可逆 `WorkerW` 歌词壁纸与 LLM 自动休眠
- [x] **`v0.9.0`** — 桌面大捣蛋 4 档恶作剧、顶部灵动岛、阁楼动态壁纸、魔法拖入与老板键（`Ctrl+Shift+H`）
- [x] **`v0.9.1`** — 子窗口 `SubWindowErrorBoundary`、WebView2 异步建窗防死锁（`wry#583`）、黑胶热区与舞台拖入修复、全量文档与基准同步

---

## 实测体量（`v0.9.1`）

运行 `python3 benchmarks/measure_repo.py --json --yes` 复现：

| 指标 | `v0.9.1` 实测值 |
| :--- | ---: |
| 源码总行数（Rust / TS+TSX / CSS / Relay Py / 安装器 C） | **27,717 行**（`13,478` / `12,889` / `435` / `394` / `521`） |
| 窗口模式数（`main` / `peek` / `note` / `roamer` / `stage` / `island` / `prank` / `wallpaper`） | **8** |
| `tsc && vite build` 耗时 | **6.26 s**（`vite build` `3.10 s`） |
| Windows 交叉编译 `cargo check --release --locked` | **4.08 s**（0 报错、0 警告） |
| 主 JS / CSS 体积（gzip） | **153.91 kB** / **19.60 kB** |
| 懒加载子窗体积（gzip）：舞台 / 捣蛋 / 灵动岛 / 壁纸 | **18.77 kB** / **3.57 kB** / **3.08 kB** / **2.13 kB** |
| 原生 Win32 `ModelDownloader.exe`（MinGW-w64 `-O2`） | **424.5 KB**（`434,662` 字节，0 警告） |
| 视觉素材：6 表情马尔济斯 WebP / 暗夜阁楼 WebP | **252.2 KB** / **64.3 KB** |
| 主程序默认后台外联请求数 | **0** |

## 开源协议

本项目采用 **GNU Affero General Public License v3.0（AGPL-3.0-only）**，详见 [`LICENSE`](./LICENSE)。
