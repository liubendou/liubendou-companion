# Security & Privacy Policy (`v0.4.0`)

- **100% offline desktop app by default**: The desktop application (`v0.4.0`) contains zero telemetry, zero update polling, and zero hardcoded remote endpoints.
- **Strictly local, read-only window awareness**: `window_watch.rs` calls Win32 `GetForegroundWindow` / `GetWindowTextW` to classify the active window title (`social`, `game`, `video`, `music`, `work`, `late_night`, `other`) every 30 s and when sending a message. Titles stay strictly on-device in your local SQLite activity log and local `127.0.0.1` prompt context (only leaving the machine if you explicitly save an external OpenAI-compatible URL in Settings).
- **No external calls unless configured (or downloading during setup)**: The desktop app only talks to the local `127.0.0.1` `llama-server` sidecar, or to a custom OpenAI-compatible URL that you explicitly save inside Settings. The optional installer helper (`installer/model_downloader.c`) runs **only** during Windows NSIS installation when no valid local or colocated `.gguf` file exists, downloading from public `hf-mirror.com` / `huggingface.co` endpoints over TLS 1.2+ and verifying exact byte size and the `GGUF` magic header.
- **No file mutation or uninstall lock**: Chat history is stored strictly in your local app data folder (plus an archive copy in `Documents/LiubendouArchive`). Both Tauri NSIS and `installer/liubendou-setup-official.nsi` uninstall cleanly with no password lock.

## Reporting a Vulnerability
Report security issues privately via GitHub Security Advisories at `https://github.com/liubendou/liubendou-companion/security/advisories/new`.
