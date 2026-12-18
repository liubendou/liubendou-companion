# Architecture Overview (`v0.9.1`)

Liubendou Companion (`v0.9.1`) is an **8-window** **Tauri 2 (Rust)** + **React 19 (TypeScript, Vite 6, Tailwind CSS v4)** Windows desktop application with an optional self-hostable **Python** E2E relay, mobile **PWA** pager, and **Win32/NSIS** installer (`27,717` lines total across Rust, TS/TSX, CSS, Python, and C).

## 8-Window Routing & Lazy Sub-Windows (`src/main.tsx`)
`src/main.tsx` routes `index.html?mode=<mode>` to 8 independent window modes; the 4 heavier secondary windows are `React.lazy()` code-split chunks wrapped in `SubWindowErrorBoundary`:
- `main` (`App.tsx`): Frameless draggable `420×680` companion shell, 7-hormone panel, live ECG heartbeat bar, prop box, 10 s stare game, creeping ribbons, 36-stage secret exchange, 5-tab secret vault drawer, desk-lamp rain co-presence, dark attic room (`HisRoomView`), star map, dreams & time capsules, magic drag-and-drop, and settings.
- `peek` (`PeekOverlay.tsx`): Transparent `276×156` right-edge peeking overlay.
- `note` (`StickyNoteOverlay.tsx`): Transparent `276×244` handwritten & 3-style doodle sticky notes with wax-seal drag handle.
- `roamer` (`RoamerOverlay.tsx`): Transparent `320×210` physics desktop pet hopping across visible Windows app titlebars.
- `stage` (`src/stage/MusicStageApp.tsx`, lazy `18.77 kB` gzip): 4-theme audio-reactive Music Lyric Stage (**Fume**, **Lumière**, **Monet**, **Classic**), LRC sync, song memory imprints, confession PV, native audio drag-and-drop, and reversible `WorkerW` wallpaper.
- `island` (`DynamicIslandOverlay.tsx`, lazy `3.08 kB` gzip): Top-center Dynamic Island pill for notifications, live track, and mood pulse.
- `prank` (`PrankOverlay.tsx`, lazy `3.57 kB` gzip): 4-level non-destructive desktop pranks + global boss key (`Ctrl+Shift+H`).
- `wallpaper` (`RoomWallpaperView.tsx`, lazy `2.13 kB` gzip): Reversible `WorkerW` live attic wallpaper.

## Rust Backend (`src-tauri/src/` — 18 files, `13,478` lines)
- `main.rs` / `lib.rs`: Async WebView2 window creation (`wry#583` safe), system tray, global `Ctrl+Shift+H` boss key, background ticks (10 s fast tick + 30 s hormone/window/peek/note tick + LLM auto-sleep), and Tauri IPC command registry.
- `sidecar.rs` / `llm.rs` / `persona.rs`: Embedded `llama-server.exe` on `127.0.0.1` (Vulkan + CPU fallback + idle auto-sleep), prompt assembly, anti-repetition sampling, and `[mood]` + `<os>...</os>` parsing.
- `emotion.rs` / `window_watch.rs` / `memory.rs` / `memory_v7.rs` / `dream.rs` / `secrets_36.rs`: 7-hormone state machine, live BPM, interrogation/cold-war/coaxing, strictly local foreground window & opt-in memory-only clipboard filter, bundled SQLite (`rusqlite`) + `Documents/LiubendouArchive` backup, 36-stage secret exchange, star map, subconscious dreams, and time capsules.
- `roamer.rs` / `music.rs` / `desktop.rs`: Titlebar physics loop, audio-reactive lyric stage + `WorkerW` wallpaper + Windows autostart, and 4-level desktop pranks + Dynamic Island + magic drop handlers.
- `crypto.rs` / `sync.rs` / `v7_commands.rs` / `updater.rs`: Pure-Rust RFC 8439 ChaCha20-Poly1305 AEAD + PBKDF2-SHA256 E2E mobile pager sync (opt-in via `LIUBENDOU_RELAY_URL`) and SHA-256 verified updater (opt-in via `LIUBENDOU_UPDATE_URL`).

## Optional Relay, Mobile Pager & Windows Installer
- `server/liubendou_relay.py` (`394` lines): Zero-dependency Python stdlib E2E ciphertext relay.
- `public-web/pager/`: Mobile PWA pager using WebCrypto ChaCha20-Poly1305.
- `installer/`: Native Win32/WinHTTP resumable GGUF downloader (`model_downloader.c`, `521` lines) and password-free Unicode NSIS 64-bit installer (`liubendou-setup-official.nsi`).
