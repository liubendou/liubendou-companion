---
name: liubendou-companion
description: >-
  Use when a user asks to install, build, validate a custom 6-mood pet pack for,
  or measure bundle sizes of Liubendou Companion (六本豆) — an open-source Tauri 2
  + React 19 + llama.cpp local Windows AI desktop companion.
---

# Liubendou Companion (六本豆) Agent Skill

## When to Trigger
- User wants to clone, inspect, or build `liubendou/liubendou-companion`.
- User wants to create or validate a custom 6-mood pet pack (`manifest.json`).
- User wants reproducible codebase/bundle metrics.

## Standard Non-Interactive Steps
1. Check environment and optional local resources:
   ```bash
   python3 scripts/liubendou_cli.py --json --yes doctor
   ```
2. Validate the built-in (or custom) 6-mood pet pack:
   ```bash
   python3 scripts/liubendou_cli.py --json --yes validate-pet
   ```
3. Build the frontend and collect reproducible metrics:
   ```bash
   npm install && npm run build
   python3 benchmarks/measure_repo.py --json --yes
   ```
4. For optional MCP integration (zero external deps), register `scripts/mcp_server.py` as a stdio MCP server exposing `lbd_doctor` and `lbd_validate_pet_pack`.

## Guardrails
- Always pass `--json --yes` before the subcommand in `scripts/liubendou_cli.py`.
- Never commit `.gguf` weights, `.exe`/`.dll` binaries, `.env`, or API keys.
