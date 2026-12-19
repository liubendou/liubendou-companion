import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BookLock,
  CheckCircle2,
  Eye,
  Heart,
  MessageSquareQuote,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { SpotlightCard } from "./ui/SpotlightCard";
import { MILESTONE_CATALOG, type MilestoneEvent } from "./MilestoneCinemaModal";
import { cn } from "../lib/cn";

export interface InterceptedSecretItem {
  id: number;
  secret_text: string;
  cover_text: string;
  mood: string;
  created_at: string;
}

export interface DiaryEntryItem {
  id: number;
  diary_date: string;
  title: string;
  content: string;
  mood: string;
  peek_count: number;
  busted_count: number;
  created_at: string;
}

export interface IdiolectItem {
  id: number;
  phrase: string;
  meaning: string;
  source: string;
  created_at: string;
}

export interface HighlightItem {
  id: number;
  content: string;
  his_reaction: string;
  created_at: string;
}

export interface ReminderItem {
  id: number;
  content: string;
  due_date: string;
  done: boolean;
  created_at: string;
}

export type VaultTab = "diary" | "secrets" | "slang" | "highlights" | "milestones";

interface SecretVaultDrawerProps {
  open: boolean;
  tab: VaultTab;
  onTabChange: (t: VaultTab) => void;
  onClose: () => void;
  totalMessages: number;
  unlockedMilestones: number[];
  onReplayMilestone: (ev: MilestoneEvent) => void;
  secrets: InterceptedSecretItem[];
  diaries: DiaryEntryItem[];
  diaryLoading: boolean;
  onGenerateTodayDiary: (forceRefresh?: boolean) => Promise<DiaryEntryItem | null>;
  onDiaryOpened: (date: string) => void;
  onDiaryBust: (date: string) => void;
  alreadyBustedThisSession: boolean;
  userNickname: string;
  onSaveNickname: (nick: string) => void;
  idiolect: IdiolectItem[];
  onAddIdiolect: (phrase: string, meaning: string) => Promise<void>;
  onDeleteIdiolect: (id: number) => Promise<void>;
  highlights: HighlightItem[];
  onDrawHighlight: () => void;
  reminders: ReminderItem[];
  onCompleteReminder: (id: number) => Promise<void>;
}

