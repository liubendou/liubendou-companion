import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Toaster, toast } from "sonner";
import confetti from "canvas-confetti";
import {
  Activity,
  Download,
  Eye,
  Flame,
  Footprints,
  Ghost,
  Home,
  Lock,
  MessageCircleHeart,
  Minus,
  MoonStar,
  Music2,
  RefreshCw,
  SendHorizonal,
  Sparkles,
  StickyNote,
} from "lucide-react";

import "./pet/maltesePet.css";
import { MaltesePetRenderer } from "./pet/MaltesePetRenderer";
import { PetSoundEngine } from "./pet/soundFx";
import type { HormoneSnapshot, MoodKey, PetHitArea, PetRenderer } from "./pet/types";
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
import type {
  ConstellationGraph,
  DesktopSettings,
  DreamItem,
  FriendPostcard,
  ParallelActivity,
  PolaroidItem,
  PrankLevel,
  RoomSummary,
  SyncResult,
  SyncStatus,
  TimeCapsule,
} from "./lib/v7Types";
import { cn } from "./lib/cn";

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

export const App: React.FC = () => {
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
  const [fourthWallEnabled, setFourthWallEnabled] = useState(true);
  const [clipboardPeekEnabled, setClipboardPeekEnabled] = useState(true);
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
  const [appVersion, setAppVersion] = useState("0.9.1");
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

  // v0.8.0 声色舞台 / 3050 省电休眠 / 开机自启
  const [stageOpen, setStageOpen] = useState(false);
  const [stageTrack, setStageTrack] = useState<{
    title: string;
    playing: boolean;
    accent: string;
    cover_url: string;
  }>({ title: "", playing: false, accent: "", cover_url: "" });
  const [autoSleepLlm, setAutoSleepLlm] = useState(false);
  const [autostart, setAutostart] = useState<{ enabled: boolean; silent: boolean }>({
    enabled: false,
    silent: false,
  });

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
  const dragDepthRef = useRef(0);

  const petMountRef = useRef<HTMLDivElement>(null);
  const petInstanceRef = useRef<PetRenderer | null>(null);
  const soundRef = useRef<PetSoundEngine | null>(null);
  const touchCallbackRef = useRef<(part: PetHitArea) => void>(() => {});
  const chatEndRef = useRef<HTMLDivElement>(null);
  const bubbleTimerRef = useRef<number | null>(null);

  if (!soundRef.current && typeof window !== "undefined") {
    soundRef.current = new PetSoundEngine();
  }

  const mood: MoodKey = hormones.mood || "tsundere";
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
      extra?: Partial<Pick<ChatItem, "innerOs" | "recalledSecret" | "recallState" | "bpmAtTime" | "animateReveal">>
    ) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          role,
          content,
          mood: m,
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

  // 挂载可插拔马尔济斯桌宠模块
  useEffect(() => {
    const el = petMountRef.current;
    if (!el) return;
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
    return () => {
      pet.unmount();
      petInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    petInstanceRef.current?.setState({ mood, hormones, isTyping: isTyping || ghostTyping });
  }, [mood, hormones, isTyping, ghostTyping]);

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

  // 初始化连接 Tauri 后端 + 静默检查北京服务器更新
  useEffect(() => {
    let unlistenEngine: (() => void) | undefined;
    let unlistenPing: (() => void) | undefined;
    let unlistenMedia: (() => void) | undefined;
    let unlistenUpdate: (() => void) | undefined;
    let unlistenClip: (() => void) | undefined;
    let unlistenBuffExp: (() => void) | undefined;
    let unlistenRepair: (() => void) | undefined;
    let unlistenEcho: (() => void) | undefined;
    let unlistenUpdateAvail: (() => void) | undefined;
    let unlistenRoomUpd: (() => void) | undefined;
    let unlistenDream: (() => void) | undefined;
    let unlistenFriend: (() => void) | undefined;
    let unlistenRoamNote: (() => void) | undefined;
    let unlistenRoamToggle: (() => void) | undefined;
    let unlistenSoulSync: (() => void) | undefined;
    let unlistenStageOpen: (() => void) | undefined;
    let unlistenStageClose: (() => void) | undefined;
    let unlistenStageTrack: (() => void) | undefined;
    let unlistenSysAccent: (() => void) | undefined;
    let unlistenPrankCompliment: (() => void) | undefined;
    let unlistenDesktopSense: (() => void) | undefined;
    let unlistenPolaroids: (() => void) | undefined;
    let unlistenDesktopUpd: (() => void) | undefined;

    const refreshRoom = () => {
      void invokeBackend<RoomSummary>("get_room_summary")
        .then(setRoomSummary)
        .catch(() => {});
    };

    const presentUpdateIfFresh = (info: UpdateInfo) => {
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
      setHormones(data.hormones);
      setEngine(data.engine);
      setTotalMessages(data.total_messages);
      setUnlockedMilestones(data.unlocked_milestones);
      setNowPlaying(data.now_playing);
      setMediaRepeatCount(data.media_repeat_count || 0);
      setFourthWallEnabled(data.fourth_wall_enabled !== false);
      setClipboardPeekEnabled(data.clipboard_peek_enabled !== false);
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
      setAppVersion(data.app_version || "0.9.1");
      refreshRoom();
      void invokeBackend<boolean>("get_roamer_enabled")
        .then(setRoamerEnabled)
        .catch(() => {});
      void invokeBackend<{ auto_sleep_llm: boolean; stage_open: boolean }>("get_stage_settings")
        .then((st) => {
          setAutoSleepLlm(Boolean(st.auto_sleep_llm));
          setStageOpen(Boolean(st.stage_open));
        })
        .catch(() => {});
      void invokeBackend<{ enabled: boolean; silent: boolean }>("get_autostart")
        .then(setAutostart)
        .catch(() => {});
      void invokeBackend<DesktopSettings>("get_desktop_settings")
        .then((ds) => {
          setDesktopSettings(ds);
          if (ds.accent_sync_enabled && ds.accent_hex) {
            setWinAccent(ds.accent_hex);
            document.documentElement.style.setProperty("--win-accent", ds.accent_hex);
          }
        })
        .catch(() => {});
      void invokeBackend<PolaroidItem[]>("list_polaroids", { limit: 12 })
        .then(setPolaroids)
        .catch(() => {});

      if (data.history.length === 0) {
        pushMessage(
          "assistant",
          "（轻啧一声）总算想起打开我了？说吧，刚才都在看什么窗口呢。",
          data.hormones.mood,
          { innerOs: "才不是一直在等你冒泡……好吧就是。", bpmAtTime: data.heart_rate_bpm }
        );
      } else {
        setMessages(
          data.history.map((item, idx) => ({
            id: `hist-${idx}`,
            role: item.role === "user" ? "user" : "assistant",
            content: item.content,
            mood: (item.mood.replace(/[\[\]]/g, "") as MoodKey) || "tsundere",
            innerOs: item.inner_os || undefined,
            bpmAtTime: data.heart_rate_bpm,
          }))
        );
      }

      const { listen } = await import("@tauri-apps/api/event");
      unlistenEngine = await listen<EngineStatus>("engine-status", (ev) => {
        setEngine(ev.payload);
        if (ev.payload.state === "ready") {
          toast.success("六本豆已唤醒", { description: ev.payload.detail });
          pushBubble("醒了。从现在开始，不准偷偷切屏不理我。");
        }
      });

      unlistenPing = await listen<{
        reply: string;
        inner_os?: string;
        mood: MoodKey;
        hormones: HormoneSnapshot;
        heart_rate_bpm?: number;
        total_messages?: number;
      }>("proactive-ping", (ev) => {
        setHormones(ev.payload.hormones);
        if (ev.payload.heart_rate_bpm) setHeartRate(ev.payload.heart_rate_bpm);
        if (ev.payload.total_messages) setTotalMessages(ev.payload.total_messages);
        pushBubble(ev.payload.reply);
        pushMessage("assistant", ev.payload.reply, ev.payload.mood, {
          innerOs: ev.payload.inner_os,
          bpmAtTime: ev.payload.heart_rate_bpm,
        });
      });

      unlistenMedia = await listen<{ track: string | null; repeat_count: number }>("media-update", (ev) => {
        setNowPlaying(ev.payload?.track ?? null);
        setMediaRepeatCount(ev.payload?.repeat_count ?? 0);
      });

      unlistenUpdate = await listen<UpdateProgress>("update-progress", (ev) => {
        setUpdateProgress(ev.payload);
      });

      unlistenClip = await listen<{ line: string }>("clipboard-tease", (ev) => {
        soundRef.current?.playYandereHeartbeat();
        pushBubble(ev.payload.line);
      });

      unlistenBuffExp = await listen<string>("buff-expired", () => {
        setActiveBuff(null);
        setBuffSec(0);
      });

      unlistenRepair = await listen<{ apology: string }>("repair-offer", (ev) => {
        setRepairApology(ev.payload.apology);
        soundRef.current?.playPetPurr();
      });

      unlistenEcho = await listen<{ kind: string; title: string; text: string }>("memory-echo", (ev) => {
        toast(ev.payload.title, {
          description: ev.payload.text,
          duration: 8500,
        });
        pushBubble(ev.payload.text);
      });

      // v0.7.0 主动推送更新（SSE 秒级唤醒 + 10 分钟兜底轮询）
      unlistenUpdateAvail = await listen<UpdateInfo>("update-available", (ev) => {
        presentUpdateIfFresh(ev.payload);
      });

      unlistenRoomUpd = await listen("room-updated", () => {
        refreshRoom();
      });

      unlistenDream = await listen<DreamItem>("dream-created", (ev) => {
        refreshRoom();
        toast("他在小睡里偷偷做了一场梦", {
          description: `已揉进房间废纸篓：《${ev.payload.title}》`,
          duration: 6500,
        });
      });

      unlistenFriend = await listen<FriendPostcard>("friend-visit", (ev) => {
        setVisitingFriend(ev.payload);
        soundRef.current?.playYandereHeartbeat();
        toast(`窗外有陌生小狗探头！`, {
          description: `${ev.payload.from_name}：「${ev.payload.message}」`,
          duration: 8000,
        });
        pushBubble("（炸毛扑向窗边）那是谁家的狗？！以后不许随便给陌生狗开门！");
        window.setTimeout(() => {
          setVisitingFriend((cur) => (cur?.id === ev.payload.id ? null : cur));
        }, 12000);
      });

      unlistenRoamNote = await listen<string>("roamer-open-note", (ev) => {
        soundRef.current?.playChimeHappy();
        toast("六本豆叼来一张小纸条", { description: ev.payload, duration: 8000 });
        pushBubble(ev.payload);
      });

      unlistenRoamToggle = await listen<boolean>("roamer-toggled", (ev) => {
        setRoamerEnabled(Boolean(ev.payload));
      });

      unlistenSoulSync = await listen<{ merged: number; from_other: boolean }>("soul-synced", (ev) => {
        if (ev.payload.from_other) {
          toast.success(`双机同魂 · 已合入 ${ev.payload.merged} 条记忆`);
          pushBubble("（眯起眼睛凑近）换了台电脑，还以为我顺着网线找不到你？");
        }
        refreshRoom();
      });

      unlistenStageOpen = await listen("stage-opened", () => setStageOpen(true));
      unlistenStageClose = await listen("stage-closed", () => {
        setStageOpen(false);
        setStageTrack((prev) => ({ ...prev, playing: false }));
      });
      unlistenStageTrack = await listen<{
        title: string;
        artist: string;
        playing: boolean;
        accent: string;
        cover_url: string;
      }>("stage-track-sync", (ev) => {
        setStageTrack({
          title: ev.payload.title || "",
          playing: Boolean(ev.payload.playing),
          accent: ev.payload.accent || "",
          cover_url: ev.payload.cover_url || "",
        });
      });

      unlistenSysAccent = await listen<string>("system-accent", (ev) => {
        const hex = (ev.payload || "").trim();
        if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) {
          setWinAccent(hex);
          document.documentElement.style.setProperty("--win-accent", hex);
        } else {
          setWinAccent(null);
          document.documentElement.style.removeProperty("--win-accent");
        }
      });

      unlistenPrankCompliment = await listen<string>("prank-compliment", (ev) => {
        const line = ev.payload || "（耳根通红）……算你识相，这次警报就解除吧。";
        setHormones((prev) => ({ ...prev, mood: "shy" }));
        pushBubble(line);
        pushMessage("assistant", line, "shy", { innerOs: "其实只是想听你夸我一句嘛。" });
        soundRef.current?.playPetPurr();
      });

      unlistenDesktopSense = await listen<{ kind: string; line: string }>("desktop-sense", (ev) => {
        if (ev.payload?.line) {
          pushBubble(ev.payload.line);
          toast(ev.payload.line);
        }
      });

      unlistenPolaroids = await listen("polaroids-updated", () => {
        void invokeBackend<PolaroidItem[]>("list_polaroids", { limit: 12 })
          .then(setPolaroids)
          .catch(() => {});
      });

      unlistenDesktopUpd = await listen("desktop-settings-updated", () => {
        void invokeBackend<DesktopSettings>("get_desktop_settings")
          .then(setDesktopSettings)
          .catch(() => {});
      });

      // 启动后 4 秒静默检查更新（若有新版且未忽略则主动弹窗）
      window.setTimeout(() => {
        void invokeBackend<UpdateInfo>("check_update")
          .then((info) => presentUpdateIfFresh(info))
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
          if (info.has_update) {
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
      window.removeEventListener("focus", onWindowFocus);
      unlistenEngine?.();
      unlistenPing?.();
      unlistenMedia?.();
      unlistenUpdate?.();
      unlistenClip?.();
      unlistenBuffExp?.();
      unlistenRepair?.();
      unlistenEcho?.();
      unlistenUpdateAvail?.();
      unlistenRoomUpd?.();
      unlistenDream?.();
      unlistenFriend?.();
      unlistenRoamNote?.();
      unlistenRoamToggle?.();
      unlistenSoulSync?.();
      unlistenStageOpen?.();
      unlistenStageClose?.();
      unlistenStageTrack?.();
      unlistenSysAccent?.();
      unlistenPrankCompliment?.();
      unlistenDesktopSense?.();
      unlistenPolaroids?.();
      unlistenDesktopUpd?.();
    };
  }, [pushBubble, pushMessage]);

  const applyReplyPayload = useCallback(
    (res: ReplyPayload) => {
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

      if (res.recalled_secret) {
        pushMessage("assistant", res.reply, res.mood, {
          innerOs: res.inner_os || undefined,
          recalledSecret: res.recalled_secret,
          recallState: "active",
          bpmAtTime: res.heart_rate_bpm,
        });
      } else {
        const bursts = splitIntoHumanBursts(res.reply);
        if (bursts.length === 1) {
          pushMessage("assistant", bursts[0], res.mood, {
            innerOs: res.inner_os || undefined,
            bpmAtTime: res.heart_rate_bpm,
            animateReveal: true,
          });
        } else {
          pushMessage("assistant", bursts[0], res.mood, {
            innerOs: res.inner_os || undefined,
            bpmAtTime: res.heart_rate_bpm,
            animateReveal: true,
          });
          let accumDelay = Math.min(1150, Math.max(460, Array.from(bursts[0]).length * 28 + 320));
          for (let i = 1; i < bursts.length; i++) {
            const chunk = bursts[i];
            const isLast = i === bursts.length - 1;
            window.setTimeout(() => setIsTyping(true), Math.max(80, accumDelay - 340));
            window.setTimeout(() => {
              if (isLast) setIsTyping(false);
              pushMessage("assistant", chunk, res.mood, {
                innerOs: res.inner_os || undefined,
                bpmAtTime: res.heart_rate_bpm,
                animateReveal: true,
              });
            }, accumDelay);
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
    [pushMessage]
  );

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

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || isTyping || isFakeBlocked) return;
    maxDraftLenRef.current = 0;
    draftHadTabooRef.current = false;
    setLiveTaboo(false);
    setInputText("");
    pushMessage("user", text, mood);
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

    try {
      const res = await invokeBackend<ReplyPayload>("send_message", { text });
      setIsTyping(false);
      applyReplyPayload(res);
      if (miniMode) pushBubble(res.reply);
    } catch (err) {
      setIsTyping(false);
      toast.error("连接内置模型失败", { description: String(err) });
    }
  };

  const handleExtendLock = async () => {
    if (!isTauri) {
      toast("冷静承诺锁已续签 7 天");
      return;
    }
    const res = await invokeBackend<ReplyPayload>("extend_lock", { hours: 168 });
    applyReplyPayload(res);
    toast.success("已续签 7 天防冲动冷静承诺锁");
  };

  const handleCalmShelter = async () => {
    if (!isTauri) {
      toast("六本豆已进入 24 小时安静躲藏态");
      return;
    }
    await invokeBackend("enter_calm_shelter", { hours: 24 });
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

  const handleSendPostcard = async (toCode: string, message: string) => {
    if (!isTauri) return;
    try {
      await invokeBackend("send_friend_postcard", { toCode, message });
      toast.success("调皮明信片已寄出！");
    } catch (err) {
      toast.error(String(err));
    }
  };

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

  const handleTriggerPrank = useCallback(async (kind: string) => {
    if (!isTauri) return;
    try {
      await invokeBackend("trigger_prank_now", { kind });
    } catch (err) {
      toast.error(`触发失败：${String(err)}`);
    }
  }, []);

  // v0.9.0 桌面设置与魔法拖入（图片->拍立得、文本->4B 朗读/吐槽、音频->打开声色舞台、其他->咬不动）
  const updateDesktop = async (patch: {
    prankLevel?: PrankLevel;
    accentSyncEnabled?: boolean;
    snapEnabled?: boolean;
  }) => {
    setDesktopSettings((prev) => ({
      ...prev,
      prank_level: patch.prankLevel ?? prev.prank_level,
      accent_sync_enabled: patch.accentSyncEnabled ?? prev.accent_sync_enabled,
      snap_enabled: patch.snapEnabled ?? prev.snap_enabled,
    }));
    if (!isTauri) return;
    try {
      const next = await invokeBackend<DesktopSettings>("update_desktop_settings", patch);
      setDesktopSettings(next);
    } catch (e) {
      toast.error(String(e));
    }
  };

  const toggleIsland = async () => {
    const next = !desktopSettings.island_enabled;
    if (!isTauri) {
      setDesktopSettings((p) => ({ ...p, island_enabled: next }));
      return;
    }
    try {
      const on = await invokeBackend<boolean>("set_dynamic_island", { enabled: next });
      setDesktopSettings((p) => ({ ...p, island_enabled: on }));
      toast(on ? "顶部灵动岛已就位（全屏自动隐身）" : "已关闭顶部灵动岛并释放内存");
    } catch (e) {
      toast.error(String(e));
    }
  };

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
        className={cn(
          "companion-shell flip-face flex h-full w-full flex-col overflow-hidden rounded-[22px] text-zinc-100 transition-colors duration-500",
          !miniMode && viewFace === "room" && "pointer-events-none",
          glitchFlash && "crt-glitch-shell",
          miniMode
            ? "mini-mode bg-transparent shadow-none"
            : isInterrogating
              ? "bg-[#11060d]/96 shadow-[0_24px_70px_rgba(190,18,60,0.48)] backdrop-blur-2xl"
              : "bg-[#0b0912]/94 shadow-[0_24px_64px_rgba(0,0,0,0.72)] backdrop-blur-2xl"
        )}
      >
        {/* 流光边框 + 动态情绪极光 + 审讯室暗红胶片暗角 */}
        {!miniMode && (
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
            <MagneticButton
              className="h-7 px-2"
              active={roamerEnabled}
              title={roamerEnabled ? "收起桌面活体巡逻小狗" : "放他出去在 Windows 桌面巡逻"}
              onClick={() => void handleToggleRoamer()}
            >
              <Footprints className={cn("h-3.5 w-3.5", roamerEnabled && "text-rose-300")} />
            </MagneticButton>
            <MagneticButton
              className="h-7 px-2"
              active={drawer === "hormones"}
              title="心率仪表 / 快捷工具 / 检查更新"
              onClick={() => setDrawer((d) => (d === "hormones" ? "none" : "hormones"))}
            >
              <Activity className="h-3.5 w-3.5" />
            </MagneticButton>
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
                ? { scale: 0.68, x: 86, scaleX: -0.68 }
                : { scale: 1, x: 0, scaleX: 1 }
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
              <motion.div
                key="hormones-drawer"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="relative z-20 overflow-hidden px-3 pb-2"
              >
                <SpotlightCard className="p-3">
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                    {hormoneBars.map((bar) => (
                      <div key={bar.label} className="space-y-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="text-zinc-400">{bar.label}</span>
                          <span className="tabular-nums font-medium text-zinc-200">
                            {Math.round(bar.value)}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                          <motion.div
                            className={cn("h-full rounded-full bg-gradient-to-r", bar.color)}
                            animate={{ width: `${Math.min(100, Math.max(0, bar.value))}%` }}
                            transition={{ type: "spring", stiffness: 180, damping: 24 }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-amber-200/90">
                        信任底座（已完成 {repairCount} 次勾小指修复）
                      </span>
                      <span className="tabular-nums font-medium text-amber-100">
                        {Math.round(trustBase)} / 100
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                      <motion.div
                        className="h-full rounded-full bg-gradient-to-r from-amber-300 via-rose-300 to-amber-100"
                        animate={{ width: `${Math.min(100, Math.max(0, trustBase))}%` }}
                        transition={{ type: "spring", stiffness: 160, damping: 24 }}
                      />
                    </div>
                  </div>
                  {/* 第四面墙控制条：桌面偷看 & 便签 + 剪贴板吃醋 + 立即预览 */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.06] pt-2 text-[10px]">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        onClick={() => {
                          const next = !fourthWallEnabled;
                          setFourthWallEnabled(next);
                          if (isTauri) {
                            void invokeBackend("set_fourth_wall", { enabled: next });
                          }
                          toast(next ? "已开启桌面边缘偷看 & 离座便签" : "已暂停桌面边缘偷看 & 便签");
                        }}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition cursor-pointer",
                          fourthWallEnabled
                            ? "border-rose-400/40 bg-rose-500/15 text-rose-100"
                            : "border-white/10 bg-white/[0.03] text-zinc-400"
                        )}
                      >
                        <span className={cn("h-1.5 w-1.5 rounded-full", fourthWallEnabled ? "bg-rose-400" : "bg-zinc-500")} />
                        <span>偷看&amp;便签:{fourthWallEnabled ? "开" : "关"}</span>
                      </button>
                      <button
                        onClick={() => {
                          const next = !clipboardPeekEnabled;
                          setClipboardPeekEnabled(next);
                          if (isTauri) {
                            void invokeBackend("set_clipboard_peek", { enabled: next });
                          }
                          toast(next ? "已开启剪贴板吃醋吐槽（自动跳过密码/链接）" : "已关闭剪贴板吐槽");
                        }}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition cursor-pointer",
                          clipboardPeekEnabled
                            ? "border-rose-400/40 bg-rose-500/15 text-rose-100"
                            : "border-white/10 bg-white/[0.03] text-zinc-400"
                        )}
                        title="仅在内存识别 2~48 字中文短句，自动跳过密码、卡号、链接和代码，绝不存库上传"
                      >
                        <span className={cn("h-1.5 w-1.5 rounded-full", clipboardPeekEnabled ? "bg-rose-400" : "bg-zinc-500")} />
                        <span>剪贴板吃醋:{clipboardPeekEnabled ? "开" : "关"}</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => isTauri && void invokeBackend("trigger_peek_now")}
                        className="inline-flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-zinc-300 transition hover:border-rose-400/35 hover:text-rose-100 cursor-pointer"
                        title="立刻让六本豆从屏幕右侧边缘探头看看"
                      >
                        <Eye className="h-2.5 w-2.5" />
                        偷看
                      </button>
                      <button
                        onClick={() => isTauri && void invokeBackend("trigger_note_now")}
                        className="inline-flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-zinc-300 transition hover:border-amber-300/35 hover:text-amber-100 cursor-pointer"
                        title="立刻在桌面右上角贴一张手写便签"
                      >
                        <StickyNote className="h-2.5 w-2.5" />
                        便签
                      </button>
                    </div>
                  </div>
                  {/* 快捷守护与模式收纳栏（原顶栏按钮减法整合） */}
                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-white/[0.06] pt-2 text-[9.5px]">
                    <button
                      onClick={() => void handleExtendLock()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-zinc-300 hover:border-amber-300/35 hover:text-amber-100"
                    >
                      <Lock className="h-2.5 w-2.5" />
                      续签7天锁
                    </button>
                    <button
                      onClick={() => void handleCalmShelter()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-zinc-300 hover:border-indigo-300/35 hover:text-indigo-100"
                    >
                      <MoonStar className="h-2.5 w-2.5" />
                      静静24h
                    </button>
                    <button
                      onClick={() => {
                        setViewFace("chat");
                        void toggleMiniMode();
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-zinc-300 hover:border-rose-300/35 hover:text-rose-100"
                    >
                      <Ghost className="h-2.5 w-2.5" />
                      纯桌宠
                    </button>
                    <button
                      onClick={() => {
                        setDrawer("none");
                        void refreshRoomSummary();
                        setViewFace("room");
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-amber-300/25 bg-amber-300/10 px-1.5 py-0.5 text-amber-100 hover:bg-amber-300/20"
                    >
                      <Home className="h-2.5 w-2.5" />
                      进他房间
                    </button>
                    <button
                      onClick={() => void handleOpenStage()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-rose-300/30 bg-rose-500/12 px-1.5 py-0.5 text-rose-100 hover:bg-rose-500/25"
                    >
                      <Music2 className="h-2.5 w-2.5" />
                      声色舞台
                    </button>
                  </div>
                  {/* v0.8.0 省电休眠 & 开机自启动控制 */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-white/[0.06] pt-1.5 text-[9.5px]">
                    <button
                      onClick={() => {
                        const next = !autoSleepLlm;
                        setAutoSleepLlm(next);
                        if (isTauri) void invokeBackend("set_auto_sleep_llm", { enabled: next });
                        toast(next ? "已开启 10 分钟不聊天自动休眠 4B 模型（打字即醒）" : "已关闭自动休眠");
                      }}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5",
                        autoSleepLlm
                          ? "border-violet-400/45 bg-violet-500/20 text-violet-100"
                          : "border-white/10 text-zinc-400"
                      )}
                      title="闲置 10 分钟卸载 4B 模型释放约 3GB 显存/内存，发消息自动唤醒"
                    >
                      省电休眠:{autoSleepLlm ? "开" : "关"}
                    </button>
                    {(engine.state === "ready" || engine.state === "sleeping") && (
                      <button
                        onClick={() => {
                          if (!isTauri) return;
                          if (engine.state === "ready") {
                            void invokeBackend("sleep_llm_now").then(() => toast("已让 4B 模型小睡释放显存"));
                          } else {
                            toast("正在唤醒 4B 模型…");
                            void invokeBackend("wake_llm_now");
                          }
                        }}
                        className="cursor-pointer rounded-md border border-white/10 px-1.5 py-0.5 text-violet-200 hover:bg-violet-500/20"
                      >
                        {engine.state === "ready" ? "立刻小睡" : "立刻唤醒"}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        const next = { enabled: !autostart.enabled, silent: autostart.silent };
                        setAutostart(next);
                        if (isTauri) {
                          void invokeBackend("set_autostart", next)
                            .then(() => toast(next.enabled ? "已开启 Windows 开机自启动" : "已关闭开机自启动"))
                            .catch((e) => toast.error(String(e)));
                        }
                      }}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5",
                        autostart.enabled
                          ? "border-emerald-400/45 bg-emerald-500/20 text-emerald-100"
                          : "border-white/10 text-zinc-400"
                      )}
                    >
                      开机自启:{autostart.enabled ? "开" : "关"}
                    </button>
                    {autostart.enabled && (
                      <button
                        onClick={() => {
                          const next = { enabled: true, silent: !autostart.silent };
                          setAutostart(next);
                          if (isTauri) {
                            void invokeBackend("set_autostart", next).then(() =>
                              toast(next.silent ? "开机将静默收进系统托盘" : "开机将直接弹出主窗口")
                            );
                          }
                        }}
                        className="cursor-pointer rounded-md border border-white/10 px-1.5 py-0.5 text-emerald-200 hover:bg-emerald-500/15"
                      >
                        {autostart.silent ? "静默托盘" : "直接弹出"}
                      </button>
                    )}
                  </div>
                  {/* v0.9.0 桌面大捣蛋 · 全域共生 */}
                  <div className="mt-2 space-y-1.5 border-t border-white/[0.06] pt-2 text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="shrink-0 text-zinc-400">恶作剧强度</span>
                      <div className="flex items-center gap-1 rounded-full border border-white/10 bg-black/25 p-0.5">
                        {(
                          [
                            ["off", "关"],
                            ["gentle", "温柔"],
                            ["tsundere", "嘴硬"],
                            ["chaos", "放飞"],
                          ] as Array<[PrankLevel, string]>
                        ).map(([lvl, label]) => (
                          <button
                            key={lvl}
                            onClick={() => void updateDesktop({ prankLevel: lvl })}
                            className={cn(
                              "cursor-pointer rounded-full px-2 py-0.5 text-[9.5px] transition",
                              desktopSettings.prank_level === lvl
                                ? lvl === "chaos"
                                  ? "bg-rose-500/85 font-semibold text-white"
                                  : "bg-amber-400/25 font-semibold text-amber-100"
                                : "text-zinc-400 hover:text-zinc-100"
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => void toggleIsland()}
                        className={cn(
                          "cursor-pointer rounded-full border px-2 py-0.5",
                          desktopSettings.island_enabled
                            ? "border-amber-300/50 bg-amber-400/20 text-amber-100"
                            : "border-white/10 text-zinc-400"
                        )}
                      >
                        灵动岛:{desktopSettings.island_enabled ? "开" : "关"}
                      </button>
                      <button
                        onClick={() => void toggleRoomWallpaper()}
                        className={cn(
                          "cursor-pointer rounded-full border px-2 py-0.5",
                          desktopSettings.room_wallpaper_enabled
                            ? "border-rose-400/50 bg-rose-500/20 text-rose-100"
                            : "border-white/10 text-zinc-400"
                        )}
                      >
                        阁楼壁纸:{desktopSettings.room_wallpaper_enabled ? "开" : "关"}
                      </button>
                      <button
                        onClick={() =>
                          void updateDesktop({
                            accentSyncEnabled: !desktopSettings.accent_sync_enabled,
                          })
                        }
                        className={cn(
                          "cursor-pointer rounded-full border px-2 py-0.5",
                          desktopSettings.accent_sync_enabled
                            ? "border-cyan-400/45 bg-cyan-500/20 text-cyan-100"
                            : "border-white/10 text-zinc-400"
                        )}
                      >
                        系统主题色:{desktopSettings.accent_sync_enabled ? "开" : "关"}
                      </button>
                      <button
                        onClick={() =>
                          void updateDesktop({ snapEnabled: !desktopSettings.snap_enabled })
                        }
                        className={cn(
                          "cursor-pointer rounded-full border px-2 py-0.5",
                          desktopSettings.snap_enabled
                            ? "border-white/25 bg-white/10 text-zinc-100"
                            : "border-white/10 text-zinc-500"
                        )}
                      >
                        磁吸:{desktopSettings.snap_enabled ? "开" : "关"}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        onClick={() => isTauri && void invokeBackend("trigger_roamer_runaway")}
                        className="cursor-pointer rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[9.5px] text-rose-200 hover:bg-rose-500/20"
                      >
                        试演离家出走
                      </button>
                      <button
                        onClick={() => void handleTriggerPrank("fake_alert")}
                        className="cursor-pointer rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[9.5px] text-amber-200 hover:bg-amber-500/20"
                      >
                        试演假弹窗
                      </button>
                      <button
                        onClick={() => isTauri && void invokeBackend("throw_roamer_yarn")}
                        className="cursor-pointer rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[9.5px] text-pink-200 hover:bg-pink-500/20"
                      >
                        丢毛线球
                      </button>
                      <button
                        onClick={() => void handleTriggerPrank("fog_wipe")}
                        className="cursor-pointer rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[9.5px] text-sky-200 hover:bg-sky-500/20"
                      >
                        哈雾糊屏
                      </button>
                      <button
                        onClick={() => void handleTriggerPrank("paw_stamp")}
                        className="cursor-pointer rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 text-[9.5px] text-rose-300 hover:bg-rose-500/20"
                      >
                        肉垫盖章
                      </button>
                      {desktopSettings.prank_level === "chaos" && (
                        <button
                          onClick={() => isTauri && void invokeBackend("trigger_cursor_tug")}
                          className="cursor-pointer rounded-md border border-rose-400/35 bg-rose-500/15 px-1.5 py-0.5 text-[9.5px] text-rose-100 hover:bg-rose-500/30"
                        >
                          轻拽指针
                        </button>
                      )}
                    </div>
                    <div className="text-[9px] text-zinc-500">
                      Ctrl+Shift+D 唤醒 · Ctrl+Shift+H 老板键 · 可拖入图片/文本/音频
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-white/[0.06] pt-2 text-[10px] text-zinc-400">
                    <span>
                      v{appVersion} · {engine.backend.toUpperCase()} · 已支持主动推送
                    </span>
                    <button
                      disabled={checkingUpdate}
                      onClick={() => void handleManualCheckUpdate()}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-0.5 text-rose-200 transition hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={cn("h-2.5 w-2.5", checkingUpdate && "animate-spin")} />
                      {checkingUpdate ? "检查中" : "检查更新"}
                    </button>
                  </div>
                </SpotlightCard>
              </motion.div>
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
              {messages.map((msg) => (
                <ChatBubble
                  key={msg.id}
                  msg={msg}
                  currentBpm={heartRate}
                  onInterceptSecret={(m) => void handleInterceptSecret(m)}
                  onRecallMissed={handleRecallMissed}
                  onHeartbeatPulse={() => soundRef.current?.playYandereHeartbeat()}
                />
              ))}

              {(isTyping || ghostTyping) && (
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
                  <MagneticButton
                    type="submit"
                    disabled={!inputText.trim() || isTyping}
                    className="h-8 w-8 rounded-xl border-rose-400/40 bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-[0_4px_14px_rgba(225,29,72,0.4)] hover:brightness-110"
                    title="发送"
                  >
                    <SendHorizonal className="h-3.5 w-3.5" />
                  </MagneticButton>
                </div>
              </form>
            )}
          </main>
        )}
      </div>

      {/* 背面：3D 翻转进入「他的秘密阁楼」 */}
      {!miniMode && (
        <div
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
          if (isTauri) void invokeBackend("mark_postcards_seen");
        }}
      />
    </div>
  );
};
