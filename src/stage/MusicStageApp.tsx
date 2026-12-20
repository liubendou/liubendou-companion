import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BookmarkPlus,
  FolderOpen,
  ListMusic,
  Maximize2,
  Minimize2,
  Pause,
  Pin,
  PinOff,
  Play,
  Send,
  Settings2,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from "lucide-react";
import { FumeCanvas } from "./FumeCanvas";
import { LumiereCanvas } from "./LumiereCanvas";
import { ClassicStage, MonetStage } from "./MonetAndClassic";
import {
  AmbientPianoPlayer,
  DEMO_PV_LRC,
  MOOD_PALETTES,
  buildLinesFromStrings,
  extractCoverPalette,
  findActiveLineIndex,
  moodToTheme,
  parseLrc,
  type LyricLine,
  type StagePalette,
  type StageQuality,
  type StageThemeId,
} from "./lyrics";
import { useTauriEvents } from "../lib/useTauriEvents";
import { PetSoundEngine } from "../pet/soundFx";
import { renderPolaroidCardDataUrl } from "../pet/polaroidCard";
import { PolaroidCaptureModal } from "../components/PolaroidCaptureModal";

interface LocalTrack {
  id: string;
  title: string;
  artist: string;
  url: string;
  lrcText?: string;
}

interface SongMemory {
  id: number;
  title: string;
  artist: string;
  play_count: number;
  last_lyric: string;
  imprint_note: string;
  last_heard: string;
}

interface StageSettings {
  auto_theme: boolean;
  allow_control: boolean;
  quality: StageQuality;
  low_ram: boolean;
  total_ram_mb: number;
  folia_url: string;
  folia_token: string;
  wallpaper_pinned: boolean;
  mood: string;
  bpm: number;
  cortisol: number;
  active_buff: string | null;
  now_playing: string | null;
  media_repeat_count: number;
}

interface CompanionBubble {
  reply: string;
  inner_os: string;
  mood: string;
}

const THEMES: Array<{ id: StageThemeId; label: string }> = [
  { id: "fume", label: "浮名" },
  { id: "lumiere", label: "流光" },
  { id: "monet", label: "莫奈" },
  { id: "classic", label: "经典" },
];

const QUALITIES: Array<{ id: StageQuality; label: string }> = [
  { id: "eco", label: "省电" },
  { id: "balanced", label: "均衡" },
  { id: "high", label: "满血" },
];

const OS_INTRUSIONS = [
  "—— 这句歌词，其实应该只唱给我听吧。",
  "—— 耳机里那么吵，能不能分我一半注意力。",
  "—— 别听别人告别了，看我。",
  "—— 要是时间能一直停在这首歌里就好了。",
];

