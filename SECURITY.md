# Security & Privacy Policy (`v0.9.1`)

- **100% offline desktop app by default**: The desktop application (`v0.9.1`) contains zero telemetry and zero hardcoded remote endpoints.
- **Strictly local, read-only window awareness**: `window_watch.rs` calls Win32 `GetForegroundWindow` / `GetWindowTextW` to classify the active window title (`social`, `game`, `video`, `music`, `work`, `late_night`, `other`). Titles stay strictly on-device in your local SQLite activity log and local `127.0.0.1` prompt context (only leaving the machine if you explicitly configure an external OpenAI-compatible URL in Settings).
- **Opt-in, memory-only clipboard filter (disabled by default)**: Clipboard teasing (`clipboard_peek_enabled`) is **off by default**. When opted in, `window_watch::is_safe_clipboard_snippet()` inspects changed clipboard sequences purely in memory, accepts strictly 2–48 char single-line Chinese snippets, and skips URLs, emails, paths, code, tokens (`sk-`, `ghp_`, `eyj`, `bearer`), passwords, and 6+ digit numbers. Clipboard text is never written to disk or sent over the network.
- **Opt-in ChaCha20-Poly1305 E2E mobile pager & updater (disabled when unconfigured)**:
  - Mobile pager sync (`crypto.rs`, `sync.rs`, `server/liubendou_relay.py`, `public-web/pager/`) uses pure-Rust + WebCrypto RFC 8439 ChaCha20-Poly1305 AEAD with PBKDF2-SHA256 key derivation so the self-hosted relay sees only opaque ciphertext. Sync is completely inactive unless you explicitly set `LIUBENDOU_RELAY_URL` or configure a relay URL in Settings.
  - The in-app updater (`updater.rs`) enforces SHA-256 checksum verification and is inactive unless you explicitly set `LIUBENDOU_UPDATE_URL`.
- **Reversible desktop overlays & boss key (`Ctrl+Shift+H`)**: All `WorkerW` wallpaper layers (`stage` / `wallpaper`) and desktop prank overlays (`prank`) are non-destructive and immediately reversible via the global `Ctrl+Shift+H` hotkey or system tray.
- **No external calls during setup unless downloading a missing model**: The optional installer helper (`installer/model_downloader.c`) runs **only** during Windows NSIS installation when no valid local or colocated `.gguf` file exists, downloading from public `hf-mirror.com` / `huggingface.co` endpoints over TLS 1.2+ and verifying exact byte size and the `GGUF` magic header.
- **No file mutation or uninstall lock**: Chat history is stored strictly in your local app data folder (plus an archive copy in `Documents/LiubendouArchive`). Both Tauri NSIS and `installer/liubendou-setup-official.nsi` uninstall cleanly with no password lock.

## Reporting a Vulnerability
Report security issues privately via GitHub Security Advisories at `https://github.com/liubendou/liubendou-companion/security/advisories/new`.
