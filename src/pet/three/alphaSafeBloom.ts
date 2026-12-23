import * as THREE from "three";
import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from "postprocessing";

/**
 * 透明置顶窗 Premultiplied Alpha 柔焦 Bloom 末端保护 Pass。
 *
 * 根治 WebGL 透明画布 + BloomEffect + AgX 在 Chromium / WebView2 下的黑框、灰边与光晕截断：
 * 1. 关闭 EffectPass 的自动 ENCODE_OUTPUT，在 sRGB 输出空间内统一完成编码；
 * 2. 根据柔焦光晕亮部能量抬高 outAlpha = clamp(max(sceneAlpha, glowEnergy * gain), 0, 1)；
 * 3. 严格钳制 outRgb = min(srgb, vec3(outAlpha))，保证最终输出像素恒满足
 *    0 <= R, G, B <= A <= 1，并清除亚像素脏底噪。
 */
const PREMUL_ALPHA_SAFE_FRAGMENT = /* glsl */ `
uniform float uGlowAlphaGain;

vec3 lbdLinearToSrgb(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  vec3 lo = cl * 12.92;
  vec3 hi = 1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), cl));
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 srgb = lbdLinearToSrgb(inputColor.rgb);
  float sceneAlpha = clamp(inputColor.a, 0.0, 1.0);
  float glowLuma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
  float glowPeak = max(srgb.r, max(srgb.g, srgb.b));
  float glowEnergy = max(glowLuma, glowPeak * 0.88);
  float outAlpha = clamp(max(sceneAlpha, glowEnergy * uGlowAlphaGain), 0.0, 1.0);

  if (outAlpha < 0.0035) {
    outputColor = vec4(0.0);
    return;
  }

  vec3 outRgb = min(srgb, vec3(outAlpha));
  outputColor = vec4(outRgb, outAlpha);
}
`;

export class PremultiplyAlphaSafeEffect extends Effect {
  constructor(glowAlphaGain = 0.95) {
    super("PremultiplyAlphaSafeEffect", PREMUL_ALPHA_SAFE_FRAGMENT, {
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, THREE.Uniform<number>>([
        ["uGlowAlphaGain", new THREE.Uniform(glowAlphaGain)],
      ]),
    });
  }

  setGlowAlphaGain(gain: number): void {
    const u = this.uniforms.get("uGlowAlphaGain");
    if (u) u.value = Math.max(0, gain);
  }
}

export interface AlphaSafeBloomPipeline {
  readonly composer: EffectComposer;
  readonly bloomEffect: BloomEffect;
  readonly toneMappingEffect: ToneMappingEffect;
  readonly premulSafeEffect: PremultiplyAlphaSafeEffect;
  setSize(width: number, height: number, pixelRatio: number): void;
  setGlowAlphaGain(gain: number): void;
  setBloomIntensity(intensity: number): void;
  render(deltaTime?: number): void;
  dispose(): void;
}

export function createAlphaSafeBloomPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  glowAlphaGain = 0.95,
): AlphaSafeBloomPipeline {
  // 开启 Composer 时必须显式关闭 renderer 自带 ToneMapping，避免二次压缩变灰
  renderer.toneMapping = THREE.NoToneMapping;

  const composer = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: 0,
  });

  const renderPass = new RenderPass(scene, camera);
  renderPass.clear = true;
  renderPass.clearPass.setClearFlags(true, true, true);
  renderPass.clearPass.overrideClearColor = new THREE.Color(0x000000);
  renderPass.clearPass.overrideClearAlpha = 0;

  const bloomEffect = new BloomEffect({
    mipmapBlur: true,
    luminanceThreshold: 1.38,
    luminanceSmoothing: 0.32,
    intensity: 0.24,
    radius: 0.52,
    levels: 5,
  });

  const toneMappingEffect = new ToneMappingEffect({
    mode: ToneMappingMode.AGX,
  });

  const premulSafeEffect = new PremultiplyAlphaSafeEffect(glowAlphaGain);

  const effectPass = new EffectPass(camera, bloomEffect, toneMappingEffect, premulSafeEffect);

  composer.addPass(renderPass);
  composer.addPass(effectPass);

  // 由 PremultiplyAlphaSafeEffect 在 sRGB 空间完成编码与 premultiplied clamp，
  // 禁用 EffectPass 的后置 ENCODE_OUTPUT 与抖动，防止 sRGB > Alpha 引发边缘光环失真。
  effectPass.encodeOutput = false;
  effectPass.dithering = false;

  return {
    composer,
    bloomEffect,
    toneMappingEffect,
    premulSafeEffect,
    setSize(width: number, height: number, pixelRatio: number): void {
      const safeW = Math.max(1, Math.floor(width));
      const safeH = Math.max(1, Math.floor(height));
      renderer.setPixelRatio(pixelRatio);
      composer.setSize(safeW, safeH, false);
    },
    setGlowAlphaGain(gain: number): void {
      premulSafeEffect.setGlowAlphaGain(gain);
    },
    setBloomIntensity(intensity: number): void {
      bloomEffect.intensity = Math.max(0, Math.min(1.5, intensity));
    },
    render(deltaTime?: number): void {
      composer.render(deltaTime);
    },
    dispose(): void {
      composer.dispose();
      bloomEffect.dispose();
      toneMappingEffect.dispose();
      premulSafeEffect.dispose();
    },
  };
}
