import type { QualityTier } from "../types";

export interface QualityTierConfig {
  readonly tier: QualityTier;
  readonly label: string;
  readonly maxDpr: number;
  readonly targetFps: number;
  readonly unfocusedFps: number;
  readonly typingFpsCap: number;
  readonly shadowMapSize: number;
  readonly particleCount: number;
  readonly bloom: boolean;
  readonly enableSssWrap: boolean;
  readonly enableMicroRoughness: boolean;
  readonly useTransmission: boolean;
  readonly glowAlphaGain: number;
  readonly vramBudgetMb: number;
}

export const QUALITY_TIER_ORDER: readonly QualityTier[] = ["eco", "balanced", "ultra"];

export const QUALITY_TIERS: Record<QualityTier, QualityTierConfig> = {
  eco: {
    tier: "eco",
    label: "省电",
    maxDpr: 1.0,
    targetFps: 20,
    unfocusedFps: 0,
    typingFpsCap: 20,
    shadowMapSize: 0,
    particleCount: 0,
    bloom: false,
    enableSssWrap: true,
    enableMicroRoughness: false,
    useTransmission: false,
    glowAlphaGain: 0.0,
    vramBudgetMb: 55,
  },
  balanced: {
    tier: "balanced",
    label: "均衡",
    maxDpr: 1.5,
    targetFps: 30,
    unfocusedFps: 10,
    typingFpsCap: 24,
    shadowMapSize: 1024,
    particleCount: 28,
    bloom: true,
    enableSssWrap: true,
    enableMicroRoughness: true,
    useTransmission: false,
    glowAlphaGain: 0.95,
    vramBudgetMb: 120,
  },
  ultra: {
    tier: "ultra",
    label: "电影",
    maxDpr: 1.5,
    targetFps: 60,
    unfocusedFps: 15,
    typingFpsCap: 24,
    shadowMapSize: 2048,
    particleCount: 72,
    bloom: true,
    enableSssWrap: true,
    enableMicroRoughness: true,
    useTransmission: false,
    glowAlphaGain: 0.95,
    vramBudgetMb: 210,
  },
};

export interface FrameBudgetInput {
  tier: QualityTier;
  hidden: boolean;
  focused: boolean;
  isTyping: boolean;
  pausedByFullscreen: boolean;
}

export function resolveTargetFps(input: FrameBudgetInput): number {
  if (input.hidden || input.pausedByFullscreen) return 0;
  const cfg = QUALITY_TIERS[input.tier];
  let fps = input.focused ? cfg.targetFps : cfg.unfocusedFps;
  if (fps <= 0) return 0;
  if (input.isTyping) {
    fps = Math.min(fps, cfg.typingFpsCap);
  }
  return fps;
}

export function nextQualityTier(current: QualityTier): QualityTier {
  const idx = QUALITY_TIER_ORDER.indexOf(current);
  return QUALITY_TIER_ORDER[(idx + 1) % QUALITY_TIER_ORDER.length];
}
