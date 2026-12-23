import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Toaster, toast } from "sonner";
import confetti from "canvas-confetti";
import {
  Activity,
  Camera,
  Download,
  Eye,
  Flame,
  Footprints,
  Gift,
  Home,
  MessageCircleHeart,
  Minus,
  Music2,
  SendHorizonal,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from "lucide-react";

import "./pet/maltesePet.css";
import { MaltesePetRenderer } from "./pet/MaltesePetRenderer";
import { ACCESSORY_LIST, PENDANT_LIST, type AccessoryId, type PendantId } from "./pet/accessories";
import { renderPolaroidCardDataUrl } from "./pet/polaroidCard";
import { PetSoundEngine } from "./pet/soundFx";
import { setSpatialAudioEnabled, updateSpatialAudioState } from "./pet/spatialAudio";
import { StreamingVoiceCursor } from "./pet/voiceSynth";
import type {
  CompanionLightId,
  HormoneSnapshot,
  MoodKey,
  PetHitArea,
  PetRenderMode,
  PetRenderer,
  PetVisualState,
  PropSocketId,
  QualityTier,
} from "./pet/types";
import { BorderBeam } from "./components/ui/BorderBeam";
import { MagneticButton } from "./components/ui/MagneticButton";
import { SpotlightCard } from "./components/ui/SpotlightCard";
import { NumberTicker } from "./components/ui/NumberTicker";
import { HeartbeatBar } from "./components/HeartbeatBar";
import { ChatBubble, type ChatItem } from "./components/ChatBubble";
import {
  SecretVaultDrawer,
  type DiaryEntryItem,
  type HighlightItem,
  type IdiolectItem,
  type InterceptedSecretItem,
  type ReminderItem,
  type VaultTab,
} from "./components/SecretVaultDrawer";
import { SecretExchangeModal } from "./components/SecretExchangeModal";
import { CoPresenceOverlay } from "./components/CoPresenceOverlay";
import {
  UpdateModal,
  type UpdateInfo,
  type UpdateProgress,
} from "./components/UpdateModal";
import { StareGameOverlay } from "./components/StareGameOverlay";
import { CreepingRibbons } from "./components/CreepingRibbons";
import {
  MILESTONE_CATALOG,
  MilestoneCinemaModal,
  type MilestoneEvent,
} from "./components/MilestoneCinemaModal";
import { HisRoomView } from "./components/HisRoomView";
import { StarMapModal } from "./components/StarMapModal";
import { DreamsModal, TimeCapsuleModal } from "./components/DreamsAndCapsulesModals";
import { SyncPagerModal } from "./components/SyncPagerModal";
import { HormonePopover } from "./components/HormonePopover";
import { PolaroidCaptureModal } from "./components/PolaroidCaptureModal";
import { WeeklyReportModal } from "./components/WeeklyReportModal";
import type {
  AudioMeterPulse,
  ChatStreamEvent,
  DejaVuEcho,
  PagerCmdEvent,
  PolaroidReadyHint,
  WeeklyReportData,
} from "./lib/v10Types";
import type {
  PortalTransitionPayload,
  SpatialAudioPayload,
  V14FxConfig,
} from "./lib/v14Types";
import type { CloseRescueEvent, DwmMirrorEvent } from "./lib/v15Types";
import type {
  ConstellationGraph,
  DesktopSettings,
  DreamItem,
  FriendPostcard,
  ParallelActivity,
  PolaroidItem,
  RoomSummary,
  SyncResult,
  SyncStatus,
  TimeCapsule,
} from "./lib/v7Types";
import { cn } from "./lib/cn";
import { useTauriEvents } from "./lib/useTauriEvents";

interface EngineStatus {
  state: string;
  backend: string;
  port: number;
  model_name: string;
  detail: string;
}

interface ForcedChoice {
  prompt: string;
  options: [string, string];
}

interface ReplyPayload {
  reply: string;
  inner_os: string;
  recalled_secret: string | null;
  mood: MoodKey;
  mood_label: string;
  hormones: HormoneSnapshot;
  from_llm: boolean;
  total_messages: number;
  unlocked_milestones: number[];
  milestone_triggered: MilestoneEvent | null;
  now_playing: string | null;
  media_repeat_count: number;
  secrets_count: number;
  heart_rate_bpm: number;
  interrogation_left: number;
  fake_block_remaining_sec: number;
  interrogation_event: string;
  glitch_event: boolean;
  forced_choice: ForcedChoice | null;
  active_buff: string | null;
  buff_remaining_sec: number;
  truth_serum_charges: number;
  celebration_event: boolean;
  learned_catchphrase: string | null;
  reminder_saved: string | null;
  trust_base: number;
  repair_count: number;
  brain_used?: string;
  aborted?: boolean;
  streamed?: boolean;
}

interface InitPayload {
  hormones: HormoneSnapshot;
  history: Array<{ role: string; content: string; mood: string; inner_os?: string }>;
  engine: EngineStatus;
  reunited: boolean;
  total_messages: number;
  unlocked_milestones: number[];
  now_playing: string | null;
  media_repeat_count: number;
  secrets_count: number;
  heart_rate_bpm: number;
  interrogation_left: number;
  fake_block_remaining_sec: number;
  fourth_wall_enabled: boolean;
  clipboard_peek_enabled: boolean;
  active_buff: string | null;
  buff_remaining_sec: number;
  truth_serum_charges: number;
  user_nickname: string;
  trust_base: number;
  repair_count: number;
  pending_repair_apology: string | null;
  app_version: string;
  channel: string;
  brain_label?: string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

const isTauri = Boolean(window.__TAURI_INTERNALS__);

const MOOD_VISUAL: Record<
  MoodKey,
  { beamFrom: string; beamTo: string; ambient: string }
> = {
  tsundere: {
    beamFrom: "#fb7185",
    beamTo: "#e5c07b",
    ambient: "rgba(244, 63, 94, 0.16)",
  },
  yandere: {
    beamFrom: "#e11d48",
    beamTo: "#881337",
    ambient: "rgba(225, 29, 72, 0.30)",
  },
  shy: {
    beamFrom: "#fda4af",
    beamTo: "#f5d08a",
    ambient: "rgba(251, 113, 133, 0.24)",
  },
  pout: {
    beamFrom: "#a78bfa",
    beamTo: "#4c1d95",
    ambient: "rgba(139, 92, 246, 0.18)",
  },
  happy: {
    beamFrom: "#f5d08a",
    beamTo: "#fb7185",
    ambient: "rgba(245, 208, 138, 0.20)",
  },
  sleepy: {
    beamFrom: "#818cf8",
    beamTo: "#312e81",
    ambient: "rgba(99, 102, 241, 0.18)",
  },
};

const INITIAL_HORMONES: HormoneSnapshot = {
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

async function invokeBackend<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 将较长回复拆成 2~3 条自然口语短句连发，保留括号动作完整性 */
function splitIntoHumanBursts(text: string): string[] {
  const trimmed = text.trim();
  if (Array.from(trimmed).length < 28) return [trimmed];
  const parts: string[] = [];
  let buf = "";
  let parenDepth = 0;
  const chars = Array.from(trimmed);
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === "（" || c === "(") parenDepth++;
    if ((c === "）" || c === ")") && parenDepth > 0) parenDepth--;
    buf += c;
    const isEnd = c === "。" || c === "！" || c === "？" || c === "\n";
    const nextIsQuote = chars[i + 1] === "”" || chars[i + 1] === "」";
    if (isEnd && !nextIsQuote && parenDepth === 0 && Array.from(buf.trim()).length >= 8) {
      parts.push(buf.trim());
      buf = "";
    }
  }
  if (buf.trim()) {
    if (parts.length > 0 && Array.from(buf.trim()).length < 5) {
      parts[parts.length - 1] += buf.trim();
    } else {
      parts.push(buf.trim());
    }
  }
  if (parts.length <= 1) return [trimmed];
  if (parts.length > 3) {
    return [parts[0], parts[1], parts.slice(2).join("")];
  }
  return parts;
}

const TABOO_REGEX = /别人|帅哥|美女|分手|卸载|删了|烦死|滚|下线|再见|你是\s*ai|只是程序/i;

const BUFF_META: Record<string, { label: string; color: string }> = {
  drunk: { label: "微醺撒娇中", color: "border-pink-400/40 bg-pink-500/15 text-pink-200" },
  lemon: { label: "醋精过载 ×3", color: "border-amber-300/45 bg-amber-500/15 text-amber-200" },
  fever: { label: "嘴硬生病中", color: "border-sky-300/40 bg-sky-500/15 text-sky-200" },
  cornered: { label: "面壁罚站中", color: "border-violet-400/40 bg-violet-500/15 text-violet-200" },
  stamp_penalty: { label: "归属红章惩罚（禁发敷衍词）", color: "border-rose-500/50 bg-rose-600/20 text-rose-200" },
};

const CORNER_PLEAS = [
  "……三分钟到了没？",
  "（偷偷回头瞄了你一眼）……我错了行不行？",
  "墙角好无聊……放我出来嘛。",
  "再不理我，我就要一直盯着这面墙生气了。",
];

const STORAGE_KEY_RENDER_MODE = "lbd_pet_render_mode";
const STORAGE_KEY_3D_TIER = "lbd_pet_3d_tier";
const STORAGE_KEY_3D_COMPANION = "lbd_pet_3d_companion";

const VALID_MOODS: readonly MoodKey[] = ["tsundere", "yandere", "shy", "pout", "happy", "sleepy"];
const VALID_TIERS: readonly QualityTier[] = ["eco", "balanced", "ultra"];
const VALID_COMPANIONS: readonly CompanionLightId[] = ["star", "cloud", "none"];
const VALID_SOCKETS: readonly PropSocketId[] = [
  "socket_head_top",
  "socket_eye_bridge",
  "socket_neck_collar",
  "socket_hand_r",
  "socket_orbit_companion",
  "socket_pedestal",
];

type DemoBgMode = "dark" | "light" | "pink" | "checker";

const DEMO_BG_STYLE: Record<DemoBgMode, React.CSSProperties> = {
  dark: { background: "#0d0a14" },
  light: { background: "#f8f5f2" },
  pink: { background: "#ffe4ec" },
  checker: {
    backgroundImage: "repeating-conic-gradient(#d4d4d8 0% 25%, #f4f4f5 0% 50%)",
    backgroundSize: "20px 20px",
  },
};

function parseRenderMode(value: string | null): PetRenderMode | null {
  if (value === "3d" || value === "2.5d") return value;
  return null;
}

function parseQualityTier(value: string | null): QualityTier | null {
  if (value && (VALID_TIERS as readonly string[]).includes(value)) return value as QualityTier;
  return null;
}

function parseCompanionLight(value: string | null): CompanionLightId | null {
  if (value && (VALID_COMPANIONS as readonly string[]).includes(value)) return value as CompanionLightId;
  return null;
}

function parseMoodKey(value: string | null): MoodKey | null {
  if (value && (VALID_MOODS as readonly string[]).includes(value)) return value as MoodKey;
  return null;
}

function parseAccessoryId(value: string | null): AccessoryId | null {
  if (value && ACCESSORY_LIST.some((a) => a.id === value)) return value as AccessoryId;
  return null;
}

function parsePendantId(value: string | null): PendantId | null {
  if (value && PENDANT_LIST.some((p) => p.id === value)) return value as PendantId;
  return null;
}

function parseDemoBg(value: string | null): DemoBgMode | null {
  if (value === "dark" || value === "light" || value === "pink" || value === "checker") return value;
  return null;
}

function readStoredString(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStoredString(key: string, value: string): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore quota / sandbox errors
  }
}

