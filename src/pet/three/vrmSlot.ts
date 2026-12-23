import type * as THREE from "three";
import type { MoodKey, PropSocketId } from "../types";

/**
 * VRM 1.0 升级预留插槽规范（Phase 4 可无缝接入 @pixiv/three-vrm 3.x）。
 *
 * 当前 Phase 1–2 使用路线 A（Sculta 零版权 Q 版盲盒马尔济斯分件手办 + Pivot 关节树），
 * 本模块仅定义未来拟人/高模 VRM 1.0 的 Humanoid 骨骼与表情映射契约，
 * 不引入 @pixiv/three-vrm 依赖，确保首包零额外开销。
 */

export type VrmHumanoidBoneName =
  | "head"
  | "neck"
  | "leftUpperArm"
  | "rightUpperArm"
  | "rightHand"
  | "chest"
  | "hips";

export const VRM_SOCKET_TO_HUMANOID: Record<
  PropSocketId,
  {
    bone: VrmHumanoidBoneName | "scene_root";
    offset: readonly [number, number, number];
    scale: number;
  }
> = {
  socket_head_top: { bone: "head", offset: [0, 0.16, 0.01], scale: 1.0 },
  socket_eye_bridge: { bone: "head", offset: [0, 0.04, 0.095], scale: 1.0 },
  socket_neck_collar: { bone: "neck", offset: [0, -0.02, 0.06], scale: 1.0 },
  socket_hand_r: { bone: "rightHand", offset: [0, 0.01, 0.03], scale: 0.85 },
  socket_orbit_companion: { bone: "scene_root", offset: [0.16, 0.25, 0.02], scale: 1.0 },
  socket_pedestal: { bone: "scene_root", offset: [0, 0, 0], scale: 1.0 },
};

export const MOOD_TO_VRM_EXPRESSION: Record<
  MoodKey,
  {
    preset: "neutral" | "happy" | "angry" | "sad" | "relaxed" | "surprised";
    weight: number;
    blinkRate: number;
    blushWeight: number;
  }
> = {
  happy: { preset: "happy", weight: 0.9, blinkRate: 0.26, blushWeight: 0.45 },
  tsundere: { preset: "angry", weight: 0.42, blinkRate: 0.22, blushWeight: 0.55 },
  yandere: { preset: "surprised", weight: 0.35, blinkRate: 0.1, blushWeight: 0.65 },
  shy: { preset: "relaxed", weight: 0.65, blinkRate: 0.35, blushWeight: 0.95 },
  pout: { preset: "sad", weight: 0.58, blinkRate: 0.2, blushWeight: 0.28 },
  sleepy: { preset: "relaxed", weight: 0.92, blinkRate: 0.85, blushWeight: 0.2 },
};

export interface VrmAvatarAdapter {
  readonly kind: "vrm-1.0";
  readonly root: THREE.Group;
  getSocketAnchor(socket: PropSocketId): THREE.Object3D | null;
  applyMood(mood: MoodKey, heartRate: number, dt: number): void;
  update(timeSec: number, dt: number, pointerX: number, pointerY: number): void;
  dispose(): void;
}

export interface VrmSlotLoader {
  loadFromBytes(bytes: ArrayBuffer, label?: string): Promise<VrmAvatarAdapter>;
  loadFromUrl(url: string): Promise<VrmAvatarAdapter>;
}

/**
 * 占位守卫：当前版本未内置 @pixiv/three-vrm，显式抛错以便上层平滑回退路线 A 盲盒或 2.5D。
 */
export function createUnavailableVrmLoader(): VrmSlotLoader {
  const err = () =>
    Promise.reject(
      new Error("VRM 1.0 slot is reserved for optional @pixiv/three-vrm plugin (not bundled)."),
    );
  return {
    loadFromBytes: err,
    loadFromUrl: err,
  };
}
