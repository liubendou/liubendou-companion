import {
  ACCESSORY_LIST,
  PENDANT_LIST,
  drawAccessoryOverlay,
  drawCollarPendant,
  getInterpolatedHeadAnchor,
  type AccessoryId,
  type PendantId,
} from "./accessories";
import { PetSoundEngine } from "./soundFx";
import type { HormoneSnapshot, MoodKey, PetHitArea, PetRenderer, PetVisualState } from "./types";

export interface MaltesePetOptions {
  /** 静态素材基础目录，默认 "./pets/maltese" */
  assetBasePath?: string;
  /** 舞台宽高（px），默认自适应容器（建议 176~240） */
  stageSize?: number;
  /** 是否显示悬停时浮现的微玩具条（抛球 / 换头饰 / 静音） */
  showHoverControls?: boolean;
  /** 是否允许在 Tauri 环境下按住宠物本体直接拖拽窗口 */
  enableTauriDrag?: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  kind: "heart" | "sparkle" | "zzz" | "yandere_heart" | "ice" | "paw";
  color: string;
  rotation: number;
  vRot: number;
}

interface TennisBall {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  bounces: number;
  caught: boolean;
  holdTimer: number;
}

interface AudioRing {
  radius: number;
  alpha: number;
  color: string;
}

interface FrostDroplet {
  x: number;
  y: number;
  vy: number;
  r: number;
  alpha: number;
  trail: number;
}

interface SkinManifest {
  moods?: Partial<Record<MoodKey, { file?: string; badge?: string }>>;
}

const MOOD_META: Record<
  MoodKey,
  { badge: string; aura: string; borderColor: string }
> = {
  tsundere: { badge: "傲娇抱爪", aura: "rgba(255, 118, 168, 0.28)", borderColor: "rgba(255, 118, 168, 0.55)" },
  yandere: { badge: "红丝带锁死", aura: "rgba(255, 23, 68, 0.48)", borderColor: "rgba(255, 36, 84, 0.85)" },
  shy: { badge: "捂脸破防", aura: "rgba(255, 148, 190, 0.42)", borderColor: "rgba(255, 148, 190, 0.65)" },
  pout: { badge: "背身冷战", aura: "rgba(155, 132, 255, 0.30)", borderColor: "rgba(167, 139, 250, 0.58)" },
  happy: { badge: "招手贴贴", aura: "rgba(255, 186, 120, 0.36)", borderColor: "rgba(255, 179, 102, 0.65)" },
  sleepy: { badge: "棉花糖打盹", aura: "rgba(128, 152, 255, 0.28)", borderColor: "rgba(138, 162, 255, 0.52)" },
};

const ALL_MOODS: MoodKey[] = ["tsundere", "yandere", "shy", "pout", "happy", "sleepy"];

const DEFAULT_HORMONES: HormoneSnapshot = {
  dopamine: 42,
  oxytocin: 66,
  serotonin: 42,
  cortisol: 38,
  adrenaline: 60,
  endorphin: 35,
  melatonin: 20,
  intimacy: 30,
  mood: "tsundere",
  streak_coax: 0,
  cold_war_lock: 0,
};

/**
 * 「戏精雪球小马 · 马尔济斯」2.5D 生理活体 + 少年半幻化渲染器（v0.11 方向 A）
 *
 * 零 LLM Token 消耗的活体表现力升级：
 * 1. 14 层水平切片 2.5D 视差网格形变：头耳随鼠标 2.5D 转向与顺毛起伏、胸腔与实时 BPM 锁相呼吸起伏、双爪稳固扎地
 * 2. 高心率 / 破防 / 深夜「少年半幻化守护剪影」：BPM>=112、病娇/害羞破防或深夜脆弱时，背后浮现半透明暗金绯红少年轮廓与护腕虚影，弥合小狗形态与少年台词
 * 3. 多巴胺蓬松摇尾 + 催产素脸颊绯红 + 皮质醇绯红瞳光脉动
 * 4. 零 shadowBlur 高性能离屏光晕 + 窗口隐藏自动休眠（0% 后台 GPU）+ 动态姿态命中检测 + 双耳空间声像
 */
export class MaltesePetRenderer implements PetRenderer {
  readonly id = "maltese-yandere-pet";
  readonly name = "戏精雪球小马 · 马尔济斯";

  private readonly assetBasePath: string;
  private readonly showHoverControls: boolean;
  private readonly enableTauriDrag: boolean;
  private readonly stageSizeOverride?: number;

  private container: HTMLElement | null = null;
  private rootEl: HTMLElement | null = null;
  private stageEl: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private badgeEl: HTMLElement | null = null;
  private toastEl: HTMLElement | null = null;
  private coldWarEl: HTMLElement | null = null;
  private typingEl: HTMLElement | null = null;
  private muteBtnEl: HTMLButtonElement | null = null;
  private accBtnEl: HTMLButtonElement | null = null;

  private touchHandler: ((part: PetHitArea) => void) | null = null;
  private sound = PetSoundEngine.shared();
  private sprites = new Map<MoodKey, HTMLImageElement>();
  private loadedFlags = new Set<MoodKey>();

  // 情绪、生理心率与过渡状态
  private currentMood: MoodKey = "tsundere";
  private prevMood: MoodKey = "tsundere";
  private moodBlend = 1.0;
  private hormones: HormoneSnapshot = { ...DEFAULT_HORMONES };
  private heartRate = 82;
  private activeBuff: string | null = null;
  private isTyping = false;
  private accessory: AccessoryId = "none";
  private pendant: PendantId = "none";
  private coldWarLockOverride: number | null = null;
  private cortisolOverride: number | null = null;
  private beatAccent: string | null = null;
  private frostEnabled = true;
  private stageW = 186;
  private stageH = 186;

  // 2-DOF 阻尼摆物理状态（头饰 & 项圈垂坠挂件）
  private accAngle = 0;
  private accAngularVel = 0;
  private pendantAngle = 0;
  private pendantAngularVel = 0;
  private prevOffsetVelX = 0;
  private prevTiltDeg = 0;

  // 全域音频节拍律动与脚底脉冲音环
  private audioPeak = 0;
  private audioBeatEnergy = 0;
  private audioPulseAt = 0;
  private audioRings: AudioRing[] = [];
  private lateNightSpikeUntil = 0;

  // 128×128 离屏薄霜擦拭与 ≤24 颗冷凝滑落水滴
  private frostCanvas: HTMLCanvasElement | null = null;
  private frostCtx: CanvasRenderingContext2D | null = null;
  private frostAlpha = 0;
  private frostBuildCooldown = 0;
  private frostCoaxReduce = 0;
  private frostDroplets: FrostDroplet[] = [];
  private frostIsCold = false;
  private lastWipeX = -1;
  private lastWipeY = -1;
  private lastWipeHoleX = 0;
  private lastWipeHoleY = 0;
  private lastWipeHoleAt = 0;
  private lastBreathAt = 0;
  private breathStampToggle = false;

  // 2.5D 视差、少年半幻化透明度与弹簧物理
  private gazeX = 0;
  private gazeY = 0;
  private targetGazeX = 0;
  private targetGazeY = 0;
  private phantomAlpha = 0;
  private earWave = 0;

  private scaleX = 1;
  private scaleY = 1;
  private velScaleX = 0;
  private velScaleY = 0;
  private offsetX = 0;
  private velX = 0;
  private hopY = 0;
  private velHopY = 0;
  private tiltDeg = 0;
  private targetTiltDeg = 0;
  private rubOffsetX = 0;

  // 鼠标追踪 & 真·往返顺毛手势识别
  private pointerScreenX = 0;
  private pointerScreenY = 0;
  private pointerInside = false;
  private pointerDown = false;
  private pointerDownPart: "head" | "cheek" = "head";
  private pointerDownX = 0;
  private pointerDownY = 0;
  private dragStarted = false;
  private lastRubX = 0;
  private lastRubSign = 0;
  private rubReversals = 0;
  private rubDistance = 0;
  private lastRubSparkAt = 0;
  private pokeTimestamps: number[] = [];

  // 病娇红丝带抓光标彩蛋
  private ribbonActiveUntil = 0;
  private ribbonTipX = 0;
  private ribbonTipY = 0;
  private ribbonVelX = 0;
  private ribbonVelY = 0;

  // 扔球互动小游戏
  private ball: TennisBall | null = null;

  // 粒子与动画循环
  private particles: Particle[] = [];
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private ambientTimer = 0;
  private toastTimerId: number | null = null;

  // 绑定的事件监听器
  private onWindowMouseMove = (e: MouseEvent) => this.handleWindowMouseMove(e);
  private onWindowMouseUp = () => this.handleWindowMouseUp();
  private onVisibilityChange = () => this.handleVisibilityChange();
  private resizeObserver: ResizeObserver | null = null;

  constructor(options: MaltesePetOptions = {}) {
    this.assetBasePath = (options.assetBasePath ?? "./pets/maltese").replace(/\/$/, "");
    this.showHoverControls = options.showHoverControls ?? true;
    this.enableTauriDrag = options.enableTauriDrag ?? true;
    this.stageSizeOverride = options.stageSize;
  }

