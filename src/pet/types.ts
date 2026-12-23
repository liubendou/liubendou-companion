import type { AccessoryId, PendantId } from "./accessories";

export type MoodKey = "tsundere" | "yandere" | "shy" | "pout" | "happy" | "sleepy";

export type PetHitArea = "head" | "cheek" | "poke_spam";

export type PetRenderMode = "2.5d" | "3d";

export type QualityTier = "eco" | "balanced" | "ultra";

export type CompanionLightId = "none" | "star" | "cloud";

export type PropSocketId =
  | "socket_head_top"
  | "socket_eye_bridge"
  | "socket_neck_collar"
  | "socket_hand_r"
  | "socket_orbit_companion"
  | "socket_pedestal";

export interface PetRendererDiagnostics {
  tier: QualityTier;
  triangles: number;
  fps: number;
  usingFallbackMesh: boolean;
}

export interface HormoneSnapshot {
  dopamine: number;
  oxytocin: number;
  serotonin: number;
  cortisol: number;
  adrenaline: number;
  endorphin: number;
  melatonin: number;
  intimacy: number;
  mood: MoodKey;
  streak_coax: number;
  cold_war_lock: number;
}

export interface PetVisualState {
  mood: MoodKey;
  hormones: HormoneSnapshot;
  isTyping: boolean;
  bubbleText?: string;
  heartRate?: number;
  activeBuff?: string | null;
  pendant?: PendantId;
  coldWarLock?: number;
  cortisol?: number;
  beatAccent?: string;
  frostEnabled?: boolean;
}

/**
 * 可插拔桌宠标准接口（Pet Plugin Contract）
 * 你后续研究好的 Live2D / Spine / VRM / 像素桌宠，只要实现此接口即可无缝替换默认桌宠
 */
export interface PetRenderer {
  readonly id: string;
  readonly name: string;
  mount(container: HTMLElement): void;
  setState(state: PetVisualState): void;
  onTouch(handler: (part: PetHitArea) => void): void;
  unmount(): void;
  captureFrameCanvas?(): HTMLCanvasElement | null;
  applyAudioPulse?(peak: number, beat: boolean, event?: string, accent?: string): void;
  setPendant?(id: PendantId): void;
  setAccessory?(id: AccessoryId): void;
  setCompanionLight?(id: CompanionLightId): void;
  setQualityTier?(tier: QualityTier): void;
  loadCustomPropBytes?(socket: PropSocketId, bytes: ArrayBuffer, label?: string): Promise<void>;
  getDiagnostics?(): PetRendererDiagnostics;
}
