import * as THREE from "three";
import type { MoodKey } from "../types";

interface MoodLightPreset {
  keyColor: number;
  keyIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fillColor: number;
  fillIntensity: number;
  rimColor: number;
  rimIntensity: number;
  sssColor: number;
  shadowTint: number;
  blushOpacity: number;
  blushTint: number;
  particleColor: number;
  /** 0=星芒, 1=暖金粉尘, 2=爱心, 3=Zzz */
  particleShape: number;
  particleSpeed: number;
  heartbeatRim: number;
}

const MOOD_PRESETS: Record<MoodKey, MoodLightPreset> = {
  happy: {
    keyColor: 0xfff4e0,
    keyIntensity: 1.88,
    hemiSky: 0xfff0e6,
    hemiGround: 0xf7cbb4,
    hemiIntensity: 0.74,
    fillColor: 0xdcebff,
    fillIntensity: 0.56,
    rimColor: 0xffdfb0,
    rimIntensity: 1.28,
    sssColor: 0xffbfa4,
    shadowTint: 0x7e92be,
    blushOpacity: 0.88,
    blushTint: 0xff85a4,
    particleColor: 0xffe096,
    particleShape: 0,
    particleSpeed: 0.11,
    heartbeatRim: 0.0,
  },
  tsundere: {
    keyColor: 0xfff1e6,
    keyIntensity: 1.74,
    hemiSky: 0xf8e2ef,
    hemiGround: 0xf5c5b8,
    hemiIntensity: 0.70,
    fillColor: 0xd9e2ff,
    fillIntensity: 0.56,
    rimColor: 0xffb2cb,
    rimIntensity: 1.38,
    sssColor: 0xffb3c1,
    shadowTint: 0x897eb8,
    blushOpacity: 0.72,
    blushTint: 0xff82a3,
    particleColor: 0xffb8d1,
    particleShape: 1,
    particleSpeed: 0.08,
    heartbeatRim: 0.05,
  },
  yandere: {
    // 暗黑童话樱桃绯红 + 紫罗兰月光 + 心跳呼吸轮廓光
    keyColor: 0xffc4d6,
    keyIntensity: 1.56,
    hemiSky: 0x8f7bc2,
    hemiGround: 0x501b30,
    hemiIntensity: 0.64,
    fillColor: 0x9b80e5,
    fillIntensity: 0.62,
    rimColor: 0xff3569,
    rimIntensity: 1.98,
    sssColor: 0xff5c85,
    shadowTint: 0x4f3568,
    blushOpacity: 0.78,
    blushTint: 0xff4d79,
    particleColor: 0xff4f7c,
    particleShape: 2,
    particleSpeed: 0.095,
    heartbeatRim: 1.0,
  },
  shy: {
    keyColor: 0xffefe9,
    keyIntensity: 1.76,
    hemiSky: 0xfce1ec,
    hemiGround: 0xf5c7bc,
    hemiIntensity: 0.72,
    fillColor: 0xf5d6ea,
    fillIntensity: 0.56,
    rimColor: 0xffbcd1,
    rimIntensity: 1.42,
    sssColor: 0xff9eb8,
    shadowTint: 0x9a82b0,
    blushOpacity: 0.90,
    blushTint: 0xff6e97,
    particleColor: 0xff9bb9,
    particleShape: 2,
    particleSpeed: 0.075,
    heartbeatRim: 0.18,
  },
  pout: {
    keyColor: 0xeaefff,
    keyIntensity: 1.60,
    hemiSky: 0xd0d9ff,
    hemiGround: 0xcabed0,
    hemiIntensity: 0.68,
    fillColor: 0xc0cdff,
    fillIntensity: 0.60,
    rimColor: 0xb19eff,
    rimIntensity: 1.32,
    sssColor: 0xcfbaff,
    shadowTint: 0x6f79ae,
    blushOpacity: 0.52,
    blushTint: 0xd98ab8,
    particleColor: 0xc9bfff,
    particleShape: 1,
    particleSpeed: 0.055,
    heartbeatRim: 0.0,
  },
  sleepy: {
    keyColor: 0xffdfbb,
    keyIntensity: 1.30,
    hemiSky: 0xadb9e8,
    hemiGround: 0xa89088,
    hemiIntensity: 0.60,
    fillColor: 0x9eb2e4,
    fillIntensity: 0.48,
    rimColor: 0xffd29a,
    rimIntensity: 1.18,
    sssColor: 0xffcca3,
    shadowTint: 0x5d6d9e,
    blushOpacity: 0.44,
    blushTint: 0xff9bb0,
    particleColor: 0xdce4ff,
    particleShape: 3,
    particleSpeed: 0.06,
    heartbeatRim: 0.0,
  },
};

