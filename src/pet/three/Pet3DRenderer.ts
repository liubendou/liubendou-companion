import * as THREE from "three";
import { ACCESSORY_LIST, type AccessoryId, type PendantId } from "../accessories";
import type {
  CompanionLightId,
  HormoneSnapshot,
  MoodKey,
  PetHitArea,
  PetRenderer,
  PetRendererDiagnostics,
  PetVisualState,
  PropSocketId,
  QualityTier,
} from "../types";
import { createAlphaSafeBloomPipeline, type AlphaSafeBloomPipeline } from "./alphaSafeBloom";
import { BlindBoxRig } from "./blindBoxRig";
import { createMaterialPalette, createStudioSoftboxEnv, type MaterialPalette, type StudioEnvBundle } from "./materialPresets";
import { MoodLightingRig } from "./moodLighting";
import { countTriangles } from "./propLoader";
import { nextQualityTier, QUALITY_TIERS, resolveTargetFps } from "./qualityTiers";
import { SocketRegistry } from "./socketRegistry";
import "./pet3d.css";

export interface Pet3DOptions {
  /** 3D 预设资源目录，默认 "./pets/3d/presets" */
  assetBasePath?: string;
  /** 舞台尺寸（px），默认 186 */
  stageSize?: number;
  /** 初始画质档位，默认 "balanced" */
  initialTier?: QualityTier;
  /** 初始头饰，默认 "none" */
  initialAccessory?: AccessoryId;
  /** 初始项圈挂件，默认 "none" */
  initialPendant?: PendantId;
  /** 初始伴生夜灯，默认 "star" */
  initialCompanionLight?: CompanionLightId;
  /** 是否显示悬停微控栏 */
  showHoverControls?: boolean;
  /** 是否允许在 Tauri 环境下拖拽窗口（位移阈值 >5px） */
  enableTauriDrag?: boolean;
  /** 用户主动点击切回 2.5D */
  onSwitchTo2D?: () => void;
  /** WebGL 上下文丢失或初始化失败时回退 2.5D */
  onFallbackTo2D?: (reason: string) => void;
  onTierChange?: (tier: QualityTier) => void;
  onAccessoryChange?: (id: AccessoryId) => void;
  onCompanionChange?: (id: CompanionLightId) => void;
}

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

const COMPANION_ORDER: readonly CompanionLightId[] = ["star", "cloud", "none"];
const COMPANION_ICON: Record<CompanionLightId, string> = {
  star: "⭐",
  cloud: "☁️",
  none: "○",
};

interface ProxySphereDef {
  area: "head" | "cheek";
  localCenter: THREE.Vector3;
  radius: number;
  space: "head" | "body";
}

const HIT_PROXIES: readonly ProxySphereDef[] = [
  { area: "head", localCenter: new THREE.Vector3(0, 0.118, 0.008), radius: 0.095, space: "head" },
  { area: "head", localCenter: new THREE.Vector3(-0.088, 0.078, 0), radius: 0.048, space: "head" },
  { area: "head", localCenter: new THREE.Vector3(0.088, 0.078, 0), radius: 0.048, space: "head" },
  { area: "cheek", localCenter: new THREE.Vector3(0, 0.064, 0.045), radius: 0.078, space: "head" },
];

export class Pet3DRenderer implements PetRenderer {
  readonly id = "maltese-blindbox-3d";
  readonly name = "奶油盲盒马尔济斯 · 3D";

  private readonly assetBasePath: string;
  private readonly stageSizeOverride?: number;
  private readonly showHoverControls: boolean;
  private readonly enableTauriDrag: boolean;
  private readonly onSwitchTo2D?: () => void;
  private readonly onFallbackTo2D?: (reason: string) => void;
  private readonly onTierChange?: (tier: QualityTier) => void;
  private readonly onAccessoryChange?: (id: AccessoryId) => void;
  private readonly onCompanionChange?: (id: CompanionLightId) => void;

