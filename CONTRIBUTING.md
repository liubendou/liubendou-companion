# Contributing to Liubendou Companion

Contributions are welcome and licensed under **AGPL-3.0-only** ([`LICENSE`](./LICENSE)).

## Checks Before Opening a PR
```bash
npm ci && npm run build
python3 scripts/liubendou_cli.py --json --yes doctor
python3 scripts/liubendou_cli.py --json --yes validate-pet
cargo check --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-gnu
```

## Adding a Custom Pet Pack
1. Prepare 6 transparent mood sprites (`tsundere`, `yandere`, `shy`, `pout`, `happy`, `sleepy`) in `.webp` (with optional `.png` fallbacks).
2. Add a `manifest.json` matching `public/pets/maltese/manifest.json`.
3. Validate with `python3 scripts/liubendou_cli.py --json --yes validate-pet path/to/manifest.json`.
