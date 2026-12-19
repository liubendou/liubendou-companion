#!/usr/bin/env python3
"""
Minimal zero-dependency stdio MCP (Model Context Protocol) helper server
for Liubendou Companion (六本豆) v0.9.1.

Tools:
  - lbd_doctor            Inspect build toolchain, llama-server.exe, and local GGUF models
  - lbd_validate_pet_pack Validate a custom 6-mood pet pack manifest.json
"""
from __future__ import annotations

import json
import pathlib
import subprocess
import sys

CLI = str(pathlib.Path(__file__).resolve().parent / "liubendou_cli.py")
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
]


def run_cli(args: list[str]) -> str:
    try:
        proc = subprocess.run(
            [sys.executable, CLI, "--json", "--yes", *args],
            capture_output=True,
            text=True,
            timeout=15,
        )
        return proc.stdout.strip() or json.dumps({"ok": False, "stderr": proc.stderr.strip()})
    except subprocess.TimeoutExpired:
        return json.dumps({"ok": False, "stderr": "CLI command timed out after 15s"})
    except Exception as exc:
        return json.dumps({"ok": False, "stderr": str(exc)})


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
