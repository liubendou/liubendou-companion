import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  BookHeart,
  Brain,
  Check,
  Copy,
  Cpu,
  Download,
  Edit3,
  Eye,
  HardDrive,
  Lock,
  Mic,
  MoonStar,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import type { DesktopSettings, PrankLevel } from "../lib/v7Types";
import { PENDANT_LIST, type PendantId } from "../pet/accessories";
import type { CompanionLightId, PetRenderMode, QualityTier } from "../pet/types";
import type {
  BrainConfig,
  BrainMode,
  BrainTestResult,
  DiagOverview,
  MemoryRecord,
  PassphraseRitual,
  RoamerStats,
  SoulAxisState,
  StoryArcStatus,
  WeeklyReportData,
} from "../lib/v10Types";
import type {
  PortalStatus,
  PortalTransitionPayload,
  V14FxConfig,
} from "../lib/v14Types";
import type {
  AmbientPaletteInfo,
  DwmMirrorEvent,
  DwmMirrorStatus,
  V15Config,
} from "../lib/v15Types";
import { useTauriEvents } from "../lib/useTauriEvents";
import { setSpatialAudioEnabled } from "../pet/spatialAudio";
import { isVoiceSynthEnabled, setVoiceSynthEnabled } from "../pet/voiceSynth";
import { WeeklyReportModal } from "./WeeklyReportModal";

const ARC_ENDING_META = [
  { id: "cufflink", title: "半枚袖扣" },
  { id: "draft0", title: "第 0 号草稿" },
  { id: "umbrella", title: "留着的雨伞" },
] as const;

const BRANCH_LABELS = ["嘴硬", "坦白", "反审"] as const;

type StudioTab = "companion" | "memories" | "brain" | "diag";

const STORAGE_KEY_RENDER_MODE = "lbd_pet_render_mode";
const STORAGE_KEY_3D_TIER = "lbd_pet_3d_tier";
const STORAGE_KEY_3D_COMPANION = "lbd_pet_3d_companion";

interface ScultaCliInfo {
  available: boolean;
  sculta_path: string | null;
  mcp_path: string | null;
  version: string | null;
}

interface ScultaPropEntry {
  file_name: string;
  size_bytes: number;
  modified_unix_ms: number;
}

function readLocalPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const val = typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
    if (val && (allowed as readonly string[]).includes(val)) return val as T;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function writeLocalPref(key: string, value: string): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors
  }
}

const isTauri = Boolean(
  typeof window !== "undefined" &&
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
);

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

const KIND_LABELS: Record<string, string> = {
  all: "全部",
  manual: "手动",
  preference: "偏好",
  promise: "约定",
  milestone: "里程碑",
  secret: "秘密",
  person: "人物",
  event: "事件",
  note: "便签",
};

