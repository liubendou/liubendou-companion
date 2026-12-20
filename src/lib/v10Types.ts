export type BrainMode = "embedded" | "lan" | "api";

export interface BrainConfig {
  mode: BrainMode;
  lan_url: string;
  lan_model: string;
  lan_api_key: string;
  api_url: string;
  api_model: string;
  api_key: string;
  fallback_to_embedded: boolean;
}

export interface BrainTestResult {
  ok: boolean;
  latency_ms: number;
  detail: string;
}

export interface MemoryRecord {
  id: number;
  kind: string;
  content: string;
  pinned: boolean;
  weight: number;
  recall_count: number;
  created_at: string;
  last_recalled_at: string;
}

export interface DiagEntry {
  ts: string;
  level: "INFO" | "WARN" | "ERROR" | string;
  module: string;
  message: string;
}

export interface DiagOverview {
  app_version: string;
  channel: string;
  total_ram_mb: number;
  low_ram: boolean;
  db_path: string;
  total_messages: number;
  total_memories: number;
  pinned_memories: number;
  mtmd_present: boolean;
  mmproj_present?: boolean;
  engine: {
    state: string;
    backend: string;
    port: number;
    model_name: string;
    detail: string;
  };
  brain_label: string;
  open_windows: string[];
  logs: DiagEntry[];
}

export interface ChatStreamEvent {
  stream_id: number;
  text: string;
  done: boolean;
  aborted?: boolean;
}

export interface AudioMeterPulse {
  peak: number;
  beat: boolean;
  event: "none" | "beat_drop" | "sudden_silence" | "late_night_spike";
  source: "wasapi" | "fallback";
}

export interface DejaVuEcho {
  memory_id: number;
  days_ago: number;
  excerpt: string;
  source_kind: string;
}

export interface PolaroidReadyHint {
  reason: "deja_vu" | "hideseek" | "jealous_pause" | "story_finale" | "ledge_rescue";
  caption: string;
  os_line: string;
}

export interface SoulAxisState {
  shell: number;
  obsession: number;
  last_update_utc: string;
  daily_delta_shell?: number;
  daily_delta_obsession?: number;
}

export interface StoryArcStatus {
  active: boolean;
  arc_id: string;
  title: string;
  act: number;
  branch: string;
  anchor_fact: string;
  clues: string[];
  cooldown_until_utc: string;
  visited_mask: number;
  ending_mask?: number;
  latest_line: string;
}

export interface PassphraseRitual {
  phrase: string;
  effect: "break_cold_war" | "safe_harbor" | "recall_pinned";
  last_triggered_ts: number;
}

export interface RoamerStats {
  ledge_rescues: number;
  hideseek_wins: number;
}

export interface LayeredFxEvent {
  kind: string;
  phase: "start" | "bounce" | "catch" | "end";
  bounces: number;
}

export interface PagerCmdEvent {
  cmd: string;
  payload?: Record<string, unknown> | null;
  ts: number;
}

export interface WeeklyReportData {
  week_key: string;
  generated_at: string;
  total_chats_7d: number;
  late_night_count: number;
  top_song_title: string;
  top_song_artist: string;
  top_song_plays: number;
  repair_count_7d: number;
  ledge_rescues: number;
  hideseek_wins: number;
  rps_wins: number;
  rps_cheats_caught: number;
  top_memory_excerpt: string;
  top_memory_recalls: number;
  ending_count: number;
  dominant_mood: string;
  heart_rate_bpm: number;
  verdict: string;
}

export interface LoftRpsStats {
  wins: number;
  losses: number;
  draws: number;
  cheats_caught: number;
  snacks_fed: number;
}
