# Changelog

All notable changes to **Liubendou Companion (六本豆)** are documented here.

## [0.15.0] - 2026-12-20

### Added (Project ANIMA Stage 2, Sanitized OSS Parity)
- **Win32 DWM 60fps Live Mirror (`dwm_mirror.rs`, `layered_fx.rs`)**: zero-copy DWM thumbnail mirror (`#[repr(C, packed)]` 45-byte `DwmThumbnailProperties` with ABI offset unit tests), privacy-window blocking, polaroid mirror frame layering (`ShowWindow` before frame & `start` event), and lock-free `cleanup_and_finalize` teardown.
- **Tear-Off 3AM Dream Capsule (`StickyNoteOverlay.tsx`, `memory.rs`, `vision.rs`)**: interactive tear-peel sticky note (`w-[244px]` with `tearProgressRef` real-time tracking), ambient 3-color palette extraction (`vision_rgb` / `dwm_accent` / `night_fallback`), and gentle sound FX (`soundFx.ts`).
- **Unsaved Close-Button Rescue (`desktop.rs`, `lib.rs`, `StudioApp.tsx`, `App.tsx`, `v15Types.ts`)**: detects unsaved close prompt & raises a `Ctrl+S` rescue cue; adds v0.15 lab controls (`get_v15_config`, `set_v15_config`, `get_dwm_mirror_status`, `trigger_dwm_mirror`, `stop_dwm_mirror`, `get_ambient_palette`, `trigger_dream_capsule`, `trigger_close_rescue_demo`) and smoke test (`scripts/test_v15_web.mjs`).

### Security & Open-Source Hygiene
- Preserved sanitized defaults in `StudioApp.tsx` (`http://lan-server.local:8080/v1`), untouched `sync.rs`, `updater.rs`, and `server/install_on_server.sh`.
- Bumped `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.lock` (package entry only), and `installer/liubendou-setup-official.nsi` to `0.15.0`.

## [0.14.0] - 2026-12-20

### Added (Project ANIMA Stage 1, Sanitized OSS Parity)
- **Cross-Device Portal (`sync.rs`, `roamer.rs`, `public-web/pager/`)**: opt-in E2E ChaCha20-Poly1305 desktop-to-phone portal jump (`portal_jump`, `portal_ack`, `portal_return`) with 2500ms ACK guard, timeout bonk recovery, and PWA pager chip / silent ACK handling (`sw.js` `lbd-pager-shell-v4`).
- **Win32 Tactile Glass & Physics (`layered_fx.rs`, `screen_coords.rs`, `audio_meter.rs`, `desktop.rs`)**: pure Win32 breath-fog window, elastic cursor red-thread leash, beat glass ripple FX, and multi-DPI screen coordinate helper with fullscreen/busy detection.
- **3D Spatial Audio (`spatialAudio.ts`, `soundFx.ts`, `voiceSynth.ts`)**: stereo panning synced to pet position with explicit center-pan preservation and toggleable spatial audio.
- **Studio Lab & Wiring (`StudioApp.tsx`, `RoamerOverlay.tsx`, `App.tsx`, `v14Types.ts`, `lib.rs`)**: v0.14 lab controls (`get_v14_fx_config`, `set_v14_fx_config`, `get_portal_status`, `trigger_breath_fog`, `trigger_portal_jump`) with rollback-on-error and web wiring smoke test (`scripts/test_v14_web.mjs`).

### Security & Open-Source Hygiene
- Preserved compile-time `option_env!("LIUBENDOU_*")` empty defaults in `sync.rs` and `updater.rs`, sanitized `server/install_on_server.sh`, and kept LAN placeholder defaults in `StudioApp.tsx`.
- Bumped `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.lock` (package entry only) to `0.14.0`.

## [0.13.0] — 2026-12-20 (v0.10–v0.13 Parity: Studio, WASAPI Resonance, Layered FX, Pager 2.0 & Story Endings)

