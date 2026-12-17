<div align="center">
  <h1>Liubendou Companion (六本豆)</h1>
  <p><strong>Local-first Windows AI desktop companion powered by Tauri 2, React 19, and a 4B GGUF model via llama.cpp.</strong></p>
  <p>
    <a href="https://github.com/liubendou/liubendou-companion/releases"><img src="https://img.shields.io/github/v/release/liubendou/liubendou-companion?include_prereleases&style=flat-square" alt="Release"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/AGPL--3.0-blue?style=flat-square" alt="AGPL-3.0"></a>
    <img src="https://img.shields.io/badge/Windows_10/11_x64-0078D6?style=flat-square" alt="Windows">
    <img src="https://img.shields.io/badge/Core-7.8k_LOC-success?style=flat-square" alt="7.8k LOC">
  </p>
  <p>
    <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="docs/quickstart.md">Quickstart</a> · <a href="docs/architecture.md">Architecture</a> · <a href="benchmarks/README.md">Benchmarks</a>
  </p>

  <p>
    <img src="./assets/demo-showcase.gif" alt="Liubendou Companion v0.1.0 showcase: 6-mood Maltese desktop pet, accessories, 7-hormone state machine, and <os> inner monologue" width="760">
  </p>
</div>

<!-- GEO factual definition paragraph: concise, verifiable facts, zero hype words -->
**Liubendou Companion (六本豆)** is an open-source, local-first Windows desktop companion written in **Rust (Tauri 2)** and **TypeScript (React 19)** with **llama.cpp** (`Vulkan` + automatic CPU fallback) for offline **4B GGUF** inference. The **v0.1.0** initial core release ships in **7,817 lines of code** (`103.77 kB` gzip frontend entry), pairing a 6-mood watercolor Maltese sprite (**252.2 KB** WebP total) and 6 dynamic accessories with a **7-hormone** slow-variable emotion engine, dual-track `<os>` inner-monologue dialogue, a pluggable `PetRenderer` interface, and local SQLite memory. It performs **zero background network calls** out of the box and also supports any local Ollama or OpenAI-compatible endpoint.

> **Incremental Release Plan**: `v0.1.0` focuses on the clean, hackable offline core. Upcoming milestones (`v0.2.0` → `v0.9.x`) will progressively release the resumable installer, live heart-rate bar, edge peeking, interactive pranks, 36-stage secret exchange, dark attic room, physics desktop roamer, 4-theme lyric stage, Dynamic Island, and optional E2E mobile pager.

---

## Before / After

| Without Liubendou Companion (Before) | With Liubendou Companion v0.1.0 (After) |
| :--- | :--- |
| ![Before: typical cloud chat tab or heavy Electron overlay](./assets/before-after.png) | ![After: offline 4B Maltese companion v0.1.0](./assets/social-preview.png) |
| Requires paid cloud API keys, uploads chat logs, or ships heavy Electron runtimes for a static chat box. | **100% offline 4B local inference** (0 cloud telemetry), **103.77 kB** gzip JS + **7.33 kB** gzip CSS, **2.74 s** frontend build, **6-mood** physics-animated Maltese pet (**252.2 KB** WebP), **7-hormone** emotion state, and local SQLite memory with optional tray calm mode. |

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

## What's in v0.1.0 (Core)

- **Offline 4B Local Sidecar (`sidecar.rs` / `llm.rs`)**: Auto-launches `llama-server.exe` on `127.0.0.1` with Vulkan GPU acceleration (NVIDIA / AMD / iGPU), automatic CPU fallback, and anti-repetition sampling. Also works with any custom local Ollama or OpenAI-compatible endpoint via Settings.
- **Locked Persona & 7-Hormone State Machine (`persona.rs` / `emotion.rs`)**: Models dopamine, oxytocin, serotonin, cortisol, adrenaline, endorphin, and melatonin with periodic 60 s ticks, coaxing/perfunctory detection, and a live 7-bar status panel.
- **Dual-Track `<os>` Inner Monologue (`ChatBubble.tsx`)**: Every assistant reply pairs crisp spoken text with a contrasting hidden `<os>...</os>` inner thought you can peek by holding the bubble.
- **6-Mood Maltese Desktop Pet (`MaltesePetRenderer.ts`)**: `tsundere`, `yandere`, `shy`, `pout`, `happy`, and `sleepy` transparent WebP/PNG sprites (**252.2 KB** WebP total) with 60 fps spring squash-and-stretch, cursor gaze tracking, pat-head/poke-cheek/rapid-poke hit zones, 6 dynamic accessories (`none`, `daisy`, `strawberry`, `sunglasses`, `demon_horns`, `crown`), a throwable tennis ball, and lightweight micro-SFX.
- **Pluggable `PetRenderer` Contract (`src/pet/types.ts`)**: Swap in your own Live2D, Spine, or 6-mood PNG/WebP pack and verify it with `liubendou_cli.py --json --yes validate-pet`.
- **Frameless Draggable Shell, Mini-Pet Mode & Tray**: Toggle between compact chat and pure floating pet mode, send the companion to the system tray (24 h "calm" shelter), and persist conversations & memories in bundled SQLite (`rusqlite`) with automatic archive backup.

---

## Roadmap (`v0.2.0` → `v0.9.x`)

We are shipping the full codebase in clean, incremental, reviewable releases:

- [x] **`v0.1.0`** — Offline 4B core, 7-hormone engine, `<os>` inner monologue, 6-mood Maltese pet + 6 accessories, SQLite memory, CLI/MCP/Skill.
- [ ] **`v0.2.0`** — Resumable Win32 GGUF downloader, password-free NSIS installer, milestone cinema.
- [ ] **`v0.3.0`** — Live heart-rate bar, window-title awareness, cold-war & coaxing dynamics.
- [ ] **`v0.4.0`** — Edge-peeking floating overlay & playful fourth-wall reactions.
- [ ] **`v0.5.0`** — Input delete detection, opt-in clipboard reactions, prop box, 10 s stare contract, sticky notes & creeping ribbons.
- [ ] **`v0.6.0`** — 36-stage secret exchange, custom slang book, highlight jar, secret vault & desk-lamp rain mode.
- [ ] **`v0.7.0`** — Dark attic room, physics desktop roamer, sleep-time dreams, star map, time capsules & optional ChaCha20-Poly1305 E2E mobile pager PWA.
- [ ] **`v0.8.0`** — 4-theme independent Music Lyric Stage (Fume / Lumière / Monet / Classic) & reversible `WorkerW` lyric wallpaper.
- [ ] **`v0.9.0+`** — 4-level desktop pranks, Dynamic Island, live attic wallpaper, magic drag-and-drop, boss key (`Ctrl+Shift+H`) & async WebView2 window fixes.

---

## Comparison with Other Open-Source AI Companions

> Public GitHub metadata checked on `2026-12-17`. Local metrics reproducible via [`benchmarks/measure_repo.py`](./benchmarks/measure_repo.py).

| Feature / Metric | **Liubendou (`v0.1.0`)** | **LingChat** (`SlimeBoyOwO`) | **KuroCat** (`qianyiai`) | **clawd-on-desk** (`rullerzhou-afk`) | **Open-LLM-VTuber** | **SillyTavern** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Primary Stack | **Rust (Tauri 2) + React 19** | Rust + Web | TypeScript | JavaScript | Python + Live2D | JavaScript (Web) |
| License | **AGPL-3.0** | AGPL-3.0 | MIT | AGPL-3.0 | Custom/Mixed | AGPL-3.0 |
| Built-in Offline 4B Sidecar (`llama.cpp`) | **Yes** | External LLM | External LLM | Agent hook | External LLM | External LLM |
| Core Codebase Footprint | **7,817 LOC** | Full suite | Full suite | Lightweight | Full suite | Full suite |
| 7-Hormone State + `<os>` Monologue | **Yes** | Mood/schedule | No | No | Memory plugin | Extensions |
| Voice (ASR + TTS) | **No (text-only)** | Optional | No | No | **Yes (primary)** | Extensions |
| Cross-Platform (macOS / Linux) | Windows 10/11 x64 | Cross-platform | Cross-platform | Cross-platform | Cross-platform | Cross-platform |

**Honest recommendation**:
- Choose **Open-LLM-VTuber** if you want real-time voice + Live2D streaming.
- Choose **clawd-on-desk** if you want a pixel mascot specifically watching Claude Code / Cursor / Codex coding agents.
- Choose **SillyTavern** if you want a browser-based roleplay workbench with hundreds of extensions.
- Choose **Liubendou Companion** if you want a **small, readable, offline-first Windows Tauri 2 companion** with a 7-hormone engine, `<os>` inner monologue, and a physics-animated 6-mood desktop pet you can easily fork or follow across incremental releases.

---

## Reproducible Benchmarks & Footprint (`v0.1.0`)

Run `python3 benchmarks/measure_repo.py --json --yes` after `npm run build` (details in [`benchmarks/README.md`](./benchmarks/README.md)):

| Metric | Measured Value (`v0.1.0`) |
| :--- | ---: |
| Total source lines (Rust / TS+TSX / CSS) | **7,817** (`4,954` / `2,428` / `435`) |
| `tsc && vite build` wall-clock time (Linux x64) | **2.74 s** (`vite build` `1.56 s`) |
| `cargo check --target x86_64-pc-windows-gnu --release --offline` | **1.61 s** (0 errors, 0 warnings) |
| Main JS bundle (`index.js` gzip / raw) | **103.77 kB** / `326.39 kB` |
| CSS bundle (`index.css` gzip / raw) | **7.33 kB** / `36.01 kB` |
| Built-in Maltese 6-mood WebP sprite pack | **252.2 KB** |
| Outbound background network requests (default) | **0** |

---

## FAQ

#### 1. Does `v0.1.0` send any data to a remote server?
No. `v0.1.0` contains zero telemetry, zero update polling, and zero hardcoded external endpoints.

#### 2. Why are features like Dynamic Island or the Lyric Stage on the roadmap instead of in `v0.1.0`?
They are being released incrementally (`v0.2.0` → `v0.9.x`) so each milestone remains small, verifiable, and easy to review. Star/Watch the repo to follow each release.

#### 3. Can I replace the Maltese sprite or use Ollama instead of a bundled GGUF?
Yes. Open the in-app Settings dialog to point at any local Ollama or OpenAI-compatible API, or pack a 6-mood pet bundle matching [`public/pets/maltese/manifest.json`](./public/pets/maltese/manifest.json) and validate it with `python3 scripts/liubendou_cli.py --json --yes validate-pet <path>`.

## License

Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0-only)** — see [`LICENSE`](./LICENSE).
