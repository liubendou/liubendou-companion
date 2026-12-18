import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import confetti from "canvas-confetti";
import {
  Activity,
  Clipboard,
  Eye,
  EyeOff,
  Flame,
  Gift,
  Heart,
  Maximize2,
  MessageCircleHeart,
  Minimize2,
  Monitor,
  Moon,
  Send,
  Settings,
  Snowflake,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ChatBubble, type ChatItem } from "./components/ChatBubble";
import { CoPresenceOverlay } from "./components/CoPresenceOverlay";
import { CreepingRibbons } from "./components/CreepingRibbons";
import { HeartbeatBar } from "./components/HeartbeatBar";
import {
  MILESTONE_CATALOG,
  MilestoneCinemaModal,
  type MilestoneEvent,
} from "./components/MilestoneCinemaModal";
import { SecretExchangeModal } from "./components/SecretExchangeModal";
import {
  SecretVaultDrawer,
  type DiaryEntryItem,
  type HighlightItem,
  type IdiolectItem,
  type InterceptedSecretItem,
  type ReminderItem,
  type VaultTab,
} from "./components/SecretVaultDrawer";
import { StareGameOverlay } from "./components/StareGameOverlay";
import { MaltesePetRenderer } from "./pet/MaltesePetRenderer";
import { ACCESSORY_LIST, type AccessoryId } from "./pet/accessories";
import { PetSoundEngine } from "./pet/soundFx";
import type { HormoneSnapshot, MoodKey, PetHitArea } from "./pet/types";

const isTauri = Boolean(
  typeof window !== "undefined" &&
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
);

interface EngineStatus {
  state: string;
  backend: string;
  port: number;
  model_name: string;
  detail: string;
}

interface LlmConfig {
  base_url: string;
  model: string;
  api_key: string;
}

interface RawMessage {
  role: string;
  content: string;
  mood: string;
  created_at: string;
  inner_os?: string;
}