  private container: HTMLElement | null = null;
  private rootEl: HTMLElement | null = null;
  private stageEl: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private typingEl: HTMLElement | null = null;
  private toastEl: HTMLElement | null = null;
  private accBtnEl: HTMLButtonElement | null = null;
  private lightBtnEl: HTMLButtonElement | null = null;
  private tierBtnEl: HTMLButtonElement | null = null;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private studioEnv: StudioEnvBundle | null = null;
  private palette: MaterialPalette | null = null;
  private rig: BlindBoxRig | null = null;
  private socketRegistry: SocketRegistry | null = null;
  private moodRig: MoodLightingRig | null = null;
  private bloomPipeline: AlphaSafeBloomPipeline | null = null;

  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private toastTimerId: number | null = null;
  private mounted = false;
  private contextLost = false;
  private disposed = false;

  // 状态
  private currentTier: QualityTier;
  private currentMood: MoodKey = "tsundere";
  private currentAccessory: AccessoryId;
  private currentPendant: PendantId;
  private currentCompanion: CompanionLightId;
  private hormones: HormoneSnapshot = { ...DEFAULT_HORMONES };
  private isTyping = false;
  private heartRate = 82;
  private focused = typeof document !== "undefined" ? document.hasFocus() : true;
  private pausedByFullscreen = false;

  // 交互与动画计时
  private touchHandler: ((part: PetHitArea) => void) | null = null;
  private pointerX = 0;
  private pointerY = 0;
  private pointerDown = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerDownArea: "head" | "cheek" | null = null;
  private dragStarted = false;
  private pokeTimestamps: number[] = [];
  private audioPulseLevel = 0;
  private lastLoopMs = 0;
  private lastRenderMs = 0;
  private elapsedSec = 0;
  private emaFps = 0;
  private width = 186;
  private height = 186;
  private currentDpr = 1;
  private showcaseToggled = false;

  // 复用 Raycaster 临时对象，零每帧 GC
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tmpWorldCenter = new THREE.Vector3();
  private readonly tmpWorldScale = new THREE.Vector3();
  private readonly tmpSphere = new THREE.Sphere();

  constructor(options: Pet3DOptions = {}) {
    this.assetBasePath = (options.assetBasePath ?? "./pets/3d/presets").replace(/\/$/, "");
    this.stageSizeOverride = options.stageSize;
    this.currentTier = options.initialTier ?? "balanced";
    this.currentAccessory = options.initialAccessory ?? "none";
    this.currentPendant = options.initialPendant ?? "none";
    this.currentCompanion = options.initialCompanionLight ?? "star";
    this.showHoverControls = options.showHoverControls ?? true;
    this.enableTauriDrag = options.enableTauriDrag ?? true;
    this.onSwitchTo2D = options.onSwitchTo2D;
    this.onFallbackTo2D = options.onFallbackTo2D;
    this.onTierChange = options.onTierChange;
    this.onAccessoryChange = options.onAccessoryChange;
    this.onCompanionChange = options.onCompanionChange;
  }

