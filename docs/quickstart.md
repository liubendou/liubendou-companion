# Quickstart Guide (`v0.9.1`)

## 1. Prerequisites
- **OS**: Windows 10 / 11 (64-bit) with WebView2 Runtime (or Linux for cross-compilation via `x86_64-pc-windows-gnu`)
- **Node.js**: 22+
- **Rust**: stable toolchain (`rustup`)
- **Python**: 3.9+ (optional, for CLI / MCP helper / benchmark script / self-hosted E2E relay)
- **MinGW-w64 & NSIS**: optional (`x86_64-w64-mingw32-gcc`, `x86_64-w64-mingw32-windres`, `makensis`) to compile the password-free Windows installer in `installer/`

## 2. Clone & Verify

```bash
git clone https://github.com/liubendou/liubendou-companion.git
cd liubendou-companion
python3 scripts/liubendou_cli.py --json --yes doctor
python3 scripts/liubendou_cli.py --json --yes validate-pet
npm install
npm run build
```

## 3. Choose Your Local Model Backend
- **Option A — Bundled `llama-server.exe` (100% offline)**:
  1. Download `win-vulkan-x64.zip` from [ggml-org/llama.cpp releases](https://github.com/ggml-org/llama.cpp/releases) and extract `llama-server.exe` + `.dll` files into `src-tauri/resources/bin/`.
  2. Place any compatible 4B GGUF model in `src-tauri/resources/models/` (auto-loads the first `.gguf` found).
- **Option B — Existing Ollama / OpenAI-compatible server**:
  1. Launch the app (`npm run tauri dev`).
  2. Click the gear icon (Settings) and enter your local Base URL, model name, and optional API key.

## 4. Run on Windows
```bash
npm run tauri dev
```
Press **`Ctrl+Shift+H`** at any time (global boss key) to hide all companion windows and cleanly detach any `WorkerW` wallpaper layer.

## 5. Cross-Check from Linux
```bash
cp src-tauri/.cargo/config.toml.example src-tauri/.cargo/config.toml
rustup target add x86_64-pc-windows-gnu
npm run build
cargo check --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-gnu --release --locked
```

## 6. Optional Self-Hosted E2E Mobile Pager & NSIS Installer
- **E2E Pager Relay**: See [`server/README.md`](../server/README.md) and `.env.example` (`LIUBENDOU_RELAY_URL`, strictly opt-in).
- **Password-Free NSIS Installer**: See [`installer/README.md`](../installer/README.md) for compiling `ModelDownloader.exe` and `installer/liubendou-setup-official.nsi`.
