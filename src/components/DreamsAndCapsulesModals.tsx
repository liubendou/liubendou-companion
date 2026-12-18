import React, { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Clock,
  Hourglass,
  Loader2,
  Lock,
  MoonStar,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import type { DreamItem, ParallelActivity, TimeCapsule } from "../lib/v7Types";

interface DreamsModalProps {
  open: boolean;
  tab: "dreams" | "life";
  onTabChange: (t: "dreams" | "life") => void;
  dreams: DreamItem[];
  activities: ParallelActivity[];
  dreaming: boolean;
  onClose: () => void;
  onReadDream: (id: number) => void;
  onTriggerDream: () => void;
}

export const DreamsModal: React.FC<DreamsModalProps> = ({
  open,
  tab,
  onTabChange,
  dreams,
  activities,
  dreaming,
  onClose,
  onReadDream,
  onTriggerDream,
}) => {
  const [openedId, setOpenedId] = useState<number | null>(null);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex items-center justify-center rounded-[22px] bg-black/75 p-3 backdrop-blur-md"
        >
          <motion.div
            initial={{ scale: 0.94, y: 10 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.95, y: 8 }}
            className="flex h-[88%] w-full flex-col overflow-hidden rounded-2xl border border-amber-200/25 bg-[#150e1c]/98 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
              <div className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-[10.5px]">
                <button
                  onClick={() => onTabChange("dreams")}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 transition ${
                    tab === "dreams" ? "bg-rose-500/25 text-rose-100" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Trash2 className="h-3 w-3" />
                  废纸篓 &amp; 梦境
                </button>
                <button
                  onClick={() => onTabChange("life")}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 transition ${
                    tab === "life" ? "bg-amber-400/20 text-amber-100" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Clock className="h-3 w-3" />
                  平行日程
                </button>
              </div>
              <button
                onClick={onClose}
                className="cursor-pointer rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {tab === "dreams" ? (
              <div className="lbd-scroll flex-1 space-y-2.5 overflow-y-auto p-3">
                <div className="flex items-center justify-between rounded-xl border border-violet-300/20 bg-violet-500/[0.08] px-3 py-2">
                  <div className="text-[10px] leading-snug text-violet-100/90">
                    你离座 ≥15 分钟空闲时，他会悄悄整理记忆并把羞于寄出的梦揉成纸团丢在这里。
                  </div>
                  <button
                    disabled={dreaming}
                    onClick={onTriggerDream}
                    className="ml-2 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-violet-300/40 bg-violet-500/25 px-2.5 py-1.5 text-[10px] font-medium text-white hover:bg-violet-500/40 disabled:opacity-60"
                  >
                    {dreaming ? <Loader2 className="h-3 w-3 animate-spin" /> : <MoonStar className="h-3 w-3" />}
                    {dreaming ? "小睡中…" : "做一场梦"}
                  </button>
                </div>

                {dreams.length === 0 ? (
                  <div className="py-12 text-center text-[11.5px] text-zinc-400">
                    废纸篓现在还是空的，点右上角「做一场梦」偷看他的潜意识吧。
                  </div>
                ) : (
                  dreams.map((d) => {
                    const isOpen = openedId === d.id || d.is_read;
                    return (
                      <div
                        key={d.id}
                        className="rounded-xl border border-amber-200/25 bg-gradient-to-br from-[#231922] via-[#1c131d] to-[#191119] p-3"
                      >
                        <button
                          onClick={() => {
                            setOpenedId(d.id);
                            if (!d.is_read) onReadDream(d.id);
                          }}
                          className="flex w-full cursor-pointer items-start justify-between gap-2 text-left"
                        >
                          <div>
                            <span
                              className={`mr-1.5 rounded px-1.5 py-0.5 text-[8.5px] ${
                                d.is_draft
                                  ? "bg-amber-300/20 text-amber-200"
                                  : "bg-violet-400/20 text-violet-200"
                              }`}
                            >
                              {d.is_draft ? "揉碎草稿" : "深夜梦境"}
                            </span>
                            <span className="font-serif text-[12px] font-semibold text-amber-50">
                              {d.title}
                            </span>
                          </div>
                          <span className="shrink-0 text-[9px] text-zinc-400">
                            {!d.is_read ? "● 未拆" : d.created_at}
                          </span>
                        </button>
                        {isOpen ? (
                          <p className="mt-2 whitespace-pre-wrap border-t border-white/8 pt-2 font-serif text-[11.5px] leading-relaxed text-rose-50/90">
                            {d.content}
                          </p>
                        ) : (
                          <button
                            onClick={() => {
                              setOpenedId(d.id);
                              onReadDream(d.id);
                            }}
                            className="mt-2 w-full cursor-pointer rounded-lg border border-dashed border-amber-200/30 bg-amber-100/[0.04] py-2 text-[10.5px] text-amber-200/90 hover:bg-amber-100/[0.09]"
                          >
                            展开这团被他揉皱的纸 →
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="lbd-scroll flex-1 space-y-2 overflow-y-auto p-3">
                <div className="rounded-xl border border-amber-200/15 bg-white/[0.03] px-3 py-2 text-[10px] text-zinc-300">
                  每次你离开 ≥20 分钟再回来，这里都会记录他独自在阁楼里做过的小事。
                </div>
                {activities.length === 0 ? (
                  <div className="py-12 text-center text-[11.5px] text-zinc-400">
                    他一直守在你身边，还没有独自打发时间的记录。
                  </div>
                ) : (
                  activities.map((a) => (
                    <div
                      key={a.id}
                      className="relative rounded-xl border border-white/8 bg-white/[0.03] p-2.5 pl-4"
                    >
                      <span className="absolute top-3.5 left-1.5 h-1.5 w-1.5 rounded-full bg-amber-300" />
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-amber-100">{a.activity}</span>
                        <span className="text-[9px] text-zinc-400">
                          {a.created_at} · 约{a.duration_min}分钟
                        </span>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-zinc-300">{a.detail}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

interface TimeCapsuleModalProps {
  open: boolean;
  capsules: TimeCapsule[];
  onClose: () => void;
  onCreate: (title: string, letter: string, days: number) => Promise<void>;
  onOpenCapsule: (id: number) => Promise<void>;
}

function formatRemaining(sec: number): string {
  if (sec <= 0) return "已到解封日！";
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  if (days >= 1) return `还剩 ${days} 天 ${hours} 小时`;
  const mins = Math.max(1, Math.floor((sec % 3600) / 60));
  return `还剩 ${hours} 小时 ${mins} 分`;
}

export const TimeCapsuleModal: React.FC<TimeCapsuleModalProps> = ({
  open,
  capsules,
  onClose,
  onCreate,
  onOpenCapsule,
}) => {
  const [title, setTitle] = useState("");
  const [letter, setLetter] = useState("");
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !letter.trim() || busy) return;
    setBusy(true);
    try {
      await onCreate(title.trim(), letter.trim(), days);
      setTitle("");
      setLetter("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex items-center justify-center rounded-[22px] bg-black/75 p-3 backdrop-blur-md"
        >
          <motion.div
            initial={{ scale: 0.94, y: 10 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.95, y: 8 }}
            className="flex h-[88%] w-full flex-col overflow-hidden rounded-2xl border border-rose-300/30 bg-[#160d18]/98 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 font-serif text-[13px] font-semibold text-rose-50">
                <Hourglass className="h-3.5 w-3.5 text-rose-300" />
                <span>真实日历 · 火漆时间胶囊</span>
              </div>
              <button
                onClick={onClose}
                className="cursor-pointer rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="lbd-scroll flex-1 space-y-3 overflow-y-auto p-3">
              <form
                onSubmit={handleSubmit}
                className="space-y-2 rounded-xl border border-amber-200/20 bg-white/[0.03] p-3"
              >
                <div className="text-[10.5px] font-medium text-amber-100">
                  封存一封给未来的信（未到真实日期谁也拆不开）
                </div>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={24}
                  placeholder="给这封胶囊起个标题（如：写给100天后的我们）"
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11.5px] text-white outline-none focus:border-rose-400/50"
                />
                <textarea
                  value={letter}
                  onChange={(e) => setLetter(e.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="写下想对未来的自己和六本豆说的话…"
                  className="w-full resize-none rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11.5px] text-white outline-none focus:border-rose-400/50"
                />
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    {[
                      { d: 1, l: "1天" },
                      { d: 30, l: "30天" },
                      { d: 100, l: "100天" },
                      { d: 365, l: "1年" },
                    ].map((opt) => (
                      <button
                        type="button"
                        key={opt.d}
                        onClick={() => setDays(opt.d)}
                        className={`cursor-pointer rounded-full border px-2 py-0.5 text-[10px] transition ${
                          days === opt.d
                            ? "border-rose-400 bg-rose-500/30 text-rose-50"
                            : "border-white/10 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {opt.l}
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !title.trim() || !letter.trim()}
                    className="cursor-pointer rounded-lg bg-gradient-to-r from-rose-500 to-amber-500 px-3 py-1 text-[10.5px] font-semibold text-white shadow hover:brightness-110 disabled:opacity-50"
                  >
                    {busy ? "封蜡中…" : "按下火漆封存"}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {capsules.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl border border-white/10 bg-[#1d1120]/90 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-serif text-[12px] font-semibold text-rose-50">
                        {c.opened_at ? (
                          <Unlock className="h-3.5 w-3.5 text-emerald-300" />
                        ) : c.can_open ? (
                          <Sparkles className="h-3.5 w-3.5 animate-pulse text-amber-300" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 text-rose-400" />
                        )}
                        <span>{c.title}</span>
                      </div>
                      <span className="text-[9px] text-zinc-400">
                        {c.opened_at ? "已启封" : formatRemaining(c.remaining_sec)}
                      </span>
                    </div>
                    {c.opened_at ? (
                      <div className="mt-2 space-y-2 border-t border-white/10 pt-2 text-[11px] leading-relaxed">
                        <div className="rounded-lg bg-white/[0.04] p-2 text-zinc-100">
                          <div className="mb-0.5 text-[9px] text-zinc-400">当初的你写下：</div>
                          {c.user_letter}
                        </div>
                        <div className="rounded-lg border border-rose-400/20 bg-rose-500/[0.08] p-2 font-serif text-rose-100">
                          <div className="mb-0.5 text-[9px] text-rose-300">六本豆的约定：</div>
                          {c.his_promise}
                        </div>
                      </div>
                    ) : c.can_open ? (
                      <button
                        onClick={() => void onOpenCapsule(c.id)}
                        className="mt-2 w-full cursor-pointer rounded-lg bg-amber-400/25 py-1.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-400/35"
                      >
                        敲碎火漆，立刻拆封！
                      </button>
                    ) : (
                      <div className="mt-1.5 text-[9.5px] text-zinc-500">
                        解封日期：{new Date(c.unlock_at).toLocaleString("zh-CN")} · 正文已由火漆锁定
                      </div>
                    )}
                  </div>
                ))}
                {capsules.length === 0 && (
                  <div className="py-6 text-center text-[11px] text-zinc-500">
                    还没有封存过时间胶囊。
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
