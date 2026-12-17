# Changelog

All notable changes to **Liubendou Companion (六本豆)** are documented here.

## [0.1.0] — 2026-12-17 (Initial Public Core Release)

### Added
- Licensed under **AGPL-3.0-only** with English & Chinese READMEs, quickstart, architecture, security policy, and contributing guide.
- **Offline 4B local LLM sidecar** (`src-tauri/src/sidecar.rs`, `llm.rs`): auto-launches `llama-server.exe` on `127.0.0.1` with Vulkan GPU acceleration, automatic CPU fallback, and anti-repetition sampling. Also supports configuring any local Ollama or OpenAI-compatible API in-app.
- **Persona & 7-hormone state machine** (`persona.rs`, `emotion.rs`): tracks dopamine, oxytocin, serotonin, cortisol, adrenaline, endorphin, and melatonin with 60 s background ticks and a live 7-bar status panel.
- **Dual-track `<os>` inner monologue** (`src/components/ChatBubble.tsx`): pairs spoken dialogue with contrasting hidden inner thoughts (hold bubble to peek).
- **6-mood Maltese desktop pet** (`src/pet/MaltesePetRenderer.ts`, `public/pets/maltese/`): `tsundere`, `yandere`, `shy`, `pout`, `happy`, and `sleepy` transparent sprites (`252.2 KB` WebP total), 60 fps spring physics, gaze tracking, pat/poke/rapid-poke hit zones, 6 dynamic accessories, tennis ball mini-toy, and micro-SFX, backed by the pluggable `PetRenderer` interface (`src/pet/types.ts`).
- **Frameless desktop shell & system tray** (`src/App.tsx`, `src-tauri/src/lib.rs`): draggable transparent `420×680` window, mini-pet mode toggle, 24 h tray calm shelter, and bundled SQLite persistence (`memory.rs`) with automatic archive backup.
- **Zero-dependency developer tooling**: `scripts/liubendou_cli.py` (`--json --yes`), optional stdio MCP server `scripts/mcp_server.py`, reproducible `benchmarks/measure_repo.py`, installable Agent Skill (`skills/liubendou-companion/SKILL.md`), and GitHub Actions CI.
