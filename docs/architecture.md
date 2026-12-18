# Architecture Overview (`v0.4.0`)

Liubendou Companion (`v0.4.0`) is a dual-window (`main` + transparent `peek` overlay) **Tauri 2 (Rust)** + **React 19 (TypeScript, Vite 6, Tailwind CSS v4)** application plus an optional **Win32/NSIS** installer (`9,646` lines total across Rust, TS/TSX, CSS, and C).

## Frontend (`src/`)
- `main.tsx` / `App.tsx`: Routes `index.html?mode=peek` to `PeekOverlay` and default mode to the frameless draggable `420×680` companion shell, including live heartbeat bar, interrogation vignette & countdown banner, 5-minute fake-block bar with ghost typing & `beg_forgive`, cold-war / coaxing streak banners, active-window category pill, fourth-wall toggle & test trigger, milestone progress strip & replay gallery, mini-pet mode, 7-hormone bar panel, accessory wardrobe, chat view, `PetSoundEngine` hooks, and optional OpenAI-compatible endpoint settings.
- `components/PeekOverlay.tsx`: Transparent `276×156` right-edge peeking overlay with spring slide-in, hover-to-catch shy dodge, click-to-open-main, and 11 s auto-hide.
- `components/HeartbeatBar.tsx`: Animated SVG ECG waveform and live BPM readout (`66`–`148` bpm) synced to `HormoneState::heart_rate_bpm()`.
- `components/ChatBubble.tsx`: Dual-track reply bubble supporting hold-to-peek `<os>` inner monologue (with heartbeat SFX trigger and per-message `bpmAtTime`).
- `components/MilestoneCinemaModal.tsx`: GSAP character-reveal + `canvas-confetti` ceremony modal and catalog for `1,000` / `10,000` / `100,000`-message milestones.
- `pet/`: Pluggable `PetRenderer` interface (`types.ts`), `MaltesePetRenderer.ts` (60 fps spring physics, gaze tracking, pat/poke hit zones, throwable tennis ball), `accessories.ts` (6 dynamic accessories), `soundFx.ts`, `DefaultKuroiPet.ts`, and `CustomPetAdapter.ts`.

## Rust Backend (`src-tauri/src/`)
- `main.rs` / `lib.rs`: Tauri setup (`main` + `peek` windows), system tray (Show / 24 h Calm / Quit), 30 s background loop (hormone decay, local foreground window awareness, right-edge `peek` trigger with 6-minute cooldown, SQLite activity log, `hormones-updated` & `proactive-ping` events), and 14 IPC commands (`bootstrap_state`, `get_engine_status`, `get_llm_config`, `set_llm_config`, `send_message`, `touch_pet`, `beg_forgive`, `set_fourth_wall`, `trigger_peek_now`, `get_pending_peek`, `dismiss_peek`, `hide_main`, `enter_calm`, `quit_app`).
- `sidecar.rs`: Manages `llama-server.exe` on `127.0.0.1` with automatic Vulkan GPU detection and CPU fallback.
- `llm.rs` / `persona.rs`: Prompt assembly, anti-repetition sampling, and `[mood]` + `<os>...</os>` parsing.
- `emotion.rs`: 7-hormone slow-variable state machine (dopamine, oxytocin, serotonin, cortisol, adrenaline, endorphin, melatonin), live `heart_rate_bpm()` (`66`–`148`), jealous interrogation state machine, cold-war lock, gain-loss coaxing breakthrough, window-activity modifiers, and context-aware `try_proactive_ping()`.
- `memory.rs`: Bundled SQLite (`rusqlite`) persistence with automatic backup to the user's `Documents/LiubendouArchive`, plus `1,000` / `10,000` / `100,000`-message milestone tracking (`load_unlocked_milestones`, `check_and_unlock_milestone`).
- `window_watch.rs`: Read-only Windows foreground window title inspection & local classification (`social`, `game`, `video`, `music`, `work`, `late_night`, `other`), plus hardware RAM helpers for selecting low-RAM inference defaults.

## Windows Installer (`installer/`)
- `model_downloader.c` & `app_icon.rc`: Native Win32/WinHTTP GUI downloader (`ModelDownloader.exe`) with manual `301`–`308` redirect handling, `.part` resume, 3 public mirror channels, and exact byte-size + `GGUF` magic verification.
- `liubendou-setup-official.nsi`: Password-free Unicode NSIS 64-bit installer (reuses existing valid model or copies a colocated `.gguf` before invoking `ModelDownloader.exe`).
