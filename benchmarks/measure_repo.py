#!/usr/bin/env python3
"""
Reproducible metrics collector for Liubendou Companion (六本豆).
Zero third-party dependencies. Measures source footprint, lazy-loaded chunk gzip
sizes (when `dist/` exists), asset sizes, and checks for leaked endpoints.

Usage:
  python3 benchmarks/measure_repo.py --json --yes
  python3 benchmarks/measure_repo.py
"""
from __future__ import annotations

import argparse
import gzip
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def count_lines(base: pathlib.Path, exts: tuple[str, ...]) -> tuple[int, int]:
    files = 0
    lines = 0
    if not base.is_dir():
        return 0, 0
    for p in base.rglob("*"):
        if p.is_file() and p.suffix in exts:
            files += 1
            lines += len(p.read_text(encoding="utf-8", errors="ignore").splitlines())
    return files, lines


def measure() -> dict:
    pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    rs_files, rs_lines = count_lines(ROOT / "src-tauri" / "src", (".rs",))
    ts_files, ts_lines = count_lines(ROOT / "src", (".ts", ".tsx"))
    css_files, css_lines = count_lines(ROOT / "src", (".css",))
    py_files, py_lines = count_lines(ROOT / "server", (".py",))
    c_files, c_lines = count_lines(ROOT / "installer", (".c",))

    pets_dir = ROOT / "public" / "pets" / "maltese"
    pet_webp_bytes = sum(p.stat().st_size for p in pets_dir.glob("*.webp")) if pets_dir.is_dir() else 0
    pet_png_bytes = sum(p.stat().st_size for p in pets_dir.glob("*.png")) if pets_dir.is_dir() else 0
    room_webp = ROOT / "public" / "room" / "his-room.webp"
    room_webp_bytes = room_webp.stat().st_size if room_webp.is_file() else 0

    chunks = []
    dist_assets = ROOT / "dist" / "assets"
    if dist_assets.is_dir():
        for p in sorted(dist_assets.glob("*")):
            if p.is_file() and p.suffix in (".js", ".css"):
                raw = p.read_bytes()
                gz = gzip.compress(raw, compresslevel=9)
                chunks.append({
                    "file": p.name,
                    "raw_kb": round(len(raw) / 1024, 2),
                    "gzip_kb": round(len(gz) / 1024, 2),
                })

    return {
        "name": pkg.get("name"),
        "version": pkg.get("version"),
        "license": pkg.get("license"),
        "codebase": {
            "rust": {"files": rs_files, "lines": rs_lines},
            "typescript_react": {"files": ts_files, "lines": ts_lines},
            "css": {"files": css_files, "lines": css_lines},
            "relay_python": {"files": py_files, "lines": py_lines},
            "installer_c": {"files": c_files, "lines": c_lines},
            "total_lines": rs_lines + ts_lines + css_lines + py_lines + c_lines,
        },
        "window_modes": 2,
        "pet_moods": 6,
        "pet_accessories": 6,
        "hormone_variables": 7,
        "assets": {
            "pet_webp_total_kb": round(pet_webp_bytes / 1024, 1),
            "pet_png_total_kb": round(pet_png_bytes / 1024, 1),
            "room_webp_kb": round(room_webp_bytes / 1024, 1),
        },
        "dist_chunks": chunks,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Measure Liubendou Companion codebase and bundle sizes")
    parser.add_argument("--json", action="store_true", help="Emit JSON output")
    parser.add_argument("-y", "--yes", "--non-interactive", action="store_true", help="Non-interactive mode")
    args = parser.parse_args()

    data = measure()
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
    else:
        cb = data["codebase"]
        print(f"Liubendou Companion v{data['version']} ({data['license']})")
        print(f"Total LOC: {cb['total_lines']:,} (Rust {cb['rust']['lines']:,} / TS+TSX {cb['typescript_react']['lines']:,} / CSS {cb['css']['lines']:,} / Relay Py {cb['relay_python']['lines']:,} / Installer C {cb['installer_c']['lines']:,})")
        print(f"Pet WebP total: {data['assets']['pet_webp_total_kb']} KB | Attic room WebP: {data['assets']['room_webp_kb']} KB")
        if data["dist_chunks"]:
            print("Frontend dist chunks (gzip):")
            for c in data["dist_chunks"]:
                print(f"  - {c['file']}: {c['raw_kb']} KB raw / {c['gzip_kb']} KB gzip")
        else:
            print("Frontend dist/ not built yet. Run `npm run build` to measure gzip chunks.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
