<div align="center">
  <h1>六本豆 · Liubendou Companion</h1>
  <p><strong>基于 Tauri 2、React 19 与 llama.cpp（本地 4B GGUF）的本地优先 Windows 桌面 AI 伴侣。</strong></p>
  <p>
    <a href="https://github.com/liubendou/liubendou-companion/releases"><img src="https://img.shields.io/github/v/release/liubendou/liubendou-companion?include_prereleases&style=flat-square" alt="Release"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/AGPL--3.0-blue?style=flat-square" alt="AGPL-3.0"></a>
    <img src="https://img.shields.io/badge/Windows_10/11_x64-0078D6?style=flat-square" alt="Windows">
    <a href="README.md"><img src="https://img.shields.io/badge/Docs-English-informational?style=flat-square" alt="English"></a>
  </p>

  <p>
    <img src="./assets/demo-showcase.gif" alt="六本豆 v0.5.0 功能演示" width="760">
  </p>
</div>

**六本豆（Liubendou Companion）** 是一个使用 **Rust（Tauri 2）** 与 **TypeScript（React 19）** 编写的开源本地 Windows 桌面恋爱伴侣，通过 **llama.cpp**（优先 `Vulkan` 显卡加速，自动降级 CPU）在本地离线运行 **4B GGUF** 模型。当前 **`v0.5.0`** 共 **10,709 行代码**（前端主包 `116.39 kB` gzip，**3 种窗口模式**），包含 6 表情水彩风雪白马尔济斯桌宠（**252.2 KB** WebP）、6 款动态头饰、**7 大仿生激素**状态机、**实时心电图心率条**（`66`–`148` bpm）、纯本地前台窗口感知、**边缘偷看 & 手写便签透明浮窗**（`peek` / `note` 窗口）、整活道具箱、10 秒对视赌约、四角蔓延红丝带、删字抓包与可选剪贴板吃醋（默认关闭）、吃醋审讯室/5 分钟假装拉黑/得失效应耳红破防、`<os>` 反差内心独白、可插拔 `PetRenderer` 接口、本地 SQLite 记忆、`1,000 / 10,000 / 100,000` 句里程碑剧场，以及可选的**免密码 NSIS 安装器**与**原生 Win32 断点续传下载器**（`195.5 KB`）。**桌面主程序开箱纯离线、零后台联网请求**。

> **分批开源路线**：`v0.5.0` 已合入便签/手绘浮窗、10 秒对视赌约、四角红丝带、整活道具箱、删字抓包与可选剪贴板吃醋；后续 `v0.6.0` → `v0.9.x` 将按版本陆续开源 36 阶交换秘密、暗夜阁楼、物理巡逻小狗、4 套声色歌词舞台、顶部灵动岛、桌面大捣蛋与可选 E2E 手机传呼机。欢迎点 **Star / Watch** 追更！

---

## 使用前后对比（Before / After）

| 常规方案（Before） | 使用六本豆 `v0.5.0`（After） |
| :--- | :--- |
| 依赖云端 API Key、聊天记录上传第三方；传统 Electron 桌面壳体积大、内存高。 | **100% 本地 4B 离线推理**（主程序默认零外联）；`116.39 kB` gzip JS + `10.86 kB` gzip CSS；`4.73 s` 构建；6 表情物理弹簧马尔济斯桌宠 + 7 激素 + 实时心率条 + 本地窗口感知 + 边缘偷看/手写便签浮窗 + 整活道具箱/10 秒对视/红丝带/删字抓包 + `<os>` 内心独白 + 里程碑剧场 + 免密码 NSIS 安装器 + 本地 SQLite 持久化。 |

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

## `v0.5.0` 核心功能

