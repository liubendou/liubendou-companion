import { ACCESSORY_LIST, drawAccessoryOverlay, type AccessoryId } from "./accessories";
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
 * 「戏精雪球小马 · 马尔济斯」创意桌宠渲染器
 * 100% 实现 neko-yandere-companion 的 PetRenderer 标准接口，可直接热替换 DefaultKuroiPet。
 *
 * 特色玩法：
 * 1. 6 态一致性零白边透明原画（傲娇抱爪 / 病娇叼红丝带 / 捂脸害羞 / 背身冷战 / 招手贴贴 / 团球打盹）
 * 2. 真物理手感：60fps 弹簧形变、摸头来回顺毛检测、捏脸 Q 弹回弹、光标微倾追视
 * 3. 狂戳病娇彩蛋：2.4 秒内连戳 ≥4 次从嘴里甩出实时动态红丝带弹性追着鼠标指针拉扯 3.5 秒
 * 4. 扔网球互动小玩具：点击 🎾 抛出重力弹跳小网球，小马兴奋跑过去接住并撒花
 * 5. 6 款实时动态头饰衣橱 + 7 激素氛围舞台（冷战冰晶 / 焦虑心跳 / 深夜 Zzz / 思考肉垫）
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
  private sound = new PetSoundEngine();
  private sprites = new Map<MoodKey, HTMLImageElement>();
  private loadedFlags = new Set<MoodKey>();

  // 情绪与过渡状态
  private currentMood: MoodKey = "tsundere";
  private prevMood: MoodKey = "tsundere";
  private moodBlend = 1.0; // 0 -> 1 平滑淡入
  private hormones: HormoneSnapshot = { ...DEFAULT_HORMONES };
  private isTyping = false;
  private accessory: AccessoryId = "none";

  // 弹簧物理状态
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

  // 鼠标追踪 & 手势识别
  private pointerScreenX = 0;
  private pointerScreenY = 0;
  private pointerInside = false;
  private pointerDown = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private dragStarted = false;
  private lastRubX = 0;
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
    container.innerHTML = `
      <div class="mpet-root mood-${this.currentMood}" style="--mpet-size:${size}px; --mpet-aura:${MOOD_META[this.currentMood].aura}; --mpet-border:${MOOD_META[this.currentMood].borderColor}">
        <div class="mpet-stage" title="摸摸头搓毛 / 戳戳脸蛋 / 狂戳触发红丝带彩蛋">
          <canvas class="mpet-canvas"></canvas>
          <div class="mpet-coldwar hidden"></div>
          <div class="mpet-typing hidden" aria-label="思考中">
            <span class="mpet-paw">🐾</span>
            <span class="mpet-dot"></span>
            <span class="mpet-dot"></span>
            <span class="mpet-dot"></span>
          </div>
          <div class="mpet-toast hidden"></div>
          <div class="mpet-hit mpet-hit-head" data-part="head"></div>
          <div class="mpet-hit mpet-hit-cheek" data-part="cheek"></div>
        </div>
        <div class="mpet-footer">
          <div class="mpet-mood-badge">${MOOD_META[this.currentMood].badge}</div>
          ${
            this.showHoverControls
              ? `<div class="mpet-mini-tools">
                  <button type="button" class="mpet-tool-btn" data-action="ball" title="扔一颗小网球逗小马">🎾</button>
                  <button type="button" class="mpet-tool-btn" data-action="accessory" title="给小马换头饰">🎀</button>
                  <button type="button" class="mpet-tool-btn" data-action="mute" title="开关小马微音效">🔊</button>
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

    if (typeof ResizeObserver !== "undefined" && this.stageEl) {
      this.resizeObserver = new ResizeObserver(() => this.syncCanvasResolution());
      this.resizeObserver.observe(this.stageEl);
    }

    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  setState(state: PetVisualState): void {
    const prevMood = this.currentMood;
    const nextMood: MoodKey = MOOD_META[state.mood] ? state.mood : "tsundere";

    this.hormones = { ...state.hormones };
    this.isTyping = Boolean(state.isTyping);

    if (nextMood !== prevMood) {
      this.prevMood = prevMood;
      this.currentMood = nextMood;
      this.moodBlend = 0;
      this.triggerSquish(1.1, 0.9);
      this.hopY = -5;
      if (nextMood === "yandere") {
        this.activateRibbonEgg(2600);
      } else {
        // 切离病娇情绪时立即收起红丝带，避免残留在害羞/冷战等状态上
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
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.container) {
      this.container.innerHTML = "";
    }
    this.rootEl = null;
    this.stageEl = null;
    this.canvas = null;
    this.ctx = null;
  }

  // ===== 供外部或试玩台调用的趣味扩展 API =====

  /** 切换动态头饰 */
  setAccessory(id: AccessoryId): void {
    this.accessory = id;
    const spec = ACCESSORY_LIST.find((a) => a.id === id);
    if (this.accBtnEl && spec) {
      this.accBtnEl.textContent = spec.icon;
      this.accBtnEl.title = `当前头饰：${spec.label}（点击切换）`;
    }
    this.sound.playChimeHappy();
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

  /** 抛出一颗带重力弹跳物理的迷你小网球，小马会跑过去接住 */
  throwBall(): void {
    if (!this.stageEl) return;
    const w = this.stageEl.clientWidth || 186;
    const h = this.stageEl.clientHeight || 186;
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
    this.sound.playBallBounce(0.9);
    this.triggerSquish(0.93, 1.08);
    this.showMiniToast("汪！球球飞过来啦 🎾");
  }

  /** 主动演示病娇红丝带抓光标彩蛋 */
  activateRibbonEgg(durationMs = 3400): void {
    this.ribbonActiveUntil = performance.now() + durationMs;
    this.sound.playYandereHeartbeat();
    this.spawnBurst("yandere_heart", 6);
    if (this.stageEl) {
      const rect = this.stageEl.getBoundingClientRect();
      this.ribbonTipX = rect.width * 0.5;
      this.ribbonTipY = rect.height * 0.45;
    }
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

  private preloadSprites(): void {
    for (const mood of ALL_MOODS) {
      if (this.sprites.has(mood)) continue;
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        this.loadedFlags.add(mood);
      };
      img.onerror = () => {
        // 如果 WebP 不可用自动回退到 PNG
        if (img.src.endsWith(".webp")) {
          img.src = `${this.assetBasePath}/${mood}.png`;
        }
      };
      img.src = `${this.assetBasePath}/${mood}.webp`;
      this.sprites.set(mood, img);
    }
  }

  private syncCanvasResolution(): void {
    if (!this.canvas || !this.stageEl) return;
    const rect = this.stageEl.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width));
    const h = Math.max(120, Math.round(rect.height));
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
      if (this.hormones.cold_war_lock > 0) {
        this.coldWarEl.textContent = `❄️ 冷战锁 ×${this.hormones.cold_war_lock}`;
        this.coldWarEl.classList.remove("hidden");
      } else {
        this.coldWarEl.classList.add("hidden");
      }
    }

    if (this.typingEl) {
      this.typingEl.classList.toggle("hidden", !this.isTyping);
    }
  }

  private bindStageEvents(): void {
    if (!this.stageEl || !this.rootEl) return;

    const headHit = this.stageEl.querySelector<HTMLElement>(".mpet-hit-head");
    const cheekHit = this.stageEl.querySelector<HTMLElement>(".mpet-hit-cheek");

    this.stageEl.addEventListener("mouseenter", () => {
      this.pointerInside = true;
    });
    this.stageEl.addEventListener("mouseleave", () => {
      this.pointerInside = false;
      this.rubDistance = 0;
      this.rubOffsetX = 0;
    });

    // 摸头来回顺毛手势检测（不点击、只需在头顶温柔搓揉也会响应！）
    headHit?.addEventListener("mousemove", (e) => {
      if (this.pointerDown) return;
      const dx = Math.abs(e.clientX - this.lastRubX);
      if (this.lastRubX !== 0 && dx > 1 && dx < 45) {
        this.rubDistance += dx;
        this.rubOffsetX = Math.max(-8, Math.min(8, (e.clientX - this.lastRubX) * 0.7));
        const now = performance.now();
        if (now - this.lastRubSparkAt > 240) {
          this.lastRubSparkAt = now;
          this.spawnParticle("heart", this.localX(e.clientX), this.localY(e.clientY));
          this.triggerSquish(1.05, 0.95);
        }
        if (this.rubDistance >= 150) {
          this.rubDistance = 0;
          this.sound.playPetPurr();
          this.spawnBurst("heart", 5);
          this.showMiniToast("呼噜呼噜～摸头好舒服 ♡");
          this.emitTouch("head");
        }
      }
      this.lastRubX = e.clientX;
    });

    const handleDown = (e: MouseEvent, part: "head" | "cheek") => {
      if (e.button !== 0) return;
      this.pointerDown = true;
      this.dragStarted = false;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      // 捏下瞬间的微压扁手感
      this.triggerSquish(part === "cheek" ? 1.13 : 1.07, part === "cheek" ? 0.87 : 0.93);
    };

    const handleUp = (e: MouseEvent, part: "head" | "cheek") => {
      if (!this.pointerDown) return;
      const dist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      const wasDrag = this.dragStarted;
      this.pointerDown = false;
      this.dragStarted = false;

      if (!wasDrag && dist < 8) {
        if (part === "head") {
          this.sound.playPetPurr();
          this.spawnBurst("heart", 4);
        } else {
          this.sound.playSquishBoop();
          this.spawnBurst("sparkle", 3);
        }
        this.triggerSquish(0.9, 1.12);
        this.emitTouch(part);
      } else {
        // 拖完落地 Q 弹一下
        this.triggerSquish(1.12, 0.88);
      }
    };

    headHit?.addEventListener("mousedown", (e) => handleDown(e, "head"));
    headHit?.addEventListener("mouseup", (e) => handleUp(e, "head"));
    cheekHit?.addEventListener("mousedown", (e) => handleDown(e, "cheek"));
    cheekHit?.addEventListener("mouseup", (e) => handleUp(e, "cheek"));

    // 底部微玩具栏按钮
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
      const cx = rect.left + rect.width / 2;
      const dx = (e.clientX - cx) / Math.max(rect.width, 160);
      this.targetTiltDeg = Math.max(-7, Math.min(7, dx * 5.2));
    }

    // 长按拖动超过 8px：如果在 Tauri 窗口中则原生拎起窗口，在浏览器中做单摆晃动彩蛋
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
    void import("@tauri-apps/api/window")
      .then((mod) => mod.getCurrentWindow().startDragging())
      .catch(() => {
        // 静默回退
      });
  }

  private emitTouch(basePart: "head" | "cheek"): void {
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
    if (!this.stageEl) return;
    const w = this.stageEl.clientWidth || 186;
    const h = this.stageEl.clientHeight || 186;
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
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    const timeSec = nowMs / 1000;

    this.updatePhysics(dt, nowMs);
    this.renderFrame(timeSec, nowMs);

    this.rafId = requestAnimationFrame(this.loop);
  };

  private updatePhysics(dt: number, nowMs: number): void {
    // 1. 表情淡入
    if (this.moodBlend < 1) {
      this.moodBlend = Math.min(1, this.moodBlend + dt * 5.2);
    }

    // 2. Q 弹果冻弹簧恢复
    const k = 190;
    const damp = 14;
    this.velScaleX += ((1 - this.scaleX) * k - this.velScaleX * damp) * dt;
    this.velScaleY += ((1 - this.scaleY) * k - this.velScaleY * damp) * dt;
    this.scaleX += this.velScaleX * dt;
    this.scaleY += this.velScaleY * dt;

    // 3. 跳跃落回弹簧
    this.velHopY += ((0 - this.hopY) * 140 - this.velHopY * 12) * dt;
    this.hopY += this.velHopY * dt;

    // 4. 光标歪头与顺毛微偏
    const desiredTilt = this.targetTiltDeg + this.rubOffsetX * 0.85;
    this.tiltDeg += (desiredTilt - this.tiltDeg) * Math.min(1, dt * 9);
    this.rubOffsetX *= Math.pow(0.08, dt);

    // 5. 扔网球物理 & 小马追球冲刺
    const w = this.stageEl?.clientWidth || 186;
    const h = this.stageEl?.clientHeight || 186;
    let targetOffsetX = 0;

    if (this.ball) {
      const b = this.ball;
      if (!b.caught) {
        b.vy += 460 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.angle += b.vx * 0.045 * dt;

        // 墙壁反弹
        if (b.x < b.radius + 6) {
          b.x = b.radius + 6;
          b.vx = Math.abs(b.vx) * 0.78;
          this.sound.playBallBounce(0.6);
        } else if (b.x > w - b.radius - 6) {
          b.x = w - b.radius - 6;
          b.vx = -Math.abs(b.vx) * 0.78;
          this.sound.playBallBounce(0.6);
        }

        // 地面弹跳
        const floorY = h - 18;
        if (b.y > floorY) {
          b.y = floorY;
          b.vy = -Math.abs(b.vy) * 0.64;
          b.vx *= 0.88;
          b.bounces++;
          if (Math.abs(b.vy) > 45) {
            this.sound.playBallBounce(Math.min(1, Math.abs(b.vy) / 240));
          }
        }

        // 小马追着球横向小碎步跑
        targetOffsetX = Math.max(-w * 0.24, Math.min(w * 0.24, (b.x - w / 2) * 0.62));
        this.targetTiltDeg = Math.max(-11, Math.min(11, (b.x - (w / 2 + this.offsetX)) * 0.16));

        // 距离够近就跳起接住！
        const petCenterX = w / 2 + this.offsetX;
        const petMouthY = h * 0.56;
        if (b.bounces >= 1 && Math.hypot(b.x - petCenterX, b.y - petMouthY) < 42) {
          b.caught = true;
          b.holdTimer = 1.45;
          this.hopY = -14;
          this.triggerSquish(0.88, 1.15);
          this.sound.playChimeHappy();
          this.spawnBurst("heart", 5);
          this.spawnBurst("sparkle", 5);
          this.showMiniToast("接住啦！汪呜～快摸摸我 ♡");
        }
      } else {
        // 叼着球开心原地蹦跶展示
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

    // 6. 病娇红丝带弹性追光标
    if (nowMs < this.ribbonActiveUntil && this.stageEl) {
      const rect = this.stageEl.getBoundingClientRect();
      const targetX = Math.max(-24, Math.min(rect.width + 24, this.pointerScreenX - rect.left));
      const targetY = Math.max(-24, Math.min(rect.height + 24, this.pointerScreenY - rect.top));
      this.ribbonVelX += ((targetX - this.ribbonTipX) * 160 - this.ribbonVelX * 13) * dt;
      this.ribbonVelY += ((targetY - this.ribbonTipY) * 160 - this.ribbonVelY * 13) * dt;
      this.ribbonTipX += this.ribbonVelX * dt;
      this.ribbonTipY += this.ribbonVelY * dt;
    }

    // 7. 7激素环境氛围粒子（克制低频，保证清爽不眼花）
    this.ambientTimer += dt;
    if (this.ambientTimer >= 0.85) {
      this.ambientTimer = 0;
      if (this.currentMood === "sleepy" || this.hormones.melatonin >= 68) {
        this.spawnParticle("zzz", w * 0.66, h * 0.34);
      } else if (this.currentMood === "yandere" || this.hormones.cortisol >= 62) {
        this.spawnParticle("yandere_heart", w * (0.25 + Math.random() * 0.5), h * 0.25);
      } else if (this.hormones.cold_war_lock > 0 && this.currentMood === "pout") {
        this.spawnParticle("ice", w * (0.3 + Math.random() * 0.4), h * 0.22);
      } else if (this.currentMood === "happy" || this.hormones.oxytocin >= 78) {
        this.spawnParticle("heart", w * (0.26 + Math.random() * 0.48), h * 0.26);
      }
    }

    // 8. 更新粒子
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
    if (!ctx || !this.stageEl) return;
    const w = this.stageEl.clientWidth || 186;
    const h = this.stageEl.clientHeight || 186;

    ctx.clearRect(0, 0, w, h);

    // 1. 激素情绪底座光晕（随皮质醇/催产素脉动）
    const pulseSpeed = this.currentMood === "yandere" ? 5.2 : this.currentMood === "sleepy" ? 1.5 : 2.6;
    const pulse = 0.88 + Math.sin(timeSec * pulseSpeed) * 0.12;
    const auraGrad = ctx.createRadialGradient(w * 0.5, h * 0.56, 8, w * 0.5, h * 0.56, w * 0.48 * pulse);
    const meta = MOOD_META[this.currentMood];
    auraGrad.addColorStop(0, meta.aura);
    auraGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = auraGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. 柔和小狗地面投影
    const shadowScale = Math.max(0.6, 1 + this.hopY / 45);
    ctx.fillStyle = "rgba(8, 5, 16, 0.34)";
    ctx.beginPath();
    ctx.ellipse(w * 0.5 + this.offsetX, h - 13, w * 0.27 * shadowScale, 6.5 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3. 计算呼吸与情绪专属微动态
    let breathY = Math.sin(timeSec * 2.8) * 2.4;
    let extraRotDeg = 0;
    let extraScale = 1;

    if (this.currentMood === "happy") {
      breathY = -Math.abs(Math.sin(timeSec * 4.4)) * 5.2;
      extraRotDeg = Math.sin(timeSec * 4.4) * 2.6;
    } else if (this.currentMood === "yandere") {
      const beat = Math.pow(Math.max(0, Math.sin(timeSec * 5.6)), 6);
      extraScale = 1.02 + beat * 0.045;
      breathY = -beat * 2.0;
    } else if (this.currentMood === "shy") {
      extraRotDeg = Math.sin(timeSec * 11) * 1.1;
      breathY = Math.sin(timeSec * 3.2) * 1.6;
    } else if (this.currentMood === "sleepy") {
      breathY = Math.sin(timeSec * 1.35) * 1.8;
      extraScale = 1 + Math.sin(timeSec * 1.35) * 0.018;
    }

    if (this.isTyping) {
      extraRotDeg += Math.sin(timeSec * 5.2) * 4.2;
    }

    // 4. 绘制马尔济斯主立绘（支持跨情绪平滑交叉淡入 + 动态头饰）
    const drawSize = Math.min(w, h) * 0.88;
    const pivotX = w * 0.5 + this.offsetX;
    const pivotY = h - 14;

    ctx.save();
    ctx.translate(pivotX, pivotY + this.hopY + breathY);
    ctx.rotate(((this.tiltDeg + extraRotDeg) * Math.PI) / 180);
    ctx.scale(this.scaleX * extraScale, this.scaleY * extraScale);
    ctx.translate(-drawSize / 2, -drawSize);

    // 柔和暗影提升在透明/深色桌面上的立体感
    ctx.shadowColor = this.currentMood === "yandere" ? "rgba(255, 23, 68, 0.35)" : "rgba(10, 6, 18, 0.38)";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 5;

    if (this.moodBlend < 1 && this.prevMood !== this.currentMood) {
      const prevImg = this.sprites.get(this.prevMood);
      if (prevImg && this.loadedFlags.has(this.prevMood)) {
        ctx.globalAlpha = 1 - this.moodBlend;
        ctx.drawImage(prevImg, 0, 0, drawSize, drawSize);
      }
    }

    const curImg = this.sprites.get(this.currentMood);
    if (curImg && this.loadedFlags.has(this.currentMood)) {
      ctx.globalAlpha = this.moodBlend;
      ctx.drawImage(curImg, 0, 0, drawSize, drawSize);
    }
    ctx.globalAlpha = 1;
    ctx.shadowColor = "transparent";

    // 绘制实时动态头饰（自动跟随小马一起呼吸/歪头/弹跳！）
    drawAccessoryOverlay(ctx, this.accessory, this.currentMood, drawSize, drawSize, timeSec);

    ctx.restore();

    // 5. 绘制病娇红丝带抓光标彩蛋
    if (nowMs < this.ribbonActiveUntil) {
      this.drawYandereRibbon(ctx, w, h, timeSec, (this.ribbonActiveUntil - nowMs) / 3400);
    }

    // 6. 绘制小网球
    if (this.ball) {
      this.drawTennisBall(ctx, this.ball);
    }

    // 7. 绘制粒子层
    this.drawParticles(ctx);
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
    // 外发光
    ctx.strokeStyle = "rgba(255, 23, 68, 0.35)";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(midX, midY, endX, endY);
    ctx.stroke();

    // 丝带主体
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

    // 丝带尾端小蝴蝶结圈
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

    // 白色网球弧线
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
      }
      ctx.restore();
    }
  }
}
