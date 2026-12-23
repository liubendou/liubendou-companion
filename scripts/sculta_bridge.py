#!/usr/bin/env python3
"""
Sculta 3D blind-box asset bridge & pure-Python GLB validator for Liubendou Companion.
Zero third-party dependencies (Python 3.9+ stdlib only) so CI runs cleanly without Sculta.

Usage:
  python3 scripts/sculta_bridge.py --status [--json]
  python3 scripts/sculta_bridge.py --validate-presets [--manifest PATH] [--json]
  python3 scripts/sculta_bridge.py --validate-glb <file.glb> [--max-tris N] [--max-span M] [--json]
  python3 scripts/sculta_bridge.py --build <script.sculta> --out <out.glb> [--scene] [--unit mm] [--render out.png] [--json]

Sculta attribution:
  Bundled grammar scripts/sculta_models/sculta_pipe.gbnf is adapted from
  https://github.com/wrong-nebula/sculta (GPL-3.0-or-later).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import pathlib
import shutil
import struct
import subprocess
import sys
import urllib.parse
import urllib.request
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEFAULT_MANIFEST = ROOT / "public" / "pets" / "3d" / "presets" / "manifest.json"
DEFAULT_GBNF = ROOT / "scripts" / "sculta_models" / "sculta_pipe.gbnf"
MAX_GLB_BYTES = 15 * 1024 * 1024
MIN_GLB_BYTES = 256

REQUIRED_MAIN_NODES = (
    "body",
    "head",
    "snout",
    "nose",
    "ear_l",
    "ear_r",
    "paw_fl",
    "paw_fr",
    "paw_bl",
    "paw_br",
    "tail",
    "eye_l",
    "eye_r",
    "eye_hi_l",
    "eye_hi_r",
    "cheek_l",
    "cheek_r",
    "bow_l",
    "bow_r",
    "bow_center",
)

INSTALL_HINT = (
    "Sculta CLI is optional and not installed. Download prebuilt binaries from "
    "https://github.com/wrong-nebula/sculta/releases (place sculta / sculta-mcp "
    "in ~/.local/bin or PATH), or build from source with Cargo."
)


def _find_binary(name: str) -> str | None:
    found = shutil.which(name)
    if found:
        return found
    home = pathlib.Path.home()
    candidates = [
        home / ".local" / "bin" / name,
        home / ".cargo" / "bin" / name,
        home / ".local" / "bin" / f"{name}.exe",
        home / ".cargo" / "bin" / f"{name}.exe",
    ]
    for path in candidates:
        if path.is_file() and os.access(path, os.X_OK):
            return str(path)
    return None


def get_status() -> dict[str, Any]:
    sculta_bin = _find_binary("sculta")
    mcp_bin = _find_binary("sculta-mcp")
    version: str | None = None
    if sculta_bin:
        try:
            proc = subprocess.run(
                [sculta_bin, "--version"],
                capture_output=True,
                text=True,
                timeout=5,
            )
            version = (proc.stdout or proc.stderr).strip() or None
        except Exception:
            version = None
    return {
        "ok": True,
        "available": bool(sculta_bin),
        "sculta_path": sculta_bin,
        "sculta_mcp_path": mcp_bin,
        "version": version,
        "gbnf_path": str(DEFAULT_GBNF),
        "gbnf_present": DEFAULT_GBNF.is_file(),
        "install_hint": None if sculta_bin else INSTALL_HINT,
    }


def _mat4_identity() -> list[float]:
    return [
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        0.0, 0.0, 0.0, 1.0,
    ]


def _mat4_mul(a: list[float], b: list[float]) -> list[float]:
    # Column-major glTF matrix multiplication: a * b
    out = [0.0] * 16
    for col in range(4):
        for row in range(4):
            out[col * 4 + row] = sum(a[k * 4 + row] * b[col * 4 + k] for k in range(4))
    return out


def _node_local_matrix(node: dict[str, Any]) -> list[float]:
    mat = node.get("matrix")
    if isinstance(mat, list) and len(mat) == 16:
        return [float(v) for v in mat]
    tx, ty, tz = (float(v) for v in node.get("translation", (0.0, 0.0, 0.0)))
    qx, qy, qz, qw = (float(v) for v in node.get("rotation", (0.0, 0.0, 0.0, 1.0)))
    sx, sy, sz = (float(v) for v in node.get("scale", (1.0, 1.0, 1.0)))
    xx, yy, zz = qx * qx, qy * qy, qz * qz
    xy, xz, yz = qx * qy, qx * qz, qy * qz
    wx, wy, wz = qw * qx, qw * qy, qw * qz
    return [
        (1.0 - 2.0 * (yy + zz)) * sx, 2.0 * (xy + wz) * sx, 2.0 * (xz - wy) * sx, 0.0,
        2.0 * (xy - wz) * sy, (1.0 - 2.0 * (xx + zz)) * sy, 2.0 * (yz + wx) * sy, 0.0,
        2.0 * (xz + wy) * sz, 2.0 * (yz - wx) * sz, (1.0 - 2.0 * (xx + yy)) * sz, 0.0,
        tx, ty, tz, 1.0,
    ]


def _transform_point(m: list[float], pt: tuple[float, float, float]) -> tuple[float, float, float]:
    x, y, z = pt
    return (
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    )


def parse_glb(path: pathlib.Path) -> dict[str, Any]:
    """Parse a glTF 2.0 binary (.glb) using only stdlib and return metrics."""
    if not path.is_file():
        return {"ok": False, "path": str(path), "error": "File not found"}
    size_bytes = path.stat().st_size
    if size_bytes < MIN_GLB_BYTES:
        return {"ok": False, "path": str(path), "size_bytes": size_bytes, "error": "File too small for valid GLB"}
    if size_bytes > MAX_GLB_BYTES:
        return {"ok": False, "path": str(path), "size_bytes": size_bytes, "error": f"GLB exceeds {MAX_GLB_BYTES} byte cap"}

    raw = path.read_bytes()
    if len(raw) < 20:
        return {"ok": False, "path": str(path), "error": "Truncated GLB header"}
    magic, version, total_len = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        return {"ok": False, "path": str(path), "error": f"Invalid GLB header (magic={magic!r}, version={version})"}
    if total_len > len(raw):
        return {"ok": False, "path": str(path), "error": "GLB declared length exceeds file size"}

    chunk_len, chunk_type = struct.unpack_from("<I4s", raw, 12)
    if chunk_type != b"JSON" or 20 + chunk_len > len(raw):
        return {"ok": False, "path": str(path), "error": "Missing or invalid JSON chunk"}

    try:
        gltf = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))
    except Exception as exc:
        return {"ok": False, "path": str(path), "error": f"Invalid glTF JSON chunk: {exc}"}

    nodes = gltf.get("nodes") or []
    meshes = gltf.get("meshes") or []
    accessors = gltf.get("accessors") or []
    materials = gltf.get("materials") or []

    # Build world transforms for scene graph nodes.
    world_mats: dict[int, list[float]] = {}
    referenced_children: set[int] = set()
    for node in nodes:
        for ch in node.get("children") or []:
            if isinstance(ch, int):
                referenced_children.add(ch)

    def walk(node_idx: int, parent_mat: list[float]) -> None:
        if node_idx < 0 or node_idx >= len(nodes) or node_idx in world_mats:
            return
        local = _node_local_matrix(nodes[node_idx])
        wm = _mat4_mul(parent_mat, local)
        world_mats[node_idx] = wm
        for ch in nodes[node_idx].get("children") or []:
            if isinstance(ch, int):
                walk(ch, wm)

    scenes = gltf.get("scenes") or []
    default_scene = gltf.get("scene", 0)
    roots: list[int] = []
    if isinstance(default_scene, int) and 0 <= default_scene < len(scenes):
        roots = [i for i in (scenes[default_scene].get("nodes") or []) if isinstance(i, int)]
    if not roots:
        roots = [i for i in range(len(nodes)) if i not in referenced_children]
    for r in roots:
        walk(r, _mat4_identity())

    node_names: list[str] = []
    watertight_flags: list[bool] = []
    total_tris = 0
    gmin = [math.inf, math.inf, math.inf]
    gmax = [-math.inf, -math.inf, -math.inf]
    per_node: dict[str, dict[str, Any]] = {}

    for idx, node in enumerate(nodes):
        name = node.get("name") or f"node_{idx}"
        node_names.append(name)
        extras_sculta = (node.get("extras") or {}).get("sculta") or {}
        if "watertight" in extras_sculta:
            wt = bool(extras_sculta["watertight"]) and int(extras_sculta.get("non_manifold_edges", 0)) == 0
            watertight_flags.append(wt)
        mesh_idx = node.get("mesh")
        if not isinstance(mesh_idx, int) or mesh_idx < 0 or mesh_idx >= len(meshes):
            continue
        wm = world_mats.get(idx, _mat4_identity())
        node_tris = 0
        nmin = [math.inf, math.inf, math.inf]
        nmax = [-math.inf, -math.inf, -math.inf]
        for prim in meshes[mesh_idx].get("primitives") or []:
            mode = prim.get("mode", 4)
            attrs = prim.get("attributes") or {}
            pos_idx = attrs.get("POSITION")
            if isinstance(pos_idx, int) and 0 <= pos_idx < len(accessors):
                pos_acc = accessors[pos_idx]
                lmin = pos_acc.get("min")
                lmax = pos_acc.get("max")
                if isinstance(lmin, list) and len(lmin) == 3 and isinstance(lmax, list) and len(lmax) == 3:
                    for cx in (lmin[0], lmax[0]):
                        for cy in (lmin[1], lmax[1]):
                            for cz in (lmin[2], lmax[2]):
                                wx, wy, wz = _transform_point(wm, (float(cx), float(cy), float(cz)))
                                for axis, val in enumerate((wx, wy, wz)):
                                    nmin[axis] = min(nmin[axis], val)
                                    nmax[axis] = max(nmax[axis], val)
                                    gmin[axis] = min(gmin[axis], val)
                                    gmax[axis] = max(gmax[axis], val)
                if mode == 4:
                    ind_idx = prim.get("indices")
                    if isinstance(ind_idx, int) and 0 <= ind_idx < len(accessors):
                        node_tris += int(accessors[ind_idx].get("count", 0)) // 3
                    else:
                        node_tris += int(pos_acc.get("count", 0)) // 3
        total_tris += node_tris
        if math.isfinite(nmin[0]):
            per_node[name] = {
                "tris": node_tris,
                "min": [round(v, 5) for v in nmin],
                "max": [round(v, 5) for v in nmax],
            }

    if not math.isfinite(gmin[0]):
        return {"ok": False, "path": str(path), "error": "GLB contains no valid POSITION bounds"}

    span = [round(gmax[i] - gmin[i], 5) for i in range(3)]
    return {
        "ok": True,
        "path": str(path),
        "size_bytes": size_bytes,
        "tris": total_tris,
        "node_count": len(nodes),
        "nodes": node_names,
        "material_count": len(materials),
        "watertight_all": all(watertight_flags) if watertight_flags else None,
        "bbox_min": [round(v, 5) for v in gmin],
        "bbox_max": [round(v, 5) for v in gmax],
        "span_m": span,
        "per_node": per_node,
    }


def validate_single_glb(
    path: pathlib.Path,
    *,
    max_tris: int | None = None,
    max_span: float | None = None,
    min_height: float | None = None,
    max_height: float | None = None,
    required_nodes: tuple[str, ...] = (),
) -> dict[str, Any]:
    info = parse_glb(path)
    errors: list[str] = []
    if not info.get("ok"):
        return {**info, "valid": False, "errors": [info.get("error", "GLB parse failed")]}
    if max_tris is not None and info["tris"] > max_tris:
        errors.append(f"Triangle count {info['tris']} exceeds budget {max_tris}")
    if max_span is not None and max(info["span_m"]) > max_span:
        errors.append(f"Max AABB span {max(info['span_m']):.4f} m exceeds {max_span:.4f} m")
    height_y = info["span_m"][1]
    if min_height is not None and height_y < min_height:
        errors.append(f"Height {height_y:.4f} m below minimum {min_height:.4f} m")
    if max_height is not None and height_y > max_height:
        errors.append(f"Height {height_y:.4f} m exceeds maximum {max_height:.4f} m")
    node_set = set(info["nodes"])
    missing = [n for n in required_nodes if n not in node_set]
    if missing:
        errors.append(f"Missing required nodes: {', '.join(missing)}")
    if info.get("watertight_all") is False:
        errors.append("One or more Sculta nodes reported non-watertight or non-manifold geometry")
    return {**info, "valid": len(errors) == 0, "errors": errors}


def validate_presets(manifest_path: pathlib.Path) -> dict[str, Any]:
    if not manifest_path.is_file():
        return {"ok": False, "errors": [f"Manifest not found: {manifest_path}"], "assets": []}
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception as exc:
        return {"ok": False, "errors": [f"Invalid manifest JSON: {exc}"], "assets": []}

    base_dir = manifest_path.parent.resolve()
    assets_report: list[dict[str, Any]] = []
    all_errors: list[str] = []

    def _safe_resolve(rel: str) -> pathlib.Path | None:
        target = (base_dir / rel).resolve()
        if not target.is_relative_to(base_dir):
            return None
        return target

    # Validate main figurine
    char = manifest.get("character") or {}
    char_file = char.get("file")
    if not isinstance(char_file, str) or not char_file:
        all_errors.append("manifest.character.file missing")
    else:
        target = _safe_resolve(char_file)
        if target is None:
            all_errors.append(f"Unsafe character path: {char_file}")
        else:
            req_nodes = tuple(char.get("requiredNodes") or REQUIRED_MAIN_NODES)
            res = validate_single_glb(
                target,
                max_tris=int(char.get("maxTris", 25000)),
                min_height=float(char.get("minHeightM", 0.24)),
                max_height=float(char.get("maxHeightM", 0.32)),
                required_nodes=req_nodes,
            )
            res["id"] = char.get("id", "maltese_blindbox")
            res["role"] = "character"
            assets_report.append(res)
            for err in res["errors"]:
                all_errors.append(f"{res['id']}: {err}")

    # Validate all props
    props = manifest.get("props") or {}
    if not isinstance(props, dict) or not props:
        all_errors.append("manifest.props missing or empty")
    else:
        for prop_id, spec in props.items():
            if not isinstance(spec, dict) or not isinstance(spec.get("file"), str):
                all_errors.append(f"{prop_id}: missing file path")
                continue
            target = _safe_resolve(spec["file"])
            if target is None:
                all_errors.append(f"{prop_id}: unsafe path {spec['file']}")
                continue
            req_nodes = tuple(spec.get("requiredNodes") or ())
            res = validate_single_glb(
                target,
                max_tris=int(spec.get("maxTris", 8000)),
                max_span=float(spec.get("maxSpanM", 0.22)),
                required_nodes=req_nodes,
            )
            res["id"] = prop_id
            res["role"] = spec.get("category", "prop")
            assets_report.append(res)
            for err in res["errors"]:
                all_errors.append(f"{prop_id}: {err}")

    return {
        "ok": len(all_errors) == 0,
        "manifest": str(manifest_path),
        "count": len(assets_report),
        "errors": all_errors,
        "assets": assets_report,
    }


def build_sculta(
    script_path: pathlib.Path,
    out_glb: pathlib.Path,
    *,
    scene: bool = True,
    unit: str | None = None,
    render_png: pathlib.Path | None = None,
    max_retries: int = 2,
    max_tris: int | None = None,
    max_span: float | None = None,
) -> dict[str, Any]:
    sculta_bin = _find_binary("sculta")
    if not sculta_bin:
        return {"ok": False, "installed": False, "error": INSTALL_HINT}
    if not script_path.is_file():
        return {"ok": False, "installed": True, "error": f"Script not found: {script_path}"}
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    cmd = [sculta_bin, "eval", "--strict"]
    if scene:
        cmd.append("--scene")
    if unit:
        cmd.extend(["--unit", unit])
    cmd.extend(["--out", str(out_glb)])
    if render_png:
        render_png.parent.mkdir(parents=True, exist_ok=True)
        cmd.extend(["--render", str(render_png)])
    cmd.extend(["--json", str(script_path)])

    last_err = ""
    attempts = max(1, min(max_retries, 3))
    for attempt in range(1, attempts + 1):
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        except subprocess.TimeoutExpired:
            last_err = "sculta eval timed out after 60s"
            out_glb.unlink(missing_ok=True)
            continue
        except Exception as exc:
            last_err = str(exc)
            out_glb.unlink(missing_ok=True)
            continue

        if proc.returncode != 0:
            out_glb.unlink(missing_ok=True)
            last_err = (proc.stdout or proc.stderr).strip() or f"exit {proc.returncode}"
            continue

        validation = validate_single_glb(out_glb, max_tris=max_tris, max_span=max_span)
        if not validation.get("valid"):
            out_glb.unlink(missing_ok=True)
            last_err = "; ".join(validation.get("errors") or ["GLB validation failed"])
            continue

        return {
            "ok": True,
            "installed": True,
            "attempts": attempt,
            "out": str(out_glb),
            "render": str(render_png) if render_png else None,
            "validation": validation,
        }

    return {"ok": False, "installed": True, "attempts": attempts, "error": last_err}


def generate_sculta_with_local_llama(
    prompt: str,
    *,
    endpoint: str = "http://127.0.0.1:8080/completion",
    gbnf_path: pathlib.Path = DEFAULT_GBNF,
    timeout: float = 30.0,
) -> dict[str, Any]:
    """
    Opt-in helper to draft Sculta-Pipe scripts using a local loopback llama-server
    constrained by sculta_pipe.gbnf. Never called automatically.
    """
    parsed = urllib.parse.urlparse(endpoint)
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError(f"Refusing non-loopback llama-server endpoint: {endpoint}")
    grammar = gbnf_path.read_text(encoding="utf-8") if gbnf_path.is_file() else ""
    payload: dict[str, Any] = {
        "prompt": prompt,
        "n_predict": 512,
        "temperature": 0.25,
        "stop": ["\n\n\n", "```"],
    }
    if grammar:
        payload["grammar"] = grammar
    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _print_presets_table(report: dict[str, Any]) -> None:
    print(f"Manifest: {report.get('manifest')}")
    print(f"{'ID':22s} {'ROLE':10s} {'TRIS':>6s} {'SIZE_KB':>8s} {'SPAN_M (X, Y, Z)':26s} {'WT':>4s} {'STATUS'}")
    print("-" * 96)
    for item in report.get("assets", []):
        if not item.get("ok"):
            print(f"{item.get('id','?'):22s} {item.get('role','?'):10s} {'-':>6s} {'-':>8s} {'-':26s} {'-':>4s} FAIL: {item.get('error')}")
            continue
        sx, sy, sz = item["span_m"]
        wt = "ok" if item.get("watertight_all") else ("-" if item.get("watertight_all") is None else "BAD")
        status = "PASS" if item.get("valid") else "FAIL: " + "; ".join(item.get("errors", []))
        print(
            f"{item['id']:22s} {item['role']:10s} {item['tris']:6d} "
            f"{item['size_bytes']/1024:8.1f} ({sx:.3f}, {sy:.3f}, {sz:.3f})   "
            f"{wt:>4s} {status}"
        )
    if report.get("errors"):
        print("\nErrors:")
        for err in report["errors"]:
            print(f"  - {err}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Liubendou Companion Sculta 3D bridge & GLB validator")
    parser.add_argument("--json", action="store_true", help="Emit structured JSON output")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--status", action="store_true", help="Check optional sculta / sculta-mcp installation")
    mode.add_argument("--validate-presets", action="store_true", help="Validate all preset GLBs listed in manifest.json")
    mode.add_argument("--validate-glb", metavar="PATH", help="Validate a single GLB file")
    mode.add_argument("--build", metavar="SCRIPT", help="Compile a .sculta script into a .glb using external sculta")

    parser.add_argument("--manifest", default=str(DEFAULT_MANIFEST), help="Override preset manifest.json path")
    parser.add_argument("--out", help="Output .glb path (for --build)")
    parser.add_argument("--scene", action="store_true", help="Export all named parts (--scene) for --build")
    parser.add_argument("--unit", help="Explicit Sculta unit override (e.g. mm, m)")
    parser.add_argument("--render", help="Optional preview PNG path for --build")
    parser.add_argument("--max-tris", type=int, help="Optional triangle budget for --validate-glb / --build")
    parser.add_argument("--max-span", type=float, help="Optional max AABB span in meters for --validate-glb / --build")
    parser.add_argument("--max-retries", type=int, default=2, help="Build retry count on failure (default: 2)")
    args = parser.parse_args()

    if args.status:
        res = get_status()
        print(json.dumps(res, ensure_ascii=False, indent=2) if args.json else f"available={res['available']} version={res['version']} sculta={res['sculta_path']} mcp={res['sculta_mcp_path']} gbnf={res['gbnf_present']}")
        return 0

    if args.validate_presets:
        res = validate_presets(pathlib.Path(args.manifest).expanduser().resolve())
        if args.json:
            print(json.dumps(res, ensure_ascii=False, indent=2))
        else:
            _print_presets_table(res)
        return 0 if res.get("ok") else 1

    if args.validate_glb:
        res = validate_single_glb(
            pathlib.Path(args.validate_glb).expanduser().resolve(),
            max_tris=args.max_tris,
            max_span=args.max_span,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2) if args.json else f"valid={res['valid']} tris={res.get('tris')} span_m={res.get('span_m')} errors={res.get('errors')}")
        return 0 if res.get("valid") else 1

    if not args.out:
        parser.error("--build requires --out <out.glb>")
    res = build_sculta(
        pathlib.Path(args.build).expanduser().resolve(),
        pathlib.Path(args.out).expanduser().resolve(),
        scene=args.scene,
        unit=args.unit,
        render_png=pathlib.Path(args.render).expanduser().resolve() if args.render else None,
        max_retries=args.max_retries,
        max_tris=args.max_tris,
        max_span=args.max_span,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0 if res.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
