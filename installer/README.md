# Windows Installer & Resumable GGUF Downloader

This directory contains the optional **password-free** Windows 64-bit NSIS installer and native Win32 GUI model downloader introduced in `v0.2.0`.

## Files

- [`model_downloader.c`](./model_downloader.c): Zero-dependency Win32/WinHTTP GUI downloader (`ModelDownloader.exe`).
  - Manual `301`/`302`/`303`/`307`/`308` redirect handling so `Range: bytes=<offset>-` survives cross-host redirects.
  - `.part` resumable downloads with automatic retry across 3 public channels (`hf-mirror.com` direct, `hf-mirror.com` system proxy, `huggingface.co` system proxy) over TLS 1.2+.
  - Final integrity check verifying exact byte length (`2,707,513,696` bytes) and `GGUF` magic header (`47 47 55 46`).
  - CLI flags: `--check-only <path>` (returns `0` if valid, `1` otherwise) and `--quiet-if-valid <path>`.
- [`app_icon.rc`](./app_icon.rc): Embeds `../src-tauri/icons/icon.ico` into `ModelDownloader.exe`.
- [`liubendou-setup-official.nsi`](./liubendou-setup-official.nsi): Standard Unicode NSIS installer (LZMA solid compression, x64 check, WebView2 & VC++ 2015–2022 runtime checks, optional autostart, **no uninstall password lock**).
  - Model resolution order during setup:
    1. Reuse an existing valid model at `$INSTDIR\resources\models\liubendou-4b-q4_k_m.gguf` (0-second upgrade skip).
    2. Copy a colocated offline `liubendou-4b-q4_k_m.gguf` placed beside the installer `.exe`.
    3. Launch `ModelDownloader.exe` to fetch the model with pause/resume support.

## Building

> Compiled `.exe` and `.res` binaries are ignored by `.gitignore` and must never be committed.

### 1. Build `ModelDownloader.exe` (MinGW-w64 on Linux or Windows MSYS2)

```bash
cd installer
x86_64-w64-mingw32-windres app_icon.rc -O coff -o app_icon.res
x86_64-w64-mingw32-gcc -O2 -Wall -Wextra -municode -mwindows \
  model_downloader.c app_icon.res -lwinhttp -lcomctl32 -lshell32 -s \
  -o ModelDownloader.exe
```

### 2. Build the NSIS installer

After placing `neko-yandere-companion.exe` + `WebView2Loader.dll` (from `cargo build --release --target x86_64-pc-windows-gnu` or native Windows `cargo build --release`) and `llama-server.exe` (+ `.dll`s) in `src-tauri/resources/bin/`:

```bash
mkdir -p ../release-out
# Cross-compiled binary (default BIN_DIR):
makensis liubendou-setup-official.nsi

# Or native Windows Cargo release output:
makensis /DBIN_DIR=..\src-tauri\target\release liubendou-setup-official.nsi
```
