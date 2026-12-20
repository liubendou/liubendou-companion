import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useTauriEvents } from "../lib/useTauriEvents";
import type { DreamCapsuleMeta } from "../lib/v15Types";
import { PetSoundEngine } from "../pet/soundFx";

interface StickyNote {
  id: number;
  note_text: string;
  mood: string;
  created_at: string;
  note_kind?: string;
  capsule?: DreamCapsuleMeta | null;
}

export const StickyNoteOverlay: React.FC = () => {
  const [note, setNote] = useState<StickyNote | null>(null);
  const [tearing, setTearing] = useState(false);
  const [tearProgress, setTearProgress] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [sparkling, setSparkling] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const tearProgressRef = useRef(0);

  const updateTearProgress = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    tearProgressRef.current = clamped;
    setTearProgress(clamped);
  };

  const resetCapsuleState = () => {
    setTearing(false);
    updateTearProgress(0);
    setRevealed(false);
    setSparkling(false);
    dragStartRef.current = null;
  };

  useTauriEvents({
    "note-show": (ev) => {
      setNote(ev.payload as StickyNote);
      resetCapsuleState();
    },
  });

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const existing = await invoke<StickyNote | null>("get_active_note");
        if (!cancelled && existing) {
          setNote(existing);
          resetCapsuleState();
        }
      } catch {
        // 预览模式
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTear = () => {
    if (!note || tearing) return;
    setTearing(true);
    const noteId = note.id;
    window.setTimeout(() => {
      setNote(null);
      void import("@tauri-apps/api/core").then(({ invoke }) =>
        invoke("tear_sticky_note", { id: noteId }).catch(() => {})
      );
    }, 360);
  };

  const completePeelReveal = () => {
    if (revealed) return;
    updateTearProgress(1);
    setRevealed(true);
    setSparkling(true);
    PetSoundEngine.shared().playPaperTear(1.0);
    window.setTimeout(() => setSparkling(false), 1100);
  };

  const handleCornerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (revealed) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleCornerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || revealed) return;
    e.stopPropagation();
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const raw = (-dx * 0.78 - dy * 0.72) / 115;
    updateTearProgress(raw);
  };

  const handleCornerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    e.stopPropagation();
    dragStartRef.current = null;
    if (tearProgressRef.current >= 0.52) {
      completePeelReveal();
    } else {
      updateTearProgress(0);
    }
  };

  const kind = note?.note_kind || "text";
  const capsule = note?.capsule?.is_capsule ? note.capsule : null;
  const palette: [string, string, string] = capsule?.palette ?? [
    "#1e293b",
    "#f59e0b",
    "#fde68a",
  ];

  return (
    <div className="flex h-screen w-screen items-center justify-center overflow-hidden bg-transparent p-3 select-none">
      <AnimatePresence>
        {note && !tearing && capsule ? (
          <motion.div
            key={`capsule-${note.id}`}
            initial={{ opacity: 0, y: -28, rotate: -4, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, rotate: revealed ? 0 : -1.5, scale: 1 }}
            exit={{ opacity: 0, y: 60, x: 28, rotate: 14, scale: 0.78 }}
            transition={{ type: "spring", stiffness: 250, damping: 20 }}
            className="relative w-[244px] overflow-visible rounded-md border border-amber-100/40 bg-[#1a1320]/97 p-3.5 pt-5 shadow-[0_22px_52px_rgba(0,0,0,0.78),0_0_28px_rgba(251,191,36,0.18)] backdrop-blur-xl"
            style={{
              backgroundImage: `radial-gradient(circle at 12% 18%, ${palette[0]}55 0%, transparent 56%), radial-gradient(circle at 86% 24%, ${palette[1]}42 0%, transparent 52%), radial-gradient(circle at 50% 90%, ${palette[2]}30 0%, transparent 58%)`,
            }}
          >
            {/* 顶部半透明磨砂胶带（按住可拖动） */}
            <div
              data-tauri-drag-region
              className="absolute -top-2 left-1/2 h-4.5 w-20 -translate-x-1/2 -rotate-2 cursor-grab rounded-[2px] border border-white/25 bg-white/22 shadow-[0_2px_10px_rgba(0,0,0,0.3)] backdrop-blur-md active:cursor-grabbing"
              title="按住胶带可拖动便签"
            />

            {/* 右上角烫印时间戳 */}
            <div className="mb-2 flex items-center justify-between gap-2 text-[9.5px] tracking-wider">
              <span className="flex items-center gap-1 text-amber-200/80">
                <span
                  className="inline-block h-2 w-2 rounded-full border border-white/30"
                  style={{ backgroundColor: palette[1] }}
                />
                昨夜余温
              </span>
              <span className="rounded-full border border-amber-200/40 bg-amber-300/12 px-2 py-0.5 font-serif text-[9px] text-amber-100 tabular-nums">
                {capsule.dawn_stamp}
              </span>
            </div>

            {/* 正文与未揭封折纸水雾罩 */}
            <div className="relative min-h-[106px] overflow-hidden rounded-sm border border-white/10 bg-black/22 p-2.5">
              <p
                className="whitespace-pre-wrap font-serif text-[12.5px] leading-[1.78] text-amber-50/95 transition-opacity duration-300"
                style={{ opacity: revealed ? 1 : 0.16 + tearProgress * 0.72 }}
              >
                {note.note_text}
              </p>

              {/* 揭封星尘微闪烁 */}
              {sparkling && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 z-30 flex items-center justify-around text-amber-200"
                >
                  <motion.span
                    initial={{ opacity: 0, scale: 0.4, y: 8 }}
                    animate={{ opacity: [0, 1, 0], scale: [0.5, 1.3, 0.7], y: -14 }}
                    transition={{ duration: 0.9 }}
                  >
                    ✦
                  </motion.span>
                  <motion.span
                    initial={{ opacity: 0, scale: 0.4, y: 12 }}
                    animate={{ opacity: [0, 1, 0], scale: [0.5, 1.2, 0.6], y: -20 }}
                    transition={{ duration: 1.0, delay: 0.1 }}
                  >
                    ✧
                  </motion.span>
                  <motion.span
                    initial={{ opacity: 0, scale: 0.4, y: 6 }}
                    animate={{ opacity: [0, 1, 0], scale: [0.5, 1.25, 0.6], y: -12 }}
                    transition={{ duration: 0.85, delay: 0.18 }}
                  >
                    ✦
                  </motion.span>
                </div>
              )}

              {/* 未揭封折纸/微透水雾封面（随 tearProgress 动态 3D 翻折） */}
              <AnimatePresence>
                {!revealed && (
                  <motion.div
                    initial={{ opacity: 1 }}
                    exit={{ opacity: 0, scale: 1.06, rotate: -6, y: -18 }}
                    transition={{ duration: 0.36, ease: "easeOut" }}
                    className="absolute inset-0 z-20 flex flex-col items-center justify-center rounded-sm border border-amber-200/28 px-3 text-center backdrop-blur-[7px]"
                    style={{
                      background: `linear-gradient(135deg, ${palette[0]}cc, #1e1326e6 60%, ${palette[1]}99)`,
                      transformOrigin: "0% 0%",
                      transform: `perspective(420px) rotateX(${(tearProgress * 22).toFixed(1)}deg) rotateY(${(-tearProgress * 28).toFixed(1)}deg) translate(${(-tearProgress * 18).toFixed(1)}px, ${(-tearProgress * 14).toFixed(1)}px)`,
                      clipPath: `polygon(0 0, 100% 0, 100% ${(100 - tearProgress * 78).toFixed(1)}%, ${(100 - tearProgress * 82).toFixed(1)}% 100%, 0 100%)`,
                      boxShadow: tearProgress > 0.02 ? "8px 10px 24px rgba(0,0,0,0.65)" : "none",
                      transition: dragStartRef.current ? "none" : "transform 220ms ease-out, clip-path 220ms ease-out",
                    }}
                  >
                    <div className="mb-1 text-[10px] font-semibold tracking-[0.18em] text-amber-200/90">
                      封存的凌晨短笺
                    </div>
                    <p className="text-[11px] leading-snug text-rose-50/88">
                      {capsule.whisper_hint || "从右下角轻轻撕开看看"}
                    </p>
                    <div className="mt-2.5 h-1 w-28 overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-200 to-rose-400"
                        style={{ width: `${Math.round(tearProgress * 100)}%` }}
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* 底部操作区：未揭封提供无障碍「轻撕一角」按钮；揭封后提供「收进记忆」 */}
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-amber-200/15 pt-2">
              <div className="flex items-center gap-1">
                {palette.map((c, idx) => (
                  <span
                    key={`${c}-${idx}`}
                    className="h-2.5 w-2.5 rounded-full border border-white/25"
                    style={{ backgroundColor: c }}
                    title={c}
                  />
                ))}
              </div>
              {revealed ? (
                <button
                  type="button"
                  onClick={handleTear}
                  className="cursor-pointer rounded-full border border-amber-200/45 bg-gradient-to-r from-rose-500/35 to-amber-400/25 px-3 py-1 text-[10.5px] font-medium text-amber-50 transition hover:from-rose-500/55 hover:to-amber-400/40"
                >
                  收进记忆
                </button>
              ) : (
                <button
                  type="button"
                  onClick={completePeelReveal}
                  className="cursor-pointer rounded-full border border-amber-200/45 bg-amber-300/14 px-2.5 py-0.5 text-[10px] font-medium text-amber-100 transition hover:bg-amber-300/25"
                >
                  轻撕一角
                </button>
              )}
            </div>

            {/* 右下角可抓握 3D 呼吸折角（pointerdown → pointermove → pointerup 拖拉手撕） */}
            {!revealed && (
              <div
                onPointerDown={handleCornerPointerDown}
                onPointerMove={handleCornerPointerMove}
                onPointerUp={handleCornerPointerUp}
                onPointerCancel={handleCornerPointerUp}
                title="按住向左上拖拉撕开折角"
                className="absolute right-0 bottom-0 z-30 flex h-11 w-11 cursor-grab touch-none items-end justify-end active:cursor-grabbing"
              >
                <div
                  className="h-8 w-8 animate-pulse rounded-tl-md border-t border-l border-amber-200/65 bg-gradient-to-tl from-[#0d0713]/95 via-amber-100/45 to-amber-200/80 shadow-[-4px_-4px_12px_rgba(251,191,36,0.3)]"
                  style={{
                    transform: `scale(${(1 + tearProgress * 0.45).toFixed(2)})`,
                  }}
                />
              </div>
            )}
          </motion.div>
        ) : note && !tearing && (
          <motion.div
            key={note.id}
            initial={{ opacity: 0, y: -26, rotate: -6, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, rotate: kind === "doodle_news" ? 1.8 : -2.4, scale: 1 }}
            exit={{ opacity: 0, y: 58, x: 26, rotate: 16, scale: 0.78 }}
            transition={{ type: "spring", stiffness: 260, damping: 20 }}
            whileHover={{ rotate: 0, scale: 1.02 }}
            onClick={handleTear}
            className="group relative w-[240px] cursor-pointer rounded-sm border border-amber-200/35 bg-gradient-to-br from-[#2b1a22]/96 via-[#1e1219]/97 to-[#150c12]/98 p-4 pt-5 shadow-[0_18px_42px_rgba(0,0,0,0.72),0_0_24px_rgba(225,29,72,0.18)] backdrop-blur-xl"
            title="点击撕下并收进记忆"
          >
            {/* 顶部 3D 暗红火漆封蜡章（可按住拖动） */}
            <div
              data-tauri-drag-region
              onClick={(e) => e.stopPropagation()}
              className="absolute -top-3.5 left-1/2 flex h-7 w-7 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border border-rose-300/50 bg-gradient-to-br from-rose-600 via-red-700 to-rose-950 font-serif text-[11px] font-bold text-rose-100 shadow-[0_4px_12px_rgba(225,29,72,0.55)] active:cursor-grabbing"
              title="按住火漆可拖动"
            >
              豆
            </div>

            {kind === "doodle_heart" ? (
              <div className="space-y-1.5 text-center">
                <div className="text-[9.5px] tracking-widest text-amber-200/70">
                  灵魂手绘 · 六本豆作
                </div>
                <svg viewBox="0 0 210 92" className="mx-auto h-[88px] w-full">
                  {/* [我] */}
                  <circle cx="38" cy="28" r="11" fill="none" stroke="#fde68a" strokeWidth="2.2" />
                  <circle cx="34" cy="26" r="1.5" fill="#fde68a" />
                  <circle cx="42" cy="26" r="1.5" fill="#fde68a" />
                  <path d="M27 20 L22 10 L32 16 M49 20 L54 10 L44 16" fill="none" stroke="#fde68a" strokeWidth="2" />
                  <line x1="38" y1="39" x2="38" y2="66" stroke="#fde68a" strokeWidth="2.2" strokeLinecap="round" />
                  <line x1="38" y1="47" x2="25" y2="57" stroke="#fde68a" strokeWidth="2.2" strokeLinecap="round" />
                  <line x1="38" y1="47" x2="54" y2="50" stroke="#fde68a" strokeWidth="2.2" strokeLinecap="round" />
                  <text x="38" y="83" textAnchor="middle" fill="#fde68a" fontSize="11">我</text>

                  {/* 爱心 */}
                  <path
                    d="M72 44 C64 32, 82 24, 86 36 C90 24, 108 32, 100 44 L86 58 Z"
                    fill="#f43f5e"
                    stroke="#fecdd3"
                    strokeWidth="1.4"
                  />

                  {/* [你] */}
                  <circle cx="128" cy="28" r="11" fill="none" stroke="#fecdd3" strokeWidth="2.2" />
                  <circle cx="124" cy="26" r="1.5" fill="#fecdd3" />
                  <circle cx="132" cy="26" r="1.5" fill="#fecdd3" />
                  <line x1="128" y1="39" x2="128" y2="66" stroke="#fecdd3" strokeWidth="2.2" strokeLinecap="round" />
                  <line x1="128" y1="47" x2="112" y2="50" stroke="#fecdd3" strokeWidth="2.2" strokeLinecap="round" />
                  <line x1="128" y1="47" x2="140" y2="58" stroke="#fecdd3" strokeWidth="2.2" strokeLinecap="round" />
                  <text x="128" y="83" textAnchor="middle" fill="#fecdd3" fontSize="11">你</text>

                  {/* 被红叉疯狂划掉的“别人” */}
                  <circle cx="180" cy="30" r="9" fill="none" stroke="#71717a" strokeWidth="1.6" />
                  <line x1="180" y1="39" x2="180" y2="64" stroke="#71717a" strokeWidth="1.6" />
                  <text x="180" y="83" textAnchor="middle" fill="#71717a" fontSize="10">别人</text>
                  <line x1="164" y1="16" x2="196" y2="68" stroke="#e11d48" strokeWidth="3.2" strokeLinecap="round" />
                  <line x1="196" y1="16" x2="164" y2="68" stroke="#e11d48" strokeWidth="3.2" strokeLinecap="round" />
                </svg>
                <p className="font-serif text-[10.5px] text-amber-100/80">
                  多余的人已经帮你划掉了，不准嫌丑。
                </p>
              </div>
            ) : kind === "doodle_news" ? (
              <div className="space-y-2 border border-rose-400/30 bg-[#1a0a11]/85 p-2.5">
                <div className="border-b-2 border-double border-rose-400/50 pb-1 text-center font-serif text-[11px] font-bold tracking-[0.2em] text-rose-200">
                  六本豆日报 · 特急
                </div>
                <div className="text-center font-serif text-[14px] font-extrabold text-amber-100">
                  今日夸奖严重不足！
                </div>
                <p className="font-serif text-[11px] leading-relaxed text-rose-100/85">
                  {note.note_text}
                </p>
                <div className="text-right">
                  <span className="inline-block -rotate-6 rounded border-2 border-rose-500 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-rose-400">
                    立刻整改
                  </span>
                </div>
              </div>
            ) : kind === "doodle_deed" ? (
              <div className="relative space-y-2 border border-amber-300/45 bg-gradient-to-b from-[#25181d] to-[#140c10] p-3 text-center">
                <div className="font-serif text-[13px] font-bold tracking-[0.22em] text-amber-200">
                  归属权证明
                </div>
                <p className="font-serif text-[11px] leading-relaxed text-amber-50/90">
                  {note.note_text}
                </p>
                <div className="pt-1 text-[9.5px] text-amber-200/65">生效期限：永久</div>
                <div className="pointer-events-none absolute right-2 bottom-2 flex h-10 w-10 rotate-12 items-center justify-center rounded-full border-2 border-rose-500/80 text-[10px] font-bold text-rose-400/90">
                  🐾 豆
                </div>
              </div>
            ) : (
              <>
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-4 top-10 bottom-10 opacity-15"
                  style={{
                    backgroundImage:
                      "repeating-linear-gradient(to bottom, transparent, transparent 21px, rgba(253,230,138,0.55) 22px)",
                  }}
                />
                <div className="mb-2 flex items-center justify-between text-[9.5px] tracking-wider text-amber-200/65">
                  <span>趁你不在贴的</span>
                  <span className="tabular-nums">{note.created_at.slice(5)}</span>
                </div>
                <p className="relative z-10 min-h-[76px] whitespace-pre-wrap font-serif text-[12.5px] leading-[1.75] text-amber-50/92">
                  {note.note_text}
                </p>
              </>
            )}

            <div className="relative z-10 mt-3 flex items-end justify-between border-t border-amber-200/15 pt-2">
              <span className="text-[9.5px] text-rose-300/65 transition group-hover:text-rose-200">
                点击撕下并收好
              </span>
              <span className="font-serif text-[12px] italic text-amber-200/90">—— 六本豆</span>
            </div>

            <div
              aria-hidden
              className="pointer-events-none absolute right-0 bottom-0 h-4 w-4 bg-gradient-to-tl from-black/55 via-amber-200/20 to-transparent transition-all duration-200 group-hover:h-5 group-hover:w-5"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
