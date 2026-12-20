import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Music2, Sparkles, X } from "lucide-react";
import { useTauriEvents } from "../lib/useTauriEvents";
import type { AudioMeterPulse } from "../lib/v10Types";

interface IslandEvent {
  seq: number;
  icon: string;
  title: string;
  body: string;
  accent: string;
  duration_ms: number;
}

interface HideSeekBanner {
  title: string;
  body: string;
  progress: number;
  revealed: boolean;
}

interface IslandSnapshot {
  now_playing: string | null;
  media_repeat_count: number;
  mood: string;
  bpm: number;
  prank_level: string;
  last_event: IslandEvent | null;
}

const isTauri = Boolean(typeof window !== "undefined" && (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

const DynamicIslandOverlay: React.FC = () => {
  const [nowPlaying, setNowPlaying] = useState<string | null>(null);
  const [stagePlaying, setStagePlaying] = useState(false);
  const [mood, setMood] = useState("tsundere");
  const [bpm, setBpm] = useState(76);
  const [prankLevel, setPrankLevel] = useState("tsundere");
  const [hovered, setHovered] = useState(false);
  const [earsPeeking, setEarsPeeking] = useState(false);
  const [activeEvent, setActiveEvent] = useState<IslandEvent | null>(null);
  const [audioPeak, setAudioPeak] = useState(0);
  const [audioBeat, setAudioBeat] = useState(false);
  const [docHidden, setDocHidden] = useState(false);
  const [hideSeek, setHideSeek] = useState<HideSeekBanner | null>(null);
  const eventTimerRef = useRef<number | null>(null);
  const audioDecayRef = useRef<number | null>(null);
  const lastSeqRef = useRef<number>(0);
  const localIdRef = useRef<number>(0);

  const showTempEvent = (ev: IslandEvent, rustSeq = 0) => {
    if (rustSeq > 0) {
      if (rustSeq <= lastSeqRef.current) return;
      lastSeqRef.current = rustSeq;
    }
    localIdRef.current += 1;
    const token = localIdRef.current;
    setActiveEvent({ ...ev, seq: token });
    setEarsPeeking(false);
    if (eventTimerRef.current) window.clearTimeout(eventTimerRef.current);
    eventTimerRef.current = window.setTimeout(() => {
      setActiveEvent((cur) => (cur?.seq === token ? null : cur));
    }, Math.max(2400, Math.min(12000, ev.duration_ms || 4800)));
  };

  useTauriEvents(
    {
      "media-update": (ev) => {
        setNowPlaying((ev.payload as { track: string | null }).track);
      },
      "stage-track-sync": (ev) => {
        const p = ev.payload as { title: string; playing: boolean };
        setStagePlaying(Boolean(p.playing));
        if (p.title) setNowPlaying(p.title);
      },
      "stage-closed": () => {
        setStagePlaying(false);
        void import("@tauri-apps/api/core")
          .then(({ invoke }) => invoke<IslandSnapshot>("get_island_snapshot"))
          .then((snap) => setNowPlaying(snap.now_playing))
          .catch(() => {});
      },
      "stage-mood-sync": (ev) => {
        const p = ev.payload as { mood?: string; bpm?: number };
        if (p.mood) setMood(p.mood);
        if (p.bpm) setBpm(p.bpm);
      },
      "desktop-settings-updated": (ev) => {
        const p = ev.payload as { prank_level?: string };
        if (p?.prank_level) setPrankLevel(p.prank_level);
      },
      "island-event": (ev) => {
        const p = ev.payload as IslandEvent;
        showTempEvent(p, p.seq || 0);
      },
      "island-notify": (ev) => {
        const p = ev.payload as Partial<IslandEvent> & {
          kind?: string;
          progress?: number;
          revealed?: boolean;
        };
        if (p.kind === "hide_seek") {
          setHideSeek({
            title: p.title || "捉迷藏战书",
            body: p.body || "抓到藏在窗边的我！",
            progress: Math.max(0, Math.min(1, p.progress ?? 0)),
            revealed: Boolean(p.revealed),
          });
          return;
        }
        if (p.title || p.body) {
          showTempEvent({
            seq: 0,
            icon: p.icon || "✨",
            title: p.title || "六本豆",
            body: p.body || "",
            accent: p.accent || "#fb7185",
            duration_ms: p.duration_ms || 4800,
          });
        }
      },
      "roamer-frame": (ev) => {
        const f = ev.payload as {
          state?: string;
          mode?: string;
          hide_progress?: number;
          hide_revealed?: boolean;
          peeking_part?: "ear" | "tail" | null;
        };
        const activeMode = f.mode || f.state;
        if (activeMode === "hide_seek") {
          const partLabel = f.peeking_part === "tail" ? "尾巴尖" : "耳朵尖";
          setHideSeek({
            title: f.hide_revealed ? "呀，被你抓到了！" : "捉迷藏战书",
            body: f.hide_revealed
              ? "不准盯着我的脸笑…"
              : `只露出了一点${partLabel}，快点我！`,
            progress: Math.max(0, Math.min(1, f.hide_progress ?? 0)),
            revealed: Boolean(f.hide_revealed),
          });
        } else {
          setHideSeek((cur) => (cur ? null : cur));
        }
      },
      "audio-meter-pulse": (ev) => {
        const p = ev.payload as AudioMeterPulse;
        const clamped = Math.max(0, Math.min(1, p.peak || 0));
        setAudioPeak(clamped);
        setAudioBeat(Boolean(p.beat));
        if (audioDecayRef.current) window.clearTimeout(audioDecayRef.current);
        audioDecayRef.current = window.setTimeout(() => {
          setAudioPeak(0);
          setAudioBeat(false);
        }, 900);
      },
      "dream-created": (ev) => {
        const p = ev.payload as { title?: string };
        showTempEvent({
          seq: 0,
          icon: "🌙",
          title: "昨晚揉掉了一张梦稿",
          body: p.title || "点开阁楼废纸篓偷看",
          accent: "#c084fc",
          duration_ms: 5600,
        });
      },
      "friend-visit": (ev) => {
        const p = ev.payload as { from_name: string; message: string };
        showTempEvent({
          seq: 0,
          icon: "🐾",
          title: `${p.from_name} 探头串门`,
          body: p.message,
          accent: "#fbbf24",
          duration_ms: 6000,
        });
      },
      "update-available": (ev) => {
        const p = ev.payload as { latest_version: string; push_message?: string };
        showTempEvent({
          seq: 0,
          icon: "✨",
          title: `新版本 v${p.latest_version} 已送达`,
          body: p.push_message || "点击回到主窗口一键更新",
          accent: "#fb7185",
          duration_ms: 7200,
        });
      },
    },
    isTauri
  );

  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    const init = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const snap = await invoke<IslandSnapshot>("get_island_snapshot");
        if (cancelled) return;
        setNowPlaying(snap.now_playing);
        setMood(snap.mood || "tsundere");
        setBpm(snap.bpm || 76);
        setPrankLevel(snap.prank_level || "tsundere");
      } catch {
        // ignore
      }
    };
    void init();
    return () => {
      cancelled = true;
      if (eventTimerRef.current) window.clearTimeout(eventTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      if (audioDecayRef.current) window.clearTimeout(audioDecayRef.current);
    };
  }, []);

  const expanded = hovered || Boolean(activeEvent) || Boolean(hideSeek);
  const showSpectrum = !docHidden && audioPeak > 0.04;
  const barScales = showSpectrum
    ? [
        Math.max(0.22, Math.min(1, audioPeak * (audioBeat ? 1.15 : 0.72))),
        Math.max(0.32, Math.min(1, audioPeak * (audioBeat ? 1.35 : 0.98))),
        Math.max(0.2, Math.min(1, audioPeak * (audioBeat ? 1.05 : 0.62))),
      ]
    : [0, 0, 0];

  // 同步调整窗口尺寸：平时缩成极窄胶囊，绝不遮挡最大化浏览器标签栏
  useEffect(() => {
    if (!isTauri) return;
    const syncSize = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("set_island_expanded", { expanded });
      } catch {
        // ignore
      }
    };
    void syncSize();
  }, [expanded]);

  // 偶尔悄悄从灵动岛上方冒出两只雪白小狗耳朵（鼠标移近瞬间缩回）
  useEffect(() => {
    if (prankLevel === "off" || expanded) {
      setEarsPeeking(false);
      return;
    }
    const intervalMs = prankLevel === "chaos" ? 14000 : prankLevel === "gentle" ? 36000 : 24000;
    let hideTimer: number | null = null;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      if (Math.random() < 0.65) {
        setEarsPeeking(true);
        hideTimer = window.setTimeout(() => setEarsPeeking(false), 3800);
      }
    }, intervalMs);
    return () => {
      window.clearInterval(timer);
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, [prankLevel, expanded]);

  const handleOpenMain = async () => {
    if (!isTauri) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("focus_main_window");
    } catch {
      // ignore
    }
  };

  const handleOpenStage = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isTauri) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_music_stage");
    } catch (err) {
      showTempEvent({
        seq: 0,
        icon: "⚠️",
        title: "声色舞台打开失败",
        body: String(err),
        accent: "#f43f5e",
        duration_ms: 4800,
      });
    }
  };

  const handleCloseIsland = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isTauri) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("set_dynamic_island", { enabled: false });
    } catch {
      // ignore
    }
  };

  const cleanTrack = nowPlaying ? nowPlaying.split(" · ")[0] : null;
  const dotColor =
    mood === "yandere"
      ? "bg-rose-500 shadow-[0_0_8px_#f43f5e]"
      : mood === "shy"
        ? "bg-pink-300 shadow-[0_0_8px_#f9a8d4]"
        : mood === "happy"
          ? "bg-amber-300 shadow-[0_0_8px_#fcd34d]"
          : "bg-rose-400 shadow-[0_0_8px_#fb7185]";

  return (
    <div className="flex h-screen w-screen items-start justify-center bg-transparent pt-[6px] select-none">
      <div
        onMouseEnter={() => {
          setHovered(true);
          setEarsPeeking(false);
        }}
        onMouseLeave={() => setHovered(false)}
        onClick={() => void handleOpenMain()}
        className="relative flex cursor-pointer flex-col items-center"
      >
        {/* 偷偷冒出的两只雪白小狗耳朵（鼠标移入躲回） */}
        <AnimatePresence>
          {earsPeeking && !expanded && (
            <motion.svg
              initial={{ y: 8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 8, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 24 }}
              viewBox="0 0 80 18"
              className="pointer-events-none absolute -top-[10px] z-0 h-[14px] w-[62px] drop-shadow"
            >
              <path d="M 8 18 Q 14 -2 28 18 Z" fill="#fff8f9" stroke="#fecdd3" strokeWidth="1.2" />
              <path d="M 13 17 Q 16 6 23 17 Z" fill="#fda4af" opacity="0.6" />
              <path d="M 52 18 Q 66 -2 72 18 Z" fill="#fff8f9" stroke="#fecdd3" strokeWidth="1.2" />
              <path d="M 57 17 Q 64 6 67 17 Z" fill="#fda4af" opacity="0.6" />
            </motion.svg>
          )}
        </AnimatePresence>

        {/* 黑曜琥珀灵动岛胶囊 + 两侧极细音频微频谱 */}
        <div className="relative z-10 flex items-center gap-1.5">
          {showSpectrum && (
            <div aria-hidden className="pointer-events-none flex h-4 items-center gap-[2px]">
              {barScales.map((s, i) => (
                <span
                  key={`l-${i}`}
                  style={{
                    transform: `scaleY(${s.toFixed(3)})`,
                    transformOrigin: "center",
                  }}
                  className="h-3.5 w-[2px] rounded-full bg-gradient-to-t from-rose-400 to-amber-200 transition-transform duration-100"
                />
              ))}
            </div>
          )}

          <motion.div
            layout
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className={`relative z-10 flex items-center overflow-hidden border bg-[#0c0814]/92 text-rose-50 shadow-[0_8px_28px_rgba(0,0,0,0.68),0_0_16px_rgba(244,63,94,0.18)] backdrop-blur-xl ${
              expanded
                ? "w-[338px] rounded-[24px] border-amber-200/35 px-3 py-2"
                : "h-[28px] w-[174px] rounded-full border-amber-200/25 px-2.5"
            }`}
          >
            {!expanded ? (
              <div className="flex w-full items-center justify-between gap-2 text-[10.5px]">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full animate-pulse ${dotColor}`} />
                  <span className="truncate font-medium text-amber-50/95">
                    {cleanTrack ? cleanTrack : "六本豆 · 在线"}
                  </span>
                </div>
                {cleanTrack ? (
                  <Music2 className="h-3 w-3 shrink-0 text-amber-300" />
                ) : (
                  <span className="shrink-0 font-mono text-[9.5px] tabular-nums text-rose-200/80">
                    {bpm}
                  </span>
                )}
              </div>
            ) : hideSeek ? (
              <div className="flex w-full flex-col gap-1.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-rose-300/35 bg-rose-500/15 text-[16px]">
                    {hideSeek.revealed ? "😳" : "🐾"}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-semibold text-amber-100">
                      {hideSeek.title}
                    </div>
                    <div className="truncate text-[10px] text-rose-100/85">
                      {hideSeek.body}
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setHideSeek(null);
                    }}
                    className="shrink-0 cursor-pointer rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                    title="收起提示"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                {!hideSeek.revealed && (
                  <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      style={{
                        transform: `scaleX(${Math.max(0, Math.min(1, hideSeek.progress))})`,
                        transformOrigin: "left",
                      }}
                      className="h-full w-full bg-gradient-to-r from-amber-200 via-rose-400 to-rose-600 transition-transform duration-100"
                    />
                  </div>
                )}
              </div>
            ) : activeEvent ? (
              <div className="flex w-full items-center gap-2.5">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/5 text-[16px]"
                  style={{ boxShadow: `0 0 12px ${activeEvent.accent}55` }}
                >
                  {activeEvent.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-semibold text-amber-100">
                    {activeEvent.title}
                  </div>
                  <div className="line-clamp-2 text-[10px] leading-snug text-rose-100/85">
                    {activeEvent.body}
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveEvent(null);
                  }}
                  className="shrink-0 cursor-pointer rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                  title="收起提示"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <div className="flex w-full items-center gap-2.5">
                <img
                  src={`./pets/maltese/${
                    ["happy", "pout", "shy", "sleepy", "tsundere", "yandere"].includes(mood)
                      ? mood
                      : "tsundere"
                  }.webp`}
                  alt="六本豆"
                  className="h-9 w-9 shrink-0 rounded-full border border-amber-200/35 bg-[#1a1024] object-contain p-0.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-50">
                    <span>六本豆</span>
                    <span className="rounded-full bg-rose-500/20 px-1.5 py-0 text-[9px] text-rose-200">
                      ♥ {bpm}
                    </span>
                  </div>
                  <div className="truncate text-[10px] text-zinc-300">
                    {cleanTrack
                      ? `${stagePlaying ? "播放中" : "正在听"}：${cleanTrack}`
                      : "点我立刻回主窗 · Ctrl+Shift+H 隐身"}
                  </div>
                </div>
                <button
                  onClick={(e) => void handleOpenStage(e)}
                  title="打开声色歌词舞台"
                  className="shrink-0 cursor-pointer rounded-full border border-amber-200/30 bg-amber-400/15 p-1.5 text-amber-200 hover:bg-amber-400/25"
                >
                  {cleanTrack ? <Music2 className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                </button>
                <button
                  onClick={(e) => void handleCloseIsland(e)}
                  title="关闭灵动岛"
                  className="shrink-0 cursor-pointer rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </motion.div>

          {showSpectrum && (
            <div aria-hidden className="pointer-events-none flex h-4 items-center gap-[2px]">
              {[...barScales].reverse().map((s, i) => (
                <span
                  key={`r-${i}`}
                  style={{
                    transform: `scaleY(${s.toFixed(3)})`,
                    transformOrigin: "center",
                  }}
                  className="h-3.5 w-[2px] rounded-full bg-gradient-to-t from-amber-300 to-rose-400 transition-transform duration-100"
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DynamicIslandOverlay;
