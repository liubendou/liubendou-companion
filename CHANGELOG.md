# Changelog

All notable changes to **Liubendou Companion (六本豆)** are documented here.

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
