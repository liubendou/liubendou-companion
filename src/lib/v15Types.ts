export interface V15Config {
  dwm_mirror_enabled: boolean;
  dream_capsule_enabled: boolean;
  close_rescue_enabled: boolean;
}

export interface DwmMirrorStatus {
  active: boolean;
  source_title: string;
  width: number;
  height: number;
  remaining_ms: number;
  blocked_reason: string;
}

export interface DwmMirrorEvent {
  phase: "start" | "blocked" | "end";
  source_title: string;
  blocked_reason: string;
  width: number;
  height: number;
}

export interface CloseRescueEvent {
  window_title: string;
  demo: boolean;
}

export interface AmbientPaletteInfo {
  palette: [string, string, string];
  source: "vision_rgb" | "dwm_accent" | "night_fallback" | string;
  updated_at: number;
}

export interface DreamCapsuleMeta {
  is_capsule: boolean;
  palette: [string, string, string];
  dawn_stamp: string;
  palette_source: string;
  whisper_hint: string;
}
