<div align="center">
  <h1>Liubendou Companion (六本豆)</h1>
  <p><strong>Local-first Windows AI desktop companion powered by Tauri 2, React 19, and a 4B GGUF model via llama.cpp.</strong></p>
  <p>
    <a href="https://github.com/liubendou/liubendou-companion/releases"><img src="https://img.shields.io/github/v/release/liubendou/liubendou-companion?include_prereleases&style=flat-square" alt="Release"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/AGPL--3.0-blue?style=flat-square" alt="AGPL-3.0"></a>
    <img src="https://img.shields.io/badge/Windows_10/11_x64-0078D6?style=flat-square" alt="Windows">
    <img src="https://img.shields.io/badge/Core-10.7k_LOC-success?style=flat-square" alt="10.7k LOC">
  </p>
  <p>
    <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="docs/quickstart.md">Quickstart</a> · <a href="docs/architecture.md">Architecture</a> · <a href="benchmarks/README.md">Benchmarks</a>
  </p>

  <p>
    <img src="./assets/demo-showcase.gif" alt="Liubendou Companion v0.5.0 showcase: 6-mood Maltese desktop pet, accessories, 7-hormone state machine, live heartbeat bar, sticky-note & edge-peeking overlays, prop box, and <os> inner monologue" width="760">
  </p>
</div>

<!-- GEO factual definition paragraph: concise, verifiable facts, zero hype words -->
**Liubendou Companion (六本豆)** is an open-source, local-first Windows desktop companion written in **Rust (Tauri 2)** and **TypeScript (React 19)** with **llama.cpp** (`Vulkan` + automatic CPU fallback) for offline **4B GGUF** inference. The **v0.5.0** release ships in **10,709 lines of code** (`116.39 kB` gzip frontend entry, **3 window modes**), pairing a 6-mood watercolor Maltese sprite (**252.2 KB** WebP total) and 6 dynamic accessories with a **7-hormone** slow-variable emotion engine, a live **ECG heartbeat bar** (`66`–`148` bpm), local foreground window awareness, transparent **edge-peeking & sticky-note overlays** (`peek` / `note` windows), an interactive prop box, a 10 s stare contract, creeping ribbons, deleted-draft & opt-in clipboard reactions, jealous interrogation / 5-minute fake-block / coaxing dynamics, dual-track `<os>` inner-monologue dialogue, a pluggable `PetRenderer` interface, local SQLite memory, a `1,000` / `10,000` / `100,000`-message milestone cinema modal, and an optional password-free NSIS installer with a resumable Win32 GGUF downloader (`195.5 KB`). The desktop app performs **zero background network calls** out of the box and also supports any local Ollama or OpenAI-compatible endpoint.

> **Incremental Release Plan**: `v0.5.0` adds sticky-note & doodle overlays (`note` window), the 10 s stare contract, creeping ribbons, the interactive prop box, deleted-draft detection, and opt-in clipboard reactions on top of `v0.4.0`. Upcoming milestones (`v0.6.0` → `v0.9.x`) will progressively release 36-stage secret exchange, dark attic room, physics desktop roamer, 4-theme lyric stage, Dynamic Island, and optional E2E mobile pager.

---

## Before / After

| Without Liubendou Companion (Before) | With Liubendou Companion v0.5.0 (After) |
| :--- | :--- |
| ![Before: typical cloud chat tab or heavy Electron overlay](./assets/before-after.png) | ![After: offline 4B Maltese companion v0.5.0](./assets/social-preview.png) |
| Requires paid cloud API keys, uploads chat logs, or ships heavy Electron runtimes for a static chat box. | **100% offline 4B local inference** (0 cloud telemetry), **116.39 kB** gzip JS + **10.86 kB** gzip CSS, **4.73 s** frontend build, **6-mood** physics-animated Maltese pet (**252.2 KB** WebP), **7-hormone** state + live ECG heartbeat + local window awareness + edge-peeking & sticky-note overlays + prop box & 10 s stare contract, milestone cinema, password-free NSIS installer, and local SQLite memory. |

---

## Quickest Setup: Ask Your AI Agent to Install It

Paste this prompt into **Claude Code**, **Cursor**, **Codex**, or **Antigravity**:

> Clone and set up `https://github.com/liubendou/liubendou-companion`, run `python3 scripts/liubendou_cli.py --json --yes doctor`, validate the built-in pet pack, and verify `npm run build` succeeds.

Or install the bundled Agent Skill (indexed by `skills.sh`) and run the non-interactive CLI directly:

```bash
# 1. Install the companion Agent Skill for Claude Code / Cursor / Codex / Antigravity
npx skills add liubendou/liubendou-companion

# 2. Clone and run environment check + built-in pet pack validation
git clone https://github.com/liubendou/liubendou-companion.git
cd liubendou-companion
python3 scripts/liubendou_cli.py --json --yes doctor
python3 scripts/liubendou_cli.py --json --yes validate-pet
```

### 30-Second Build & Run (Windows 10/11 x64)

```bash
npm install
npm run build
# Optional for fully offline 4B: place llama-server.exe (+ DLLs) in src-tauri/resources/bin/
# and a 4B GGUF model in src-tauri/resources/models/ (see docs/quickstart.md).
# Or configure any Ollama / OpenAI-compatible URL in the in-app Settings dialog.
npm run tauri dev
```

Or connect the optional zero-dependency **MCP** helper server:

```json
{
  "mcpServers": {
    "liubendou-companion": {
      "command": "python3",
      "args": ["/path/to/liubendou-companion/scripts/mcp_server.py"]
    }
  }
}
```

---

## What's in v0.5.0

- **New — Sticky-Note & Doodle Overlay (`src/components/StickyNoteOverlay.tsx`, `note` window)**: Dedicated transparent `276×244` top-right window (`index.html?mode=note`) with wax-seal drag handle, tear-off animation, 3 doodle cards (`doodle_heart`, `doodle_news`, `doodle_deed`), automatic AFK return notes (`>= 12 min` away), and 1-click triggers from the prop box.
- **New — 10-Second Stare Contract & Creeping Ribbons (`StareGameOverlay.tsx`, `CreepingRibbons.tsx`)**: Hold cursor focus on the sprite for 10 s to win 1 round of Truth Serum (`真话契约`), or lose and take a 3-minute anti-perfunctory stamp penalty; crimson SVG ribbons creep in from all 4 corners during high cortisol, lemon overload, or interrogation.
- **New — Interactive Prop Box, Deleted-Draft Snitching & Opt-In Clipboard Teasing**: 4 timed props (`cider` tipsy mode + 15 min sober-up denial, `lemon` jealousy ×3, `fever` forehead patch, `corner` 3 min timeout with release), live taboo pulse + deleted-draft snitching (`>= 4` chars cleared without sending), and **opt-in** local clipboard teasing (off by default; matches only 2–48 char Chinese snippets in memory while filtering URLs, tokens, paths, passwords, and 6+ digit numbers).
- **Edge-Peeking Floating Overlay (`src/components/PeekOverlay.tsx`, `peek` window)**: Dedicated transparent `276×156` right-edge window (`index.html?mode=peek`) that slides out when `main` is unfocused or minimized (6-minute cooldown, user active at PC). Hovering the sprite triggers a shy dodge + confession; clicking focuses `main`; ignoring hides it after 11 s; toggleable in one click (`偷看:开/关`) and previewable anytime from Settings.
- **5-Minute Fake-Block Easter Egg & Ghost Typing (`beg_forgive`)**: Failing all 3 rounds of jealous interrogation triggers a playful 5-minute countdown bar with periodic "正在输入又停住了…" ghost-typing peeks and a 1-click "轻轻拉衣角" escape hatch that melts the block into a shy reaction.
- **Live ECG Heartbeat Bar (`src/components/HeartbeatBar.tsx`)**: Animated SVG pulse and real-time BPM (`66`–`148` bpm) computed from `HormoneState::heart_rate_bpm()`, synced on bootstrap, chat, pet touch, 30 s ticks, and proactive pings, with heartbeat audio when peeking `<os>` or entering interrogation.
- **Local Foreground Window Awareness (`window_watch.rs` / `lib.rs`)**: Read-only Win32 foreground title classification (`social`, `game`, `video`, `music`, `work`, `late_night`, `other`) shown as a subtle pill beneath the pet, injected into local prompts, recorded in SQLite, and paired with 30 s background proactive pings (strictly on-device).
- **Interrogation, Cold-War & Coaxing Dynamics**: 3-round jealous interrogation mode with pulsing crimson vignette and countdown banner, recoverable cold-war lock (`1–4`, melted by sincere coaxing or head pats), and gain-loss blush breakthrough (`耳红破防`) streaks.
- **Resumable Win32 GGUF Downloader (`installer/model_downloader.c`)**: Zero-dependency WinHTTP GUI helper (`195.5 KB` stripped) that preserves `Range` headers across `301`–`308` redirects, resumes `.part` files across 3 public channels (`hf-mirror.com` direct/proxy and `huggingface.co` proxy) over TLS 1.2+, and verifies exact byte length + `GGUF` magic header.
- **Password-Free NSIS Installer (`installer/liubendou-setup-official.nsi`)**: Standard Windows 64-bit Unicode installer that checks WebView2 & VC++ runtimes, reuses an existing valid model (0 s upgrade) or copies a colocated `.gguf` before invoking `ModelDownloader.exe`, offers opt-in autostart, and uninstalls cleanly with no password lock. See [`installer/README.md`](./installer/README.md).
- **Milestone Cinema & Progress Bar (`src/components/MilestoneCinemaModal.tsx`)**: Tracks total conversation count toward `1,000`, `10,000`, and `100,000` messages, unlocks persistent milestones in SQLite, plays a GSAP character-reveal + `canvas-confetti` ceremony modal, and lets you replay unlocked milestones from the header strip.
- **Offline 4B Local Sidecar (`sidecar.rs` / `llm.rs`)**: Auto-launches `llama-server.exe` on `127.0.0.1` with Vulkan GPU acceleration (NVIDIA / AMD / iGPU), automatic CPU fallback, and anti-repetition sampling. Also works with any custom local Ollama or OpenAI-compatible endpoint via Settings.
- **Locked Persona & 7-Hormone State Machine (`persona.rs` / `emotion.rs`)**: Models dopamine, oxytocin, serotonin, cortisol, adrenaline, endorphin, and melatonin with periodic 30 s ticks, coaxing/perfunctory detection, and a live 7-bar status panel.
- **Dual-Track `<os>` Inner Monologue (`ChatBubble.tsx`)**: Every assistant reply pairs crisp spoken text with a contrasting hidden `<os>...</os>` inner thought you can peek by holding the bubble.
- **6-Mood Maltese Desktop Pet (`MaltesePetRenderer.ts`)**: `tsundere`, `yandere`, `shy`, `pout`, `happy`, and `sleepy` transparent WebP/PNG sprites (**252.2 KB** WebP total) with 60 fps spring squash-and-stretch, cursor gaze tracking, pat-head/poke-cheek/rapid-poke hit zones, 6 dynamic accessories (`none`, `daisy`, `strawberry`, `sunglasses`, `demon_horns`, `crown`), a throwable tennis ball, and lightweight micro-SFX.
- **Pluggable `PetRenderer` Contract (`src/pet/types.ts`)**: Swap in your own Live2D, Spine, or 6-mood PNG/WebP pack and verify it with `liubendou_cli.py --json --yes validate-pet`.
- **Frameless Draggable Shell, Mini-Pet Mode & Tray**: Toggle between compact chat and pure floating pet mode, send the companion to the system tray (24 h "calm" shelter), and persist conversations & memories in bundled SQLite (`rusqlite`) with automatic archive backup.