  mount(container: HTMLElement): void {
    this.unmount();
    this.disposed = false;
    this.contextLost = false;
    this.container = container;
    this.mounted = true;

    const size = this.stageSizeOverride ?? 186;
    const accIcon = ACCESSORY_LIST.find((a) => a.id === this.currentAccessory)?.icon ?? "🎀";
    const tierLabel = QUALITY_TIERS[this.currentTier].label;

    container.innerHTML = `
      <div class="pet3d-root" style="--pet3d-size:${size}px">
        <div class="pet3d-stage" title="点击摸头/戳脸 · 拖动移动窗口 · 悬停切换配饰与画质">
          <canvas class="pet3d-canvas"></canvas>
          <div class="pet3d-typing hidden" aria-label="思考中">
            <span class="pet3d-typing-paw">🐾</span>
            <span class="pet3d-dot"></span>
            <span class="pet3d-dot"></span>
            <span class="pet3d-dot"></span>
          </div>
          <div class="pet3d-toast hidden"></div>
        </div>
        ${
          this.showHoverControls
            ? `<div class="pet3d-controls" role="toolbar" aria-label="3D 桌宠控制栏">
                <button type="button" class="pet3d-btn" data-p3d="accessory" title="切换头饰">${accIcon}</button>
                <button type="button" class="pet3d-btn" data-p3d="light" title="切换伴生夜灯">${COMPANION_ICON[this.currentCompanion]}</button>
                <button type="button" class="pet3d-btn pet3d-btn-text" data-p3d="tier" title="切换画质档位">${tierLabel}</button>
                <button type="button" class="pet3d-btn" data-p3d="spin" title="360° 展示旋转 / 复位">🔄</button>
                ${
                  this.onSwitchTo2D
                    ? `<button type="button" class="pet3d-btn pet3d-btn-text" data-p3d="mode2d" title="切回 2.5D 纸片形态">2.5D</button>`
                    : ""
                }
              </div>`
            : ""
        }
      </div>
    `;

    this.rootEl = container.querySelector(".pet3d-root");
    this.stageEl = container.querySelector(".pet3d-stage");
    this.canvas = container.querySelector(".pet3d-canvas");
    this.typingEl = container.querySelector(".pet3d-typing");
    this.toastEl = container.querySelector(".pet3d-toast");
    this.accBtnEl = container.querySelector('[data-p3d="accessory"]');
    this.lightBtnEl = container.querySelector('[data-p3d="light"]');
    this.tierBtnEl = container.querySelector('[data-p3d="tier"]');

    if (!this.canvas || !this.stageEl) {
      this.onFallbackTo2D?.("canvas-unavailable");
      return;
    }

    try {
      this.initThree(this.canvas);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "webgl-init-failed";
      this.onFallbackTo2D?.(msg);
      return;
    }

    this.bindEvents();
    this.syncViewportSize();
    this.syncDomState();

    // 异步加载 Sculta 预设手办与道具（期间已渲染兜底盲盒，绝不黑屏）
    void this.loadAssetsAsync();

    this.lastLoopMs = performance.now();
    this.lastRenderMs = this.lastLoopMs - 100;
    this.renderSingleFrame(0.016);
    if (!document.hidden && !this.pausedByFullscreen) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  private initThree(canvas: HTMLCanvasElement): void {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMappingExposure = 1.0;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
    camera.position.set(0, 0.21, 0.96);
    camera.lookAt(0, 0.165, 0);

    const studioEnv = createStudioSoftboxEnv(renderer);
    scene.environment = studioEnv.texture;

    const tierCfg = QUALITY_TIERS[this.currentTier];
    const palette = createMaterialPalette({
      enableSssWrap: tierCfg.enableSssWrap,
      enableMicroRoughness: tierCfg.enableMicroRoughness,
    });

    const rig = new BlindBoxRig(palette);
    const socketRegistry = new SocketRegistry(rig.sockets, palette);
    const moodRig = new MoodLightingRig();
    moodRig.setMood(this.currentMood);

    scene.add(moodRig.group);
    scene.add(rig.root);

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.studioEnv = studioEnv;
    this.palette = palette;
    this.rig = rig;
    this.socketRegistry = socketRegistry;
    this.moodRig = moodRig;

    this.applyQualityTierConfig(this.currentTier);
  }

  private async loadAssetsAsync(): Promise<void> {
    if (!this.rig || !this.socketRegistry) return;
    const manifest = await this.rig.loadPreset(this.assetBasePath);
    if (this.disposed) return;

    this.socketRegistry.configure(this.assetBasePath, manifest);
    const pedestalTopY = await this.socketRegistry.loadPedestal();
    if (this.disposed) return;

    this.rig.setStandingElevation(pedestalTopY);
    this.moodRig?.setContactShadowY(-0.002, 1.05);

    await Promise.all([
      this.socketRegistry.setAccessory(this.currentAccessory),
      this.socketRegistry.setPendant(this.currentPendant),
      this.socketRegistry.setCompanionLight(this.currentCompanion),
    ]);
    if (this.disposed) return;

    // 资产到达后立即补绘一帧
    this.renderSingleFrame(0.016);
  }

  private applyQualityTierConfig(tier: QualityTier): void {
    this.currentTier = tier;
    if (!this.renderer || !this.scene || !this.camera || !this.moodRig) return;

    const cfg = QUALITY_TIERS[tier];
    const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxDpr);
    this.currentDpr = dpr;

    if (cfg.bloom) {
      if (!this.bloomPipeline) {
        this.bloomPipeline = createAlphaSafeBloomPipeline(
          this.renderer,
          this.scene,
          this.camera,
          cfg.glowAlphaGain,
        );
      } else {
        this.renderer.toneMapping = THREE.NoToneMapping;
        this.bloomPipeline.setGlowAlphaGain(cfg.glowAlphaGain);
      }
      this.bloomPipeline.setSize(this.width, this.height, dpr);
    } else {
      if (this.bloomPipeline) {
        this.bloomPipeline.dispose();
        this.bloomPipeline = null;
      }
      // Eco 直通无 Composer 时必须切回 AgX，防止高光过曝死白
      this.renderer.toneMapping = THREE.AgXToneMapping;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(this.width, this.height, false);
    }

    this.moodRig.setQuality(cfg.shadowMapSize, cfg.particleCount, dpr);
    if (this.tierBtnEl) {
      this.tierBtnEl.textContent = cfg.label;
    }
  }

