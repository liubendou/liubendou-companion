export type SpatialAudioSource = "roamer" | "peek" | "note" | "main" | "portal";

export interface SpatialAudioPayload {
  source: SpatialAudioSource;
  pan: number;
  occluded: boolean;
  occlusion_ratio: number;
  screen_x_ratio: number;
  screen_y_ratio: number;
}

export type PortalPhase =
  | "squeeze"
  | "depart"
  | "in_phone"
  | "timeout_bonk"
  | "returning"
  | "arrived";

export type PortalEdge = "left" | "right";

export interface PortalTransitionPayload {
  phase: PortalPhase;
  edge: PortalEdge;
  y_ratio: number;
  squeeze: number;
  note_preview?: string;
  latency_ms?: number;
  portal_id: string;
}

export interface PortalStatus {
  in_phone: boolean;
  edge: string;
  portal_id: string;
  last_latency_ms: number;
  paired: boolean;
}

export interface V14FxConfig {
  beat_ripple_enabled: boolean;
  spatial_audio_enabled: boolean;
  breath_fog_win32: boolean;
}