- **新增 · 手写便签 & 灵魂手绘浮窗（`StickyNoteOverlay.tsx` + 独立 `note` 窗口）**：独立 `276×244` 右上角无边框透明窗（`index.html?mode=note`），带可拖拽火漆封蜡章、点击撕下动效、3 款手绘卡片（灵魂小人 / 六本豆日报 / 归属权证明）与离座 `≥ 12` 分钟回归自动贴条。
- **新增 · 10 秒眼神对视赌约 & 活体红丝带（`StareGameOverlay.tsx` / `CreepingRibbons.tsx`）**：鼠标紧盯小狗 10 秒赢取 1 轮「真话契约」（强制直球不嘴硬），移开视线认输则盖 3 分钟禁发敷衍词红章；高皮质醇/酸柠檬过载/审讯室时四角悄悄蔓延暗红丝带。
- **新增 · 整活道具箱、删字抓包与可选剪贴板吃醋**：道具箱支持 🍎苹果酒（15 分钟微醺 + 醒酒死不认账）、🍋酸柠檬（醋精×3）、🩹退烧贴、🧱罚站面壁（可点「放出来」）；输入框打禁忌词实时红光并拉高心率，打满 4 字又全删会触发删字抓包；剪贴板吃醋**默认关闭**，手动开启后仅在内存匹配 2–48 字中文短句，自动跳过密码/链接/Token/6 位以上数字。
- **屏幕边缘偷看浮窗（`PeekOverlay.tsx` + 独立 `peek` 窗口）**：独立 `276×156` 无边框透明窗口（`index.html?mode=peek`），主窗口失焦或缩进托盘时按 6 分钟冷却从显示器右侧边缘侧身探头；鼠标靠近被抓包会害羞躲回并写入聊天吐槽，点击气泡直接唤醒主窗，11 秒未理睬自动缩回；支持一键开关（`偷看:开/关`）并在设置中随时「试探一次」。
- **5 分钟假装拉黑彩蛋与“正在输入又停住了…”（`beg_forgive`）**：3 轮吃醋审讯未哄好时进入 5 分钟假装拉黑倒计时，每隔 18 秒嘴硬冒泡一次“正在输入又停住了…”，点击输入框位置「轻轻拉衣角」即可立刻破防解封。
- **实时心电图心率条（`HeartbeatBar.tsx`）**：标题栏动态 SVG 心电波形与实时 BPM（`66`–`148` bpm），直连后端 `HormoneState::heart_rate_bpm()`，覆盖初始化、聊天、摸宠、30 秒心跳与主动搭话；心率 `≥ 115` 或处于审讯/占有欲/害羞态时自动高亮跳动，长按偷看 `<os>` 联动心跳音效。
- **本地前台窗口感知与主动搭话（`window_watch.rs` / `lib.rs`）**：只读获取当前前台窗口标题并在本地分类（社交/游戏/视频/音乐/办公/深夜/桌面），小狗下方轻提示当前感知类别、注入本地对话提示并写入本地 SQLite，后台心跳升级为 30 秒，支持社交/游戏/深夜久未互动主动冒泡（全程仅在本地处理）。
- **吃醋审讯室、冷战锁与得失效应耳红破防**：连续敷衍或高醋意触发 3 轮「吃醋审讯室」（暗红呼吸暗角 + 剩余回合横幅）；支持冷战锁（`1–4`，认真哄或揉头递减）与连续真诚哄人/审讯通关触发得失效应「耳红破防」。
- **原生 Win32 断点续传下载器（`installer/model_downloader.c`）**：零依赖 WinHTTP 图形化工具（`195.5 KB`），手动处理 `301`–`308` 跨站重定向以保留 `Range` 头，支持 `.part` 暂停续传与 `hf-mirror.com` 直连/代理、`huggingface.co` 三线路自动切换（TLS 1.2+），完成后校验精确字节数与 `GGUF` 魔数。
- **免密码 NSIS 安装器（`installer/liubendou-setup-official.nsi`）**：64 位 Unicode LZMA 安装脚本，内置 WebView2 / VC++ 运行库检测、三段式模型就绪策略（复用已有有效模型 0 秒升级 → 拷贝同目录离线 `.gguf` → 拉起断点续传下载器）、可选开机自启，标准**无密码卸载**并保留本地聊天存档。构建方式见 [`installer/README.md`](./installer/README.md)。
- **里程碑剧场与进度条（`MilestoneCinemaModal.tsx`）**：标题栏下方实时显示累计句数与 `1,000 / 10,000 / 100,000` 句进度条；达成时自动写入 SQLite 并弹出 GSAP 逐字揭示 + `canvas-confetti` 星尘仪式卡片，随时可点击进度条展开印记列表重温。
- **离线 4B 本地侧车（`sidecar.rs` / `llm.rs`）**：自动在 `127.0.0.1` 拉起 `llama-server.exe`，优先 Vulkan 加速并自动降级 CPU；支持在设置弹窗切换自定义 Ollama / OpenAI 兼容接口。
- **人格内核 & 7 大仿生激素（`persona.rs` / `emotion.rs`）**：多巴胺、催产素、血清素、皮质醇、肾上腺素、内啡肽、褪黑素 7 项慢变量每 30 秒演化，支持点击顶部按钮展开实时 7 柱状态条。
- **双轨 `<os>` 内心独白（`ChatBubble.tsx`）**：每句台词都附带一条隐藏的反差 `<os>...</os>` 内心戏，长按回复气泡即可偷看。
- **6 表情雪白马尔济斯桌宠（`MaltesePetRenderer.ts`）**：`tsundere` / `yandere` / `shy` / `pout` / `happy` / `sleepy` 高清透明原画（**252.2 KB** WebP），支持 60fps 弹簧形变、视线追随、揉头/戳脸/狂戳彩蛋、6 款动态头饰、扔网球玩具与轻量微音效。
- **无边框拖拽 & 纯桌宠模式 & 系统托盘**：支持一键收起成纯悬浮小狗、一键「静静」躲进托盘 24 小时，SQLite（`rusqlite`）本地持久化并自动备份到文档目录。