  private syncViewportSize(): void {
    if (!this.stageEl || !this.renderer || !this.camera) return;
    const rect = this.stageEl.getBoundingClientRect();
    const w = Math.max(80, Math.round(rect.width || this.stageSizeOverride || 186));
    const h = Math.max(80, Math.round(rect.height || this.stageSizeOverride || 186));
    this.width = w;
    this.height = h;

    const aspect = w / h;
    this.camera.aspect = aspect;
    // 四周留足 ~20% Safe Padding，确保光晕自然衰减不切边
    const targetHalfHeight = 0.255;
    const targetHalfWidth = 0.24;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const distV = targetHalfHeight / Math.tan(vFovRad * 0.5);
    const distH = targetHalfWidth / (Math.tan(vFovRad * 0.5) * Math.max(0.5, aspect));
    const camDist = Math.max(distV, distH);
    this.camera.position.set(0, 0.21, camDist);
    this.camera.lookAt(0, 0.165, 0);
    this.camera.updateProjectionMatrix();

    const cfg = QUALITY_TIERS[this.currentTier];
    const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxDpr);
    this.currentDpr = dpr;
    if (this.bloomPipeline) {
      this.bloomPipeline.setSize(w, h, dpr);
    } else {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
    }
  }

  private bindEvents(): void {
    if (!this.stageEl || !this.rootEl || !this.canvas) return;

    this.stageEl.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onWindowPointerMove, { passive: true });
    window.addEventListener("pointerup", this.onWindowPointerUp);
    window.addEventListener("focus", this.onWindowFocus);
    window.addEventListener("blur", this.onWindowBlur);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.canvas.addEventListener("webglcontextlost", this.onContextLost, false);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.syncViewportSize());
      this.resizeObserver.observe(this.stageEl);
    }

    this.accBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cycleAccessory();
    });
    this.lightBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cycleCompanionLight();
    });
    this.tierBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cycleQualityTier();
    });
    this.rootEl.querySelector<HTMLButtonElement>('[data-p3d="spin"]')?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.showcaseToggled) {
        this.resetView();
      } else {
        this.triggerShowcaseSpin();
      }
      this.showcaseToggled = !this.showcaseToggled;
    });
    this.rootEl.querySelector<HTMLButtonElement>('[data-p3d="mode2d"]')?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.onSwitchTo2D?.();
    });
  }

  private unbindEvents(): void {
    this.stageEl?.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onWindowPointerMove);
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    window.removeEventListener("focus", this.onWindowFocus);
    window.removeEventListener("blur", this.onWindowBlur);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.canvas?.removeEventListener("webglcontextlost", this.onContextLost, false);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  private raycastHitArea(clientX: number, clientY: number): "head" | "cheek" | null {
    if (!this.stageEl || !this.camera || !this.rig) return null;
    const rect = this.stageEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);

    let closestDist = Infinity;
    let hitArea: "head" | "cheek" | null = null;
    const hitPoint = new THREE.Vector3();

    for (const proxy of HIT_PROXIES) {
      const parent = proxy.space === "head" ? this.rig.headPivot : this.rig.bodyPivot;
      this.tmpWorldCenter.copy(proxy.localCenter);
      parent.localToWorld(this.tmpWorldCenter);
      parent.getWorldScale(this.tmpWorldScale);
      const scaleMax = Math.max(this.tmpWorldScale.x, this.tmpWorldScale.y, this.tmpWorldScale.z);
      this.tmpSphere.set(this.tmpWorldCenter, proxy.radius * scaleMax);

      if (this.raycaster.ray.intersectSphere(this.tmpSphere, hitPoint)) {
        const d = this.camera.position.distanceToSquared(hitPoint);
        if (d < closestDist) {
          closestDist = d;
          hitArea = proxy.area;
        }
      }
    }
    return hitArea;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const hit = this.raycastHitArea(e.clientX, e.clientY);
    this.pointerDown = true;
    this.dragStarted = false;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerDownArea = hit ?? (e.clientY - (this.stageEl?.getBoundingClientRect().top ?? 0) < this.height * 0.55 ? "head" : "cheek");
  };

  private onWindowPointerMove = (e: PointerEvent): void => {
    if (this.stageEl) {
      const rect = this.stageEl.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.45;
      this.pointerX = Math.max(-1, Math.min(1, (e.clientX - cx) / Math.max(rect.width * 0.95, 160)));
      this.pointerY = Math.max(-1, Math.min(1, (e.clientY - cy) / Math.max(rect.height * 0.95, 160)));
    }

    if (this.pointerDown && !this.dragStarted) {
      const moved = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      if (moved > 5) {
        this.dragStarted = true;
        this.tryStartTauriDrag();
      }
    }
  };

  private onWindowPointerUp = (e: PointerEvent): void => {
    if (!this.pointerDown) return;
    const wasDrag = this.dragStarted;
    const dist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
    const area = this.pointerDownArea;
    this.pointerDown = false;
    this.dragStarted = false;
    this.pointerDownArea = null;

    if (!wasDrag && dist <= 5 && area) {
      this.rig?.triggerPatBounce(area === "head" ? 1.15 : 0.9);
      this.emitTouch(area);
    }
  };

  private tryStartTauriDrag(): void {
    if (!this.enableTauriDrag) return;
    const winAny = window as unknown as { __TAURI_INTERNALS__?: unknown };
    if (!winAny.__TAURI_INTERNALS__) return;
    // 绝不调 set_ignore_cursor_events(true)，且提前复位 pointerDown 防拖拽后状态卡死
    this.pointerDown = false;
    this.dragStarted = false;
    this.pointerDownArea = null;
    void import("@tauri-apps/api/window")
      .then((mod) => mod.getCurrentWindow().startDragging())
      .catch(() => {});
  }

  private emitTouch(basePart: "head" | "cheek"): void {
    const now = Date.now();
    this.pokeTimestamps = this.pokeTimestamps.filter((t) => now - t < 2400);
    this.pokeTimestamps.push(now);

    const part: PetHitArea = this.pokeTimestamps.length >= 4 ? "poke_spam" : basePart;
    if (part === "poke_spam") {
      this.pokeTimestamps = [];
      this.rig?.triggerPatBounce(1.55);
      this.showMiniToast("抓到你的光标啦，不许跑 ♡");
    }
    this.touchHandler?.(part);
  }

  private showMiniToast(text: string): void {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.remove("hidden");
    if (this.toastTimerId !== null) window.clearTimeout(this.toastTimerId);
    this.toastTimerId = window.setTimeout(() => {
      this.toastEl?.classList.add("hidden");
    }, 2200);
  }

  private onWindowFocus = (): void => {
    this.focused = true;
    this.ensureLoopRunning();
  };

  private onWindowBlur = (): void => {
    this.focused = false;
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.stopLoop();
    } else {
      this.lastLoopMs = performance.now();
      this.ensureLoopRunning();
    }
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.stopLoop();
    this.onFallbackTo2D?.("webglcontextlost");
  };

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private ensureLoopRunning(): void {
    if (!this.mounted || this.disposed || this.contextLost) return;
    if (document.hidden || this.pausedByFullscreen) return;
    if (this.rafId === null) {
      this.lastLoopMs = performance.now();
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  private loop = (nowMs: number): void => {
    this.rafId = null;
    if (!this.mounted || this.disposed || this.contextLost) return;

    const targetFps = resolveTargetFps({
      tier: this.currentTier,
      hidden: document.hidden,
      focused: this.focused,
      isTyping: this.isTyping,
      pausedByFullscreen: this.pausedByFullscreen,
    });

    if (targetFps <= 0) {
      // 失焦 Eco(0fps) 或全屏暂停时不渲染，仅在 visible 且非全屏时低频监听唤醒
      return;
    }

    const minFrameMs = 1000 / targetFps;
    if (nowMs - this.lastRenderMs >= minFrameMs - 1.5) {
      const dt = Math.min(0.08, Math.max(0.001, (nowMs - this.lastLoopMs) / 1000));
      const renderDelta = nowMs - this.lastRenderMs;
      this.lastRenderMs = nowMs;
      this.lastLoopMs = nowMs;

      if (renderDelta > 0 && renderDelta < 1000) {
        const instFps = 1000 / renderDelta;
        this.emaFps = this.emaFps === 0 ? instFps : this.emaFps * 0.88 + instFps * 0.12;
      }

      this.renderSingleFrame(dt);
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private renderSingleFrame(dt: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.rig || !this.moodRig || !this.palette || !this.socketRegistry) {
      return;
    }
    this.elapsedSec += dt;
    this.audioPulseLevel *= Math.exp(-Math.max(0, dt) * 6.0);

    const moodOut = this.moodRig.update(this.elapsedSec, dt, this.heartRate);
    // 催产素轻微增幅腮红柔度，皮质醇增强高光紧张感
    const oxytocinBoost = (Math.max(0, Math.min(100, this.hormones.oxytocin)) - 50) / 260;
    const cortisolTint = Math.max(0, Math.min(100, this.hormones.cortisol)) / 500;
    this.palette.setBlushOpacity(moodOut.blushOpacity + oxytocinBoost, moodOut.blushTintHex);
    this.palette.setFurMoodTint(
      moodOut.sssColorHex,
      moodOut.rimColorHex,
      moodOut.sssStrength + cortisolTint,
      moodOut.rimStrength,
    );

    this.rig.update(this.elapsedSec, dt, {
      mood: this.currentMood,
      heartRate: this.heartRate,
      pointerX: this.pointerX,
      pointerY: this.pointerY,
      isTyping: this.isTyping,
      hideDefaultBow: this.socketRegistry.shouldHideDefaultBow(this.currentAccessory),
    });

    this.socketRegistry.update(this.elapsedSec, this.heartRate, this.audioPulseLevel);

    if (this.bloomPipeline) {
      this.bloomPipeline.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private syncDomState(): void {
    if (this.typingEl) {
      this.typingEl.classList.toggle("hidden", !this.isTyping);
    }
    if (this.accBtnEl) {
      this.accBtnEl.textContent = ACCESSORY_LIST.find((a) => a.id === this.currentAccessory)?.icon ?? "🎀";
    }
    if (this.lightBtnEl) {
      this.lightBtnEl.textContent = COMPANION_ICON[this.currentCompanion];
    }
    if (this.tierBtnEl) {
      this.tierBtnEl.textContent = QUALITY_TIERS[this.currentTier].label;
    }
  }

  // ===== 标准 PetRenderer 接口 =====

  setState(state: PetVisualState): void {
    const prevMood = this.currentMood;
    this.currentMood = state.mood;
    this.hormones = { ...state.hormones };
    this.isTyping = Boolean(state.isTyping);
    if (typeof state.heartRate === "number" && state.heartRate > 0) {
      this.heartRate = state.heartRate;
    }
    if (state.pendant && state.pendant !== this.currentPendant) {
      this.setPendant(state.pendant);
    }
    this.moodRig?.setMood(state.mood);
    if (prevMood !== state.mood) {
      this.rig?.triggerMoodSwitchBounce();
    }
    this.syncDomState();
    this.ensureLoopRunning();
  }

  onTouch(handler: (part: PetHitArea) => void): void {
    this.touchHandler = handler;
  }

  unmount(): void {
    this.disposed = true;
    this.mounted = false;
    this.stopLoop();
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
      this.toastTimerId = null;
    }
    this.unbindEvents();

    this.bloomPipeline?.dispose();
    this.bloomPipeline = null;

    this.socketRegistry?.dispose();
    this.socketRegistry = null;

    this.rig?.dispose();
    this.rig = null;

    this.moodRig?.dispose();
    this.moodRig = null;

    this.palette?.dispose();
    this.palette = null;

    this.studioEnv?.dispose();
    this.studioEnv = null;

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;

    if (this.container) {
      this.container.innerHTML = "";
      this.container = null;
    }
    this.rootEl = null;
    this.stageEl = null;
    this.canvas = null;
    this.typingEl = null;
    this.toastEl = null;
    this.accBtnEl = null;
    this.lightBtnEl = null;
    this.tierBtnEl = null;
  }

  // ===== 可选扩展方法（对齐 App.tsx 与 Sculta 热重载） =====

  /**
   * 同步拍立得截图：立即同步渲染一帧后拷贝到离屏 2D Canvas，无需 preserveDrawingBuffer。
   */
  captureFrameCanvas(): HTMLCanvasElement | null {
    if (!this.renderer || !this.canvas || this.contextLost) return null;
    this.renderSingleFrame(0);

    const out = document.createElement("canvas");
    out.width = Math.max(1, this.canvas.width || Math.round(this.width * this.currentDpr));
    out.height = Math.max(1, this.canvas.height || Math.round(this.height * this.currentDpr));
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(this.canvas, 0, 0, out.width, out.height);
    return out;
  }

  applyAudioPulse(peak: number, beat: boolean, _event?: string, accent?: string): void {
    const safePeak = Math.max(0, Math.min(1, peak));
    this.audioPulseLevel = Math.max(this.audioPulseLevel, beat ? safePeak : safePeak * 0.45);
    this.moodRig?.applyAudioPulse(safePeak, beat, accent);
    if (beat && safePeak > 0.55) {
      this.rig?.triggerPatBounce(0.32 * safePeak);
    }
  }

  setPendant(id: PendantId): void {
    this.currentPendant = id;
    if (this.socketRegistry) {
      void this.socketRegistry.setPendant(id);
    }
  }

  setAccessory(id: AccessoryId): void {
    this.currentAccessory = id;
    this.syncDomState();
    if (this.socketRegistry) {
      void this.socketRegistry.setAccessory(id);
    }
    this.onAccessoryChange?.(id);
  }

  cycleAccessory(): AccessoryId {
    const idx = ACCESSORY_LIST.findIndex((a) => a.id === this.currentAccessory);
    const next = ACCESSORY_LIST[(idx + 1) % ACCESSORY_LIST.length].id;
    this.setAccessory(next);
    this.rig?.triggerPatBounce(0.55);
    return next;
  }

  setCompanionLight(id: CompanionLightId): void {
    this.currentCompanion = id;
    this.syncDomState();
    if (this.socketRegistry) {
      void this.socketRegistry.setCompanionLight(id);
    }
    this.onCompanionChange?.(id);
  }

  cycleCompanionLight(): CompanionLightId {
    const idx = COMPANION_ORDER.indexOf(this.currentCompanion);
    const next = COMPANION_ORDER[(idx + 1) % COMPANION_ORDER.length];
    this.setCompanionLight(next);
    return next;
  }

  setQualityTier(tier: QualityTier): void {
    this.applyQualityTierConfig(tier);
    this.syncDomState();
    this.onTierChange?.(tier);
    this.renderSingleFrame(0);
    this.ensureLoopRunning();
  }

  cycleQualityTier(): QualityTier {
    const next = nextQualityTier(this.currentTier);
    this.setQualityTier(next);
    this.showMiniToast(`画质：${QUALITY_TIERS[next].label}`);
    return next;
  }

  async loadCustomPropBytes(socket: PropSocketId, bytes: ArrayBuffer, label?: string): Promise<void> {
    if (!this.socketRegistry || !this.rig) {
      throw new Error("Pet3DRenderer is not mounted.");
    }
    await this.socketRegistry.loadCustomPropBytes(socket, bytes, label);
    if (socket === "socket_pedestal") {
      this.rig.setStandingElevation(this.socketRegistry.getPedestalTopY());
    }
    this.rig.triggerPatBounce(0.75);
    this.renderSingleFrame(0);
  }

  setPausedByFullscreen(paused: boolean): void {
    this.pausedByFullscreen = paused;
    if (paused) {
      this.stopLoop();
    } else {
      this.ensureLoopRunning();
    }
  }

  triggerShowcaseSpin(): void {
    this.rig?.triggerShowcaseSpin();
    this.ensureLoopRunning();
  }

  resetView(): void {
    this.rig?.resetShowcaseOrientation();
    this.pointerX = 0;
    this.pointerY = 0;
    this.ensureLoopRunning();
  }

  getDiagnostics(): PetRendererDiagnostics {
    const triangles = this.scene ? countTriangles(this.scene) : 0;
    return {
      tier: this.currentTier,
      triangles,
      fps: Math.round(this.emaFps * 10) / 10,
      usingFallbackMesh: this.rig ? this.rig.isUsingFallback() : true,
    };
  }
}
