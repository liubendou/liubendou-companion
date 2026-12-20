#!/usr/bin/env node
/**
 * v0.14.0《破壁与呼吸》前端空间声场 + PWA 破壁穿屏轻量化自测脚本
 * 校验项：
 * 1. spatialAudio.ts 声相/遮挡低通频率映射边界与覆盖优先级（无浏览器依赖）
 * 2. public-web/pager/index.html 所有内联 <script> 语法校验 + 关键协议字段与 DeviceMotion 兜底断言
 * 3. public-web/pager/sw.js 语法校验与缓存版本递增检查
 * 4. src/lib/v14Types.ts 与核心接入点静态契约检查
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

async function loadSpatialAudioModule() {
  try {
    return await import("../src/pet/spatialAudio.ts");
  } catch {
    // 兼容未开启 TypeScript 原生剥离的 Node 版本：使用 TypeScript 编译器转译到内存执行
    const ts = await import("typescript");
    const src = fs.readFileSync(path.join(ROOT, "src/pet/spatialAudio.ts"), "utf8");
    const out = ts.default.transpileModule(src, {
      compilerOptions: {
        module: ts.default.ModuleKind.ESNext,
        target: ts.default.ScriptTarget.ES2022,
      },
    });
    const b64 = Buffer.from(out.outputText, "utf8").toString("base64");
    return await import(`data:text/javascript;base64,${b64}`);
  }
}

async function main() {
  const spatial = await loadSpatialAudioModule();

  // 1. 空间声场低通频率曲线与边界验证
  assert.equal(spatial.computeSpatialFilterFreq(0), 20000, "0.0 遮挡应为 20000Hz 清亮");
  assert.equal(spatial.computeSpatialFilterFreq(-0.5), 20000, "负遮挡应夹紧至 20000Hz");
  assert.equal(spatial.computeSpatialFilterFreq(1), 850, "1.0 遮挡应为 850Hz 闷音");
  assert.equal(spatial.computeSpatialFilterFreq(2.5), 850, "超界遮挡应夹紧至 850Hz");
  assert.equal(spatial.computeSpatialFilterFreq(Number.NaN), 20000, "NaN 遮挡应安全回落 20000Hz");

  const midFreq = spatial.computeSpatialFilterFreq(0.5);
  assert.ok(midFreq > 850 && midFreq < 20000, `0.5 遮挡频率应在区间内，实际 ${midFreq}`);
  assert.ok(Math.abs(midFreq - Math.round(Math.sqrt(20000 * 850))) <= 2, "0.5 遮挡应符合指数平滑曲线");
  assert.ok(
    spatial.computeSpatialFilterFreq(0.25) > midFreq && midFreq > spatial.computeSpatialFilterFreq(0.75),
    "遮挡频率曲线应严格单调递减"
  );

  // 2. 声相边界与覆盖优先级验证
  spatial.resetSpatialAudioState();
  spatial.setSpatialAudioEnabled(true);
  assert.equal(spatial.computePortalEdgePan("right"), 0.92);
  assert.equal(spatial.computePortalEdgePan("left"), -0.92);

  spatial.updateSpatialAudioState({ pan: 1.5, occluded: true, occlusion_ratio: 0.8 });
  assert.equal(spatial.getSpatialAudioState().pan, 0.92, "pan 上界应夹紧至 +0.92");
  assert.equal(spatial.resolveEffectivePan(), 0.92, "未传 explicitPan 应使用实时 pan");
  assert.equal(spatial.resolveEffectivePan(undefined), 0.92, "显式 undefined 应拾取实时 pan");
  assert.equal(spatial.resolveEffectivePan(0), 0, "显式传 0 应严格尊重居中意图，不覆写为实时 pan");
  assert.equal(spatial.resolveEffectivePan(-0.6), -0.6, "显式非零 pan 应覆盖实时值");
  assert.equal(spatial.getEffectiveOcclusionRatio(), 0.8, "遮挡度应保持有效值");

  spatial.updateSpatialAudioState({ pan: -2.4, occluded: true, occlusion_ratio: 0 });
  assert.equal(spatial.getSpatialAudioState().pan, -0.92, "pan 下界应夹紧至 -0.92");
  assert.equal(spatial.getEffectiveOcclusionRatio(), 1, "occluded=true 且 ratio=0 应回退到满遮挡 1");

  spatial.setSpatialAudioEnabled(false);
  assert.equal(spatial.resolveEffectivePan(), 0, "关闭空间声场后默认 pan 应归零");
  assert.equal(spatial.resolveEffectivePan(0.55), 0.55, "关闭空间声场后仍保留显式非零 pan");
  assert.equal(spatial.getEffectiveOcclusionRatio(), 0, "关闭空间声场后遮挡度应归零");

  // 监听器通知测试
  let notified = 0;
  const unsub = spatial.onSpatialAudioChange(() => { notified += 1; });
  spatial.setSpatialAudioEnabled(true);
  spatial.updateSpatialAudioState({ pan: 0.35, occluded: false, occlusion_ratio: 0.1 });
  unsub();
  spatial.updateSpatialAudioState({ pan: 0.2 });
  assert.equal(notified, 2, "订阅器应在退订前精确触发 2 次");

  // 3. public-web/pager/index.html 脚本语法校验 + 协议字段断言
  const pagerHtml = fs.readFileSync(path.join(ROOT, "public-web/pager/index.html"), "utf8");
  const scriptRegex = /<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi;
  let scriptCount = 0;
  let inlineScriptCount = 0;
  let match;
  while ((match = scriptRegex.exec(pagerHtml)) !== null) {
    scriptCount += 1;
    const code = match[1].trim();
    if (!code) continue;
    inlineScriptCount += 1;
    new vm.Script(code, { filename: `public-web/pager/index.html#script-${scriptCount}` });
  }
  assert.ok(inlineScriptCount >= 1, "pager/index.html 应至少包含 1 段内联脚本");

  for (const token of [
    "portal_jump",
    "portal_ack",
    "portal_return",
    "portal-chip-",
    'if (cmdName === "portal_ack")',
    "DeviceMotionEvent",
    "requestPermission",
    "navigator.vibrate",
    'pcEdge === "right" ? "left" : "right"',
    "portalSwipeTrack",
    "reply_note",
    "shake_g",
  ]) {
    assert.ok(pagerHtml.includes(token), `pager/index.html 缺少关键协议/逻辑标记: ${token}`);
  }

  // 4. sw.js 语法校验与缓存版本检查
  const swSrc = fs.readFileSync(path.join(ROOT, "public-web/pager/sw.js"), "utf8");
  new vm.Script(swSrc, { filename: "public-web/pager/sw.js" });
  const cacheMatch = swSrc.match(/CACHE_NAME\s*=\s*"([^"]+)"/);
  assert.ok(cacheMatch && !cacheMatch[1].endsWith("-v3"), `sw.js 缓存版本应已递增，当前: ${cacheMatch?.[1]}`);

  // 5. 核心 TS 接线断言
  const soundFxSrc = fs.readFileSync(path.join(ROOT, "src/pet/soundFx.ts"), "utf8");
  for (const fn of ["playPortalPop", "playPortalBonk", "playFogMist", "playElasticSnap", "setTargetAtTime"]) {
    assert.ok(soundFxSrc.includes(fn), `soundFx.ts 缺少 ${fn}`);
  }
  const voiceSrc = fs.readFileSync(path.join(ROOT, "src/pet/voiceSynth.ts"), "utf8");
  assert.ok(voiceSrc.includes("resolveEffectivePan"), "voiceSynth.ts 应接入 resolveEffectivePan");
  const roamerSrc = fs.readFileSync(path.join(ROOT, "src/components/RoamerOverlay.tsx"), "utf8");
  for (const evt of ["pet-spatial-audio", "portal-transition", "timeout_bonk", "squeeze"]) {
    assert.ok(roamerSrc.includes(evt), `RoamerOverlay.tsx 缺少 ${evt}`);
  }
  const studioSrc = fs.readFileSync(path.join(ROOT, "src/components/StudioApp.tsx"), "utf8");
  for (const cmd of [
    "get_v14_fx_config",
    "set_v14_fx_config",
    "beatRippleEnabled",
    "spatialAudioEnabled",
    "breathFogWin32",
    "setV14Fx(prev)",
    "trigger_breath_fog",
    "cursor_elastic_leash",
    "beat_glass_ripple",
    "trigger_portal_jump",
  ]) {
    assert.ok(studioSrc.includes(cmd), `StudioApp.tsx 缺少 ${cmd}`);
  }

  console.log(
    `[PASS] test_v14_web: spatialAudio ok (mid=${midFreq}Hz), pager scripts syntax ok (${inlineScriptCount} inline), sw=${cacheMatch[1]}, wiring checks ok`
  );
}

main().catch((err) => {
  console.error("[FAIL] test_v14_web:", err);
  process.exit(1);
});
