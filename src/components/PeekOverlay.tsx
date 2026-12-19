import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useTauriEvents } from "../lib/useTauriEvents";
import { PetSoundEngine } from "../pet/soundFx";

interface PeekPayload {
  line: string;
  mood: string;
  seq: number;
}

export const PeekOverlay: React.FC = () => {
  const [payload, setPayload] = useState<PeekPayload | null>(null);
  const [phase, setPhase] = useState<"hidden" | "peeking" | "dodging">("hidden");
  const autoHideRef = useRef<number | null>(null);
  const dodgeRef = useRef<number | null>(null);
  const seqRef = useRef<number>(0);

  const clearTimers = () => {
    if (autoHideRef.current) {
      window.clearTimeout(autoHideRef.current);
      autoHideRef.current = null;
    }
    if (dodgeRef.current) {
      window.clearTimeout(dodgeRef.current);
      dodgeRef.current = null;
    }
  };

  const dismiss = async (openMain: boolean, caught: boolean) => {
    clearTimers();
    setPhase("hidden");
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("dismiss_peek", { openMain, caught });
    } catch {
      // 忽略
    }
  };

  const showPayload = (p: PeekPayload) => {
    if (!p || p.seq === seqRef.current) return;
    seqRef.current = p.seq;
    clearTimers();
    setPayload(p);
    setPhase("peeking");
    PetSoundEngine.shared().playEdgePeekWhisper(0.82);
    // 11 秒无人理睬则悄悄缩回屏幕边缘
    autoHideRef.current = window.setTimeout(() => {
      setPhase("hidden");
      window.setTimeout(() => {
        void dismiss(false, false);
      }, 360);
    }, 11000);
  };

  useTauriEvents({
    "peek-show": (ev) => {
      showPayload(ev.payload as PeekPayload);
    },
  });

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const existing = await invoke<PeekPayload | null>("get_pending_peek");
        if (!cancelled && existing) showPayload(existing);
      } catch {
        // 预览模式
      }
    };
    void init();
    return () => {
      cancelled = true;
      clearTimers();
    };
  }, []);

  const handleMouseCatch = () => {
    if (phase !== "peeking") return;
    clearTimers();
    setPhase("dodging");
    dodgeRef.current = window.setTimeout(() => {
      setPhase("hidden");
      window.setTimeout(() => {
        void dismiss(false, true);
      }, 320);
    }, 480);
  };

  const sprite =
    phase === "dodging"
      ? "./pets/maltese/shy.webp"
      : payload?.mood === "yandere"
        ? "./pets/maltese/yandere.webp"
        : "./pets/maltese/tsundere.webp";

  return (
    <div className="relative flex h-screen w-screen items-center justify-end overflow-hidden bg-transparent select-none">
      <AnimatePresence>
        {payload && phase !== "hidden" && (
          <motion.div
            key={payload.seq}
            initial={{ x: 260, opacity: 0 }}
            animate={{ x: phase === "dodging" ? 28 : 0, opacity: 1 }}
            exit={{ x: 260, opacity: 0 }}
            transition={{ type: "spring", stiffness: 290, damping: 24 }}
            className="flex items-center justify-end"
          >
            {/* 左侧暗红小气泡（点击直接唤醒主窗口） */}
            <motion.button
              type="button"
              onClick={() => void dismiss(true, false)}
              initial={{ opacity: 0, scale: 0.88, x: 16 }}
              animate={{ opacity: 1, scale: 1, x: 0 }}
              transition={{ delay: 0.14, type: "spring", stiffness: 320, damping: 24 }}
              className="z-10 mr-[-10px] max-w-[164px] cursor-pointer rounded-2xl rounded-br-sm border border-rose-400/50 bg-[#180a16]/94 px-3 py-2 text-left text-[11.5px] leading-snug text-rose-50 shadow-[0_10px_28px_rgba(225,29,72,0.38)] backdrop-blur-xl transition hover:border-rose-300"
              title="点击打开六本豆"
            >
              {phase === "dodging" ? "被、被发现了！！才没偷看你！" : payload.line}
            </motion.button>

            {/* 贴着显示器最右侧边缘侧身探头的马尔济斯 */}
            <motion.img
              src={sprite}
              alt="六本豆偷看"
              draggable={false}
              onMouseEnter={handleMouseCatch}
              onClick={() => void dismiss(true, false)}
              animate={
                phase === "dodging"
                  ? { rotate: 12, x: 42, scale: 0.96 }
                  : { rotate: -22, x: 34, y: [0, -3, 0] }
              }
              transition={
                phase === "dodging"
                  ? { duration: 0.22 }
                  : { y: { duration: 2.6, repeat: Infinity, ease: "easeInOut" }, duration: 0.3 }
              }
              className="h-[118px] w-[118px] shrink-0 cursor-pointer object-contain drop-shadow-[0_10px_22px_rgba(0,0,0,0.75)]"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