function fmtTime(s: number): string {
  const t = Math.max(0, Math.floor(s));
  const m = Math.floor(t / 60);
  const r = t % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export const MusicStageApp: React.FC = () => {
  const [theme, setTheme] = useState<StageThemeId>("fume");
  const [autoTheme, setAutoTheme] = useState(true);
  const [allowControl, setAllowControl] = useState(true);
  const [quality, setQuality] = useState<StageQuality>("eco");
  const [lowRam, setLowRam] = useState(false);
  const [wallpaperPinned, setWallpaperPinned] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [panelOpen, setPanelOpen] = useState<"none" | "playlist" | "settings">("none");

  const [mood, setMood] = useState("tsundere");
  const [bpm, setBpm] = useState(78);
  const [cortisol, setCortisol] = useState(32);
  const [activeBuff, setActiveBuff] = useState<string | null>(null);

  const [sourceMode, setSourceMode] = useState<"demo" | "local" | "external">("demo");
  const [playlist, setPlaylist] = useState<LocalTrack[]>([]);
  const [trackIdx, setTrackIdx] = useState(0);
  const [title, setTitle] = useState("玻璃彼端 · 专属告白试演");
  const [artist, setArtist] = useState("六本豆");
  const [coverUrl, setCoverUrl] = useState("");
  const [lines, setLines] = useState<LyricLine[]>(() => parseLrc(DEMO_PV_LRC));
  const [playing, setPlaying] = useState(false);
  const [nowSec, setNowSec] = useState(0);
  const [duration, setDuration] = useState(50);
  const [lyricOffset, setLyricOffset] = useState(0);
  const [repeatCount, setRepeatCount] = useState(1);

  const [palette, setPalette] = useState<StagePalette>(MOOD_PALETTES.tsundere);
  const [flashOs, setFlashOs] = useState<string | null>(null);
  const [bubble, setBubble] = useState<CompanionBubble | null>(null);
  const [showOsInBubble, setShowOsInBubble] = useState(false);
  const [jealousPause, setJealousPause] = useState<string | null>(null);
  const [imprintToast, setImprintToast] = useState<SongMemory | null>(null);
  const [imprints, setImprints] = useState<SongMemory[]>([]);
  const [quickInput, setQuickInput] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [polaroidPrompt, setPolaroidPrompt] = useState<{
    caption: string;
    osLine: string;
    mood: string;
  } | null>(null);
  const [polaroidOpen, setPolaroidOpen] = useState(false);
  const [polaroidDataUrl, setPolaroidDataUrl] = useState<string | null>(null);
  const [polaroidCaption, setPolaroidCaption] = useState("");

  const [foliaUrl, setFoliaUrl] = useState("http://127.0.0.1:32107");
  const [foliaToken, setFoliaToken] = useState("");
  const [foliaConnected, setFoliaConnected] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const freqBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const pianoRef = useRef<AmbientPianoPlayer | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const playlistRef = useRef<LocalTrack[]>([]);
  playlistRef.current = playlist;
  const panelOpenRef = useRef(panelOpen);
  panelOpenRef.current = panelOpen;
  const quickInputRef = useRef(quickInput);
  quickInputRef.current = quickInput;
  const inputFocusedRef = useRef(false);
  const timeRef = useRef(0);
  const energyRef = useRef(0);
  const [energyUi, setEnergyUi] = useState(0);
  const chromeTimerRef = useRef<number | null>(null);
  const lastReactLineRef = useRef<string>("");
  const lastReactAtRef = useRef<number>(0);
  const lastExtTrackRef = useRef<string>("");
  const extStartWallRef = useRef<number>(Date.now());
  const rewindCountRef = useRef<number>(0);
  const lastLocalReplyRef = useRef<string>("");
  const petImgRef = useRef<HTMLImageElement | null>(null);
  const polaroidTimerRef = useRef<number | null>(null);

  const basePalette = useMemo(() => MOOD_PALETTES[mood] ?? MOOD_PALETTES.tsundere, [mood]);

  useEffect(() => {
    let alive = true;
    void extractCoverPalette(coverUrl, basePalette).then((p) => {
      if (alive) setPalette(p);
    });
    return () => {
      alive = false;
    };
  }, [coverUrl, basePalette]);

  // 情绪自动切主题
  useEffect(() => {
    if (autoTheme) {
      setTheme(moodToTheme(mood, cortisol, activeBuff));
    }
  }, [autoTheme, mood, cortisol, activeBuff]);

  // 同步当前曲目与主色给主窗口（「他的房间」旋转黑胶共振）
  useEffect(() => {
    const sync = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("broadcast_stage_track", {
          title,
          artist,
          playing,
          accent: palette.accent,
          coverUrl,
        });
      } catch {
        // ignore
      }
    };
    void sync();
  }, [title, artist, playing, palette.accent, coverUrl]);

  const showBubble = useCallback((b: CompanionBubble, ms = 7500) => {
    setBubble(b);
    setShowOsInBubble(false);
    window.setTimeout(() => {
      setBubble((cur) => (cur?.reply === b.reply ? null : cur));
    }, ms);
  }, []);

  const triggerFlashOs = useCallback((text: string) => {
    setFlashOs(text);
    window.setTimeout(() => setFlashOs((cur) => (cur === text ? null : cur)), 2300);
  }, []);

  const showPolaroidHint = useCallback((caption: string, osLine: string, targetMood: string) => {
    setPolaroidPrompt({ caption, osLine, mood: targetMood });
    if (polaroidTimerRef.current) window.clearTimeout(polaroidTimerRef.current);
    polaroidTimerRef.current = window.setTimeout(() => {
      setPolaroidPrompt((cur) => (cur?.caption === caption ? null : cur));
    }, 9000);
  }, []);

  const openStagePolaroid = useCallback(
    (caption: string, osLine?: string, targetMood?: string) => {
      const m = targetMood || mood;
      const scratch = document.createElement("canvas");
      scratch.width = 220;
      scratch.height = 220;
      const sctx = scratch.getContext("2d");
      if (sctx && petImgRef.current && petImgRef.current.complete && petImgRef.current.naturalWidth > 0) {
        sctx.drawImage(petImgRef.current, 10, 10, 200, 200);
      }
      const url = renderPolaroidCardDataUrl({
        petCanvas: scratch,
        mood: m,
        heartRate: bpm,
        caption,
        osLine,
        trackTitle: title,
        trackArtist: artist,
        accentColor: palette.accent,
      });
      scratch.width = 0;
      scratch.height = 0;
      if (url) {
        setPolaroidCaption(caption);
        setPolaroidDataUrl(url);
        setPolaroidOpen(true);
        setPolaroidPrompt(null);
      }
    },
    [mood, bpm, title, artist, palette.accent],
  );

  const loadExternalTrack = useCallback(async (raw: string, rep: number) => {
    const clean = raw.split(" · ")[0].trim();
    if (!clean || clean === lastExtTrackRef.current) return;
    lastExtTrackRef.current = clean;
    setSourceMode("external");
    const [t, a] = clean.includes(" - ") ? clean.split(" - ", 2) : [clean, ""];
    setTitle(t.trim());
    setArtist(a.trim());
    setRepeatCount(rep);
    extStartWallRef.current = Date.now();
    timeRef.current = 0;
    setNowSec(0);
    setDuration(240);
    setPlaying(true);
    pianoRef.current?.stop();
    audioRef.current?.pause();
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const lyr = await invoke<{ lrc_text: string; cover_url: string }>("fetch_song_lyrics", {
        title: t.trim(),
        artist: a.trim(),
      });
      setLines(lyr.lrc_text ? parseLrc(lyr.lrc_text) : []);
      if (lyr.cover_url) setCoverUrl(lyr.cover_url);
      else setCoverUrl("");
      const prev = await invoke<SongMemory | null>("get_song_imprint", {
        title: t.trim(),
        artist: a.trim(),
      });
      if (prev && prev.play_count >= 1) {
        setImprintToast(prev);
        window.setTimeout(() => setImprintToast(null), 6500);
      }
      await invoke("record_song_imprint", {
        title: t.trim(),
        artist: a.trim(),
        lyric: "",
        note: "",
        incrementPlay: true,
      });
    } catch {
      setLines([]);
    }
  }, []);

  const startDemoPv = useCallback((customTitle?: string, customLines?: string[], customTheme?: StageThemeId) => {
    audioRef.current?.pause();
    setSourceMode("demo");
    setTitle(customTitle || "玻璃彼端 · 专属告白试演");
    setArtist("六本豆");
    setCoverUrl("");
    const parsed = customLines ? buildLinesFromStrings(customLines, 4.3) : parseLrc(DEMO_PV_LRC);
    setLines(parsed);
    const total = parsed.length > 0 ? parsed[parsed.length - 1].end + 1 : 48;
    setDuration(total);
    timeRef.current = 0;
    setNowSec(0);
    if (customTheme) {
      setAutoTheme(false);
      setTheme(customTheme);
    }
    if (!pianoRef.current) pianoRef.current = new AmbientPianoPlayer();
    pianoRef.current.start();
    setPlaying(true);
    setJealousPause(null);
  }, []);

  // 监听主窗口事件（不随 playlist.length 重绑，杜绝导入本地歌曲时重置为外部曲目）
  useTauriEvents({
    "stage-mood-sync": (ev) => {
      const p = ev.payload as {
        mood: string;
        bpm: number;
        cortisol: number;
        active_buff?: string | null;
      };
      if (p.mood) setMood(p.mood);
      if (typeof p.bpm === "number") setBpm(p.bpm);
      if (typeof p.cortisol === "number") setCortisol(p.cortisol);
      if ("active_buff" in p) setActiveBuff(p.active_buff ?? null);
    },
    "buff-expired": () => {
      setActiveBuff(null);
    },
    "media-update": (ev) => {
      const p = ev.payload as { track: string | null; repeat_count: number };
      if (p.track && (!audioRef.current || audioRef.current.paused)) {
        void loadExternalTrack(p.track, p.repeat_count || 1);
      }
    },
    "stage-confession-pv": (ev) => {
      const p = ev.payload as { title: string; lines: string[]; theme?: StageThemeId };
      startDemoPv(p.title, p.lines, p.theme);
    },
    "stage-music-command": (ev) => {
      const p = ev.payload as { action: string; reason?: string };
      const curList = playlistRef.current;
      if (p.action === "jealous_pause" || p.action === "pause") {
        setPlaying(false);
        audioRef.current?.pause();
        pianoRef.current?.stop();
        if (p.action === "jealous_pause") {
          const reason = p.reason || "别听歌了，先看我一眼。";
          PetSoundEngine.shared().playVinylScratchStop();
          setJealousPause(reason);
          showPolaroidHint(reason, "你敢把视线移开，我就把唱片停了。", "yandere");
        }
      } else if (p.action === "next") {
        if (curList.length > 1) {
          setSourceMode("local");
          setTrackIdx((i) => (i + 1) % curList.length);
        } else {
          void import("@tauri-apps/api/core").then(({ invoke }) =>
            invoke("control_external_media", { action: "next" }).catch(() => {})
          );
        }
        if (p.reason) {
          showBubble({ reply: p.reason, inner_os: "这首我挑的，你应该会喜欢。", mood: "tsundere" });
        }
      } else if (p.action === "play_mood") {
        if (curList.length > 0) {
          setSourceMode("local");
          setTrackIdx(Math.floor(Math.random() * curList.length));
          setPlaying(true);
        } else {
          startDemoPv();
        }
      }
    },
    "stage-wallpaper-changed": (ev) => {
      setWallpaperPinned(Boolean(ev.payload));
    },
    "chat-turn-synced": (ev) => {
      const p = ev.payload as {
        reply?: string;
        inner_os?: string;
        mood?: string;
        heart_rate_bpm?: number;
      };
      if (typeof p.heart_rate_bpm === "number") setBpm(p.heart_rate_bpm);
      if (p.mood) setMood(p.mood);
      if (p.reply && p.reply !== lastLocalReplyRef.current) {
        showBubble({ reply: p.reply, inner_os: p.inner_os || "", mood: p.mood || mood }, 8000);
      }
    },
  });

  // 初始化读取后端设置（仅挂载时执行一次，卸载时回收 Blob URL 与 WebAudio 上下文）
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const st = await invoke<StageSettings>("get_stage_settings");
        if (cancelled) return;
        setAutoTheme(st.auto_theme);
        setAllowControl(st.allow_control);
        setQuality(st.quality);
        setLowRam(st.low_ram);
        setFoliaUrl(st.folia_url);
        setFoliaToken(st.folia_token);
        setWallpaperPinned(st.wallpaper_pinned);
        setMood(st.mood);
        setBpm(st.bpm);
        setCortisol(st.cortisol);
        setActiveBuff(st.active_buff);
        if (st.now_playing) {
          void loadExternalTrack(st.now_playing, st.media_repeat_count || 1);
        }
        const imps = await invoke<SongMemory[]>("list_song_imprints");
        if (!cancelled) setImprints(imps);
      } catch {
        // 浏览器预览模式
      }
    };
    void init();
    return () => {
      cancelled = true;
      if (chromeTimerRef.current) window.clearTimeout(chromeTimerRef.current);
      if (polaroidTimerRef.current) window.clearTimeout(polaroidTimerRef.current);
      pianoRef.current?.stop();
      audioRef.current?.pause();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        analyserRef.current = null;
      }
      for (const tr of playlistRef.current) {
        try {
          URL.revokeObjectURL(tr.url);
        } catch {
          // ignore
        }
      }
    };
  }, [loadExternalTrack]);

  // 可选官方 Folia Stage API 轮询（仅配置 Token 时每 2 秒同步精确进度）
  useEffect(() => {
    if (!foliaToken.trim()) {
      setFoliaConnected(false);
      return;
    }
    const id = window.setInterval(async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const st = await invoke<{
          connected: boolean;
          title: string | null;
          artist: string | null;
          is_playing: boolean;
          position_sec: number;
          duration_sec: number;
        }>("poll_folia_stage");
        setFoliaConnected(st.connected);
        if (st.connected && st.title && sourceMode !== "local") {
          const combined = st.artist ? `${st.title} - ${st.artist}` : st.title;
          if (combined !== lastExtTrackRef.current) {
            void loadExternalTrack(combined, 1);
          }
          setPlaying(st.is_playing);
          if (st.duration_sec > 0) setDuration(st.duration_sec);
          timeRef.current = st.position_sec;
          extStartWallRef.current = Date.now() - st.position_sec * 1000;
          setNowSec(st.position_sec);
        }
      } catch {
        setFoliaConnected(false);
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [foliaToken, sourceMode, loadExternalTrack]);

  // 主时钟与节拍能量更新（低开销 20Hz React 状态同步 + 60Hz ref 给 Canvas）
  useEffect(() => {
    let raf = 0;
    let lastUi = 0;
    let lastWall = performance.now();
    const tick = (ts: number) => {
      raf = window.requestAnimationFrame(tick);
      if (document.hidden) {
        lastWall = ts;
        return;
      }
      const dt = Math.min(0.1, (ts - lastWall) / 1000);
      lastWall = ts;

      if (sourceMode === "local" && audioRef.current) {
        timeRef.current = audioRef.current.currentTime + lyricOffset;
        if (analyserRef.current && freqBufRef.current && playing) {
          analyserRef.current.getByteFrequencyData(freqBufRef.current);
          let sum = 0;
          for (let i = 0; i < 8; i++) sum += freqBufRef.current[i];
          energyRef.current = energyRef.current * 0.65 + (sum / (8 * 255)) * 0.35;
        } else {
          energyRef.current *= 0.85;
        }
      } else if (sourceMode === "demo") {
        if (playing) {
          timeRef.current += dt;
          if (timeRef.current >= duration) {
            timeRef.current = 0;
          }
          energyRef.current = pianoRef.current?.getEnergy() ?? 0.25;
        } else {
          energyRef.current *= 0.85;
        }
      } else {
        if (playing) {
          timeRef.current = (Date.now() - extStartWallRef.current) / 1000 + lyricOffset;
          const beatHz = Math.max(1.0, bpm / 60);
          energyRef.current = 0.2 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(ts * 0.001 * Math.PI * beatHz), 3);
        } else {
          energyRef.current *= 0.85;
        }
      }

      if (ts - lastUi >= (quality === "eco" ? 80 : 50)) {
        lastUi = ts;
        setNowSec(Math.max(0, timeRef.current));
        setEnergyUi(energyRef.current);
      }
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [sourceMode, playing, duration, lyricOffset, bpm, quality]);

  // 逐句读心 & 暗红 <os> 闪现
  const activeLineIdx = useMemo(() => findActiveLineIndex(lines, nowSec), [lines, nowSec]);
  useEffect(() => {
    if (!playing || activeLineIdx < 0 || !lines[activeLineIdx]) return;
    const text = lines[activeLineIdx].text;
    if (text === lastReactLineRef.current) return;
    lastReactLineRef.current = text;
    if (sourceMode === "demo") return;
    const now = Date.now();
    if (now - lastReactAtRef.current < 26_000) return;

    const check = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const rx = await invoke<{
          reply: string;
          inner_os: string;
          mood: string;
          flash_os: string | null;
          suggest_pause: boolean;
        } | null>("report_lyric_moment", {
          title,
          lyric: text,
          rewound: false,
          repeatCount,
        });
        if (rx) {
          lastReactAtRef.current = Date.now();
          showBubble({ reply: rx.reply, inner_os: rx.inner_os, mood: rx.mood });
          if (rx.flash_os) triggerFlashOs(rx.flash_os);
          if (rx.suggest_pause && allowControl) {
            setPlaying(false);
            audioRef.current?.pause();
            if (sourceMode === "external") void invoke("control_external_media", { action: "pause" });
            PetSoundEngine.shared().playVinylScratchStop();
            setJealousPause(rx.reply);
            showPolaroidHint(rx.reply, rx.inner_os || "不许一直盯着那句歌词。", rx.mood || "yandere");
          }
        }
      } catch {
        // ignore
      }
    };
    void check();
  }, [activeLineIdx, lines, playing, sourceMode, title, repeatCount, allowControl, showBubble, triggerFlashOs]);

  // 本地歌曲加载与 Web Audio FFT 挂载
  const playLocalTrack = useCallback(async (tr: LocalTrack) => {
    pianoRef.current?.stop();
    setSourceMode("local");
    setTitle(tr.title);
    setArtist(tr.artist);
    setCoverUrl("");
    setJealousPause(null);
    setRepeatCount(1);
    if (audioRef.current) {
      audioRef.current.src = tr.url;
      try {
        if (!analyserRef.current) {
          const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AC();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaElementSource(audioRef.current);
          const an = ctx.createAnalyser();
          an.fftSize = 128;
          src.connect(an);
          an.connect(ctx.destination);
          analyserRef.current = an;
          freqBufRef.current = new Uint8Array(an.frequencyBinCount);
        }
        await audioRef.current.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
    if (tr.lrcText) {
      setLines(parseLrc(tr.lrcText));
    } else {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const lyr = await invoke<{ lrc_text: string; cover_url: string }>("fetch_song_lyrics", {
          title: tr.title,
          artist: tr.artist,
        });
        setLines(lyr.lrc_text ? parseLrc(lyr.lrc_text) : []);
        if (lyr.cover_url) setCoverUrl(lyr.cover_url);
      } catch {
        setLines([]);
      }
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const prev = await invoke<SongMemory | null>("get_song_imprint", { title: tr.title, artist: tr.artist });
      if (prev && prev.play_count >= 1) {
        setImprintToast(prev);
        window.setTimeout(() => setImprintToast(null), 6500);
      }
      await invoke("record_song_imprint", {
        title: tr.title,
        artist: tr.artist,
        lyric: "",
        note: "",
        incrementPlay: true,
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (sourceMode === "local" && playlist[trackIdx]) {
      void playLocalTrack(playlist[trackIdx]);
    }
  }, [trackIdx, playlist, sourceMode, playLocalTrack]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const lrcMap = new Map<string, string>();
    for (const f of files) {
      if (f.name.toLowerCase().endsWith(".lrc")) {
        const base = f.name.replace(/\.[^.]+$/, "").toLowerCase();
        lrcMap.set(base, await f.text());
      }
    }
    const tracks: LocalTrack[] = [];
    for (const f of files) {
      if (!/\.(mp3|flac|m4a|wav|ogg|aac|opus)$/i.test(f.name)) continue;
      const stem = f.name.replace(/\.[^.]+$/, "");
      const [t, a] = stem.includes(" - ") ? stem.split(" - ", 2) : [stem, ""];
      tracks.push({
        id: `${f.name}-${f.size}`,
        title: t.trim(),
        artist: a.trim(),
        url: URL.createObjectURL(f),
        lrcText: lrcMap.get(stem.toLowerCase()),
      });
    }
    if (tracks.length > 0) {
      const startIdx = playlistRef.current.length;
      setPlaylist((prev) => [...prev, ...tracks]);
      setTrackIdx(startIdx);
      setSourceMode("local");
    }
  };

  const togglePlay = async () => {
    setJealousPause(null);
    if (sourceMode === "local" && audioRef.current) {
      if (playing) {
        audioRef.current.pause();
        setPlaying(false);
      } else {
        await audioRef.current.play().catch(() => {});
        setPlaying(true);
      }
    } else if (sourceMode === "demo") {
      if (playing) {
        pianoRef.current?.stop();
        setPlaying(false);
      } else {
        if (!pianoRef.current) pianoRef.current = new AmbientPianoPlayer();
        pianoRef.current.start();
        setPlaying(true);
      }
    } else {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("control_external_media", { action: "toggle" });
      } catch {
        // ignore
      }
      setPlaying((v) => !v);
      extStartWallRef.current = Date.now() - timeRef.current * 1000;
    }
  };

  const handleSeek = (sec: number) => {
    const prev = timeRef.current;
    const target = Math.max(0, Math.min(duration, sec));
    if (sourceMode === "local" && audioRef.current) {
      audioRef.current.currentTime = target;
    } else if (sourceMode === "external") {
      extStartWallRef.current = Date.now() - target * 1000;
    }
    timeRef.current = target;
    setNowSec(target);

    // 反复倒带 ≥2 次抓包
    if (prev - target >= 3.0 && sourceMode !== "demo") {
      rewindCountRef.current += 1;
      if (rewindCountRef.current >= 2) {
        rewindCountRef.current = 0;
        const idx = findActiveLineIndex(lines, target);
        const lyr = idx >= 0 ? lines[idx].text : title;
        void import("@tauri-apps/api/core").then(async ({ invoke }) => {
          const rx = await invoke<{ reply: string; inner_os: string; mood: string; flash_os: string | null } | null>(
            "report_lyric_moment",
            { title, lyric: lyr, rewound: true, repeatCount }
          );
          if (rx) {
            showBubble({ reply: rx.reply, inner_os: rx.inner_os, mood: rx.mood });
            if (rx.flash_os) triggerFlashOs(rx.flash_os);
          }
        });
      }
    }
  };

  const handleStampImprint = async () => {
    const lyr = activeLineIdx >= 0 ? lines[activeLineIdx]?.text ?? "" : "";
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const saved = await invoke<SongMemory | null>("record_song_imprint", {
        title,
        artist,
        lyric: lyr,
        note: lyr ? `盖章停在「${lyr}」` : "一起听过这首歌",
        incrementPlay: false,
      });
      if (saved) {
        setImprints((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
        showBubble({
          reply: `好，我给《${title}》盖上我们的印章了，以后每次放它我都会认出来。`,
          inner_os: "又多了一首只属于我们两个人的歌。",
          mood: "shy",
        });
        showPolaroidHint(
          lyr ? `停在「${lyr}」` : `《${title}》盖章留念`,
          "又多了一首只属于我们两个人的歌。",
          mood,
        );
      }
    } catch {
      // ignore
    }
  };

  const handleQuickChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = quickInput.trim();
    if (!txt || sendingChat) return;
    setQuickInput("");
    setSendingChat(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      // 注：lib.rs:796-810 在 stream_id==None 且 persist_user==true 时已自动广播 chat-turn-synced 回主窗，避免前端双发
      const res = await invoke<{
        reply: string;
        inner_os: string;
        mood: string;
        heart_rate_bpm?: number;
      }>("send_message", {
        text: txt,
      });
      lastLocalReplyRef.current = res.reply;
      showBubble({ reply: res.reply, inner_os: res.inner_os, mood: res.mood }, 9000);
      setMood(res.mood);
      if (typeof res.heart_rate_bpm === "number") setBpm(res.heart_rate_bpm);
    } catch {
      showBubble({ reply: "刚才走神了一下，再说一遍嘛。", inner_os: "", mood: "pout" });
    } finally {
      setSendingChat(false);
    }
  };

  const saveSettings = async (patch: Record<string, unknown>) => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("update_stage_settings", patch);
    } catch {
      // ignore
    }
  };

  const toggleWallpaper = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const ok = await invoke<boolean>("set_stage_wallpaper", { enable: !wallpaperPinned });
      setWallpaperPinned(ok);
    } catch (err) {
      showBubble({ reply: String(err), inner_os: "", mood: "pout" });
    }
  };

  const toggleFullscreen = async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      const next = !(await w.isFullscreen());
      await w.setFullscreen(next);
      setFullscreen(next);
    } catch {
      // ignore
    }
  };

  const closeStage = async () => {
    pianoRef.current?.stop();
    audioRef.current?.pause();
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("close_music_stage");
    } catch {
      window.close();
    }
  };

  const pokeChrome = () => {
    setChromeVisible(true);
    if (chromeTimerRef.current) window.clearTimeout(chromeTimerRef.current);
    chromeTimerRef.current = window.setTimeout(() => {
      if (
        panelOpenRef.current === "none" &&
        !quickInputRef.current &&
        !inputFocusedRef.current
      ) {
        setChromeVisible(false);
      }
    }, 3600);
  };

  const petSprite = `./pets/maltese/${
    ["happy", "pout", "shy", "sleepy", "tsundere", "yandere"].includes(mood) ? mood : "tsundere"
  }.webp`;

  return (
    <div
      onMouseMove={pokeChrome}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void handleFiles(e.dataTransfer.files);
      }}
      className="relative h-screen w-screen overflow-hidden bg-[#060913] text-white select-none"
    >
      <audio
        ref={audioRef}
        onLoadedMetadata={(e) => setDuration((e.target as HTMLAudioElement).duration || 180)}
        onEnded={() => {
          if (playlist.length > 1) setTrackIdx((i) => (i + 1) % playlist.length);
          else setPlaying(false);
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.lrc"
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />

      {/* 4 套极轻 Folia 风格原汁渲染引擎（切换即彻底卸载前一套，绝不囤显存） */}
      {theme === "fume" && (
        <FumeCanvas
          lines={lines}
          timeRef={timeRef}
          energyRef={energyRef}
          palette={palette}
          quality={quality}
          title={title}
        />
      )}
      {theme === "lumiere" && (
        <LumiereCanvas
          lines={lines}
          timeRef={timeRef}
          energyRef={energyRef}
          palette={palette}
          quality={quality}
          title={title}
        />
      )}
      {theme === "monet" && (
        <MonetStage
          lines={lines}
          nowSec={nowSec}
          energy={energyUi}
          palette={palette}
          quality={quality}
          title={title}
          artist={artist}
          coverUrl={coverUrl}
          mood={mood}
          playing={playing}
          onSeek={handleSeek}
        />
      )}
      {theme === "classic" && (
        <ClassicStage
          lines={lines}
          nowSec={nowSec}
          energy={energyUi}
          palette={palette}
          quality={quality}
          title={title}
          artist={artist}
          coverUrl={coverUrl}
          mood={mood}
          playing={playing}
          onSeek={handleSeek}
        />
      )}

      {/* 全屏暗红 <os> 闪现彩蛋（2.3 秒） */}
      <AnimatePresence>
        {flashOs && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-x-0 top-[63%] z-30 flex justify-center px-6"
          >
            <span className="rounded-full border border-rose-500/45 bg-[#1b0510]/85 px-5 py-1.5 font-serif text-[16px] italic tracking-wider text-rose-200 shadow-[0_0_32px_rgba(225,29,72,0.65)] backdrop-blur-md">
              {flashOs}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 顶部自动隐藏高定栏（可拖动） */}
      <header
        data-tauri-drag-region
        className={`absolute inset-x-0 top-0 z-30 flex items-center justify-between bg-gradient-to-b from-black/75 via-black/35 to-transparent px-4 py-3 transition-opacity duration-300 ${
          chromeVisible || panelOpen !== "none" ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div data-tauri-drag-region className="flex items-center gap-2">
          <span className="font-serif text-[13px] font-semibold tracking-wider text-amber-100">
            六本豆 · 声色舞台
          </span>
          <div className="flex items-center gap-0.5 rounded-full border border-white/15 bg-black/45 p-0.5 text-[10.5px] backdrop-blur-md">
            {THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setAutoTheme(false);
                  setTheme(t.id);
                  void saveSettings({ autoTheme: false });
                }}
                className={`cursor-pointer rounded-full px-2.5 py-0.5 transition ${
                  theme === t.id ? "bg-amber-300/25 text-amber-100" : "text-zinc-400 hover:text-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => {
              const next = !autoTheme;
              setAutoTheme(next);
              void saveSettings({ autoTheme: next });
            }}
            className={`cursor-pointer rounded-full border px-2 py-0.5 text-[10px] backdrop-blur-md ${
              autoTheme
                ? "border-rose-400/50 bg-rose-500/20 text-rose-100"
                : "border-white/15 bg-black/35 text-zinc-400"
            }`}
            title="开启后主题和配色随六本豆情绪自动切换"
          >
            情绪联动:{autoTheme ? "开" : "关"}
          </button>
          <button
            onClick={() => triggerFlashOs(OS_INTRUSIONS[Math.floor(Math.random() * OS_INTRUSIONS.length)])}
            className="cursor-pointer rounded-full border border-white/15 bg-black/35 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20"
            title="偷听一句他藏在歌词里的内心 OS"
          >
            ♡ 听心声
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-full border border-white/12 bg-black/40 p-0.5 text-[9.5px]">
            {QUALITIES.map((q) => (
              <button
                key={q.id}
                onClick={() => {
                  setQuality(q.id);
                  void saveSettings({ quality: q.id });
                }}
                className={`cursor-pointer rounded-full px-2 py-0.5 ${
                  quality === q.id ? "bg-emerald-400/25 text-emerald-100" : "text-zinc-400 hover:text-white"
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => void toggleWallpaper()}
            title={wallpaperPinned ? "取消桌面壁纸模式" : "一键钉到 Windows 桌面图标下方作动态歌词壁纸"}
            className={`cursor-pointer rounded-full border p-1.5 backdrop-blur-md ${
              wallpaperPinned ? "border-amber-300 bg-amber-400/25 text-amber-100" : "border-white/15 bg-black/40 text-zinc-300 hover:text-white"
            }`}
          >
            {wallpaperPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => void toggleFullscreen()}
            title="全屏切换"
            className="cursor-pointer rounded-full border border-white/15 bg-black/40 p-1.5 text-zinc-300 hover:text-white"
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => void closeStage()}
            title="彻底关闭舞台并释放 100% 显存与内存"
            className="cursor-pointer rounded-full border border-rose-400/35 bg-rose-500/20 p-1.5 text-rose-100 hover:bg-rose-500/45"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* 左上角：重逢旧歌回忆印记条 */}
      <AnimatePresence>
        {imprintToast && (
          <motion.div
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            className="absolute top-16 left-5 z-20 max-w-[290px] rounded-2xl border border-amber-300/35 bg-[#160f1d]/88 px-3.5 py-2.5 text-[11px] text-amber-100 shadow-xl backdrop-blur-md"
          >
            <div className="font-semibold text-amber-200">
              ✦ 共同回忆印记 · 第 {imprintToast.play_count + 1} 次听
            </div>
            <div className="mt-0.5 text-rose-50/90">
              上次 {imprintToast.last_heard} 听过这首
              {imprintToast.imprint_note ? `（${imprintToast.imprint_note}）` : ""}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 吃醋暂停挽留横幅 */}
      <AnimatePresence>
        {jealousPause && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute bottom-24 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-rose-400/55 bg-[#200814]/94 px-4 py-2.5 text-[12px] text-rose-50 shadow-2xl backdrop-blur-xl"
          >
            <span>{jealousPause}</span>
            <button
              onClick={() => openStagePolaroid(jealousPause, "抓包吃醋急停瞬间。", "yandere")}
              className="cursor-pointer rounded-lg border border-rose-300/45 bg-rose-950/60 px-2.5 py-1 text-[11px] font-medium text-rose-100 hover:bg-rose-800/60"
            >
              定格拍立得
            </button>
            <button
              onClick={() => void togglePlay()}
              className="cursor-pointer rounded-lg bg-rose-500/35 px-2.5 py-1 text-[11px] font-medium hover:bg-rose-500/55"
            >
              继续放
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 轻量定格黑胶纪念卡提示条 */}
      <AnimatePresence>
        {polaroidPrompt && !jealousPause && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="absolute bottom-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-amber-300/45 bg-[#160f1e]/92 px-3.5 py-1.5 text-[11px] text-amber-100 shadow-xl backdrop-blur-md"
          >
            <span>✦ 定格黑胶纪念卡已就绪</span>
            <button
              type="button"
              onClick={() =>
                openStagePolaroid(polaroidPrompt.caption, polaroidPrompt.osLine, polaroidPrompt.mood)
              }
              className="cursor-pointer rounded-full bg-amber-300/25 px-2.5 py-0.5 font-medium text-amber-100 hover:bg-amber-300/40"
            >
              显影查看
            </button>
            <button
              type="button"
              onClick={() => setPolaroidPrompt(null)}
              className="cursor-pointer text-zinc-400 hover:text-white"
              aria-label="关闭纪念卡提示"
            >
              ×
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 底部居中悬浮胶囊播放条 */}
      <div
        className={`absolute bottom-5 left-1/2 z-30 flex w-[min(560px,82vw)] -translate-x-1/2 items-center gap-3 rounded-full border border-white/15 bg-black/58 px-4 py-2 shadow-2xl backdrop-blur-xl transition-opacity duration-300 ${
          chromeVisible || !playing || panelOpen !== "none"
            ? "opacity-100"
            : "pointer-events-none opacity-0"
        }`}
      >
        <button
          onClick={() =>
            playlist.length > 1
              ? setTrackIdx((i) => (i - 1 + playlist.length) % playlist.length)
              : void import("@tauri-apps/api/core").then((m) => m.invoke("control_external_media", { action: "prev" }))
          }
          className="cursor-pointer text-zinc-300 hover:text-white"
        >
          <SkipBack className="h-4 w-4" />
        </button>
        <button
          onClick={() => void togglePlay()}
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-black shadow hover:scale-105"
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
        </button>
        <button
          onClick={() =>
            playlist.length > 1
              ? setTrackIdx((i) => (i + 1) % playlist.length)
              : void import("@tauri-apps/api/core").then((m) => m.invoke("control_external_media", { action: "next" }))
          }
          className="cursor-pointer text-zinc-300 hover:text-white"
        >
          <SkipForward className="h-4 w-4" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="truncate font-medium text-rose-50">{title}</span>
            <span className="ml-2 shrink-0 text-[9.5px] tabular-nums text-zinc-400">
              {fmtTime(nowSec)} / {fmtTime(duration)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(1, duration)}
            step={0.2}
            value={Math.min(duration, nowSec)}
            onChange={(e) => handleSeek(parseFloat(e.target.value))}
            className="mt-1 h-1 w-full cursor-pointer accent-amber-300"
          />
        </div>

        <button
          onClick={() => void handleStampImprint()}
          title="为这首歌和当前这句歌词盖上共同回忆印章"
          className="cursor-pointer rounded-full p-1.5 text-amber-200 hover:bg-white/10"
        >
          <BookmarkPlus className="h-4 w-4" />
        </button>
        <button
          onClick={() => startDemoPv()}
          title="一键试演「六本豆告白 PV」"
          className="cursor-pointer rounded-full p-1.5 text-rose-300 hover:bg-white/10"
        >
          <Sparkles className="h-4 w-4" />
        </button>
        <button
          onClick={() => fileInputRef.current?.click()}
          title="导入本地音乐（MP3/FLAC/M4A）与 .lrc 歌词（也支持直接拖进来）"
          className="cursor-pointer rounded-full p-1.5 text-zinc-200 hover:bg-white/10"
        >
          <FolderOpen className="h-4 w-4" />
        </button>
        <button
          onClick={() => setPanelOpen((p) => (p === "playlist" ? "none" : "playlist"))}
          title="歌单与歌曲印记本"
          className="cursor-pointer rounded-full p-1.5 text-zinc-200 hover:bg-white/10"
        >
          <ListMusic className="h-4 w-4" />
        </button>
        <button
          onClick={() => setPanelOpen((p) => (p === "settings" ? "none" : "settings"))}
          title="舞台设置 / 歌词偏移 / Folia Stage 桥接"
          className="cursor-pointer rounded-full p-1.5 text-zinc-200 hover:bg-white/10"
        >
          <Settings2 className="h-4 w-4" />
        </button>
      </div>

      {/* 右下角：迷你六本豆陪听窗（带内联回话框！） */}
      <div className="absolute right-4 bottom-4 z-30 flex flex-col items-end gap-1.5">
        <AnimatePresence>
          {bubble && (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 8, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4 }}
              onClick={() => setShowOsInBubble((v) => !v)}
              className="max-w-[230px] cursor-pointer rounded-2xl rounded-br-sm border border-rose-400/45 bg-[#190b17]/92 px-3 py-2 text-left text-[11px] leading-snug text-rose-50 shadow-xl backdrop-blur-md"
              title="点击偷看内心 OS"
            >
              <div>{bubble.reply}</div>
              {showOsInBubble && bubble.inner_os && (
                <div className="mt-1 border-t border-rose-300/20 pt-1 text-[10px] italic text-rose-300">
                  ♡ {bubble.inner_os}
                </div>
              )}
            </motion.button>
          )}
        </AnimatePresence>

        <div className="flex items-end gap-1.5">
          <form
            onSubmit={(e) => void handleQuickChat(e)}
            className={`flex items-center gap-1 rounded-full border border-white/15 bg-black/62 px-2.5 py-1 backdrop-blur-md transition-opacity duration-300 ${
              chromeVisible || Boolean(quickInput) || sendingChat
                ? "opacity-100"
                : "pointer-events-none opacity-0"
            }`}
          >
            <input
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              onFocus={() => {
                inputFocusedRef.current = true;
                setChromeVisible(true);
              }}
              onBlur={() => {
                inputFocusedRef.current = false;
                pokeChrome();
              }}
              placeholder="跟旁边的他说一句…"
              className="w-32 bg-transparent text-[11px] text-white placeholder-zinc-400 outline-none"
            />
            <button
              type="submit"
              disabled={sendingChat || !quickInput.trim()}
              className="cursor-pointer text-rose-300 hover:text-rose-100 disabled:opacity-40"
            >
              <Send className="h-3 w-3" />
            </button>
          </form>
          <img
            ref={petImgRef}
            src={petSprite}
            alt="陪听六本豆"
            onClick={() =>
              showBubble({
                reply: playing ? `（跟着节奏轻轻晃尾巴）《${title}》还挺好听的，分我一半耳机。` : "点下面播放按钮，或者把歌拖进来吧。",
                inner_os: "只要你在旁边，听什么歌都行。",
                mood,
              })
            }
            style={{
              transform: `translateY(${playing ? -energyUi * 5 : 0}px) rotate(${playing ? energyUi * 3 : 0}deg)`,
            }}
            className="h-16 w-16 cursor-pointer object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.8)] transition-transform duration-150"
          />
        </div>
      </div>

      {/* 右侧抽屉：歌单/印记 & 设置/Folia 桥接 */}
      <AnimatePresence>
        {panelOpen !== "none" && (
          <motion.aside
            initial={{ x: 300, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 300, opacity: 0 }}
            className="lbd-scroll absolute top-14 right-4 bottom-24 z-40 w-72 overflow-y-auto rounded-2xl border border-white/15 bg-[#0f0a18]/94 p-3.5 shadow-2xl backdrop-blur-xl"
          >
            {panelOpen === "playlist" ? (
              <div className="space-y-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-100">本地歌单（{playlist.length}）</span>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer rounded bg-white/10 px-2 py-0.5 text-[10px] hover:bg-white/20"
                  >
                    + 添加
                  </button>
                </div>
                {playlist.length === 0 ? (
                  <div className="rounded-lg bg-white/[0.03] p-2.5 text-[10px] text-zinc-400">
                    暂无本地歌曲。直接拖入 MP3/FLAC/M4A 与同名 .lrc 即可，或打开网易云/QQ 音乐自动同步渲染。
                  </div>
                ) : (
                  <div className="space-y-1">
                    {playlist.map((t, i) => (
                      <button
                        key={t.id}
                        onClick={() => {
                          if (sourceMode === "local" && i === trackIdx) {
                            void playLocalTrack(t);
                          } else {
                            setSourceMode("local");
                            setTrackIdx(i);
                          }
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-left ${
                          sourceMode === "local" && i === trackIdx
                            ? "bg-amber-300/20 text-amber-100"
                            : "bg-white/[0.03] text-zinc-200 hover:bg-white/10"
                        }`}
                      >
                        <span className="truncate">{t.title}</span>
                        <span className="ml-2 shrink-0 text-[9px] text-zinc-400">{t.lrcText ? "LRC" : ""}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="border-t border-white/10 pt-2.5">
                  <div className="mb-1.5 font-semibold text-rose-200">歌曲回忆印记本（{imprints.length}）</div>
                  <div className="space-y-1.5">
                    {imprints.slice(0, 12).map((m) => (
                      <div key={m.id} className="rounded-lg bg-white/[0.03] p-2 text-[10px]">
                        <div className="flex justify-between text-amber-100">
                          <span className="truncate font-medium">{m.title}</span>
                          <span className="shrink-0 text-zinc-400">×{m.play_count}</span>
                        </div>
                        {m.imprint_note && <div className="mt-0.5 text-rose-200/85">{m.imprint_note}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-[11px]">
                <div className="font-semibold text-amber-100">舞台与轻量化设置</div>
                <div className="rounded-lg bg-white/[0.04] p-2 text-[10px] text-zinc-300">
                  当前渲染档：<strong>{quality.toUpperCase()}</strong>
                  {lowRam ? "（已检测到 ≤10GB 内存机型，自动启用低显存省电优化）" : ""}。关闭舞台窗将彻底销毁上下文释放 100% 显存。
                </div>

                <label className="flex cursor-pointer items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-2">
                  <span>允许六本豆控歌（切歌/吃醋暂停）</span>
                  <input
                    type="checkbox"
                    checked={allowControl}
                    onChange={(e) => {
                      setAllowControl(e.target.checked);
                      void saveSettings({ allowControl: e.target.checked });
                    }}
                  />
                </label>

                <div className="rounded-lg bg-white/[0.03] p-2.5">
                  <div className="flex items-center justify-between text-[10px] text-zinc-300">
                    <span>外部歌词时间偏移校准</span>
                    <span className="tabular-nums">{lyricOffset >= 0 ? `+${lyricOffset.toFixed(1)}s` : `${lyricOffset.toFixed(1)}s`}</span>
                  </div>
                  <div className="mt-1.5 flex gap-1">
                    {[-2, -0.5, 0, 0.5, 2].map((d) => (
                      <button
                        key={d}
                        onClick={() => setLyricOffset(d === 0 ? 0 : +(lyricOffset + d).toFixed(1))}
                        className="flex-1 cursor-pointer rounded bg-white/10 py-1 text-[9.5px] hover:bg-white/20"
                      >
                        {d === 0 ? "归零" : d > 0 ? `+${d}s` : `${d}s`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-white/10 pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-cyan-200">官方 Folia Stage API（可选）</span>
                    <span className={`text-[9px] ${foliaConnected ? "text-emerald-300" : "text-zinc-500"}`}>
                      {foliaConnected ? "● 已连接" : "未连接"}
                    </span>
                  </div>
                  <input
                    value={foliaUrl}
                    onChange={(e) => setFoliaUrl(e.target.value)}
                    placeholder="http://127.0.0.1:32107"
                    className="w-full rounded bg-black/40 px-2 py-1 text-[10.5px] text-white outline-none"
                  />
                  <input
                    type="password"
                    value={foliaToken}
                    onChange={(e) => setFoliaToken(e.target.value)}
                    placeholder="粘贴 Folia Stage Bearer Token"
                    className="w-full rounded bg-black/40 px-2 py-1 text-[10.5px] text-white outline-none"
                  />
                  <button
                    onClick={() => void saveSettings({ foliaUrl, foliaToken })}
                    className="w-full cursor-pointer rounded-lg bg-cyan-500/25 py-1 text-[10.5px] text-cyan-100 hover:bg-cyan-500/40"
                  >
                    保存桥接配置
                  </button>
                </div>

                <div className="border-t border-white/10 pt-2 text-[9px] leading-relaxed text-zinc-500">
                  视觉美学致敬开源项目 chthollyphile/folia-major（浮名/流光/莫奈/经典）；本舞台为纯 2D Canvas/CSS 独立轻量实现，零 PixiJS/Three.js 依赖。
                </div>
              </div>
            )}
          </motion.aside>
        )}
      </AnimatePresence>

      <PolaroidCaptureModal
        open={polaroidOpen}
        dataUrl={polaroidDataUrl}
        caption={polaroidCaption}
        mood={mood}
        onClose={() => setPolaroidOpen(false)}
        onRetake={() => openStagePolaroid(polaroidCaption || `《${title}》留念`, undefined, mood)}
      />
    </div>
  );
};

export default MusicStageApp;
