import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { RoamerFrame } from "../lib/v7Types";

const DEFAULT_FRAME: RoamerFrame = {
  state: "patrol",
  facing: -1,
  mood: "tsundere",
  bpm: 78,
  squash_x: 1,
  squash_y: 1,
  swing_deg: 0,
  gaze_x: 0,
  gaze_y: 0,
  bubble: null,
  bubble_seq: 0,
  carrying_note: false,
  note_text: null,
  paw_seq: 0,
  asleep: false,
  listening: false,
  bundle: false,
  yarn_x: null,
  yarn_y: null,
};

interface PawPrint {
  id: number;
  offsetX: number;
}

export const RoamerOverlay: React.FC = () => {
  const [frame, setFrame] = useState<RoamerFrame>(DEFAULT_FRAME);
  const [paws, setPaws] = useState<PawPrint[]>([]);
  const lastPawRef = useRef<number>(0);
  const downTimeRef = useRef<number>(0);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const init = async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        unlisten = await listen<RoamerFrame>("roamer-frame", (ev) => {
          const f = ev.payload;
          setFrame(f);
          if (
            f.paw_seq !== lastPawRef.current &&
            (f.state === "patrol" || f.state === "runaway" || f.state === "yarn")
          ) {
            lastPawRef.current = f.paw_seq;
            const id = f.paw_seq;
            const offsetX = f.facing >= 0 ? -42 - (id % 2) * 14 : 42 + (id % 2) * 14;
            setPaws((prev) => [...prev.slice(-3), { id, offsetX }]);
            window.setTimeout(() => {
              setPaws((prev) => prev.filter((p) => p.id !== id));
            }, 1400);
          }
        });
      } catch {
        // 预览模式
      }
    };
    void init();
    return () => unlisten?.();
  }, []);

  const handleMouseDown = async (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    downTimeRef.current = Date.now();
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("roamer_set_drag", { dragging: true });
    } catch {
      // ignore
    }
  };

  const handleMouseUp = async () => {
    const held = Date.now() - downTimeRef.current;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("roamer_set_drag", { dragging: false });
      if (held < 210) {
        await invoke("roamer_click");
      }
    } catch {
      // ignore
    }
  };

  const handleDoubleClick = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("focus_main_window");
    } catch {
      // ignore
    }
  };

  const handleContextMenu = async (e: React.MouseEvent) => {
    e.preventDefault();
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("throw_roamer_yarn");
    } catch {
      // ignore
    }
  };

  const spriteMood = frame.asleep
    ? "sleepy"
    : frame.state === "dragged" || frame.state === "runaway"
      ? "pout"
      : frame.state === "yarn"
        ? "happy"
        : ["happy", "pout", "shy", "sleepy", "tsundere", "yandere"].includes(frame.mood)
          ? frame.mood
          : "tsundere";

  // 眼神/头部跟随真实鼠标光标微偏转
  const headTilt = Math.max(-9, Math.min(9, frame.gaze_x * 9));
  const gazeShiftX = frame.gaze_x * 3.5;
  const gazeShiftY = frame.gaze_y * 2.5;
  const beatDur = `${Math.max(0.45, Math.min(1.3, 60 / Math.max(55, frame.bpm))).toFixed(2)}s`;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-transparent select-none">
      {/* 巡逻发光肉垫脚印（窗口内淡出） */}
      <AnimatePresence>
        {paws.map((p) => (
          <motion.div
            key={p.id}
            initial={{ opacity: 0.78, scale: 0.85 }}
            animate={{ opacity: 0, scale: 0.55 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.35 }}
            style={{
              left: 160 + p.offsetX - 8,
              top: 176,
            }}
            className="pointer-events-none absolute text-[12px] text-rose-300/90 drop-shadow-[0_0_6px_rgba(244,63,94,0.85)]"
          >
            🐾
          </motion.div>
        ))}
      </AnimatePresence>

      {/* 小狗上方迷你吐槽气泡 */}
      <AnimatePresence>
        {frame.bubble && (
          <motion.div
            key={frame.bubble_seq}
            initial={{ opacity: 0, y: 8, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.92 }}
            style={{ left: "50%", top: 18, transform: "translateX(-50%)" }}
            className="pointer-events-none absolute z-20 max-w-[230px] rounded-2xl border border-rose-400/50 bg-[#190b18]/92 px-3 py-1.5 text-center text-[11px] leading-snug text-rose-50 shadow-[0_8px_24px_rgba(225,29,72,0.35)] backdrop-blur-md"
          >
            {frame.bubble}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 脚底接地柔和阴影 */}
      {frame.state !== "dragged" && (
        <div
          aria-hidden
          style={{
            left: 128,
            top: 182,
            width: 64,
            height: 11,
            opacity: frame.state === "jump" ? 0.25 : 0.55,
          }}
          className="pointer-events-none absolute rounded-full bg-black/80 blur-[4px] transition-opacity"
        />
      )}

      {/* 活体物理小狗本体（脚底锚点：x=160, y=188） */}
      <div
        onMouseDown={(e) => void handleMouseDown(e)}
        onMouseUp={() => void handleMouseUp()}
        onDoubleClick={() => void handleDoubleClick()}
        onContextMenu={(e) => void handleContextMenu(e)}
        style={{
          left: 160 - 52,
          top: 188 - 102,
          width: 104,
          height: 104,
          transformOrigin: frame.state === "dragged" ? "50% 18%" : "50% 96%",
          transform: `translate(${gazeShiftX.toFixed(1)}px, ${gazeShiftY.toFixed(1)}px) rotate(${(
            frame.swing_deg + (frame.state === "dragged" ? 0 : headTilt * 0.45)
          ).toFixed(1)}deg) scale(${(frame.facing * frame.squash_x).toFixed(3)}, ${frame.squash_y.toFixed(3)})`,
          transition: frame.state === "dragged" ? "transform 40ms linear" : "transform 90ms ease-out",
        }}
        className="absolute z-10 cursor-grab active:cursor-grabbing"
        title="点击摸头/挽留 · 右键丢毛线球 · 按住拎后颈 · 双击回主窗"
      >
        <img
          src={`./pets/maltese/${spriteMood}.webp`}
          alt="六本豆巡逻中"
          draggable={false}
          style={{
            animation: frame.state === "perch" ? `petBreathe ${beatDur} ease-in-out infinite` : undefined,
          }}
          className="h-full w-full object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.62)]"
        />

        {/* 眼神跟随微光点 */}
        {!frame.asleep && frame.state !== "dragged" && (
          <span
            aria-hidden
            style={{
              left: `${48 + frame.gaze_x * frame.facing * 5}%`,
              top: `${34 + frame.gaze_y * 3}%`,
            }}
            className="pointer-events-none absolute h-1 w-1 rounded-full bg-amber-100/80 shadow-[0_0_6px_#fde68a]"
          />
        )}

        {/* 离家出走迷你红波点小包袱 */}
        {frame.bundle && (
          <motion.svg
            viewBox="0 0 36 32"
            animate={{ rotate: [-6, 6, -6] }}
            transition={{ duration: 1.1, repeat: Infinity }}
            className="pointer-events-none absolute top-[30%] left-[2%] h-8 w-9 drop-shadow-[0_3px_6px_rgba(0,0,0,0.65)]"
          >
            <line x1="34" y1="18" x2="6" y2="8" stroke="#b45309" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="10" cy="18" r="8" fill="#be123c" stroke="#fecdd3" strokeWidth="1" />
            <circle cx="8" cy="16" r="1.4" fill="#ffe4e6" />
            <circle cx="13" cy="19" r="1.3" fill="#ffe4e6" />
            <circle cx="9" cy="22" r="1.1" fill="#ffe4e6" />
            <path d="M 8 10 Q 10 6 13 10" fill="none" stroke="#9f1239" strokeWidth="1.6" />
          </motion.svg>
        )}

        {/* 叼着的发光暗红纸团 */}
        {frame.carrying_note && (
          <motion.span
            animate={{ y: [0, -2, 0], rotate: [-8, 8, -8] }}
            transition={{ duration: 1.4, repeat: Infinity }}
            className="absolute top-[52%] right-[14%] flex h-5 w-5 items-center justify-center rounded-full border border-amber-200/80 bg-rose-600 text-[10px] shadow-[0_0_12px_rgba(244,63,94,0.9)]"
          >
            ✉
          </motion.span>
        )}
      </div>

      {/* 弹跳红毛线球 */}
      {typeof frame.yarn_x === "number" && typeof frame.yarn_y === "number" && (
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 1.2, repeat: Infinity, ease: "linear" }}
          style={{
            left: frame.yarn_x - 13,
            top: frame.yarn_y - 13,
            width: 26,
            height: 26,
          }}
          className="pointer-events-none absolute z-20 flex items-center justify-center rounded-full border border-rose-200/70 bg-gradient-to-br from-rose-400 via-rose-600 to-rose-900 text-[15px] shadow-[0_6px_14px_rgba(225,29,72,0.75)]"
        >
          🧶
        </motion.div>
      )}

      {/* 全屏打盹 ZZZ / 听歌踏歌音符 ♪ */}
      {frame.asleep ? (
        <motion.div
          animate={{ y: [0, -14], opacity: [0.9, 0] }}
          transition={{ duration: 1.8, repeat: Infinity }}
          style={{ left: 184, top: 88 }}
          className="pointer-events-none absolute font-serif text-[12px] font-bold text-indigo-200/90"
        >
          zZ
        </motion.div>
      ) : frame.listening && (
        <motion.div
          animate={{ y: [0, -14, -18], x: [0, 6, -3], opacity: [0.95, 0.9, 0] }}
          transition={{ duration: 1.5, repeat: Infinity }}
          style={{ left: 192, top: 82 }}
          className="pointer-events-none absolute text-[15px] text-amber-200 drop-shadow-[0_0_8px_rgba(251,191,36,0.9)]"
        >
          ♪
        </motion.div>
      )}
    </div>
  );
};
