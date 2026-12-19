import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { AlertTriangle, Heart, Sparkles, X } from "lucide-react";
import { useTauriEvents } from "../lib/useTauriEvents";

interface PrankPayload {
  seq: number;
  kind: string;
  title: string;
  body: string;
  mood: string;
  auto_close_ms: number;
}

const isTauri = Boolean(typeof window !== "undefined" && (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

const PrankOverlay: React.FC = () => {
  const [payload, setPayload] = useState<PrankPayload | null>(null);
  const [wiping, setWiping] = useState(false);
  const [paused, setPaused] = useState(false);
  const lastSeqRef = useRef<number>(0);

  const closeWindow = useCallback(async () => {
    if (!isTauri) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("close_prank_window");
    } catch {
      // ignore
    }
  }, []);

  const handleCompliment = async () => {
    if (!isTauri) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("prank_compliment");
    } catch {
      await closeWindow();
    }
  };

  const handleFocusMain = async () => {
    if (isTauri) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("focus_main_window");
      } catch {
        // ignore
      }
    }
    await closeWindow();
  };

  useTauriEvents(
    {
      "prank-show": (ev) => {
        const p = ev.payload as PrankPayload;
        if (p.seq !== lastSeqRef.current) {
          lastSeqRef.current = p.seq;
          setWiping(false);
          setPayload(p);
        }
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
        const pending = await invoke<PrankPayload | null>("get_pending_prank");
        if (!cancelled && pending) {
          lastSeqRef.current = pending.seq;
          setPayload(pending);
        }
      } catch {
        // ignore
      }
    };
    void init();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void closeWindow();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
    };
  }, [closeWindow]);

  useEffect(() => {
    if (!payload || !payload.auto_close_ms || payload.auto_close_ms <= 0 || paused) return;
    const timer = window.setTimeout(() => void closeWindow(), payload.auto_close_ms);
    return () => window.clearTimeout(timer);
  }, [payload, paused, closeWindow]);

  if (!payload) return <div className="h-screen w-screen bg-transparent" />;

  const safeMood = ["happy", "pout", "shy", "sleepy", "tsundere", "yandere"].includes(payload.mood)
    ? payload.mood
    : "tsundere";

  // 1. 仿 Windows 醋意溢出假警告弹窗
  if (payload.kind === "fake_alert") {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-transparent p-2 select-none">
        <motion.div
          initial={{ opacity: 0, scale: 0.9, y: -8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="relative w-full overflow-hidden rounded-xl border border-zinc-500/45 bg-[#1c1b22]/96 text-zinc-100 shadow-[0_22px_55px_rgba(0,0,0,0.75)] backdrop-blur-xl"
        >
          <div className="flex items-center justify-between border-b border-white/10 bg-[#25232e] px-3 py-2 text-[11.5px] font-medium text-zinc-100">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              {payload.title}
            </span>
            <button
              onClick={() => void closeWindow()}
              className="cursor-pointer rounded p-0.5 text-zinc-400 hover:bg-rose-600 hover:text-white"
              title="关闭 (Esc)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-start gap-3 px-4 py-3.5">
            <div className="relative shrink-0">
              <img
                src={`./pets/maltese/${safeMood}.webp`}
                alt="六本豆"
                className="h-14 w-14 rounded-2xl border border-rose-400/35 bg-[#120912] object-contain p-1"
              />
              <span className="absolute -right-1 -bottom-1 rounded-full bg-rose-600 px-1 text-[8px] font-bold text-white">
                0x520
              </span>
            </div>
            <p className="whitespace-pre-line text-[12px] leading-relaxed text-zinc-200">
              {payload.body}
            </p>
          </div>
          <div className="flex items-center justify-between border-t border-white/10 bg-[#15141b] px-4 py-2.5">
            <span className="text-[9.5px] text-zinc-500">纯娱乐整蛊 · 按 Esc 可随时关闭</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleCompliment()}
                className="cursor-pointer rounded-md border border-rose-400/50 bg-rose-500/20 px-3 py-1 text-[11.5px] font-medium text-rose-100 transition hover:bg-rose-500/35"
              >
                现在就夸
              </button>
              <button
                onClick={() => void handleCompliment()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-gradient-to-r from-rose-500 to-pink-600 px-3.5 py-1 text-[11.5px] font-semibold text-white shadow hover:brightness-110"
              >
                <Heart className="h-3 w-3 fill-white" />
                立刻夸他
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  // 2. 贴屏哈雾写字（点一下或 8.5 秒散开）
  if (payload.kind === "fog_wipe") {
    return (
      <div
        onClick={() => {
          setWiping(true);
          window.setTimeout(() => void closeWindow(), 420);
        }}
        className="flex h-screen w-screen cursor-pointer items-center justify-center bg-transparent p-3 select-none"
        title="点击擦掉雾气 (Esc)"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: wiping ? 0 : 0.94, scale: wiping ? 1.08 : 1 }}
          transition={{ duration: 0.42 }}
          className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-[44%] border border-white/25 bg-[radial-gradient(circle_at_50%_45%,rgba(235,242,255,0.72),rgba(203,213,225,0.42)_60%,rgba(148,163,184,0.08)_100%)] shadow-[inset_0_0_50px_rgba(255,255,255,0.6)] backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.25, duration: 0.7 }}
            className="flex items-center gap-2 font-serif text-[58px] font-bold tracking-widest text-slate-800/65 drop-shadow-[0_0_12px_rgba(255,255,255,0.95)]"
          >
            <span>豆</span>
            <span className="text-[46px] text-rose-500/70">♡</span>
          </motion.div>
          <div className="mt-2 rounded-full bg-slate-900/55 px-3 py-1 text-[10.5px] text-white backdrop-blur-sm">
            {payload.body}
          </div>
        </motion.div>
      </div>
    );
  }

  // 3. 3 枚半透明暗红肉垫盖章
  if (payload.kind === "paw_stamp") {
    const spots = [
      { l: "16%", t: "22%", r: "-18deg", d: 0.05 },
      { l: "46%", t: "36%", r: "14deg", d: 0.28 },
      { l: "66%", t: "18%", r: "-8deg", d: 0.5 },
    ];
    return (
      <div
        onClick={() => void closeWindow()}
        className="relative h-screen w-screen cursor-pointer bg-transparent select-none"
        title="点击擦掉爪印 (Esc)"
      >
        {spots.map((s, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, scale: 2.2, rotate: s.r }}
            animate={{ opacity: 0.82, scale: 1, rotate: s.r }}
            transition={{ delay: s.d, type: "spring", stiffness: 460, damping: 22 }}
            style={{ left: s.l, top: s.t }}
            className="absolute text-[54px] text-rose-600/80 drop-shadow-[0_4px_14px_rgba(225,29,72,0.55)]"
          >
            🐾
          </motion.div>
        ))}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.65 }}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-rose-400/50 bg-[#180a14]/90 px-3.5 py-1 text-[11px] text-rose-100 shadow-lg backdrop-blur-md"
        >
          {payload.body}（点一下擦掉）
        </motion.div>
      </div>
    );
  }

  // 4. 壁纸更换右下角验收印章
  if (payload.kind === "wallpaper_stamp") {
    return (
      <div
        onClick={() => void closeWindow()}
        className="flex h-screen w-screen cursor-pointer items-center justify-center bg-transparent p-2 select-none"
      >
        <motion.div
          initial={{ opacity: 0, scale: 1.5, rotate: -14 }}
          animate={{ opacity: 1, scale: 1, rotate: -4 }}
          transition={{ type: "spring", stiffness: 360, damping: 20 }}
          className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-rose-400/80 bg-[#1c0914]/92 px-4 py-2.5 shadow-[0_12px_30px_rgba(0,0,0,0.65)] backdrop-blur-md"
        >
          <img
            src={`./pets/maltese/${safeMood}.webp`}
            alt="验收官"
            className="h-12 w-12 shrink-0 object-contain"
          />
          <div>
            <div className="inline-flex items-center gap-1 rounded border border-rose-400/70 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-rose-300">
              <Sparkles className="h-2.5 w-2.5" />
              {payload.title}
            </div>
            <div className="mt-1 text-[11px] leading-snug text-rose-50">{payload.body}</div>
          </div>
        </motion.div>
      </div>
    );
  }

  // 5. 精致 Win11 风格悬浮通知卡（替代 PowerShell Toast，零杀软误报）
  if (payload.kind === "win_toast") {
    return (
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="flex h-screen w-screen items-center justify-center bg-transparent p-2 select-none"
      >
        <motion.div
          initial={{ opacity: 0, x: 40 }}
          animate={{ opacity: 1, x: 0 }}
          className="flex w-full items-center gap-3 rounded-2xl border border-amber-200/30 bg-[#161020]/94 px-3.5 py-3 text-rose-50 shadow-[0_16px_40px_rgba(0,0,0,0.72)] backdrop-blur-xl"
        >
          <img
            src={`./pets/maltese/${safeMood}.webp`}
            alt="六本豆"
            className="h-11 w-11 shrink-0 rounded-xl border border-white/15 bg-[#241630] object-contain p-0.5"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11.5px] font-semibold text-amber-100">{payload.title}</div>
            <div className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-zinc-200">
              {payload.body}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <button
              onClick={() => void closeWindow()}
              className="cursor-pointer rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => void handleFocusMain()}
              className="cursor-pointer rounded-md bg-rose-500/25 px-2 py-0.5 text-[10px] font-medium text-rose-100 hover:bg-rose-500/40"
            >
              看看
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  // 6. 梗图贴纸卡（寻人启事 / 合法摸鱼证 / 紧急通报）
  const isFish = payload.kind === "meme_fish";
  const isJealous = payload.kind === "meme_jealous";
  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="flex h-screen w-screen items-center justify-center bg-transparent p-3 select-none"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.85, rotate: isFish ? -6 : 6 }}
        animate={{ opacity: 1, scale: 1, rotate: isFish ? -2.2 : 2 }}
        transition={{ type: "spring", stiffness: 320, damping: 22 }}
        className={`relative w-full rounded-xl border-2 p-4 shadow-[0_20px_48px_rgba(0,0,0,0.68)] ${
          isFish
            ? "border-amber-700/60 bg-[#f6ecd2] text-[#2e1e0f]"
            : isJealous
              ? "border-rose-600/80 bg-[#fff1f2] text-[#3f0d1b]"
              : "border-amber-800/55 bg-[#fbf5e6] text-[#2b1c12]"
        }`}
      >
        {/* 顶部半透明胶带 */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-2.5 left-1/2 h-5 w-16 -translate-x-1/2 -rotate-2 rounded-sm bg-rose-400/55 backdrop-blur-xs"
        />
        <button
          onClick={() => void closeWindow()}
          className="absolute top-2 right-2 cursor-pointer rounded-full p-1 text-black/45 hover:bg-black/10 hover:text-black"
          title="撕掉 (Esc)"
        >
          <X className="h-3.5 w-3.5" />
        </button>

        <div className="flex items-center gap-2.5 border-b border-dashed border-current/25 pb-2">
          <img
            src={`./pets/maltese/${safeMood}.webp`}
            alt="六本豆"
            className="h-12 w-12 shrink-0 rounded-lg border border-black/15 bg-white/80 object-contain p-0.5"
          />
          <div>
            <div className="font-serif text-[16px] font-black tracking-wide">{payload.title}</div>
            <div className="text-[9.5px] opacity-65">六本豆桌面管理局 · 编号 #0520</div>
          </div>
        </div>
        <p className="mt-2.5 whitespace-pre-line text-[12px] leading-relaxed font-medium">
          {payload.body}
        </p>
        <div className="mt-3 flex items-center justify-between text-[10px] opacity-65">
          <span>点右上角或按 Esc 撕掉</span>
          <button
            onClick={() => void handleFocusMain()}
            className="cursor-pointer rounded-full border border-current/35 px-2.5 py-0.5 font-semibold hover:bg-black/10"
          >
            去哄他 →
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export default PrankOverlay;