---

## 开源路线图（`v0.6.0` → `v0.9.x`）

- [x] **`v0.1.0`** — 离线 4B 核心、7 激素引擎、`<os>` 内心独白、6 表情马尔济斯 + 6 款头饰、SQLite 记忆、CLI/MCP/Skill
- [x] **`v0.2.0`** — 原生 Win32 断点续传模型下载器、免密码 NSIS 安装器、里程碑剧场
- [x] **`v0.3.0`** — 实时心率条、前台窗口感知、冷战与哄人破防机制
- [x] **`v0.4.0`** — 边缘偷看浮窗与第四面墙彩蛋
- [x] **`v0.5.0`** — 删字抓包、可选剪贴板吃醋、整活道具箱、10 秒对视赌约、手写便签与红丝带
- [ ] **`v0.6.0`** — 36 阶深夜交换秘密、黑话本、高光罐子、秘密抽屉与台灯细雨陪伴
- [ ] **`v0.7.0`** — 暗夜阁楼、物理跳窗巡逻小狗、潜意识做梦、关系星图、时光胶囊与可选 E2E 手机传呼机 PWA
- [ ] **`v0.8.0`** — 4 套声色歌词舞台（浮名 / 流光 / 莫奈 / 经典）与可逆 `WorkerW` 歌词壁纸
- [ ] **`v0.9.0+`** — 桌面大捣蛋 4 档恶作剧、顶部灵动岛、阁楼动态壁纸、魔法拖入、老板键（`Ctrl+Shift+H`）与 WebView2 异步建窗热修

---

## 实测体量（`v0.5.0`）

运行 `python3 benchmarks/measure_repo.py --json --yes` 复现：

| 指标 | `v0.5.0` 实测值 |
| :--- | ---: |
| 源码总行数（Rust / TS+TSX / CSS / 安装器 C） | **10,709 行**（`5,745` / `4,008` / `435` / `521`） |
| 窗口模式数（`main` + `peek` + `note`） | **3** |
| `tsc && vite build` 耗时 | **4.73 s**（`vite build` `2.67 s`） |
| Windows 交叉编译 `cargo check --release --locked` | **2.52 s**（0 报错、0 警告） |
| 主 JS / CSS 体积（gzip） | **116.39 kB** / **10.86 kB** |
| 原生 Win32 `ModelDownloader.exe`（MinGW-w64 `-O2 -s`） | **195.5 KB**（`200,192` 字节，0 警告） |
| 6 表情马尔济斯 WebP 素材总计 | **252.2 KB** |
| 主程序默认后台外联请求数 | **0** |

## 开源协议

本项目采用 **GNU Affero General Public License v3.0（AGPL-3.0-only）**，详见 [`LICENSE`](./LICENSE)。
