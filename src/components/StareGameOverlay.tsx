import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Eye, X } from "lucide-react";

interface StareGameOverlayProps {
  open: boolean;
  onCancel: () => void;
  onFinish: (won: boolean) => void;
}

const TARGET_SEC = 10.0;

const TAUNTS = [
  "来啊，把鼠标移到我眼睛上。",
  "盯得这么认真？别先眨眼。",
  "喂……你凑太近了吧。",
  "不准移开，你输了就要认罚。",
  "啧、怎么心跳突然这么快……",
  "最后三秒！你到底躲不躲啊！",
  "我、我才不会先认输——",
];

export const StareGameOverlay: React.FC<StareGameOverlayProps> = ({
  open,
  onCancel,
  onFinish,
}) => {
  const [started, setStarted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [drift, setDrift] = useState({ x: 0, y: 0 });
  const insideRef = useRef(false);
  const doneRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  useEffect(() => {
    if (!open) {
      setStarted(false);
      setElapsed(0);
      setDrift({ x: 0, y: 0 });
      insideRef.current = false;
      doneRef.current = false;
    }
  }, [open]);

  useEffect(() => {
    if (!open || !started) return;
    const t0 = performance.now();
    let graceMs = 0;
    let last = t0;
    const timer = window.setInterval(() => {
      if (doneRef.current) return;
      const now = performance.now();
      const dt = now - last;
      last = now;
      if (!insideRef.current) {
        graceMs += dt;
        if (graceMs >= 420) {
          doneRef.current = true;
          window.clearInterval(timer);
          onFinishRef.current(false);
        }
        return;
      }
      graceMs = 0;
      const sec = (now - t0) / 1000;
      setElapsed(Math.min(TARGET_SEC, sec));
      // 3 秒后小狗轻轻晃动试图让你失神（幅度温和，完全可赢）
      if (sec >= 3.0) {
        setDrift({
          x: Math.sin(sec * 2.1) * 18,
          y: Math.cos(sec * 1.7) * 10,
        });
      }
      if (sec >= TARGET_SEC) {
        doneRef.current = true;
        window.clearInterval(timer);
        onFinishRef.current(true);
      }
    }, 45);
    return () => window.clearInterval(timer);
  }, [open, started]);

  const progress = Math.min(1, elapsed / TARGET_SEC);
  const tauntIdx = !started
    ? 0
    : Math.min(TAUNTS.length - 1, 1 + Math.floor(progress * (TAUNTS.length - 1)));
  const sprite =
    progress > 0.72
      ? "./pets/maltese/shy.webp"
      : progress > 0.35
        ? "./pets/maltese/yandere.webp"
        : "./pets/maltese/tsundere.webp";
  const circ = 2 * Math.PI * 52;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex flex-col items-center justify-center rounded-[22px] bg-[#0d0610]/92 p-5 backdrop-blur-xl select-none"
        >
          <button
            onClick={onCancel}
            className="absolute top-3.5 right-3.5 rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
            title="退出对视"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="mb-1 flex items-center gap-1.5 text-[14px] font-semibold text-rose-100">
            <Eye className="h-4 w-4 text-rose-400" />
            <span>10 秒眼神对视赌约</span>
          </div>
          <p className="mb-5 text-center text-[11px] text-zinc-400">
            鼠标停在他身上盯满 10 秒：赢了获 <span className="text-amber-200">1 轮真话契约</span>，输了盖 <span className="text-rose-400">归属红章</span>
          </p>

          <motion.div
            animate={{ x: drift.x, y: drift.y }}
            transition={{ type: "spring", stiffness: 120, damping: 16 }}
            onMouseEnter={() => {
              insideRef.current = true;
              if (!started) setStarted(true);
            }}
            onMouseLeave={() => {
              insideRef.current = false;
            }}
            className="relative flex h-44 w-44 cursor-crosshair items-center justify-center rounded-full"
          >
            <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full -rotate-90">
              <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="4" />
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke={progress > 0.7 ? "#f5d08a" : "#f43f5e"}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={circ * (1 - progress)}
              />
            </svg>
            <img
              src={sprite}
              alt="六本豆"
              draggable={false}
              className="h-32 w-32 object-contain drop-shadow-[0_12px_28px_rgba(225,29,72,0.45)]"
            />
          </motion.div>

          <div className="mt-4 text-[22px] font-bold tabular-nums text-rose-100">
            {elapsed.toFixed(1)}s <span className="text-[12px] font-normal text-zinc-500">/ 10.0s</span>
          </div>
          <div className="mt-2 min-h-[20px] text-center text-[12px] text-rose-200/90">
            “{TAUNTS[tauntIdx]}”
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
