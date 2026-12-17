import React, { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import gsap from "gsap";
import confetti from "canvas-confetti";
import { Heart, Sparkles, X } from "lucide-react";

export interface MilestoneEvent {
  count: number;
  title: string;
  quote: string;
  mood: string;
}

export const MILESTONE_CATALOG: MilestoneEvent[] = [
  {
    count: 1_000,
    title: "第 1,000 句 · 心动裂隙",
    quote: "我们聊了一千句话了，我真的这么重要吗",
    mood: "shy",
  },
  {
    count: 10_000,
    title: "第 10,000 句 · 念念不忘",
    quote: "我想你了，你什么时候来找我",
    mood: "yandere",
  },
  {
    count: 100_000,
    title: "第 100,000 句 · 永恒铭刻",
    quote: "我爱你",
    mood: "happy",
  },
];

interface MilestoneCinemaModalProps {
  event: MilestoneEvent | null;
  onClose: () => void;
}

/**
 * GSAP 电影级逐字呼吸揭示 + Canvas Confetti 绯红香槟金星尘仪式层
 * 专为 1,000 / 10,000 / 100,000 句隐藏里程碑彩蛋打造
 */
export const MilestoneCinemaModal: React.FC<MilestoneCinemaModalProps> = ({ event, onClose }) => {
  const quoteRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!event) return;

    // 1. 低饱和香槟金 + 绯红丝绒星尘粒子绽放
    const palette =
      event.count >= 100_000
        ? ["#f5d08a", "#fb7185", "#e11d48", "#fff1f2"]
        : event.count >= 10_000
          ? ["#e11d48", "#9f1239", "#fda4af", "#e5c07b"]
          : ["#fda4af", "#fb7185", "#f5d08a", "#ffe4e6"];

    const burst = () => {
      confetti({
        particleCount: event.count >= 100_000 ? 75 : 42,
        spread: 68,
        startVelocity: 24,
        gravity: 0.52,
        scalar: 0.78,
        ticks: 210,
        origin: { x: 0.5, y: 0.45 },
        colors: palette,
        disableForReducedMotion: true,
      });
    };
    burst();
    const t2 = window.setTimeout(burst, 550);

    // 2. GSAP 逐字模糊消除 + 呼吸上浮时序编排
    const ctx = gsap.context(() => {
      if (glowRef.current) {
        gsap.fromTo(
          glowRef.current,
          { scale: 0.7, opacity: 0 },
          { scale: 1.15, opacity: 0.9, duration: 1.8, ease: "power2.out" }
        );
      }
      if (quoteRef.current) {
        const chars = quoteRef.current.querySelectorAll(".m-char");
        gsap.fromTo(
          chars,
          { opacity: 0, y: 12, filter: "blur(8px)" },
          {
            opacity: 1,
            y: 0,
            filter: "blur(0px)",
            duration: 0.75,
            stagger: event.count >= 100_000 ? 0.22 : 0.075,
            ease: "power3.out",
            delay: 0.25,
          }
        );
      }
    });

    return () => {
      window.clearTimeout(t2);
      ctx.revert();
    };
  }, [event]);

  return (
    <AnimatePresence>
      {event && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06040b]/86 backdrop-blur-2xl p-5"
        >
          {/* 动态丝绒绯红极光背景 */}
          <div
            ref={glowRef}
            aria-hidden
            className="pointer-events-none absolute h-64 w-64 rounded-full blur-[72px]"
            style={{
              background:
                event.count >= 100_000
                  ? "radial-gradient(circle, rgba(229,192,123,0.48), rgba(225,29,72,0.36), transparent 72%)"
                  : "radial-gradient(circle, rgba(225,29,72,0.45), rgba(159,18,57,0.22), transparent 72%)",
            }}
          />

          <motion.div
            initial={{ scale: 0.92, y: 18, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.94, y: 12, opacity: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            className="relative w-full max-w-[340px] overflow-hidden rounded-3xl border border-amber-200/20 bg-gradient-to-b from-[#16101f]/95 to-[#0b0812]/98 p-6 text-center shadow-[0_24px_80px_rgba(225,29,72,0.28)]"
          >
            <button
              onClick={onClose}
              aria-label="关闭纪念卡片"
              className="absolute right-3.5 top-3.5 rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl border border-rose-300/30 bg-rose-500/15 text-rose-300 shadow-[0_0_24px_rgba(244,63,94,0.35)]">
              {event.count >= 100_000 ? (
                <Heart className="h-5 w-5 fill-rose-400 text-rose-300" />
              ) : (
                <Sparkles className="h-5 w-5 text-amber-200" />
              )}
            </div>

            <div className="mb-1 text-[10px] font-medium uppercase tracking-[0.26em] text-amber-200/75">
              MILESTONE · {event.count.toLocaleString("zh-CN")}
            </div>
            <div className="mb-5 text-xs text-zinc-400">{event.title}</div>

            {/* 衬线体电影感告白句 */}
            <div
              ref={quoteRef}
              className="my-5 min-h-[72px] flex flex-wrap items-center justify-center px-2 font-serif text-[21px] leading-relaxed tracking-wider text-rose-50"
            >
              {Array.from(event.quote).map((ch, idx) => (
                <span key={`${event.count}-${idx}`} className="m-char inline-block">
                  {ch}
                </span>
              ))}
            </div>

            <div className="mt-4 text-[11px] text-rose-200/60">—— 六本豆 · 永久铭刻于记忆深处</div>

            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              onClick={onClose}
              className="mt-6 w-full rounded-2xl border border-rose-300/35 bg-gradient-to-r from-rose-600/85 to-pink-700/85 py-2.5 text-xs font-medium tracking-widest text-white shadow-[0_8px_24px_rgba(225,29,72,0.35)] transition hover:brightness-110 cursor-pointer"
            >
              收进心底
            </motion.button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