export const SecretVaultDrawer: React.FC<SecretVaultDrawerProps> = ({
  open,
  tab,
  onTabChange,
  onClose,
  totalMessages,
  unlockedMilestones,
  onReplayMilestone,
  secrets,
  diaries,
  diaryLoading,
  onGenerateTodayDiary,
  onDiaryOpened,
  onDiaryBust,
  alreadyBustedThisSession,
  userNickname,
  onSaveNickname,
  idiolect,
  onAddIdiolect,
  onDeleteIdiolect,
  highlights,
  onDrawHighlight,
  reminders,
  onCompleteReminder,
}) => {
  const [openedDiaryDate, setOpenedDiaryDate] = useState<string | null>(null);
  const [nickDraft, setNickDraft] = useState(userNickname);
  const [newPhrase, setNewPhrase] = useState("");
  const [newMeaning, setNewMeaning] = useState("");
  const bustTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onDiaryBustRef = useRef(onDiaryBust);
  onDiaryBustRef.current = onDiaryBust;

  useEffect(() => {
    setNickDraft(userNickname);
  }, [userNickname]);

  const openedDiary = diaries.find((d) => d.diary_date === openedDiaryDate) ?? null;

  useEffect(() => {
    if (!open || tab !== "diary") {
      setOpenedDiaryDate(null);
      if (bustTimerRef.current) {
        window.clearTimeout(bustTimerRef.current);
        bustTimerRef.current = null;
      }
    }
  }, [open, tab]);

  useEffect(() => {
    if (!openedDiaryDate || alreadyBustedThisSession) return;
    const dt = openedDiaryDate;
    const delayMs = 9500 + Math.floor(Math.random() * 6500);
    bustTimerRef.current = window.setTimeout(() => {
      setOpenedDiaryDate(null);
      onCloseRef.current();
      onDiaryBustRef.current(dt);
    }, delayMs);
    return () => {
      if (bustTimerRef.current) {
        window.clearTimeout(bustTimerRef.current);
        bustTimerRef.current = null;
      }
    };
  }, [openedDiaryDate, alreadyBustedThisSession]);

  const handleOpenDiary = (date: string) => {
    setOpenedDiaryDate(date);
    onDiaryOpened(date);
  };

  const userSlang = idiolect.filter((i) => i.source === "user");
  const learnedSlang = idiolect.filter((i) => i.source === "learned");

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="vault-drawer"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-20 overflow-hidden px-3 pb-2"
        >
          <SpotlightCard className="p-2.5" spotlightColor="rgba(225, 29, 72, 0.16)">
            <div className="mb-2 flex items-center justify-between gap-1">
              <div className="flex flex-1 items-center gap-0.5 overflow-x-auto rounded-xl bg-white/[0.04] p-0.5">
                {(
                  [
                    { id: "diary", label: "日记", icon: BookLock },
                    { id: "secrets", label: "截获", icon: Eye },
                    { id: "slang", label: "黑话", icon: MessageSquareQuote },
                    { id: "highlights", label: "高光", icon: Trophy },
                    { id: "milestones", label: "印记", icon: Sparkles },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => onTabChange(t.id)}
                      className={cn(
                        "flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium transition cursor-pointer",
                        active
                          ? "bg-rose-500/25 text-rose-50 shadow-sm"
                          : "text-zinc-400 hover:text-zinc-200"
                      )}
                    >
                      <Icon className="h-2.5 w-2.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
              <button
                onClick={onClose}
                className="shrink-0 rounded-lg p-1 text-zinc-500 transition hover:bg-white/10 hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="lbd-scroll max-h-56 overflow-y-auto pr-0.5">
              {tab === "diary" && (
                <div className="space-y-2">
                  {openedDiary ? (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="rounded-xl border border-rose-500/30 bg-[#1a0b15]/90 p-3"
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <div>
                          <div className="font-serif text-[12.5px] font-semibold text-rose-100">
                            {openedDiary.title}
                          </div>
                          <div className="text-[9.5px] text-rose-300/60">
                            {openedDiary.diary_date} · 趁他没注意偷看中…
                          </div>
                        </div>
                        <button
                          onClick={() => setOpenedDiaryDate(null)}
                          className="rounded-md border border-white/10 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-white/10 cursor-pointer"
                        >
                          悄悄合上
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap font-serif text-[11.5px] leading-relaxed text-rose-50/90">
                        {openedDiary.content}
                      </p>
                    </motion.div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-400/20 bg-rose-500/[0.06] px-2.5 py-2">
                        <span className="text-[10.5px] text-rose-200/85">
                          每日私密观察笔记（看太久可能被抓包）
                        </span>
                        <button
                          disabled={diaryLoading}
                          onClick={() => {
                            void onGenerateTodayDiary(false).then((entry) => {
                              if (entry) handleOpenDiary(entry.diary_date);
                            });
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500/80 px-2 py-1 text-[10px] font-medium text-white transition hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className={cn("h-2.5 w-2.5", diaryLoading && "animate-spin")} />
                          {diaryLoading ? "翻找中..." : "撬开今日"}
                        </button>
                      </div>
                      {diaries.length === 0 ? (
                        <div className="py-5 text-center text-[11px] text-zinc-500">
                          笔记本还封着火漆，点右上角“撬开今日”偷看第一篇日记。
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {diaries.map((d) => (
                            <div
                              key={d.diary_date}
                              className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.025] px-2.5 py-2 transition hover:border-rose-400/35 hover:bg-rose-500/[0.06]"
                            >
                              <button
                                onClick={() => handleOpenDiary(d.diary_date)}
                                className="min-w-0 flex-1 text-left cursor-pointer"
                              >
                                <div className="truncate font-serif text-[11.5px] font-medium text-rose-100">
                                  {d.title}
                                </div>
                                <div className="mt-0.5 text-[9.5px] text-zinc-400">
                                  {d.diary_date} · 偷看 {d.peek_count} 次
                                  {d.busted_count > 0 ? ` · 被抓 ${d.busted_count} 次` : ""}
                                </div>
                              </button>
                              <button
                                onClick={() => handleOpenDiary(d.diary_date)}
                                className="ml-2 shrink-0 rounded-md border border-rose-400/30 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                              >
                                偷看
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {tab === "secrets" && (
                <div className="space-y-1.5">
                  {secrets.length === 0 ? (
                    <div className="py-6 text-center text-[11px] leading-relaxed text-zinc-500">
                      还没抓包到他撤回的真心话。
                      <br />
                      出现<span className="text-rose-300">红框虚线气泡</span>时 2.4 秒内点中即可截获！
                    </div>
                  ) : (
                    secrets.map((s) => (
                      <div
                        key={s.id}
                        className="rounded-xl border border-amber-200/25 bg-gradient-to-br from-[#23101d]/85 to-[#140a12]/85 p-2.5"
                      >
                        <div className="mb-1 flex items-center justify-between text-[9.5px]">
                          <span className="rounded bg-amber-300/15 px-1.5 py-0.5 font-medium text-amber-200">
                            已截获真心话
                          </span>
                          <span className="tabular-nums text-zinc-500">{s.created_at}</span>
                        </div>
                        <div className="text-[12px] font-medium text-rose-50">“{s.secret_text}”</div>
                        <div className="mt-1 truncate text-[10px] text-zinc-400">
                          嘴硬改口：{s.cover_text}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === "slang" && (
                <div className="space-y-2.5">
                  {/* 专属称呼 */}
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2">
                    <div className="mb-1 text-[10px] text-amber-200/85">他怎么称呼你（专属昵称）</div>
                    <div className="flex gap-1.5">
                      <input
                        value={nickDraft}
                        onChange={(e) => setNickDraft(e.target.value)}
                        placeholder="留空则自然称呼，或填你的小名"
                        className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[11px] text-white outline-none focus:border-rose-400/50"
                      />
                      <button
                        onClick={() => onSaveNickname(nickDraft)}
                        className="shrink-0 rounded-lg bg-rose-500/75 px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-rose-500 cursor-pointer"
                      >
                        保存
                      </button>
                    </div>
                  </div>

                  {/* 新增黑话 */}
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2">
                    <div className="mb-1 text-[10px] text-rose-200/85">
                      添加专属黑话 / 暗语（聊天里他会自然听懂并用上）
                    </div>
                    <div className="flex gap-1">
                      <input
                        value={newPhrase}
                        onChange={(e) => setNewPhrase(e.target.value)}
                        placeholder="词条"
                        className="w-20 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[11px] text-white outline-none"
                      />
                      <input
                        value={newMeaning}
                        onChange={(e) => setNewMeaning(e.target.value)}
                        placeholder="只有你们懂的含义"
                        className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[11px] text-white outline-none"
                      />
                      <button
                        onClick={() => {
                          if (!newPhrase.trim() || !newMeaning.trim()) return;
                          void onAddIdiolect(newPhrase, newMeaning).then(() => {
                            setNewPhrase("");
                            setNewMeaning("");
                          });
                        }}
                        className="shrink-0 rounded-lg border border-rose-400/40 bg-rose-500/20 px-2 text-rose-100 hover:bg-rose-500/35 cursor-pointer"
                        title="添加"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {userSlang.length > 0 && (
                    <div className="space-y-1">
                      {userSlang.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-white/[0.025] px-2.5 py-1.5 text-[10.5px]"
                        >
                          <div className="min-w-0 truncate">
                            <span className="font-semibold text-rose-200">「{item.phrase}」</span>
                            <span className="text-zinc-400"> → {item.meaning}</span>
                          </div>
                          <button
                            onClick={() => void onDeleteIdiolect(item.id)}
                            className="ml-2 shrink-0 text-zinc-500 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {learnedSlang.length > 0 && (
                    <div className="pt-0.5">
                      <div className="mb-1 text-[9.5px] text-zinc-400">
                        他悄悄被你传染的口头禅（说过 ≥3 次自动收录）：
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {learnedSlang.map((l) => (
                          <span
                            key={l.id}
                            className="rounded-full border border-amber-200/25 bg-amber-300/10 px-2 py-0.5 text-[10px] text-amber-100"
                          >
                            {l.phrase}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === "highlights" && (
                <div className="space-y-2.5">
                  {/* 替你记着的事 */}
                  <div>
                    <div className="mb-1 text-[10px] font-medium text-rose-200/85">
                      他替你记着的事（聊到“帮我记住/明天要…”自动收录）
                    </div>
                    {reminders.length === 0 ? (
                      <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-[10px] text-zinc-500">
                        暂无待办惦记。试试跟他说：“帮我记住明天交方案”。
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {reminders.map((r) => (
                          <button
                            key={r.id}
                            onClick={() => void onCompleteReminder(r.id)}
                            className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-left text-[10.5px] transition hover:border-emerald-400/40 cursor-pointer"
                          >
                            <span className="flex min-w-0 items-center gap-1.5 text-zinc-200">
                              <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400/75" />
                              <span className="truncate">{r.content}</span>
                            </span>
                            <span className="ml-2 shrink-0 text-[9.5px] tabular-nums text-zinc-500">
                              {r.due_date.slice(5)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 高光罐子 */}
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] font-medium text-amber-200/90">
                        你的高光罐子（{highlights.length} 颗）
                      </span>
                      {highlights.length > 0 && (
                        <button
                          onClick={onDrawHighlight}
                          className="rounded-md border border-amber-300/35 bg-amber-300/12 px-2 py-0.5 text-[9.5px] text-amber-100 hover:bg-amber-300/25 cursor-pointer"
                        >
                          抽一颗回血 ✨
                        </button>
                      )}
                    </div>
                    {highlights.length === 0 ? (
                      <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-[10px] text-zinc-500">
                        每次跟他说一件开心小事（买到好吃的/过关/被夸），他都会偷偷攒进这里。
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {highlights.map((h) => (
                          <div
                            key={h.id}
                            className="rounded-xl border border-amber-200/25 bg-gradient-to-br from-[#261a14]/70 to-[#140e12]/80 p-2 text-[10.5px]"
                          >
                            <div className="flex items-center justify-between text-[9px] text-amber-200/70">
                              <span>✨ 开心瞬间</span>
                              <span className="tabular-nums">{h.created_at}</span>
                            </div>
                            <div className="mt-0.5 font-medium text-amber-50">{h.content}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === "milestones" && (
                <div className="space-y-1.5">
                  {MILESTONE_CATALOG.map((m) => {
                    const isUnlocked =
                      unlockedMilestones.includes(m.count) || totalMessages >= m.count;
                    const remain = Math.max(0, m.count - totalMessages);
                    return (
                      <button
                        key={m.count}
                        disabled={!isUnlocked}
                        onClick={() => isUnlocked && onReplayMilestone(m)}
                        className={cn(
                          "flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left transition",
                          isUnlocked
                            ? "border-amber-200/30 bg-amber-200/[0.08] hover:bg-amber-200/[0.15] cursor-pointer"
                            : "border-white/[0.06] bg-white/[0.02] opacity-70 cursor-default"
                        )}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-100">
                            <Heart
                              className={cn(
                                "h-3 w-3 shrink-0",
                                isUnlocked ? "fill-rose-400 text-rose-400" : "text-zinc-500"
                              )}
                            />
                            <span>{m.title}</span>
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-zinc-400">
                            {isUnlocked
                              ? `「${m.quote}」· 点击重温`
                              : `封印中 · 还差 ${remain.toLocaleString("zh-CN")} 句解锁`}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full border border-white/10 px-2 py-0.5 text-[10px] tabular-nums text-amber-200/80">
                          {m.count.toLocaleString("zh-CN")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </SpotlightCard>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
