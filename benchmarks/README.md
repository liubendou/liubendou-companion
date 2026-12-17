# Benchmarks & Reproducible Measurements (`v0.1.0`)

Every quantitative figure in `README.md` is produced directly by running:

```bash
npm install
npm run build
python3 benchmarks/measure_repo.py --json --yes
```

## Baseline Snapshot (`v0.1.0`, `2026-12-17`, Linux x64, Node v22, Vite 6.4.6)

- **Frontend build (`tsc && vite build`)**: `2.74 s` total (`vite build`: `1.56 s`)
- **Windows cross-compile check (`cargo check --target x86_64-pc-windows-gnu --release --offline`)**: `1.61 s`, 0 errors, 0 warnings
- **Source footprint (`7,817` lines total)**:
  - Rust (`src-tauri/src/*.rs`): `4,954` lines
  - TypeScript / React (`src/**/*.ts*`): `2,428` lines
  - CSS (`src/**/*.css`): `435` lines
- **Frontend bundles (Vite gzip / raw)**:
  - `index.js`: `103.77 kB` / `326.39 kB`
  - `vendor-motion.js`: `32.12 kB` / `97.15 kB`
  - `vendor-fx.js`: `14.02 kB` / `47.36 kB`
  - `index.css`: `7.33 kB` / `36.01 kB`
- **Visual assets**:
  - Built-in 6-mood Maltese WebP pack: `252.2 KB` total