### Added (v0.10–v0.13 Cumulative Sync, Sanitized OSS Build)
- **Control Center (`StudioApp.tsx`, `studio_commands.rs`, `winmgr.rs`, `diag.rs`)**: unified studio console for brain switching (`brain.rs`: embedded 4B GGUF / local Ollama / LAN llama-server / cloud OpenAI-compatible), window orchestration, diagnostics, and hormone popover (`HormonePopover.tsx`).
- **Memory v10 & FTS5 (`memory_v10.rs`)**: hybrid FTS5 full-text search, episodic recall, memory amber threads, and weekly relationship digest (`weekly_report.rs`, `WeeklyReportModal.tsx`).
- **2.5D Pet Prebake & Paper FX (`prebake.rs`, `paperCanvas.ts`, `polaroidCard.ts`)**: prebaked 2.5D pet sprite layers, tactile polaroid capture modal (`PolaroidCaptureModal.tsx`), brass bell / fog-wipe interactions, and tighter `416px` vision screen-reading (`vision.rs`).
- **Resonance & Physics (`audio_meter.rs`, `roamer.rs`)**: WASAPI loopback audio beat/energy meter, cliff-edge & hide-and-seek desktop roaming physics, and pupil-echo mood feedback.
- **Voice Tether Pulse & Tight-Rect Win32 FX (`voiceSynth.ts`, `layered_fx.rs`)**: streaming procedural voice synthesis, tight-bounding-box Win32 layered red-thread / marble overlays.
- **Pager 2.0, Heartbeat Rescue & Relay v0.13 (`sync.rs`, `public-web/pager/`, `server/liubendou_relay.py`)**: opt-in E2E SSE wakeup (`/events?ch=`), zero-token remote commands (`cmd` / `status_snap`), high-BPM heartbeat rescue alerts (`heartbeat`), friend postcard v2 (`card_kind` / `stamp`), and offline-safe defaults (`LIUBENDOU_*` env vars empty by default).
- **Living Attic Mini-Game & 3-Act Story Endings (`LoftMiniGame.tsx`, `story_arc.rs`)**: interactive attic mini-game, soul axis tracking, and branching 3-act story arcs with endings.

### Security & Open-Source Hygiene
- All self-hosted relay and updater endpoints remain disabled (`""`) by default via compile-time `option_env!("LIUBENDOU_*")`; zero hardcoded private IPs, keys, or uninstall locks.
- Updated `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`, `installer/liubendou-setup-official.nsi`, and `.env.example` to `0.13.0`.

## [0.9.1] — 2026-12-18 (Stability Hotfix & Complete Open-Source Parity)

### Added & Fixed
- **Sub-window `SubWindowErrorBoundary` (`src/main.tsx`)**: wraps all 4 lazy-loaded sub-windows (`stage`, `island`, `prank`, `wallpaper`) so a sub-window render failure displays a recoverable diagnostic card with a 1-click close button instead of a blank transparent frame.
- **WebView2 async window creation (`wry#583` mitigation)**: all dynamically created secondary windows run asynchronously to prevent UI-thread deadlocks on Windows WebView2.
- **Attic vinyl hotspot & Music Stage native drag-and-drop**: fixed attic room vinyl player click-target alignment and ensured native audio drag-and-drop works reliably in the Music Lyric Stage.
- **Full `v0.9.1` documentation, benchmarks & metadata parity**: updated `README.md`, `README.zh-CN.md`, `benchmarks/README.md`, `docs/architecture.md`, `docs/quickstart.md`, `SECURITY.md`, `AGENTS.md`, `llms.txt`, `context7.json`, `.devin/wiki.json`, `.env.example`, `installer/`, and `scripts/` to `v0.9.1`, and expanded CI privacy grep to cover `server/` and `public-web/`.

## [0.9.0] — 2026-12-18 (Desktop Pranks, Dynamic Island, Live Attic Wallpaper & 8-Window Architecture)

### Added
- **Full 8-window desktop symbiosis (`src-tauri/src/desktop.rs`, `lib.rs`, `App.tsx`)**: connects `main`, `peek`, `note`, `roamer`, `stage`, `island`, `prank`, and `wallpaper` windows with lazy-loaded frontend chunks.
- **4-level desktop pranks (`PrankOverlay.tsx`)**: playful non-destructive desktop overlays (pawprints, ribbon lockdown, love-letter spam, attention hijack) plus global panic / boss key (`Ctrl+Shift+H`) to instantly hide all windows and restore wallpaper cleanly.
- **Top-center Dynamic Island (`DynamicIslandOverlay.tsx`)**: compact pill for background notifications, live music track, mood pulse, and quick focus.
- **Live Attic Wallpaper (`RoomWallpaperView.tsx`)**: reversible `WorkerW` ambient attic desktop wallpaper synced with time-of-day lighting and mood.
- **Magic drag-and-drop**: drop images (Polaroid framing), text/documents (companion reading), or audio files directly into the companion window.

## [0.8.0] — 2026-12-18 (Music Lyric Stage & Reversible WorkerW Wallpaper)