function getDiurnalTint(): { keyMul: THREE.Color; hemiMul: THREE.Color; rimBoost: number } {
  const hour = new Date().getHours();
  if (hour >= 6 && hour < 10) {
    return { keyMul: new THREE.Color(1.0, 0.96, 0.92), hemiMul: new THREE.Color(1.0, 0.97, 0.95), rimBoost: 1.04 };
  }
  if (hour >= 10 && hour < 17) {
    return { keyMul: new THREE.Color(1.0, 1.0, 1.0), hemiMul: new THREE.Color(1.0, 1.0, 1.0), rimBoost: 1.0 };
  }
  if (hour >= 17 && hour < 21) {
    return { keyMul: new THREE.Color(1.0, 0.91, 0.82), hemiMul: new THREE.Color(1.0, 0.9, 0.88), rimBoost: 1.1 };
  }
  return { keyMul: new THREE.Color(0.95, 0.93, 1.0), hemiMul: new THREE.Color(0.86, 0.88, 1.0), rimBoost: 1.14 };
}

function createContactShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0.0, "rgba(255, 255, 255, 0.52)");
  grad.addColorStop(0.45, "rgba(255, 255, 255, 0.24)");
  grad.addColorStop(0.78, "rgba(255, 255, 255, 0.06)");
  grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 单张 128×128 四宫格程序化精绘萌系微粒图集（零外部图片资源）：
 * 左上(0): 四角小星星 | 右上(1): 暖金粉尘光斑 | 左下(2): 软萌小爱心 | 右下(3): 软绵绵 Zzz
 */
function createParticleAtlasTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const cell = 64;
  const canvas = document.createElement("canvas");
  canvas.width = cell * 2;
  canvas.height = cell * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Q0: 四角小星星（x: 0..64, y: 0..64 -> UV y 翻转为 0.5..1.0）
  {
    const cx = cell * 0.5;
    const cy = cell * 0.5;
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 28);
    glow.addColorStop(0, "rgba(255,255,255,0.95)");
    glow.addColorStop(0.45, "rgba(255,255,255,0.35)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    const r = 22;
    ctx.moveTo(cx, cy - r);
    ctx.quadraticCurveTo(cx + 3, cy - 3, cx + r, cy);
    ctx.quadraticCurveTo(cx + 3, cy + 3, cx, cy + r);
    ctx.quadraticCurveTo(cx - 3, cy + 3, cx - r, cy);
    ctx.quadraticCurveTo(cx - 3, cy - 3, cx, cy - r);
    ctx.fill();
  }

  // Q1: 柔和散景粉尘光斑
  {
    const cx = cell * 1.5;
    const cy = cell * 0.5;
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, 24);
    g.addColorStop(0, "rgba(255,255,255,1.0)");
    g.addColorStop(0.38, "rgba(255,255,255,0.68)");
    g.addColorStop(0.75, "rgba(255,255,255,0.18)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();
  }

  // Q2: 软萌小爱心
  {
    const cx = cell * 0.5;
    const cy = cell * 1.5 + 3;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(cx, cy + 16);
    ctx.bezierCurveTo(cx - 26, cy - 2, cx - 22, cy - 24, cx, cy - 10);
    ctx.bezierCurveTo(cx + 22, cy - 24, cx + 26, cy - 2, cx, cy + 16);
    ctx.closePath();
    ctx.fill();
  }

  // Q3: 软绵绵 Zzz
  {
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 38px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Z", cell * 1.46, cell * 1.52);
    ctx.font = "800 20px sans-serif";
    ctx.fillText("z", cell * 1.72, cell * 1.32);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}