  mount(container: HTMLElement): void {
    this.unmount();
    this.container = container;
    this.preloadSprites();

    const size = this.stageSizeOverride ?? 186;
    const muteIcon = this.sound.muted ? "🔇" : "🔊";
    container.innerHTML = `
      <div class="mpet-root mood-${this.currentMood}" style="--mpet-size:${size}px; --mpet-aura:${MOOD_META[this.currentMood].aura}; --mpet-border:${MOOD_META[this.currentMood].borderColor}">
        <div class="mpet-stage" style="cursor:pointer" title="来回揉头顺毛 / 戳戳脸蛋 / 狂戳触发红丝带彩蛋">
          <canvas class="mpet-canvas"></canvas>
          <div class="mpet-coldwar hidden"></div>
          <div class="mpet-typing hidden" aria-label="思考中">
            <span class="mpet-paw">🐾</span>
            <span class="mpet-dot"></span>
            <span class="mpet-dot"></span>
            <span class="mpet-dot"></span>
          </div>
          <div class="mpet-toast hidden"></div>
        </div>
        <div class="mpet-footer">
          <div class="mpet-mood-badge">${MOOD_META[this.currentMood].badge}</div>
          ${
            this.showHoverControls
              ? `<div class="mpet-mini-tools">
                  <button type="button" class="mpet-tool-btn" data-action="ball" title="扔一颗小网球逗小马">🎾</button>
                  <button type="button" class="mpet-tool-btn" data-action="accessory" title="给小马换头饰">🎀</button>
                  <button type="button" class="mpet-tool-btn" data-action="mute" title="开关全局微音效">${muteIcon}</button>
                </div>`
              : ""
          }
        </div>
      </div>
    `;

    this.rootEl = container.querySelector(".mpet-root");
    this.stageEl = container.querySelector(".mpet-stage");
    this.canvas = container.querySelector(".mpet-canvas");
    this.badgeEl = container.querySelector(".mpet-mood-badge");
    this.toastEl = container.querySelector(".mpet-toast");
    this.coldWarEl = container.querySelector(".mpet-coldwar");
    this.typingEl = container.querySelector(".mpet-typing");
    this.muteBtnEl = container.querySelector('[data-action="mute"]');
    this.accBtnEl = container.querySelector('[data-action="accessory"]');

    if (this.canvas) {
      this.ctx = this.canvas.getContext("2d");
      this.syncCanvasResolution();
    }

    this.bindStageEvents();
    window.addEventListener("mousemove", this.onWindowMouseMove, { passive: true });
    window.addEventListener("mouseup", this.onWindowMouseUp);
    document.addEventListener("visibilitychange", this.onVisibilityChange);

    if (typeof ResizeObserver !== "undefined" && this.stageEl) {
      this.resizeObserver = new ResizeObserver(() => this.syncCanvasResolution());
      this.resizeObserver.observe(this.stageEl);
    }

    this.lastFrameMs = performance.now();
    if (!document.hidden) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  setState(state: PetVisualState): void {
    const prevMood = this.currentMood;
    const nextMood: MoodKey = MOOD_META[state.mood] ? state.mood : "tsundere";

    this.hormones = { ...state.hormones };
    this.isTyping = Boolean(state.isTyping);
    if (typeof state.heartRate === "number" && state.heartRate > 0) {
      this.heartRate = state.heartRate;
    }
    if ("activeBuff" in state) {
      this.activeBuff = state.activeBuff ?? null;
    }
    if ("pendant" in state && state.pendant) {
      this.pendant = state.pendant;
    }
    if ("coldWarLock" in state) {
      this.coldWarLockOverride = typeof state.coldWarLock === "number" ? state.coldWarLock : null;
    }
    if ("cortisol" in state) {
      this.cortisolOverride = typeof state.cortisol === "number" ? state.cortisol : null;
    }
    if ("beatAccent" in state) {
      this.beatAccent = state.beatAccent ?? null;
    }
    if ("frostEnabled" in state && typeof state.frostEnabled === "boolean") {
      this.frostEnabled = state.frostEnabled;
    }

    if (nextMood !== prevMood) {
      this.prevMood = prevMood;
      this.currentMood = nextMood;
      this.moodBlend = 0;
      this.triggerSquish(1.11, 0.89);
      this.hopY = -5.5;
      if (nextMood === "yandere") {
        this.activateRibbonEgg(2600);
      } else {
        this.ribbonActiveUntil = 0;
        if (nextMood === "shy" || nextMood === "happy") {
          this.spawnBurst("heart", 5);
        }
      }
    }

    this.syncDomState();
  }

  onTouch(handler: (part: PetHitArea) => void): void {
    this.touchHandler = handler;
  }

  unmount(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
      this.toastTimerId = null;
    }
    window.removeEventListener("mousemove", this.onWindowMouseMove);
    window.removeEventListener("mouseup", this.onWindowMouseUp);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.container) {
      this.container.innerHTML = "";
    }
    this.rootEl = null;
    this.stageEl = null;
    this.canvas = null;
    this.ctx = null;
    this.disposeFrostLayer();
  }

  private disposeFrostLayer(): void {
    if (this.frostCanvas) {
      this.frostCanvas.width = 0;
      this.frostCanvas.height = 0;
    }
    this.frostCanvas = null;
    this.frostCtx = null;
    this.frostDroplets = [];
    this.frostAlpha = 0;
  }

  setPendant(id: PendantId): void {
    const valid = PENDANT_LIST.find((p) => p.id === id);
    if (!valid) return;
    this.pendant = id;
    this.pendantAngularVel += (Math.random() > 0.5 ? 1 : -1) * 4.5;
    if (id === "brass_bell") {
      this.sound.playCollarBell(0.85, this.currentPan());
    } else if (id !== "none") {
      this.sound.playChimeHappy(this.currentPan());
    }
    this.spawnBurst("sparkle", 4);
    this.showMiniToast(`挂上「${valid.name}」${valid.icon}`);
  }

  getPendant(): PendantId {
    return this.pendant;
  }

  /** 全域踩点甩耳、尾巴微震与脚底双层扩散音环（零 shadowBlur） */
  applyAudioPulse(peak: number, beat: boolean, event?: string, accent?: string): void {
    const safePeak = Math.max(0, Math.min(1, peak));
    const now = performance.now();
    this.audioPeak = Math.max(this.audioPeak * 0.72, safePeak);
    this.audioPulseAt = now;
    if (accent) {
      this.beatAccent = accent;
    }

    const ringColor = accent || this.beatAccent || (this.currentMood === "yandere" ? "#fb7185" : "#fbbf24");

    if (event === "late_night_spike") {
      this.lateNightSpikeUntil = now + 950;
      this.earWave = Math.min(1.8, this.earWave + 1.45);
      this.hopY = Math.min(this.hopY, -7.5);
      this.triggerSquish(1.13, 0.88);
      this.pendantAngularVel += (Math.random() > 0.5 ? 1 : -1) * 6.2;
      this.accAngularVel += (Math.random() > 0.5 ? -1 : 1) * 4.2;
      this.spawnAudioRings(ringColor, 2);
      return;
    }

    if (event === "sudden_silence") {
      this.earWave = Math.max(this.earWave, 0.52);
      this.audioBeatEnergy = 0;
      return;
    }

    if (beat || event === "beat_drop") {
      if (this.currentMood === "sleepy") {
        // 打盹时柔化为慢摇篮摆
        this.audioBeatEnergy = Math.max(this.audioBeatEnergy, 0.22 + safePeak * 0.16);
        this.pendantAngularVel += Math.sin(now * 0.002) * 0.65;
      } else {
        const kick = event === "beat_drop" ? 1.0 : 0.65 + safePeak * 0.35;
        this.audioBeatEnergy = Math.max(this.audioBeatEnergy, kick);
        this.earWave = Math.min(1.6, this.earWave + kick * 0.48);
        this.pendantAngularVel += (this.offsetX >= 0 ? 1 : -1) * kick * 2.4;
        this.accAngularVel += (this.offsetX >= 0 ? -1 : 1) * kick * 1.5;
        this.spawnAudioRings(ringColor, event === "beat_drop" ? 2 : 1);
      }
    }
  }

  /** 截取当前 2.5D 活体帧快照供拍立得卡使用（零常驻额外内存） */
  captureFrameCanvas(): HTMLCanvasElement {
    const out = document.createElement("canvas");
    const src = this.canvas;
    if (src && src.width > 0 && src.height > 0) {
      out.width = src.width;
      out.height = src.height;
      const octx = out.getContext("2d");
      if (octx) {
        octx.drawImage(src, 0, 0);
      }
    } else {
      out.width = Math.max(186, this.stageW);
      out.height = Math.max(186, this.stageH);
    }
    return out;
  }

  private spawnAudioRings(color: string, count: number): void {
    const maxRings = 4;
    for (let i = 0; i < count; i++) {
      if (this.audioRings.length >= maxRings) {
        this.audioRings.shift();
      }
      this.audioRings.push({
        radius: 16 + i * 11,
        alpha: i === 0 ? 0.62 : 0.42,
        color,
      });
    }
  }

  setAccessory(id: AccessoryId): void {
    this.accessory = id;
    const spec = ACCESSORY_LIST.find((a) => a.id === id);
    if (this.accBtnEl && spec) {
      this.accBtnEl.textContent = spec.icon;
      this.accBtnEl.title = `当前头饰：${spec.label}（点击切换）`;
    }
    this.sound.playChimeHappy(this.currentPan());
    this.triggerSquish(0.92, 1.1);
    this.spawnBurst("sparkle", 6);
    if (spec) {
      this.showMiniToast(`换上「${spec.label}」啦 ✨`);
    }
  }

  getAccessory(): AccessoryId {
    return this.accessory;
  }

  cycleAccessory(): AccessoryId {
    const idx = ACCESSORY_LIST.findIndex((a) => a.id === this.accessory);
    const next = ACCESSORY_LIST[(idx + 1) % ACCESSORY_LIST.length];
    this.setAccessory(next.id);
    return next.id;
  }

  throwBall(): void {
    if (!this.stageEl) return;
    const w = this.stageW;
    const h = this.stageH;
    const fromLeft = Math.random() > 0.5;
    this.ball = {
      x: fromLeft ? 20 : w - 20,
      y: h * 0.25,
      vx: (fromLeft ? 1 : -1) * (135 + Math.random() * 65),
      vy: -130 - Math.random() * 50,
      radius: 9,
      angle: 0,
      bounces: 0,
      caught: false,
      holdTimer: 0,
    };
    this.sound.playBallBounce(0.9, fromLeft ? -0.55 : 0.55);
    this.triggerSquish(0.93, 1.08);
    this.showMiniToast("汪！球球飞过来啦 🎾");
  }

  activateRibbonEgg(durationMs = 3400): void {
    this.ribbonActiveUntil = performance.now() + durationMs;
    this.sound.playYandereHeartbeat(this.currentPan());
    this.spawnBurst("yandere_heart", 6);
    this.ribbonTipX = this.stageW * 0.5;
    this.ribbonTipY = this.stageH * 0.45;
  }

  setMuted(muted: boolean): void {
    this.sound.muted = muted;
    if (this.muteBtnEl) {
      this.muteBtnEl.textContent = muted ? "🔇" : "🔊";
    }
  }

  isMuted(): boolean {
    return this.sound.muted;
  }

  // ===== 内部实现 =====

  private currentPan(): number {
    const norm = (this.stageW * 0.5 + this.offsetX) / Math.max(120, this.stageW);
    return Math.max(-0.75, Math.min(0.75, (norm - 0.5) * 1.3));
  }

  private handleVisibilityChange(): void {
    if (document.hidden) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else if (this.canvas && this.rafId === null) {
      this.lastFrameMs = performance.now();
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  private preloadSprites(): void {
    const loadWithMap = (fileMap?: Partial<Record<MoodKey, string>>) => {
      for (const mood of ALL_MOODS) {
        const file = fileMap?.[mood] || `${mood}.webp`;
        const existing = this.sprites.get(mood);
        const targetSrc = `${this.assetBasePath}/${file}`;
        if (existing && existing.dataset.rel === targetSrc) continue;
        const img = new Image();
        img.decoding = "async";
        img.dataset.rel = targetSrc;
        img.onload = () => {
          this.loadedFlags.add(mood);
        };
        img.src = targetSrc;
        this.sprites.set(mood, img);
      }
    };

    // 立即按默认 WebP 预热，零等待首帧
    loadWithMap();

    // 异步读取自定义皮肤包 manifest.json（若用户替换了皮肤目录资源则动态热应用）
    if (typeof fetch === "function") {
      void fetch(`${this.assetBasePath}/manifest.json`)
        .then((r) => (r.ok ? (r.json() as Promise<SkinManifest>) : null))
        .then((manifest) => {
          if (!manifest?.moods) return;
          const customFiles: Partial<Record<MoodKey, string>> = {};
          let hasCustom = false;
          for (const m of ALL_MOODS) {
            const entry = manifest.moods[m];
            if (entry?.badge) MOOD_META[m].badge = entry.badge;
            if (entry?.file && entry.file !== `${m}.webp`) {
              customFiles[m] = entry.file;
              hasCustom = true;
            }
          }
          if (hasCustom) loadWithMap(customFiles);
        })
        .catch(() => {});
    }
  }

  private syncCanvasResolution(): void {
    if (!this.canvas || !this.stageEl) return;
    const cw = this.stageEl.clientWidth || this.stageSizeOverride || 186;
    const ch = this.stageEl.clientHeight || this.stageSizeOverride || 186;
    const w = Math.max(120, Math.round(cw));
    const h = Math.max(120, Math.round(ch));
    this.stageW = w;
    this.stageH = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private syncDomState(): void {
    if (!this.rootEl) return;
    const meta = MOOD_META[this.currentMood];
    this.rootEl.className = `mpet-root mood-${this.currentMood} ${this.isTyping ? "is-typing" : ""}`;
    this.rootEl.style.setProperty("--mpet-aura", meta.aura);
    this.rootEl.style.setProperty("--mpet-border", meta.borderColor);

    if (this.badgeEl) {
      this.badgeEl.textContent = meta.badge;
    }

    if (this.coldWarEl) {
      if (this.effectiveColdWarLock() > 0) {
        this.coldWarEl.textContent = `❄️ 冷战锁 ×${this.effectiveColdWarLock()}`;
        this.coldWarEl.classList.remove("hidden");
      } else {
        this.coldWarEl.classList.add("hidden");
      }
    }

    if (this.typingEl) {
      this.typingEl.classList.toggle("hidden", !this.isTyping);
    }
  }

  /** 根据实时姿态（含团球打盹、追球横向位移、面壁翻转）动态判定摸头 vs 捏脸区域 */
  private classifyHitPart(localX: number, localY: number): "head" | "cheek" | null {
    const w = this.stageW;
    const h = this.stageH;
    const drawSize = Math.min(w, h) * 0.88;
    const petLeft = w * 0.5 + this.offsetX - drawSize * 0.42;
    const petRight = w * 0.5 + this.offsetX + drawSize * 0.42;
    const anchor = getInterpolatedHeadAnchor(this.prevMood, this.currentMood, this.moodBlend);
    const petTop = h - 14 + this.hopY - drawSize * (1 - anchor.topY * 0.65);
    const petBottom = h - 10;

    if (localX < petLeft || localX > petRight || localY < petTop || localY > petBottom) {
      return null;
    }
    const splitRatio = Math.min(0.72, Math.max(0.42, anchor.eyeY + 0.14));
    const splitY = h - 14 + this.hopY - drawSize * (1 - splitRatio);
    return localY <= splitY ? "head" : "cheek";
  }

  private resetRubState(): void {
    this.lastRubX = 0;
    this.lastRubSign = 0;
    this.rubReversals = 0;
    this.rubDistance = 0;
    this.rubOffsetX = 0;
  }

  private bindStageEvents(): void {
    if (!this.stageEl || !this.rootEl) return;

    this.stageEl.addEventListener("mouseenter", () => {
      this.pointerInside = true;
    });
    this.stageEl.addEventListener("mouseleave", () => {
      this.pointerInside = false;
      this.targetGazeX = 0;
      this.targetGazeY = 0;
      this.lastWipeX = -1;
      this.lastWipeY = -1;
      this.resetRubState();
    });

    // 真·往返顺毛手势检测（至少 2 次方向折返 + 累计行程 >= 128px，且绝不误计入狂戳病娇计数）
    this.stageEl.addEventListener("mousemove", (e) => {
      const lx = this.localX(e.clientX);
      const ly = this.localY(e.clientY);
      if (this.frostAlpha > 0.08 && this.frostCtx) {
        this.wipeFrostAt(lx, ly);
      }
      const hit = this.classifyHitPart(lx, ly);
      if (this.stageEl) {
        this.stageEl.style.cursor = this.pointerDown
          ? "grabbing"
          : hit === "head"
            ? "grab"
            : hit === "cheek"
              ? "pointer"
              : "default";
      }

      if (this.pointerDown || hit !== "head") {
        if (hit !== "head") {
          this.lastRubX = 0;
        }
        return;
      }

      if (this.lastRubX !== 0) {
        const signedDx = e.clientX - this.lastRubX;
        const absDx = Math.abs(signedDx);
        if (absDx >= 2 && absDx < 48) {
          const sign = signedDx > 0 ? 1 : -1;
          if (this.lastRubSign !== 0 && sign !== this.lastRubSign) {
            this.rubReversals += 1;
          }
          this.lastRubSign = sign;
          this.rubDistance += absDx;
          this.rubOffsetX = Math.max(-8, Math.min(8, signedDx * 0.68));
          this.earWave = Math.min(1.4, this.earWave + absDx * 0.025);

          const now = performance.now();
          if (now - this.lastRubSparkAt > 240 && this.rubReversals >= 1) {
            this.lastRubSparkAt = now;
            this.spawnParticle("heart", lx, ly);
            this.triggerSquish(1.045, 0.955);
          }
          if (this.rubDistance >= 128 && this.rubReversals >= 2) {
            this.resetRubState();
            this.frostCoaxReduce = Math.min(1, this.frostCoaxReduce + 0.45);
            this.sound.playPetPurr(this.currentPan());
            this.spawnBurst("heart", 5);
            this.showMiniToast("呼噜呼噜～摸头好舒服 ♡");
            this.emitTouch("head", true);
          }
        }
      }
      this.lastRubX = e.clientX;
    });

    this.stageEl.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      const hit = this.classifyHitPart(this.localX(e.clientX), this.localY(e.clientY));
      if (!hit) return;
      this.pointerDown = true;
      this.pointerDownPart = hit;
      this.dragStarted = false;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.triggerSquish(hit === "cheek" ? 1.13 : 1.07, hit === "cheek" ? 0.87 : 0.93);
    });

    this.stageEl.addEventListener("mouseup", (e) => {
      if (!this.pointerDown) return;
      const part = this.pointerDownPart;
      const dist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      const wasDrag = this.dragStarted;
      this.pointerDown = false;
      this.dragStarted = false;

      if (!wasDrag && dist < 8) {
        if (part === "head") {
          this.frostCoaxReduce = Math.min(1, this.frostCoaxReduce + 0.25);
          this.sound.playPetPurr(this.currentPan());
          this.spawnBurst("heart", 4);
          this.earWave = 1.2;
        } else {
          this.sound.playSquishBoop(this.currentPan());
          this.spawnBurst("sparkle", 3);
        }
        this.triggerSquish(0.9, 1.12);
        this.emitTouch(part, false);
      } else {
        this.triggerSquish(1.1, 0.9);
      }
    });

    this.rootEl.querySelector<HTMLButtonElement>('[data-action="ball"]')?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.throwBall();
    });
    this.rootEl.querySelector<HTMLButtonElement>('[data-action="accessory"]')?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cycleAccessory();
    });
    this.muteBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setMuted(!this.sound.muted);
    });
  }

  private handleWindowMouseMove(e: MouseEvent): void {
    this.pointerScreenX = e.clientX;
    this.pointerScreenY = e.clientY;

    if (this.stageEl) {
      const rect = this.stageEl.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5 + this.offsetX;
      const cy = rect.top + rect.height * 0.48;
      const nx = Math.max(-1, Math.min(1, (e.clientX - cx) / Math.max(rect.width * 0.95, 150)));
      const ny = Math.max(-1, Math.min(1, (e.clientY - cy) / Math.max(rect.height * 0.95, 150)));
      this.targetGazeX = nx;
      this.targetGazeY = ny;
      this.targetTiltDeg = Math.max(-7, Math.min(7, nx * 5.2));
    }

    if (this.pointerDown && !this.dragStarted) {
      const moved = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      if (moved >= 8) {
        this.dragStarted = true;
        this.tryStartTauriDrag();
      }
    }

    if (this.dragStarted) {
      const swing = (e.clientX - this.pointerDownX) * 0.14;
      this.targetTiltDeg = Math.max(-16, Math.min(16, swing));
    }
  }

  private handleWindowMouseUp(): void {
    if (this.pointerDown) {
      this.pointerDown = false;
      this.dragStarted = false;
      this.triggerSquish(1.1, 0.9);
    }
  }

  private tryStartTauriDrag(): void {
    if (!this.enableTauriDrag) return;
    const winAny = window as unknown as { __TAURI_INTERNALS__?: unknown };
    if (!winAny.__TAURI_INTERNALS__) return;
    // 原生 startDragging 会由 OS 接管鼠标释放，必须提前复位 pointerDown 防止卡在拖拽态
    this.pointerDown = false;
    this.dragStarted = false;
    this.targetTiltDeg = 0;
    void import("@tauri-apps/api/window")
      .then((mod) => mod.getCurrentWindow().startDragging())
      .catch(() => {});
  }

  private emitTouch(basePart: "head" | "cheek", fromGentleRub: boolean): void {
    if (fromGentleRub) {
      this.touchHandler?.("head");
      return;
    }
    const now = Date.now();
    this.pokeTimestamps = this.pokeTimestamps.filter((t) => now - t < 2400);
    this.pokeTimestamps.push(now);

    const part: PetHitArea = this.pokeTimestamps.length >= 4 ? "poke_spam" : basePart;
    if (part === "poke_spam") {
      this.pokeTimestamps = [];
      this.activateRibbonEgg(3800);
      this.showMiniToast("抓到你的光标啦，不许跑 ♡");
    }
    this.touchHandler?.(part);
  }

  private triggerSquish(sx: number, sy: number): void {
    this.scaleX = sx;
    this.scaleY = sy;
    this.velScaleX = 0;
    this.velScaleY = 0;
  }

  private showMiniToast(text: string): void {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.remove("hidden");
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
    }
    this.toastTimerId = window.setTimeout(() => {
      this.toastEl?.classList.add("hidden");
    }, 2400);
  }

  private localX(clientX: number): number {
    if (!this.stageEl) return 90;
    return clientX - this.stageEl.getBoundingClientRect().left;
  }

  private localY(clientY: number): number {
    if (!this.stageEl) return 90;
    return clientY - this.stageEl.getBoundingClientRect().top;
  }

  private spawnBurst(kind: Particle["kind"], count: number): void {
    const w = this.stageW;
    const h = this.stageH;
    for (let i = 0; i < count; i++) {
      this.spawnParticle(
        kind,
        w * (0.28 + Math.random() * 0.44),
        h * (0.22 + Math.random() * 0.32),
      );
    }
  }

  private spawnParticle(kind: Particle["kind"], x: number, y: number): void {
    const palette: Record<Particle["kind"], string> = {
      heart: "#ff7eb3",
      yandere_heart: "#ff1744",
      sparkle: "#ffd966",
      zzz: "#a8b8ff",
      ice: "#8ce6ff",
      paw: "#ffb3cc",
    };
    this.particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * (kind === "zzz" ? 10 : 34),
      vy: kind === "zzz" ? -20 - Math.random() * 14 : -32 - Math.random() * 32,
      size: kind === "zzz" ? 11 + Math.random() * 4 : 7 + Math.random() * 5,
      alpha: 1,
      life: 0,
      maxLife: kind === "zzz" ? 2.1 : 1.05 + Math.random() * 0.45,
      kind,
      color: palette[kind],
      rotation: (Math.random() - 0.5) * 0.5,
      vRot: (Math.random() - 0.5) * 1.4,
    });
  }

  // ===== 60fps 主渲染与物理循环 =====

  private loop = (nowMs: number): void => {
    if (document.hidden) {
      this.rafId = null;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    const timeSec = nowMs / 1000;

    this.updatePhysics(dt, nowMs);
    this.renderFrame(timeSec, nowMs);

    this.rafId = requestAnimationFrame(this.loop);
  };

  private computeTargetPhantomAlpha(nowMs: number): number {
    if (this.activeBuff === "cornered") return 0;
    const hour = new Date().getHours();
    const isLateNight = hour >= 23 || hour < 5 || this.hormones.melatonin >= 60;
    const highBpm = this.heartRate >= 112 ? Math.min(1, (this.heartRate - 104) / 36) : 0;
    const ribbonBoost = nowMs < this.ribbonActiveUntil ? 0.95 : 0;
    const moodBoost =
      this.currentMood === "yandere"
        ? 0.85
        : this.currentMood === "shy"
          ? 0.62
          : isLateNight
            ? 0.48
            : 0;
    const raw = Math.max(highBpm, ribbonBoost, moodBoost);
    return raw * 0.36;
  }

  private updatePhysics(dt: number, nowMs: number): void {
    // 1. 干净两段式弹跳切态进度（杜绝半透明双头重影）
    if (this.moodBlend < 1) {
      this.moodBlend = Math.min(1, this.moodBlend + dt * 5.8);
    }

    // 2. 2.5D 视线视差、耳尖颤动衰减与少年半幻化平滑呼吸浮现
    const smooth = Math.min(1, dt * 10);
    this.gazeX += (this.targetGazeX - this.gazeX) * smooth;
    this.gazeY += (this.targetGazeY - this.gazeY) * smooth;
    this.earWave *= Math.pow(0.06, dt);
    const targetPhantom = this.computeTargetPhantomAlpha(nowMs);
    this.phantomAlpha += (targetPhantom - this.phantomAlpha) * Math.min(1, dt * 3.4);

    // 3. Q 弹果冻弹簧恢复
    const k = 190;
    const damp = 14;
    this.velScaleX += ((1 - this.scaleX) * k - this.velScaleX * damp) * dt;
    this.velScaleY += ((1 - this.scaleY) * k - this.velScaleY * damp) * dt;
    this.scaleX += this.velScaleX * dt;
    this.scaleY += this.velScaleY * dt;

    // 4. 跳跃落回弹簧
    this.velHopY += ((0 - this.hopY) * 140 - this.velHopY * 12) * dt;
    this.hopY += this.velHopY * dt;

    // 5. 光标歪头与顺毛微偏
    const desiredTilt = this.targetTiltDeg + this.rubOffsetX * 0.85;
    this.tiltDeg += (desiredTilt - this.tiltDeg) * Math.min(1, dt * 9);
    this.rubOffsetX *= Math.pow(0.08, dt);

    // 6. 扔网球物理 & 小马追球冲刺
    const w = this.stageW;
    const h = this.stageH;
    let targetOffsetX = 0;

    if (this.ball) {
      const b = this.ball;
      if (!b.caught) {
        b.vy += 460 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.angle += b.vx * 0.045 * dt;

        const pan = Math.max(-0.8, Math.min(0.8, (b.x / Math.max(120, w) - 0.5) * 1.5));
        if (b.x < b.radius + 6) {
          b.x = b.radius + 6;
          b.vx = Math.abs(b.vx) * 0.78;
          this.sound.playBallBounce(0.6, pan);
        } else if (b.x > w - b.radius - 6) {
          b.x = w - b.radius - 6;
          b.vx = -Math.abs(b.vx) * 0.78;
          this.sound.playBallBounce(0.6, pan);
        }

        const floorY = h - 18;
        if (b.y > floorY) {
          b.y = floorY;
          b.vy = -Math.abs(b.vy) * 0.64;
          b.vx *= 0.88;
          b.bounces++;
          if (Math.abs(b.vy) > 45) {
            this.sound.playBallBounce(Math.min(1, Math.abs(b.vy) / 240), pan);
          }
        }

        targetOffsetX = Math.max(-w * 0.24, Math.min(w * 0.24, (b.x - w / 2) * 0.62));
        this.targetTiltDeg = Math.max(-11, Math.min(11, (b.x - (w / 2 + this.offsetX)) * 0.16));

        const petCenterX = w / 2 + this.offsetX;
        const petMouthY = h * 0.56;
        if (b.bounces >= 1 && Math.hypot(b.x - petCenterX, b.y - petMouthY) < 42) {
          b.caught = true;
          b.holdTimer = 1.45;
          this.hopY = -14;
          this.triggerSquish(0.88, 1.15);
          this.sound.playChimeHappy(this.currentPan());
          this.spawnBurst("heart", 5);
          this.spawnBurst("sparkle", 5);
          this.showMiniToast("接住啦！汪呜～快摸摸我 ♡");
        }
      } else {
        b.holdTimer -= dt;
        b.x = w / 2 + this.offsetX + 12;
        b.y = h * 0.54 + this.hopY;
        if (b.holdTimer <= 0) {
          this.ball = null;
        }
      }
    }

    this.velX += ((targetOffsetX - this.offsetX) * 95 - this.velX * 11) * dt;
    this.offsetX += this.velX * dt;

    // 6.5. 2-DOF 阻尼摆物理（头饰 + 项圈挂件）
    const accX = (this.velX - this.prevOffsetVelX) / Math.max(0.008, dt);
    const tiltVel = (this.tiltDeg - this.prevTiltDeg) / Math.max(0.008, dt);
    this.prevOffsetVelX = this.velX;
    this.prevTiltDeg = this.tiltDeg;

    const headTorque =
      Math.max(-18, Math.min(18, -accX * 0.025)) +
      Math.max(-10, Math.min(10, -tiltVel * 0.06)) +
      this.rubOffsetX * 0.72 +
      Math.sin(nowMs * 0.0022) * (this.currentMood === "sleepy" ? 0.35 : 0.6);
    this.accAngularVel += (-46 * this.accAngle - 6.8 * this.accAngularVel + headTorque) * dt;
    this.accAngle += this.accAngularVel * dt;
    this.accAngle = Math.max(-0.55, Math.min(0.55, this.accAngle));

    const pendantTorque =
      Math.max(-28, Math.min(28, -accX * 0.042)) +
      Math.max(-14, Math.min(14, -tiltVel * 0.09)) +
      this.rubOffsetX * 0.95 +
      this.velHopY * 0.018 +
      Math.sin(nowMs * 0.0018) * (this.currentMood === "sleepy" ? 0.45 : 0.75);
    this.pendantAngularVel += (-54 * this.pendantAngle - 4.6 * this.pendantAngularVel + pendantTorque) * dt;
    this.pendantAngle += this.pendantAngularVel * dt;
    this.pendantAngle = Math.max(-0.92, Math.min(0.92, this.pendantAngle));

    if (this.pendant === "brass_bell" && Math.abs(this.pendantAngularVel) > 2.8) {
      const bellIntensity = Math.min(1, (Math.abs(this.pendantAngularVel) - 2.2) / 6.0);
      this.sound.playCollarBell(bellIntensity, this.currentPan());
    }

    // 6.6. 音频节拍能量与脚底音环扩散
    if (nowMs - this.audioPulseAt > 1400) {
      this.audioPeak *= Math.pow(0.18, dt);
    }
    this.audioBeatEnergy *= Math.pow(this.currentMood === "sleepy" ? 0.28 : 0.04, dt);
    for (let i = this.audioRings.length - 1; i >= 0; i--) {
      const ring = this.audioRings[i];
      ring.radius += dt * (this.currentMood === "sleepy" ? 28 : 74);
      ring.alpha -= dt * (this.currentMood === "sleepy" ? 0.7 : 1.35);
      if (ring.alpha <= 0.02) {
        this.audioRings.splice(i, 1);
      }
    }

    // 6.7. 交互式边缘薄霜 & ≤24 颗冷凝水滴（摸头哄好自动退雾）
    this.updateFrostLayer(dt, nowMs, w, h);

    // 7. 病娇红丝带抓光标弹性追光标
    if (nowMs < this.ribbonActiveUntil && this.stageEl) {
      const rect = this.stageEl.getBoundingClientRect();
      const targetX = Math.max(-24, Math.min(rect.width + 24, this.pointerScreenX - rect.left));
      const targetY = Math.max(-24, Math.min(rect.height + 24, this.pointerScreenY - rect.top));
      this.ribbonVelX += ((targetX - this.ribbonTipX) * 160 - this.ribbonVelX * 13) * dt;
      this.ribbonVelY += ((targetY - this.ribbonTipY) * 160 - this.ribbonVelY * 13) * dt;
      this.ribbonTipX += this.ribbonVelX * dt;
      this.ribbonTipY += this.ribbonVelY * dt;
    }

    // 8. 7激素环境氛围粒子
    this.ambientTimer += dt;
    if (this.ambientTimer >= 0.85) {
      this.ambientTimer = 0;
      if (this.currentMood === "sleepy" || this.hormones.melatonin >= 68) {
        this.spawnParticle("zzz", w * 0.66, h * 0.34);
      } else if (this.currentMood === "yandere" || this.effectiveCortisol() >= 62) {
        this.spawnParticle("yandere_heart", w * (0.25 + Math.random() * 0.5), h * 0.25);
      } else if (this.effectiveColdWarLock() > 0 && this.currentMood === "pout") {
        this.spawnParticle("ice", w * (0.3 + Math.random() * 0.4), h * 0.22);
      } else if (this.currentMood === "happy" || this.hormones.oxytocin >= 78) {
        this.spawnParticle("heart", w * (0.26 + Math.random() * 0.48), h * 0.26);
      }
    }

    // 9. 更新粒子
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;
      const ratio = p.life / p.maxLife;
      p.alpha = ratio < 0.2 ? ratio / 0.2 : 1 - (ratio - 0.2) / 0.8;
    }
  }

  private renderFrame(timeSec: number, nowMs: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.stageW;
    const h = this.stageH;

    ctx.clearRect(0, 0, w, h);

    // 1. 实时 BPM 锁相底座情绪光晕（零 shadowBlur 高性能径向渐变）
    const bpmHz = Math.max(0.95, Math.min(2.6, this.heartRate / 60));
    const heartPulse = Math.pow(0.5 + 0.5 * Math.sin(timeSec * Math.PI * 2 * bpmHz), 3);
    const pulse = 0.88 + heartPulse * 0.16;
    const auraGrad = ctx.createRadialGradient(
      w * 0.5 + this.offsetX * 0.5,
      h * 0.56,
      8,
      w * 0.5 + this.offsetX * 0.5,
      h * 0.56,
      w * 0.48 * pulse,
    );
    const meta = MOOD_META[this.currentMood];
    auraGrad.addColorStop(0, meta.aura);
    auraGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = auraGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. 方向 A 核心层：高心率 / 破防 / 深夜「少年半幻化守护剪影」
    if (this.phantomAlpha > 0.012) {
      this.drawBoyfriendSilhouette(ctx, w, h, timeSec, heartPulse);
    }

    // 2.5. 脚底踩点音环（纯细 arc，零 shadowBlur）
    if (this.audioRings.length > 0) {
      ctx.save();
      for (const ring of this.audioRings) {
        ctx.strokeStyle = ring.color;
        ctx.globalAlpha = Math.max(0, ring.alpha);
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        ctx.ellipse(
          w * 0.5 + this.offsetX,
          h - 13,
          ring.radius * 1.18,
          ring.radius * 0.34,
          0,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. 柔和小狗地面投影
    const shadowScale = Math.max(0.6, 1 + this.hopY / 45);
    ctx.fillStyle = "rgba(8, 5, 16, 0.36)";
    ctx.beginPath();
    ctx.ellipse(
      w * 0.5 + this.offsetX,
      h - 13,
      w * 0.27 * shadowScale,
      6.5 * shadowScale,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // 4. 生理呼吸周期与情绪微动态（呼吸频率与实时心率联动）
    const breathOmega = Math.max(1.4, (this.heartRate / 76) * 2.55);
    const breathPhase = Math.sin(timeSec * breathOmega);
    let breathY = breathPhase * 2.2;
    let extraRotDeg = 0;
    let extraScale = 1;

    if (this.currentMood === "happy") {
      breathY = -Math.abs(Math.sin(timeSec * 4.4)) * 5.0;
      extraRotDeg = Math.sin(timeSec * 4.4) * 2.5;
    } else if (this.currentMood === "yandere") {
      extraScale = 1.018 + heartPulse * 0.04;
      breathY = -heartPulse * 2.1;
    } else if (this.currentMood === "shy") {
      extraRotDeg = Math.sin(timeSec * 11) * 1.05;
      breathY = breathPhase * 1.6;
    } else if (this.currentMood === "sleepy") {
      breathY = Math.sin(timeSec * 1.35) * 1.8;
      extraScale = 1 + Math.sin(timeSec * 1.35) * 0.018;
    }

    if (this.isTyping) {
      extraRotDeg += Math.sin(timeSec * 5.2) * 4.0;
    }

    const spikeBoost = nowMs < this.lateNightSpikeUntil ? Math.sin(timeSec * 36) * 2.2 : 0;
    if (this.currentMood === "sleepy") {
      // 打盹模式下节拍转为慢摇篮轻摆
      extraRotDeg += Math.sin(timeSec * 1.6) * (0.8 + this.audioBeatEnergy * 2.2);
    } else {
      breathY -= this.audioBeatEnergy * 3.8;
      extraScale *= 1 + this.audioBeatEnergy * 0.025;
      extraRotDeg += spikeBoost;
    }

    // 两段式干脆切态缩放（前 35% 压扁蓄力收起旧态，后 65% 弹出新态，无重影）
    const activeMood = this.moodBlend < 0.35 ? this.prevMood : this.currentMood;
    const popBounce =
      this.moodBlend < 1
        ? 1 - 0.07 * Math.sin(this.moodBlend * Math.PI)
        : 1;

    const drawSize = Math.min(w, h) * 0.88;
    const pivotX = w * 0.5 + this.offsetX;
    const pivotY = h - 14;
    const mirrorSign = this.activeBuff === "cornered" ? -1 : 1;

    ctx.save();
    ctx.translate(pivotX, pivotY + this.hopY + breathY);
    ctx.rotate(((this.tiltDeg + extraRotDeg) * Math.PI) / 180);
    ctx.scale(
      mirrorSign * this.scaleX * extraScale * (2 - popBounce),
      this.scaleY * extraScale * popBounce,
    );
    ctx.translate(-drawSize / 2, -drawSize);

    // 柔和背光底衬（替代昂贵的每帧 ctx.shadowBlur）
    const backGlow = ctx.createRadialGradient(
      drawSize * 0.5,
      drawSize * 0.55,
      drawSize * 0.08,
      drawSize * 0.5,
      drawSize * 0.55,
      drawSize * 0.46,
    );
    backGlow.addColorStop(
      0,
      this.currentMood === "yandere" ? "rgba(225, 29, 72, 0.24)" : "rgba(10, 6, 18, 0.26)",
    );
    backGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = backGlow;
    ctx.fillRect(0, 0, drawSize, drawSize);

    // 5. 多巴胺驱动的蓬松奶油小狗摇尾（绘于立绘后层）
    this.drawDopamineTailPlume(ctx, drawSize, timeSec, activeMood);

    // 6. 14 切片 2.5D 视差与胸腔呼吸活体绘制
    const spriteImg = this.sprites.get(activeMood);
    const headParallaxX = this.gazeX * mirrorSign * 4.4 + this.rubOffsetX * 0.55;
    const headParallaxY = this.gazeY * 2.4;
    if (spriteImg && this.loadedFlags.has(activeMood)) {
      this.drawDeformedSprite25D(
        ctx,
        spriteImg,
        drawSize,
        timeSec,
        breathPhase,
        headParallaxX,
        headParallaxY,
      );
    }

    // 7. 生理激素微表情叠层（催产素绯红脸颊 + 皮质醇/病娇绯红心跳瞳光）
    this.drawPhysiologicalFaceGlow(
      ctx,
      drawSize,
      heartPulse,
      headParallaxX,
      headParallaxY,
    );

    // 8. 动态头饰（跨姿态平滑插值锚点 + 同步跟随 2.5D 头部视差 + 2-DOF 阻尼摆）
    drawAccessoryOverlay(
      ctx,
      this.accessory,
      this.currentMood,
      drawSize,
      drawSize,
      timeSec,
      this.prevMood,
      this.moodBlend,
      headParallaxX,
      headParallaxY * 0.65,
      this.accAngle,
    );

    // 8.5. 项圈垂坠挂件（铜铃 / 红丝带心锁 / 暗夜月牙牌）
    if (this.pendant !== "none") {
      const collarAnchor = getInterpolatedHeadAnchor(this.prevMood, this.currentMood, this.moodBlend);
      const collarX = drawSize * collarAnchor.cx + headParallaxX * 0.55;
      const collarY = drawSize * (collarAnchor.eyeY + 0.23) + headParallaxY * 0.35;
      const collarScale = (drawSize / 180) * collarAnchor.scale;
      const effectiveCortisol = this.cortisolOverride ?? this.hormones.cortisol;
      drawCollarPendant(
        ctx,
        this.pendant,
        collarX,
        collarY,
        collarScale,
        this.pendantAngle,
        heartPulse,
        effectiveCortisol,
      );
    }

    ctx.restore();

    // 9. 病娇红丝带抓光标彩蛋
    if (nowMs < this.ribbonActiveUntil) {
      this.drawYandereRibbon(ctx, w, h, timeSec, (this.ribbonActiveUntil - nowMs) / 3400);
    }

    // 10. 小网球
    if (this.ball) {
      this.drawTennisBall(ctx, this.ball);
    }

    // 11. 粒子层
    this.drawParticles(ctx);

    // 12. 交互式边缘薄霜 & 冷凝水滴（置于最顶层可擦拭）
    if (this.frostAlpha > 0.02 && this.frostCanvas) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, this.frostAlpha));
      ctx.drawImage(this.frostCanvas, 0, 0, w, h);
      ctx.restore();
      this.drawFrostDroplets(ctx);
    }
  }

  private effectiveColdWarLock(): number {
    return this.coldWarLockOverride ?? this.hormones.cold_war_lock;
  }

  private effectiveCortisol(): number {
    return this.cortisolOverride ?? this.hormones.cortisol;
  }

  private shouldShowFrost(): boolean {
    if (!this.frostEnabled) return false;
    const hour = new Date().getHours();
    const isLateNight = hour >= 22 || hour < 6 || this.hormones.melatonin >= 60;
    return (
      this.effectiveColdWarLock() > 0 ||
      this.currentMood === "yandere" ||
      this.effectiveCortisol() >= 68 ||
      isLateNight
    );
  }

  private ensureFrostCanvas(): void {
    if (this.frostCanvas && this.frostCtx) return;
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const fctx = c.getContext("2d");
    if (!fctx) return;
    this.frostCanvas = c;
    this.frostCtx = fctx;
    this.paintEdgeFrost(fctx, this.effectiveColdWarLock() > 0);
  }

  private paintEdgeFrost(fctx: CanvasRenderingContext2D, isCold: boolean): void {
    this.frostIsCold = isCold;
    fctx.save();
    fctx.globalCompositeOperation = "source-over";
    fctx.clearRect(0, 0, 128, 128);

    // 中心透明、四周边缘凝结半透明霜雾
    const edge = fctx.createRadialGradient(64, 66, 26, 64, 64, 82);
    if (isCold) {
      edge.addColorStop(0, "rgba(186, 230, 253, 0)");
      edge.addColorStop(0.55, "rgba(186, 230, 253, 0.22)");
      edge.addColorStop(1, "rgba(224, 242, 254, 0.68)");
    } else {
      edge.addColorStop(0, "rgba(244, 238, 248, 0)");
      edge.addColorStop(0.58, "rgba(245, 232, 242, 0.18)");
      edge.addColorStop(1, "rgba(255, 248, 252, 0.56)");
    }
    fctx.fillStyle = edge;
    fctx.fillRect(0, 0, 128, 128);

    // 边缘细腻雾斑
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const dist = 54 + (i % 3) * 8;
      const bx = 64 + Math.cos(a) * dist;
      const by = 64 + Math.sin(a) * dist;
      const r = 16 + (i % 4) * 5;
      const g = fctx.createRadialGradient(bx, by, 1, bx, by, r);
      g.addColorStop(0, isCold ? "rgba(224, 242, 254, 0.42)" : "rgba(255, 245, 248, 0.34)");
      g.addColorStop(1, "rgba(255, 255, 255, 0)");
      fctx.fillStyle = g;
      fctx.beginPath();
      fctx.arc(bx, by, r, 0, Math.PI * 2);
      fctx.fill();
    }

    // 冷战专属冰晶几何细线
    if (isCold) {
      fctx.strokeStyle = "rgba(224, 242, 254, 0.55)";
      fctx.lineWidth = 0.85;
      const corners: Array<[number, number, number]> = [
        [8, 8, 0.78],
        [120, 10, 2.35],
        [10, 120, -0.78],
        [118, 118, -2.35],
      ];
      for (const [cx, cy, dir] of corners) {
        for (let k = -1; k <= 1; k++) {
          const ang = dir + k * 0.42;
          fctx.beginPath();
          fctx.moveTo(cx, cy);
          fctx.lineTo(cx + Math.cos(ang) * 22, cy + Math.sin(ang) * 22);
          fctx.stroke();
        }
      }
    }
    fctx.restore();
  }

  private wipeFrostAt(lx: number, ly: number): void {
    const fctx = this.frostCtx;
    if (!fctx) return;

    const fx = (lx / Math.max(1, this.stageW)) * 128;
    const fy = (ly / Math.max(1, this.stageH)) * 128;
    const prevX = this.lastWipeX < 0 ? fx : this.lastWipeX;
    const prevY = this.lastWipeY < 0 ? fy : this.lastWipeY;
    const dist = Math.hypot(fx - prevX, fy - prevY);
    this.lastWipeX = fx;
    this.lastWipeY = fy;
    if (dist < 1.2) return;

    fctx.save();
    fctx.globalCompositeOperation = "destination-out";
    const brushR = 14;
    const grad = fctx.createRadialGradient(fx, fy, 1, fx, fy, brushR);
    grad.addColorStop(0, "rgba(0,0,0,0.92)");
    grad.addColorStop(0.65, "rgba(0,0,0,0.45)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    fctx.fillStyle = grad;
    fctx.beginPath();
    fctx.arc(fx, fy, brushR, 0, Math.PI * 2);
    fctx.fill();
    fctx.restore();

    const speedNorm = Math.min(1, dist / 18);
    const pan = Math.max(-0.85, Math.min(0.85, (lx / Math.max(1, this.stageW) - 0.5) * 1.6));
    this.sound.playGlassWipe(speedNorm, pan);

    // 记录擦开的小洞，小马视线凑近偷看
    this.lastWipeHoleX = lx;
    this.lastWipeHoleY = ly;
    this.lastWipeHoleAt = performance.now();

    // 偶发轻轻哈气并在雾面上留粉爱心或小肉垫爪印
    const now = performance.now();
    if (now - this.lastBreathAt > 4600 && dist > 3.5) {
      this.lastBreathAt = now;
      this.sound.playWarmBreath();
      this.breathStampToggle = !this.breathStampToggle;
      this.spawnParticle(this.breathStampToggle ? "heart" : "paw", lx, ly);
    }
  }

  private updateFrostLayer(dt: number, nowMs: number, w: number, h: number): void {
    const active = this.shouldShowFrost();
    if (this.frostCoaxReduce > 0) {
      this.frostCoaxReduce = Math.max(0, this.frostCoaxReduce - dt * 0.08);
    }
    const targetAlpha = active ? Math.max(0, 0.92 - this.frostCoaxReduce * 0.85) : 0;

    if (active && !this.frostCanvas) {
      this.ensureFrostCanvas();
    } else if (active && this.frostCtx && this.frostIsCold !== (this.effectiveColdWarLock() > 0)) {
      this.paintEdgeFrost(this.frostCtx, this.effectiveColdWarLock() > 0);
    }

    this.frostAlpha += (targetAlpha - this.frostAlpha) * Math.min(1, dt * (active ? 1.4 : 2.2));
    if (!active && this.frostAlpha < 0.015 && this.frostCanvas) {
      this.disposeFrostLayer();
      return;
    }

    // 擦开孔洞后短暂让视线凑近偷看
    if (nowMs - this.lastWipeHoleAt < 1800 && this.pointerInside) {
      this.targetGazeX = Math.max(-1, Math.min(1, (this.lastWipeHoleX - w * 0.5) / (w * 0.5)));
      this.targetGazeY = Math.max(-1, Math.min(1, (this.lastWipeHoleY - h * 0.48) / (h * 0.5)));
    }

    // ≤24 颗冷凝滑落水滴
    if (this.frostAlpha > 0.2 && this.frostDroplets.length < 24 && Math.random() < dt * 2.4) {
      const onLeft = Math.random() > 0.5;
      this.frostDroplets.push({
        x: onLeft ? 6 + Math.random() * 24 : w - 6 - Math.random() * 24,
        y: 6 + Math.random() * (h * 0.45),
        vy: 8 + Math.random() * 14,
        r: 1.4 + Math.random() * 1.6,
        alpha: 0.42 + Math.random() * 0.35,
        trail: 6 + Math.random() * 12,
      });
    }
    for (let i = this.frostDroplets.length - 1; i >= 0; i--) {
      const d = this.frostDroplets[i];
      d.vy += 12 * dt;
      d.y += d.vy * dt;
      if (d.y > h - 8) {
        this.frostDroplets.splice(i, 1);
      }
    }

    // 缓慢重新凝结一层薄霜（避免擦完永久消失）
    this.frostBuildCooldown += dt;
    if (active && this.frostCtx && this.frostBuildCooldown > 18 && nowMs - this.lastWipeHoleAt > 6000) {
      this.frostBuildCooldown = 0;
      this.paintEdgeFrost(this.frostCtx, this.effectiveColdWarLock() > 0);
    }
  }

  private drawFrostDroplets(ctx: CanvasRenderingContext2D): void {
    if (this.frostDroplets.length === 0) return;
    ctx.save();
    for (const d of this.frostDroplets) {
      const a = d.alpha * Math.min(1, this.frostAlpha);
      // 淡滑痕
      ctx.strokeStyle = `rgba(226, 240, 255, ${(a * 0.28).toFixed(3)})`;
      ctx.lineWidth = d.r * 0.75;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(d.x, Math.max(0, d.y - d.trail));
      ctx.lineTo(d.x, d.y);
      ctx.stroke();

      // 水滴本体 + 白点高光
      ctx.fillStyle = `rgba(235, 246, 255, ${(a * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(d.x - d.r * 0.3, d.y - d.r * 0.3, Math.max(0.5, d.r * 0.32), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * 14 层水平丝带 2.5D 变形绘制：
   * - 顶部耳冠随光标视差 + 顺毛耳浪摆动
   * - 中段胸腔随实时心率呼吸膨胀收缩
   * - 底部肉垫稳稳扎根地面，彻底告别“死板贴图平移”
   */
  private drawDeformedSprite25D(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    drawSize: number,
    timeSec: number,
    breathPhase: number,
    headParallaxX: number,
    headParallaxY: number,
  ): void {
    const bands = 14;
    const natW = img.naturalWidth || 512;
    const natH = img.naturalHeight || 512;
    const srcBandH = natH / bands;
    const dstBandH = drawSize / bands;
    const chestExpand = (0.5 + 0.5 * breathPhase) * (0.014 + (this.heartRate - 70) * 0.00018);

    for (let i = 0; i < bands; i++) {
      const t = (i + 0.5) / bands; // 0 = 头顶耳尖, 1 = 脚底肉垫
      const upperWeight = Math.pow(Math.max(0, 1 - t * 1.18), 1.45);
      const earWeight = t < 0.34 ? (0.34 - t) / 0.34 : 0;
      const chestWeight = Math.exp(-Math.pow((t - 0.58) / 0.17, 2));

      const earFlutter =
        earWeight *
        (Math.sin(timeSec * 9.5 + i * 0.7) * this.earWave * 2.4 +
          (this.currentMood === "sleepy"
            ? Math.sin(timeSec * 1.9) * this.audioBeatEnergy * 0.7
            : Math.sin(timeSec * 16 + i * 0.9) * this.audioBeatEnergy * 2.1) +
          (this.pointerInside ? Math.sin(timeSec * 3.8) * 0.9 : 0));

      const dx = headParallaxX * upperWeight + earFlutter;
      const dy =
        headParallaxY * upperWeight -
        chestWeight * breathPhase * 0.9 -
        chestWeight * this.audioBeatEnergy * 1.1;
      const widthScale = 1 + chestWeight * chestExpand + earWeight * this.earWave * 0.016;
      const dw = drawSize * widthScale;

      const sy = Math.max(0, i * srcBandH - (i > 0 ? 0.6 : 0));
      const sh = Math.min(natH - sy, srcBandH + (i > 0 ? 1.2 : 0.6));
      const dstY = i * dstBandH + dy - (i > 0 ? 0.35 : 0);
      const dstH = dstBandH + 0.7;

      ctx.drawImage(img, 0, sy, natW, sh, dx + (drawSize - dw) * 0.5, dstY, dw, dstH);
    }
  }

  /** 多巴胺驱动的蓬松奶油尾巴（冷战下垂静止、开心/被摸高频轻摇） */
  private drawDopamineTailPlume(
    ctx: CanvasRenderingContext2D,
    drawSize: number,
    timeSec: number,
    mood: MoodKey,
  ): void {
    if (mood === "sleepy") return;
    const dopaNorm = Math.max(0, Math.min(1, this.hormones.dopamine / 100));
    const isCold = mood === "pout" && this.effectiveColdWarLock() > 0;
    const wagHz = isCold ? 0.6 : 1.7 + dopaNorm * 5.2 + (this.earWave > 0.2 ? 2.4 : 0) + this.audioBeatEnergy * 2.6;
    const wagAmp = isCold ? 0.06 : 0.18 + dopaNorm * 0.28 + this.audioBeatEnergy * 0.14;
    const angle = Math.sin(timeSec * Math.PI * 2 * wagHz) * wagAmp + 0.42;

    ctx.save();
    ctx.translate(drawSize * 0.7, drawSize * 0.76);
    ctx.rotate(angle);
    const grad = ctx.createRadialGradient(4, -10, 2, 4, -10, drawSize * 0.13);
    grad.addColorStop(0, "rgba(255, 252, 248, 0.94)");
    grad.addColorStop(0.75, "rgba(248, 236, 232, 0.82)");
    grad.addColorStop(1, "rgba(238, 214, 218, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(drawSize * 0.045, -drawSize * 0.065, drawSize * 0.068, drawSize * 0.11, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** 催产素/微醺脸颊红晕 + 高皮质醇/病娇绯红心跳瞳光 */
  private drawPhysiologicalFaceGlow(
    ctx: CanvasRenderingContext2D,
    drawSize: number,
    heartPulse: number,
    parallaxX: number,
    parallaxY: number,
  ): void {
    const anchor = getInterpolatedHeadAnchor(this.prevMood, this.currentMood, this.moodBlend);
    const cx = drawSize * anchor.cx + parallaxX;
    const eyeY = drawSize * anchor.eyeY + parallaxY * 0.85;
    const eyeSpan = drawSize * 0.125 * anchor.scale;

    // 催产素 / 害羞 / 微醺红晕
    const blushStrength =
      this.activeBuff === "drunk" || this.currentMood === "shy"
        ? 0.34
        : this.hormones.oxytocin >= 72
          ? Math.min(0.26, (this.hormones.oxytocin - 68) * 0.008)
          : 0;

    if (blushStrength > 0.01) {
      [-1, 1].forEach((dir) => {
        const bx = cx + dir * (eyeSpan * 1.28);
        const by = eyeY + drawSize * 0.065;
        const r = drawSize * 0.065;
        const g = ctx.createRadialGradient(bx, by, 1, bx, by, r);
        g.addColorStop(0, `rgba(251, 113, 133, ${blushStrength.toFixed(3)})`);
        g.addColorStop(1, "rgba(251, 113, 133, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 病娇 / 高皮质醇：随实时 BPM 闪烁的暗红琉璃瞳光
    if (this.currentMood === "yandere" || this.effectiveCortisol() >= 70) {
      const glintAlpha = 0.22 + heartPulse * 0.48;
      [-1, 1].forEach((dir) => {
        const ex = cx + dir * eyeSpan;
        const ey = eyeY;
        const r = drawSize * 0.036;
        const g = ctx.createRadialGradient(ex, ey, 0.5, ex, ey, r);
        g.addColorStop(0, `rgba(255, 56, 100, ${glintAlpha.toFixed(3)})`);
        g.addColorStop(1, "rgba(225, 29, 72, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ex, ey, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  /**
   * 方向 A 标志性视觉：「高心率 / 深夜少年半幻化守护剪影」
   * 在马尔济斯小狗身后浮现修长少年肩颈、微乱发丝轮廓与暗红心率羁绊线，
   * 让“按住你手腕 / 贴在耳边低语”的傲娇少年灵魂与桌面雪球小狗形态在视觉上自然共生。
   */
  private drawBoyfriendSilhouette(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number,
    heartPulse: number,
  ): void {
    const alpha = Math.min(0.42, this.phantomAlpha * (0.9 + heartPulse * 0.22));
    const cx = w * 0.5 + this.offsetX * 0.65 - this.gazeX * 3.2;
    const baseY = h - 18;
    const sway = Math.sin(timeSec * 1.8) * 2.2 + this.gazeX * 4.5;
    const isYandere = this.currentMood === "yandere" || this.effectiveCortisol() >= 68;

    ctx.save();
    ctx.globalAlpha = alpha;

    // 1. 少年肩线与立领大衣半透明剪影
    const bodyGrad = ctx.createLinearGradient(cx, 8, cx, baseY);
    if (isYandere) {
      bodyGrad.addColorStop(0, "rgba(244, 63, 94, 0.55)");
      bodyGrad.addColorStop(0.45, "rgba(136, 19, 55, 0.72)");
      bodyGrad.addColorStop(1, "rgba(15, 6, 18, 0)");
    } else {
      bodyGrad.addColorStop(0, "rgba(253, 230, 138, 0.48)");
      bodyGrad.addColorStop(0.45, "rgba(190, 24, 93, 0.52)");
      bodyGrad.addColorStop(1, "rgba(15, 6, 18, 0)");
    }

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    // 宽肩立领修长少年上身廓形
    ctx.moveTo(cx - w * 0.36, baseY * 0.92);
    ctx.quadraticCurveTo(cx - w * 0.34, h * 0.42, cx - w * 0.13 + sway * 0.4, h * 0.36);
    // 左立领与颈线
    ctx.lineTo(cx - w * 0.08 + sway * 0.5, h * 0.28);
    // 少年侧颜与微乱碎发轮廓
    ctx.bezierCurveTo(
      cx - w * 0.17 + sway,
      h * 0.2,
      cx - w * 0.15 + sway,
      h * 0.05,
      cx + sway,
      h * 0.04,
    );
    ctx.bezierCurveTo(
      cx + w * 0.16 + sway,
      h * 0.05,
      cx + w * 0.17 + sway,
      h * 0.2,
      cx + w * 0.08 + sway * 0.5,
      h * 0.28,
    );
    ctx.lineTo(cx + w * 0.13 + sway * 0.4, h * 0.36);
    ctx.quadraticCurveTo(cx + w * 0.34, h * 0.42, cx + w * 0.36, baseY * 0.92);
    ctx.closePath();
    ctx.fill();

    // 2. 少年发梢流光描边与微乱额发丝
    ctx.strokeStyle = isYandere ? "rgba(251, 113, 133, 0.65)" : "rgba(253, 224, 71, 0.55)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.12 + sway, h * 0.14);
    ctx.quadraticCurveTo(cx - w * 0.18 + sway * 1.2, h * 0.19, cx - w * 0.14 + sway, h * 0.24);
    ctx.moveTo(cx + w * 0.11 + sway, h * 0.13);
    ctx.quadraticCurveTo(cx + w * 0.18 + sway * 1.2, h * 0.18, cx + w * 0.13 + sway, h * 0.23);
    ctx.stroke();

    // 3. 鼠标靠近时的半透明少年虚影护腕手势（轻拢在小狗侧旁）
    if (this.pointerInside) {
      const handSide = this.gazeX >= 0 ? 1 : -1;
      const hx = cx + handSide * w * 0.27 + this.gazeX * 7;
      const hy = h * 0.52 + this.gazeY * 5;
      const handGrad = ctx.createRadialGradient(hx, hy, 2, hx, hy, 20);
      handGrad.addColorStop(0, isYandere ? "rgba(251, 113, 133, 0.52)" : "rgba(253, 230, 138, 0.45)");
      handGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = handGrad;
      ctx.beginPath();
      ctx.ellipse(hx, hy, 14, 9, handSide * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. 少年胸口至小狗心口的同频暗红心电弦
    ctx.strokeStyle = isYandere ? "rgba(255, 45, 95, 0.72)" : "rgba(251, 191, 36, 0.55)";
    ctx.lineWidth = 1.1 + heartPulse * 0.9;
    ctx.beginPath();
    ctx.moveTo(cx + sway * 0.4, h * 0.34);
    ctx.quadraticCurveTo(
      cx + Math.sin(timeSec * 6) * 5,
      h * 0.47,
      w * 0.5 + this.offsetX,
      h * 0.58,
    );
    ctx.stroke();

    ctx.restore();
  }

  private drawYandereRibbon(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    timeSec: number,
    remainRatio: number,
  ): void {
    const startX = w * 0.5 + this.offsetX;
    const startY = h * 0.52 + this.hopY;
    const endX = this.pointerInside ? this.ribbonTipX : w * 0.85;
    const endY = this.pointerInside ? this.ribbonTipY : h * 0.22;

    const midX = (startX + endX) * 0.5 + Math.sin(timeSec * 8) * 14;
    const midY = (startY + endY) * 0.5 + 18 + Math.cos(timeSec * 7) * 8;
    const alpha = Math.min(1, remainRatio * 3.5);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = "rgba(255, 23, 68, 0.35)";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(midX, midY, endX, endY);
    ctx.stroke();

    const grad = ctx.createLinearGradient(startX, startY, endX, endY);
    grad.addColorStop(0, "#d91642");
    grad.addColorStop(0.5, "#ff3b6b");
    grad.addColorStop(1, "#ff7597");
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(midX, midY, endX, endY);
    ctx.stroke();

    ctx.fillStyle = "#ff2959";
    ctx.beginPath();
    ctx.arc(endX, endY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawTennisBall(ctx: CanvasRenderingContext2D, b: TennisBall): void {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);

    const grad = ctx.createRadialGradient(-3, -3, 1, 0, 0, b.radius);
    grad.addColorStop(0, "#f2ff8c");
    grad.addColorStop(0.65, "#c6ef46");
    grad.addColorStop(1, "#89b821");
    ctx.fillStyle = grad;
    ctx.strokeStyle = "#4d6b12";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(-b.radius * 0.65, 0, b.radius * 0.72, -0.75, 0.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(b.radius * 0.65, 0, b.radius * 0.72, Math.PI - 0.75, Math.PI + 0.75);
    ctx.stroke();
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);

      if (p.kind === "heart" || p.kind === "yandere_heart") {
        const s = p.size * 0.55;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, s * 0.9);
        ctx.bezierCurveTo(-s * 1.4, -s * 0.2, -s * 0.8, -s * 1.35, 0, -s * 0.45);
        ctx.bezierCurveTo(s * 0.8, -s * 1.35, s * 1.4, -s * 0.2, 0, s * 0.9);
        ctx.fill();
      } else if (p.kind === "sparkle") {
        const s = p.size * 0.65;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.quadraticCurveTo(0, 0, s, 0);
        ctx.quadraticCurveTo(0, 0, 0, s);
        ctx.quadraticCurveTo(0, 0, -s, 0);
        ctx.quadraticCurveTo(0, 0, 0, -s);
        ctx.fill();
      } else if (p.kind === "zzz") {
        ctx.fillStyle = p.color;
        ctx.font = `700 ${Math.round(p.size)}px system-ui, sans-serif`;
        ctx.fillText("Z", -4, 4);
      } else if (p.kind === "ice") {
        const s = p.size * 0.55;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-s, 0);
        ctx.lineTo(s, 0);
        ctx.moveTo(0, -s);
        ctx.lineTo(0, s);
        ctx.stroke();
      } else if (p.kind === "paw") {
        const s = p.size * 0.58;
        ctx.fillStyle = p.color;
        // 中心肉垫
        ctx.beginPath();
        ctx.ellipse(0, s * 0.35, s * 0.68, s * 0.52, 0, 0, Math.PI * 2);
        ctx.fill();
        // 三颗圆润小趾垫
        ctx.beginPath();
        ctx.ellipse(-s * 0.66, -s * 0.38, s * 0.28, s * 0.34, -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.62, s * 0.3, s * 0.36, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(s * 0.66, -s * 0.38, s * 0.28, s * 0.34, 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}