### Added
- **4-theme independent Music Lyric Stage (`src-tauri/src/music.rs`, `src/stage/*`)**: lazy-loaded `index.html?mode=stage` window featuring **Fume**, **Lumière**, **Monet**, and **Classic** live visualizers (`FumeCanvas.tsx`, `LumiereCanvas.tsx`, `MonetAndClassic.tsx`, `MusicStageApp.tsx`, `lyrics.ts`), LRC lyric sync, song memory imprints, confession PV mode, and optional external media control.
- **Reversible `WorkerW` lyric wallpaper & LLM auto-sleep**: pin/unpin the lyric stage cleanly beneath Windows desktop icons (`set_stage_wallpaper`), manage Windows autostart (`get_autostart` / `set_autostart`), and auto-sleep idle 4B weights (`set_auto_sleep_llm`, `sleep_llm_now`, `wake_llm_now`) to reclaim ~3 GB RAM/VRAM on 8 GB machines.

## [0.7.0] — 2026-12-18 (Dark Attic Room, Physics Desktop Roamer, Dreams & E2E Mobile Pager)

### Added
- **Dark attic room & constellation star map** (`HisRoomView.tsx`, `public/room/his-room.webp`, `StarMapModal.tsx`, `DreamsAndCapsulesModals.tsx`, `src/lib/v7Types.ts`): interactive attic view with hotspots, relationship star map, sleep-time subconscious dreams (`dream.rs`, `memory_v7.rs`), and time capsules.
- **Physics desktop roamer (`roamer.rs`, `RoamerOverlay.tsx`, `roamer` window)**: dedicated transparent `320×210` window (`index.html?mode=roamer`, `4` window modes total) that hops across visible Windows app titlebars with gravity, drag-and-throw, yarn ball play, and note delivery.
- **Zero-dependency ChaCha20-Poly1305 E2E mobile pager & self-hostable relay** (`crypto.rs`, `sync.rs`, `v7_commands.rs`, `SyncPagerModal.tsx`, `public-web/pager/`, `server/`): pure-Rust + WebCrypto RFC 8439 AEAD + PBKDF2-SHA256 mobile PWA pager and optional zero-dependency Python relay (`server/liubendou_relay.py`).
- **Verified in-app updater (`updater.rs`, `UpdateModal.tsx`)**: SHA-256 verified update checker & installer helper (strictly opt-in via `LIUBENDOU_UPDATE_URL`).

## [0.6.0] — 2026-12-18 (36-Stage Secret Exchange & Deep Memory Vault)

### Added
- **36-stage secret exchange (`src-tauri/src/secrets_36.rs`, `SecretExchangeModal.tsx`)**: progressive 3-tier late-night secret exchange unlocking permanent `trust_base` & intimacy growth (`get_secret_exchange`, `submit_secret_answer`).
- **Secret Vault Drawer (`SecretVaultDrawer.tsx`, `src/components/ui/*`)**: unified 5-tab drawer for LLM-generated secret diaries (`get_diaries`, `generate_today_diary`, `record_diary_peek` bust mechanic), intercepted secrets (`get_secrets`), custom slang / idiolect book (`get_idiolect`, `add_idiolect`, `delete_idiolect`, `set_user_nickname`), highlight jar & reminders (`get_highlights`, `draw_random_highlight`, `get_reminders`, `add_reminder`, `complete_reminder`), and milestone replay.
- **Desk-lamp rain co-presence mode (`CoPresenceOverlay.tsx`)**: focused quiet-study / work timer with ambient rain sound (`start_co_presence`, `finish_co_presence`) that logs completed wins into the highlight jar.

## [0.5.0] — 2026-12-18 (Interactive Pranks, Prop Box & Living Overlays)