const DEFAULT_HORMONES: HormoneSnapshot = {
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

const MOOD_LABELS: Record<MoodKey, string> = {
  tsundere: "傲娇抱爪",
  yandere: "红丝带锁死",
  shy: "耳红破防",
  pout: "沉脸冷战",
  happy: "招手贴贴",
  sleepy: "棉花糖打盹",
};

const WINDOW_CAT_LABELS: Record<string, string> = {
  social: "社交",
  game: "游戏",
  video: "视频",
  music: "音乐",
  work: "办公",
  late_night: "深夜",
  other: "桌面",
};

const HORMONE_META: { key: keyof HormoneSnapshot; label: string; color: string }[] = [
  { key: "dopamine", label: "多巴胺", color: "bg-amber-400" },
  { key: "oxytocin", label: "催产素", color: "bg-pink-400" },
  { key: "serotonin", label: "血清素", color: "bg-sky-400" },
  { key: "cortisol", label: "皮质醇", color: "bg-rose-500" },
  { key: "adrenaline", label: "肾上腺", color: "bg-orange-400" },
  { key: "endorphin", label: "内啡肽", color: "bg-emerald-400" },
  { key: "melatonin", label: "褪黑素", color: "bg-violet-400" },
];

function toMoodKey(raw?: string): MoodKey {
  const norm = raw?.trim().replace(/^\[|\]$/g, "");
  if (norm === "tsundere" || norm === "yandere" || norm === "shy" || norm === "pout" || norm === "happy" || norm === "sleepy") {
    return norm;
  }
  return "tsundere";
}

const TABOO_REGEX = /别人|帅哥|美女|分手|卸载|删了|烦死|滚|下线|再见|你是\s*ai|只是程序/i;

const BUFF_META: Record<string, { label: string; color: string }> = {
  drunk: { label: "微醺撒娇中", color: "border-pink-400/40 bg-pink-500/15 text-pink-200" },
  lemon: { label: "醋精过载 ×3", color: "border-amber-300/45 bg-amber-500/15 text-amber-200" },
  fever: { label: "嘴硬生病中", color: "border-sky-300/40 bg-sky-500/15 text-sky-200" },
  cornered: { label: "面壁罚站中", color: "border-violet-400/40 bg-violet-500/15 text-violet-200" },
  stamp_penalty: { label: "归属红章惩罚（禁发敷衍词）", color: "border-rose-500/50 bg-rose-600/20 text-rose-200" },
};

interface SendReplyPayload {
  reply: string;
  inner_os: string;
  mood: string;
  mood_label: string;
  hormones: HormoneSnapshot;
  total_messages: number;
  unlocked_milestones: number[];
  milestone_triggered: MilestoneEvent | null;
  heart_rate_bpm: number;
  interrogation_left: number;
  fake_block_remaining_sec: number;
  interrogation_event: string;
  active_buff: string | null;
  buff_remaining_sec: number;
  truth_serum_charges: number;
  total_coax_wins: number;
  blush_breakthrough: boolean;
}

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const App: React.FC = () => {
  const [appVersion, setAppVersion] = useState("0.6.0");
  const [hormones, setHormones] = useState<HormoneSnapshot>(DEFAULT_HORMONES);
  const [messages, setMessages] = useState<ChatItem[]>([
    {
      id: "preview-welcome",
      role: "assistant",
      content: "终于肯把我放出来了？先说好，我只是顺路待在你桌面上，才不是专门等你。",
      mood: "tsundere",
      innerOs: "其实刚开机就在偷看你会不会先点开我。",
    },
  ]);
  const [engine, setEngine] = useState<EngineStatus>({
    state: isTauri ? "starting" : "preview",
    backend: "none",
    port: 0,
    model_name: "",
    detail: isTauri ? "正在拉起本地 4B 引擎…" : "浏览器预览模式",
  });
  const [llmCfg, setLlmCfg] = useState<LlmConfig>({
    base_url: "http://127.0.0.1:8080/v1",
    model: "liubendou-embedded",
    api_key: "",
  });
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [miniMode, setMiniMode] = useState(false);
  const [showHormones, setShowHormones] = useState(false);
  const [showWardrobe, setShowWardrobe] = useState(false);
  const [showToys, setShowToys] = useState(false);
  const [showMilestones, setShowMilestones] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultTab, setVaultTab] = useState<VaultTab>("diary");
  const [secretExchangeOpen, setSecretExchangeOpen] = useState(false);
  const [coPresenceOpen, setCoPresenceOpen] = useState(false);
  const [secrets, setSecrets] = useState<InterceptedSecretItem[]>([]);
  const [diaries, setDiaries] = useState<DiaryEntryItem[]>([]);
  const [diaryLoading, setDiaryLoading] = useState(false);
  const [bustedDiary, setBustedDiary] = useState(false);
  const [userNickname, setUserNickname] = useState("");
  const [idiolect, setIdiolect] = useState<IdiolectItem[]>([]);
  const [highlights, setHighlights] = useState<HighlightItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [stareOpen, setStareOpen] = useState(false);
  const [totalMessages, setTotalMessages] = useState(1);
  const [unlockedMilestones, setUnlockedMilestones] = useState<number[]>([]);
  const [cinemaEvent, setCinemaEvent] = useState<MilestoneEvent | null>(null);
  const [heartRate, setHeartRate] = useState(86);
  const [interrogationLeft, setInterrogationLeft] = useState(0);
  const [fakeBlockSec, setFakeBlockSec] = useState(0);
  const [ghostTyping, setGhostTyping] = useState(false);
  const [fourthWallEnabled, setFourthWallEnabled] = useState(true);
  const [clipboardPeekEnabled, setClipboardPeekEnabled] = useState(false);
  const [activeBuff, setActiveBuff] = useState<string | null>(null);
  const [buffSec, setBuffSec] = useState(0);
  const [truthSerum, setTruthSerum] = useState(0);
  const [liveTaboo, setLiveTaboo] = useState(false);
  const [totalCoaxWins, setTotalCoaxWins] = useState(0);
  const [windowCat, setWindowCat] = useState<string | null>(null);
  const [windowTitle, setWindowTitle] = useState<string | null>(null);
  const [accessory, setAccessory] = useState<AccessoryId>("none");
  const [touchBubble, setTouchBubble] = useState<string | undefined>(undefined);

  const petHostRef = useRef<HTMLDivElement | null>(null);
  const petRendererRef = useRef<MaltesePetRenderer | null>(null);
  const soundRef = useRef<PetSoundEngine | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);
  const maxDraftLenRef = useRef(0);
  const draftHadTabooRef = useRef(false);
  const lastDraftSnitchRef = useRef(0);

  const mood: MoodKey = toMoodKey(hormones.mood);
  const isInterrogating = interrogationLeft > 0;
  const isFakeBlocked = fakeBlockSec > 0;
  const nextMilestone = useMemo(() => {
    const target = MILESTONE_CATALOG.find((m) => totalMessages < m.count)?.count ?? 100_000;
    const pct = Math.min(100, (totalMessages / target) * 100);
    return { target, pct };
  }, [totalMessages]);

  const showTempBubble = useCallback((text: string) => {
    setTouchBubble(text);
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = window.setTimeout(() => setTouchBubble(undefined), 3200);
  }, []);

  const applyReplyPayload = useCallback((res: SendReplyPayload, showBubble = false) => {
    const nextMood = toMoodKey(res.mood);
    setHormones({ ...res.hormones, mood: nextMood });
    setTotalMessages(res.total_messages ?? 0);
    setUnlockedMilestones(res.unlocked_milestones ?? []);
    setHeartRate(res.heart_rate_bpm ?? 86);
    setInterrogationLeft(res.interrogation_left ?? 0);
    setFakeBlockSec(res.fake_block_remaining_sec ?? 0);
    setActiveBuff(res.active_buff ?? null);
    setBuffSec(res.buff_remaining_sec ?? 0);
    setTruthSerum(res.truth_serum_charges ?? 0);
    setTotalCoaxWins(res.total_coax_wins ?? 0);
    if (showBubble) showTempBubble(res.reply);
    setMessages((prev) => {
      const next: ChatItem[] = [
        ...prev,
        {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: "assistant",
          content: res.reply,
          mood: nextMood,
          innerOs: res.inner_os || undefined,
          bpmAtTime: res.heart_rate_bpm,
          animateReveal: true,
        },
      ];
      if (res.milestone_triggered) {
        next.push({
          id: `m-${res.milestone_triggered.count}-${Date.now()}`,
          role: "assistant",
          content: res.milestone_triggered.quote,
          mood: toMoodKey(res.milestone_triggered.mood),
          innerOs: "这一句，我想对你说很久很久了。",
          bpmAtTime: res.heart_rate_bpm,
        });
      }
      return next;
    });
    if (res.milestone_triggered) {
      setCinemaEvent(res.milestone_triggered);
    }
  }, [showTempBubble]);

  // Mount MaltesePetRenderer & sound engine
  useEffect(() => {
    soundRef.current = new PetSoundEngine();
    const host = petHostRef.current;
    if (!host) return;
    const renderer = new MaltesePetRenderer({
      assetBasePath: "./pets/maltese",
      stageSize: 168,
      showHoverControls: true,
      enableTauriDrag: isTauri,
    });
    renderer.mount(host);
    renderer.onTouch((part: PetHitArea) => {
      if (!isTauri) {
        const mock: Record<PetHitArea, { m: MoodKey; t: string }> = {
          head: { m: "shy", t: "……别随便揉我耳朵，会乱的。" },
          cheek: { m: "tsundere", t: "啧，戳够了没有？" },
          poke_spam: { m: "yandere", t: "再戳一下，今天就别想关掉我了。" },
        };
        const hit = mock[part];
        setHormones((prev) => ({ ...prev, mood: hit.m }));
        showTempBubble(hit.t);
        return;
      }
      void (async () => {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          const res = await invoke<{
            reaction: string;
            inner_os: string;
            mood: string;
            hormones: HormoneSnapshot;
            heart_rate_bpm: number;
            interrogation_left: number;
          }>("touch_pet", { part });
          setHormones({ ...res.hormones, mood: toMoodKey(res.mood) });
          setHeartRate(res.heart_rate_bpm);
          setInterrogationLeft(res.interrogation_left);
          showTempBubble(res.reaction);
        } catch (err) {
          toast.error(String(err));
        }
      })();
    });
    petRendererRef.current = renderer;
    return () => {
      renderer.unmount();
      petRendererRef.current = null;
    };
  }, []);

  // Push visual state to renderer
  useEffect(() => {
    petRendererRef.current?.setState({
      mood,
      hormones,
      isTyping: sending || ghostTyping,
      bubbleText: touchBubble,
    });
  }, [mood, hormones, sending, ghostTyping, touchBubble]);

  // Fake-block 5-minute countdown & periodic "typing then stopped..." peek effect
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

  // Active prop-box buff countdown
  useEffect(() => {
    if (buffSec <= 0) {
      if (activeBuff) setActiveBuff(null);
      return;
    }
    const t = window.setInterval(() => {
      setBuffSec((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [buffSec > 0, activeBuff]);

  // Bootstrap from Tauri backend
  useEffect(() => {
    if (!isTauri) return;
    const unsubs: (() => void)[] = [];
    void (async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const { listen } = await import("@tauri-apps/api/event");
        const data = await invoke<{
          app_version: string;
          hormones: HormoneSnapshot;
          messages: RawMessage[];
          engine: EngineStatus;
          llm_cfg: LlmConfig;
          total_messages: number;
          unlocked_milestones: number[];
          heart_rate_bpm: number;
          interrogation_left: number;
          fake_block_remaining_sec: number;
          fourth_wall_enabled: boolean;
          clipboard_peek_enabled: boolean;
          active_buff: string | null;
          buff_remaining_sec: number;
          truth_serum_charges: number;
          total_coax_wins: number;
          active_window_category: string | null;
          active_window_title: string | null;
        }>("bootstrap_state");
        setAppVersion(data.app_version || "0.6.0");
        setHormones({ ...data.hormones, mood: toMoodKey(data.hormones.mood) });
        setEngine(data.engine);
        setLlmCfg(data.llm_cfg);
        setTotalMessages(data.total_messages ?? 0);
        setUnlockedMilestones(data.unlocked_milestones ?? []);
        setHeartRate(data.heart_rate_bpm ?? 86);
        setInterrogationLeft(data.interrogation_left ?? 0);
        setFakeBlockSec(data.fake_block_remaining_sec ?? 0);
        setFourthWallEnabled(data.fourth_wall_enabled !== false);
        setClipboardPeekEnabled(Boolean(data.clipboard_peek_enabled));
        setActiveBuff(data.active_buff ?? null);
        setBuffSec(data.buff_remaining_sec ?? 0);
        setTruthSerum(data.truth_serum_charges ?? 0);
        setTotalCoaxWins(data.total_coax_wins ?? 0);
        setWindowCat(data.active_window_category ?? null);
        setWindowTitle(data.active_window_title ?? null);
        if (data.messages.length > 0) {
          setMessages(
            data.messages.map((m, idx) => ({
              id: `db-${idx}-${m.created_at}`,
              role: m.role === "user" ? "user" : "assistant",
              content: m.content,
              mood: toMoodKey(m.mood),
              innerOs: m.inner_os || undefined,
              bpmAtTime: data.heart_rate_bpm,
            }))
          );
        }
        unsubs.push(
          await listen<EngineStatus>("engine-status", (ev) => setEngine(ev.payload))
        );
        unsubs.push(
          await listen<{
            hormones: HormoneSnapshot;
            heart_rate_bpm: number;
            interrogation_left: number;
            fake_block_remaining_sec?: number;
            active_buff?: string | null;
            buff_remaining_sec?: number;
            truth_serum_charges?: number;
            total_coax_wins: number;
            active_window_category: string | null;
            active_window_title: string | null;
          }>("hormones-updated", (ev) => {
            setHormones({ ...ev.payload.hormones, mood: toMoodKey(ev.payload.hormones.mood) });
            if (ev.payload.heart_rate_bpm) setHeartRate(ev.payload.heart_rate_bpm);
            setInterrogationLeft(ev.payload.interrogation_left ?? 0);
            if (typeof ev.payload.fake_block_remaining_sec === "number") {
              setFakeBlockSec(ev.payload.fake_block_remaining_sec);
            }
            if ("active_buff" in ev.payload) setActiveBuff(ev.payload.active_buff ?? null);
            if (typeof ev.payload.buff_remaining_sec === "number") setBuffSec(ev.payload.buff_remaining_sec);
            if (typeof ev.payload.truth_serum_charges === "number") setTruthSerum(ev.payload.truth_serum_charges);
            setTotalCoaxWins(ev.payload.total_coax_wins ?? 0);
            setWindowCat(ev.payload.active_window_category ?? null);
            setWindowTitle(ev.payload.active_window_title ?? null);
          })
        );
        unsubs.push(
          await listen<{ line: string }>("clipboard-tease", (ev) => {
            soundRef.current?.playYandereHeartbeat();
            showTempBubble(ev.payload.line);
          })
        );
        unsubs.push(
          await listen<string>("buff-expired", () => {
            setActiveBuff(null);
            setBuffSec(0);
          })
        );
        unsubs.push(
          await listen<{
            reply: string;
            inner_os?: string;
            mood: string;
            hormones: HormoneSnapshot;
            heart_rate_bpm?: number;
            interrogation_left?: number;
            total_messages?: number;
          }>("proactive-ping", (ev) => {
            const nextMood = toMoodKey(ev.payload.mood);
            setHormones({ ...ev.payload.hormones, mood: nextMood });
            if (ev.payload.heart_rate_bpm) setHeartRate(ev.payload.heart_rate_bpm);
            if (typeof ev.payload.interrogation_left === "number") {
              setInterrogationLeft(ev.payload.interrogation_left);
            }
            if (ev.payload.total_messages) setTotalMessages(ev.payload.total_messages);
            showTempBubble(ev.payload.reply);
            setMessages((prev) => [
              ...prev,
              {
                id: `p-${Date.now()}`,
                role: "assistant",
                content: ev.payload.reply,
                mood: nextMood,
                innerOs: ev.payload.inner_os || undefined,
                bpmAtTime: ev.payload.heart_rate_bpm,
                animateReveal: true,
              },
            ]);
          })
        );
      } catch (err) {
        toast.error(`初始化失败：${String(err)}`);
      }
    })();
    return () => {
      unsubs.forEach((u) => u());
    };
  }, []);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const handleInputChange = (val: string) => {
    setInput(val);
    const hasTaboo = TABOO_REGEX.test(val);
    setLiveTaboo(hasTaboo);
    const len = Array.from(val.trim()).length;
    if (len > maxDraftLenRef.current) {
      maxDraftLenRef.current = len;
    }
    if (hasTaboo) {
      draftHadTabooRef.current = true;
    }
    // Deleted-draft snitch: typed >= 4 chars then cleared completely without sending (35s cooldown)
    if (len === 0 && maxDraftLenRef.current >= 4 && !isFakeBlocked && !sending) {
      const count = maxDraftLenRef.current;
      const had = draftHadTabooRef.current;
      maxDraftLenRef.current = 0;
      draftHadTabooRef.current = false;
      const now = Date.now();
      if (now - lastDraftSnitchRef.current >= 35000 && isTauri) {
        lastDraftSnitchRef.current = now;
        soundRef.current?.playYandereHeartbeat();
        void import("@tauri-apps/api/core").then(({ invoke }) =>
          invoke<SendReplyPayload>("report_deleted_draft", {
            charCount: count,
            hadTaboo: had,
          })
            .then((res) => applyReplyPayload(res, true))
            .catch(() => {})
        );
      }
    }
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    maxDraftLenRef.current = 0;
    draftHadTabooRef.current = false;
    setLiveTaboo(false);
    setInput("");
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", content: trimmed, mood },
    ]);
    setSending(true);
    if (!isTauri) {
      window.setTimeout(() => {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: "嗯哼，我听到了。不过这里是浏览器预览，用 `npm run tauri dev` 才能拉起本地 4B 大脑。",
            mood: "happy",
            innerOs: "快点在桌面端启动我啦。",
            animateReveal: true,
          },
        ]);
        setTotalMessages((n) => n + 2);
        setSending(false);
      }, 450);
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<SendReplyPayload>("send_message", { text: trimmed });
      if (res.interrogation_event === "started") {
        soundRef.current?.playYandereHeartbeat();
        toast("已进入「吃醋审讯室」", {
          description: "你有 3 轮机会认真哄他，否则他会嘴硬拉黑你 5 分钟。",
        });
      } else if (res.interrogation_event === "cleared") {
        soundRef.current?.playChimeHappy();
        toast.success("审讯破防通关！他耳根通红地软下来了");
      } else if (res.interrogation_event === "blocked") {
        soundRef.current?.playYandereHeartbeat();
        toast("他把你拉黑了 5 分钟", {
          description: "嘴上说不理你，但可以留意输入框下方的「轻轻拉衣角」。",
        });
      } else if (res.blush_breakthrough) {
        soundRef.current?.playChimeHappy();
        toast.success("触发得失效应 · 耳红破防！");
      }
      applyReplyPayload(res);
    } catch (err) {
      toast.error(`发送失败：${String(err)}`);
    } finally {
      setSending(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!isTauri) {
      setShowSettings(false);
      toast.success("预览模式已更新");
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const saved = await invoke<LlmConfig>("set_llm_config", { cfg: llmCfg });
      setLlmCfg(saved);
      setShowSettings(false);
      toast.success("模型配置已保存");
    } catch (err) {
      toast.error(`保存失败：${String(err)}`);
    }
  };

  const handleHide = async () => {
    if (!isTauri) return;
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("hide_main");
  };

  const handleCalm = async () => {
    if (!isTauri) {
      toast("预览模式：静静会将六本豆收进系统托盘 24 小时");
      return;
    }
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("enter_calm", { hours: 24 });
  };

  const handleBegForgive = async () => {
    soundRef.current?.playPetPurr();
    if (!isTauri) {
      setFakeBlockSec(0);
      setGhostTyping(false);
      toast.success("他耳根一红，重新把对话框拉回来了");
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<SendReplyPayload>("beg_forgive");
      setGhostTyping(false);
      applyReplyPayload(res, true);
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleToggleClipboardPeek = async () => {
    const next = !clipboardPeekEnabled;
    setClipboardPeekEnabled(next);
    if (!isTauri) {
      toast(next ? "已开启剪贴板吃醋吐槽（仅匹配中文短句）" : "已关闭剪贴板吃醋吐槽");
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("set_clipboard_peek", { enabled: next });
      toast(next ? "已开启剪贴板吃醋吐槽（仅匹配中文短句）" : "已关闭剪贴板吃醋吐槽");
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleUseItem = async (item: string) => {
    setShowToys(false);
    if (!isTauri) {
      toast("预览模式：在桌面端可使用完整整活道具箱");
      return;
    }
    try {
      soundRef.current?.playChimeHappy();
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<SendReplyPayload>("use_item", { item });
      applyReplyPayload(res, true);
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleReleaseCorner = async () => {
    if (!isTauri) {
      setActiveBuff(null);
      setBuffSec(0);
      return;
    }
    try {
      soundRef.current?.playPetPurr();
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<SendReplyPayload>("release_corner");
      applyReplyPayload(res, true);
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleStareFinish = useCallback(
    async (won: boolean) => {
      setStareOpen(false);
      if (won) {
        soundRef.current?.playChimeHappy();
        try {
          confetti({ particleCount: 32, spread: 64, origin: { y: 0.6 }, colors: ["#f5d08a", "#fb7185"] });
        } catch {
          // ignore
        }
      } else {
        soundRef.current?.playYandereHeartbeat();
      }
      if (!isTauri) return;
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const res = await invoke<SendReplyPayload>("resolve_stare_game", { won });
        applyReplyPayload(res, true);
      } catch (err) {
        toast.error(String(err));
      }
    },
    [applyReplyPayload]
  );

  const handleTriggerNote = async (doodle: boolean) => {
    setShowToys(false);
    if (!isTauri) {
      toast("预览模式：桌面端会在屏幕右上角贴出透明手写便签");
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke(doodle ? "trigger_doodle_now" : "trigger_note_now", doodle ? { kind: null } : {});
    } catch (err) {
      toast.error(String(err));
    }
  };

  const openVault = async (tab: VaultTab = "diary") => {
    setVaultTab(tab);
    setVaultOpen(true);
    setShowMilestones(false);
    if (!isTauri) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const [s, d, idio, hl, rem] = await Promise.all([
        invoke<InterceptedSecretItem[]>("get_secrets"),
        invoke<DiaryEntryItem[]>("get_diaries"),
        invoke<IdiolectItem[]>("get_idiolect"),
        invoke<HighlightItem[]>("get_highlights"),
        invoke<ReminderItem[]>("get_reminders"),
      ]);
      setSecrets(s);
      setDiaries(d);
      setIdiolect(idio);
      setHighlights(hl);
      setReminders(rem);
    } catch {
      // ignore
    }
  };

  const handleGenerateTodayDiary = async (forceRefresh = false): Promise<DiaryEntryItem | null> => {
    if (!isTauri) return null;
    setDiaryLoading(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const entry = await invoke<DiaryEntryItem>("generate_today_diary", { forceRefresh });
      const list = await invoke<DiaryEntryItem[]>("get_diaries");
      setDiaries(list);
      return entry;
    } catch (err) {
      toast.error(String(err));
      return null;
    } finally {
      setDiaryLoading(false);
    }
  };

  const handleCoPresenceStart = async (minutes: number, task: string) => {
    if (!isTauri) return;
    const { invoke } = await import("@tauri-apps/api/core");
    const res = await invoke<SendReplyPayload>("start_co_presence", { minutes, task });
    applyReplyPayload(res, true);
  };

  const handleCoPresenceFinish = async (outcome: "win" | "tired" | "cancel") => {
    setCoPresenceOpen(false);
    if (!isTauri) return;
    const { invoke } = await import("@tauri-apps/api/core");
    const res = await invoke<SendReplyPayload>("finish_co_presence", { outcome });
    applyReplyPayload(res, true);
  };

  const handleToggleFourthWall = async () => {
    const next = !fourthWallEnabled;
    setFourthWallEnabled(next);
    if (!isTauri) {
      toast(next ? "已开启屏幕边缘偷看" : "已关闭屏幕边缘偷看");
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("set_fourth_wall", { enabled: next });
      toast(next ? "已开启屏幕边缘偷看" : "已关闭屏幕边缘偷看");
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleTriggerPeekNow = async () => {
    if (!isTauri) {
      toast("预览模式：在桌面端运行可从显示器右侧边缘探头偷看");
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("trigger_peek_now");
    } catch (err) {
      toast.error(String(err));
    }
  };

  const engineDot =
    engine.state === "ready"
      ? "bg-emerald-400"
      : engine.state === "starting"
        ? "bg-amber-400 animate-pulse"
        : engine.state === "preview"
          ? "bg-sky-400"
          : "bg-rose-400";

  return (
    <div
      className={`companion-shell relative flex h-screen w-screen flex-col overflow-hidden rounded-[26px] border border-amber-200/20 text-zinc-100 select-none ${
        miniMode ? "mini-mode bg-transparent border-transparent" : "bg-[#0e0918]/94 shadow-[0_24px_60px_rgba(0,0,0,0.72)] backdrop-blur-xl"
      }`}
    >
      {/* Interrogation Vignette & Creeping Ribbons */}
      {!miniMode && isInterrogating && (
        <div
          aria-hidden
          className="interrogation-vignette pointer-events-none absolute inset-0 z-10 rounded-[26px]"
        />
      )}
      <CreepingRibbons
        active={!miniMode && (hormones.cortisol >= 72 || activeBuff === "lemon" || isInterrogating)}
      />

      {/* Draggable Titlebar */}
      <header
        data-tauri-drag-region
        className="titlebar relative z-20 flex shrink-0 items-center justify-between border-b border-white/10 bg-[#150e24]/85 px-3 py-2.5"
      >
        <div data-tauri-drag-region className="flex items-center gap-1.5 min-w-0">
          <span className={`h-2 w-2 shrink-0 rounded-full ${engineDot}`} title={`${engine.detail} · v${appVersion}`} />
          <span className="shrink-0 text-sm font-bold tracking-wide text-rose-50" title={`六本豆 v${appVersion}`}>六本豆</span>
          {!miniMode && (
            <HeartbeatBar
              bpm={liveTaboo ? Math.min(148, heartRate + 24) : heartRate}
              intense={liveTaboo || isInterrogating || mood === "yandere" || mood === "shy" || activeBuff === "lemon"}
            />
          )}
          <span className="truncate rounded-full border border-rose-400/35 bg-rose-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-rose-200">
            {MOOD_LABELS[mood]}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => setShowToys((v) => !v)}
            className={`rounded-lg p-1.5 hover:bg-white/10 ${showToys ? "text-rose-300" : "text-zinc-400 hover:text-rose-200"}`}
            title="整活道具箱（苹果酒 / 酸柠檬 / 退烧贴 / 罚站 / 便签 / 10 秒对视）"
          >
            <Gift className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setShowHormones((v) => !v)}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-amber-200"
            title="7 大激素状态"
          >
            <Activity className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setShowWardrobe((v) => !v)}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-rose-200"
            title="头饰衣橱"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => void handleCalm()}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-indigo-200"
            title="静静（躲进托盘 24 小时）"
          >
            <Moon className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            title="模型设置"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setMiniMode((v) => !v)}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            title={miniMode ? "展开聊天" : "纯桌宠模式"}
          >
            {miniMode ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => void handleHide()}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-600/80 hover:text-white"
            title="收进托盘"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Milestone Progress Strip (click opens Secret Vault Drawer) */}
      {!miniMode && (
        <button
          type="button"
          onClick={() => void openVault("milestones")}
          className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-white/[0.015] px-3.5 py-1.5 text-[10px] text-zinc-400 transition hover:bg-white/[0.04] hover:text-rose-200 cursor-pointer"
          title="打开秘密抽屉（日记 / 截获秘密 / 黑话本 / 高光罐子 / 印记）"
        >
          <span className="flex items-center gap-1.5">
            <MessageCircleHeart className="h-3 w-3 text-rose-400" />
            <span>
              已聊 <strong className="font-semibold tabular-nums text-rose-100">{totalMessages.toLocaleString("zh-CN")}</strong> 句
            </span>
          </span>
          <span className="flex items-center gap-2">
            <span className="h-1 w-16 overflow-hidden rounded-full bg-white/[0.08]">
              <motion.span
                className="block h-full rounded-full bg-gradient-to-r from-rose-500 via-pink-400 to-amber-200"
                animate={{ width: `${Math.max(2, nextMilestone.pct)}%` }}
                transition={{ type: "spring", stiffness: 120, damping: 20 }}
              />
            </span>
            <span className="tabular-nums text-zinc-500">
              印记 {nextMilestone.target.toLocaleString("zh-CN")}
            </span>
          </span>
        </button>
      )}

      {/* Optional Milestone Gallery */}
      {!miniMode && showMilestones && (
        <div className="mx-3 mt-2 space-y-1.5 rounded-2xl border border-amber-200/20 bg-white/[0.03] p-2.5">
          {MILESTONE_CATALOG.map((m) => {
            const isUnlocked = unlockedMilestones.includes(m.count) || totalMessages >= m.count;
            const remain = Math.max(0, m.count - totalMessages);
            return (
              <button
                key={m.count}
                type="button"
                disabled={!isUnlocked}
                onClick={() => isUnlocked && setCinemaEvent(m)}
                className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left transition ${
                  isUnlocked
                    ? "border-amber-200/30 bg-amber-200/[0.08] hover:bg-amber-200/[0.15] cursor-pointer"
                    : "border-white/[0.06] bg-white/[0.02] opacity-70 cursor-default"
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-100">
                    <Heart
                      className={`h-3 w-3 shrink-0 ${isUnlocked ? "fill-rose-400 text-rose-400" : "text-zinc-500"}`}
                    />
                    <span>{m.title}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-zinc-400">
                    {isUnlocked
                      ? `「${m.quote}」· 点击重温`
                      : `封印中 · 还差 ${remain.toLocaleString("zh-CN")} 句解锁`}
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-white/10 px-2 py-0.5 text-[10px] tabular-nums text-amber-200/80">
                  {m.count.toLocaleString("zh-CN")}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Interrogation / Cold-War / Blush Breakthrough Banners */}
      <AnimatePresence>
        {!miniMode && isInterrogating && (
          <motion.div
            key="interrogation"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="relative z-20 flex shrink-0 items-center justify-between border-b border-rose-500/40 bg-gradient-to-r from-rose-950/90 via-red-900/75 to-rose-950/90 px-3.5 py-1 text-[10.5px] text-rose-100"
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
        {!miniMode && !isInterrogating && hormones.cold_war_lock > 0 && (
          <motion.div
            key="cold-war"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="relative z-20 flex shrink-0 items-center justify-between border-b border-sky-400/25 bg-slate-900/75 px-3.5 py-1 text-[10px] text-sky-200/90"
          >
            <span className="flex items-center gap-1.5">
              <Snowflake className="h-3 w-3 text-sky-300" />
              沉脸冷战中 · 认真哄或揉头融化
            </span>
            <span className="rounded-full border border-sky-300/30 bg-sky-400/15 px-1.5 py-0.5 text-[9px] tabular-nums">
              冷战锁 {hormones.cold_war_lock}/4
            </span>
          </motion.div>
        )}
        {!miniMode && !isInterrogating && hormones.cold_war_lock === 0 && hormones.streak_coax > 0 && (
          <motion.div
            key="coax-streak"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="relative z-20 flex shrink-0 items-center justify-between border-b border-pink-400/25 bg-rose-500/10 px-3.5 py-1 text-[10px] text-rose-100/90"
          >
            <span className="flex items-center gap-1.5">
              <Heart className="h-3 w-3 fill-rose-400 text-rose-300" />
              {hormones.streak_coax >= 2
                ? `耳红破防 · 得失效应连哄 ×${hormones.streak_coax}`
                : "嘴硬松动中 · 再认真哄 1 句触发破防"}
            </span>
            {totalCoaxWins > 0 && (
              <span className="text-[9px] tabular-nums text-amber-200/80">
                破防通关 {totalCoaxWins}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pet Stage */}
      <section className="relative z-20 flex shrink-0 flex-col items-center justify-center py-2">
        {!miniMode && activeBuff && BUFF_META[activeBuff] && buffSec > 0 && (
          <div
            className={`mb-1 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[9.5px] font-medium ${BUFF_META[activeBuff].color}`}
          >
            <span>{BUFF_META[activeBuff].label}</span>
            <span className="tabular-nums opacity-80">{formatCountdown(buffSec)}</span>
            {activeBuff === "cornered" && (
              <button
                type="button"
                onClick={() => void handleReleaseCorner()}
                className="ml-0.5 rounded-full bg-white/15 px-1.5 text-[9px] text-white hover:bg-white/25 cursor-pointer"
              >
                放出来
              </button>
            )}
          </div>
        )}
        <motion.div
          animate={
            activeBuff === "cornered"
              ? { scale: 0.68, x: 76, scaleX: -0.68 }
              : { scale: 1, x: 0, scaleX: 1 }
          }
          transition={{ type: "spring", stiffness: 180, damping: 18 }}
          className="relative"
        >
          {activeBuff === "fever" && (
            <div className="pointer-events-none absolute top-6 left-1/2 z-30 -translate-x-1/2 -rotate-6 rounded-sm border border-sky-200/80 bg-sky-300/85 px-2 py-0.5 text-[8px] font-bold text-sky-950 shadow-md">
              退烧贴
            </div>
          )}
          <div ref={petHostRef} className="flex h-[176px] w-[200px] items-center justify-center" />
        </motion.div>
        {!miniMode && (
          <div className="mt-0.5 flex max-w-full flex-wrap items-center justify-center gap-1.5 px-3 text-[10.5px] text-zinc-400">
            <span>
              {engine.state === "ready"
                ? `本地引擎就绪 (${engine.backend})`
                : engine.detail || "未检测到内置 4B，可在右上角配置 OpenAI 兼容接口"}
            </span>
            {windowCat && (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9.5px] text-zinc-300"
                title={windowTitle ? `前台窗口：${windowTitle}` : undefined}
              >
                <Monitor className="h-2.5 w-2.5 text-rose-300/80" />
                {WINDOW_CAT_LABELS[windowCat] ?? "桌面"}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleToggleFourthWall()}
              className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9.5px] transition cursor-pointer ${
                fourthWallEnabled
                  ? "border-rose-400/30 bg-rose-500/10 text-rose-200/90 hover:bg-rose-500/20"
                  : "border-white/10 bg-white/[0.03] text-zinc-500 hover:text-zinc-300"
              }`}
              title="切换屏幕右侧边缘偷看与离座便签"
            >
              {fourthWallEnabled ? <Eye className="h-2.5 w-2.5" /> : <EyeOff className="h-2.5 w-2.5" />}
              偷看:{fourthWallEnabled ? "开" : "关"}
            </button>
            <button
              type="button"
              onClick={() => void handleToggleClipboardPeek()}
              className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9.5px] transition cursor-pointer ${
                clipboardPeekEnabled
                  ? "border-amber-300/35 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20"
                  : "border-white/10 bg-white/[0.03] text-zinc-500 hover:text-zinc-300"
              }`}
              title="可选剪贴板吃醋（默认关闭；仅本地匹配 2-48 字中文短句，自动过滤密码/链接/Token）"
            >
              <Clipboard className="h-2.5 w-2.5" />
              剪贴板:{clipboardPeekEnabled ? "开" : "关"}
            </button>
          </div>
        )}
      </section>

      {/* Optional Prop Box (Toys Drawer) */}
      {!miniMode && showToys && (
        <div className="relative z-20 mx-3 mb-2 rounded-2xl border border-rose-300/20 bg-white/[0.03] p-2.5">
          <div className="mb-2 flex items-center justify-between text-[10px] text-rose-200/90">
            <span className="font-medium">整活道具箱 · 反过来折腾他</span>
            <span className="text-[9.5px] text-zinc-500">点击即生效</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { id: "cider", emoji: "🍎", name: "苹果酒", desc: "微醺15m", fn: () => void handleUseItem("cider") },
              { id: "lemon", emoji: "🍋", name: "酸柠檬", desc: "醋精×3", fn: () => void handleUseItem("lemon") },
              { id: "fever", emoji: "🩹", name: "退烧贴", desc: "嘴硬生病", fn: () => void handleUseItem("fever") },
              { id: "corner", emoji: "🧱", name: "罚站", desc: "面壁3m", fn: () => void handleUseItem("corner") },
              { id: "note", emoji: "📝", name: "便签", desc: "贴条留言", fn: () => void handleTriggerNote(false) },
              { id: "doodle", emoji: "🎨", name: "小画", desc: "灵魂手绘", fn: () => void handleTriggerNote(true) },
              {
                id: "stare",
                emoji: "👁",
                name: "对视",
                desc: "10秒赌约",
                fn: () => {
                  setShowToys(false);
                  setStareOpen(true);
                },
              },
              {
                id: "secret36",
                emoji: "🔑",
                name: "换秘密",
                desc: "36阶交底",
                fn: () => {
                  setShowToys(false);
                  setSecretExchangeOpen(true);
                },
              },
              {
                id: "copresence",
                emoji: "🌧",
                name: "伴学",
                desc: "台灯细雨",
                fn: () => {
                  setShowToys(false);
                  setCoPresenceOpen(true);
                },
              },
              {
                id: "vault",
                emoji: "📖",
                name: "抽屉",
                desc: "日记/黑话",
                fn: () => {
                  setShowToys(false);
                  void openVault("diary");
                },
              },
              {
                id: "peek",
                emoji: "👀",
                name: "偷看",
                desc: "边缘探头",
                fn: () => {
                  setShowToys(false);
                  void handleTriggerPeekNow();
                },
              },
            ].map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={it.fn}
                className="flex flex-col items-center rounded-xl border border-white/10 bg-white/[0.03] px-1.5 py-1.5 text-center transition hover:border-rose-400/40 hover:bg-rose-500/12 cursor-pointer"
              >
                <span className="text-sm leading-none">{it.emoji}</span>
                <span className="mt-1 text-[10px] font-medium text-rose-100">{it.name}</span>
                <span className="text-[8.5px] text-zinc-400">{it.desc}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Optional 7-Hormone Panel */}
      {!miniMode && showHormones && (
        <div className="mx-3 mb-2 grid grid-cols-7 gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
          {HORMONE_META.map((h) => {
            const val = Number(hormones[h.key] ?? 0);
            return (
              <div key={h.key} className="flex flex-col items-center gap-1">
                <div className="flex h-10 w-full items-end overflow-hidden rounded-md bg-white/5">
                  <div className={`w-full rounded-md transition-all ${h.color}`} style={{ height: `${Math.max(8, Math.min(100, val))}%` }} />
                </div>
                <span className="text-[9px] text-zinc-400">{h.label}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional Accessory Wardrobe */}
      {!miniMode && showWardrobe && (
        <div className="mx-3 mb-2 flex flex-wrap justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] p-2">
          {ACCESSORY_LIST.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setAccessory(item.id);
                petRendererRef.current?.setAccessory(item.id);
              }}
              className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                accessory === item.id
                  ? "border-amber-300/60 bg-amber-400/20 text-amber-100"
                  : "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"
              }`}
            >
              {item.icon} {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Chat List */}
      {!miniMode && (
        <>
          <main className="lbd-scroll relative z-20 flex-1 space-y-2.5 overflow-y-auto px-3.5 pb-3 select-text">
            {messages.map((msg) => (
              <ChatBubble
                key={msg.id}
                msg={msg}
                currentBpm={heartRate}
                onInterceptSecret={() => {}}
                onRecallMissed={() => {}}
                onHeartbeatPulse={() => soundRef.current?.playYandereHeartbeat()}
              />
            ))}
            {(sending || ghostTyping) && (
              <div className="px-2 text-xs text-rose-200/75">
                {sending ? "六本豆正在打字…" : "正在输入又停住了…"}
              </div>
            )}
            <div ref={listEndRef} />
          </main>

          {/* Input Bar or Fake-Block Bar */}
          <footer className="relative z-20 shrink-0 border-t border-white/10 bg-[#120c1f]/90 p-3">
            {isFakeBlocked ? (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-500/35 bg-[#1b0b16]/90 px-3.5 py-2 text-[11.5px] text-rose-200/90">
                <span className="truncate">
                  他背过身把你拉黑了 · <span className="tabular-nums text-rose-400">{formatCountdown(fakeBlockSec)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleBegForgive()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-500/25 px-2.5 py-1 text-[11px] font-medium text-rose-50 transition hover:bg-rose-500/40 cursor-pointer"
                >
                  <Sparkles className="h-3 w-3 text-amber-200" />
                  轻轻拉衣角
                </button>
              </div>
            ) : (
              <div>
                {truthSerum > 0 && (
                  <div className="mb-1.5 flex items-center justify-center gap-1.5 rounded-full border border-amber-300/45 bg-amber-300/12 px-2.5 py-0.5 text-[10px] font-medium text-amber-200">
                    <Sparkles className="h-3 w-3 animate-pulse" />
                    <span>真话契约生效中 · 下一句他绝不嘴硬</span>
                  </div>
                )}
                <div
                  className={`flex items-center gap-2 rounded-2xl border px-3 py-1.5 transition-all ${
                    liveTaboo
                      ? "border-red-500/80 bg-red-950/35 shadow-[0_0_24px_rgba(225,29,72,0.45)]"
                      : "border-white/15 bg-black/35 focus-within:border-rose-400/55"
                  }`}
                >
                  <input
                    value={input}
                    onChange={(e) => handleInputChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder="和六本豆说点什么…（长按回复可偷看内心 OS）"
                    className="flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                  />
                  <button
                    onClick={() => void handleSend()}
                    disabled={sending || !input.trim()}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow transition hover:brightness-110 disabled:opacity-40"
                    title="发送"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </footer>
        </>
      )}

      {/* Optional OpenAI-Compatible Endpoint Settings Modal */}
      {showSettings && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-amber-200/25 bg-[#161026] p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-rose-50">模型接口设置（可选）</h2>
              <button onClick={() => setShowSettings(false)} className="text-zinc-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-3 text-[11px] leading-relaxed text-zinc-400">
              默认自动连接内置 <code className="text-amber-200">llama-server</code>（127.0.0.1）。若未放置 GGUF，也可填写任意本地 Ollama / OpenAI 兼容接口。
            </p>
            <div className="space-y-2.5 text-xs">
              <label className="block">
                <span className="mb-1 block text-zinc-300">Base URL</span>
                <input
                  value={llmCfg.base_url}
                  onChange={(e) => setLlmCfg({ ...llmCfg, base_url: e.target.value })}
                  className="w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-zinc-100 focus:border-rose-400/60 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-zinc-300">Model</span>
                <input
                  value={llmCfg.model}
                  onChange={(e) => setLlmCfg({ ...llmCfg, model: e.target.value })}
                  className="w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-zinc-100 focus:border-rose-400/60 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-zinc-300">API Key（本地可留空）</span>
                <input
                  type="password"
                  value={llmCfg.api_key}
                  onChange={(e) => setLlmCfg({ ...llmCfg, api_key: e.target.value })}
                  className="w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-zinc-100 focus:border-rose-400/60 focus:outline-none"
                />
              </label>
            </div>
            <div className="mt-3.5 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs">
              <div>
                <div className="font-medium text-rose-100">屏幕边缘偷看浮窗</div>
                <div className="text-[10.5px] text-zinc-400">主窗失焦/缩进托盘时偶尔从右侧探头</div>
              </div>
              <button
                type="button"
                onClick={() => void handleTriggerPeekNow()}
                className="rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 py-1 text-[11px] text-rose-100 hover:bg-rose-500/30 cursor-pointer"
              >
                试探一次
              </button>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setShowSettings(false)}
                className="rounded-xl border border-white/15 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
              >
                取消
              </button>
              <button
                onClick={() => void handleSaveSettings()}
                className="rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}
      <SecretVaultDrawer
        open={vaultOpen}
        tab={vaultTab}
        onTabChange={setVaultTab}
        onClose={() => setVaultOpen(false)}
        totalMessages={totalMessages}
        unlockedMilestones={unlockedMilestones}
        onReplayMilestone={(ev) => setCinemaEvent(ev)}
        secrets={secrets}
        diaries={diaries}
        diaryLoading={diaryLoading}
        onGenerateTodayDiary={handleGenerateTodayDiary}
        onDiaryOpened={(date) => {
          if (isTauri) {
            void import("@tauri-apps/api/core").then(({ invoke }) =>
              invoke("record_diary_peek", { diaryDate: date, busted: false }).catch(() => {})
            );
          }
        }}
        onDiaryBust={(date) => {
          setBustedDiary(true);
          if (isTauri) {
            void import("@tauri-apps/api/core").then(({ invoke }) =>
              invoke<SendReplyPayload | null>("record_diary_peek", { diaryDate: date, busted: true })
                .then((res) => res && applyReplyPayload(res, true))
                .catch(() => {})
            );
          }
        }}
        alreadyBustedThisSession={bustedDiary}
        userNickname={userNickname}
        onSaveNickname={(nick) => {
          setUserNickname(nick);
          if (isTauri) {
            void import("@tauri-apps/api/core").then(({ invoke }) =>
              invoke<string>("set_user_nickname", { nickname: nick }).then(setUserNickname).catch(() => {})
            );
          }
        }}
        idiolect={idiolect}
        onAddIdiolect={async (phrase, meaning) => {
          if (!isTauri) return;
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("add_idiolect", { phrase, meaning });
          setIdiolect(await invoke<IdiolectItem[]>("get_idiolect"));
        }}
        onDeleteIdiolect={async (id) => {
          if (!isTauri) return;
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("delete_idiolect", { id });
          setIdiolect(await invoke<IdiolectItem[]>("get_idiolect"));
        }}
        highlights={highlights}
        onDrawHighlight={() => {
          if (!isTauri) return;
          void import("@tauri-apps/api/core").then(({ invoke }) =>
            invoke<HighlightItem | null>("draw_random_highlight")
              .then((hl) => hl && showTempBubble(`高光回顾：「${hl.content}」`))
              .catch(() => {})
          );
        }}
        reminders={reminders}
        onCompleteReminder={async (id) => {
          if (!isTauri) return;
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("complete_reminder", { id });
          setReminders(await invoke<ReminderItem[]>("get_reminders"));
        }}
      />
      <SecretExchangeModal
        open={secretExchangeOpen}
        onClose={() => setSecretExchangeOpen(false)}
        onUnlocked={(rec) => {
          soundRef.current?.playChimeHappy();
          showTempBubble(`第 ${rec.stage} 阶秘密已交换`);
        }}
      />
      <CoPresenceOverlay
        open={coPresenceOpen}
        onStart={(m, t) => void handleCoPresenceStart(m, t)}
        onFinish={(o) => void handleCoPresenceFinish(o)}
      />
      <StareGameOverlay
        open={stareOpen}
        onCancel={() => setStareOpen(false)}
        onFinish={handleStareFinish}
      />
      <MilestoneCinemaModal event={cinemaEvent} onClose={() => setCinemaEvent(null)} />
    </div>
  );
};