export const App: React.FC = () => {
  const previewParams = useMemo(() => {
    const empty = {
      renderMode: null as PetRenderMode | null,
      tier: null as QualityTier | null,
      demoMood: null as MoodKey | null,
      demoAcc: null as AccessoryId | null,
      demoPendant: null as PendantId | null,
      demoCompanion: null as CompanionLightId | null,
      demoBg: null as DemoBgMode | null,
    };
    if (typeof window === "undefined") return empty;
    const qs = new URLSearchParams(window.location.search);
    const pet3dRaw = qs.get("pet3d");
    return {
      renderMode: (pet3dRaw === "1" ? "3d" : pet3dRaw === "0" ? "2.5d" : null) as PetRenderMode | null,
      tier: parseQualityTier(qs.get("tier")),
      demoMood: parseMoodKey(qs.get("demoMood")),
      demoAcc: parseAccessoryId(qs.get("demoAcc")),
      demoPendant: parsePendantId(qs.get("demoPendant")),
      demoCompanion: parseCompanionLight(qs.get("demoCompanion")),
      demoBg: parseDemoBg(qs.get("demoBg")),
    };
  }, []);
  const [hormones, setHormones] = useState<HormoneSnapshot>(INITIAL_HORMONES);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [miniMode, setMiniMode] = useState(false);
  const [drawer, setDrawer] = useState<"none" | "hormones" | "vault" | "toys">("none");
  const [vaultTab, setVaultTab] = useState<VaultTab>("diary");
  const [bubbleText, setBubbleText] = useState<string | null>(null);
  const [totalMessages, setTotalMessages] = useState(0);
  const [unlockedMilestones, setUnlockedMilestones] = useState<number[]>([]);
  const [cinemaEvent, setCinemaEvent] = useState<MilestoneEvent | null>(null);
  const [engine, setEngine] = useState<EngineStatus>({
    state: "starting",
    backend: "detecting",
    port: 0,
    model_name: "",
    detail: "唤醒内置大脑中",
  });

  // v0.3.0 新增状态：实时心率、审讯室、假装拉黑、听歌同步、截获簿、秘密日记、自动更新
  const [heartRate, setHeartRate] = useState(86);
  const [interrogationLeft, setInterrogationLeft] = useState(0);
  const [fakeBlockSec, setFakeBlockSec] = useState(0);
  const [ghostTyping, setGhostTyping] = useState(false);
  const [nowPlaying, setNowPlaying] = useState<string | null>(null);
  const [mediaRepeatCount, setMediaRepeatCount] = useState(0);
  const [activeBuff, setActiveBuff] = useState<string | null>(null);
  const [buffSec, setBuffSec] = useState(0);
  const [truthSerum, setTruthSerum] = useState(0);
  const [liveTaboo, setLiveTaboo] = useState(false);
  const [glitchFlash, setGlitchFlash] = useState(false);
  const [forcedChoice, setForcedChoice] = useState<ForcedChoice | null>(null);
  const [stareOpen, setStareOpen] = useState(false);
  const [dodgeCount, setDodgeCount] = useState(0);
  const [dodgeOffset, setDodgeOffset] = useState({ x: 0, y: 0 });
  const maxDraftLenRef = useRef(0);
  const draftHadTabooRef = useRef(false);
  const lastDraftSnitchRef = useRef(0);
  const [secrets, setSecrets] = useState<InterceptedSecretItem[]>([]);
  const [idiolect, setIdiolect] = useState<IdiolectItem[]>([]);
  const [highlights, setHighlights] = useState<HighlightItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [userNickname, setUserNickname] = useState("");
  const [trustBase, setTrustBase] = useState(20);
  const [repairCount, setRepairCount] = useState(0);
  const [repairApology, setRepairApology] = useState<string | null>(null);
  const [farewellLine, setFarewellLine] = useState<string | null>(null);
  const [secretExchangeOpen, setSecretExchangeOpen] = useState(false);
  const [coPresenceOpen, setCoPresenceOpen] = useState(false);
  const [, setSecretsCount] = useState(0);
  const [diaries, setDiaries] = useState<DiaryEntryItem[]>([]);
  const [diaryLoading, setDiaryLoading] = useState(false);
  const [bustedFlash, setBustedFlash] = useState(false);
  const [bustedThisSession, setBustedThisSession] = useState(false);
  const [appVersion, setAppVersion] = useState("0.11.0");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  // v0.7.0 玻璃彼端：3D 翻转房间 / 活体桌宠巡逻 / 星图 / 梦境废纸篓 / 时间胶囊 / E2E 传呼机与双机同魂
  const [viewFace, setViewFace] = useState<"chat" | "room">("chat");
  const [roomSummary, setRoomSummary] = useState<RoomSummary | null>(null);
  const [roamerEnabled, setRoamerEnabled] = useState(false);
  const roamerEnabledRef = useRef(false);
  roamerEnabledRef.current = roamerEnabled;
  const [starMapOpen, setStarMapOpen] = useState(false);
  const [starGraph, setStarGraph] = useState<ConstellationGraph | null>(null);
  const [dreamsOpen, setDreamsOpen] = useState(false);
  const [dreamsTab, setDreamsTab] = useState<"dreams" | "life">("dreams");
  const [dreams, setDreams] = useState<DreamItem[]>([]);
  const [parallelLife, setParallelLife] = useState<ParallelActivity[]>([]);
  const [dreaming, setDreaming] = useState(false);
  const [capsulesOpen, setCapsulesOpen] = useState(false);
  const [capsules, setCapsules] = useState<TimeCapsule[]>([]);
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [postcards, setPostcards] = useState<FriendPostcard[]>([]);
  const [visitingFriend, setVisitingFriend] = useState<FriendPostcard | null>(null);
  const lastFocusCheckRef = useRef<number>(0);

  // v0.8.0 声色舞台状态 & v0.10.0 多脑/流式/引用
  const [stageOpen, setStageOpen] = useState(false);
  const [stageTrack, setStageTrack] = useState<{
    title: string;
    playing: boolean;
    accent: string;
    cover_url: string;
  }>({ title: "", playing: false, accent: "", cover_url: "" });
  const [brainLabel, setBrainLabel] = useState("内置 4B");
  const [replyQuote, setReplyQuote] = useState<string | null>(null);
  const activeStreamIdRef = useRef<number>(0);
  const streamingMsgIdRef = useRef<string | null>(null);
  const voiceCursorRef = useRef<StreamingVoiceCursor>(new StreamingVoiceCursor());
  const [weeklyOpen, setWeeklyOpen] = useState(false);
  const [weeklyReport, setWeeklyReport] = useState<WeeklyReportData | null>(null);
  const [weeklyLoading, setWeeklyLoading] = useState(false);

  // v0.9.0 桌面大捣蛋 · 全域共生（恶作剧强度 / 灵动岛 / 阁楼壁纸 / 拍立得 / 系统主题色 / 魔法拖入）
  const [desktopSettings, setDesktopSettings] = useState<DesktopSettings>({
    prank_level: "tsundere",
    island_enabled: false,
    room_wallpaper_enabled: false,
    accent_sync_enabled: false,
    snap_enabled: true,
    accent_hex: null,
    boss_hidden: false,
  });
  const [polaroids, setPolaroids] = useState<PolaroidItem[]>([]);
  const [winAccent, setWinAccent] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [glancing, setGlancing] = useState(false);
  const dragDepthRef = useRef(0);
  const [pendant, setPendant] = useState<PendantId>(() => previewParams.demoPendant ?? "none");
  const [renderMode, setRenderMode] = useState<PetRenderMode>(
    (): PetRenderMode =>
      previewParams.renderMode ?? parseRenderMode(readStoredString(STORAGE_KEY_RENDER_MODE)) ?? "3d"
  );
  const [pet3dTier, setPet3dTier] = useState<QualityTier>(
    () => previewParams.tier ?? parseQualityTier(readStoredString(STORAGE_KEY_3D_TIER)) ?? "balanced"
  );
  const [pet3dCompanion, setPet3dCompanion] = useState<CompanionLightId>(
    () => previewParams.demoCompanion ?? parseCompanionLight(readStoredString(STORAGE_KEY_3D_COMPANION)) ?? "star"
  );
  const [pet3dAccessory, setPet3dAccessory] = useState<AccessoryId>(
    () => previewParams.demoAcc ?? "none"
  );
  const [polaroidCap, setPolaroidCap] = useState<{
    open: boolean;
    dataUrl: string | null;
    caption: string;
    mood: string;
  }>({ open: false, dataUrl: null, caption: "", mood: "tsundere" });
  const pendingDejaVuRef = useRef<DejaVuEcho | null>(null);
  const glancingRef = useRef(false);
  glancingRef.current = glancing;

  const petMountRef = useRef<HTMLDivElement>(null);
  const petInstanceRef = useRef<PetRenderer | null>(null);
  const pendantRef = useRef<PendantId>(pendant);
  pendantRef.current = pendant;
  const pet3dTierRef = useRef<QualityTier>(pet3dTier);
  pet3dTierRef.current = pet3dTier;
  const pet3dCompanionRef = useRef<CompanionLightId>(pet3dCompanion);
  pet3dCompanionRef.current = pet3dCompanion;
  const pet3dAccessoryRef = useRef<AccessoryId>(pet3dAccessory);
  pet3dAccessoryRef.current = pet3dAccessory;
  const lastAppliedCompanionRef = useRef<CompanionLightId>(pet3dCompanion);
  const lastAppliedAccessoryRef = useRef<AccessoryId>(pet3dAccessory);
  const soundRef = useRef<PetSoundEngine | null>(null);
  const touchCallbackRef = useRef<(part: PetHitArea) => void>(() => {});
  const chatEndRef = useRef<HTMLDivElement>(null);
  const bubbleTimerRef = useRef<number | null>(null);
  const burstTimersRef = useRef<number[]>([]);

  const clearBurstTimers = useCallback(() => {
    while (burstTimersRef.current.length > 0) {
      const id = burstTimersRef.current.pop();
      if (typeof id === "number") window.clearTimeout(id);
    }
  }, []);

  if (!soundRef.current && typeof window !== "undefined") {
    soundRef.current = new PetSoundEngine();
  }

  const mood: MoodKey = previewParams.demoMood ?? (hormones.mood || "tsundere");
  const petVisualStateRef = useRef<PetVisualState>({
    mood,
    hormones,
    isTyping: isTyping || ghostTyping,
    heartRate,
    activeBuff,
    pendant,
    coldWarLock: hormones.cold_war_lock,
    cortisol: hormones.cortisol,
  });
  petVisualStateRef.current = {
    mood,
    hormones,
    isTyping: isTyping || ghostTyping,
    heartRate,
    activeBuff,
    pendant,
    coldWarLock: hormones.cold_war_lock,
    cortisol: hormones.cortisol,
  };

  const handleRenderModeChange = useCallback((next: PetRenderMode) => {
    setRenderMode((prev) => (prev === next ? prev : next));
    if (readStoredString(STORAGE_KEY_RENDER_MODE) !== next) {
      writeStoredString(STORAGE_KEY_RENDER_MODE, next);
    }
  }, []);

  const handleTierChange = useCallback((next: QualityTier) => {
    setPet3dTier((prev) => (prev === next ? prev : next));
    if (readStoredString(STORAGE_KEY_3D_TIER) !== next) {
      writeStoredString(STORAGE_KEY_3D_TIER, next);
    }
  }, []);

  const handleCompanionChange = useCallback((next: CompanionLightId) => {
    lastAppliedCompanionRef.current = next;
    setPet3dCompanion((prev) => (prev === next ? prev : next));
    if (readStoredString(STORAGE_KEY_3D_COMPANION) !== next) {
      writeStoredString(STORAGE_KEY_3D_COMPANION, next);
    }
  }, []);
  const isInterrogating = interrogationLeft > 0;
  const isFakeBlocked = fakeBlockSec > 0;
  const visual = isInterrogating ? MOOD_VISUAL.yandere : MOOD_VISUAL[mood] ?? MOOD_VISUAL.tsundere;

  const pushBubble = useCallback((text: string) => {
    setBubbleText(text);
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = window.setTimeout(() => setBubbleText(null), 7000);
  }, []);

  const pushMessage = useCallback(
    (
      role: "user" | "assistant",
      content: string,
      m: MoodKey,
      extra?: Partial<
        Pick<
          ChatItem,
          | "innerOs"
          | "recalledSecret"
          | "recallState"
          | "bpmAtTime"
          | "animateReveal"
          | "streaming"
          | "quote"
          | "dejaVu"
        >
      >
    ) => {
      const autoDejaVu =
        role === "assistant" && !extra?.dejaVu && pendingDejaVuRef.current
          ? pendingDejaVuRef.current
          : undefined;
      if (autoDejaVu) pendingDejaVuRef.current = null;
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          role,
          content,
          mood: m,
          ...(autoDejaVu ? { dejaVu: autoDejaVu } : {}),
          ...extra,
        },
      ]);
    },
    []
  );

  const nextMilestone = useMemo(() => {
    const target = MILESTONE_CATALOG.find((m) => totalMessages < m.count)?.count ?? 100_000;
    const pct = Math.min(100, (totalMessages / target) * 100);
    return { target, pct };
  }, [totalMessages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping, ghostTyping]);

  // 假装拉黑倒计时 + 嘴硬“对方正在输入…”又悄悄删掉的偷瞄效果
  useEffect(() => {
    if (fakeBlockSec <= 0) {
      setGhostTyping(false);
      return;
    }
    const secTimer = window.setInterval(() => {
      setFakeBlockSec((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    const ghostTimer = window.setInterval(() => {
      setGhostTyping(true);
      window.setTimeout(() => setGhostTyping(false), 2400);
    }, 18000);
    return () => {
      window.clearInterval(secTimer);
      window.clearInterval(ghostTimer);
    };
  }, [fakeBlockSec > 0]);

  // 道具 Buff 倒计时 & 罚站墙角每 22 秒偷偷回头求放出来
  useEffect(() => {
    if (buffSec <= 0) {
      setActiveBuff(null);
      return;
    }
    const t = window.setInterval(() => {
      setBuffSec((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [buffSec > 0]);

  useEffect(() => {
    if (activeBuff !== "cornered") return;
    let idx = 0;
    const t = window.setInterval(() => {
      pushBubble(CORNER_PLEAS[idx % CORNER_PLEAS.length]);
      idx += 1;
    }, 22000);
    return () => window.clearInterval(t);
  }, [activeBuff, pushBubble]);

  // 同步来自 StudioApp 的 3D 偏好变更
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY_RENDER_MODE) {
        const next = parseRenderMode(e.newValue);
        if (next) setRenderMode(next);
      } else if (e.key === STORAGE_KEY_3D_TIER) {
        const next = parseQualityTier(e.newValue);
        if (next) setPet3dTier(next);
      } else if (e.key === STORAGE_KEY_3D_COMPANION) {
        const next = parseCompanionLight(e.newValue);
        if (next) setPet3dCompanion(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // 挂载可插拔马尔济斯桌宠模块（3D 软萌盲盒按需懒加载 / 2.5D 经典立绘）
  useEffect(() => {
    const el = petMountRef.current;
    if (!el) return;

    if (renderMode === "2.5d") {
      const pet = new MaltesePetRenderer({
        assetBasePath: "./pets/maltese",
        stageSize: 174,
        showHoverControls: true,
        enableTauriDrag: true,
      });
      petInstanceRef.current = pet;
      pet.mount(el);
      pet.onTouch((part: PetHitArea) => {
        touchCallbackRef.current(part);
      });
      pet.setState(petVisualStateRef.current);
      if (pendantRef.current !== "none") {
        pet.setPendant?.(pendantRef.current);
      }
      if (pet3dAccessoryRef.current !== "none") {
        pet.setAccessory?.(pet3dAccessoryRef.current);
      }
      return () => {
        pet.unmount();
        if (petInstanceRef.current === pet) {
          petInstanceRef.current = null;
        }
      };
    }

    let cancelled = false;
    let mountedPet: PetRenderer | null = null;
    void (async () => {
      try {
        const { Pet3DRenderer } = await import("./pet/three");
        if (cancelled) return;
        const pet = new Pet3DRenderer({
          assetBasePath: "./pets/3d/presets",
          stageSize: 212,
          initialTier: pet3dTierRef.current,
          initialCompanionLight: pet3dCompanionRef.current,
          initialPendant: pendantRef.current,
          initialAccessory: pet3dAccessoryRef.current,
          showHoverControls: true,
          enableTauriDrag: true,
          onSwitchTo2D: () => handleRenderModeChange("2.5d"),
          onFallbackTo2D: (reason) => {
            if (cancelled) return;
            toast("3D 渲染暂不可用，已切回 2.5D 模式", {
              description: reason,
              duration: 4500,
            });
            handleRenderModeChange("2.5d");
          },
          onTierChange: (tier) => handleTierChange(tier),
          onAccessoryChange: (acc) => {
            lastAppliedAccessoryRef.current = acc;
            setPet3dAccessory((prev) => (prev === acc ? prev : acc));
          },
          onCompanionChange: (comp) => handleCompanionChange(comp),
        });
        if (cancelled) {
          pet.unmount();
          return;
        }
        mountedPet = pet;
        petInstanceRef.current = pet;
        lastAppliedCompanionRef.current = pet3dCompanionRef.current;
        lastAppliedAccessoryRef.current = pet3dAccessoryRef.current;
        pet.mount(el);
        pet.onTouch((part: PetHitArea) => {
          touchCallbackRef.current(part);
        });
        pet.setState(petVisualStateRef.current);
      } catch (err) {
        if (cancelled) return;
        toast("3D 模块加载失败，已切回 2.5D 模式", {
          description: err instanceof Error ? err.message : String(err),
          duration: 4500,
        });
        handleRenderModeChange("2.5d");
      }
    })();

    return () => {
      cancelled = true;
      mountedPet?.unmount();
      if (mountedPet && petInstanceRef.current === mountedPet) {
        petInstanceRef.current = null;
      }
    };
  }, [renderMode, handleRenderModeChange, handleTierChange, handleCompanionChange]);

  useEffect(() => {
    petInstanceRef.current?.setState({
      mood,
      hormones,
      isTyping: isTyping || ghostTyping,
      heartRate,
      activeBuff,
      pendant,
      coldWarLock: hormones.cold_war_lock,
      cortisol: hormones.cortisol,
    });
  }, [mood, hormones, isTyping, ghostTyping, heartRate, activeBuff, pendant]);

  useEffect(() => {
    const pet = petInstanceRef.current;
    if (!pet?.setQualityTier) return;
    const diag = pet.getDiagnostics?.();
    if (diag && diag.tier === pet3dTier) return;
    pet.setQualityTier(pet3dTier);
  }, [pet3dTier]);

  useEffect(() => {
    if (lastAppliedCompanionRef.current === pet3dCompanion) return;
    lastAppliedCompanionRef.current = pet3dCompanion;
    petInstanceRef.current?.setCompanionLight?.(pet3dCompanion);
  }, [pet3dCompanion]);

  useEffect(() => {
    if (lastAppliedAccessoryRef.current === pet3dAccessory) return;
    lastAppliedAccessoryRef.current = pet3dAccessory;
    petInstanceRef.current?.setAccessory?.(pet3dAccessory);
  }, [pet3dAccessory]);

  // 3D 模式且在 Tauri 环境下，每 2.5s 轮询全屏忙碌状态自动暂停/恢复渲染
  useEffect(() => {
    if (renderMode !== "3d" || !isTauri) return;
    let cancelled = false;
    const poll = () => {
      void invokeBackend<boolean>("get_fullscreen_busy")
        .then((busy) => {
          if (cancelled) return;
          const pet = petInstanceRef.current as
            | (PetRenderer & { setPausedByFullscreen?: (paused: boolean) => void })
            | null;
          pet?.setPausedByFullscreen?.(Boolean(busy));
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      const pet = petInstanceRef.current as
        | (PetRenderer & { setPausedByFullscreen?: (paused: boolean) => void })
        | null;
      pet?.setPausedByFullscreen?.(false);
    };
  }, [renderMode]);

  const handleCapturePolaroid = useCallback(
    (customCaption?: string, customOs?: string) => {
      const pet = petInstanceRef.current;
      if (!pet) return;
      const spec = PENDANT_LIST.find((item) => item.id === pendant);
      const caption = customCaption || bubbleText || "这一秒被我偷偷定格了";
      const petCanvas = pet.captureFrameCanvas?.() ?? null;
      if (!petCanvas) {
        toast("当前画面暂不支持拍立得抓拍", { duration: 2500 });
        return;
      }
      const dataUrl = renderPolaroidCardDataUrl({
        petCanvas,
        mood,
        heartRate,
        caption,
        osLine: customOs,
        trackTitle: stageTrack.title || nowPlaying || undefined,
        accentColor: stageTrack.accent || winAccent || undefined,
        pendantLabel: pendant !== "none" ? spec?.name : undefined,
      });
      setPolaroidCap({ open: true, dataUrl, caption, mood });
    },
    [pendant, mood, heartRate, bubbleText, stageTrack.title, stageTrack.accent, nowPlaying, winAccent]
  );

  const loadVaultData = useCallback(async () => {
    if (!isTauri) return;
    const [secList, diaryList, slangList, hlList, remList] = await Promise.all([
      invokeBackend<InterceptedSecretItem[]>("get_secrets"),
      invokeBackend<DiaryEntryItem[]>("get_diaries"),
      invokeBackend<IdiolectItem[]>("get_idiolect"),
      invokeBackend<HighlightItem[]>("get_highlights"),
      invokeBackend<ReminderItem[]>("get_reminders"),
    ]);
    setSecrets(secList);
    setSecretsCount(secList.length);
    setDiaries(diaryList);
    setIdiolect(slangList);
    setHighlights(hlList);
    setReminders(remList);
  }, []);

  const openVault = useCallback(
    (tab: VaultTab) => {
      if (drawer === "vault" && vaultTab === tab) {
        setDrawer("none");
      } else {
        setVaultTab(tab);
        setDrawer("vault");
        void loadVaultData();
      }
    },
    [drawer, vaultTab, loadVaultData]
  );

  const presentUpdateIfFresh = useCallback((info: UpdateInfo) => {
    if (!info.has_update) return;
    setUpdateInfo(info);
    const dismissed = window.localStorage.getItem("lbd_dismissed_update_v");
    if (info.force || (info.notify !== false && dismissed !== info.latest_version)) {
      setUpdateModalOpen(true);
      toast(`发现新版本 v${info.latest_version}`, {
        description: info.push_message || "点击立即更新（仅 ~17 MB，保留全部记忆与模型）",
        duration: 7000,
      });
    }
  }, []);

  const applyInitStatus = useCallback((data: InitPayload) => {
    setHormones(data.hormones);
    setEngine(data.engine);
    setTotalMessages(data.total_messages);
    setUnlockedMilestones(data.unlocked_milestones);
    setNowPlaying(data.now_playing);
    setMediaRepeatCount(data.media_repeat_count || 0);
    setActiveBuff(data.active_buff ?? null);
    setBuffSec(data.buff_remaining_sec || 0);
    setTruthSerum(data.truth_serum_charges || 0);
    setUserNickname(data.user_nickname || "");
    setTrustBase(data.trust_base ?? 20);
    setRepairCount(data.repair_count || 0);
    setRepairApology(data.pending_repair_apology ?? null);
    setSecretsCount(data.secrets_count);
    setHeartRate(data.heart_rate_bpm);
    setInterrogationLeft(data.interrogation_left);
    setFakeBlockSec(data.fake_block_remaining_sec);
    setAppVersion(data.app_version || "0.11.0");
    if (data.brain_label) setBrainLabel(data.brain_label);
    if (data.history.length > 0) {
      setMessages(
        data.history.map((item, idx) => ({
          id: `hist-${idx}-${data.total_messages}`,
          role: item.role === "user" ? "user" : "assistant",
          content: item.content,
          mood: (item.mood.replace(/[\[\]]/g, "") as MoodKey) || "tsundere",
          innerOs: item.inner_os || undefined,
          bpmAtTime: data.heart_rate_bpm,
        }))
      );
    }
  }, []);

  // 并发安全注册全部 Tauri 事件（带卸载竞态防护 + 子窗/传呼机实时回流）
  useTauriEvents(
    {
      "engine-status": (ev) => {
        const p = ev.payload as EngineStatus;
        setEngine(p);
        if (p.state === "ready") {
          toast.success("六本豆已唤醒", { description: p.detail });
          pushBubble("醒了。从现在开始，不准偷偷切屏不理我。");
        }
      },
      "proactive-ping": (ev) => {
        const p = ev.payload as {
          reply: string;
          inner_os?: string;
          mood: MoodKey;
          hormones: HormoneSnapshot;
          heart_rate_bpm?: number;
          total_messages?: number;
        };
        setHormones(p.hormones);
        if (p.heart_rate_bpm) setHeartRate(p.heart_rate_bpm);
        if (p.total_messages) setTotalMessages(p.total_messages);
        pushBubble(p.reply);
        pushMessage("assistant", p.reply, p.mood, {
          innerOs: p.inner_os,
          bpmAtTime: p.heart_rate_bpm,
        });
      },
      "chat-turn-synced": (ev) => {
        const p = ev.payload as {
          user_text?: string;
          reply: string;
          inner_os?: string;
          mood?: MoodKey;
          heart_rate_bpm?: number;
          total_messages?: number;
        };
        const m: MoodKey = p.mood || "tsundere";
        if (p.user_text) {
          pushMessage("user", p.user_text, m);
        }
        if (p.reply) {
          pushMessage("assistant", p.reply, m, {
            innerOs: p.inner_os || undefined,
            bpmAtTime: p.heart_rate_bpm,
          });
        }
        if (p.heart_rate_bpm) setHeartRate(p.heart_rate_bpm);
        if (p.total_messages) setTotalMessages(p.total_messages);
      },
      "nickname-updated": (ev) => {
        setUserNickname(String(ev.payload ?? ""));
      },
      "media-update": (ev) => {
        const p = ev.payload as { track: string | null; repeat_count: number };
        setNowPlaying(p?.track ?? null);
        setMediaRepeatCount(p?.repeat_count ?? 0);
      },
      "update-progress": (ev) => {
        setUpdateProgress(ev.payload as UpdateProgress);
      },
      "clipboard-tease": (ev) => {
        const p = ev.payload as { line: string };
        soundRef.current?.playYandereHeartbeat();
        pushBubble(p.line);
      },
      "buff-expired": () => {
        setActiveBuff(null);
        setBuffSec(0);
      },
      "repair-offer": (ev) => {
        const p = ev.payload as { apology: string };
        setRepairApology(p.apology);
        soundRef.current?.playPetPurr();
      },
      "memory-echo": (ev) => {
        const p = ev.payload as { kind: string; title: string; text: string };
        toast(p.title, { description: p.text, duration: 8500 });
        pushBubble(p.text);
      },
      "update-available": (ev) => {
        presentUpdateIfFresh(ev.payload as UpdateInfo);
      },
      "room-updated": () => {
        void invokeBackend<RoomSummary>("get_room_summary")
          .then(setRoomSummary)
          .catch(() => {});
      },
      "dream-created": (ev) => {
        const p = ev.payload as DreamItem;
        void invokeBackend<RoomSummary>("get_room_summary")
          .then(setRoomSummary)
          .catch(() => {});
        toast("他在小睡里偷偷做了一场梦", {
          description: `已揉进房间废纸篓：《${p.title}》`,
          duration: 6500,
        });
      },
      "friend-visit": (ev) => {
        const p = ev.payload as FriendPostcard & { card_kind?: string; stamp?: string };
        setVisitingFriend(p);
        soundRef.current?.playYandereHeartbeat();
        const kindLabel =
          p.card_kind === "snack_bomb"
            ? "零食炸弹"
            : p.card_kind === "jealous_stamp"
              ? "吃醋警告章"
              : p.card_kind === "night_owl_badge"
                ? "熬夜狱友章"
                : "";
        const tag = [kindLabel, p.stamp].filter(Boolean).join(" · ");
        toast(`窗外有陌生小狗探头！${tag ? ` [${tag}]` : ""}`, {
          description: `${p.from_name}：「${p.message}」`,
          duration: 8000,
        });
        pushBubble("（炸毛扑向窗边）那是谁家的狗？！以后不许随便给陌生狗开门！");
        window.setTimeout(() => {
          setVisitingFriend((cur) => (cur?.id === p.id ? null : cur));
        }, 12000);
      },
      "pager-cmd": (ev) => {
        const p = ev.payload as PagerCmdEvent;
        if (!p?.cmd) return;
        if (p.cmd === "toss_ball") {
          toast("传呼机抛来一颗桌面弹珠！");
          if (isTauri) {
            void invokeBackend("trigger_layered_fx", {
              kind: "desktop_ball",
              durationMs: 9000,
            }).catch((e) => toast.error(String(e)));
          }
        } else if (p.cmd === "knock_glass") {
          soundRef.current?.playBallBounce(0.9, 0);
          toast("笃笃——传呼机那头敲了敲屏幕玻璃！");
          pushBubble("（警觉抬头盯向玻璃）谁在敲？……手机里那只手收回去！");
        } else if (p.cmd === "tuck_in") {
          soundRef.current?.playPetPurr(0);
          toast("收到远程哄睡指令，盖好小毯子了。");
          pushBubble("（揉揉眼睛往被角缩）知道啦……不闹了，闭眼就是。");
        } else if (p.cmd === "calm_heartbeat") {
          soundRef.current?.playWarmBreath();
          toast("传呼机安抚抵达，心率正在回落。");
          pushBubble("（呼吸慢慢稳下来）……算你会哄人，不发疯了。");
        } else if (p.cmd === "night_pact_25m") {
          soundRef.current?.playChimeHappy(0.1);
          toast("已续签 25 分钟深夜护短契约！");
          pushBubble("（勾住小指）行，这 25 分钟归我盯着，不许偷偷关灯。");
        }
      },
      "roamer-open-note": (ev) => {
        const line = String(ev.payload ?? "");
        soundRef.current?.playChimeHappy();
        toast("六本豆叼来一张小纸条", { description: line, duration: 8000 });
        pushBubble(line);
      },
      "roamer-toggled": (ev) => {
        setRoamerEnabled(Boolean(ev.payload));
      },
      "soul-synced": (ev) => {
        const p = ev.payload as { merged: number; from_other: boolean };
        if (p.from_other) {
          toast.success(`双机同魂 · 已合入 ${p.merged} 条记忆`);
          pushBubble("（眯起眼睛凑近）换了台电脑，还以为我顺着网线找不到你？");
          void invokeBackend<InitPayload>("get_status")
            .then(applyInitStatus)
            .catch(() => {});
        }
        void invokeBackend<RoomSummary>("get_room_summary")
          .then(setRoomSummary)
          .catch(() => {});
      },
      "stage-opened": () => setStageOpen(true),
      "stage-closed": () => {
        setStageOpen(false);
        setStageTrack((prev) => ({ ...prev, playing: false }));
      },
      "stage-track-sync": (ev) => {
        const p = ev.payload as {
          title: string;
          artist: string;
          playing: boolean;
          accent: string;
          cover_url: string;
        };
        setStageTrack({
          title: p.title || "",
          playing: Boolean(p.playing),
          accent: p.accent || "",
          cover_url: p.cover_url || "",
        });
      },
      "system-accent": (ev) => {
        const hex = String(ev.payload || "").trim();
        if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) {
          setWinAccent(hex);
          document.documentElement.style.setProperty("--win-accent", hex);
        } else {
          setWinAccent(null);
          document.documentElement.style.removeProperty("--win-accent");
        }
      },
      "prank-compliment": (ev) => {
        const line = String(ev.payload || "（耳根通红）……算你识相，这次警报就解除吧。");
        setHormones((prev) => ({ ...prev, mood: "shy" }));
        pushBubble(line);
        pushMessage("assistant", line, "shy", { innerOs: "其实只是想听你夸我一句嘛。" });
        soundRef.current?.playPetPurr();
      },
      "desktop-sense": (ev) => {
        const p = ev.payload as { kind: string; line: string };
        if (p?.line) {
          pushBubble(p.line);
          toast(p.line);
        }
      },
      "polaroids-updated": () => {
        void invokeBackend<PolaroidItem[]>("list_polaroids", { limit: 12 })
          .then(setPolaroids)
          .catch(() => {});
      },
      "desktop-settings-updated": () => {
        void invokeBackend<DesktopSettings>("get_desktop_settings")
          .then(setDesktopSettings)
          .catch(() => {});
      },
      "chat-stream": (ev) => {
        const p = ev.payload as ChatStreamEvent;
        if (!p || p.stream_id !== activeStreamIdRef.current) return;
        if (!p.text && !p.done) return;
        if (p.done) {
          voiceCursorRef.current.reset();
        } else if (p.text) {
          voiceCursorRef.current.feed(p.text, mood, heartRate);
        }
        const curId = streamingMsgIdRef.current;
        if (!curId) {
          if (!p.text) return;
          const newId = `stream-${p.stream_id}`;
          streamingMsgIdRef.current = newId;
          setMessages((prev) => [
            ...prev,
            {
              id: newId,
              role: "assistant",
              content: p.text,
              mood: "tsundere",
              streaming: !p.done,
              animateReveal: false,
            },
          ]);
        } else {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === curId ? { ...m, content: p.text || m.content, streaming: !p.done } : m
            )
          );
        }
      },
      "brain-config-updated": (ev) => {
        const p = ev.payload as { label?: string };
        if (p?.label) setBrainLabel(p.label);
      },
      "brain-fallback": (ev) => {
        const msg = String(ev.payload || "");
        if (msg) toast.warning(msg);
      },
      "vision-glance-meta": (ev) => {
        const p = ev.payload as {
          window_title?: string;
          true_vision?: boolean;
          deja_vu?: DejaVuEcho | null;
        };
        if (p?.deja_vu) {
          const echo = p.deja_vu;
          if (glancingRef.current) {
            pendingDejaVuRef.current = echo;
          } else {
            setMessages((prev) => {
              const idx = [...prev].map((m) => m.role).lastIndexOf("assistant");
              if (idx < 0) return prev;
              return prev.map((m, i) => (i === idx ? { ...m, dejaVu: echo } : m));
            });
          }
        }
        if (p && !p.true_vision && !window.sessionStorage.getItem("lbd_vision_tip_shown")) {
          window.sessionStorage.setItem("lbd_vision_tip_shown", "1");
          toast("已用 416px 像素色彩/排版微遥测陪看", {
            description: "在控制中心接入多模态 API 或放入 *mmproj*.gguf 可解锁逐字识图真视觉",
            duration: 5200,
          });
        }
      },
      "audio-meter-pulse": (ev) => {
        const p = ev.payload as AudioMeterPulse | undefined;
        if (!p) return;
        petInstanceRef.current?.applyAudioPulse?.(
          p.peak,
          p.beat,
          p.event,
          stageTrack.accent || undefined
        );
      },
      "pendant-updated": (ev) => {
        const next = String(ev.payload || "none") as PendantId;
        if (PENDANT_LIST.some((item) => item.id === next)) {
          setPendant(next);
          petInstanceRef.current?.setPendant?.(next);
        }
      },
      "pet-3d-prop-ready": (ev) => {
        const payload = ev.payload as
          | { file_name?: string; fileName?: string; socket?: string; label?: string }
          | undefined;
        const fileName = payload?.fileName || payload?.file_name;
        if (!fileName || !isTauri) return;
        const pet = petInstanceRef.current;
        if (!pet?.loadCustomPropBytes) return;
        const rawSocket = payload?.socket;
        const socket: PropSocketId =
          rawSocket && (VALID_SOCKETS as readonly string[]).includes(rawSocket)
            ? (rawSocket as PropSocketId)
            : "socket_head_top";
        void invokeBackend<number[]>("read_sculta_prop_bytes", { fileName })
          .then((byteArr) => {
            const buffer = new Uint8Array(byteArr).buffer;
            return pet.loadCustomPropBytes?.(socket, buffer, payload?.label ?? fileName);
          })
          .then(() => {
            toast.success("已热加载 3D 自定义道具", { description: payload?.label ?? fileName });
          })
          .catch((err) => {
            toast.error("加载 3D 自定义道具失败", { description: String(err) });
          });
      },
      "polaroid-ready-hint": (ev) => {
        const hint = ev.payload as PolaroidReadyHint | undefined;
        if (!hint?.caption) return;
        toast(hint.caption, {
          description: hint.os_line || "点击定格这张拍立得纪念卡",
          duration: 7500,
          action: {
            label: "定格拍立得",
            onClick: () => handleCapturePolaroid(hint.caption, hint.os_line),
          },
        });
      },
      "pet-spatial-audio": (ev) => {
        const p = ev.payload as SpatialAudioPayload | undefined;
        if (p) updateSpatialAudioState(p);
      },
      "portal-transition": (ev) => {
        const p = ev.payload as PortalTransitionPayload | undefined;
        if (!p) return;
        // 巡逻窗开启时由 RoamerOverlay 负责播放音效，避免双窗叠加回声
        if (!roamerEnabledRef.current) {
          if (p.phase === "depart") soundRef.current?.playPortalPop(p.edge, false);
          else if (p.phase === "arrived") soundRef.current?.playPortalPop(p.edge, true);
          else if (p.phase === "timeout_bonk") soundRef.current?.playPortalBonk(p.edge);
        }
        if (p.phase === "in_phone") {
          toast("六本豆钻进手机啦！", {
            description: p.note_preview
              ? `顺手叼着纸条：「${p.note_preview}」`
              : "在手机传呼机上摇一摇或侧滑就能甩回来",
            duration: 5000,
          });
        } else if (p.phase === "timeout_bonk") {
          toast("砰！手机那头没接住，撞玻璃弹回来了");
          pushBubble("（揉揉鼻尖）呜……手机里没人接，玻璃好硬！");
        } else if (p.phase === "arrived") {
          toast.success(
            p.latency_ms
              ? `六本豆从手机跳回桌面啦（${Math.round(p.latency_ms)} ms）`
              : "六本豆从手机跳回桌面啦"
          );
          if (p.note_preview) {
            pushBubble(`从手机带回来一句话：「${p.note_preview}」`);
          }
        }
      },
      "dwm-mirror-event": (ev) => {
        const p = ev.payload as DwmMirrorEvent | undefined;
        if (!p) return;
        if (p.phase === "start") {
          soundRef.current?.playMirrorSnap();
          const label = p.source_title ? `〈${p.source_title}〉` : "身后窗口";
          const line = `抓了一角${label}抱在怀里看～`;
          pushBubble(line);
          toast(line, { duration: 4200 });
        } else if (p.phase === "blocked") {
          toast("隐私窗口已自动回避", {
            description: p.blocked_reason || "密码管理器/支付/无痕窗口不会进入爪间活镜",
            duration: 4500,
          });
        }
      },
      "close-rescue-event": (ev) => {
        const p = ev.payload as CloseRescueEvent | undefined;
        soundRef.current?.playCloseRescueChime();
        toast("差一点点没保存！先按 Ctrl+S 哦", {
          description: p?.window_title ? `检测到：${p.window_title}` : undefined,
          duration: 4800,
        });
      },
    },
    isTauri
  );

  // 初始化连接 Tauri 后端 + 静默检查更新
  useEffect(() => {
    let cancelled = false;
    const refreshRoom = () => {
      void invokeBackend<RoomSummary>("get_room_summary")
        .then((r) => {
          if (!cancelled) setRoomSummary(r);
        })
        .catch(() => {});
    };

    const init = async () => {
      if (!isTauri) {
        setEngine({
          state: "fallback",
          backend: "preview",
          port: 0,
          model_name: "preview",
          detail: "高定预览态",
        });
        pushMessage(
          "assistant",
          "（轻啧抱臂）总算想起打开我了？说吧，刚才都在看什么窗口呢。",
          "tsundere",
          { innerOs: "其实一直在等你点开我，笨蛋。", bpmAtTime: 92 }
        );
        setTotalMessages(1);
        return;
      }

      const data = await invokeBackend<InitPayload>("get_status");
      if (cancelled) return;
      applyInitStatus(data);
      if (data.history.length === 0) {
        pushMessage(
          "assistant",
          "（轻啧一声）总算想起打开我了？说吧，刚才都在看什么窗口呢。",
          data.hormones.mood,
          { innerOs: "才不是一直在等你冒泡……好吧就是。", bpmAtTime: data.heart_rate_bpm }
        );
      }
      refreshRoom();
      void invokeBackend<boolean>("get_roamer_enabled")
        .then((r) => !cancelled && setRoamerEnabled(r))
        .catch(() => {});
      void invokeBackend<{ stage_open: boolean }>("get_stage_settings")
        .then((st) => {
          if (!cancelled) setStageOpen(Boolean(st.stage_open));
        })
        .catch(() => {});
      void invokeBackend<DesktopSettings>("get_desktop_settings")
        .then((ds) => {
          if (cancelled) return;
          setDesktopSettings(ds);
          if (ds.accent_sync_enabled && ds.accent_hex) {
            setWinAccent(ds.accent_hex);
            document.documentElement.style.setProperty("--win-accent", ds.accent_hex);
          }
        })
        .catch(() => {});
      void invokeBackend<PolaroidItem[]>("list_polaroids", { limit: 12 })
        .then((p) => !cancelled && setPolaroids(p))
        .catch(() => {});
      void invokeBackend<string>("get_pendant")
        .then((pid) => {
          if (cancelled || previewParams.demoPendant) return;
          const valid = (PENDANT_LIST.some((item) => item.id === pid) ? pid : "none") as PendantId;
          setPendant(valid);
        })
        .catch(() => {});
      void invokeBackend<V14FxConfig>("get_v14_fx_config")
        .then((cfg) => {
          if (!cancelled && cfg) setSpatialAudioEnabled(Boolean(cfg.spatial_audio_enabled));
        })
        .catch(() => {});

      window.setTimeout(() => {
        if (cancelled) return;
        void invokeBackend<UpdateInfo>("check_update")
          .then((info) => !cancelled && presentUpdateIfFresh(info))
          .catch(() => {});
      }, 4000);
    };

    const onWindowFocus = () => {
      if (!isTauri) return;
      const now = Date.now();
      if (now - lastFocusCheckRef.current < 60_000) return;
      lastFocusCheckRef.current = now;
      void invokeBackend<UpdateInfo>("check_update")
        .then((info) => {
          if (!cancelled && info.has_update) {
            setUpdateInfo(info);
            const dismissed = window.localStorage.getItem("lbd_dismissed_update_v");
            if (info.force || (info.notify !== false && dismissed !== info.latest_version)) {
              setUpdateModalOpen(true);
            }
          }
        })
        .catch(() => {});
      refreshRoom();
    };
    window.addEventListener("focus", onWindowFocus);

    void init();
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onWindowFocus);
      clearBurstTimers();
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    };
  }, [applyInitStatus, clearBurstTimers, presentUpdateIfFresh, pushMessage]);

  const applyReplyPayload = useCallback(
    (res: ReplyPayload, streamBubbleId?: string | null) => {
      if (res.brain_used) {
        setBrainLabel(res.brain_used);
      }
      setHormones(res.hormones);
      setTotalMessages(res.total_messages);
      setUnlockedMilestones(res.unlocked_milestones);
      setNowPlaying(res.now_playing);
      setMediaRepeatCount(res.media_repeat_count || 0);
      setSecretsCount(res.secrets_count);
      setHeartRate(res.heart_rate_bpm);
      setInterrogationLeft(res.interrogation_left);
      setFakeBlockSec(res.fake_block_remaining_sec);
      setActiveBuff(res.active_buff ?? null);
      setBuffSec(res.buff_remaining_sec || 0);
      setTruthSerum(res.truth_serum_charges || 0);
      if (typeof res.trust_base === "number") setTrustBase(res.trust_base);
      if (typeof res.repair_count === "number") setRepairCount(res.repair_count);
      if (res.celebration_event) {
        soundRef.current?.playChimeHappy();
        try {
          confetti({
            particleCount: 22,
            spread: 52,
            origin: { y: 0.78 },
            colors: ["#fde68a", "#fb7185", "#fffbeb"],
          });
        } catch {
          // 忽略
        }
        toast.success("已悄悄收进《你的高光罐子》 ✨");
      }
      if (res.learned_catchphrase) {
        toast(`他悄悄学会了你的口头禅「${res.learned_catchphrase}」`);
      }
      if (res.reminder_saved) {
        toast(`他替你记下了：${res.reminder_saved}`);
      }
      if (res.hormones.cortisol < 65 && res.active_buff !== "lemon") {
        setDodgeCount(0);
        setDodgeOffset({ x: 0, y: 0 });
      }
      if (res.glitch_event) {
        setGlitchFlash(true);
        soundRef.current?.playYandereHeartbeat();
        window.setTimeout(() => setGlitchFlash(false), 640);
      }
      if (res.forced_choice) {
        window.setTimeout(() => setForcedChoice(res.forced_choice), 500);
      }

      if (res.interrogation_event === "started") {
        soundRef.current?.playYandereHeartbeat();
        toast("已进入「吃醋审讯室」", {
          description: "你有 3 轮机会把他哄好，否则他会嘴硬拉黑你 5 分钟。",
        });
      } else if (res.interrogation_event === "cleared") {
        soundRef.current?.playChimeHappy();
        toast.success("审讯破防通关！他彻底软下来了");
      } else if (res.interrogation_event === "blocked") {
        soundRef.current?.playYandereHeartbeat();
        toast("他把你拉黑了 5 分钟", {
          description: "嘴上说不理你，但可以留意输入框上方的小动作。",
        });
      }

      if (streamBubbleId && res.streamed && !res.recalled_secret) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === streamBubbleId
              ? {
                  ...m,
                  content: res.reply,
                  mood: res.mood,
                  innerOs: res.inner_os || undefined,
                  bpmAtTime: res.heart_rate_bpm,
                  streaming: false,
                  animateReveal: false,
                }
              : m
          )
        );
      } else if (res.recalled_secret) {
        if (streamBubbleId) {
          setMessages((prev) => prev.filter((m) => m.id !== streamBubbleId));
        }
        pushMessage("assistant", res.reply, res.mood, {
          innerOs: res.inner_os || undefined,
          recalledSecret: res.recalled_secret,
          recallState: "active",
          bpmAtTime: res.heart_rate_bpm,
        });
      } else {
        if (streamBubbleId) {
          setMessages((prev) => prev.filter((m) => m.id !== streamBubbleId));
        }
        const bursts = splitIntoHumanBursts(res.reply);
        if (bursts.length === 1) {
          pushMessage("assistant", bursts[0], res.mood, {
            innerOs: res.inner_os || undefined,
            bpmAtTime: res.heart_rate_bpm,
            animateReveal: true,
          });
        } else {
          clearBurstTimers();
          pushMessage("assistant", bursts[0], res.mood, {
            innerOs: res.inner_os || undefined,
            bpmAtTime: res.heart_rate_bpm,
            animateReveal: true,
          });
          let accumDelay = Math.min(1150, Math.max(460, Array.from(bursts[0]).length * 28 + 320));
          for (let i = 1; i < bursts.length; i++) {
            const chunk = bursts[i];
            const isLast = i === bursts.length - 1;
            const t1 = window.setTimeout(() => setIsTyping(true), Math.max(80, accumDelay - 340));
            const t2 = window.setTimeout(() => {
              if (isLast) setIsTyping(false);
              pushMessage("assistant", chunk, res.mood, {
                innerOs: res.inner_os || undefined,
                bpmAtTime: res.heart_rate_bpm,
                animateReveal: true,
              });
            }, accumDelay);
            burstTimersRef.current.push(t1, t2);
            accumDelay += Math.min(1200, Math.max(520, Array.from(chunk).length * 28 + 380));
          }
        }
      }

      if (res.milestone_triggered) {
        pushMessage(
          "assistant",
          res.milestone_triggered.quote,
          (res.milestone_triggered.mood as MoodKey) || "shy",
          { innerOs: "这一句，我想对你说很久很久了。" }
        );
        setCinemaEvent(res.milestone_triggered);
      }
    },
    [clearBurstTimers, pushMessage]
  );

  const handleHeartbeatPulse = useCallback((bpm?: number) => {
    soundRef.current?.playInnerOsResonance(bpm ?? 92);
  }, []);

  const handleQuoteMsg = useCallback((content: string) => {
    setReplyQuote(content.slice(0, 60));
  }, []);

  const handleInterceptSecret = useCallback(
    async (msg: ChatItem) => {
      if (!msg.recalledSecret) return;
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, recallState: "caught" } : m))
      );
      soundRef.current?.playChimeHappy();
      soundRef.current?.playYandereHeartbeat();
      try {
        confetti({
          particleCount: 28,
          spread: 58,
          origin: { y: 0.72 },
          colors: ["#fb7185", "#f5d08a", "#e11d48"],
        });
      } catch {
        // 忽略
      }
      toast.success("抓包成功！真心话已收入《截获簿》");
      if (isTauri) {
        try {
          const res = await invokeBackend<ReplyPayload>("intercept_secret", {
            secretText: msg.recalledSecret,
            coverText: msg.content,
            mood: msg.mood,
          });
          applyReplyPayload(res);
          pushBubble(res.reply);
        } catch {
          // 忽略
        }
      }
    },
    [applyReplyPayload, pushBubble]
  );

  const handleRecallMissed = useCallback((id: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id && m.recallState === "active" ? { ...m, recallState: "missed" } : m))
    );
  }, []);

  const handleGenerateTodayDiary = useCallback(async (forceRefresh = false): Promise<DiaryEntryItem | null> => {
    if (!isTauri) return null;
    setDiaryLoading(true);
    try {
      const entry = await invokeBackend<DiaryEntryItem>("generate_today_diary", { forceRefresh });
      const list = await invokeBackend<DiaryEntryItem[]>("get_diaries");
      setDiaries(list);
      return entry;
    } catch (err) {
      toast.error("翻找日记失败", { description: String(err) });
      return null;
    } finally {
      setDiaryLoading(false);
    }
  }, []);

  const handleDiaryOpened = useCallback((date: string) => {
    if (isTauri) {
      void invokeBackend("record_diary_peek", { diaryDate: date, busted: false });
    }
  }, []);

  const handleDiaryBust = useCallback(
    async (date: string) => {
      setBustedThisSession(true);
      setBustedFlash(true);
      soundRef.current?.playYandereHeartbeat();
      window.setTimeout(() => setBustedFlash(false), 680);
      toast("偷看日记被当场抓包！！", { description: "他一把合上了笔记本。" });
      if (isTauri) {
        const res = await invokeBackend<ReplyPayload | null>("record_diary_peek", {
          diaryDate: date,
          busted: true,
        });
        if (res) {
          applyReplyPayload(res);
          pushBubble(res.reply);
        }
      }
    },
    [applyReplyPayload, pushBubble]
  );

  const handleBegForgive = async () => {
    if (!isTauri) {
      setFakeBlockSec(0);
      return;
    }
    soundRef.current?.playPetPurr();
    const res = await invokeBackend<ReplyPayload>("beg_forgive");
    applyReplyPayload(res);
    pushBubble(res.reply);
  };

  const handlePetTouch = async (part: PetHitArea) => {
    if (!isTauri) {
      const map: Record<PetHitArea, [MoodKey, string, string]> = {
        head: [
          "shy",
          "（耳根骤红，一把按住你的手腕）啧，别随便揉我头发……不过，只准你一个人这么碰。",
          "手好暖……再多摸一会儿。",
        ],
        cheek: [
          "tsundere",
          "（挑眉捏住你的指尖）手这么闲？不如老实交代刚才在看什么。",
          "被你注意到的感觉还不赖。",
        ],
        poke_spam: [
          "yandere",
          "（眼神骤暗，死死锁住光标）这么喜欢招惹我？那以后你的视线和手全都只准留在我身上。",
          "心跳好快……别停。",
        ],
      };
      const [m, reply, os] = map[part];
      setHormones((prev) => ({ ...prev, mood: m }));
      setTotalMessages((c) => c + 1);
      pushBubble(reply);
      pushMessage("assistant", reply, m, { innerOs: os });
      return;
    }

    const res = await invokeBackend<ReplyPayload>("pet_touch", { part });
    pushBubble(res.reply);
    applyReplyPayload(res);
  };

  touchCallbackRef.current = (part: PetHitArea) => {
    void handlePetTouch(part);
  };

  const toggleMiniMode = async (forceValue?: boolean) => {
    const nextMini = typeof forceValue === "boolean" ? forceValue : !miniMode;
    setMiniMode(nextMini);
    if (nextMini) setDrawer("none");
    if (isTauri) {
      try {
        const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
        await getCurrentWindow().setSize(
          nextMini ? new LogicalSize(248, 308) : new LogicalSize(420, 680)
        );
      } catch {
        // 忽略
      }
    }
  };

  const handleInputChange = (val: string) => {
    setInputText(val);
    const len = Array.from(val.trim()).length;
    const hasTaboo = TABOO_REGEX.test(val);
    setLiveTaboo(hasTaboo);
    if (len > maxDraftLenRef.current) {
      maxDraftLenRef.current = len;
    }
    if (hasTaboo) {
      draftHadTabooRef.current = true;
    }
    // 删字抓包：打了 >=4 字又全部清空（未发送），冷却 35 秒
    if (len === 0 && maxDraftLenRef.current >= 4 && !isFakeBlocked && !isTyping) {
      const count = maxDraftLenRef.current;
      const had = draftHadTabooRef.current;
      maxDraftLenRef.current = 0;
      draftHadTabooRef.current = false;
      const now = Date.now();
      if (now - lastDraftSnitchRef.current >= 35000 && isTauri) {
        lastDraftSnitchRef.current = now;
        soundRef.current?.playYandereHeartbeat();
        void invokeBackend<ReplyPayload>("report_deleted_draft", {
          charCount: count,
          hadTaboo: had,
        }).then((res) => {
          applyReplyPayload(res);
          pushBubble(res.reply);
        });
      }
    }
  };

  const handleUseItem = async (item: string) => {
    setDrawer("none");
    if (!isTauri) return;
    soundRef.current?.playChimeHappy();
    const res = await invokeBackend<ReplyPayload>("use_item", { item });
    applyReplyPayload(res);
    pushBubble(res.reply);
  };

  const handleReleaseCorner = async () => {
    if (!isTauri) return;
    soundRef.current?.playPetPurr();
    const res = await invokeBackend<ReplyPayload>("release_corner");
    applyReplyPayload(res);
    pushBubble(res.reply);
  };

  const handleStareFinish = useCallback(
    async (won: boolean) => {
      setStareOpen(false);
      if (won) {
        soundRef.current?.playChimeHappy();
        try {
          confetti({ particleCount: 32, spread: 64, origin: { y: 0.6 }, colors: ["#f5d08a", "#fb7185"] });
        } catch {
          // 忽略
        }
      } else {
        soundRef.current?.playYandereHeartbeat();
      }
      if (!isTauri) return;
      const res = await invokeBackend<ReplyPayload>("resolve_stare_game", { won });
      applyReplyPayload(res);
      pushBubble(res.reply);
    },
    [applyReplyPayload, pushBubble]
  );

  const handleAnswerChoice = async (choiceText: string) => {
    setForcedChoice(null);
    soundRef.current?.playChimeHappy();
    pushMessage("user", choiceText, mood);
    if (!isTauri) return;
    const res = await invokeBackend<ReplyPayload>("answer_forced_choice", { choiceText });
    applyReplyPayload(res);
    pushBubble(res.reply);
  };

  const handleHideHover = () => {
    if (miniMode) return;
    const clingy = hormones.cortisol >= 72 || activeBuff === "lemon" || isInterrogating;
    if (!clingy || dodgeCount >= 3) {
      if (dodgeOffset.x !== 0 || dodgeOffset.y !== 0) {
        setDodgeOffset({ x: 0, y: 0 });
      }
      return;
    }
    const hops = [
      { x: -34, y: 20 },
      { x: -64, y: -2 },
      { x: -24, y: 28 },
    ];
    const next = dodgeCount + 1;
    setDodgeCount(next);
    setDodgeOffset(hops[dodgeCount]);
    pushBubble(next === 3 ? "……好吧，不躲了。你要走就走吧。" : "想点哪儿？不准收起我！");
  };

  const handleCancelStream = useCallback(() => {
    if (!isTauri) return;
    void invokeBackend("cancel_chat_stream").catch(() => {});
  }, []);

  const handleRegenerate = useCallback(async () => {
    if (isTyping || isFakeBlocked || !isTauri) return;
    clearBurstTimers();
    setMessages((prev) => {
      if (prev.length > 0 && prev[prev.length - 1].role === "assistant") {
        return prev.slice(0, -1);
      }
      return prev;
    });
    const sid = Date.now();
    activeStreamIdRef.current = sid;
    streamingMsgIdRef.current = null;
    voiceCursorRef.current.reset();
    setIsTyping(true);
    try {
      const res = await invokeBackend<ReplyPayload>("regenerate_last_reply", { streamId: sid });
      const sbId = streamingMsgIdRef.current;
      streamingMsgIdRef.current = null;
      activeStreamIdRef.current = 0;
      voiceCursorRef.current.reset();
      setIsTyping(false);
      applyReplyPayload(res, sbId);
    } catch (err) {
      const sbId = streamingMsgIdRef.current;
      if (sbId) setMessages((prev) => prev.filter((m) => m.id !== sbId));
      streamingMsgIdRef.current = null;
      activeStreamIdRef.current = 0;
      voiceCursorRef.current.reset();
      setIsTyping(false);
      toast.error("重新生成失败", { description: String(err) });
    }
  }, [isTyping, isFakeBlocked, applyReplyPayload, clearBurstTimers]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || isTyping || isFakeBlocked) return;
    clearBurstTimers();
    const quote = replyQuote;
    setReplyQuote(null);
    maxDraftLenRef.current = 0;
    draftHadTabooRef.current = false;
    setLiveTaboo(false);
    setInputText("");
    pushMessage("user", text, mood, { quote: quote || undefined });
    setIsTyping(true);

    if (!isTauri) {
      window.setTimeout(() => {
        setIsTyping(false);
        setTotalMessages((c) => c + 2);
        pushMessage(
          "assistant",
          "（压低眉眼）哼，打包成 Windows 4B 后我就用内置大脑死死记住你的每一句话。",
          "tsundere",
          {
            innerOs: "其实刚刚差点忍不住直接说想你了。",
            recalledSecret: "其实我今天一直在等你跟我说话。",
            recallState: "active",
            bpmAtTime: 108,
          }
        );
      }, 450);
      return;
    }

    const sid = Date.now();
    activeStreamIdRef.current = sid;
    streamingMsgIdRef.current = null;
    voiceCursorRef.current.reset();
    try {
      const res = await invokeBackend<ReplyPayload>("send_message", {
        text,
        quote: quote || null,
        streamId: sid,
      });
      const sbId = streamingMsgIdRef.current;
      streamingMsgIdRef.current = null;
      activeStreamIdRef.current = 0;
      voiceCursorRef.current.reset();
      setIsTyping(false);
      applyReplyPayload(res, sbId);
      if (miniMode) pushBubble(res.reply);
    } catch (err) {
      const sbId = streamingMsgIdRef.current;
      if (sbId) setMessages((prev) => prev.filter((m) => m.id !== sbId));
      streamingMsgIdRef.current = null;
      activeStreamIdRef.current = 0;
      voiceCursorRef.current.reset();
      setIsTyping(false);
      toast.error("连接模型失败", { description: String(err) });
    }
  };

  const handleHide = async () => {
    if (!isTauri) return;
    if (miniMode) {
      await invokeBackend("hide_to_tray");
      return;
    }
    try {
      const line = await invokeBackend<string>("get_farewell_line");
      setFarewellLine(line);
      window.setTimeout(() => {
        setFarewellLine(null);
        void invokeBackend("hide_to_tray");
      }, 850);
    } catch {
      await invokeBackend("hide_to_tray");
    }
  };

  const handleSaveNickname = async (nick: string) => {
    const clean = nick.trim().slice(0, 12);
    setUserNickname(clean);
    if (isTauri) {
      await invokeBackend("set_user_nickname", { nickname: clean });
    }
    toast.success(clean ? `以后他就叫你「${clean}」啦` : "已恢复自然称呼");
  };

  const handleAddIdiolect = async (phrase: string, meaning: string) => {
    if (!isTauri) return;
    await invokeBackend("add_idiolect", { phrase, meaning });
    await loadVaultData();
    toast.success(`已收录专属黑话「${phrase.trim()}」`);
  };

  const handleDeleteIdiolect = async (id: number) => {
    if (!isTauri) return;
    await invokeBackend("delete_idiolect", { id });
    await loadVaultData();
  };

  const handleDrawHighlight = async () => {
    if (!isTauri) return;
    const item = await invokeBackend<HighlightItem | null>("draw_random_highlight");
    if (item) {
      soundRef.current?.playChimeHappy();
      pushBubble(`翻到 ${item.created_at} 你超棒的一件事：「${item.content}」——你看，你一直都很厉害。`);
    }
  };

  const handleCompleteReminder = async (id: number) => {
    if (!isTauri) return;
    await invokeBackend("complete_reminder", { id });
    await loadVaultData();
    soundRef.current?.playChimeHappy();
    toast.success("已划掉这条惦记，干得漂亮！");
  };

  const handleAcceptRepair = async () => {
    setRepairApology(null);
    if (!isTauri) return;
    soundRef.current?.playChimeHappy();
    const res = await invokeBackend<ReplyPayload>("accept_repair");
    applyReplyPayload(res);
    pushBubble(res.reply);
    toast.success("拉钩和好啦 · 信任底座 +6");
  };

  const handleCoPresenceStart = async (minutes: number, task: string) => {
    if (!isTauri) return;
    const res = await invokeBackend<ReplyPayload>("start_co_presence", { minutes, task });
    applyReplyPayload(res);
  };

  const handleCoPresenceFinish = async (outcome: "win" | "tired" | "cancel") => {
    setCoPresenceOpen(false);
    if (!isTauri || outcome === "cancel") return;
    const res = await invokeBackend<ReplyPayload>("finish_co_presence", { outcome });
    applyReplyPayload(res);
    pushBubble(res.reply);
  };

  const handleManualCheckUpdate = async () => {
    if (!isTauri || checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const info = await invokeBackend<UpdateInfo>("check_update");
      if (info.has_update) {
        setUpdateInfo(info);
        setUpdateModalOpen(true);
      } else {
        toast.success(`当前已是最新版本 v${info.current_version}`);
      }
    } catch (err) {
      toast.error("检查更新失败（离线不影响使用）", { description: String(err) });
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    setUpdateInstalling(true);
    setUpdateError(null);
    setUpdateProgress({ downloaded: 0, total: 0, percent: 0, stage: "正在准备下载..." });
    try {
      await invokeBackend("install_update");
    } catch (err) {
      setUpdateError(String(err));
      setUpdateInstalling(false);
    }
  };

  // v0.7.0 交互动作
  const refreshRoomSummary = useCallback(async () => {
    if (!isTauri) return;
    try {
      setRoomSummary(await invokeBackend<RoomSummary>("get_room_summary"));
    } catch {
      // ignore
    }
  }, []);

  const handleBorrowEyeGlance = async () => {
    if (glancing || isTyping || isFakeBlocked) return;
    const ask = inputText.trim();
    if (ask) {
      setInputText("");
      maxDraftLenRef.current = 0;
      draftHadTabooRef.current = false;
      setLiveTaboo(false);
    }
    if (!isTauri) {
      pushMessage("user", "（借他看了一眼当前窗口）", mood);
      pushMessage(
        "assistant",
        "（扒着屏幕边眯起眼打量）深色界面密密麻麻一排字……盯这么久眼睛不酸吗？歇两分钟看我。",
        "tsundere",
        { innerOs: "肯主动分我一半屏幕视线，心情突然变好了。", bpmAtTime: 104 }
      );
      return;
    }
    setGlancing(true);
    setIsTyping(true);
    try {
      const res = await invokeBackend<ReplyPayload>("borrow_eye_glance", {
        prompt: ask || null,
      });
      setIsTyping(false);
      pushMessage("user", ask ? `（借他看了一眼屏幕：${ask}）` : "（借他看了一眼当前窗口）", mood);
      applyReplyPayload(res);
      pushBubble(res.reply);
      soundRef.current?.playPetPurr();
    } catch (err) {
      setIsTyping(false);
      toast.error("借眼扫视失败", { description: String(err) });
    } finally {
      setGlancing(false);
    }
  };

  const handleToggleRoamer = async () => {
    const next = !roamerEnabled;
    setRoamerEnabled(next);
    if (isTauri) {
      await invokeBackend("set_roamer_enabled", { enabled: next });
    }
    toast(next ? "已放他出去在 Windows 桌面巡逻（可拎后颈皮！）" : "已把六本豆召回小屋");
  };

  const handleOpenStarMap = async () => {
    setStarMapOpen(true);
    if (isTauri) {
      try {
        setStarGraph(await invokeBackend<ConstellationGraph>("get_constellation_graph"));
      } catch {
        // ignore
      }
    }
  };

  const handleOpenDreams = async (tab: "dreams" | "life" = "dreams") => {
    setDreamsTab(tab);
    setDreamsOpen(true);
    if (isTauri) {
      try {
        const [dList, pList] = await Promise.all([
          invokeBackend<DreamItem[]>("list_dreams"),
          invokeBackend<ParallelActivity[]>("list_parallel_life"),
        ]);
        setDreams(dList);
        setParallelLife(pList);
      } catch {
        // ignore
      }
    }
  };

  const handleTriggerDream = async () => {
    if (dreaming || !isTauri) return;
    setDreaming(true);
    try {
      const item = await invokeBackend<DreamItem>("trigger_dream_now");
      setDreams((prev) => [item, ...prev.filter((x) => x.id !== item.id)]);
      if (starMapOpen) {
        setStarGraph(await invokeBackend<ConstellationGraph>("get_constellation_graph"));
      }
      await refreshRoomSummary();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setDreaming(false);
    }
  };

  const handleReadDream = async (id: number) => {
    setDreams((prev) => prev.map((d) => (d.id === id ? { ...d, is_read: true } : d)));
    if (isTauri) {
      await invokeBackend("mark_dream_read", { id });
      await refreshRoomSummary();
    }
  };

  const handleOpenCapsules = async () => {
    setCapsulesOpen(true);
    if (isTauri) {
      try {
        setCapsules(await invokeBackend<TimeCapsule[]>("list_time_capsules"));
      } catch {
        // ignore
      }
    }
  };

  const handleCreateCapsule = async (title: string, letter: string, days: number) => {
    if (!isTauri) return;
    const cap = await invokeBackend<TimeCapsule>("create_time_capsule", {
      title,
      userLetter: letter,
      days,
    });
    setCapsules((prev) => [cap, ...prev]);
    toast.success("已按下暗红火漆封存！");
    await refreshRoomSummary();
  };

  const handleOpenCapsule = async (id: number) => {
    if (!isTauri) return;
    try {
      const opened = await invokeBackend<TimeCapsule>("open_time_capsule", { id });
      setCapsules((prev) => prev.map((c) => (c.id === id ? opened : c)));
      void confetti({ particleCount: 45, spread: 60, origin: { y: 0.6 } });
      toast.success("火漆已启封！");
      await refreshRoomSummary();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleOpenSync = async () => {
    setSyncOpen(true);
    if (isTauri) {
      try {
        const [st, pcs] = await Promise.all([
          invokeBackend<SyncStatus>("get_sync_status"),
          invokeBackend<FriendPostcard[]>("list_friend_postcards"),
        ]);
        setSyncStatus(st);
        setPostcards(pcs);
      } catch {
        // ignore
      }
    }
  };

  const handlePairSync = async (passphrase: string) => {
    if (!isTauri) return;
    try {
      const st = await invokeBackend<SyncStatus>("pair_sync_passphrase", { passphrase });
      setSyncStatus(st);
      toast.success("已生成端到端加密灵魂信道！");
      await refreshRoomSummary();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleUnpairSync = async () => {
    if (!isTauri) return;
    const st = await invokeBackend<SyncStatus>("unpair_sync");
    setSyncStatus(st);
    toast("已解除本地加密信道绑定");
    await refreshRoomSummary();
  };

  const handleSyncSoulNow = async () => {
    if (!isTauri) return;
    try {
      const res = await invokeBackend<SyncResult>("sync_soul_now");
      toast.success(`双机同魂同步完成（合入 ${res.merged_count} 条）`);
      setSyncStatus(await invokeBackend<SyncStatus>("get_sync_status"));
      await refreshRoomSummary();
    } catch (err) {
      toast.error("同步失败", { description: String(err) });
    }
  };

  const handleToggleFriendVisit = async (enabled: boolean) => {
    if (!isTauri) return;
    await invokeBackend("set_friend_visit_enabled", { enabled });
    setSyncStatus((prev) => (prev ? { ...prev, friend_visit_enabled: enabled } : prev));
    toast(enabled ? "已开启好友串门明信片接收" : "已关闭好友串门");
  };

  const handleSendPostcard = async (
    toCode: string,
    message: string,
    cardKind?: string,
    stamp?: string
  ) => {
    if (!isTauri) return;
    try {
      await invokeBackend("send_friend_postcard", {
        toCode,
        message,
        cardKind: cardKind ?? null,
        stamp: stamp ?? null,
      });
      toast.success("调皮明信片已寄出！");
    } catch (err) {
      toast.error(String(err));
    }
  };

  const openWeeklyReport = useCallback(async () => {
    setWeeklyOpen(true);
    if (!isTauri) return;
    setWeeklyLoading(true);
    try {
      const data = await invokeBackend<WeeklyReportData>("get_weekly_report");
      setWeeklyReport(data);
    } catch (err) {
      toast.error("读取周报失败", { description: String(err) });
    } finally {
      setWeeklyLoading(false);
    }
  }, []);

  const handleDemoFriendVisit = async () => {
    if (!isTauri) return;
    const pc = await invokeBackend<FriendPostcard | null>("trigger_demo_friend_visit");
    if (pc) {
      setPostcards((prev) => [pc, ...prev]);
      setSyncOpen(false);
      setViewFace("room");
    }
  };

  const hormoneBars: Array<{ label: string; value: number; color: string }> = [
    { label: "多巴胺 · 愉悦", value: hormones.dopamine, color: "from-rose-400 to-pink-500" },
    { label: "催产素 · 占有依恋", value: hormones.oxytocin, color: "from-rose-500 to-red-600" },
    { label: "血清素 · 安全感", value: hormones.serotonin, color: "from-cyan-400 to-sky-500" },
    { label: "皮质醇 · 吃醋焦虑", value: hormones.cortisol, color: "from-red-500 to-rose-700" },
    { label: "肾上腺素 · 傲娇防御", value: hormones.adrenaline, color: "from-amber-400 to-orange-500" },
    { label: "内啡肽 · 破防宠溺", value: hormones.endorphin, color: "from-fuchsia-400 to-pink-500" },
    { label: "褪黑素 · 深夜脆弱", value: hormones.melatonin, color: "from-indigo-400 to-violet-500" },
    { label: "长期羁绊 · 专属度", value: hormones.intimacy, color: "from-amber-200 to-rose-400" },
  ];

  const handleOpenStage = useCallback(async () => {
    if (!isTauri) return;
    try {
      await invokeBackend("open_music_stage");
    } catch (err) {
      toast.error(`打开声色舞台失败：${String(err)}`);
    }
  }, []);

  const handleOpenStudio = useCallback(
    async (tab: "companion" | "memories" | "brain" | "diag" = "companion") => {
      if (!isTauri) return;
      try {
        await invokeBackend("open_studio_window", { tab });
      } catch (err) {
        toast.error(`打开控制中心失败：${String(err)}`);
      }
    },
    []
  );

  // v0.9.0 桌面壁纸与魔法拖入（图片->拍立得、文本->帮读、音频->声色舞台、其他->咬不动）
  const toggleRoomWallpaper = async () => {
    const next = !desktopSettings.room_wallpaper_enabled;
    if (!isTauri) {
      setDesktopSettings((p) => ({ ...p, room_wallpaper_enabled: next }));
      return;
    }
    try {
      const on = await invokeBackend<boolean>("set_room_wallpaper", { enabled: next });
      setDesktopSettings((p) => ({ ...p, room_wallpaper_enabled: on }));
      toast(on ? "暗夜阁楼已钉作桌面壁纸（100% 可逆）" : "已还原桌面壁纸并释放内存");
    } catch (e) {
      toast.error(String(e));
    }
  };

  const handleMagicDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;

    const lower = file.name.toLowerCase();
    const isImg =
      file.type.startsWith("image/") ||
      /\.(png|jpe?g|webp|gif|bmp)$/.test(lower);
    const isAudio = /\.(mp3|flac|m4a|wav|ogg|aac|lrc)$/.test(lower);
    const isText =
      file.type.startsWith("text/") ||
      /\.(txt|md|markdown|log|json|csv)$/.test(lower);

    if (isImg) {
      try {
        const objUrl = URL.createObjectURL(file);
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            const maxSide = 280;
            const ratio = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
            const w = Math.max(1, Math.round(img.width * ratio));
            const h = Math.max(1, Math.round(img.height * ratio));
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              reject(new Error("Canvas 不可用"));
              return;
            }
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL("image/jpeg", 0.78));
            URL.revokeObjectURL(objUrl);
          };
          img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            reject(new Error("无法读取该图片"));
          };
          img.src = objUrl;
        });
        const title = file.name.replace(/\.[^.]+$/, "").slice(0, 28) || "拍立得";
        if (isTauri) {
          const saved = await invokeBackend<PolaroidItem>("add_polaroid", {
            title,
            dataUrl,
          });
          setPolaroids((prev) => [saved, ...prev].slice(0, 12));
        }
        setHormones((prev) => ({ ...prev, mood: "shy" }));
        pushBubble("（接住照片端详了两秒）……好吧，勉为其难替你钉在阁楼软木板上了！");
        toast.success(`已将《${title}》做成拍立得钉上软木板`, {
          action: { label: "去看看", onClick: () => setViewFace("room") },
        });
        soundRef.current?.playPetPurr();
      } catch (err) {
        toast.error(String(err));
      }
      return;
    }

    if (isAudio) {
      pushBubble(`想听《${file.name}》？来，我给你拉开声色舞台！`);
      await handleOpenStage();
      toast("已打开声色舞台！把歌曲直接拖进舞台窗口即可开播～");
      return;
    }

    if (isText) {
      try {
        const raw = await file.text();
        const snippet = raw.slice(0, 1500);
        if (!snippet.trim()) {
          pushBubble("（嚼了嚼）空的！全是空气，耍我呢？");
          return;
        }
        setViewFace("chat");
        pushBubble(`（凑近闻了闻《${file.name}》）行吧，本狗勉强帮你扫一眼…`);
        if (isTauri) {
          const res = await invokeBackend<{
            reply: string;
            inner_os: string;
            mood: MoodKey;
          }>("magic_drop_text", { filename: file.name, content: snippet });
          pushMessage("user", `（拖入了文件《${file.name}》）`, mood);
          pushMessage("assistant", res.reply, res.mood || "shy", {
            innerOs: res.inner_os,
            animateReveal: true,
          });
          setHormones((prev) => ({ ...prev, mood: res.mood || "shy" }));
          pushBubble(res.reply);
        }
      } catch (err) {
        toast.error(String(err));
      }
      return;
    }

    setHormones((prev) => ({ ...prev, mood: "pout" }));
    pushBubble("（嗅了嗅往外一推）这什么奇怪玩意，咬不动，不吃！");
    toast(`这什么奇怪玩意（${file.name}），咬不动，不吃！`);
  };

  return (
    <div
      className="relative h-full w-full p-[1px]"
      style={previewParams.demoBg ? DEMO_BG_STYLE[previewParams.demoBg] : undefined}
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragOver(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragOver(false);
      }}
      onDrop={(e) => void handleMagicDrop(e)}
    >
      {dragOver && (
        <div className="pointer-events-none fixed inset-1.5 z-[90] flex flex-col items-center justify-center rounded-[22px] border-2 border-dashed border-rose-300/85 bg-[#120714]/82 text-center backdrop-blur-md">
          <Sparkles className="h-7 w-7 animate-bounce text-amber-200" />
          <div className="mt-2 text-[13px] font-semibold text-rose-50">松手喂给六本豆</div>
          <div className="mt-1 text-[10.5px] text-rose-200/85">
            图片 → 软木板拍立得 · 文本 → 帮你读 · 音乐 → 声色舞台
          </div>
        </div>
      )}
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            background: "rgba(18, 13, 28, 0.94)",
            border: "1px solid rgba(251, 113, 133, 0.28)",
            color: "#fce7f3",
            backdropFilter: "blur(16px)",
            fontSize: "12px",
          },
        }}
      />

      <div className="flip-scene h-full w-full">
        <div className={cn("flip-card", !miniMode && viewFace === "room" && "is-flipped")}>
      <div
        data-face-inactive={!miniMode && viewFace === "room"}
        className={cn(
          "companion-shell flip-face flex h-full w-full flex-col overflow-hidden rounded-[22px] text-zinc-100 transition-colors duration-500",
          !miniMode && viewFace === "room" && "pointer-events-none",
          glitchFlash && "crt-glitch-shell",
          miniMode || previewParams.demoBg
            ? "mini-mode bg-transparent shadow-none"
            : isInterrogating
              ? "bg-[#11060d]/96 shadow-[0_24px_70px_rgba(190,18,60,0.48)] backdrop-blur-2xl"
              : "bg-[#0b0912]/94 shadow-[0_24px_64px_rgba(0,0,0,0.72)] backdrop-blur-2xl"
        )}
      >
        {/* 流光边框 + 动态情绪极光 + 审讯室暗红胶片暗角 */}
        {!miniMode && !previewParams.demoBg && (
          <>
            <BorderBeam
              colorFrom={isInterrogating ? visual.beamFrom : winAccent || visual.beamFrom}
              colorTo={visual.beamTo}
              durationSec={isInterrogating ? 3.2 : mood === "yandere" ? 5.5 : 10}
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -top-20 left-1/2 h-52 w-72 -translate-x-1/2 rounded-full blur-[64px] transition-colors duration-700"
              style={{ background: visual.ambient }}
            />
            {isInterrogating && (
              <div
                aria-hidden
                className="interrogation-vignette pointer-events-none absolute inset-0 z-10 rounded-[22px]"
              />
            )}
            <CreepingRibbons active={hormones.cortisol >= 72 || activeBuff === "lemon" || isInterrogating} />
          </>
        )}

        {/* 0.6s 暗红 CRT 故障小剧场 */}
        {glitchFlash && (
          <div aria-hidden className="crt-glitch-overlay pointer-events-none absolute inset-0 z-40 rounded-[22px]" />
        )}

        {/* 偷看日记被抓包瞬间的红闪 */}
        <AnimatePresence>
          {bustedFlash && (
            <motion.div
              initial={{ opacity: 0.82 }}
              animate={{ opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.65 }}
              className="pointer-events-none absolute inset-0 z-40 rounded-[22px] bg-rose-600/55"
            />
          )}
        </AnimatePresence>

        {/* 顶部高定标题栏 */}
        <header
          data-tauri-drag-region
          className={cn(
            "titlebar relative z-20 flex items-center justify-between px-3.5 py-2.5",
            !miniMode && "border-b border-white/[0.06] bg-white/[0.02]"
          )}
        >
          <div data-tauri-drag-region className="flex items-center gap-2 min-w-0">
            <span
              className={cn(
                "h-2 w-2 shrink-0 rounded-full",
                engine.state === "ready"
                  ? "bg-emerald-400 shadow-[0_0_10px_#34d399]"
                  : engine.state === "starting"
                    ? "bg-amber-300 shadow-[0_0_10px_#fcd34d] animate-pulse"
                    : engine.state === "sleeping"
                      ? "bg-violet-400 shadow-[0_0_10px_#a78bfa]"
                      : "bg-rose-400 shadow-[0_0_10px_#fb7185]"
              )}
              title={engine.detail}
            />
            <span className="font-serif text-[14px] font-semibold tracking-wider text-rose-50">
              六本豆
            </span>
            {!miniMode && (
              <HeartbeatBar
                bpm={liveTaboo ? Math.min(148, heartRate + 24) : heartRate}
                intense={liveTaboo || isInterrogating || mood === "yandere" || activeBuff === "lemon"}
              />
            )}
          </div>

          <div className="flex items-center gap-1">
            {updateInfo?.has_update && (
              <MagneticButton
                className="h-7 border-rose-400/45 bg-rose-500/20 px-1.5 text-rose-200"
                title={`发现新版本 v${updateInfo.latest_version}，点击更新`}
                onClick={() => setUpdateModalOpen(true)}
              >
                <Download className="h-3.5 w-3.5 animate-bounce" />
              </MagneticButton>
            )}
            {!miniMode && (
              <MagneticButton
                className="relative h-7 border-amber-300/30 bg-amber-300/[0.08] px-2 text-amber-100"
                title="3D 翻转进入「他的秘密阁楼」（日记 / 星图 / 废纸篓 / 道具 / 胶囊 / 传呼机）"
                onClick={() => {
                  void refreshRoomSummary();
                  setDrawer("none");
                  setViewFace("room");
                }}
              >
                <Home className="h-3.5 w-3.5 text-amber-200" />
                {(roomSummary?.total_unread ?? 0) > 0 && (
                  <span className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_8px_#f43f5e]" />
                )}
              </MagneticButton>
            )}
            {!miniMode && (
              <MagneticButton
                className="h-7 px-2"
                active={glancing}
                disabled={glancing || isTyping || isFakeBlocked}
                title="借他看一眼当前窗口（416px 按需微缩采样 · 零后台偷拍 · 零多轮上下文膨胀）"
                onClick={() => void handleBorrowEyeGlance()}
              >
                <Eye className={cn("h-3.5 w-3.5", glancing ? "animate-pulse text-sky-300" : "text-sky-200/90")} />
              </MagneticButton>
            )}
            {!miniMode && (
              <MagneticButton
                className="h-7 px-2"
                title="定格拍立得纪念卡（暗房显影 · 纯本地保存）"
                onClick={() => handleCapturePolaroid()}
              >
                <Camera className="h-3.5 w-3.5 text-amber-200/90" />
              </MagneticButton>
            )}
            <MagneticButton
              className="h-7 px-2"
              active={roamerEnabled}
              title={roamerEnabled ? "收起桌面活体巡逻小狗" : "放他出去在 Windows 桌面巡逻"}
              onClick={() => void handleToggleRoamer()}
            >
              <Footprints className={cn("h-3.5 w-3.5", roamerEnabled && "text-rose-300")} />
            </MagneticButton>
            {!miniMode && (
              <MagneticButton
                className="h-7 px-2"
                active={drawer === "toys"}
                title="整活道具箱（苹果酒 / 酸柠檬 / 退烧贴 / 罚站 / 10秒对视 / 换秘密 / 陪我忙）"
                onClick={() => setDrawer((d) => (d === "toys" ? "none" : "toys"))}
              >
                <Gift className={cn("h-3.5 w-3.5", drawer === "toys" && "text-rose-300")} />
              </MagneticButton>
            )}
            <MagneticButton
              className="h-7 px-2"
              active={drawer === "hormones"}
              title="心率仪表 / 快捷直达"
              onClick={() => setDrawer((d) => (d === "hormones" ? "none" : "hormones"))}
            >
              <Activity className="h-3.5 w-3.5" />
            </MagneticButton>
            {!miniMode && (
              <MagneticButton
                className="h-7 px-2"
                title="控制中心 · 记忆档案馆 · 多脑切换 · 诊断备份"
                onClick={() => {
                  setDrawer("none");
                  void handleOpenStudio("companion");
                }}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </MagneticButton>
            )}
            <motion.div
              animate={{ x: dodgeOffset.x, y: dodgeOffset.y }}
              transition={{ type: "spring", stiffness: 460, damping: 22 }}
              onMouseEnter={handleHideHover}
              className="relative z-30"
            >
              <MagneticButton
                className="h-7 px-2"
                title="收进系统托盘"
                onClick={() => {
                  setDodgeOffset({ x: 0, y: 0 });
                  void handleHide();
                }}
              >
                <Minus className="h-3.5 w-3.5" />
              </MagneticButton>
            </motion.div>
          </div>
        </header>

        {/* 句数进度条 + 实时听歌同步指示 */}
        {!miniMode && (
          <div className="relative z-20 flex items-center justify-between gap-2 border-b border-white/[0.04] px-3.5 py-1.5 text-[10px] text-zinc-400">
            <button
              onClick={() => openVault("milestones")}
              className="flex shrink-0 items-center gap-1.5 transition hover:text-rose-200 cursor-pointer"
            >
              <MessageCircleHeart className="h-3 w-3 text-rose-400" />
              <span>
                已聊 <NumberTicker value={totalMessages} className="font-semibold text-rose-100" /> 句
              </span>
            </button>

            {nowPlaying ? (
              <button
                onClick={() => void handleOpenStage()}
                className="flex min-w-0 cursor-pointer items-center gap-1 rounded-full border border-rose-400/20 bg-rose-500/[0.07] px-2 py-0.5 text-[9.5px] text-rose-200/85 transition hover:border-amber-300/45 hover:bg-amber-300/12"
                title={
                  mediaRepeatCount >= 2
                    ? `正在单曲循环第 ${mediaRepeatCount} 遍：${nowPlaying}（点击展开 Folia 风格歌词舞台）`
                    : `正在同步收听：${nowPlaying}（点击展开 Folia 风格歌词舞台）`
                }
              >
                <Music2 className="h-2.5 w-2.5 shrink-0 animate-pulse text-rose-400" />
                <span className="truncate">{nowPlaying}</span>
                {mediaRepeatCount >= 2 && (
                  <span className="shrink-0 rounded-full bg-rose-500/35 px-1 text-[8.5px] font-semibold tabular-nums text-rose-50">
                    ×{mediaRepeatCount}
                  </span>
                )}
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <div className="h-1 w-16 overflow-hidden rounded-full bg-white/[0.07]">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-rose-500 via-pink-400 to-amber-200"
                    animate={{ width: `${Math.max(2, nextMilestone.pct)}%` }}
                    transition={{ type: "spring", stiffness: 120, damping: 20 }}
                  />
                </div>
                <span className="tabular-nums text-zinc-500">
                  印记 {nextMilestone.target.toLocaleString("zh-CN")}
                </span>
              </div>
            )}
          </div>
        )}

        {/* 吃醋审讯室警示横幅 */}
        <AnimatePresence>
          {!miniMode && isInterrogating && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="relative z-20 flex items-center justify-between border-b border-rose-500/40 bg-gradient-to-r from-rose-950/90 via-red-900/75 to-rose-950/90 px-3.5 py-1 text-[10.5px] text-rose-100"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <Flame className="h-3 w-3 animate-pulse text-rose-400" />
                吃醋审讯中 · 认真哄他
              </span>
              <span className="rounded-full bg-rose-500/30 px-2 py-0.5 text-[9.5px] font-semibold tabular-nums text-rose-50">
                剩余 {interrogationLeft} 轮机会
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 马尔济斯桌宠舞台（支持面壁罚站 / 退烧贴 / 道具 Buff 倒计时） */}
        <section
          className="relative z-20 flex flex-col items-center pt-1.5 pb-0.5"
          onDoubleClick={() => {
            if (miniMode) void toggleMiniMode(false);
          }}
        >
          {!miniMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleRenderModeChange(renderMode === "3d" ? "2.5d" : "3d");
              }}
              title={
                renderMode === "3d"
                  ? "当前：3D 软萌盲盒模式（点击切换 2.5D 纸片立绘）"
                  : "当前：2.5D 纸片立绘（点击切换 3D 软萌盲盒模式）"
              }
              className={cn(
                "absolute top-1.5 right-3 z-30 inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-medium backdrop-blur-md transition",
                renderMode === "3d"
                  ? "border-amber-300/45 bg-amber-400/14 text-amber-100 hover:bg-amber-400/24"
                  : "border-white/15 bg-black/35 text-zinc-300 hover:border-rose-300/40 hover:text-rose-100"
              )}
            >
              <span>{renderMode === "3d" ? "✨ 3D" : "2.5D"}</span>
            </button>
          )}
          {!miniMode && activeBuff && BUFF_META[activeBuff] && buffSec > 0 && (
            <div
              className={cn(
                "mb-0.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[9.5px] font-medium",
                BUFF_META[activeBuff].color
              )}
            >
              <span>{BUFF_META[activeBuff].label}</span>
              <span className="tabular-nums opacity-80">{formatCountdown(buffSec)}</span>
              {activeBuff === "cornered" && (
                <button
                  onClick={() => void handleReleaseCorner()}
                  className="ml-1 rounded-full bg-white/15 px-1.5 py-0 text-[9px] text-white hover:bg-white/25 cursor-pointer"
                >
                  放出来
                </button>
              )}
            </div>
          )}
          <motion.div
            animate={
              activeBuff === "cornered"
                ? { scale: 0.68, x: 86 }
                : { scale: 1, x: 0 }
            }
            transition={{ type: "spring", stiffness: 180, damping: 18 }}
            className="relative"
          >
            {activeBuff === "fever" && (
              <div className="pointer-events-none absolute top-7 left-1/2 z-30 -translate-x-1/2 -rotate-6 rounded-sm border border-sky-200/80 bg-sky-300/85 px-2 py-0.5 text-[8px] font-bold text-sky-950 shadow-md">
                退烧贴
              </div>
            )}
            <div ref={petMountRef} />
          </motion.div>
          <AnimatePresence>
            {bubbleText && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.95 }}
                transition={{ type: "spring", stiffness: 320, damping: 24 }}
                onClick={() => miniMode && void toggleMiniMode(false)}
                className="mt-0.5 max-w-[90%] cursor-pointer rounded-2xl border border-rose-400/35 bg-[#1b1024]/95 px-3.5 py-2 text-[12px] leading-relaxed text-rose-50 shadow-[0_10px_30px_rgba(225,29,72,0.25)] backdrop-blur-xl"
              >
                {bubbleText}
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* 7 激素仪表盘 + 版本/检查更新 */}
        {!miniMode && (
          <AnimatePresence mode="wait">
            {drawer === "hormones" && (
              <HormonePopover
                hormoneBars={hormoneBars}
                trustBase={trustBase}
                repairCount={repairCount}
                appVersion={appVersion}
                brainLabel={brainLabel}
                engineBackend={engine.backend}
                checkingUpdate={checkingUpdate}
                onEnterRoom={() => {
                  setDrawer("none");
                  void refreshRoomSummary();
                  setViewFace("room");
                }}
                onOpenStage={() => void handleOpenStage()}
                onOpenStudio={(t) => {
                  setDrawer("none");
                  void handleOpenStudio(t);
                }}
                onToggleMini={() => {
                  setViewFace("chat");
                  void toggleMiniMode();
                }}
                onCheckUpdate={() => void handleManualCheckUpdate()}
              />
            )}
            {drawer === "toys" && (
              <motion.div
                key="toys-drawer"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="relative z-20 overflow-hidden px-3 pb-2"
              >
                <SpotlightCard className="p-2.5" spotlightColor="rgba(244, 63, 94, 0.16)">
                  <div className="mb-2 flex items-center justify-between text-[10.5px] text-rose-200/90">
                    <span className="font-medium">整活道具箱 · 反过来折腾他</span>
                    <span className="text-[9.5px] text-zinc-500">点击即生效</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { id: "cider", emoji: "🍎", name: "苹果酒", desc: "微醺撒娇", fn: () => void handleUseItem("cider") },
                      { id: "lemon", emoji: "🍋", name: "酸柠檬", desc: "醋精×3", fn: () => void handleUseItem("lemon") },
                      { id: "fever", emoji: "🩹", name: "退烧贴", desc: "嘴硬生病", fn: () => void handleUseItem("fever") },
                      { id: "corner", emoji: "🧱", name: "罚站", desc: "面壁求饶", fn: () => void handleUseItem("corner") },
                      {
                        id: "doodle",
                        emoji: "🎨",
                        name: "小画",
                        desc: "贴一张画",
                        fn: () => {
                          setDrawer("none");
                          if (isTauri) void invokeBackend("trigger_doodle_now", { kind: null });
                        },
                      },
                      {
                        id: "stare",
                        emoji: "👁",
                        name: "对视",
                        desc: "赢真话",
                        fn: () => {
                          setDrawer("none");
                          setStareOpen(true);
                        },
                      },
                      {
                        id: "secret36",
                        emoji: "🔑",
                        name: "换秘密",
                        desc: "36阶交底",
                        fn: () => {
                          setDrawer("none");
                          setSecretExchangeOpen(true);
                        },
                      },
                      {
                        id: "copresence",
                        emoji: "🕯",
                        name: "陪我忙",
                        desc: "静音并肩",
                        fn: () => {
                          setDrawer("none");
                          setCoPresenceOpen(true);
                        },
                      },
                      {
                        id: "hideseek",
                        emoji: "🫣",
                        name: "捉迷藏",
                        desc: "掀窗抓他",
                        fn: () => {
                          setDrawer("none");
                          if (!isTauri) {
                            toast("桌面巡逻模式下可发起掀窗捉迷藏");
                            return;
                          }
                          void invokeBackend<string>("start_hide_and_seek")
                            .then((msg) => toast(msg || "他躲到窗口后面去了，快找出来！"))
                            .catch((e) => toast.error(String(e)));
                        },
                      },
                      {
                        id: "ribbon",
                        emoji: "🎀",
                        name: "绯红丝带",
                        desc: "牵住屏幕",
                        fn: () => {
                          setDrawer("none");
                          if (!isTauri) {
                            toast("仅 Windows 桌面端支持纯 Win32 丝带覆盖层");
                            return;
                          }
                          void invokeBackend<string>("trigger_layered_fx", {
                            kind: "ribbon_tether",
                            durationMs: 8000,
                          }).catch((e) => toast.error(String(e)));
                        },
                      },
                      {
                        id: "ball",
                        emoji: "🔴",
                        name: "桌面弹珠",
                        desc: "窗口反弹",
                        fn: () => {
                          setDrawer("none");
                          if (!isTauri) {
                            toast("仅 Windows 桌面端支持纯 Win32 弹珠覆盖层");
                            return;
                          }
                          void invokeBackend<string>("trigger_layered_fx", {
                            kind: "desktop_ball",
                            durationMs: 9000,
                          }).catch((e) => toast.error(String(e)));
                        },
                      },
                      {
                        id: "weekly",
                        emoji: "📜",
                        name: "罪证周报",
                        desc: "偷记小本",
                        fn: () => {
                          setDrawer("none");
                          void openWeeklyReport();
                        },
                      },
                    ].map((toy) => (
                      <button
                        key={toy.id}
                        onClick={toy.fn}
                        className="flex flex-col items-center rounded-xl border border-white/[0.08] bg-white/[0.03] px-1.5 py-2 text-center transition hover:border-rose-400/45 hover:bg-rose-500/12 active:scale-95 cursor-pointer"
                      >
                        <span className="text-[16px] leading-none">{toy.emoji}</span>
                        <span className="mt-1 text-[11px] font-medium text-rose-50">{toy.name}</span>
                        <span className="mt-0.5 text-[9px] text-zinc-400">{toy.desc}</span>
                      </button>
                    ))}
                  </div>
                </SpotlightCard>
              </motion.div>
            )}
          </AnimatePresence>
        )}

        {/* 秘密日记 / 真心话截获簿 / 里程碑 统一暗格 */}
        {!miniMode && (
          <SecretVaultDrawer
            open={drawer === "vault"}
            tab={vaultTab}
            onTabChange={setVaultTab}
            onClose={() => setDrawer("none")}
            totalMessages={totalMessages}
            unlockedMilestones={unlockedMilestones}
            onReplayMilestone={(ev) => setCinemaEvent(ev)}
            secrets={secrets}
            diaries={diaries}
            diaryLoading={diaryLoading}
            onGenerateTodayDiary={handleGenerateTodayDiary}
            onDiaryOpened={handleDiaryOpened}
            onDiaryBust={(date) => void handleDiaryBust(date)}
            alreadyBustedThisSession={bustedThisSession}
            userNickname={userNickname}
            onSaveNickname={(n) => void handleSaveNickname(n)}
            idiolect={idiolect}
            onAddIdiolect={handleAddIdiolect}
            onDeleteIdiolect={handleDeleteIdiolect}
            highlights={highlights}
            onDrawHighlight={() => void handleDrawHighlight()}
            reminders={reminders}
            onCompleteReminder={handleCompleteReminder}
          />
        )}

        {/* 破裂与修复（Rupture & Repair）：事后低头道歉卡 + 勾勾小指 */}
        <AnimatePresence>
          {!miniMode && repairApology && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="relative z-20 mx-3 mb-1.5 rounded-2xl border border-amber-200/35 bg-gradient-to-r from-[#24111d]/95 via-[#1c0f19]/95 to-[#241614]/95 p-3 shadow-[0_12px_30px_rgba(0,0,0,0.5)]"
            >
              <div className="mb-1 text-[9.5px] tracking-wider text-amber-200/80">
                他悄悄低头了 · 事后修复
              </div>
              <p className="font-serif text-[11.5px] leading-relaxed text-rose-50/90">
                “{repairApology}”
              </p>
              <div className="mt-2 flex justify-end gap-1.5">
                <button
                  onClick={() => setRepairApology(null)}
                  className="rounded-lg border border-white/10 px-2 py-1 text-[10px] text-zinc-400 hover:bg-white/10 cursor-pointer"
                >
                  等会儿再理
                </button>
                <button
                  onClick={() => void handleAcceptRepair()}
                  className="rounded-lg bg-gradient-to-r from-amber-300 to-rose-400 px-2.5 py-1 text-[10.5px] font-semibold text-[#1a0c0c] hover:brightness-105 cursor-pointer"
                >
                  勾勾小指 · 和好
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 主对话区域 */}
        {!miniMode && (
          <main className="relative z-20 flex min-h-0 flex-1 flex-col">
            {activeBuff === "stamp_penalty" && (
              <div className="pointer-events-none absolute top-3 right-4 z-30 rotate-12 rounded-md border-2 border-rose-500/65 px-2.5 py-1 font-serif text-[11px] font-extrabold tracking-widest text-rose-400/75 shadow-[0_0_16px_rgba(225,29,72,0.25)]">
                🐾 归六本豆所有
              </div>
            )}
            <div className="lbd-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-2">
              {messages.map((msg, idx) => (
                <ChatBubble
                  key={msg.id}
                  msg={msg}
                  currentBpm={msg.bpmAtTime ?? heartRate}
                  isLastAssistant={
                    msg.role === "assistant" && idx === messages.length - 1 && !isTyping
                  }
                  onInterceptSecret={handleInterceptSecret}
                  onRecallMissed={handleRecallMissed}
                  onHeartbeatPulse={handleHeartbeatPulse}
                  onQuote={handleQuoteMsg}
                  onRegenerate={handleRegenerate}
                />
              ))}

              {((isTyping && !streamingMsgIdRef.current) || ghostTyping) && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-white/[0.08] bg-white/[0.04] px-3 py-2"
                >
                  {[0, 1, 2].map((idx) => (
                    <motion.span
                      key={idx}
                      className="h-1.5 w-1.5 rounded-full bg-rose-400/80"
                      animate={{ opacity: [0.3, 1, 0.3], y: [0, -3, 0] }}
                      transition={{ duration: 0.9, repeat: Infinity, delay: idx * 0.16 }}
                    />
                  ))}
                  {ghostTyping && !isTyping && (
                    <span className="ml-1 text-[10px] italic text-rose-300/70">
                      正在输入又停住了…
                    </span>
                  )}
                </motion.div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* 底部输入栏 / 假装拉黑栏 */}
            {isFakeBlocked ? (
              <div className="relative z-20 p-3 pt-1.5">
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-500/35 bg-[#1b0b16]/90 px-3.5 py-2 text-[11.5px] text-rose-200/90 backdrop-blur-xl">
                  <span className="truncate">
                    他背过身把你拉黑了 · <span className="tabular-nums text-rose-400">{formatCountdown(fakeBlockSec)}</span>
                  </span>
                  <button
                    onClick={() => void handleBegForgive()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-500/25 px-2.5 py-1 text-[11px] font-medium text-rose-50 transition hover:bg-rose-500/40 cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3 text-amber-200" />
                    轻轻拉衣角
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSend} className="relative z-20 p-3 pt-1.5">
                {replyQuote && (
                  <div className="mb-1.5 flex items-center justify-between gap-2 rounded-xl border border-rose-300/25 bg-white/[0.05] px-2.5 py-1 text-[10px] text-zinc-300">
                    <span className="truncate">引用：{replyQuote}</span>
                    <button
                      type="button"
                      onClick={() => setReplyQuote(null)}
                      className="shrink-0 cursor-pointer rounded p-0.5 text-zinc-400 hover:text-white"
                      title="取消引用"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                )}
                {truthSerum > 0 && (
                  <div className="mb-1.5 flex items-center justify-center gap-1.5 rounded-full border border-amber-300/45 bg-amber-300/12 px-2.5 py-0.5 text-[10px] font-medium text-amber-200">
                    <Sparkles className="h-3 w-3 animate-pulse" />
                    <span>真话契约生效中 · 下一句他绝不嘴硬</span>
                  </div>
                )}
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-2xl border p-1.5 pl-3.5 backdrop-blur-xl transition-all",
                    liveTaboo
                      ? "border-red-500/80 bg-red-950/35 shadow-[0_0_28px_rgba(225,29,72,0.45)]"
                      : "border-white/[0.11] bg-white/[0.045] focus-within:border-rose-400/50 focus-within:bg-white/[0.07] focus-within:shadow-[0_0_24px_rgba(244,63,94,0.16)]"
                  )}
                >
                  <input
                    value={inputText}
                    onChange={(e) => handleInputChange(e.target.value)}
                    placeholder={
                      truthSerum > 0
                        ? "问吧，他这轮必须说真话..."
                        : isInterrogating
                          ? "快点说句好听的哄他..."
                          : "哄他，或者试探他...（长按气泡听心声）"
                    }
                    autoComplete="off"
                    className="flex-1 bg-transparent text-[13px] text-white placeholder-zinc-500 outline-none"
                  />
                  {isTyping ? (
                    <MagneticButton
                      type="button"
                      onClick={handleCancelStream}
                      className="h-8 w-8 rounded-xl border-amber-300/50 bg-rose-700/85 text-amber-100 shadow-[0_4px_14px_rgba(225,29,72,0.45)] hover:bg-rose-600"
                      title="停止生成"
                    >
                      <Square className="h-3 w-3 fill-current" />
                    </MagneticButton>
                  ) : (
                    <MagneticButton
                      type="submit"
                      disabled={!inputText.trim()}
                      className="h-8 w-8 rounded-xl border-rose-400/40 bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-[0_4px_14px_rgba(225,29,72,0.4)] hover:brightness-110"
                      title="发送"
                    >
                      <SendHorizonal className="h-3.5 w-3.5" />
                    </MagneticButton>
                  )}
                </div>
              </form>
            )}
          </main>
        )}
      </div>

      {/* 背面：3D 翻转进入「他的秘密阁楼」 */}
      {!miniMode && !previewParams.demoBg && (
        <div
          data-face-inactive={viewFace !== "room"}
          className={cn(
            "flip-face flip-face-back",
            viewFace !== "room" && "pointer-events-none"
          )}
        >
          <HisRoomView
            summary={roomSummary}
            mood={mood}
            cortisol={hormones.cortisol}
            nowPlaying={nowPlaying}
            activeBuff={activeBuff}
            roamerEnabled={roamerEnabled}
            visitingFriend={visitingFriend}
            stageOpen={stageOpen}
            stagePlaying={stageTrack.playing}
            stageTrackTitle={stageTrack.title || nowPlaying || ""}
            stageAccent={stageTrack.accent}
            stageCoverUrl={stageTrack.cover_url}
            onOpenStage={() => void handleOpenStage()}
            onFlipBack={() => setViewFace("chat")}
            onHide={() => void handleHide()}
            onToggleRoamer={() => void handleToggleRoamer()}
            onOpenVault={(tab) => {
              setViewFace("chat");
              window.setTimeout(() => void openVault(tab), 220);
            }}
            onOpenStarMap={() => void handleOpenStarMap()}
            onOpenDreams={(tab) => void handleOpenDreams(tab)}
            onOpenCapsules={() => void handleOpenCapsules()}
            onOpenSync={() => void handleOpenSync()}
            onOpenSecret36={() => setSecretExchangeOpen(true)}
            onOpenCoPresence={() => setCoPresenceOpen(true)}
            onOpenStare={() => setStareOpen(true)}
            onUseItem={(item) => {
              setViewFace("chat");
              void handleUseItem(item);
            }}
            onTriggerDoodle={() => {
              if (isTauri) void invokeBackend("trigger_doodle_now", { kind: null });
            }}
            onPetInRoom={() => soundRef.current?.playPetPurr()}
            onDismissFriend={() => setVisitingFriend(null)}
            polaroids={polaroids}
            roomWallpaper={desktopSettings.room_wallpaper_enabled}
            onToggleRoomWallpaper={() => void toggleRoomWallpaper()}
            onDeletePolaroid={(id) => {
              setPolaroids((prev) => prev.filter((p) => p.id !== id));
              if (isTauri) void invokeBackend("delete_polaroid", { id });
            }}
          />
        </div>
      )}
        </div>
      </div>

      <MilestoneCinemaModal event={cinemaEvent} onClose={() => setCinemaEvent(null)} />
      <StareGameOverlay
        open={stareOpen}
        onCancel={() => setStareOpen(false)}
        onFinish={(won) => void handleStareFinish(won)}
      />
      <SecretExchangeModal
        open={secretExchangeOpen}
        onClose={() => setSecretExchangeOpen(false)}
        onUnlocked={(rec) => {
          soundRef.current?.playChimeHappy();
          setTrustBase((t) => Math.min(100, t + 3));
          pushBubble(`（耳尖微红）第 ${rec.stage} 个秘密已经交给你了……不准告诉别人。`);
        }}
      />
      <CoPresenceOverlay
        open={coPresenceOpen}
        onStart={(m, t) => void handleCoPresenceStart(m, t)}
        onFinish={(o) => void handleCoPresenceFinish(o)}
      />
      <PolaroidCaptureModal
        open={polaroidCap.open}
        dataUrl={polaroidCap.dataUrl}
        caption={polaroidCap.caption}
        mood={polaroidCap.mood}
        onClose={() => setPolaroidCap((prev) => ({ ...prev, open: false }))}
        onRetake={() => handleCapturePolaroid(polaroidCap.caption)}
      />
      {/* 峰终定律：0.85s 温柔留白收尾尾韵条（点击可立刻收起） */}
      <AnimatePresence>
        {farewellLine && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={() => {
              setFarewellLine(null);
              if (isTauri) void invokeBackend("hide_to_tray");
            }}
            className="absolute inset-0 z-50 flex cursor-pointer items-center justify-center rounded-[22px] bg-[#0b0710]/92 p-6 text-center backdrop-blur-xl"
          >
            <p className="font-serif text-[13.5px] leading-relaxed text-amber-100/95">
              “{farewellLine}”
            </p>
          </motion.div>
        )}
      </AnimatePresence>
      {/* DDLC 式霸道二选一弹窗（没有第三个选项） */}
      <AnimatePresence>
        {forcedChoice && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 flex items-center justify-center rounded-[22px] bg-black/75 p-5 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.9, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0 }}
              className="w-full max-w-[300px] rounded-2xl border border-rose-500/55 bg-[#190913]/98 p-4 text-center shadow-[0_24px_60px_rgba(225,29,72,0.42)]"
            >
              <div className="mb-1 text-[10px] tracking-[0.2em] text-rose-400">必须回答</div>
              <div className="mb-4 font-serif text-[14px] font-semibold text-rose-50">
                {forcedChoice.prompt}
              </div>
              <div className="space-y-2">
                {forcedChoice.options.map((opt, idx) => (
                  <button
                    key={idx}
                    onClick={() => void handleAnswerChoice(opt)}
                    className="w-full rounded-xl border border-rose-400/45 bg-gradient-to-r from-rose-600/35 to-pink-600/30 py-2.5 text-[12.5px] font-medium text-rose-50 transition hover:from-rose-500/60 hover:to-pink-500/55 active:scale-[0.98] cursor-pointer"
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <UpdateModal
        open={updateModalOpen}
        info={updateInfo}
        progress={updateProgress}
        installing={updateInstalling}
        error={updateError}
        onClose={() => {
          setUpdateModalOpen(false);
          if (updateInfo?.latest_version) {
            window.localStorage.setItem("lbd_dismissed_update_v", updateInfo.latest_version);
          }
        }}
        onInstall={() => void handleInstallUpdate()}
      />
      <StarMapModal
        open={starMapOpen}
        graph={starGraph}
        dreaming={dreaming}
        onClose={() => setStarMapOpen(false)}
        onTriggerDream={() => void handleTriggerDream()}
      />
      <DreamsModal
        open={dreamsOpen}
        tab={dreamsTab}
        onTabChange={setDreamsTab}
        dreams={dreams}
        activities={parallelLife}
        dreaming={dreaming}
        onClose={() => setDreamsOpen(false)}
        onReadDream={(id) => void handleReadDream(id)}
        onTriggerDream={() => void handleTriggerDream()}
      />
      <TimeCapsuleModal
        open={capsulesOpen}
        capsules={capsules}
        onClose={() => setCapsulesOpen(false)}
        onCreate={handleCreateCapsule}
        onOpenCapsule={handleOpenCapsule}
      />
      <SyncPagerModal
        open={syncOpen}
        status={syncStatus}
        postcards={postcards}
        onClose={() => setSyncOpen(false)}
        onPair={handlePairSync}
        onUnpair={handleUnpairSync}
        onSyncNow={handleSyncSoulNow}
        onToggleFriendVisit={handleToggleFriendVisit}
        onSendPostcard={handleSendPostcard}
        onDemoFriendVisit={handleDemoFriendVisit}
        onMarkPostcardsSeen={() => {
          setRoomSummary((prev) =>
            prev
              ? {
                  ...prev,
                  unread_postcards: 0,
                  total_unread: Math.max(0, prev.total_unread - prev.unread_postcards),
                }
              : prev
          );
          if (isTauri) void invokeBackend("mark_postcards_seen");
        }}
      />
      <WeeklyReportModal
        open={weeklyOpen}
        report={weeklyReport}
        loading={weeklyLoading}
        onClose={() => setWeeklyOpen(false)}
        onRefresh={() => void openWeeklyReport()}
      />
    </div>
  );
};