### Added
- **Handwritten & doodle sticky-note overlay window** (`src/components/StickyNoteOverlay.tsx`, `src/main.tsx`, `src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs`): dedicated `276×244` frameless transparent `note` window (`index.html?mode=note`, `3` window modes total) with wax-seal drag handle, tear-off animation, 3 doodle templates (`doodle_heart`, `doodle_news`, `doodle_deed`), AFK return notes (`>= 12 min` idle), and 1-click preview buttons in the prop box.
- **10-second stare contract mini-game** (`src/components/StareGameOverlay.tsx`): hold cursor focus on the sprite for 10 s against gentle drift to win 1 round of Truth Serum (`真话契约`), or lose and receive a 3-minute `stamp_penalty` that rejects perfunctory replies (`嗯/哦/好/...`).
- **Creeping crimson ribbons** (`src/components/CreepingRibbons.tsx`): non-blocking 4-corner SVG ribbons that creep in when cortisol `>= 72`, `lemon` overload is active, or interrogation is underway.
- **Interactive prop box (`showToys`) & buff system**: 4 timed props (`cider` 15 min tipsy mode + sober-up denial ping, `lemon` 10 min jealousy ×3, `fever` 15 min forehead cooling patch, `corner` 3 min corner timeout with `release_corner`), live countdown pill, and 9 new IPC commands (`set_clipboard_peek`, `use_item`, `release_corner`, `resolve_stare_game`, `report_deleted_draft`, `trigger_note_now`, `trigger_doodle_now`, `get_active_note`, `tear_sticky_note` — 23 IPC commands total).
- **Deleted-draft snitching & live taboo pulse**: typing sensitive words lights the input bar crimson and spikes `HeartbeatBar` by `+24` bpm; typing `>= 4` chars and deleting everything without sending triggers `report_deleted_draft` (35 s cooldown).
- **Opt-in local clipboard teasing** (`剪贴板:开/关`, **disabled by default**): when explicitly enabled, checks Windows clipboard sequence changes every 10 s in memory, matches only 2–48 char Chinese snippets while filtering out URLs, tokens, paths, passwords, and 6+ digit numbers (50 s cooldown), and emits `clipboard-tease` or an edge peek.

## [0.4.0] — 2026-12-18 (Edge-Peeking Overlay & Fake-Block Easter Egg)

### Added
- **Edge-peeking transparent overlay window** (`src/components/PeekOverlay.tsx`, `src/main.tsx`, `src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs`): dedicated `276×156` frameless transparent `peek` window (`index.html?mode=peek`) that slides out from the right screen edge when `main` is unfocused or minimized to tray (6-minute cooldown, user active at PC). Hovering the sprite triggers a shy dodge + `proactive-ping` confession; clicking opens `main`; ignoring auto-hides after 11 s.
- **Fourth-wall controls & IPC commands** (`src-tauri/src/lib.rs`, `src/App.tsx`): added `set_fourth_wall`, `trigger_peek_now`, `get_pending_peek`, `dismiss_peek`, and `beg_forgive` (14 IPC commands total), a quick `偷看:开/关` toggle pill beneath the pet stage, and a 1-click "试探一次" preview trigger inside Settings.
- **5-minute fake-block easter egg & ghost typing** (`src-tauri/src/lib.rs`, `src/App.tsx`): failing all 3 rounds of jealous interrogation now triggers a playful 5-minute fake-block bar (`04:59` countdown) with periodic "正在输入又停住了…" ghost-typing peeks and a "轻轻拉衣角" (`beg_forgive`) escape hatch that immediately melts the block into a shy reaction.
- **Reproducible metrics**: `benchmarks/measure_repo.py` now reports `window_modes: 2` (`main` + `peek`).

## [0.3.0] — 2026-12-18 (Live Heartbeat & Window Awareness)

### Added
- **Live ECG heartbeat bar** (`src/components/HeartbeatBar.tsx`, `src/App.tsx`): animated SVG waveform and live BPM readout (`66`–`148` bpm) wired directly to `HormoneState::heart_rate_bpm()` across `bootstrap_state`, `send_message`, `touch_pet`, 30 s `hormones-updated` ticks, and `proactive-ping`. Intensifies in crimson when BPM reaches `115+` or during interrogation / `yandere` / `shy` states.
- **Per-message BPM & heartbeat SFX**: stamps `bpmAtTime` on assistant messages and connects `ChatBubble`'s hold-to-peek `<os>` callback plus interrogation/breakthrough events to `PetSoundEngine`.
- **Local foreground window awareness & proactive pings** (`src-tauri/src/lib.rs`, `window_watch.rs`): reads the active Windows foreground window title (`GetForegroundWindow` / `GetWindowTextW`), classifies it locally (`social`, `game`, `video`, `music`, `work`, `late_night`, `other`), displays a subtle category pill beneath the pet stage, feeds active-window context into `generate_reply`, logs activity locally in SQLite, and upgrades the background loop from 60 s to 30 s with context-aware `proactive-ping` messages.
- **Jealous interrogation, cold-war lock & gain-loss blush dynamics** (`src-tauri/src/lib.rs`, `src/App.tsx`): activates the 3-round interrogation state machine (`started` / `cleared` / `cold_war`) with pulsing `.interrogation-vignette` edge lighting and countdown banner, surfaces cold-war lock (`1–4`) and sincere-coax streak / gain-loss blush breakthrough (`耳红破防`) banners with `total_coax_wins`, and transitions exhausted interrogations into recoverable cold war (holding the 5-minute fake-block flow for `v0.4.0`).