const API_PRESETS = [
  { label: "DeepSeek", url: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  {
    label: "Gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
  },
  { label: "硅基流动", url: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen3-8B" },
  { label: "OpenAI", url: "https://api.openai.com/v1", model: "gpt-4o-mini" },
];

const StudioApp: React.FC = () => {
  const initTabParam = new URLSearchParams(window.location.search).get("tab");
  const [tab, setTab] = useState<StudioTab>(
    initTabParam === "memories" || initTabParam === "brain" || initTabParam === "diag"
      ? initTabParam
      : "companion"
  );
  const [notice, setNotice] = useState<{ text: string; tone?: "ok" | "err" } | null>(null);

  // Tab 1: 陪伴与桌面
  const [nickname, setNickname] = useState("");
  const [roamer, setRoamer] = useState(false);
  const [fourthWall, setFourthWall] = useState(true);
  const [clipboardPeek, setClipboardPeek] = useState(false);
  const [autostart, setAutostart] = useState({ enabled: false, silent: false });
  const [desktop, setDesktop] = useState<DesktopSettings>({
    prank_level: "tsundere",
    island_enabled: false,
    room_wallpaper_enabled: false,
    accent_sync_enabled: false,
    snap_enabled: true,
    accent_hex: null,
    boss_hidden: false,
  });
  const [audioMeterEnabled, setAudioMeterEnabled] = useState(true);
  const [roamerStats, setRoamerStats] = useState<RoamerStats>({
    ledge_rescues: 0,
    hideseek_wins: 0,
  });
  const [pendant, setPendant] = useState<PendantId>("none");
  const [intimacy, setIntimacy] = useState(0);
  const [voiceSynthOn, setVoiceSynthOn] = useState<boolean>(() => isVoiceSynthEnabled());
  const [v14Fx, setV14Fx] = useState<V14FxConfig>({
    beat_ripple_enabled: true,
    spatial_audio_enabled: true,
    breath_fog_win32: true,
  });
  const [portalStatus, setPortalStatus] = useState<PortalStatus>({
    in_phone: false,
    edge: "right",
    portal_id: "",
    last_latency_ms: 0,
    paired: false,
  });
  const [v15Cfg, setV15Cfg] = useState<V15Config>({
    dwm_mirror_enabled: true,
    dream_capsule_enabled: true,
    close_rescue_enabled: true,
  });
  const [mirrorStatus, setMirrorStatus] = useState<DwmMirrorStatus>({
    active: false,
    source_title: "",
    width: 0,
    height: 0,
    remaining_ms: 0,
    blocked_reason: "",
  });
  const [ambientPalette, setAmbientPalette] = useState<AmbientPaletteInfo>({
    palette: ["#1e293b", "#f59e0b", "#fde68a"],
    source: "night_fallback",
    updated_at: 0,
  });
  const [weeklyOpen, setWeeklyOpen] = useState(false);
  const [weeklyReport, setWeeklyReport] = useState<WeeklyReportData | null>(null);
  const [weeklyLoading, setWeeklyLoading] = useState(false);

  // Sculta 3D 软萌盲盒工坊状态
  const [renderMode, setRenderMode] = useState<PetRenderMode>(() =>
    readLocalPref(STORAGE_KEY_RENDER_MODE, ["3d", "2.5d"], "3d")
  );
  const [tier3d, setTier3d] = useState<QualityTier>(() =>
    readLocalPref(STORAGE_KEY_3D_TIER, ["eco", "balanced", "ultra"], "balanced")
  );
  const [companion3d, setCompanion3d] = useState<CompanionLightId>(() =>
    readLocalPref(STORAGE_KEY_3D_COMPANION, ["star", "cloud", "none"], "star")
  );
  const [scultaCli, setScultaCli] = useState<ScultaCliInfo | null>(null);
  const [scultaProps, setScultaProps] = useState<ScultaPropEntry[]>([]);
  const [scultaRefreshing, setScultaRefreshing] = useState(false);

  // Tab 2: 记忆档案馆
  const [soulAxis, setSoulAxis] = useState<SoulAxisState | null>(null);
  const [storyArc, setStoryArc] = useState<StoryArcStatus | null>(null);
  const [storySeeds, setStorySeeds] = useState<string[]>([]);
  const [newSeedText, setNewSeedText] = useState("");
  const [rituals, setRituals] = useState<PassphraseRitual[]>([]);
  const [newRitualPhrase, setNewRitualPhrase] = useState("");
  const [newRitualEffect, setNewRitualEffect] = useState<
    "break_cold_war" | "safe_harbor" | "recall_pinned"
  >("break_cold_war");
  const [memQuery, setMemQuery] = useState("");
  const [memKind, setMemKind] = useState("all");
  const [memPinnedOnly, setMemPinnedOnly] = useState(false);
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [memTotal, setMemTotal] = useState({ total: 0, pinned: 0 });
  const [newMemText, setNewMemText] = useState("");
  const [newMemKind, setNewMemKind] = useState("preference");
  const [newMemPinned, setNewMemPinned] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");
  const editingIdRef = useRef<number | null>(null);
  editingIdRef.current = editingId;

  // Tab 3: 大脑与扩展包
  const [brain, setBrain] = useState<BrainConfig>({
    mode: "embedded",
    lan_url: "http://127.0.0.1:11434/v1",
    lan_model: "qwen3:8b",
    lan_api_key: "",
    api_url: "https://api.deepseek.com/v1",
    api_model: "deepseek-chat",
    api_key: "",
    fallback_to_embedded: true,
  });
  const [testingBrain, setTestingBrain] = useState(false);
  const [testResult, setTestResult] = useState<BrainTestResult | null>(null);
  const [autoSleep, setAutoSleep] = useState(false);

  // Tab 4: 诊断与备份
  const [diag, setDiag] = useState<DiagOverview | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);

  const flash = useCallback((text: string, tone: "ok" | "err" = "ok") => {
    setNotice({ text, tone });
    window.setTimeout(() => {
      setNotice((cur) => (cur?.text === text ? null : cur));
    }, 3400);
  }, []);

  const refreshScultaStatus = useCallback(async () => {
    if (!isTauri) return;
    setScultaRefreshing(true);
    try {
      const [cliInfo, propList] = await Promise.all([
        call<ScultaCliInfo>("detect_sculta_cli").catch(() => null),
        call<ScultaPropEntry[]>("list_sculta_props").catch(() => []),
      ]);
      if (cliInfo) setScultaCli(cliInfo);
      if (Array.isArray(propList)) setScultaProps(propList);
    } finally {
      setScultaRefreshing(false);
    }
  }, []);

  const refreshCompanion = useCallback(async () => {
    if (!isTauri) return;
    void refreshScultaStatus();
    try {
      const [st, rm, au, ds, ss, am, rs, pd, fxCfg, ptSt, v15Data, mirSt, ambPal] = await Promise.all([
        call<{
          user_nickname: string;
          fourth_wall_enabled: boolean;
          clipboard_peek_enabled: boolean;
          hormones?: { intimacy?: number };
        }>("get_status"),
        call<boolean>("get_roamer_enabled"),
        call<{ enabled: boolean; silent: boolean }>("get_autostart"),
        call<DesktopSettings>("get_desktop_settings"),
        call<{ auto_sleep_llm: boolean }>("get_stage_settings"),
        call<boolean>("get_audio_meter_enabled").catch(() => true),
        call<RoamerStats>("get_roamer_stats").catch(() => ({ ledge_rescues: 0, hideseek_wins: 0 })),
        call<string>("get_pendant").catch(() => "none"),
        call<V14FxConfig>("get_v14_fx_config").catch(() => ({
          beat_ripple_enabled: true,
          spatial_audio_enabled: true,
          breath_fog_win32: true,
        })),
        call<PortalStatus>("get_portal_status").catch(() => ({
          in_phone: false,
          edge: "right",
          portal_id: "",
          last_latency_ms: 0,
          paired: false,
        })),
        call<V15Config>("get_v15_config").catch(() => ({
          dwm_mirror_enabled: true,
          dream_capsule_enabled: true,
          close_rescue_enabled: true,
        })),
        call<DwmMirrorStatus>("get_dwm_mirror_status").catch(() => ({
          active: false,
          source_title: "",
          width: 0,
          height: 0,
          remaining_ms: 0,
          blocked_reason: "",
        })),
        call<AmbientPaletteInfo>("get_ambient_palette").catch(() => ({
          palette: ["#1e293b", "#f59e0b", "#fde68a"] as [string, string, string],
          source: "night_fallback",
          updated_at: 0,
        })),
      ]);
      setNickname(st.user_nickname || "");
      setFourthWall(st.fourth_wall_enabled !== false);
      setClipboardPeek(Boolean(st.clipboard_peek_enabled));
      setIntimacy(Number(st.hormones?.intimacy ?? 0));
      setRoamer(Boolean(rm));
      setAutostart(au);
      setDesktop(ds);
      setAutoSleep(Boolean(ss.auto_sleep_llm));
      setAudioMeterEnabled(Boolean(am));
      setRoamerStats(rs);
      setPendant(
        (PENDANT_LIST.some((item) => item.id === pd) ? pd : "none") as PendantId
      );
      if (fxCfg) {
        setV14Fx(fxCfg);
        setSpatialAudioEnabled(Boolean(fxCfg.spatial_audio_enabled));
      }
      if (ptSt) setPortalStatus(ptSt);
      if (v15Data) setV15Cfg(v15Data);
      if (mirSt) setMirrorStatus(mirSt);
      if (ambPal) setAmbientPalette(ambPal);
    } catch {
      // ignore
    }
  }, [refreshScultaStatus]);

  const refreshMemories = useCallback(async () => {
    if (!isTauri) return;
    try {
      const [list, ov, axis, arc, rit, seeds] = await Promise.all([
        call<MemoryRecord[]>("list_memories_archive", {
          query: memQuery,
          kind: memKind,
          pinnedOnly: memPinnedOnly,
          limit: 200,
        }),
        call<DiagOverview>("get_diag_overview"),
        call<SoulAxisState>("get_soul_axis").catch(() => null),
        call<StoryArcStatus>("get_story_arc_status").catch(() => null),
        call<PassphraseRitual[]>("list_passphrase_rituals").catch(() => []),
        call<string[]>("list_story_seeds").catch(() => []),
      ]);
      setMemories(list);
      setMemTotal({ total: ov.total_memories, pinned: ov.pinned_memories });
      if (axis) setSoulAxis(axis);
      if (arc) setStoryArc(arc);
      setRituals(rit);
      setStorySeeds(seeds);
    } catch (e) {
      flash(String(e), "err");
    }
  }, [memQuery, memKind, memPinnedOnly, flash]);

  const refreshBrain = useCallback(async () => {
    if (!isTauri) return;
    try {
      const [bc, ov] = await Promise.all([
        call<BrainConfig>("get_brain_config"),
        call<DiagOverview>("get_diag_overview"),
      ]);
      setBrain(bc);
      setDiag(ov);
    } catch {
      // ignore
    }
  }, [refreshScultaStatus]);

  const refreshDiag = useCallback(async () => {
    if (!isTauri) return;
    try {
      const ov = await call<DiagOverview>("get_diag_overview");
      setDiag(ov);
      setMemTotal({ total: ov.total_memories, pinned: ov.pinned_memories });
    } catch {
      // ignore
    }
  }, [refreshScultaStatus]);

  useTauriEvents(
    {
      "studio-switch-tab": (ev) => {
        const t = ev.payload as string;
        if (t === "companion" || t === "memories" || t === "brain" || t === "diag") setTab(t);
      },
      "desktop-settings-updated": () => {
        void refreshCompanion();
      },
      "roamer-toggled": (ev) => {
        setRoamer(Boolean(ev.payload));
      },
      "nickname-updated": (ev) => {
        setNickname(String(ev.payload ?? ""));
      },
      "engine-status": () => {
        void refreshDiag();
      },
      "pendant-updated": (ev) => {
        const next = String(ev.payload || "none");
        if (PENDANT_LIST.some((item) => item.id === next)) {
          setPendant(next as PendantId);
        }
      },
      "audio-meter-toggled": (ev) => {
        setAudioMeterEnabled(Boolean(ev.payload));
      },
      "portal-transition": (ev) => {
        const p = ev.payload as PortalTransitionPayload | undefined;
        if (!p) return;
        setPortalStatus((prev) => ({
          ...prev,
          in_phone: p.phase === "in_phone" || p.phase === "depart",
          edge: p.edge || prev.edge,
          portal_id: p.portal_id || prev.portal_id,
          last_latency_ms:
            typeof p.latency_ms === "number" && p.latency_ms > 0
              ? p.latency_ms
              : prev.last_latency_ms,
        }));
        if (p.phase === "in_phone" || p.phase === "arrived" || p.phase === "timeout_bonk") {
          void call<PortalStatus>("get_portal_status")
            .then((s) => s && setPortalStatus(s))
            .catch(() => {});
        }
      },
      "dwm-mirror-event": (ev) => {
        const p = ev.payload as DwmMirrorEvent | undefined;
        if (!p) return;
        setMirrorStatus((prev) => ({
          ...prev,
          active: p.phase === "start",
          source_title: p.source_title || prev.source_title,
          width: p.width || prev.width,
          height: p.height || prev.height,
          blocked_reason: p.phase === "blocked" ? p.blocked_reason : "",
        }));
        void call<DwmMirrorStatus>("get_dwm_mirror_status")
          .then((s) => s && setMirrorStatus(s))
          .catch(() => {});
      },
    },
    isTauri
  );

  useEffect(() => {
    void refreshCompanion();
    void refreshBrain();
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY_RENDER_MODE && (e.newValue === "3d" || e.newValue === "2.5d")) {
        setRenderMode(e.newValue);
      } else if (
        e.key === STORAGE_KEY_3D_TIER &&
        (e.newValue === "eco" || e.newValue === "balanced" || e.newValue === "ultra")
      ) {
        setTier3d(e.newValue);
      } else if (
        e.key === STORAGE_KEY_3D_COMPANION &&
        (e.newValue === "star" || e.newValue === "cloud" || e.newValue === "none")
      ) {
        setCompanion3d(e.newValue);
      }
    };
    window.addEventListener("storage", onStorage);
    if (!isTauri) {
      return () => window.removeEventListener("storage", onStorage);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && editingIdRef.current === null) {
        void call("close_studio_window").catch(() => window.close());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("keydown", onKey);
    };
  }, [refreshCompanion, refreshBrain]);

  useEffect(() => {
    if (tab === "memories") void refreshMemories();
    if (tab === "brain") void refreshBrain();
    if (tab === "diag") void refreshDiag();
  }, [tab, refreshMemories, refreshBrain, refreshDiag]);

  const closeStudio = () => {
    if (isTauri) void call("close_studio_window").catch(() => window.close());
    else window.close();
  };

  const updateDesktop = async (patch: {
    prankLevel?: PrankLevel;
    accentSyncEnabled?: boolean;
    snapEnabled?: boolean;
  }) => {
    try {
      const next = await call<DesktopSettings>("update_desktop_settings", patch);
      setDesktop(next);
    } catch (e) {
      flash(String(e), "err");
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemText.trim()) return;
    try {
      await call("add_manual_memory", {
        kind: newMemKind,
        content: newMemText.trim(),
        pinned: newMemPinned,
      });
      setNewMemText("");
      setNewMemPinned(false);
      flash("已刻进长期记忆档案（立即生效）");
      void refreshMemories();
    } catch (err) {
      flash(String(err), "err");
    }
  };

  const handleSaveBrain = async () => {
    try {
      const saved = await call<BrainConfig>("save_brain_config", { config: brain });
      setBrain(saved);
      flash("大脑配置已保存并立即生效");
      void refreshDiag();
    } catch (err) {
      flash(String(err), "err");
    }
  };

  const handleTestBrain = async () => {
    const isLan = brain.mode === "lan";
    const baseUrl = isLan ? brain.lan_url : brain.api_url;
    const apiKey = isLan ? brain.lan_api_key : brain.api_key;
    const model = isLan ? brain.lan_model : brain.api_model;
    if (!baseUrl.trim()) {
      flash("请先填写接口地址", "err");
      return;
    }
    setTestingBrain(true);
    setTestResult(null);
    try {
      const res = await call<BrainTestResult>("test_brain_connection", {
        baseUrl,
        apiKey,
        model,
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, latency_ms: 0, detail: String(err) });
    } finally {
      setTestingBrain(false);
    }
  };

  const handleExportMemories = async () => {
    try {
      const jsonStr = await call<string>("export_memories_json");
      const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `liubendou-memories-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      flash("已导出全部记忆 JSON 文件");
    } catch (err) {
      flash(String(err), "err");
    }
  };

  const handleCopyDiag = async () => {
    if (!diag) return;
    const report = [
      `Liubendou v${diag.app_version} (${diag.channel})`,
      `RAM: ${diag.total_ram_mb} MB (low_ram=${diag.low_ram})`,
      `Brain: ${diag.brain_label} | Engine: ${diag.engine.state} / ${diag.engine.backend} (${diag.engine.detail})`,
      `Messages: ${diag.total_messages} | Memories: ${diag.total_memories} (pinned ${diag.pinned_memories})`,
      `mtmd.dll: ${diag.mtmd_present} | Windows: ${diag.open_windows.join(", ")}`,
      `DB: ${diag.db_path}`,
      "--- Logs ---",
      ...diag.logs.map((l) => `[${l.ts}] [${l.level}] [${l.module}] ${l.message}`),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(report);
      setCopiedDiag(true);
      flash("排错报告已复制到剪贴板（已自动脱敏 Key）");
      window.setTimeout(() => setCopiedDiag(false), 2000);
    } catch {
      flash("复制失败，请手动选中下方日志", "err");
    }
  };

  const navItems: Array<{ id: StudioTab; label: string; icon: React.ReactNode; sub: string }> = [
    { id: "companion", label: "陪伴与桌面", icon: <SlidersHorizontal className="h-4 w-4" />, sub: "恶作剧 · 灵动岛 · 自启" },
    { id: "memories", label: "记忆档案馆", icon: <BookHeart className="h-4 w-4" />, sub: `${memTotal.total} 条 · FTS5 全量` },
    { id: "brain", label: "大脑与扩展", icon: <Brain className="h-4 w-4" />, sub: "4B · 5070 · API · 视觉" },
    { id: "diag", label: "诊断与备份", icon: <Activity className="h-4 w-4" />, sub: "日志 · 快照 · 更新" },
  ];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0a0811] text-zinc-100 select-none">
      {/* 顶部可拖动栏 */}
      <header
        data-tauri-drag-region
        className="flex h-11 shrink-0 items-center justify-between border-b border-white/[0.07] bg-[#100c1a]/95 px-4"
      >
        <div data-tauri-drag-region className="flex items-center gap-2.5">
          <img
            src="./pets/maltese/tsundere.webp"
            alt="六本豆"
            className="h-6 w-6 rounded-full border border-amber-200/35 bg-[#1d1228] object-contain"
          />
          <span className="font-serif text-[13px] font-semibold tracking-wider text-amber-50">
            六本豆 · 控制中心与记忆档案
          </span>
          <span className="rounded-full border border-rose-400/30 bg-rose-500/12 px-2 py-0.5 text-[9.5px] text-rose-200">
            关闭即销毁 · 0 MB 驻留
          </span>
        </div>
        <button
          onClick={closeStudio}
          className="cursor-pointer rounded-lg p-1.5 text-zinc-400 transition hover:bg-rose-500/20 hover:text-white"
          title="关闭窗口 (Esc)"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* 浮动轻提示 */}
      {notice && (
        <div
          className={`fixed top-14 right-5 z-50 rounded-xl border px-3.5 py-2 text-[12px] shadow-2xl backdrop-blur-xl ${
            notice.tone === "err"
              ? "border-rose-500/60 bg-rose-950/90 text-rose-100"
              : "border-amber-300/45 bg-[#1b1224]/95 text-amber-100"
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* 左侧导航 */}
        <aside className="flex w-52 shrink-0 flex-col justify-between border-r border-white/[0.06] bg-[#0e0a16] p-3">
          <nav className="space-y-1.5">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-rose-400/40 bg-gradient-to-r from-rose-500/20 to-amber-400/10 text-rose-50 shadow-inner"
                      : "border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                  }`}
                >
                  <span className={active ? "text-amber-200" : "text-zinc-500"}>{item.icon}</span>
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-medium">{item.label}</div>
                    <div className="truncate text-[9.5px] text-zinc-500">{item.sub}</div>
                  </div>
                </button>
              );
            })}
          </nav>

          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-[10px] leading-relaxed text-zinc-400">
            <div className="font-medium text-amber-100/90">
              v{diag?.app_version || "0.11.0"} · {diag?.brain_label || "内置 4B"}
            </div>
            <div className="mt-0.5 text-zinc-500">
              {diag ? `${Math.round(diag.total_ram_mb / 1024)} GB RAM · ${diag.total_messages} 句` : "正在读取状态…"}
            </div>
          </div>
        </aside>

        {/* 右侧主内容区 */}
        <main className="lbd-scroll min-w-0 flex-1 overflow-y-auto p-5">
          {/* === TAB 1: 陪伴与桌面 === */}
          {tab === "companion" && (
            <div className="mx-auto max-w-2xl space-y-4">
              <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                <h2 className="text-[13px] font-semibold text-amber-100">专属称呼</h2>
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    maxLength={12}
                    placeholder="他应该怎么叫你？（留空用默认称呼）"
                    className="flex-1 rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-[12.5px] text-white outline-none focus:border-rose-400/50"
                  />
                  <button
                    onClick={async () => {
                      try {
                        await call("set_user_nickname", { nickname });
                        flash("已保存专属称呼");
                      } catch (e) {
                        flash(String(e), "err");
                      }
                    }}
                    className="cursor-pointer rounded-xl bg-rose-500/80 px-4 py-1.5 text-[12px] font-medium text-white hover:bg-rose-500"
                  >
                    保存
                  </button>
                </div>
              </section>

              <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-semibold text-amber-100">桌面联动与开关</h2>
                  <span className="text-[10.5px] text-zinc-500">全屏游戏/视频自动暂停</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                  {[
                    {
                      label: "桌面活体巡逻小狗",
                      on: roamer,
                      click: async () => {
                        try {
                          const next = !roamer;
                          await call("set_roamer_enabled", { enabled: next });
                          setRoamer(next);
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      },
                    },
                    {
                      label: "顶部黑曜灵动岛",
                      on: desktop.island_enabled,
                      click: async () => {
                        try {
                          const on = await call<boolean>("set_dynamic_island", { enabled: !desktop.island_enabled });
                          setDesktop((p) => ({ ...p, island_enabled: on }));
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      },
                    },
                    {
                      label: "暗夜阁楼动态壁纸",
                      on: desktop.room_wallpaper_enabled,
                      click: async () => {
                        try {
                          const on = await call<boolean>("set_room_wallpaper", { enabled: !desktop.room_wallpaper_enabled });
                          setDesktop((p) => ({ ...p, room_wallpaper_enabled: on }));
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      },
                    },
                    {
                      label: "Windows 系统主题色同步",
                      on: desktop.accent_sync_enabled,
                      click: () => void updateDesktop({ accentSyncEnabled: !desktop.accent_sync_enabled }),
                    },
                    {
                      label: "主窗口边缘磁吸贴边",
                      on: desktop.snap_enabled,
                      click: () => void updateDesktop({ snapEnabled: !desktop.snap_enabled }),
                    },
                    {
                      label: "边缘偷看与离座便签",
                      on: fourthWall,
                      click: async () => {
                        try {
                          const next = !fourthWall;
                          await call("set_fourth_wall", { enabled: next });
                          setFourthWall(next);
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      },
                    },
                    {
                      label: "剪贴板吃醋（跳过密码）",
                      on: clipboardPeek,
                      click: async () => {
                        try {
                          const next = !clipboardPeek;
                          await call("set_clipboard_peek", { enabled: next });
                          setClipboardPeek(next);
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      },
                    },
                    {
                      label: `开机自启动${autostart.enabled ? (autostart.silent ? "（静默）" : "（弹出）") : ""}`,
                      on: autostart.enabled,
                      click: async () => {
                        try {
                          const next = { enabled: !autostart.enabled, silent: autostart.silent };
                          await call("set_autostart", next);
                          setAutostart(next);
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      },
                    },
                  ].map((item) => (
                    <button
                      key={item.label}
                      onClick={() => void item.click()}
                      className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 transition ${
                        item.on
                          ? "border-rose-400/40 bg-rose-500/14 text-rose-50"
                          : "border-white/[0.07] bg-black/25 text-zinc-400 hover:text-zinc-100"
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      <span
                        className={`ml-2 h-2 w-2 shrink-0 rounded-full ${
                          item.on ? "bg-rose-400 shadow-[0_0_8px_#fb7185]" : "bg-zinc-600"
                        }`}
                      />
                    </button>
                  ))}
                </div>
                {autostart.enabled && (
                  <div className="mt-2 flex items-center gap-2 text-[11px] text-zinc-400">
                    <span>开机行为：</span>
                    <button
                      onClick={async () => {
                        try {
                          const next = { enabled: true, silent: !autostart.silent };
                          await call("set_autostart", next);
                          setAutostart(next);
                          flash(next.silent ? "开机将静默收进系统托盘" : "开机将直接弹出主窗口");
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      }}
                      className="cursor-pointer rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-emerald-100"
                    >
                      切换为{autostart.silent ? "直接弹出" : "静默托盘"}
                    </button>
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-semibold text-amber-100">桌面恶作剧强度与试演</h2>
                  <div className="flex items-center gap-1 rounded-full border border-white/10 bg-black/35 p-0.5 text-[11px]">
                    {(
                      [
                        ["off", "关闭"],
                        ["gentle", "温柔"],
                        ["tsundere", "嘴硬"],
                        ["chaos", "放飞"],
                      ] as Array<[PrankLevel, string]>
                    ).map(([lvl, lbl]) => (
                      <button
                        key={lvl}
                        onClick={() => void updateDesktop({ prankLevel: lvl })}
                        className={`cursor-pointer rounded-full px-2.5 py-0.5 transition ${
                          desktop.prank_level === lvl
                            ? lvl === "chaos"
                              ? "bg-rose-500 font-semibold text-white"
                              : "bg-amber-400/25 font-semibold text-amber-100"
                            : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-[11.5px]">
                  {[
                    { label: "试演边缘偷看", fn: () => call("trigger_peek_now") },
                    { label: "试演离座便签", fn: () => call("trigger_note_now") },
                    { label: "试演离家出走", fn: () => call("trigger_roamer_runaway") },
                    { label: "试演假醋意弹窗", fn: () => call("trigger_prank_now", { kind: "fake_alert" }) },
                    { label: "丢颗红毛线球", fn: () => call("throw_roamer_yarn") },
                    {
                      label: "绯红丝带",
                      fn: () => call("trigger_layered_fx", { kind: "ribbon_tether", durationMs: 8000 }),
                    },
                    {
                      label: "桌面弹珠",
                      fn: () => call("trigger_layered_fx", { kind: "desktop_ball", durationMs: 9000 }),
                    },
                    { label: "贴屏哈雾写字", fn: () => call("trigger_prank_now", { kind: "fog_wipe" }) },
                    { label: "暗红肉垫盖章", fn: () => call("trigger_prank_now", { kind: "paw_stamp" }) },
                    { label: "合法摸鱼许可证", fn: () => call("trigger_prank_now", { kind: "meme_fish" }) },
                    ...(desktop.prank_level === "chaos"
                      ? [{ label: "轻拽指针（一动即松）", fn: () => call("trigger_cursor_tug") }]
                      : []),
                  ].map((b) => (
                    <button
                      key={b.label}
                      onClick={() => void b.fn().catch((e) => flash(String(e), "err"))}
                      className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-rose-100 transition hover:border-rose-400/45 hover:bg-rose-500/18"
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
                <p className="mt-2.5 text-[10.5px] text-zinc-500">
                  全局快捷键：<code className="text-amber-200">Ctrl+Shift+D</code> 唤醒/收起主窗 ·{" "}
                  <code className="text-amber-200">Ctrl+Shift+H</code> 老板键一键隐身/恢复 ·{" "}
                  <code className="text-amber-200">Esc</code> 关闭任意浮窗
                </p>
              </section>

              <section className="rounded-2xl border border-rose-400/25 bg-gradient-to-br from-rose-500/[0.06] via-white/[0.025] to-amber-400/[0.04] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[13px] font-semibold text-amber-100">
                      v0.14《破壁与呼吸》实验室
                    </h2>
                    <p className="text-[10.5px] text-zinc-400">
                      声波玻璃涟漪 · 3D 桌面空间声场 · 纯 Win32 哈气雾面 · 手机破壁双向穿屏
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10.5px]">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 tabular-nums ${
                        portalStatus.in_phone
                          ? "border-amber-300/50 bg-amber-500/18 text-amber-100"
                          : portalStatus.paired
                            ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-100"
                            : "border-white/10 bg-white/[0.04] text-zinc-400"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          portalStatus.in_phone
                            ? "animate-pulse bg-amber-300"
                            : portalStatus.paired
                              ? "bg-emerald-400"
                              : "bg-zinc-500"
                        }`}
                      />
                      {portalStatus.in_phone
                        ? "小狗在手机里"
                        : portalStatus.paired
                          ? "传呼机已配对"
                          : "传呼机未配对"}
                      {portalStatus.last_latency_ms > 0
                        ? ` · ${Math.round(portalStatus.last_latency_ms)} ms`
                        : ""}
                    </span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-[11.5px]">
                  {(
                    [
                      { key: "beat_ripple_enabled", label: "声波玻璃涟漪" },
                      { key: "spatial_audio_enabled", label: "3D 桌面空间声场" },
                      { key: "breath_fog_win32", label: "纯 Win32 哈气雾面" },
                    ] as const
                  ).map((item) => {
                    const on = Boolean(v14Fx[item.key]);
                    return (
                      <button
                        key={item.key}
                        onClick={async () => {
                          const prev = v14Fx;
                          const next: V14FxConfig = { ...prev, [item.key]: !on };
                          setV14Fx(next);
                          if (item.key === "spatial_audio_enabled") {
                            setSpatialAudioEnabled(next.spatial_audio_enabled);
                          }
                          try {
                            const saved = await call<V14FxConfig>("set_v14_fx_config", {
                              beatRippleEnabled: next.beat_ripple_enabled,
                              spatialAudioEnabled: next.spatial_audio_enabled,
                              breathFogWin32: next.breath_fog_win32,
                            });
                            if (saved) {
                              setV14Fx(saved);
                              setSpatialAudioEnabled(Boolean(saved.spatial_audio_enabled));
                            }
                            flash(`${item.label}已${next[item.key] ? "开启" : "关闭"}`);
                          } catch (e) {
                            setV14Fx(prev);
                            if (item.key === "spatial_audio_enabled") {
                              setSpatialAudioEnabled(prev.spatial_audio_enabled);
                            }
                            flash(String(e), "err");
                          }
                        }}
                        className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 transition ${
                          on
                            ? "border-rose-400/45 bg-rose-500/16 text-rose-50"
                            : "border-white/[0.08] bg-black/25 text-zinc-400 hover:text-zinc-100"
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span
                          className={`ml-2 h-2 w-2 shrink-0 rounded-full ${
                            on ? "bg-rose-400 shadow-[0_0_8px_#fb7185]" : "bg-zinc-600"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 flex flex-wrap gap-2 text-[11.5px]">
                  {[
                    {
                      label: "呼气起雾",
                      fn: () =>
                        call("trigger_breath_fog", { text: "还不理我…", durationMs: 11000 }),
                    },
                    {
                      label: "红线牵引",
                      fn: () =>
                        call("trigger_layered_fx", {
                          kind: "cursor_elastic_leash",
                          durationMs: 9000,
                        }),
                    },
                    {
                      label: "声波涟漪",
                      fn: () =>
                        call("trigger_layered_fx", {
                          kind: "beat_glass_ripple",
                          durationMs: 2200,
                        }),
                    },
                    {
                      label: "破壁钻进手机",
                      fn: () =>
                        call("trigger_portal_jump", {
                          edge: "right",
                          yRatio: 0.48,
                          note: "从电脑钻过来啦！",
                        }),
                    },
                  ].map((b) => (
                    <button
                      key={b.label}
                      onClick={() => void b.fn().catch((e) => flash(String(e), "err"))}
                      className={`cursor-pointer rounded-xl border px-3.5 py-1.5 font-medium transition ${
                        b.label === "破壁钻进手机"
                          ? "border-amber-300/50 bg-gradient-to-r from-rose-500/30 to-amber-400/20 text-amber-50 hover:from-rose-500/45 hover:to-amber-400/30"
                          : "border-white/12 bg-white/[0.05] text-rose-100 hover:border-rose-400/45 hover:bg-rose-500/18"
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-amber-300/25 bg-gradient-to-br from-amber-400/[0.05] via-white/[0.025] to-indigo-500/[0.05] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[13px] font-semibold text-amber-100">
                      v0.15《活镜与撕页》实验室
                    </h2>
                    <p className="text-[10.5px] text-zinc-400">
                      爪间活镜 DWM 零拷贝缩略图 · 凌晨三点手撕时光便签 · 关窗未保存小救星
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10.5px]">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 ${
                        mirrorStatus.active
                          ? "border-amber-300/55 bg-amber-500/18 text-amber-100"
                          : mirrorStatus.blocked_reason
                            ? "border-rose-400/45 bg-rose-500/14 text-rose-100"
                            : "border-white/10 bg-white/[0.04] text-zinc-400"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          mirrorStatus.active
                            ? "animate-pulse bg-amber-300"
                            : mirrorStatus.blocked_reason
                              ? "bg-rose-400"
                              : "bg-zinc-500"
                        }`}
                      />
                      {mirrorStatus.active
                        ? `活镜投影中${mirrorStatus.source_title ? ` · ${mirrorStatus.source_title.slice(0, 10)}` : ""}`
                        : mirrorStatus.blocked_reason
                          ? "已回避隐私窗"
                          : "活镜待机"}
                    </span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-[11.5px]">
                  {(
                    [
                      { key: "dwm_mirror_enabled", label: "爪间活镜投影" },
                      { key: "dream_capsule_enabled", label: "凌晨时光便签" },
                      { key: "close_rescue_enabled", label: "关窗小救星" },
                    ] as const
                  ).map((item) => {
                    const on = Boolean(v15Cfg[item.key]);
                    return (
                      <button
                        key={item.key}
                        onClick={async () => {
                          const prev = v15Cfg;
                          const next: V15Config = { ...prev, [item.key]: !on };
                          setV15Cfg(next);
                          try {
                            const saved = await call<V15Config>("set_v15_config", {
                              dwmMirrorEnabled: next.dwm_mirror_enabled,
                              dreamCapsuleEnabled: next.dream_capsule_enabled,
                              closeRescueEnabled: next.close_rescue_enabled,
                            });
                            if (saved) setV15Cfg(saved);
                            flash(`${item.label}已${next[item.key] ? "开启" : "关闭"}`);
                          } catch (e) {
                            setV15Cfg(prev);
                            flash(String(e), "err");
                          }
                        }}
                        className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 transition ${
                          on
                            ? "border-amber-300/45 bg-amber-400/14 text-amber-50"
                            : "border-white/[0.08] bg-black/25 text-zinc-400 hover:text-zinc-100"
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span
                          className={`ml-2 h-2 w-2 shrink-0 rounded-full ${
                            on ? "bg-amber-300 shadow-[0_0_8px_#fcd34d]" : "bg-zinc-600"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* 昨夜 3 色余温色卡 */}
                <div className="mt-3 flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2 text-[10.5px]">
                  <div className="flex items-center gap-2 text-zinc-300">
                    <span>昨夜 3 色余温</span>
                    <div className="flex items-center gap-1.5">
                      {ambientPalette.palette.map((hex, i) => (
                        <span
                          key={`${hex}-${i}`}
                          title={hex}
                          className="h-3.5 w-3.5 rounded-full border border-white/25 shadow-inner"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-amber-100/85">
                    {ambientPalette.source === "vision_rgb"
                      ? "视觉色温"
                      : ambientPalette.source === "dwm_accent"
                        ? "系统强调色"
                        : "深夜星夜"}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 text-[11.5px]">
                  <button
                    onClick={() =>
                      void call<DwmMirrorStatus>("trigger_dwm_mirror", {
                        durationMs: 12000,
                        cropCorner: "auto",
                      })
                        .then((s) => s && setMirrorStatus(s))
                        .catch((e) => flash(String(e), "err"))
                    }
                    className="cursor-pointer rounded-xl border border-amber-300/45 bg-amber-400/18 px-3 py-1.5 font-medium text-amber-50 transition hover:bg-amber-400/30"
                  >
                    爪间活镜 · 抓身后窗口
                  </button>
                  <button
                    onClick={() =>
                      void call<DwmMirrorStatus>("stop_dwm_mirror")
                        .then((s) => s && setMirrorStatus(s))
                        .catch((e) => flash(String(e), "err"))
                    }
                    className={`cursor-pointer rounded-xl border px-3 py-1.5 font-medium transition ${
                      mirrorStatus.active
                        ? "border-rose-400/60 bg-rose-500/25 text-rose-50 hover:bg-rose-500/38"
                        : "border-white/10 bg-white/[0.04] text-zinc-400 hover:text-zinc-100"
                    }`}
                  >
                    收回活镜
                  </button>
                  <button
                    onClick={() =>
                      void call("trigger_dream_capsule", { forceDemo: true }).catch((e) =>
                        flash(String(e), "err")
                      )
                    }
                    className="cursor-pointer rounded-xl border border-white/12 bg-white/[0.05] px-3 py-1.5 font-medium text-rose-100 transition hover:border-rose-400/45 hover:bg-rose-500/18"
                  >
                    试撕凌晨三点时光便签
                  </button>
                  <button
                    onClick={() =>
                      void call("trigger_close_rescue_demo").catch((e) =>
                        flash(String(e), "err")
                      )
                    }
                    className="cursor-pointer rounded-xl border border-white/12 bg-white/[0.05] px-3 py-1.5 font-medium text-amber-100 transition hover:border-amber-300/45 hover:bg-amber-400/18"
                  >
                    关窗小救星举牌（Ctrl+S）
                  </button>
                </div>
              </section>

              <section className="space-y-3 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[12.5px] font-semibold text-amber-100">
                      声波律动 · 捉迷藏 · 项圈挂件
                    </div>
                    <p className="text-[10.5px] text-zinc-500">
                      WASAPI 全域标量电平（不录音、不存音频）· 项圈挂件按亲密度解锁
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-0.5 text-zinc-300 tabular-nums">
                      悬崖救援 {roamerStats.ledge_rescues} · 捉迷藏胜 {roamerStats.hideseek_wins}
                    </span>
                    <button
                      onClick={() => {
                        const next = !voiceSynthOn;
                        setVoiceSynthEnabled(next);
                        setVoiceSynthOn(next);
                        flash(next ? "已开启流式拟声语调" : "已关闭流式拟声语调");
                      }}
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[10.5px] transition ${
                        voiceSynthOn
                          ? "border-rose-300/45 bg-rose-500/20 text-rose-100"
                          : "border-white/10 bg-white/[0.03] text-zinc-400"
                      }`}
                    >
                      拟声语调：{voiceSynthOn ? "开" : "关"}
                    </button>
                    <button
                      onClick={async () => {
                        setWeeklyOpen(true);
                        setWeeklyLoading(true);
                        try {
                          const data = await call<WeeklyReportData>("get_weekly_report");
                          setWeeklyReport(data);
                        } catch (e) {
                          flash(String(e), "err");
                        } finally {
                          setWeeklyLoading(false);
                        }
                      }}
                      className="cursor-pointer rounded-full border border-amber-300/40 bg-amber-400/15 px-2.5 py-0.5 text-[10.5px] text-amber-100 hover:bg-amber-400/25"
                    >
                      每周罪证周报
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          const next = !audioMeterEnabled;
                          const res = await call<boolean>("set_audio_meter_enabled", { enabled: next });
                          setAudioMeterEnabled(Boolean(res));
                          flash(res ? "已开启 WASAPI 全域律动" : "已关闭全域律动");
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      }}
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 transition ${
                        audioMeterEnabled
                          ? "border-emerald-400/45 bg-emerald-500/20 text-emerald-100"
                          : "border-white/10 bg-white/[0.04] text-zinc-400"
                      }`}
                    >
                      律动：{audioMeterEnabled ? "开" : "关"}
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          const msg = await call<string>("start_hide_and_seek");
                          flash(msg || "他躲到窗口后面去了，快找出来！");
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      }}
                      className="cursor-pointer rounded-full border border-rose-400/40 bg-rose-500/18 px-2.5 py-0.5 text-rose-100 hover:bg-rose-500/30"
                    >
                      发起捉迷藏
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 text-[11px]">
                  {PENDANT_LIST.map((item) => {
                    const unlocked = intimacy >= item.unlockIntimacy;
                    const active = pendant === item.id;
                    return (
                      <button
                        key={item.id}
                        disabled={!unlocked}
                        onClick={async () => {
                          try {
                            const saved = await call<string>("set_pendant", { pendantId: item.id });
                            setPendant(saved as PendantId);
                            flash(`已换上项圈挂件：${item.name}`);
                          } catch (e) {
                            flash(String(e), "err");
                          }
                        }}
                        className={`flex flex-col items-start rounded-xl border p-2 text-left transition ${
                          active
                            ? "border-amber-300/60 bg-amber-400/15 text-amber-50"
                            : unlocked
                              ? "cursor-pointer border-white/10 bg-white/[0.03] text-zinc-200 hover:border-rose-400/40 hover:bg-rose-500/10"
                              : "cursor-not-allowed border-white/[0.05] bg-white/[0.015] text-zinc-500 opacity-65"
                        }`}
                        title={unlocked ? item.desc : `需要亲密度 ${item.unlockIntimacy} 解锁（当前 ${Math.floor(intimacy)}）`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="text-[14px] leading-none">{item.icon}</span>
                          {!unlocked && (
                            <span className="text-[9px] text-amber-200/70">
                              亲密 {item.unlockIntimacy}
                            </span>
                          )}
                        </div>
                        <span className="mt-1.5 font-medium">{item.name}</span>
                        <span className="mt-0.5 text-[9.5px] leading-tight text-zinc-400">
                          {item.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="space-y-3 rounded-2xl border border-amber-300/20 bg-gradient-to-br from-amber-400/[0.05] via-white/[0.025] to-rose-500/[0.04] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[13px] font-semibold text-amber-100">
                      🧸 Sculta 3D 软萌盲盒工坊
                    </h2>
                    <p className="text-[10.5px] text-zinc-400">
                      按需异步加载 Three.js + AgX 透明窗柔焦 Bloom · 变更即时同步至主窗口
                    </p>
                  </div>
                  <div className="flex items-center gap-1 rounded-full border border-white/10 bg-black/35 p-0.5 text-[11px]">
                    {(
                      [
                        ["3d", "✨ 3D 软萌盲盒"],
                        ["2.5d", "2.5D 立绘"],
                      ] as Array<[PetRenderMode, string]>
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        onClick={() => {
                          setRenderMode(m);
                          writeLocalPref(STORAGE_KEY_RENDER_MODE, m);
                          flash(m === "3d" ? "已切换为 3D 软萌盲盒模式" : "已切换为 2.5D 纸片立绘模式");
                        }}
                        className={`cursor-pointer rounded-full px-2.5 py-0.5 transition ${
                          renderMode === m
                            ? "bg-amber-400/25 font-semibold text-amber-100"
                            : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
                    <div className="mb-2 text-[11px] font-medium text-zinc-300">
                      画质与显存预算档位（8 GB 显卡友好）
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                      {(
                        [
                          { id: "eco", label: "Eco 省电", sub: "55 MB · 20fps" },
                          { id: "balanced", label: "Balanced 均衡", sub: "120 MB · 30fps" },
                          { id: "ultra", label: "Ultra 电影", sub: "210 MB · 60fps" },
                        ] as Array<{ id: QualityTier; label: string; sub: string }>
                      ).map((t) => (
                        <button
                          key={t.id}
                          onClick={() => {
                            setTier3d(t.id);
                            writeLocalPref(STORAGE_KEY_3D_TIER, t.id);
                            flash(`3D 画质档位已设为 ${t.label}`);
                          }}
                          className={`cursor-pointer rounded-xl border px-2 py-1.5 text-center transition ${
                            tier3d === t.id
                              ? "border-amber-300/55 bg-amber-400/18 text-amber-50"
                              : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-rose-400/40 hover:text-zinc-100"
                          }`}
                        >
                          <div className="font-medium leading-tight">{t.label}</div>
                          <div className="mt-0.5 text-[9.5px] opacity-75">{t.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
                    <div className="mb-2 text-[11px] font-medium text-zinc-300">伴生夜灯</div>
                    <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                      {(
                        [
                          { id: "star", label: "⭐ 胖星星", sub: "暖黄浮游" },
                          { id: "cloud", label: "☁️ 小云朵", sub: "柔光绕行" },
                          { id: "none", label: "○ 关闭", sub: "极简净空" },
                        ] as Array<{ id: CompanionLightId; label: string; sub: string }>
                      ).map((c) => (
                        <button
                          key={c.id}
                          onClick={() => {
                            setCompanion3d(c.id);
                            writeLocalPref(STORAGE_KEY_3D_COMPANION, c.id);
                            flash(`伴生夜灯已切换为：${c.label}`);
                          }}
                          className={`cursor-pointer rounded-xl border px-2 py-1.5 text-center transition ${
                            companion3d === c.id
                              ? "border-rose-400/50 bg-rose-500/18 text-rose-50"
                              : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-amber-300/40 hover:text-zinc-100"
                          }`}
                        >
                          <div className="font-medium leading-tight">{c.label}</div>
                          <div className="mt-0.5 text-[9.5px] opacity-75">{c.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-zinc-300">Sculta CLI 与自定义道具</span>
                      <span
                        title={scultaCli?.sculta_path ?? "可选安装 sculta / sculta-mcp 到 PATH 或 ~/.local/bin"}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] ${
                          scultaCli?.available
                            ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-100"
                            : "border-white/10 bg-white/[0.04] text-zinc-400"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            scultaCli?.available ? "bg-emerald-400" : "bg-zinc-500"
                          }`}
                        />
                        {!isTauri
                          ? "仅桌面端检测"
                          : scultaCli?.available
                            ? `已检测到 ${scultaCli.version || "sculta"}`
                            : "未检测到 Sculta CLI（可选）"}
                      </span>
                      {scultaCli?.mcp_path && (
                        <span className="rounded-full border border-sky-400/35 bg-sky-500/12 px-2 py-0.5 text-[10px] text-sky-100">
                          sculta-mcp 就绪
                        </span>
                      )}
                    </div>
                    {isTauri && (
                      <button
                        onClick={() => void refreshScultaStatus()}
                        disabled={scultaRefreshing}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-300 hover:border-amber-300/40 hover:text-amber-100 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${scultaRefreshing ? "animate-spin" : ""}`} />
                        重新检测
                      </button>
                    )}
                  </div>

                  {scultaProps.length > 0 ? (
                    <div className="mt-2.5 space-y-1">
                      {scultaProps.map((prop) => (
                        <div
                          key={prop.file_name}
                          className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.025] px-2.5 py-1.5 text-[10.5px]"
                        >
                          <span className="truncate font-mono text-amber-100/90">{prop.file_name}</span>
                          <span className="ml-2 shrink-0 tabular-nums text-zinc-400">
                            {(prop.size_bytes / 1024).toFixed(1)} KB
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-[10px] leading-relaxed text-zinc-500">
                      内置 12 套 Sculta 水密预设已就绪。若需热加载自制道具，可将 <code className="text-zinc-300">.glb</code> 文件（≤ 15 MB）放入应用数据目录的 <code className="text-zinc-300">sculta_props/</code>，或通过 <code className="text-zinc-300">scripts/sculta_bridge.py</code> 编译。
                    </p>
                  )}
                </div>
              </section>

              <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 text-[11.5px]">
                <span className="text-zinc-400">防冲动守护与冷静期</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      try {
                        await call("extend_lock", { hours: 168 });
                        flash("已续签 7 天防冲动冷静承诺锁");
                      } catch (e) {
                        flash(String(e), "err");
                      }
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-300/35 bg-amber-400/12 px-3 py-1.5 text-amber-100 hover:bg-amber-400/20"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    续签 7 天锁
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await call("enter_calm_shelter", { hours: 24 });
                        closeStudio();
                      } catch (e) {
                        flash(String(e), "err");
                      }
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-300/35 bg-indigo-500/15 px-3 py-1.5 text-indigo-100 hover:bg-indigo-500/25"
                  >
                    <MoonStar className="h-3.5 w-3.5" />
                    让我静静 24 小时
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* === TAB 2: 记忆档案馆 === */}
          {tab === "memories" && (
            <div className="mx-auto max-w-2xl space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[14px] font-semibold text-amber-100">
                    真·长期记忆档案馆（共 {memTotal.total} 条 · 置顶 {memTotal.pinned} 条）
                  </h2>
                  <p className="text-[11px] text-zinc-500">
                    已升级 SQLite FTS5 中文 2-gram 全量索引 + 艾宾浩斯时间衰减 + 置顶必召回 + 星图 2 跳联想
                  </p>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {/* Soul Axis 双轴演化 */}
                <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3 text-[11px]">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-semibold text-amber-100">Soul Axis 双轴演化</span>
                    <span className="text-[9.5px] text-zinc-500">每日上限 ±6.0</span>
                  </div>
                  {soulAxis ? (
                    <div className="space-y-2">
                      <div>
                        <div className="mb-0.5 flex justify-between text-[10px] text-zinc-300">
                          <span>外壳嘴硬 (Shell)</span>
                          <span className="tabular-nums">
                            {soulAxis.shell.toFixed(1)}
                            {typeof soulAxis.daily_delta_shell === "number" &&
                              soulAxis.daily_delta_shell !== 0 &&
                              ` (${soulAxis.daily_delta_shell > 0 ? "+" : ""}${soulAxis.daily_delta_shell.toFixed(1)})`}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-400"
                            style={{ width: `${Math.max(4, Math.min(100, soulAxis.shell))}%` }}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="mb-0.5 flex justify-between text-[10px] text-zinc-300">
                          <span>偏执粘人 (Obsession)</span>
                          <span className="tabular-nums">
                            {soulAxis.obsession.toFixed(1)}
                            {typeof soulAxis.daily_delta_obsession === "number" &&
                              soulAxis.daily_delta_obsession !== 0 &&
                              ` (${soulAxis.daily_delta_obsession > 0 ? "+" : ""}${soulAxis.daily_delta_obsession.toFixed(1)})`}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-300"
                            style={{ width: `${Math.max(4, Math.min(100, soulAxis.obsession))}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[10.5px] text-zinc-500">尚未读取到人格轴数据</div>
                  )}
                </section>

                {/* 3 幕隔夜暗线进度卡 */}
                <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3 text-[11px]">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-100">3 幕隔夜暗线</span>
                    <button
                      onClick={async () => {
                        try {
                          const next = await call<StoryArcStatus>("trigger_story_arc", {
                            arcId: null,
                          });
                          setStoryArc(next);
                          flash(`已开启暗线：《${next.title}》第 ${next.act} 幕`);
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      }}
                      className="cursor-pointer rounded-full border border-amber-300/35 bg-amber-400/12 px-2 py-0.5 text-[10px] text-amber-100 hover:bg-amber-400/22"
                    >
                      手动体验
                    </button>
                  </div>
                  {storyArc && storyArc.active ? (
                    <div className="space-y-1 text-[10.5px] text-zinc-300">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-rose-100">《{storyArc.title}》</span>
                        <span className="rounded bg-rose-500/20 px-1.5 text-[9.5px] text-rose-200">
                          第 {storyArc.act}/3 幕 {storyArc.branch ? `· ${storyArc.branch}` : ""}
                        </span>
                      </div>
                      {storyArc.latest_line && (
                        <p className="line-clamp-2 text-[10px] text-zinc-400">
                          {storyArc.latest_line}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="text-[10.5px] text-zinc-500">
                      当前休眠中（点击「手动体验」可立刻开启 3 幕暗线）
                    </div>
                  )}
                  {(() => {
                    const mask = storyArc?.ending_mask ?? 0;
                    let lit = 0;
                    for (let i = 0; i < 9; i++) {
                      if ((mask & (1 << i)) !== 0) lit++;
                    }
                    return (
                      <div className="mt-2 border-t border-white/[0.06] pt-2">
                        <div className="mb-1.5 flex items-center justify-between text-[10px]">
                          <span className="text-amber-200/90">恋物档案室 · 结局火漆图鉴</span>
                          <span className="tabular-nums text-zinc-400">{lit}/9 已点亮</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {ARC_ENDING_META.map((arc, ai) =>
                            BRANCH_LABELS.map((bl, bi) => {
                              const unlocked = (mask & (1 << (ai * 3 + bi))) !== 0;
                              return (
                                <span
                                  key={`${arc.id}-${bi}`}
                                  title={`${arc.title} · ${bl}`}
                                  className={`truncate rounded-lg border px-1.5 py-0.5 text-center text-[9.5px] ${
                                    unlocked
                                      ? "border-rose-400/50 bg-rose-500/20 text-rose-100"
                                      : "border-white/[0.06] bg-black/20 text-zinc-500"
                                  }`}
                                >
                                  {unlocked ? "●" : "○"} {arc.title}·{bl}
                                </span>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </section>
              </div>

              {/* 专属梗种子（最多 5 条，驱动 3 幕暗线锚点） */}
              <section className="space-y-2 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-100">专属梗种子（暗线锚点）</span>
                  <span className="text-[9.5px] tabular-nums text-zinc-500">
                    {storySeeds.length}/5 · 优先织入下一幕剧情
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={newSeedText}
                    onChange={(e) => setNewSeedText(e.target.value)}
                    maxLength={24}
                    placeholder="埋一个专属梗（1-24字，如：半夜偷吃草莓干）"
                    className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/25 px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-amber-300/45"
                  />
                  <button
                    disabled={!newSeedText.trim() || storySeeds.length >= 5}
                    onClick={async () => {
                      const seed = newSeedText.trim();
                      if (!seed) return;
                      try {
                        const next = await call<string[]>("save_story_seed", { seed });
                        setStorySeeds(next);
                        setNewSeedText("");
                        flash(`已埋下梗种子「${seed}」`);
                      } catch (e) {
                        flash(String(e), "err");
                      }
                    }}
                    className="cursor-pointer rounded-xl border border-amber-300/40 bg-amber-400/18 px-3 py-1.5 text-[11px] font-medium text-amber-100 hover:bg-amber-400/28 disabled:opacity-40"
                  >
                    添加
                  </button>
                </div>
                {storySeeds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {storySeeds.map((s) => (
                      <span
                        key={s}
                        className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[10.5px] text-rose-100"
                      >
                        <span>{s}</span>
                        <button
                          onClick={async () => {
                            try {
                              const next = await call<string[]>("delete_story_seed", { seed: s });
                              setStorySeeds(next);
                            } catch (e) {
                              flash(String(e), "err");
                            }
                          }}
                          className="cursor-pointer text-zinc-500 hover:text-rose-300"
                          title="删除梗种子"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* 双人暗号零 Token 仪式 */}
              <section className="space-y-2 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-100">双人暗号 · 零 Token 仪式</span>
                  <span className="text-[9.5px] text-zinc-500">15 分钟冷却 · 聊天命中即刻生效</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={newRitualPhrase}
                    onChange={(e) => setNewRitualPhrase(e.target.value)}
                    placeholder="输入暗号（2-24字，如：月亮停电了）"
                    className="min-w-[180px] flex-1 rounded-xl border border-white/10 bg-black/25 px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-amber-300/45"
                  />
                  <select
                    value={newRitualEffect}
                    onChange={(e) =>
                      setNewRitualEffect(
                        e.target.value as "break_cold_war" | "safe_harbor" | "recall_pinned"
                      )
                    }
                    className="rounded-xl border border-white/10 bg-[#1a1322] px-2 py-1.5 text-[11px] text-zinc-200 outline-none"
                  >
                    <option value="break_cold_war">破防消气（解冷战）</option>
                    <option value="safe_harbor">安全港湾（安抚降温）</option>
                    <option value="recall_pinned">召回置顶专属记忆</option>
                  </select>
                  <button
                    onClick={async () => {
                      const phrase = newRitualPhrase.trim();
                      if (!phrase) return;
                      try {
                        const list = await call<PassphraseRitual[]>("save_passphrase_ritual", {
                          phrase,
                          effect: newRitualEffect,
                        });
                        setRituals(list);
                        setNewRitualPhrase("");
                        flash(`已保存暗号「${phrase}」`);
                      } catch (e) {
                        flash(String(e), "err");
                      }
                    }}
                    className="cursor-pointer rounded-xl border border-amber-300/40 bg-amber-400/18 px-3 py-1.5 text-[11px] font-medium text-amber-100 hover:bg-amber-400/28"
                  >
                    保存
                  </button>
                </div>
                {rituals.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {rituals.map((r) => (
                      <span
                        key={r.phrase}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[10.5px] text-zinc-200"
                      >
                        <span className="text-amber-200">「{r.phrase}」</span>
                        <span className="text-[9.5px] text-zinc-400">
                          {r.effect === "break_cold_war"
                            ? "解冷战"
                            : r.effect === "safe_harbor"
                              ? "安全港"
                              : "召置顶"}
                        </span>
                        <button
                          onClick={async () => {
                            try {
                              const list = await call<PassphraseRitual[]>(
                                "delete_passphrase_ritual",
                                { phrase: r.phrase }
                              );
                              setRituals(list);
                            } catch (e) {
                              flash(String(e), "err");
                            }
                          }}
                          className="cursor-pointer text-zinc-500 hover:text-rose-300"
                          title="删除暗号"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </section>

              <form
                onSubmit={(e) => void handleAddMemory(e)}
                className="space-y-2 rounded-2xl border border-rose-400/25 bg-rose-500/[0.05] p-3.5"
              >
                <div className="flex items-center gap-2">
                  <select
                    value={newMemKind}
                    onChange={(e) => setNewMemKind(e.target.value)}
                    className="rounded-xl border border-white/10 bg-[#140e1f] px-2.5 py-1.5 text-[11.5px] text-amber-100 outline-none"
                  >
                    {["preference", "promise", "person", "secret", "manual", "event"].map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <input
                    value={newMemText}
                    onChange={(e) => setNewMemText(e.target.value)}
                    placeholder="亲手写一条让他死死记住的事（例如：我喝奶茶只点三分糖去冰）"
                    className="flex-1 rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-[12px] text-white outline-none focus:border-rose-400/50"
                  />
                  <button
                    type="button"
                    onClick={() => setNewMemPinned((v) => !v)}
                    className={`cursor-pointer rounded-xl border p-2 ${
                      newMemPinned
                        ? "border-amber-300/60 bg-amber-400/20 text-amber-200"
                        : "border-white/10 text-zinc-400"
                    }`}
                    title="置顶（永不遗忘，每次优先召回）"
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="submit"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-rose-500 px-3 py-1.5 text-[12px] font-medium text-white hover:brightness-110"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    记住
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    value={memQuery}
                    onChange={(e) => setMemQuery(e.target.value)}
                    placeholder="搜索他记住的内容…"
                    className="w-full rounded-xl border border-white/10 bg-black/35 py-1.5 pr-3 pl-8 text-[12px] text-white outline-none focus:border-amber-300/45"
                  />
                </div>
                <button
                  onClick={() => setMemPinnedOnly((v) => !v)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] ${
                    memPinnedOnly
                      ? "border-amber-300/55 bg-amber-400/20 text-amber-100"
                      : "border-white/10 text-zinc-400"
                  }`}
                >
                  <Pin className="h-3 w-3" />
                  仅看置顶
                </button>
                <div className="flex flex-wrap gap-1">
                  {["all", "preference", "promise", "milestone", "secret", "manual"].map((k) => (
                    <button
                      key={k}
                      onClick={() => setMemKind(k)}
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[10.5px] ${
                        memKind === k
                          ? "border-rose-400/50 bg-rose-500/20 text-rose-100"
                          : "border-white/10 text-zinc-400 hover:text-white"
                      }`}
                    >
                      {KIND_LABELS[k]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {memories.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/10 py-10 text-center text-[12px] text-zinc-500">
                    还没有匹配的记忆，去跟他多聊两句或在上方亲手写一条吧。
                  </div>
                ) : (
                  memories.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl border p-3 transition ${
                        m.pinned
                          ? "border-amber-300/40 bg-amber-400/[0.06]"
                          : "border-white/[0.07] bg-white/[0.02]"
                      }`}
                    >
                      {editingId === m.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            autoFocus
                            className="flex-1 rounded-lg border border-amber-300/45 bg-black/45 px-2.5 py-1 text-[12px] text-white outline-none"
                          />
                          <button
                            onClick={async () => {
                              try {
                                await call("update_memory", { id: m.id, content: editingText });
                                setEditingId(null);
                                void refreshMemories();
                              } catch (e) {
                                flash(String(e), "err");
                              }
                            }}
                            className="cursor-pointer rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-semibold text-black"
                          >
                            保存
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="cursor-pointer rounded-lg border border-white/10 px-2 py-1 text-[11px] text-zinc-400"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 select-text">
                            <p className="text-[12.5px] leading-relaxed text-zinc-100">{m.content}</p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-zinc-500">
                              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-zinc-300">
                                {KIND_LABELS[m.kind] || m.kind}
                              </span>
                              <span>召回 ×{m.recall_count}</span>
                              <span>{m.created_at.slice(0, 16)}</span>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              onClick={async () => {
                                try {
                                  await call("update_memory", { id: m.id, pinned: !m.pinned });
                                  void refreshMemories();
                                } catch (e) {
                                  flash(String(e), "err");
                                }
                              }}
                              title={m.pinned ? "取消置顶" : "置顶永不遗忘"}
                              className={`cursor-pointer rounded-lg p-1.5 ${
                                m.pinned
                                  ? "bg-amber-400/20 text-amber-200"
                                  : "text-zinc-500 hover:bg-white/10 hover:text-amber-200"
                              }`}
                            >
                              {m.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              onClick={() => {
                                setEditingId(m.id);
                                setEditingText(m.content);
                              }}
                              title="编辑"
                              className="cursor-pointer rounded-lg p-1.5 text-zinc-500 hover:bg-white/10 hover:text-white"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={async () => {
                                try {
                                  await call("delete_memory", { id: m.id });
                                  void refreshMemories();
                                } catch (e) {
                                  flash(String(e), "err");
                                }
                              }}
                              title="让他忘掉这条"
                              className="cursor-pointer rounded-lg p-1.5 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* === TAB 3: 大脑与扩展包 === */}
          {tab === "brain" && (
            <div className="mx-auto max-w-2xl space-y-4">
              <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                <h2 className="text-[13.5px] font-semibold text-amber-100">多脑引擎切换（全支持 SSE 真流式）</h2>
                <div className="mt-3 grid grid-cols-3 gap-2 text-[11.5px]">
                  {(
                    [
                      ["embedded", "内置 4B", "100% 离线 · 开箱即用", <Cpu className="h-4 w-4" />],
                      ["lan", "局域网 / Ollama", "连 5070 主机更聪明", <Wifi className="h-4 w-4" />],
                      ["api", "云端 API", "DeepSeek / Gemini", <Sparkles className="h-4 w-4" />],
                    ] as Array<[BrainMode, string, string, React.ReactNode]>
                  ).map(([mode, title, sub, icon]) => (
                    <button
                      key={mode}
                      onClick={() => {
                        setBrain((p) => ({ ...p, mode }));
                        setTestResult(null);
                      }}
                      className={`flex cursor-pointer flex-col items-start gap-1 rounded-xl border p-3 text-left transition ${
                        brain.mode === mode
                          ? "border-rose-400/55 bg-rose-500/16 text-rose-50"
                          : "border-white/[0.08] bg-black/25 text-zinc-400 hover:text-zinc-100"
                      }`}
                    >
                      <span className={brain.mode === mode ? "text-amber-200" : "text-zinc-500"}>{icon}</span>
                      <div className="font-semibold">{title}</div>
                      <div className="text-[10px] text-zinc-500">{sub}</div>
                    </button>
                  ))}
                </div>

                {brain.mode === "lan" && (
                  <div className="mt-3.5 space-y-2.5 rounded-xl border border-white/[0.07] bg-black/25 p-3 text-[12px]">
                    <div className="flex items-center gap-1.5 text-[10.5px]">
                      <span className="text-zinc-500">快捷填入：</span>
                      <button
                        onClick={() =>
                          setBrain((p) => ({ ...p, lan_url: "http://127.0.0.1:11434/v1", lan_model: "qwen3:8b" }))
                        }
                        className="cursor-pointer rounded border border-white/10 px-2 py-0.5 text-zinc-300 hover:bg-white/10"
                      >
                        本机 Ollama
                      </button>
                      <button
                        onClick={() =>
                          setBrain((p) => ({
                            ...p,
                            lan_url: "http://lan-server.local:8080/v1",
                            lan_model: "local-model",
                          }))
                        }
                        className="cursor-pointer rounded border border-white/10 px-2 py-0.5 text-zinc-300 hover:bg-white/10"
                      >
                        局域网 llama-server
                      </button>
                    </div>
                    <input
                      value={brain.lan_url}
                      onChange={(e) => setBrain((p) => ({ ...p, lan_url: e.target.value }))}
                      placeholder="例如 http://lan-server.local:8080/v1"
                      className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-white outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={brain.lan_model}
                        onChange={(e) => setBrain((p) => ({ ...p, lan_model: e.target.value }))}
                        placeholder="模型名（如 qwen3:8b）"
                        className="rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-white outline-none"
                      />
                      <input
                        type="password"
                        value={brain.lan_api_key}
                        onChange={(e) => setBrain((p) => ({ ...p, lan_api_key: e.target.value }))}
                        placeholder="API Key（可选）"
                        className="rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-white outline-none"
                      />
                    </div>
                  </div>
                )}

                {brain.mode === "api" && (
                  <div className="mt-3.5 space-y-2.5 rounded-xl border border-white/[0.07] bg-black/25 p-3 text-[12px]">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                      <span className="text-zinc-500">一键预设：</span>
                      {API_PRESETS.map((pr) => (
                        <button
                          key={pr.label}
                          onClick={() =>
                            setBrain((p) => ({ ...p, api_url: pr.url, api_model: pr.model }))
                          }
                          className="cursor-pointer rounded border border-white/10 px-2 py-0.5 text-amber-100/90 hover:bg-white/10"
                        >
                          {pr.label}
                        </button>
                      ))}
                    </div>
                    <input
                      value={brain.api_url}
                      onChange={(e) => setBrain((p) => ({ ...p, api_url: e.target.value }))}
                      placeholder="OpenAI 兼容 Base URL"
                      className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-white outline-none"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={brain.api_model}
                        onChange={(e) => setBrain((p) => ({ ...p, api_model: e.target.value }))}
                        placeholder="模型名"
                        className="rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-white outline-none"
                      />
                      <input
                        type="password"
                        value={brain.api_key}
                        onChange={(e) => setBrain((p) => ({ ...p, api_key: e.target.value }))}
                        placeholder="粘贴 API Key（仅存本地）"
                        className="rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-white outline-none"
                      />
                    </div>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={brain.fallback_to_embedded}
                      onChange={(e) =>
                        setBrain((p) => ({ ...p, fallback_to_embedded: e.target.checked }))
                      }
                    />
                    外部大脑失联/出门时自动无缝回退内置 4B
                  </label>
                  <div className="flex items-center gap-2">
                    {brain.mode !== "embedded" && (
                      <button
                        disabled={testingBrain}
                        onClick={() => void handleTestBrain()}
                        className="cursor-pointer rounded-xl border border-cyan-300/35 bg-cyan-500/15 px-3 py-1.5 text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-50"
                      >
                        {testingBrain ? "测速中…" : "测试连接"}
                      </button>
                    )}
                    <button
                      onClick={() => void handleSaveBrain()}
                      className="cursor-pointer rounded-xl bg-rose-500 px-4 py-1.5 font-medium text-white hover:brightness-110"
                    >
                      保存并生效
                    </button>
                  </div>
                </div>
                {testResult && (
                  <div
                    className={`mt-2.5 rounded-xl border px-3 py-2 text-[11.5px] ${
                      testResult.ok
                        ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-100"
                        : "border-rose-400/45 bg-rose-500/10 text-rose-100"
                    }`}
                  >
                    {testResult.detail}
                  </div>
                )}
              </section>

              <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 text-[12px]">
                <div>
                  <div className="font-medium text-amber-100">
                    内置 4B 引擎：{diag?.engine.state.toUpperCase() || "—"}（{diag?.engine.backend || "—"}）
                  </div>
                  <div className="text-[10.5px] text-zinc-500">{diag?.engine.detail || ""}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      try {
                        const next = !autoSleep;
                        await call("set_auto_sleep_llm", { enabled: next });
                        setAutoSleep(next);
                        flash(next ? "已开启 10 分钟不聊自动休眠" : "已关闭自动休眠");
                      } catch (e) {
                        flash(String(e), "err");
                      }
                    }}
                    className={`cursor-pointer rounded-xl border px-3 py-1 text-[11px] ${
                      autoSleep
                        ? "border-violet-400/45 bg-violet-500/20 text-violet-100"
                        : "border-white/10 text-zinc-400"
                    }`}
                  >
                    10 分钟省电休眠:{autoSleep ? "开" : "关"}
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        if (diag?.engine.state === "sleeping") {
                          flash("正在唤醒内置 4B…");
                          await call("wake_llm_now");
                        } else {
                          await call("sleep_llm_now");
                          flash("已让内置 4B 小睡释放显存");
                        }
                        void refreshDiag();
                      } catch (e) {
                        flash(String(e), "err");
                      }
                    }}
                    className="cursor-pointer rounded-xl border border-white/12 bg-white/[0.05] px-3 py-1 text-[11px] text-zinc-100 hover:bg-white/10"
                  >
                    {diag?.engine.state === "sleeping" ? "立刻唤醒" : "立刻小睡"}
                  </button>
                </div>
              </section>

              {/* 可选扩展包预留位（v1.0 视觉 / v1.1 语音） */}
              <section className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                <h2 className="text-[13px] font-semibold text-amber-100">按需可选扩展包（不占 17 MB 安装包）</h2>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-black/25 p-3">
                  <div className="flex items-start gap-2.5">
                    <Eye className="mt-0.5 h-4 w-4 text-sky-300" />
                    <div>
                      <div className="text-[12px] font-medium text-zinc-100">
                        448px 微缩借眼视觉 · Qwen3.5-4B mmproj / 多模态 API
                      </div>
                      <div className="text-[10.5px] text-zinc-500">
                        主窗顶栏点「👁️ 借他看一眼」按需微缩截取 448px 局部（零后台偷拍、零图片入多轮历史）。将{" "}
                        <code className="text-sky-200">*mmproj*.gguf</code> 放入{" "}
                        <code className="text-sky-200">resources/models/</code> 或切 Gemini/Qwen-VL API 即自动开启真视觉。
                        {diag?.mmproj_present
                          ? "（已检测到本地 mmproj 视觉投影权重，真视觉已激活！）"
                          : diag?.mtmd_present
                            ? "（已内置 mtmd.dll 多模态推理支持，当前以 416px 像素微遥测运行）"
                            : "（当前未检测到 mtmd.dll）"}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] text-emerald-200">
                    v0.11 已实装
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-black/25 p-3">
                  <div className="flex items-start gap-2.5">
                    <Mic className="mt-0.5 h-4 w-4 text-pink-300" />
                    <div>
                      <div className="text-[12px] font-medium text-zinc-100">
                        极轻语音包 · Kokoro-82M-zh-ONNX
                      </div>
                      <div className="text-[10.5px] text-zinc-500">
                        约 100–300 MB，纯 CPU 运行不抢 RTX 3050 显存；平时静音，支持气泡点读与里程碑发声。
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-pink-400/35 bg-pink-500/12 px-2.5 py-0.5 text-[10px] text-pink-200">
                    v1.1.0 开放
                  </span>
                </div>
              </section>
            </div>
          )}

          {/* === TAB 4: 诊断与备份 === */}
          {tab === "diag" && (
            <div className="mx-auto max-w-2xl space-y-4">
              <section className="grid grid-cols-3 gap-2 text-[11px]">
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                  <div className="text-zinc-500">版本与通道</div>
                  <div className="mt-1 font-semibold text-amber-100">
                    v{diag?.app_version || "—"} ({diag?.channel || "—"})
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                  <div className="text-zinc-500">物理内存</div>
                  <div className="mt-1 font-semibold text-zinc-100">
                    {diag ? `${diag.total_ram_mb} MB` : "—"} {diag?.low_ram ? "· 省电档" : ""}
                  </div>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                  <div className="text-zinc-500">已创建窗口</div>
                  <div className="mt-1 truncate font-mono text-[10.5px] text-cyan-200">
                    {diag?.open_windows.join(", ") || "—"}
                  </div>
                </div>
              </section>

              <section className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 text-[11.5px]">
                <div className="flex items-center gap-1.5 font-semibold text-amber-100">
                  <HardDrive className="h-3.5 w-3.5" />
                  <span>数据备份与更新</span>
                </div>
                <div className="truncate font-mono text-[10px] text-zinc-500 select-text">
                  数据库：{diag?.db_path || "—"}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={async () => {
                      try {
                        const p = await call<string>("create_manual_snapshot");
                        flash(`已保存快照：${p}`);
                        void refreshDiag();
                      } catch (e) {
                        flash(String(e), "err");
                      }
                    }}
                    className="cursor-pointer rounded-xl border border-amber-300/35 bg-amber-400/14 px-3 py-1.5 text-amber-100 hover:bg-amber-400/24"
                  >
                    创建数据库快照
                  </button>
                  <button
                    onClick={() => void handleExportMemories()}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-3 py-1.5 text-zinc-100 hover:bg-white/10"
                  >
                    <Download className="h-3.5 w-3.5" />
                    导出记忆 JSON
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        const info = await call<{ has_update: boolean; latest_version: string }>("check_update");
                        flash(
                          info.has_update
                            ? `发现新版本 v${info.latest_version}，请回主窗口点击更新！`
                            : `当前已是最新版本 v${info.latest_version}`
                        );
                      } catch (e) {
                        flash(String(e), "err");
                      }
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/14 px-3 py-1.5 text-rose-100 hover:bg-rose-500/24"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    检查更新
                  </button>
                </div>
              </section>

              <section className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[12.5px] font-semibold text-amber-100">
                    实时诊断日志（最近 {diag?.logs.length ?? 0} 条）
                  </h2>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      onClick={() => void refreshDiag()}
                      className="cursor-pointer rounded-lg border border-white/10 px-2 py-1 text-zinc-300 hover:bg-white/10"
                    >
                      刷新
                    </button>
                    <button
                      onClick={() => void handleCopyDiag()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-cyan-100 hover:bg-cyan-500/25"
                    >
                      {copiedDiag ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      复制排错报告
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          await call("clear_diag_logs");
                          void refreshDiag();
                        } catch (e) {
                          flash(String(e), "err");
                        }
                      }}
                      className="cursor-pointer rounded-lg border border-white/10 px-2 py-1 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-200"
                    >
                      清空
                    </button>
                  </div>
                </div>
                <div className="lbd-scroll mt-2.5 h-56 overflow-y-auto rounded-xl border border-white/[0.06] bg-black/55 p-3 font-mono text-[10.5px] leading-relaxed select-text">
                  {(diag?.logs ?? []).length === 0 ? (
                    <div className="text-zinc-600">暂无日志</div>
                  ) : (
                    diag!.logs.map((l, i) => (
                      <div key={i} className="break-all">
                        <span className="text-zinc-600">[{l.ts}]</span>{" "}
                        <span
                          className={
                            l.level === "ERROR"
                              ? "text-rose-400"
                              : l.level === "WARN"
                                ? "text-amber-300"
                                : "text-emerald-300"
                          }
                        >
                          [{l.level}]
                        </span>{" "}
                        <span className="text-cyan-300/80">[{l.module}]</span>{" "}
                        <span className="text-zinc-200">{l.message}</span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          )}
        </main>
      </div>
      <WeeklyReportModal
        open={weeklyOpen}
        report={weeklyReport}
        loading={weeklyLoading}
        onClose={() => setWeeklyOpen(false)}
        onRefresh={async () => {
          setWeeklyLoading(true);
          try {
            const data = await call<WeeklyReportData>("get_weekly_report");
            setWeeklyReport(data);
          } catch (e) {
            flash(String(e), "err");
          } finally {
            setWeeklyLoading(false);
          }
        }}
      />
    </div>
  );
};

export default StudioApp;
