# AGENTS.md — Liubendou Companion (六本豆) v0.15.0

## Common Commands
- Environment check: `python3 scripts/liubendou_cli.py --json --yes doctor`
- Validate pet manifest: `python3 scripts/liubendou_cli.py --json --yes validate-pet`
- v0.14 web/wiring smoke test: `node scripts/test_v14_web.mjs`
- v0.15 web/wiring smoke test: `node scripts/test_v15_web.mjs`
- Frontend build: `npm ci && npm run build`
- Reproducible metrics: `python3 benchmarks/measure_repo.py --json --yes`
- Windows Rust check: `cargo check --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-gnu --release --locked`
- Optional installer build: see `installer/README.md` (`x86_64-w64-mingw32-gcc` + `makensis`)

## Directory Map
- `src/`: React 19 + TypeScript UI (38 files, `12,889` LOC: `App.tsx`, `main.tsx` with `SubWindowErrorBoundary`, `components/` including `HisRoomView`, `RoamerOverlay`, `DynamicIslandOverlay`, `PrankOverlay`, `RoomWallpaperView`, `SecretExchangeModal`, `SecretVaultDrawer`, `StarMapModal`, `DreamsAndCapsulesModals`, `SyncPagerModal`, `stage/` 4-theme Music Lyric Stage, `pet/`).
- `src-tauri/`: Tauri 2 Rust backend (18 files, `13,478` LOC: `main.rs`, `lib.rs`, `sidecar.rs`, `llm.rs`, `persona.rs`, `emotion.rs`, `memory.rs`, `memory_v7.rs`, `dream.rs`, `secrets_36.rs`, `window_watch.rs`, `roamer.rs`, `music.rs`, `desktop.rs`, `crypto.rs`, `sync.rs`, `v7_commands.rs`, `updater.rs`).
- `server/` & `public-web/pager/`: Optional zero-dependency Python ChaCha20-Poly1305 ciphertext relay (`liubendou_relay.py`) and mobile PWA pager.
- `installer/`: Optional password-free NSIS installer (`liubendou-setup-official.nsi`), Win32 resumable GGUF downloader (`model_downloader.c`), `app_icon.rc`, and `README.md`.
- `public/pets/maltese/` & `public/room/`: 6-mood Maltese sprites + `manifest.json` (`252.2 KB` WebP) and dark attic room (`his-room.webp`, `64.3 KB`).
- `scripts/`: `liubendou_cli.py` (CLI) and `mcp_server.py` (stdio MCP).
- `skills/liubendou-companion/`: Distributable Agent Skill (`SKILL.md`).
- `benchmarks/`: `measure_repo.py` and baseline `README.md`.
- `docs/`: `quickstart.md` and `architecture.md`.

## Hard Rules
- Never hardcode personal IP addresses, SSH paths, API keys, or password hashes.
- Never commit `.gguf`, `.exe`, `.dll`, `.db`, `.env`, `dist/`, `node_modules/`, or `src-tauri/target/`.
- Keep `scripts/liubendou_cli.py` and `benchmarks/measure_repo.py` supporting `--json --yes`.
