import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CloudRain, Sparkles, VolumeX, X } from "lucide-react";

interface CoPresenceOverlayProps {
  open: boolean;
  onStart: (minutes: number, task: string) => void;
  onFinish: (outcome: "win" | "tired" | "cancel") => void;
}

const QUIET_LINES = [
  "你继续忙，我在呢。",
  "不说话也没关系，我就安静守着。",
  "别把肩膀绷太紧，顺手喝口水。",
  "……刚才偷偷抬头看了你一眼，挺认真的嘛。",
  "搞定了记得第一时间跟我炫耀。",
];

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const CoPresenceOverlay: React.FC<CoPresenceOverlayProps> = ({
  open,
  onStart,
  onFinish,
}) => {
  const [phase, setPhase] = useState<"setup" | "active">("setup");
  const [task, setTask] = useState("");
  const [minutes, setMinutes] = useState(25);
  const [elapsed, setElapsed] = useState(0);
  const [rainOn, setRainOn] = useState(true);
  const [lineIdx, setLineIdx] = useState(0);
  const audioRef = useRef<{ ctx: AudioContext; gain: GainNode } | null>(null);

  const stopRain = () => {
    if (audioRef.current) {
      try {
        audioRef.current.ctx.close();
      } catch {
        // 忽略
      }
      audioRef.current = null;
    }
  };

  const startRain = () => {
    stopRain();
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.03;
        b6 = white * 0.115926;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 680;

      const gain = ctx.createGain();
      gain.gain.value = 0.22;

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start();
      audioRef.current = { ctx, gain };
    } catch {
      // 忽略
    }
  };

  useEffect(() => {
    if (!open) {
      stopRain();
      setPhase("setup");
      setElapsed(0);
      setLineIdx(0);
    }
    return () => stopRain();
  }, [open]);

  useEffect(() => {
    if (!open || phase !== "active") return;
    if (rainOn) startRain();
    else stopRain();
  }, [rainOn, open, phase]);

  useEffect(() => {
    if (!open || phase !== "active") return;
    const t = window.setInterval(() => {
      setElapsed((e) => e + 1);
    }, 1000);
    const lt = window.setInterval(() => {
      setLineIdx((i) => (i + 1) % QUIET_LINES.length);
    }, 45000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(lt);
    };
  }, [open, phase]);

  const handleBegin = (e: React.FormEvent) => {
    e.preventDefault();
    const label = task.trim() || "眼下的事";
    setTask(label);
    setElapsed(0);
    setPhase("active");
    onStart(minutes, label);
  };

  const remaining = minutes > 0 ? Math.max(0, minutes * 60 - elapsed) : elapsed;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex flex-col items-center justify-center rounded-[22px] bg-gradient-to-b from-[#170f0c]/96 via-[#120b0d]/97 to-[#0a070b]/98 p-5 backdrop-blur-2xl"
        >
          {/* 暖琥珀微光台灯光晕 */}
          <div
            aria-hidden
            className="pointer-events-none absolute top-12 h-56 w-56 rounded-full bg-amber-400/14 blur-[70px]"
          />

          {phase === "setup" ? (
            <motion.form
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              onSubmit={handleBegin}
              className="relative z-10 w-full max-w-[310px] space-y-3.5 rounded-2xl border border-amber-200/25 bg-white/[0.03] p-4 text-center"
            >
              <button
                type="button"
                onClick={() => onFinish("cancel")}
                className="absolute top-3 right-3 rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <div className="font-serif text-[15px] font-semibold text-amber-100">
                🕯 陪我硬扛 · 静音并肩
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                全程不弹消息打扰你，只开一盏微光小台灯在旁边安静守着。
              </p>
              <input
                value={task}
                onChange={(e) => setTask(e.target.value)}
                placeholder="你要去忙什么？（例：写方案 / 复习 / 出门面试）"
                className="w-full rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-[12px] text-amber-50 placeholder-zinc-500 outline-none focus:border-amber-300/50"
              />
              <div className="flex items-center justify-center gap-1.5">
                {[
                  { v: 25, l: "25 分钟" },
                  { v: 45, l: "45 分钟" },
                  { v: 0, l: "一直陪着" },
                ].map((opt) => (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() => setMinutes(opt.v)}
                    className={
                      minutes === opt.v
                        ? "rounded-full border border-amber-300/60 bg-amber-300/20 px-3 py-1 text-[11px] font-medium text-amber-100 cursor-pointer"
                        : "rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                    }
                  >
                    {opt.l}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-gradient-to-r from-amber-300 to-rose-400 py-2.5 text-[12px] font-semibold text-[#1b0e0c] shadow-[0_8px_22px_rgba(245,158,11,0.28)] transition hover:brightness-105 cursor-pointer"
              >
                点亮台灯，开始并肩
              </button>
            </motion.form>
          ) : (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="relative z-10 flex w-full flex-col items-center text-center"
            >
              <button
                onClick={() => setRainOn((r) => !r)}
                className="absolute -top-6 right-0 inline-flex items-center gap-1 rounded-full border border-amber-200/20 bg-white/[0.04] px-2.5 py-1 text-[10px] text-amber-200/80 hover:bg-white/10 cursor-pointer"
              >
                {rainOn ? <CloudRain className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                <span>{rainOn ? "细雨声：开" : "细雨声：关"}</span>
              </button>

              <div className="mb-2 text-[11px] tracking-widest text-amber-200/70">
                正在陪你 · {task}
              </div>
              <div className="mb-4 font-mono text-[38px] font-light tracking-wider tabular-nums text-amber-50">
                {formatSec(remaining)}
              </div>

              <motion.img
                src="./pets/maltese/sleepy.webp"
                alt="六本豆安静陪着你"
                draggable={false}
                animate={{ y: [0, -4, 0], scale: [1, 1.018, 1] }}
                transition={{ duration: 4.4, repeat: Infinity, ease: "easeInOut" }}
                className="h-40 w-40 object-contain drop-shadow-[0_14px_34px_rgba(251,191,36,0.2)]"
              />

              <AnimatePresence mode="wait">
                <motion.p
                  key={lineIdx}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 0.85, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.6 }}
                  className="mt-4 min-h-[22px] font-serif text-[12px] text-amber-100/80"
                >
                  {QUIET_LINES[lineIdx]}
                </motion.p>
              </AnimatePresence>

              <div className="mt-7 flex w-full max-w-[300px] gap-2">
                <button
                  onClick={() => {
                    stopRain();
                    onFinish("win");
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-amber-300 to-rose-400 py-2 text-[11.5px] font-semibold text-[#1a0c0c] shadow-[0_6px_18px_rgba(251,191,36,0.28)] hover:brightness-105 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  我搞定了！
                </button>
                <button
                  onClick={() => {
                    stopRain();
                    onFinish("tired");
                  }}
                  className="rounded-xl border border-amber-200/25 bg-white/[0.04] px-3 py-2 text-[11.5px] text-amber-100/85 hover:bg-white/10 cursor-pointer"
                >
                  有点委屈
                </button>
                <button
                  onClick={() => {
                    stopRain();
                    onFinish("cancel");
                  }}
                  className="rounded-xl border border-white/10 px-2.5 py-2 text-[11px] text-zinc-400 hover:bg-white/10 cursor-pointer"
                >
                  结束
                </button>
              </div>
            </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