const PARTICLE_VERT = /* glsl */ `
attribute float aSeed;
attribute float aScale;
uniform float uTime;
uniform float uSpeed;
uniform float uPixelRatio;
varying float vAlpha;
varying float vSeed;

void main() {
  vSeed = aSeed;
  vec3 pos = position;
  float phase = fract(aSeed + uTime * uSpeed);
  // 从底座周围轻轻飘起并做温柔正弦摇曳
  pos.y = -0.02 + phase * 0.42;
  pos.x += sin(uTime * 1.15 + aSeed * 18.84) * 0.028;
  pos.z += cos(uTime * 0.92 + aSeed * 15.7) * 0.024;

  vAlpha = sin(phase * 3.14159265);
  vAlpha *= vAlpha;

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  float sizePx = aScale * (11.0 + 7.0 * sin(aSeed * 31.4)) * uPixelRatio;
  gl_PointSize = clamp(sizePx * (0.68 / max(0.25, -mvPosition.z)), 2.0, 26.0);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const PARTICLE_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uColor;
uniform float uShapeIndex;
uniform float uIntensity;
varying float vAlpha;
varying float vSeed;

void main() {
  vec2 p = gl_PointCoord;
  float col = mod(uShapeIndex, 2.0);
  float row = floor(uShapeIndex / 2.0);
  // Canvas flipY=true 下 row=0 对应纹理上半部分(v: 0.5..1.0)
  vec2 cellUv = vec2(p.x * 0.5 + col * 0.5, (1.0 - p.y) * 0.5 + (1.0 - row) * 0.5);
  vec4 sprite = texture2D(uAtlas, cellUv);
  float a = sprite.a * vAlpha * uIntensity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor * sprite.rgb, a);
}
`;

export interface MoodLightingUpdateResult {
  blushOpacity: number;
  blushTintHex: number;
  sssColorHex: number;
  rimColorHex: number;
  sssStrength: number;
  rimStrength: number;
}

export class MoodLightingRig {
  readonly group = new THREE.Group();
  readonly keyLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly fillLight: THREE.DirectionalLight;
  readonly rimLight: THREE.DirectionalLight;
  readonly contactShadow: THREE.Mesh;

  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly shadowTex: THREE.CanvasTexture | null;
  private readonly particleAtlas: THREE.CanvasTexture | null;
  private readonly maxParticles = 72;
  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.ShaderMaterial;
  private readonly particles: THREE.Points;

  private targetMood: MoodKey = "tsundere";
  private audioRipple = 0;
  private audioAccentColor = new THREE.Color(0xffffff);
  private currentKeyColor = new THREE.Color(MOOD_PRESETS.tsundere.keyColor);
  private currentHemiSky = new THREE.Color(MOOD_PRESETS.tsundere.hemiSky);
  private currentHemiGround = new THREE.Color(MOOD_PRESETS.tsundere.hemiGround);
  private currentFillColor = new THREE.Color(MOOD_PRESETS.tsundere.fillColor);
  private currentRimColor = new THREE.Color(MOOD_PRESETS.tsundere.rimColor);
  private currentShadowTint = new THREE.Color(MOOD_PRESETS.tsundere.shadowTint);
  private currentParticleColor = new THREE.Color(MOOD_PRESETS.tsundere.particleColor);
  private currentSssColor = new THREE.Color(MOOD_PRESETS.tsundere.sssColor);
  private currentBlushTint = new THREE.Color(MOOD_PRESETS.tsundere.blushTint);
  private currentBlushOpacity = MOOD_PRESETS.tsundere.blushOpacity;
  private currentHeartbeat = 0;
  private diurnalRefreshAt = -1;
  private diurnal = getDiurnalTint();

