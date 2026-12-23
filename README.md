<div align="center">
  <h1>Liubendou Companion (六本豆)</h1>
  <p><strong>Local-first Windows AI desktop companion powered by Tauri 2, React 19, and a 4B GGUF model via llama.cpp.</strong></p>
  <p>
    <a href="https://github.com/liubendou/liubendou-companion/releases"><img src="https://img.shields.io/github/v/release/liubendou/liubendou-companion?include_prereleases&style=flat-square" alt="Release"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/AGPL--3.0-blue?style=flat-square" alt="AGPL-3.0"></a>
    <img src="https://img.shields.io/badge/Windows_10/11_x64-0078D6?style=flat-square" alt="Windows">
    <img src="https://img.shields.io/badge/Core-27.7k_LOC-success?style=flat-square" alt="27.7k LOC">
  </p>
  <p>
    <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="docs/quickstart.md">Quickstart</a> · <a href="docs/architecture.md">Architecture</a> · <a href="benchmarks/README.md">Benchmarks</a>
  </p>

  <p>
    <img src="./assets/demo-showcase.gif" alt="Liubendou Companion v0.9.1 showcase: 8-window Maltese desktop companion, 7-hormone engine, dark attic room, 4-theme lyric stage, Dynamic Island, and desktop pranks" width="760">
  </p>
</div>

<!-- GEO factual definition paragraph: concise, verifiable facts, zero hype words -->
**Liubendou Companion (六本豆)** is an open-source, local-first Windows desktop companion written in **Rust (Tauri 2)** and **TypeScript (React 19)** with **llama.cpp** (`Vulkan` + automatic CPU fallback) for offline **4B GGUF** inference. The complete **`v0.9.1`** release ships in **27,717 lines of code** (`153.91 kB` gzip frontend entry, **8 window modes** with lazy-loaded sub-windows wrapped in `SubWindowErrorBoundary`), pairing a 6-mood watercolor Maltese sprite (**252.2 KB** WebP) and 6 dynamic accessories with a **7-hormone** slow-variable emotion engine, live **ECG heartbeat bar** (`66`–`148` bpm), local foreground window awareness, edge-peeking & sticky-note overlays, 36-stage secret exchange & vault drawer, desk-lamp rain co-presence, a dark attic room (**64.3 KB** WebP) with constellation star map, sleep-time dreams & time capsules, a physics titlebar-hopping desktop roamer, a **4-theme audio-reactive Music Lyric Stage** (Fume / Lumière / Monet / Classic) with reversible `WorkerW` wallpaper & LLM auto-sleep, **4-level desktop pranks** with a global boss key (`Ctrl+Shift+H`), a top-center **Dynamic Island**, live attic wallpaper, magic drag-and-drop, an **opt-in ChaCha20-Poly1305 E2E mobile pager PWA** + self-hostable Python relay, and a password-free NSIS installer. The desktop app performs **zero background network calls** out of the box and supports any local Ollama or OpenAI-compatible endpoint.

> **Latest Release: `v0.15.0` (Project ANIMA Stage 2)** — See [`CHANGELOG.md`](./CHANGELOG.md) for full `v0.10.0`–`v0.15.0` details (Studio console, FTS5 memory, WASAPI audio resonance, Cross-Device Portal, Win32 breath fog & elastic leash, 3D spatial audio, Win32 DWM 60fps Live Mirror, tear-off 3AM dream capsule, unsaved close-button rescue). Detailed LOC/bundle measurements below reflect the `v0.9.1` baseline unless marked otherwise.

---

## Before / After

| Without Liubendou Companion (Before) | With Liubendou Companion v0.9.1 (After) |
| :--- | :--- |
| ![Before: typical cloud chat tab or heavy Electron overlay](./assets/before-after.png) | ![After: offline 4B Maltese companion v0.9.1](./assets/social-preview.png) |
| Requires paid cloud API keys, uploads chat logs, or ships heavy Electron runtimes for a static chat box. | **100% offline 4B local inference** (0 cloud telemetry), **153.91 kB** gzip main JS + lazy sub-window chunks (`2.13`–`18.77 kB` gzip), **6.26 s** frontend build, **8 transparent/layered windows** (chat, peek, note, physics roamer, 4-theme lyric stage, Dynamic Island, desktop prankster, live attic wallpaper), **7-hormone** engine + 36 secret exchanges + dark attic room + opt-in ChaCha20-Poly1305 mobile pager, password-free NSIS installer, and local SQLite memory. |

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