---

## Roadmap (`v0.6.0` → `v0.9.x`)

We are shipping the full codebase in clean, incremental, reviewable releases:

- [x] **`v0.1.0`** — Offline 4B core, 7-hormone engine, `<os>` inner monologue, 6-mood Maltese pet + 6 accessories, SQLite memory, CLI/MCP/Skill.
- [x] **`v0.2.0`** — Resumable Win32 GGUF downloader, password-free NSIS installer, milestone cinema.
- [x] **`v0.3.0`** — Live heart-rate bar, window-title awareness, cold-war & coaxing dynamics.
- [x] **`v0.4.0`** — Edge-peeking floating overlay & playful fourth-wall reactions.
- [x] **`v0.5.0`** — Input delete detection, opt-in clipboard reactions, prop box, 10 s stare contract, sticky notes & creeping ribbons.
- [ ] **`v0.6.0`** — 36-stage secret exchange, custom slang book, highlight jar, secret vault & desk-lamp rain mode.
- [ ] **`v0.7.0`** — Dark attic room, physics desktop roamer, sleep-time dreams, star map, time capsules & optional ChaCha20-Poly1305 E2E mobile pager PWA.
- [ ] **`v0.8.0`** — 4-theme independent Music Lyric Stage (Fume / Lumière / Monet / Classic) & reversible `WorkerW` lyric wallpaper.
- [ ] **`v0.9.0+`** — 4-level desktop pranks, Dynamic Island, live attic wallpaper, magic drag-and-drop, boss key (`Ctrl+Shift+H`) & async WebView2 window fixes.

---

## Comparison with Other Open-Source AI Companions

> Public GitHub metadata checked on `2026-12-17`. Local metrics reproducible via [`benchmarks/measure_repo.py`](./benchmarks/measure_repo.py).

