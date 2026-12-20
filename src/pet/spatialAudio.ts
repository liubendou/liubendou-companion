/**
 * v0.14.0《破壁与呼吸》全局 3D 桌面空间声场状态引擎
 * - 维护实时屏幕方位 pan ∈ [-0.92, 0.92] 与遮挡度 occlusionRatio ∈ [0, 1]
 * - 提供纯函数 computeSpatialFilterFreq / resolveEffectivePan 供音频引擎与单元测试复用
 * - 无 DOM / Tauri 硬依赖，可在 Node.js 自测脚本中直接运行验证
 */
import type { PortalEdge, SpatialAudioPayload } from "../lib/v14Types";

export const SPATIAL_PAN_LIMIT = 0.92;
export const SPATIAL_FREQ_CLEAR_HZ = 20000;
export const SPATIAL_FREQ_OCCLUDED_HZ = 850;
const SPATIAL_ENABLED_STORAGE_KEY = "lbd_spatial_audio_enabled";

export interface SpatialAudioState {
  pan: number;
  occluded: boolean;
  occlusionRatio: number;
  screenXRatio: number;
  screenYRatio: number;
  enabled: boolean;
  source: SpatialAudioPayload["source"];
}

type SpatialListener = (state: SpatialAudioState) => void;

function readInitialEnabled(): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) return true;
    const raw = window.localStorage.getItem(SPATIAL_ENABLED_STORAGE_KEY);
    return raw === null ? true : raw !== "0";
  } catch {
    return true;
  }
}

const state: SpatialAudioState = {
  pan: 0,
  occluded: false,
  occlusionRatio: 0,
  screenXRatio: 0.5,
  screenYRatio: 0.5,
  enabled: readInitialEnabled(),
  source: "main",
};

const listeners = new Set<SpatialListener>();

function emit(): void {
  const snap = getSpatialAudioState();
  listeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      // ignore listener errors
    }
  });
}

export function clampSpatialPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  return Math.max(-SPATIAL_PAN_LIMIT, Math.min(SPATIAL_PAN_LIMIT, pan));
}

export function clampOcclusionRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0;
  return Math.max(0, Math.min(1, ratio));
}

/**
 * 遮挡低通截止频率映射（指数平滑曲线）
 * - 0.0 -> 20000 Hz（清亮直达声）
 * - 1.0 -> 850 Hz（隔着窗口/玻璃的闷音）
 */
export function computeSpatialFilterFreq(occlusionRatio: number): number {
  const r = clampOcclusionRatio(occlusionRatio);
  const freq = SPATIAL_FREQ_CLEAR_HZ * Math.pow(SPATIAL_FREQ_OCCLUDED_HZ / SPATIAL_FREQ_CLEAR_HZ, r);
  return Math.round(Math.max(SPATIAL_FREQ_OCCLUDED_HZ, Math.min(SPATIAL_FREQ_CLEAR_HZ, freq)));
}

/** 穿屏边缘锁定极端声相（右缘 +0.92 / 左缘 -0.92） */
export function computePortalEdgePan(edge: PortalEdge): number {
  return edge === "right" ? SPATIAL_PAN_LIMIT : -SPATIAL_PAN_LIMIT;
}

/**
 * 解析当前最终生效的立体声声相 pan
 * - 仅当调用方未显式传入 pan（undefined 或 NaN）且启用空间声场时，自动拾取屏幕实时 pan
 * - 若调用方显式传入任意数值（包括 0 表示严格居中，或 ±0.92 表示穿屏边缘），严格尊重显式值
 */
export function resolveEffectivePan(explicitPan?: number): number {
  const hasExplicit = typeof explicitPan === "number" && Number.isFinite(explicitPan);
  if (!state.enabled) {
    return hasExplicit ? clampSpatialPan(explicitPan) : 0;
  }
  if (hasExplicit) {
    return clampSpatialPan(explicitPan);
  }
  return clampSpatialPan(state.pan);
}

export function getEffectiveOcclusionRatio(): number {
  if (!state.enabled) return 0;
  if (state.occluded) {
    return state.occlusionRatio > 0 ? clampOcclusionRatio(state.occlusionRatio) : 1;
  }
  return clampOcclusionRatio(state.occlusionRatio);
}

export function getSpatialAudioState(): SpatialAudioState {
  return { ...state };
}

export function isSpatialAudioEnabled(): boolean {
  return state.enabled;
}

export function setSpatialAudioEnabled(enabled: boolean): void {
  state.enabled = Boolean(enabled);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(SPATIAL_ENABLED_STORAGE_KEY, state.enabled ? "1" : "0");
    }
  } catch {
    // ignore storage errors
  }
  emit();
}

export function updateSpatialAudioState(payload: Partial<SpatialAudioPayload>): SpatialAudioState {
  if (typeof payload.pan === "number") {
    state.pan = clampSpatialPan(payload.pan);
  }
  if (typeof payload.occluded === "boolean") {
    state.occluded = payload.occluded;
  }
  if (typeof payload.occlusion_ratio === "number") {
    state.occlusionRatio = clampOcclusionRatio(payload.occlusion_ratio);
  }
  if (typeof payload.screen_x_ratio === "number" && Number.isFinite(payload.screen_x_ratio)) {
    state.screenXRatio = Math.max(0, Math.min(1, payload.screen_x_ratio));
  }
  if (typeof payload.screen_y_ratio === "number" && Number.isFinite(payload.screen_y_ratio)) {
    state.screenYRatio = Math.max(0, Math.min(1, payload.screen_y_ratio));
  }
  if (payload.source) {
    state.source = payload.source;
  }
  emit();
  return getSpatialAudioState();
}

export function resetSpatialAudioState(): void {
  state.pan = 0;
  state.occluded = false;
  state.occlusionRatio = 0;
  state.screenXRatio = 0.5;
  state.screenYRatio = 0.5;
  state.source = "main";
  emit();
}

export function onSpatialAudioChange(listener: SpatialListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