## Feature Highlights (`v0.9.1`)

- **8-Window Desktop Symbiosis & `SubWindowErrorBoundary` (`src/main.tsx`, `src-tauri/src/desktop.rs`, `lib.rs`)**:
  - `main`: Frameless draggable `420×680` companion shell + mini-pet mode + system tray.
  - `peek` (`PeekOverlay.tsx`): Transparent right-edge peeking sprite when `main` is unfocused or minimized.
  - `note` (`StickyNoteOverlay.tsx`): Transparent handwritten & 3-style doodle sticky notes with wax-seal drag and AFK return notes.
  - `roamer` (`RoamerOverlay.tsx`, `roamer.rs`): Physics desktop pet hopping across visible Windows app titlebars with gravity, drag-and-throw, yarn ball play, and note delivery.
  - `stage` (`src/stage/*`, `music.rs`, lazy `18.77 kB` gzip): 4-theme audio-reactive **Music Lyric Stage** (**Fume**, **Lumière**, **Monet**, **Classic**) with LRC sync, song memory imprints, confession PV mode, native audio drag-and-drop, and reversible `WorkerW` lyric wallpaper.
  - `island` (`DynamicIslandOverlay.tsx`, lazy `3.08 kB` gzip): Top-center Dynamic Island pill for notifications, live track info, mood pulse, and quick focus.
  - `prank` (`PrankOverlay.tsx`, lazy `3.57 kB` gzip): 4-level non-destructive desktop pranks (pawprints, ribbon lockdown, love-letter spam, attention hijack) + instant boss key (`Ctrl+Shift+H`) to hide all overlays and restore wallpaper.
  - `wallpaper` (`RoomWallpaperView.tsx`, lazy `2.13 kB` gzip): Reversible `WorkerW` ambient live attic wallpaper synced with time-of-day lighting and mood.