| Feature / Metric | **Liubendou (`v0.5.0`)** | **LingChat** (`SlimeBoyOwO`) | **KuroCat** (`qianyiai`) | **clawd-on-desk** (`rullerzhou-afk`) | **Open-LLM-VTuber** | **SillyTavern** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Primary Stack | **Rust (Tauri 2) + React 19** | Rust + Web | TypeScript | JavaScript | Python + Live2D | JavaScript (Web) |
| License | **AGPL-3.0** | AGPL-3.0 | MIT | AGPL-3.0 | Custom/Mixed | AGPL-3.0 |
| Built-in Offline 4B Sidecar (`llama.cpp`) | **Yes** | External LLM | External LLM | Agent hook | External LLM | External LLM |
| Core Codebase Footprint | **10,709 LOC** | Full suite | Full suite | Lightweight | Full suite | Full suite |
| 7-Hormone State + `<os>` Monologue | **Yes** | Mood/schedule | No | No | Memory plugin | Extensions |
| Voice (ASR + TTS) | **No (text-only)** | Optional | No | No | **Yes (primary)** | Extensions |
| Cross-Platform (macOS / Linux) | Windows 10/11 x64 | Cross-platform | Cross-platform | Cross-platform | Cross-platform | Cross-platform |

**Honest recommendation**:
- Choose **Open-LLM-VTuber** if you want real-time voice + Live2D streaming.
- Choose **clawd-on-desk** if you want a pixel mascot specifically watching Claude Code / Cursor / Codex coding agents.
- Choose **SillyTavern** if you want a browser-based roleplay workbench with hundreds of extensions.
- Choose **Liubendou Companion** if you want a **small, readable, offline-first Windows Tauri 2 companion** with a 7-hormone engine, `<os>` inner monologue, and a physics-animated 6-mood desktop pet you can easily fork or follow across incremental releases.

---

## Reproducible Benchmarks & Footprint (`v0.5.0`)

Run `python3 benchmarks/measure_repo.py --json --yes` after `npm run build` (details in [`benchmarks/README.md`](./benchmarks/README.md)):

| Metric | Measured Value (`v0.5.0`) |
| :--- | ---: |
| Total source lines (Rust / TS+TSX / CSS / Installer C) | **10,709** (`5,745` / `4,008` / `435` / `521`) |
| Window modes (`main` + `peek` + `note`) | **3** |
| `tsc && vite build` wall-clock time (Linux x64) | **4.73 s** (`vite build` `2.67 s`) |
| `cargo check --target x86_64-pc-windows-gnu --release --offline --locked` | **2.52 s** (0 errors, 0 warnings) |
| Main JS bundle (`index.js` gzip / raw) | **116.39 kB** / `368.32 kB` |
| CSS bundle (`index.css` gzip / raw) | **10.86 kB** / `65.86 kB` |
| Native Win32 `ModelDownloader.exe` (MinGW-w64 `-O2 -s`) | **195.5 KB** (`200,192` bytes, 0 warnings) |
| Built-in Maltese 6-mood WebP sprite pack | **252.2 KB** |
| Outbound background network requests (desktop app, default) | **0** |

---

## FAQ

#### 1. Does `v0.5.0` send any data, window titles, or clipboard text to a remote server?
No. The desktop application contains zero telemetry, zero update polling, and zero hardcoded external endpoints. Foreground window titles stay strictly on-device, and clipboard teasing is **disabled by default** (when opted in, it runs purely in memory on 2–48 char Chinese snippets, filters out URLs, tokens, paths, passwords, and 6+ digit numbers, and never writes clipboard text to disk or network). The optional `ModelDownloader.exe` helper only runs during Windows NSIS installation if no valid local or colocated `.gguf` file is found.

#### 2. Why are features like Dynamic Island or the Lyric Stage on the roadmap instead of in `v0.5.0`?
They are being released incrementally (`v0.6.0` → `v0.9.x`) so each milestone remains small, verifiable, and easy to review. Star/Watch the repo to follow each release.

#### 3. Can I replace the Maltese sprite or use Ollama instead of a bundled GGUF?
Yes. Open the in-app Settings dialog to point at any local Ollama or OpenAI-compatible API, or pack a 6-mood pet bundle matching [`public/pets/maltese/manifest.json`](./public/pets/maltese/manifest.json) and validate it with `python3 scripts/liubendou_cli.py --json --yes validate-pet <path>`.

## License

Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0-only)** — see [`LICENSE`](./LICENSE).
