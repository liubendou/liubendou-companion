export interface CorkPin {
  kind: "secret" | "note" | string;
  snippet: string;
  date: string;
}

export interface ParallelActivity {
  id: number;
  activity: string;
  detail: string;
  mood: string;
  duration_min: number;
  created_at: string;
}

export interface RoomSummary {
  level: number;
  level_title: string;
  next_level_messages: number;
  total_messages: number;
  trust_base: number;
  highlights_count: number;
  secrets_count: number;
  diaries_count: number;
  exchange_completed: number;
  reminders_count: number;
  unread_drafts: number;
  total_dreams: number;
  ready_capsules: number;
  sealed_capsules: number;
  next_capsule_days: number | null;
  unread_postcards: number;
  star_count: number;
  total_unread: number;
  paired: boolean;
  pins: CorkPin[];
  latest_activity: ParallelActivity | null;
}

export interface DreamItem {
  id: number;
  title: string;
  content: string;
  mood: string;
  is_draft: boolean;
  is_read: boolean;
  created_at: string;
}

export interface StarNode {
  id: string;
  kind: string;
  label: string;
  detail: string;
  emotion: string;
  weight: number;
  created_at: string;
}

export interface StarEdge {
  from: string;
  to: string;
  relation: string;
  strength: number;
}

export interface ConstellationGraph {
  nodes: StarNode[];
  edges: StarEdge[];
  dream_count: number;
  last_dream_at: string | null;
}

export interface TimeCapsule {
  id: number;
  title: string;
  user_letter: string;
  his_promise: string;
  sealed_at: string;
  unlock_at: string;
  opened_at: string | null;
  can_open: boolean;
  remaining_sec: number;
}

export interface SyncStatus {
  paired: boolean;
  mailbox_short: string;
  pager_url: string;
  friend_code: string;
  friend_visit_enabled: boolean;
  last_sync_at: string | null;
  unread_postcards: number;
  relay_reachable: boolean;
}

export interface SyncResult {
  merged_count: number;
  from_other_device: boolean;
  synced_at: string;
}

export interface FriendPostcard {
  id: number;
  from_name: string;
  message: string;
  mood: string;
  received_at: string;
  seen: boolean;
}

export interface RoamerFrame {
  state: "patrol" | "jump" | "perch" | "dragged" | "sleep" | "runaway" | "yarn";
  facing: number;
  mood: string;
  bpm: number;
  squash_x: number;
  squash_y: number;
  swing_deg: number;
  gaze_x: number;
  gaze_y: number;
  bubble: string | null;
  bubble_seq: number;
  carrying_note: boolean;
  note_text: string | null;
  paw_seq: number;
  asleep: boolean;
  listening?: boolean;
  bundle?: boolean;
  yarn_x?: number | null;
  yarn_y?: number | null;
}

export interface PolaroidItem {
  id: number;
  title: string;
  data_url: string;
  caption: string;
  created_at: string;
}

export type PrankLevel = "off" | "gentle" | "tsundere" | "chaos";

export interface DesktopSettings {
  prank_level: PrankLevel;
  island_enabled: boolean;
  room_wallpaper_enabled: boolean;
  accent_sync_enabled: boolean;
  snap_enabled: boolean;
  accent_hex: string | null;
  boss_hidden: boolean;
}