### Fixed
- Swapped return-value tuple in `touch_pet` (`on_pet_touch` returns `(reaction, inner_os)` rather than `(mood_tag, line)`), restoring proper pet-touch bubbles, mood tags, and live BPM updates.
- Properly spawned and awaited `EmbeddedLlmManager::force_cpu_fallback()` when `needs_cpu_fallback` triggers in `send_message`, emitting an updated `engine-status` event afterward.

## [0.2.0] — 2026-12-17 (Installer & Milestone Cinema)

### Added
- **Native Win32 resumable GGUF downloader** (`installer/model_downloader.c`, `installer/app_icon.rc`): zero-dependency WinHTTP GUI helper (`ModelDownloader.exe`, `195.5 KB` stripped) with manual `301`–`308` redirect handling preserving `Range` headers, `.part` pause/resume across 3 public mirror channels (`hf-mirror.com` direct, `hf-mirror.com` proxy, `huggingface.co` proxy) over TLS 1.2+, exact byte-size (`2,707,513,696` bytes) + `GGUF` magic header verification, and `--check-only` / `--quiet-if-valid` CLI flags.
- **Password-free Windows 64-bit NSIS installer** (`installer/liubendou-setup-official.nsi`, `installer/README.md`): Unicode LZMA installer with x64 check, WebView2 & VC++ 2015–2022 runtime checks, opt-in autostart, 3-step model resolution (reuse existing valid file → copy colocated offline `.gguf` → run `ModelDownloader.exe`), configurable `/DBIN_DIR`, and clean password-free uninstall (no uninstall guard, preserves local chat archives).
- **Milestone Cinema & progress gallery** (`src/components/MilestoneCinemaModal.tsx`, `src/App.tsx`, `src-tauri/src/lib.rs`): wires `memory.rs`'s `1,000` / `10,000` / `100,000`-message milestones into `bootstrap_state` and `send_message`, adds a clickable message-count progress bar and collapsible milestone list with replay, and renders a GSAP character-reveal + `canvas-confetti` ceremony modal on unlock.
- **Installer toolchain inspection**: `scripts/liubendou_cli.py doctor` now reports optional `x86_64-w64-mingw32-gcc`, `x86_64-w64-mingw32-windres`, and `makensis` availability; CI privacy grep now scans `installer/` as well.

### Fixed
- Stripped optional square brackets (`[shy]`, etc.) in frontend `toMoodKey` so milestone messages persisted by `memory.rs` retain their exact mood sprite after restart.

## [0.1.0] — 2026-12-17 (Initial Public Core Release)

### Added
- Licensed under **AGPL-3.0-only** with English & Chinese READMEs, quickstart, architecture, security policy, and contributing guide.
- **Offline 4B local LLM sidecar** (`src-tauri/src/sidecar.rs`, `llm.rs`): auto-launches `llama-server.exe` on `127.0.0.1` with Vulkan GPU acceleration, automatic CPU fallback, and anti-repetition sampling. Also supports configuring any local Ollama or OpenAI-compatible API in-app.
- **Persona & 7-hormone state machine** (`persona.rs`, `emotion.rs`): tracks dopamine, oxytocin, serotonin, cortisol, adrenaline, endorphin, and melatonin with 60 s background ticks and a live 7-bar status panel.
- **Dual-track `<os>` inner monologue** (`src/components/ChatBubble.tsx`): pairs spoken dialogue with contrasting hidden inner thoughts (hold bubble to peek).
- **6-mood Maltese desktop pet** (`src/pet/MaltesePetRenderer.ts`, `public/pets/maltese/`): `tsundere`, `yandere`, `shy`, `pout`, `happy`, and `sleepy` transparent sprites (`252.2 KB` WebP total), 60 fps spring physics, gaze tracking, pat/poke/rapid-poke hit zones, 6 dynamic accessories, tennis ball mini-toy, and micro-SFX, backed by the pluggable `PetRenderer` interface (`src/pet/types.ts`).
- **Frameless desktop shell & system tray** (`src/App.tsx`, `src-tauri/src/lib.rs`): draggable transparent `420×680` window, mini-pet mode toggle, 24 h tray calm shelter, and bundled SQLite persistence (`memory.rs`) with automatic archive backup.
- **Zero-dependency developer tooling**: `scripts/liubendou_cli.py` (`--json --yes`), optional stdio MCP server `scripts/mcp_server.py`, reproducible `benchmarks/measure_repo.py`, installable Agent Skill (`skills/liubendou-companion/SKILL.md`), and GitHub Actions CI.