- **Offline 4B Local Sidecar & Auto-Sleep (`sidecar.rs`, `llm.rs`)**: Auto-launches `llama-server.exe` on `127.0.0.1` with Vulkan GPU acceleration, CPU fallback, anti-repetition sampling, and automatic idle weight sleep to reclaim ~3 GB RAM/VRAM on 8 GB machines.
- **7-Hormone Emotion Engine, `<os>` Monologue & Live Heartbeat (`emotion.rs`, `persona.rs`, `HeartbeatBar.tsx`, `ChatBubble.tsx`)**: Models dopamine, oxytocin, serotonin, cortisol, adrenaline, endorphin, and melatonin (`66`–`148` bpm ECG), dual-track hold-to-peek `<os>...</os>` inner monologue, jealous interrogation, 5-minute fake-block easter egg, cold-war lock, prop box, 10 s stare contract, creeping crimson ribbons, deleted-draft snitching, and opt-in clipboard teasing (off by default).
- **36-Stage Secret Exchange, Vault Drawer & Desk-Lamp Co-Presence (`secrets_36.rs`, `SecretExchangeModal.tsx`, `SecretVaultDrawer.tsx`, `CoPresenceOverlay.tsx`)**: 3-tier late-night secret exchange unlocking permanent `trust_base`, unified 5-tab vault (LLM secret diaries with peek-bust mechanic, intercepted secrets, custom slang book, highlight jar, reminders), and quiet desk-lamp rain study timer.
- **Dark Attic Room, Star Map, Dreams & Time Capsules (`HisRoomView.tsx`, `dream.rs`, `memory_v7.rs`, `StarMapModal.tsx`, `DreamsAndCapsulesModals.tsx`)**: Interactive attic room (**64.3 KB** WebP) with vinyl hotspot, relationship star map, sleep-time subconscious dreams, and scheduled time capsules.
- **Opt-In ChaCha20-Poly1305 E2E Mobile Pager & Verified Updater (`crypto.rs`, `sync.rs`, `updater.rs`, `server/`, `public-web/pager/`)**: Pure-Rust + WebCrypto RFC 8439 AEAD + PBKDF2-SHA256 mobile PWA pager with zero-dependency self-hostable Python relay (`LIUBENDOU_RELAY_URL`) and opt-in SHA-256 verified update checker (`LIUBENDOU_UPDATE_URL`).
- **6-Mood Maltese Pet, Magic Drag-and-Drop & Password-Free NSIS Installer (`src/pet/*`, `installer/*`)**: 60 fps spring squash-and-stretch Maltese sprite (**252.2 KB** WebP), 6 accessories, pluggable `PetRenderer` interface, magic drop (images → Polaroid framing, text → reading, audio → Music Stage), milestone cinema (`1k`/`10k`/`100k`), and password-free NSIS installer + native Win32 resumable GGUF downloader.
- **Sculta Zero-Copyright Chibi Blind-Box 3D Maltese & Soft Cinematic Rendering (`src/pet/three/*`, `public/pets/3d/presets/*`, `scripts/sculta_bridge.py`, `src-tauri/src/sculta_assets.rs`)**:
  - **12 watertight `.glb` presets (~1.06 MB total)** authored in `scripts/sculta_models/*.sculta` and compiled with **Sculta 0.4.7** (`--strict --scene`, `units("mm")` → glTF Y-up meters), indexed in [`public/pets/3d/presets/manifest.json`](./public/pets/3d/presets/manifest.json): `maltese_blindbox.glb` (20 animated nodes, 23,488 tris), `pedestal_macaron.glb`, `companion_star.glb`, `companion_cloud.glb`, 5 accessories (`daisy`, `strawberry`, `sunglasses`, `demon_horns`, `crown`), and 3 collar pendants (`brass_bell`, `ribbon_lock`, `crescent_tag`).
  - **Lazy-loaded Three.js + `postprocessing` kernel** (`three@0.187.0`, `postprocessing@6.39.6`), routed to a separate async `vendor-3d` chunk via Vite `manualChunks` so it is **not injected into initial `index.html` `<script>` or `modulepreload` tags**:
    - Transparent-window premultiplied-alpha **AgX** tone-mapped mipmap-blur **Bloom** (`EffectComposer` `HalfFloatType`, `PremultiplyAlphaSafeEffect`, direct `AgXToneMapping` in Eco mode).
    - Procedural 3-light studio softbox `PMREMGenerator` environment (dual catchlights), flocked-cream `MeshPhysicalMaterial` with peach backlight SSS wrap approximation & warm-cream Fresnel rim, micro-roughness texture, pseudo-jelly sunglasses lens (no `transmission`), HDR warm-yellow companion bulb, and soft peach blush cheeks (with radial blush fallback for procedural mesh).
    - 6-mood sweet / dark-fairytale lighting & particle choreography (`tsundere`, `yandere`, `shy`, `pout`, `happy`, `sleepy`), BPM breathing, cursor head-tilt, damped spring ears/bow/tail, blink, click bounce, Polaroid capture (`captureFrameCanvas()`), and WASAPI audio beat pulse.
    - **8 GB VRAM-friendly quality tiers**: `Eco` (55 MB budget / 20 fps / 0 fps unfocused / Bloom off), `Balanced` (120 MB / 30 fps / 10 fps unfocused / 1024px shadow), `Ultra` (210 MB / 60 fps / 15 fps unfocused / 2048px shadow), plus a 24 fps typing cap and fullscreen auto-pause (`get_fullscreen_busy`).
    - Seamless **`3D` ↔ `2.5D`** toggle in the main shell and Studio workshop panel (`lbd_pet_render_mode` / `lbd_pet_3d_tier` / `lbd_pet_3d_companion` synced via `localStorage`), with automatic WebGL init/context-loss fallback to `2.5D`.
  - **Sculta Bridge, GBNF Grammar & Hot-Reload**: Zero-dependency `scripts/sculta_bridge.py` (`--status`, `--validate-presets`, `--validate-glb`, `--build`), bundled `scripts/sculta_models/sculta_pipe.gbnf`, MCP tools (`lbd_sculta_status`, `lbd_sculta_validate_glb`, `lbd_sculta_build_prop`), and sandboxed Tauri commands (`detect_sculta_cli`, `list_sculta_props`, `read_sculta_prop_bytes` limited to single-component `.glb` files ≤ 15 MiB under `$APPDATA/sculta_props/`).

