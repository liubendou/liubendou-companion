import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { RoamerFrame } from "../lib/v7Types";
import type { PortalTransitionPayload, SpatialAudioPayload } from "../lib/v14Types";
import { useTauriEvents } from "../lib/useTauriEvents";
import { PetSoundEngine } from "../pet/soundFx";
import { updateSpatialAudioState } from "../pet/spatialAudio";

export type RoamerExtendedState =
  | RoamerFrame["state"]
  | "ledge_hang"
  | "wall_peek"
  | "hide_seek";

export interface RoamerFrameV12 extends Omit<RoamerFrame, "state"> {
  state: RoamerExtendedState;
  mode?: RoamerExtendedState | string;
  peeking_part?: "ear" | "tail" | null;
  hide_progress?: number;
  hide_revealed?: boolean;
  ledge_danger?: number;
  audio_beat?: boolean;
  audio_peak?: number;
}

const DEFAULT_FRAME: RoamerFrameV12 = {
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
  peeking_part: null,
  hide_progress: 0,
  hide_revealed: false,
  ledge_danger: 0,
  audio_beat: false,
  audio_peak: 0,
};

interface PawPrint {
  id: number;
  offsetX: number;
}

export const RoamerOverlay: React.FC = () => {
  const [frame, setFrame] = useState<RoamerFrameV12>(DEFAULT_FRAME);
  const [paws, setPaws] = useState<PawPrint[]>([]);
  const [docHidden, setDocHidden] = useState(false);
  const [beatPulseSeq, setBeatPulseSeq] = useState(0);
  const [portal, setPortal] = useState<PortalTransitionPayload | null>(null);
  const lastPawRef = useRef<number>(0);
  const downTimeRef = useRef<number>(0);
  const portalTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      if (portalTimerRef.current) window.clearTimeout(portalTimerRef.current);
    };
  }, []);

  useTauriEvents({
    "pet-spatial-audio": (ev) => {
      const p = ev.payload as SpatialAudioPayload | undefined;
      if (p) updateSpatialAudioState(p);
    },
    "portal-transition": (ev) => {
      const p = ev.payload as PortalTransitionPayload | undefined;
      if (!p) return;
      if (portalTimerRef.current) {
        window.clearTimeout(portalTimerRef.current);
        portalTimerRef.current = null;
      }
      setPortal(p);
      if (p.phase === "depart") {
        PetSoundEngine.shared().playPortalPop(p.edge, false);
      } else if (p.phase === "arrived") {
        PetSoundEngine.shared().playPortalPop(p.edge, true);
        portalTimerRef.current = window.setTimeout(() => setPortal(null), 900);
      } else if (p.phase === "timeout_bonk") {
        PetSoundEngine.shared().playPortalBonk(p.edge);
        portalTimerRef.current = window.setTimeout(() => setPortal(null), 1750);
      }
    },
    "roamer-frame": (ev) => {
      const f = ev.payload as RoamerFrameV12;
      setFrame(f);
      if (f.audio_beat || (typeof f.audio_peak === "number" && f.audio_peak > 0.08)) {
        setBeatPulseSeq((s) => s + 1);
      }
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
    },
  });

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

  const activeMode: RoamerExtendedState =
    frame.mode === "ledge_hang" || frame.mode === "wall_peek" || frame.mode === "hide_seek"
      ? frame.mode
      : frame.state;
  const isLedgeHang = activeMode === "ledge_hang";
  const isWallPeek = activeMode === "wall_peek";
  const isHideSeek = activeMode === "hide_seek";
  const isHideRevealed = isHideSeek && Boolean(frame.hide_revealed);
  const hideProgress = Math.max(0, Math.min(1, frame.hide_progress ?? 0));
  const ledgeDanger = Math.max(0, Math.min(1, frame.ledge_danger ?? 0));
  const audioPeak = Math.max(0, Math.min(1, frame.audio_peak ?? 0));
  const showAudioRing = !docHidden && (Boolean(frame.audio_beat) || audioPeak > 0.08);
  const peekPart = frame.peeking_part ?? "ear";

  const spriteMood = frame.asleep
    ? "sleepy"
    : isHideRevealed
      ? "shy"
      : isLedgeHang || frame.state === "dragged" || frame.state === "runaway"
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

  // 剪裁遮罩：wall_peek 露半张脸；hide_seek 未揭晓时只露 32% 耳尖或尾尖
  const spriteClipPath = isWallPeek
    ? frame.facing >= 0
      ? "inset(0 44% 0 0)"
      : "inset(0 0 0 44%)"
    : isHideSeek && !isHideRevealed
      ? peekPart === "tail"
        ? frame.facing >= 0
          ? "inset(36% 68% 6% 0)"
          : "inset(36% 0 6% 68%)"
        : "inset(0 18% 68% 18%)"
      : "inset(0 0 0 0)";

  const ringRadius = 15;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - hideProgress);

  const portalPhase = portal?.phase ?? null;
  const portalEdge = portal?.edge ?? "right";
  const portalDir = portalEdge === "right" ? 1 : -1;
  const portalSqueeze = Math.max(0, Math.min(1, portal?.squeeze ?? 0));
  const isPortalSqueeze = portalPhase === "squeeze";
  const isPortalDepart = portalPhase === "depart";
  const isPortalInPhone = portalPhase === "in_phone";
  const isPortalBonk = portalPhase === "timeout_bonk";
  const isPortalReturning = portalPhase === "returning";
  const isPortalArrived = portalPhase === "arrived";

  const portalShiftX = isPortalSqueeze
    ? portalDir * (12 + portalSqueeze * 42)
    : isPortalDepart || isPortalInPhone
      ? portalDir * 124
      : isPortalReturning
        ? portalDir * 72
        : 0;
  const portalScaleX = isPortalSqueeze
    ? 1 - portalSqueeze * 0.56
    : isPortalDepart
      ? 0.28
      : isPortalBonk
        ? 0.84
        : 1;
  const portalScaleY = isPortalSqueeze
    ? 1 + portalSqueeze * 0.34
    : isPortalDepart
      ? 1.32
      : isPortalBonk
        ? 1.16
        : 1;
  const portalSkewY = isPortalSqueeze ? portalDir * portalSqueeze * -14 : 0;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-transparent select-none">
      {/* v0.14.0 穿屏玻璃裂隙边缘光晕 */}
      <AnimatePresence>
        {portal && (
          <motion.div
            key={`rift-${portal.portal_id}-${portalEdge}`}
            initial={{ opacity: 0, scaleY: 0.2 }}
            animate={{
              opacity: isPortalArrived ? 0.2 : isPortalInPhone ? 0.72 : 0.96,
              scaleY: isPortalBonk ? 1.15 : 1,
            }}
            exit={{ opacity: 0, scaleY: 0.15 }}
            transition={{ duration: 0.24 }}
            style={{
              [portalEdge]: 0,
              top: "14%",
              bottom: "10%",
              width: 18,
              background:
                portalEdge === "right"
                  ? "linear-gradient(270deg, rgba(251,113,133,0.95), rgba(251,191,36,0.45) 45%, transparent)"
                  : "linear-gradient(90deg, rgba(251,113,133,0.95), rgba(251,191,36,0.45) 45%, transparent)",
            }}
            className="pointer-events-none absolute z-30 rounded-full blur-[2px]"
          />
        )}
      </AnimatePresence>

      {/* 钻进手机后的边缘小信标 */}
      <AnimatePresence>
        {isPortalInPhone && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            style={{
              [portalEdge]: 12,
              top: 112,
            }}
            className="pointer-events-none absolute z-30 flex items-center gap-1.5 rounded-full border border-rose-300/60 bg-[#1c0c1f]/90 px-2.5 py-1 text-[10px] font-medium text-rose-100 shadow-[0_0_16px_rgba(244,63,94,0.5)] backdrop-blur-md"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            已钻进手机
          </motion.div>
        )}
      </AnimatePresence>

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

      {/* 悬崖倒挂危险提示条 */}
      <AnimatePresence>
        {isLedgeHang && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            style={{ left: "50%", top: 58, transform: "translateX(-50%)" }}
            className="pointer-events-none absolute z-30 flex flex-col items-center gap-1"
          >
            <span className="rounded-full border border-rose-300/65 bg-rose-950/90 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-rose-100">
              快托一把！
            </span>
            <div className="h-1.5 w-24 overflow-hidden rounded-full border border-rose-300/40 bg-black/60">
              <div
                style={{
                  transform: `scaleX(${ledgeDanger})`,
                  transformOrigin: "left",
                }}
                className="h-full w-full bg-gradient-to-r from-amber-300 via-rose-400 to-red-600 transition-transform duration-100"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 脚底音频踩点轻盈声波脉冲环（纯 CSS，零 shadowBlur，隐藏时停帧） */}
      {showAudioRing && (
        <span
          key={beatPulseSeq}
          aria-hidden
          style={{
            left: 122,
            top: 172,
            width: 76,
            height: 22,
            transform: `scale(${(0.92 + audioPeak * 0.65).toFixed(3)})`,
            opacity: Math.max(0.28, Math.min(0.85, 0.3 + audioPeak * 0.6)),
          }}
          className="pointer-events-none absolute z-0 rounded-full border border-amber-300/75 transition-transform duration-150 ease-out"
        />
      )}

      {/* 脚底接地柔和阴影 */}
      {frame.state !== "dragged" && !isLedgeHang && (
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
      <motion.div
        onMouseDown={(e) => void handleMouseDown(e)}
        onMouseUp={() => void handleMouseUp()}
        onDoubleClick={() => void handleDoubleClick()}
        onContextMenu={(e) => void handleContextMenu(e)}
        animate={
          isPortalBonk
            ? { x: [0, -portalDir * 30, -portalDir * 10, -portalDir * 18, 0], rotate: [0, -portalDir * 16, portalDir * 8, -portalDir * 6, 0] }
            : isPortalArrived
              ? { scale: [0.72, 1.18, 1], x: [portalDir * 38, -portalDir * 10, 0] }
              : isHideRevealed
                ? { scale: [0.88, 1.18, 1], y: [8, -16, 0] }
                : isLedgeHang && !docHidden
                  ? { y: [0, 3, -1, 2, 0] }
                  : undefined
        }
        transition={
          isPortalBonk
            ? { duration: 0.56, ease: "easeOut" }
            : isPortalArrived
              ? { type: "spring", stiffness: 460, damping: 16 }
              : isHideRevealed
                ? { type: "spring", stiffness: 520, damping: 18 }
                : isLedgeHang
                  ? { duration: 0.32, repeat: Infinity, ease: "easeInOut" }
                  : undefined
        }
        style={{
          left: 160 - 52,
          top: isLedgeHang ? 88 : 188 - 102,
          width: 104,
          height: 104,
          opacity: isPortalInPhone ? 0 : isPortalDepart ? 0.16 : 1,
          transformOrigin: frame.state === "dragged" || isLedgeHang ? "50% 18%" : "50% 96%",
          transform: `translate(${(gazeShiftX + portalShiftX).toFixed(1)}px, ${gazeShiftY.toFixed(1)}px) skewY(${portalSkewY.toFixed(1)}deg) rotate(${(
            frame.swing_deg + (frame.state === "dragged" || isLedgeHang ? 0 : headTilt * 0.45)
          ).toFixed(1)}deg) scale(${(frame.facing * frame.squash_x * portalScaleX).toFixed(3)}, ${(frame.squash_y * portalScaleY).toFixed(3)})`,
          transition:
            isPortalSqueeze || isPortalDepart || isPortalReturning
              ? "transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out"
              : frame.state === "dragged"
                ? "transform 40ms linear"
                : "transform 90ms ease-out",
        }}
        className="absolute z-10 cursor-grab active:cursor-grabbing"
        title="点击摸头/挽留 · 右键丢毛线球 · 按住拎后颈 · 双击回主窗"
      >
        {/* 悬崖倒挂：双爪紧抠上沿 + 短腿高频乱蹬 */}
        {isLedgeHang && (
          <>
            <div
              aria-hidden
              className="pointer-events-none absolute -top-2 left-1/2 z-20 flex -translate-x-1/2 gap-7"
            >
              <span className="h-3.5 w-4 rounded-b-full border border-rose-200/80 bg-white" />
              <span className="h-3.5 w-4 rounded-b-full border border-rose-200/80 bg-white" />
            </div>
            <div
              aria-hidden
              className="pointer-events-none absolute bottom-1 left-1/2 z-0 flex -translate-x-1/2 gap-4"
            >
              <motion.span
                animate={docHidden ? undefined : { rotate: [-28, 26, -28] }}
                transition={{ duration: 0.22, repeat: Infinity, ease: "linear" }}
                className="h-4 w-2.5 origin-top rounded-full bg-rose-100/95"
              />
              <motion.span
                animate={docHidden ? undefined : { rotate: [26, -28, 26] }}
                transition={{ duration: 0.22, repeat: Infinity, ease: "linear" }}
                className="h-4 w-2.5 origin-top rounded-full bg-rose-100/95"
              />
            </div>
          </>
        )}

        <img
          src={`./pets/maltese/${spriteMood}.webp`}
          alt="六本豆巡逻中"
          draggable={false}
          style={{
            clipPath: spriteClipPath,
            WebkitClipPath: spriteClipPath,
            animation:
              frame.state === "perch" && !docHidden
                ? `petBreathe ${beatDur} ease-in-out infinite`
                : undefined,
            transition: isHideSeek
              ? isHideRevealed
                ? "clip-path 80ms ease-out"
                : "clip-path 120ms ease-out"
              : undefined,
          }}
          className="h-full w-full object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.62)]"
        />

        {/* 捉迷藏揭晓瞬间：爆红惊跳捂脸态 */}
        {isHideRevealed && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center"
          >
            <div className="mt-2 flex gap-7">
              <span className="h-2.5 w-4 rounded-full bg-rose-500/75 blur-[2px]" />
              <span className="h-2.5 w-4 rounded-full bg-rose-500/75 blur-[2px]" />
            </div>
            <span className="-mt-1 text-[18px] leading-none">🙈</span>
          </div>
        )}

        {/* v0.14.0 穿屏超时撞玻璃：捂鼻子星星眼动画 */}
        {isPortalBonk && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-start pt-1"
          >
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 1.4, repeat: Infinity, ease: "linear" }}
              className="flex gap-5 text-[14px] text-amber-200 drop-shadow-[0_0_8px_rgba(251,191,36,0.9)]"
            >
              <span>✦</span>
              <span>✧</span>
            </motion.div>
            <div className="mt-5 rounded-full border border-rose-300/65 bg-rose-950/90 px-2 py-0.5 text-[10px] font-semibold text-rose-100 shadow-lg">
              呜…撞玻璃了
            </div>
          </div>
        )}

        {/* 眼神跟随微光点 */}
        {!frame.asleep && frame.state !== "dragged" && !isHideSeek && !isWallPeek && (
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
            animate={docHidden ? undefined : { rotate: [-6, 6, -6] }}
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
            animate={docHidden ? undefined : { y: [0, -2, 0], rotate: [-8, 8, -8] }}
            transition={{ duration: 1.4, repeat: Infinity }}
            className="absolute top-[52%] right-[14%] flex h-5 w-5 items-center justify-center rounded-full border border-amber-200/80 bg-rose-600 text-[10px] shadow-[0_0_12px_rgba(244,63,94,0.9)]"
          >
            ✉
          </motion.span>
        )}
      </motion.div>

      {/* 捉迷藏倒计时微环 */}
      {isHideSeek && !isHideRevealed && (
        <div
          aria-hidden
          style={{ left: 160 + 46, top: 82 }}
          className="pointer-events-none absolute z-30 flex h-10 w-10 items-center justify-center rounded-full bg-[#160a18]/80"
        >
          <svg viewBox="0 0 38 38" className="h-9 w-9 -rotate-90">
            <circle
              cx="19"
              cy="19"
              r={ringRadius}
              fill="none"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="2.5"
            />
            <circle
              cx="19"
              cy="19"
              r={ringRadius}
              fill="none"
              stroke="#fb7185"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringDashOffset}
            />
          </svg>
          <span className="absolute text-[9px] font-semibold text-amber-100">
            {peekPart === "tail" ? "尾" : "耳"}
          </span>
        </div>
      )}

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
