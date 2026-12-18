# Benchmarks & Reproducible Measurements (`v0.9.1`)

Every quantitative figure in `README.md` is produced directly by running:

```bash
npm install
npm run build
python3 benchmarks/measure_repo.py --json --yes
```

## Snapshot (`v0.9.1`, `2026-12-18`, Linux x64, Node v22, Vite 6.4.6)

- **Frontend build (`tsc && vite build`)**: `6.26 s` total (`vite build`: `3.10 s`, `2,042` modules)
- **Windows cross-compile check (`cargo check --target x86_64-pc-windows-gnu --release --offline --locked`)**: `4.08 s`, 0 errors, 0 warnings
- **Native Win32 downloader (`x86_64-w64-mingw32-gcc -O2 -Wall -Wextra -mwindows -municode`)**: `ModelDownloader.exe` = `434,662` bytes (`424.5 KB`), 0 warnings
- **NSIS dry-pack (`makensis -V2 installer/liubendou-setup-official.nsi`)**: `Liubendou-Setup-0.9.1.exe` (`543,021` bytes), 0 errors
- **Window modes**: `8` (`main`, `peek`, `note`, `roamer`, `stage`, `island`, `prank`, `wallpaper`)
- **Source footprint (`27,717` lines total)**:
  - Rust (`src-tauri/src/*.rs`): `13,478` lines (`18` files)
  - TypeScript / React (`src/**/*.ts*`): `12,889` lines (`38` files)
  - CSS (`src/**/*.css`): `435` lines (`2` files)
  - Relay Python (`server/*.py`): `394` lines (`1` file)
  - Installer C (`installer/*.c`): `521` lines (`1` file)
- **Frontend bundles (Vite gzip / raw, SI kB)**:
  - `index.js`: `153.91 kB` / `494.63 kB`
  - `vendor-fx.js`: `45.92 kB` / `129.40 kB` (`gsap`, `canvas-confetti`, `sonner`)
  - `vendor-motion.js`: `35.09 kB` / `104.85 kB` (`motion`)
  - `index.css`: `19.60 kB` / `147.03 kB`
  - `MusicStageApp.js` (lazy `stage`): `18.77 kB` / `53.14 kB`
  - `window.js`: `3.60 kB` / `14.61 kB`
  - `PrankOverlay.js` (lazy `prank`): `3.57 kB` / `10.88 kB`
  - `DynamicIslandOverlay.js` (lazy `island`): `3.08 kB` / `7.51 kB`
  - `RoomWallpaperView.js` (lazy `wallpaper`): `2.13 kB` / `4.58 kB`
  - `core.js`: `1.11 kB` / `2.70 kB`
  - `event.js`: `0.69 kB` / `1.44 kB`
- **Visual assets**:
  - Built-in 6-mood Maltese WebP pack: `252.2 KB` total
  - Dark attic room WebP (`public/room/his-room.webp`): `64.3 KB`

## Prior Snapshots

- **`v0.5.0` (`2026-12-18`)**: `10,709` lines (`5,745` Rust / `4,008` TS+TSX / `435` CSS / `521` Installer C); `index.js` `116.39 kB` gzip, `index.css` `10.86 kB` gzip (`3` window modes).
- **`v0.4.0` (`2026-12-18`)**: `9,646` lines (`5,382` Rust / `3,308` TS+TSX / `435` CSS / `521` Installer C); `index.js` `110.56 kB` gzip, `index.css` `9.15 kB` gzip.
- **`v0.3.0` (`2026-12-18`)**: `9,065` lines (`5,126` Rust / `2,983` TS+TSX / `435` CSS / `521` Installer C); `index.js` `108.37 kB` gzip, `index.css` `8.81 kB` gzip.
- **`v0.2.0` (`2026-12-17`)**: `8,645` lines (`4,964` Rust / `2,725` TS+TSX / `435` CSS / `521` Installer C); `index.js` `106.17 kB` gzip, `index.css` `8.31 kB` gzip.
- **`v0.1.0` (`2026-12-17`)**: `7,817` lines (`4,954` Rust / `2,428` TS+TSX / `435` CSS); `index.js` `103.77 kB` gzip, `index.css` `7.33 kB` gzip.
