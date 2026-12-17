# Architecture Overview (`v0.2.0`)

Liubendou Companion (`v0.2.0`) is a single-window **Tauri 2 (Rust)** + **React 19 (TypeScript, Vite 6, Tailwind CSS v4)** application plus an optional **Win32/NSIS** installer (`8,645` lines total across Rust, TS/TSX, CSS, and C).

## Frontend (`src/`)
- `main.tsx` / `App.tsx`: Frameless draggable `420×680` companion shell, milestone progress strip & replay gallery, mini-pet mode, 7-hormone bar panel, accessory wardrobe, chat view, and optional OpenAI-compatible endpoint settings.
- `components/ChatBubble.tsx`: Dual-track reply bubble supporting hold-to-peek `<os>` inner monologue.
- `components/MilestoneCinemaModal.tsx`: GSAP character-reveal + `canvas-confetti` ceremony modal and catalog for `1,000` / `10,000` / `100,000`-message milestones.
- `pet/`: Pluggable `PetRenderer` interface (`types.ts`), `MaltesePetRenderer.ts` (60 fps spring physics, gaze tracking, pat/poke hit zones, throwable tennis ball), `accessories.ts` (6 dynamic accessories), `soundFx.ts`, `DefaultKuroiPet.ts`, and `CustomPetAdapter.ts`.

## Rust Backend (`src-tauri/src/`)
- `main.rs` / `lib.rs`: Tauri setup, system tray (Show / 24 h Calm / Quit), 60 s hormone tick loop, and 9 IPC commands (`bootstrap_state`, `get_engine_status`, `get_llm_config`, `set_llm_config`, `send_message`, `touch_pet`, `hide_main`, `enter_calm`, `quit_app`).
- `sidecar.rs`: Manages `llama-server.exe` on `127.0.0.1` with automatic Vulkan GPU detection and CPU fallback.
- `llm.rs` / `persona.rs`: Prompt assembly, anti-repetition sampling, and `[mood]` + `<os>...</os>` parsing.
- `emotion.rs`: 7-hormone slow-variable state machine (dopamine, oxytocin, serotonin, cortisol, adrenaline, endorphin, melatonin).
- `memory.rs`: Bundled SQLite (`rusqlite`) persistence with automatic backup to the user's `Documents/LiubendouArchive`, plus `1,000` / `10,000` / `100,000`-message milestone tracking (`load_unlocked_milestones`, `check_and_unlock_milestone`).
- `window_watch.rs`: Read-only Windows hardware RAM helpers for selecting low-RAM inference defaults.

## Windows Installer (`installer/`)
- `model_downloader.c` & `app_icon.rc`: Native Win32/WinHTTP GUI downloader (`ModelDownloader.exe`) with manual `301`–`308` redirect handling, `.part` resume, 3 public mirror channels, and exact byte-size + `GGUF` magic verification.
- `liubendou-setup-official.nsi`: Password-free Unicode NSIS 64-bit installer (reuses existing valid model or copies a colocated `.gguf` before invoking `ModelDownloader.exe`).