  constructor() {
    this.group.name = "mood_lighting_rig";

    // 主光：暖奶油柔光，唯一投影灯
    this.keyLight = new THREE.DirectionalLight(MOOD_PRESETS.tsundere.keyColor, MOOD_PRESETS.tsundere.keyIntensity);
    this.keyLight.position.set(-0.62, 0.95, 0.78);
    this.keyLight.castShadow = false;
    this.keyLight.shadow.bias = -0.0008;
    this.keyLight.shadow.normalBias = 0.012;
    this.keyLight.shadow.radius = 3.2;
    const sc = this.keyLight.shadow.camera;
    sc.near = 0.2;
    sc.far = 2.6;
    sc.left = -0.36;
    sc.right = 0.36;
    sc.top = 0.42;
    sc.bottom = -0.26;
    this.group.add(this.keyLight);

    // 清透环境半球光（马卡龙天空 + 暖桃反光）
    this.hemiLight = new THREE.HemisphereLight(
      MOOD_PRESETS.tsundere.hemiSky,
      MOOD_PRESETS.tsundere.hemiGround,
      MOOD_PRESETS.tsundere.hemiIntensity,
    );
    this.group.add(this.hemiLight);

    // 侧前辅光（无阴影，拉开体积层次）
    this.fillLight = new THREE.DirectionalLight(MOOD_PRESETS.tsundere.fillColor, MOOD_PRESETS.tsundere.fillIntensity);
    this.fillLight.position.set(0.82, 0.38, 0.56);
    this.group.add(this.fillLight);

    // 轮廓逆光（点亮耳朵与头顶绒边）
    this.rimLight = new THREE.DirectionalLight(MOOD_PRESETS.tsundere.rimColor, MOOD_PRESETS.tsundere.rimIntensity);
    this.rimLight.position.set(0.28, 0.68, -0.82);
    this.group.add(this.rimLight);

    // 软马卡龙粉蓝接触阴影圆片（永不发黑死灰）
    this.shadowTex = createContactShadowTexture();
    this.shadowMat = new THREE.MeshBasicMaterial({
      color: MOOD_PRESETS.tsundere.shadowTint,
      map: this.shadowTex ?? undefined,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const shadowGeo = new THREE.PlaneGeometry(0.32, 0.32);
    this.contactShadow = new THREE.Mesh(shadowGeo, this.shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(0, -0.002, 0);
    this.contactShadow.renderOrder = -2;
    this.group.add(this.contactShadow);

    // 萌系漂浮微粒（单 DrawCall 四宫格图集）
    this.particleAtlas = createParticleAtlasTexture();
    this.particleGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(this.maxParticles * 3);
    const seeds = new Float32Array(this.maxParticles);
    const scales = new Float32Array(this.maxParticles);
    let rng = 0x19a35b;
    const rand = () => {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return rng / 0xffffffff;
    };
    for (let i = 0; i < this.maxParticles; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = 0.1 + rand() * 0.14;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = rand() * 0.35;
      positions[i * 3 + 2] = Math.sin(angle) * radius * 0.8;
      seeds[i] = rand();
      scales[i] = 0.72 + rand() * 0.75;
    }
    this.particleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.particleGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    this.particleGeo.setAttribute("aScale", new THREE.BufferAttribute(scales, 1));
    this.particleGeo.setDrawRange(0, 28);

    this.particleMat = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: this.particleAtlas },
        uTime: { value: 0 },
        uSpeed: { value: MOOD_PRESETS.tsundere.particleSpeed },
        uColor: { value: this.currentParticleColor },
        uShapeIndex: { value: MOOD_PRESETS.tsundere.particleShape },
        uIntensity: { value: 0.72 },
        uPixelRatio: { value: 1.0 },
      },
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.particles = new THREE.Points(this.particleGeo, this.particleMat);
    this.particles.frustumCulled = false;
    this.particles.renderOrder = 4;
    this.group.add(this.particles);
  }

  setMood(mood: MoodKey): void {
    this.targetMood = MOOD_PRESETS[mood] ? mood : "tsundere";
  }

  setQuality(shadowMapSize: number, particleCount: number, pixelRatio: number): void {
    if (shadowMapSize > 0) {
      this.keyLight.castShadow = true;
      if (this.keyLight.shadow.mapSize.x !== shadowMapSize) {
        this.keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
        this.keyLight.shadow.map?.dispose();
        this.keyLight.shadow.map = null;
      }
    } else {
      this.keyLight.castShadow = false;
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }

    const clampedCount = Math.max(0, Math.min(this.maxParticles, particleCount));
    this.particles.visible = clampedCount > 0;
    this.particleGeo.setDrawRange(0, clampedCount);
    this.particleMat.uniforms.uPixelRatio.value = Math.max(1, pixelRatio);
  }

  applyAudioPulse(peak: number, beat: boolean, accent?: string): void {
    const bump = Math.max(0, Math.min(1, peak)) * (beat ? 0.65 : 0.25);
    this.audioRipple = Math.min(1.0, Math.max(this.audioRipple, bump));
    if (accent) {
      try {
        this.audioAccentColor.set(accent);
      } catch {
        // 忽略非法颜色字符串
      }
    }
  }

  setContactShadowY(y: number, scale = 1.0): void {
    this.contactShadow.position.y = y;
    this.contactShadow.scale.setScalar(scale);
  }

  update(timeSec: number, dt: number, heartRate: number): MoodLightingUpdateResult {
    if (this.diurnalRefreshAt < 0 || timeSec - this.diurnalRefreshAt > 60) {
      this.diurnal = getDiurnalTint();
      this.diurnalRefreshAt = timeSec;
    }

    const preset = MOOD_PRESETS[this.targetMood];
    // 0.8–1.5s 指数阻尼平滑过渡
    const k = 1 - Math.exp(-Math.min(0.25, Math.max(0.001, dt)) * 2.4);

    const tmp = new THREE.Color();
    this.currentKeyColor.lerp(tmp.setHex(preset.keyColor).multiply(this.diurnal.keyMul), k);
    this.currentHemiSky.lerp(tmp.setHex(preset.hemiSky).multiply(this.diurnal.hemiMul), k);
    this.currentHemiGround.lerp(tmp.setHex(preset.hemiGround), k);
    this.currentFillColor.lerp(tmp.setHex(preset.fillColor), k);
    this.currentRimColor.lerp(tmp.setHex(preset.rimColor), k);
    this.currentShadowTint.lerp(tmp.setHex(preset.shadowTint), k);
    this.currentParticleColor.lerp(tmp.setHex(preset.particleColor), k);
    this.currentSssColor.lerp(tmp.setHex(preset.sssColor), k);
    this.currentBlushTint.lerp(tmp.setHex(preset.blushTint), k);
    this.currentBlushOpacity += (preset.blushOpacity - this.currentBlushOpacity) * k;
    this.currentHeartbeat += (preset.heartbeatRim - this.currentHeartbeat) * k;

    this.audioRipple *= Math.exp(-dt * 5.2);

    const bpmHz = Math.max(0.85, Math.min(2.6, heartRate / 60));
    const beatWave = Math.pow(Math.max(0, Math.sin(timeSec * bpmHz * Math.PI * 2)), 4.0);
    const heartbeatPulse = this.currentHeartbeat * beatWave * 0.65;

    this.keyLight.color.copy(this.currentKeyColor);
    this.keyLight.intensity += (preset.keyIntensity + this.audioRipple * 0.28 - this.keyLight.intensity) * k;

    this.hemiLight.color.copy(this.currentHemiSky);
    this.hemiLight.groundColor.copy(this.currentHemiGround);
    this.hemiLight.intensity += (preset.hemiIntensity - this.hemiLight.intensity) * k;

    this.fillLight.color.copy(this.currentFillColor);
    this.fillLight.intensity += (preset.fillIntensity - this.fillLight.intensity) * k;

    this.rimLight.color.copy(this.currentRimColor);
    if (this.audioRipple > 0.08) {
      this.rimLight.color.lerp(this.audioAccentColor, this.audioRipple * 0.35);
    }
    this.rimLight.intensity =
      (preset.rimIntensity * this.diurnal.rimBoost) + heartbeatPulse + this.audioRipple * 0.45;

    this.shadowMat.color.copy(this.currentShadowTint);

    this.particleMat.uniforms.uTime.value = timeSec;
    this.particleMat.uniforms.uSpeed.value = preset.particleSpeed;
    this.particleMat.uniforms.uColor.value.copy(this.currentParticleColor);
    this.particleMat.uniforms.uShapeIndex.value = preset.particleShape;
    this.particleMat.uniforms.uIntensity.value = 0.68 + this.audioRipple * 0.28;

    return {
      blushOpacity: this.currentBlushOpacity,
      blushTintHex: this.currentBlushTint.getHex(),
      sssColorHex: this.currentSssColor.getHex(),
      rimColorHex: this.currentRimColor.getHex(),
      sssStrength: 0.52 + this.currentHeartbeat * 0.2,
      rimStrength: 0.5 + heartbeatPulse * 0.36 + this.audioRipple * 0.16,
    };
  }

  dispose(): void {
    this.keyLight.shadow.map?.dispose();
    this.contactShadow.geometry.dispose();
    this.shadowMat.dispose();
    this.shadowTex?.dispose();
    this.particleGeo.dispose();
    this.particleMat.dispose();
    this.particleAtlas?.dispose();
  }
}
