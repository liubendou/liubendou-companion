import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

interface StickyNote {
  id: number;
  note_text: string;
  mood: string;
  created_at: string;
  note_kind?: string;
}

export const StickyNoteOverlay: React.FC = () => {
  const [note, setNote] = useState<StickyNote | null>(null);
  const [tearing, setTearing] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    const init = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const existing = await invoke<StickyNote | null>("get_active_note");
        if (existing) {
          setNote(existing);
          setTearing(false);
        }
        const { listen } = await import("@tauri-apps/api/event");
        unlisten = await listen<StickyNote>("note-show", (ev) => {
          setNote(ev.payload);
          setTearing(false);
        });
      } catch {
        // 预览模式
      }
    };
    void init();
    return () => {
      unlisten?.();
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

  const kind = note?.note_kind || "text";

  return (
    <div className="flex h-screen w-screen items-center justify-center overflow-hidden bg-transparent p-3 select-none">
      <AnimatePresence>
        {note && !tearing && (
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
