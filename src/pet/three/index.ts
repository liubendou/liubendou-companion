export { Pet3DRenderer, type Pet3DOptions } from "./Pet3DRenderer";
export {
  QUALITY_TIERS,
  QUALITY_TIER_ORDER,
  resolveTargetFps,
  nextQualityTier,
  type QualityTierConfig,
  type FrameBudgetInput,
} from "./qualityTiers";
export {
  PremultiplyAlphaSafeEffect,
  createAlphaSafeBloomPipeline,
  type AlphaSafeBloomPipeline,
} from "./alphaSafeBloom";
export {
  createStudioSoftboxEnv,
  createMaterialPalette,
  type MaterialPalette,
  type StudioEnvBundle,
} from "./materialPresets";
export { BlindBoxRig, type PresetManifest, type SocketTransformSpec } from "./blindBoxRig";
export { SocketRegistry } from "./socketRegistry";
export { MoodLightingRig } from "./moodLighting";
export {
  loadGlbFromUrl,
  loadGlbFromBytes,
  normalizeObjectToSocket,
  disposeObject3D,
  countTriangles,
} from "./propLoader";
export {
  VRM_SOCKET_TO_HUMANOID,
  MOOD_TO_VRM_EXPRESSION,
  createUnavailableVrmLoader,
  type VrmAvatarAdapter,
  type VrmSlotLoader,
  type VrmHumanoidBoneName,
} from "./vrmSlot";
