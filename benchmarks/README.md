# Benchmarks & Reproducible Measurements (`v0.5.0`)

Every quantitative figure in `README.md` is produced directly by running:

```bash
npm install
npm run build
python3 benchmarks/measure_repo.py --json --yes
```

## Snapshot (`v0.5.0`, `2026-12-18`, Linux x64, Node v22, Vite 6.4.6)

- **Frontend build (`tsc && vite build`)**: `4.73 s` total (`vite build`: `2.67 s`)
- **Windows cross-compile check (`cargo check --target x86_64-pc-windows-gnu --release --offline --locked`)**: `2.52 s`, 0 errors, 0 warnings
- **Native Win32 downloader (`x86_64-w64-mingw32-gcc -O2 -Wall -Wextra -municode -mwindows -s`)**: `ModelDownloader.exe` = `200,192` bytes (`195.5 KB`), 0 warnings
- **NSIS dry-pack (`makensis -V2 installer/liubendou-setup-official.nsi`)**: `Liubendou-Setup-0.5.0.exe`, 0 errors
- **Window modes**: `3` (`main`, transparent `peek`, transparent `note`)
- **Source footprint (`10,709` lines total)**:
  - Rust (`src-tauri/src/*.rs`): `5,745` lines (8 files)
  - TypeScript / React (`src/**/*.ts*`): `4,008` lines (16 files)
  - CSS (`src/**/*.css`): `435` lines (2 files)
  - Installer C (`installer/*.c`): `521` lines (1 file)
- **Frontend bundles (Vite gzip / raw, SI kB)**:
  - `index.js`: `116.39 kB` / `368.32 kB`
  - `vendor-fx.js`: `45.92 kB` / `129.40 kB` (includes `gsap`, `canvas-confetti`, and `sonner`)
  - `vendor-motion.js`: `32.12 kB` / `97.15 kB`
  - `index.css`: `10.86 kB` / `65.86 kB`
  - `window.js`: `3.60 kB` / `14.61 kB`
  - `core.js`: `1.11 kB` / `2.70 kB`
  - `event.js`: `0.69 kB` / `1.44 kB`
- **Visual assets**:
  - Built-in 6-mood Maltese WebP pack: `252.2 KB` total

## Prior Snapshots

- **`v0.4.0` (`2026-12-18`)**: `9,646` lines (`5,382` Rust / `3,308` TS+TSX / `435` CSS / `521` Installer C); `index.js` `110.56 kB` gzip, `index.css` `9.15 kB` gzip.
- **`v0.3.0` (`2026-12-18`)**: `9,065` lines (`5,126` Rust / `2,983` TS+TSX / `435` CSS / `521` Installer C); `index.js` `108.37 kB` gzip, `index.css` `8.81 kB` gzip.
- **`v0.2.0` (`2026-12-17`)**: `8,645` lines (`4,964` Rust / `2,725` TS+TSX / `435` CSS / `521` Installer C); `index.js` `106.17 kB` gzip, `index.css` `8.31 kB` gzip.
- **`v0.1.0` (`2026-12-17`)**: `7,817` lines (`4,954` Rust / `2,428` TS+TSX / `435` CSS); `index.js` `103.77 kB` gzip, `index.css` `7.33 kB` gzip.
