#!/usr/bin/env python3
"""
Non-interactive developer CLI for Liubendou Companion (六本豆) v0.9.1.
Zero third-party dependencies (Python 3.9+ stdlib only).

Subcommands:
  doctor         Check repository structure, toolchain, and local GGUF assets
  validate-pet   Validate a custom 6-mood pet pack manifest.json
"""
from __future__ import annotations

import argparse
import json
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
REQUIRED_MOODS = ("tsundere", "yandere", "shy", "pout", "happy", "sleepy")


def emit(data: dict, as_json: bool) -> None:
    if as_json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return
    for k, v in data.items():
        print(f"{k}: {json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v}")


def cmd_doctor(args: argparse.Namespace) -> int:
    tools = {name: bool(shutil.which(name)) for name in ("node", "npm", "cargo", "rustc", "python3")}
    installer_tools = {name: bool(shutil.which(name)) for name in ("x86_64-w64-mingw32-gcc", "x86_64-w64-mingw32-windres", "makensis")}
    models_dir = ROOT / "src-tauri" / "resources" / "models"
    models = sorted(p.name for p in models_dir.glob("*.gguf")) if models_dir.is_dir() else []
    has_llama = (ROOT / "src-tauri" / "resources" / "bin" / "llama-server.exe").is_file()
    presets_3d_dir = ROOT / "public" / "pets" / "3d" / "presets"
    presets_3d_manifest = presets_3d_dir / "manifest.json"
    presets_3d_glbs = sorted(presets_3d_dir.rglob("*.glb")) if presets_3d_dir.is_dir() else []
    emit({
        "ok": True,
        "version": "0.9.1",
        "repo": str(ROOT),
        "tools": tools,
        "optional_installer_tools": installer_tools,
        "bundled_llama_server_exe": has_llama,
        "local_gguf_models": models,
        "pet_3d_presets": {
            "manifest_present": presets_3d_manifest.is_file(),
            "glb_count": len(presets_3d_glbs),
        },
    }, args.json)
    return 0


def cmd_validate_pet(args: argparse.Namespace) -> int:
    manifest_path = pathlib.Path(args.manifest).expanduser().resolve()
    errors: list[str] = []
    if not manifest_path.is_file():
        emit({"ok": False, "errors": [f"Manifest not found: {manifest_path}"]}, args.json)
        return 1
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        emit({"ok": False, "errors": [f"Invalid JSON: {exc}"]}, args.json)
        return 1
    for field in ("id", "name", "version", "moods"):
        if field not in data:
            errors.append(f"Missing required field: {field}")
    moods = data.get("moods") or {}
    base_dir = manifest_path.parent.resolve()
    for m in REQUIRED_MOODS:
        entry = moods.get(m)
        if not isinstance(entry, dict) or not isinstance(entry.get("file"), str) or not entry.get("file"):
            errors.append(f"Missing mood entry: {m}")
            continue
        f_main = (base_dir / entry["file"]).resolve()
        if not f_main.is_relative_to(base_dir):
            errors.append(f"Unsafe path traversal in mood '{m}': {entry['file']}")
            continue
        if not f_main.is_file():
            errors.append(f"Missing asset file for mood '{m}': {f_main.name}")
    ok = len(errors) == 0
    emit({"ok": ok, "manifest": str(manifest_path), "pet_id": data.get("id"), "errors": errors}, args.json)
    return 0 if ok else 1


def main() -> int:
    parser = argparse.ArgumentParser(prog="liubendou_cli", description="Liubendou Companion CLI (v0.9.1)")
    parser.add_argument("--json", action="store_true", help="Output structured JSON")
    parser.add_argument("-y", "--yes", "--non-interactive", action="store_true", help="Non-interactive mode")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_doc = sub.add_parser("doctor", help="Check build environment and optional local resources")
    p_doc.set_defaults(func=cmd_doctor)

    p_pet = sub.add_parser("validate-pet", help="Validate a custom pet pack manifest.json")
    p_pet.add_argument("manifest", nargs="?", default=str(ROOT / "public" / "pets" / "maltese" / "manifest.json"))
    p_pet.set_defaults(func=cmd_validate_pet)

    args = parser.parse_args()
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
