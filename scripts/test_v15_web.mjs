#!/usr/bin/env node
/**
 * v0.15.0《活镜与撕页》前端防回归自测脚本
 * 校验项：
 * 1. src/lib/v15Types.ts 接口与关键字段完整性
 * 2. src/pet/soundFx.ts 新增 3 个程序化物理拟音导出/方法名
 * 3. src/components/StickyNoteOverlay.tsx 手撕卷角交互、0.52 阈值、playPaperTear 与 tear_sticky_note 接线
 * 4. src/components/StudioApp.tsx set_v15_config 扁平 camelCase 传参与 setV15Cfg(prev) 失败回滚及 4 个控制按钮
 * 5. src/App.tsx dwm-mirror-event 与 close-rescue-event 事件订阅
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function assertContains(src, fileLabel, tokens) {
  for (const tok of tokens) {
    assert.ok(src.includes(tok), `${fileLabel} 缺少关键契约/标记: ${tok}`);
  }
}

function main() {
  const typesSrc = fs.readFileSync(path.join(ROOT, "src/lib/v15Types.ts"), "utf8");
  assertContains(typesSrc, "v15Types.ts", [
    "V15Config",
    "dwm_mirror_enabled",
    "dream_capsule_enabled",
    "close_rescue_enabled",
    "DwmMirrorStatus",
    "source_title",
    "remaining_ms",
    "blocked_reason",
    "DwmMirrorEvent",
    "CloseRescueEvent",
    "window_title",
    "AmbientPaletteInfo",
    "vision_rgb",
    "dwm_accent",
    "night_fallback",
    "DreamCapsuleMeta",
    "is_capsule",
    "dawn_stamp",
    "palette_source",
    "whisper_hint",
  ]);

  const soundSrc = fs.readFileSync(path.join(ROOT, "src/pet/soundFx.ts"), "utf8");
  assertContains(soundSrc, "soundFx.ts", [
    "playPaperTear(",
    "playMirrorSnap(",
    "playCloseRescueChime(",
  ]);

  const noteSrc = fs.readFileSync(path.join(ROOT, "src/components/StickyNoteOverlay.tsx"), "utf8");
  assertContains(noteSrc, "StickyNoteOverlay.tsx", [
    "is_capsule",
    "tearProgress",
    "0.52",
    "playPaperTear",
    "tear_sticky_note",
    "dawn_stamp",
    "whisper_hint",
    "轻撕一角",
    "收进记忆",
  ]);

  const studioSrc = fs.readFileSync(path.join(ROOT, "src/components/StudioApp.tsx"), "utf8");
  assertContains(studioSrc, "StudioApp.tsx", [
    "get_v15_config",
    "set_v15_config",
    "dwmMirrorEnabled",
    "dreamCapsuleEnabled",
    "closeRescueEnabled",
    "setV15Cfg(prev)",
    "get_dwm_mirror_status",
    "get_ambient_palette",
    "trigger_dwm_mirror",
    "stop_dwm_mirror",
    "trigger_dream_capsule",
    "trigger_close_rescue_demo",
    "dwm-mirror-event",
    "视觉色温",
    "系统强调色",
    "深夜星夜",
  ]);

  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.tsx"), "utf8");
  assertContains(appSrc, "App.tsx", [
    "dwm-mirror-event",
    "close-rescue-event",
    "playMirrorSnap",
    "playCloseRescueChime",
    "Ctrl+S",
  ]);

  console.log("[PASS] test_v15_web: types, soundFx, StickyNoteOverlay tear-peel, StudioApp flat IPC & rollback, App events all ok");
}

main();
