# Security & Privacy Policy (`v0.1.0`)

- **100% offline by default**: `v0.1.0` contains zero telemetry, zero update polling, and zero hardcoded remote endpoints.
- **No external calls unless configured**: Network requests are only sent to the local `127.0.0.1` `llama-server` sidecar, or to a custom OpenAI-compatible URL that you explicitly save inside Settings.
- **No file mutation or uninstall lock**: Chat history is stored strictly in your local app data folder (plus an archive copy in `Documents/LiubendouArchive`). Standard Tauri NSIS builds uninstall cleanly with no password lock.

## Reporting a Vulnerability
Report security issues privately via GitHub Security Advisories at `https://github.com/liubendou/liubendou-companion/security/advisories/new`.
