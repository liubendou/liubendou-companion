# AGENTS.md — Liubendou Companion (六本豆) v0.5.0

## Common Commands
- Environment check: `python3 scripts/liubendou_cli.py --json --yes doctor`
- Validate pet manifest: `python3 scripts/liubendou_cli.py --json --yes validate-pet`
- Frontend build: `npm ci && npm run build`
- Reproducible metrics: `python3 benchmarks/measure_repo.py --json --yes`
- Windows Rust check: `cargo check --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-gnu --release --locked`
- Optional installer build: see `installer/README.md` (`x86_64-w64-mingw32-gcc` + `makensis`)

## Directory Map
- `src/`: React 19 + TypeScript UI (`App.tsx`, `main.tsx`, `components/ChatBubble.tsx`, `components/CreepingRibbons.tsx`, `components/HeartbeatBar.tsx`, `components/MilestoneCinemaModal.tsx`, `components/PeekOverlay.tsx`, `components/StareGameOverlay.tsx`, `components/StickyNoteOverlay.tsx`, `pet/`).
- `src-tauri/`: Tauri 2 Rust backend (`main.rs`, `lib.rs`, `sidecar.rs`, `llm.rs`, `persona.rs`, `emotion.rs`, `memory.rs`, `window_watch.rs`).
- `installer/`: Optional password-free NSIS installer (`liubendou-setup-official.nsi`), Win32 resumable GGUF downloader (`model_downloader.c`), `app_icon.rc`, and `README.md`.
- `public/pets/maltese/`: 6-mood Maltese sprites + `manifest.json`.
- `scripts/`: `liubendou_cli.py` (CLI) and `mcp_server.py` (stdio MCP).
- `skills/liubendou-companion/`: Distributable Agent Skill (`SKILL.md`).
- `benchmarks/`: `measure_repo.py` and baseline `README.md`.
- `docs/`: `quickstart.md` and `architecture.md`.

## Hard Rules
- Never hardcode personal IP addresses, SSH paths, API keys, or password hashes.
- Never commit `.gguf`, `.exe`, `.dll`, `.db`, `.env`, `dist/`, `node_modules/`, or `src-tauri/target/`.
- Keep `scripts/liubendou_cli.py` and `benchmarks/measure_repo.py` supporting `--json --yes`.