<p align="center">
  <img src="assets/blindbox-3d-showcase.png" alt="Sculta 3D Blind-Box Maltese Showcase" width="760">
</p>

---

## Completed Release History (`v0.1.0` → `v0.15.0`)

- [x] **`v0.15.0`** — Project ANIMA Stage 2: Win32 DWM 60fps zero-copy Live Mirror (45-byte packed ABI, privacy guard & polaroid frame), tear-off 3AM dream capsule & ambient 3-color palette, unsaved close-button `Ctrl+S` rescue, Studio lab controls & smoke test (`scripts/test_v15_web.mjs`).

- [x] **`v0.14.0`** — Project ANIMA Stage 1: Cross-Device E2E Portal (`portal_jump`/`portal_ack`/`portal_return` with 2500ms guard), pure Win32 breath fog & elastic cursor leash, beat glass ripple, 3D spatial audio, multi-DPI coordinate helper, Studio lab controls & web smoke test (`scripts/test_v14_web.mjs`).
- [x] **`v0.13.0`** — Cumulative v0.10–v0.13 parity: Studio control center, FTS5 hybrid memory & weekly report, 2.5D prebaked sprites & polaroid capture, WASAPI beat resonance, tight-rect Win32 layered FX, Pager 2.0 & 3-act story endings.

- [x] **`v0.1.0`** — Offline 4B core, 7-hormone engine, `<os>` inner monologue, 6-mood Maltese pet + 6 accessories, SQLite memory, CLI/MCP/Skill.
- [x] **`v0.2.0`** — Resumable Win32 GGUF downloader, password-free NSIS installer, milestone cinema.
- [x] **`v0.3.0`** — Live heart-rate bar, window-title awareness, cold-war & coaxing dynamics.
- [x] **`v0.4.0`** — Edge-peeking floating overlay & 5-minute fake-block easter egg.
- [x] **`v0.5.0`** — Input delete detection, opt-in clipboard reactions, prop box, 10 s stare contract, sticky notes & creeping ribbons.
- [x] **`v0.6.0`** — 36-stage secret exchange, custom slang book, highlight jar, secret vault & desk-lamp rain mode.
- [x] **`v0.7.0`** — Dark attic room, physics desktop roamer, sleep-time dreams, star map, time capsules & opt-in ChaCha20-Poly1305 E2E mobile pager PWA.
- [x] **`v0.8.0`** — 4-theme independent Music Lyric Stage (Fume / Lumière / Monet / Classic), reversible `WorkerW` lyric wallpaper & LLM auto-sleep.
- [x] **`v0.9.0`** — 4-level desktop pranks, Dynamic Island, live attic wallpaper, magic drag-and-drop & global boss key (`Ctrl+Shift+H`).
- [x] **`v0.9.1`** — Sub-window `SubWindowErrorBoundary`, WebView2 async window creation (`wry#583`), attic vinyl hotspot & stage drag-and-drop fixes, full docs & benchmark parity.

---

## Comparison with Other Open-Source AI Companions

> Public GitHub metadata checked on `2026-12-17`. Local metrics reproducible via [`benchmarks/measure_repo.py`](./benchmarks/measure_repo.py).

| Feature / Metric | **Liubendou (`v0.9.1`)** | **LingChat** (`SlimeBoyOwO`) | **KuroCat** (`qianyiai`) | **clawd-on-desk** (`rullerzhou-afk`) | **Open-LLM-VTuber** | **SillyTavern** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Primary Stack | **Rust (Tauri 2) + React 19** | Rust + Web | TypeScript | JavaScript | Python + Live2D | JavaScript (Web) |
| License | **AGPL-3.0** | AGPL-3.0 | MIT | AGPL-3.0 | Custom/Mixed | AGPL-3.0 |
| Built-in Offline 4B Sidecar (`llama.cpp`) | **Yes** | External LLM | External LLM | Agent hook | External LLM | External LLM |
| Codebase Footprint | **27,717 LOC** | Full suite | Full suite | Lightweight | Full suite | Full suite |
| 8-Window Symbiosis + `WorkerW` Wallpaper | **Yes** | Single/overlay | Overlay | Overlay | Web/Overlay | Web |
| 7-Hormone State + `<os>` Monologue | **Yes** | Mood/schedule | No | No | Memory plugin | Extensions |
| Voice (ASR + TTS) | **No (text-only)** | Optional | No | No | **Yes (primary)** | Extensions |
| Cross-Platform (macOS / Linux) | Windows 10/11 x64 | Cross-platform | Cross-platform | Cross-platform | Cross-platform | Cross-platform |

