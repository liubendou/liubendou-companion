#!/usr/bin/env python3
"""
Minimal zero-dependency stdio MCP (Model Context Protocol) helper server
for Liubendou Companion (六本豆) v0.9.1.

Tools:
  - lbd_doctor              Inspect build toolchain, llama-server.exe, and local GGUF models
  - lbd_validate_pet_pack   Validate a custom 6-mood pet pack manifest.json
  - lbd_sculta_status       Detect optional external sculta / sculta-mcp binaries and grammar
  - lbd_sculta_validate_glb Validate preset GLBs or a single GLB (pure Python, no Sculta needed)
  - lbd_sculta_build_prop   Compile a .sculta script into a validated .glb via external sculta
"""
from __future__ import annotations

import json
import pathlib
import subprocess
import sys

CLI = str(pathlib.Path(__file__).resolve().parent / "liubendou_cli.py")
SCULTA_BRIDGE = str(pathlib.Path(__file__).resolve().parent / "sculta_bridge.py")
SERVER_INFO = {"name": "liubendou-companion-mcp", "version": "0.9.1"}
PROTOCOL_VERSION = "2024-11-05"

TOOLS = [
    {
        "name": "lbd_doctor",
        "description": "Inspect local build toolchain (node, npm, cargo, rustc), bundled llama-server.exe, and local GGUF models.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "lbd_validate_pet_pack",
        "description": "Validate a Liubendou custom pet pack manifest.json and verify all 6 required mood assets.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "manifest": {"type": "string", "description": "Path to manifest.json (defaults to built-in maltese pack)"}
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "lbd_sculta_status",
        "description": "Detect optional external sculta / sculta-mcp binaries, version, and local sculta_pipe.gbnf grammar.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "lbd_sculta_validate_glb",
        "description": "Validate preset 3D GLB assets or a single GLB file (AABB, triangle budget, required nodes) without requiring Sculta.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "Optional path to a single .glb file (omit to validate all built-in presets)"}
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "lbd_sculta_build_prop",
        "description": "Compile a .sculta script into a validated .glb using external sculta CLI (returns install hint gracefully if unavailable).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "script": {"type": "string", "description": "Path to source .sculta script"},
                "out": {"type": "string", "description": "Output .glb path"},
                "scene": {"type": "boolean", "description": "Export all named parts (--scene), defaults to true"},
                "unit": {"type": "string", "description": "Optional Sculta unit override (e.g. mm, m)"},
            },
            "required": ["script", "out"],
            "additionalProperties": False,
        },
    },
]


def run_script(script: str, args: list[str], timeout: int = 15) -> str:
    try:
        proc = subprocess.run(
            [sys.executable, script, *args],
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        return proc.stdout.strip() or json.dumps({"ok": False, "stderr": proc.stderr.strip()})
    except subprocess.TimeoutExpired:
        return json.dumps({"ok": False, "stderr": f"Command timed out after {timeout}s"})
    except Exception as exc:
        return json.dumps({"ok": False, "stderr": str(exc)})


def run_cli(args: list[str]) -> str:
    return run_script(CLI, ["--json", "--yes", *args], timeout=15)


def handle(msg: dict) -> dict | None:
    method = msg.get("method")
    req_id = msg.get("id")
    params = msg.get("params") or {}
    if method == "notifications/initialized":
        return None
    if method == "initialize":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"protocolVersion": PROTOCOL_VERSION, "serverInfo": SERVER_INFO, "capabilities": {"tools": {}}}}
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}}
    if method == "tools/call":
        name = params.get("name")
        arguments = params.get("arguments") or {}
        if name == "lbd_doctor":
            out = run_cli(["doctor"])
        elif name == "lbd_validate_pet_pack":
            m = arguments.get("manifest")
            if m is not None and (not isinstance(m, str) or m.startswith("-")):
                return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "Invalid manifest path"}}
            out = run_cli(["validate-pet", m] if m else ["validate-pet"])
        elif name == "lbd_sculta_status":
            out = run_script(SCULTA_BRIDGE, ["--status", "--json"], timeout=10)
        elif name == "lbd_sculta_validate_glb":
            glb_path = arguments.get("path")
            if glb_path is not None and (not isinstance(glb_path, str) or glb_path.startswith("-")):
                return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "Invalid GLB path"}}
            bridge_args = ["--validate-glb", glb_path, "--json"] if glb_path else ["--validate-presets", "--json"]
            out = run_script(SCULTA_BRIDGE, bridge_args, timeout=20)
        elif name == "lbd_sculta_build_prop":
            script = arguments.get("script")
            dest = arguments.get("out")
            scene = arguments.get("scene", True)
            unit = arguments.get("unit")
            if not isinstance(script, str) or not script or script.startswith("-"):
                return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "Invalid script path"}}
            if not isinstance(dest, str) or not dest or dest.startswith("-"):
                return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "Invalid output path"}}
            if not isinstance(scene, bool):
                return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "scene must be boolean"}}
            if unit is not None and (not isinstance(unit, str) or unit not in {"m", "cm", "mm", "um", "in", "ft"}):
                return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32602, "message": "Invalid unit"}}
            bridge_args = ["--build", script, "--out", dest, "--json"]
            if scene:
                bridge_args.append("--scene")
            if unit:
                bridge_args.extend(["--unit", unit])
            out = run_script(SCULTA_BRIDGE, bridge_args, timeout=90)
        else:
            return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Unknown tool: {name}"}}
        return {"jsonrpc": "2.0", "id": req_id, "result": {"content": [{"type": "text", "text": out}]}}
    if req_id is None:
        return None
    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {method}"}}


def main() -> int:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        resp = handle(msg)
        if resp is not None:
            sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
            sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
