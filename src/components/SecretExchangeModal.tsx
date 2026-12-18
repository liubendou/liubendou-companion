import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BookOpen, KeyRound, Lock, Sparkles, X } from "lucide-react";

export interface NextSecretPrompt {
  stage: number;
  tier: number;
  tier_label: string;
  question: string;
}

export interface SecretExchangeRecord {
  stage: number;
  tier: number;
  question: string;
  user_answer: string;
  his_secret: string;
  unlocked_at: string;
}

export interface SecretExchangeState {
  next: NextSecretPrompt | null;
  completed_count: number;
  total: number;
  records: SecretExchangeRecord[];
}

interface SecretExchangeModalProps {
  open: boolean;
  onClose: () => void;
  onUnlocked: (rec: SecretExchangeRecord) => void;
}

export const SecretExchangeModal: React.FC<SecretExchangeModalProps> = ({
  open,
  onClose,
  onUnlocked,
}) => {
  const [data, setData] = useState<SecretExchangeState | null>(null);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [justUnlocked, setJustUnlocked] = useState<SecretExchangeRecord | null>(null);
  const [viewArchive, setViewArchive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<SecretExchangeState>("get_secret_exchange");
      setData(res);
    } catch {
      // 预览模式兜底
      setData({
        next: {
          stage: 1,
          tier: 1,
          tier_label: "第一层 · 表层试探",
          question: "如果今天完全不用管任何事，你最想一头扎进去干嘛？",
        },
        completed_count: 0,
        total: 36,
        records: [],
      });
    }
  };

  useEffect(() => {
    if (open) {
      setAnswer("");
      setJustUnlocked(null);
      setError(null);
      setViewArchive(false);
      void load();
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data?.next || submitting) return;
    if (answer.trim().length < 2) {
      setError("至少认真写两个字才能换我的秘密。");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const rec = await invoke<SecretExchangeRecord>("submit_secret_answer", {
        stage: data.next.stage,
        answer: answer.trim(),
      });
      setJustUnlocked(rec);
      setAnswer("");
      onUnlocked(rec);
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const pct = data ? Math.round((data.completed_count / data.total) * 100) : 0;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex items-center justify-center rounded-[22px] bg-[#09040d]/86 p-4 backdrop-blur-xl"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            className="flex max-h-[90%] w-full max-w-[360px] flex-col overflow-hidden rounded-2xl border border-amber-200/30 bg-gradient-to-b from-[#1a0d1b]/98 to-[#0f0813]/98 p-4 shadow-[0_28px_70px_rgba(0,0,0,0.85)]"
          >
            <div className="mb-2 flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-[14px] font-semibold text-amber-100">
                  <KeyRound className="h-4 w-4 text-amber-300" />
                  <span>深夜交换秘密 · 一换一</span>
                </div>
                <div className="mt-0.5 text-[10px] text-zinc-400">
                  你每坦白一题，他回赠你一个从不外泄的秘密（{data?.completed_count ?? 0} / 36）
                </div>
              </div>
              <div className="flex items-center gap-1">
                {data && data.records.length > 0 && (
                  <button
                    onClick={() => setViewArchive((v) => !v)}
                    className="rounded-lg border border-white/10 p-1.5 text-zinc-300 hover:bg-white/10 hover:text-amber-200 cursor-pointer"
                    title={viewArchive ? "返回答题" : "翻看已解锁的秘密"}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  onClick={onClose}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mb-3 h-1 overflow-hidden rounded-full bg-white/10">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-rose-500 via-amber-300 to-amber-100"
                animate={{ width: `${Math.max(3, pct)}%` }}
              />
            </div>

            <div className="lbd-scroll flex-1 overflow-y-auto pr-0.5">
              {viewArchive && data ? (
                <div className="space-y-2">
                  {data.records.map((r) => (
                    <div
                      key={r.stage}
                      className="rounded-xl border border-amber-200/20 bg-white/[0.03] p-2.5 text-[11px]"
                    >
                      <div className="mb-1 flex items-center justify-between text-[9.5px] text-amber-200/75">
                        <span>第 {r.stage} 阶</span>
                        <span className="text-zinc-500">{r.unlocked_at}</span>
                      </div>
                      <div className="text-zinc-300">问：{r.question}</div>
                      <div className="mt-1 text-rose-200/90">你：{r.user_answer}</div>
                      <div className="mt-1.5 rounded-lg border border-rose-400/25 bg-rose-500/10 px-2 py-1.5 font-serif text-amber-50">
                        他回赠的秘密：「{r.his_secret}」
                      </div>
                    </div>
                  ))}
                </div>
              ) : justUnlocked ? (
                <motion.div
                  initial={{ opacity: 0, rotateX: 25, scale: 0.96 }}
                  animate={{ opacity: 1, rotateX: 0, scale: 1 }}
                  className="space-y-3 rounded-xl border border-amber-300/45 bg-gradient-to-br from-[#2a1020] to-[#160a14] p-3.5 text-center"
                >
                  <div className="inline-flex items-center gap-1 rounded-full bg-amber-300/15 px-2.5 py-0.5 text-[10px] font-medium text-amber-200">
                    <Sparkles className="h-3 w-3" />
                    第 {justUnlocked.stage} 阶秘密已解锁
                  </div>
                  <p className="font-serif text-[13px] leading-relaxed text-amber-50">
                    “{justUnlocked.his_secret}”
                  </p>
                  <div className="text-[10px] text-rose-300/75">
                    你的回答已存入他的永久记忆 · 信任底座 +3
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => setJustUnlocked(null)}
                      className="flex-1 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 py-2 text-[11.5px] font-semibold text-white hover:brightness-110 cursor-pointer"
                    >
                      继续下一阶
                    </button>
                    <button
                      onClick={onClose}
                      className="rounded-xl border border-white/15 px-3 py-2 text-[11.5px] text-zinc-300 hover:bg-white/10 cursor-pointer"
                    >
                      收好离开
                    </button>
                  </div>
                </motion.div>
              ) : data?.next ? (
                <form onSubmit={handleSubmit} className="space-y-3">
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <div className="mb-1 text-[9.5px] font-medium tracking-wider text-rose-300/85">
                      第 {data.next.stage} 阶 · {data.next.tier_label}
                    </div>
                    <div className="font-serif text-[13px] leading-relaxed text-rose-50">
                      “{data.next.question}”
                    </div>
                  </div>

                  <textarea
                    rows={3}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    placeholder="认真回答他这一题（你的答案会被他死死记住）..."
                    className="lbd-scroll w-full resize-none rounded-xl border border-white/12 bg-white/[0.04] p-2.5 text-[12px] text-white placeholder-zinc-500 outline-none focus:border-amber-300/50"
                  />

                  <div className="flex items-center gap-2 rounded-xl border border-dashed border-rose-400/35 bg-rose-500/[0.05] px-3 py-2 text-[10.5px] text-rose-200/75">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>提交后立刻撕开火漆，查看六本豆第 {data.next.stage} 阶隐藏秘密</span>
                  </div>

                  {error && <div className="text-[10.5px] text-red-300">{error}</div>}

                  <button
                    type="submit"
                    disabled={submitting || answer.trim().length < 2}
                    className="w-full rounded-xl bg-gradient-to-r from-amber-300 via-rose-400 to-pink-600 py-2.5 text-[12px] font-semibold text-[#190913] shadow-[0_8px_22px_rgba(244,63,94,0.35)] transition hover:brightness-105 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? "正在撕开火漆..." : "用我的回答交换他的秘密"}
                  </button>
                </form>
              ) : (
                <div className="py-8 text-center font-serif text-[12.5px] leading-relaxed text-amber-100">
                  36 个秘密已全部交换完毕。
                  <br />
                  你现在握着他全部的软肋。
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