**Honest recommendation**:
- Choose **Open-LLM-VTuber** if you want real-time voice + Live2D streaming.
- Choose **clawd-on-desk** if you want a pixel mascot specifically watching Claude Code / Cursor / Codex coding agents.
- Choose **SillyTavern** if you want a browser-based roleplay workbench with hundreds of extensions.
- Choose **Liubendou Companion** if you want an **offline-first Windows Tauri 2 desktop companion** with a 7-hormone engine, `<os>` inner monologue, 8-window desktop symbiosis (roamer, lyric stage, Dynamic Island, live attic wallpaper), and opt-in E2E mobile pager.

---

## Reproducible Benchmarks & Footprint (`v0.9.1`)

Run `python3 benchmarks/measure_repo.py --json --yes` after `npm run build` (details in [`benchmarks/README.md`](./benchmarks/README.md)):

| Metric | Measured Value (`v0.9.1`) |
| :--- | ---: |
| Total source lines (Rust / TS+TSX / CSS / Relay Py / Installer C) | **27,717** (`13,478` / `12,889` / `435` / `394` / `521`) |
| Window modes (`main`, `peek`, `note`, `roamer`, `stage`, `island`, `prank`, `wallpaper`) | **8** |
| `tsc && vite build` wall-clock time (Linux x64) | **6.26 s** (`vite build` `3.10 s`) |
| `cargo check --target x86_64-pc-windows-gnu --release --offline --locked` | **4.08 s** (0 errors, 0 warnings) |
| Main JS / CSS bundle (gzip / raw) | **153.91 kB** (`494.63 kB`) / **19.60 kB** (`147.03 kB`) |
| Lazy sub-window chunks (gzip): `stage` / `prank` / `island` / `wallpaper` | **18.77 kB** / **3.57 kB** / **3.08 kB** / **2.13 kB** |
| Native Win32 `ModelDownloader.exe` (MinGW-w64 `-O2`) | **424.5 KB** (`434,662` bytes, 0 warnings) |
| Visual assets: 6-mood Maltese WebP / Dark Attic WebP | **252.2 KB** / **64.3 KB** |
| Outbound background network requests (desktop app, default) | **0** |

---

## FAQ

#### 1. Does `v0.9.1` send any data, window titles, or clipboard text to a remote server?
No. The desktop application contains zero telemetry and zero hardcoded remote endpoints. Foreground window titles stay strictly on-device, clipboard teasing is **disabled by default** (memory-only on 2–48 char Chinese snippets when opted in), and both the ChaCha20-Poly1305 mobile pager relay (`LIUBENDOU_RELAY_URL`) and the SHA-256 updater (`LIUBENDOU_UPDATE_URL`) are strictly opt-in and disabled until you explicitly configure your own URL.

#### 2. How do I instantly hide all overlays or restore my desktop wallpaper?
Press the global boss key **`Ctrl+Shift+H`** at any time to immediately hide all companion windows and cleanly detach any `WorkerW` wallpaper layer.

#### 3. Can I replace the Maltese sprite or use Ollama instead of a bundled GGUF?
Yes. Open the in-app Settings dialog to point at any local Ollama or OpenAI-compatible API, or pack a 6-mood pet bundle matching [`public/pets/maltese/manifest.json`](./public/pets/maltese/manifest.json) and validate it with `python3 scripts/liubendou_cli.py --json --yes validate-pet <path>`.

## Attribution & Third-Party Credits

- **[`wrong-nebula/sculta`](https://github.com/wrong-nebula/sculta)** (`GPL-3.0-or-later`): The 12 preset 3D `.glb` blind-box meshes in `public/pets/3d/presets/` were compiled using **Sculta 0.4.7**, and the optional grammar file [`scripts/sculta_models/sculta_pipe.gbnf`](./scripts/sculta_models/sculta_pipe.gbnf) is adapted from Sculta under `GPL-3.0-or-later`.

## License

Licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0-only)** — see [`LICENSE`](./LICENSE).
