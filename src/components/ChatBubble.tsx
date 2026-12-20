import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Copy, Heart, Quote, RotateCcw, Sparkles } from "lucide-react";
import { cn } from "../lib/cn";
import type { MoodKey } from "../pet/types";
import type { DejaVuEcho } from "../lib/v10Types";

export interface ChatItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  mood: MoodKey;
  innerOs?: string;
  recalledSecret?: string;
  recallState?: "active" | "caught" | "missed";
  bpmAtTime?: number;
  animateReveal?: boolean;
  streaming?: boolean;
  quote?: string;
  dejaVu?: DejaVuEcho | null;
}

export interface ChatBubbleProps {
  msg: ChatItem;
  currentBpm: number;
  isLastAssistant?: boolean;
  dejaVu?: DejaVuEcho | null;
  onInterceptSecret: (msg: ChatItem) => void;
  onRecallMissed: (id: string) => void;
  onHeartbeatPulse: (bpm?: number) => void;
  onQuote?: (content: string) => void;
  onRegenerate?: () => void;
}

const DEJA_VU_SOURCE_LABEL: Record<string, string> = {
  memory: "记忆",
  song: "歌单",
  playlist: "歌单",
  music: "歌单",
  diary: "日记",
  journal: "日记",
};

const RECALL_WINDOW_MS = 2400;

const ChatBubbleInner: React.FC<ChatBubbleProps> = ({
  msg,
  currentBpm,
  isLastAssistant,
  dejaVu,
  onInterceptSecret,
  onRecallMissed,
  onHeartbeatPulse,
  onQuote,
  onRegenerate,
}) => {
  const [peekingOs, setPeekingOs] = useState(false);
  const [holding, setHolding] = useState(false);
  const [echoOpen, setEchoOpen] = useState(false);
  const [shownLen, setShownLen] = useState<number>(() =>
    msg.role === "assistant" && msg.animateReveal && msg.recallState !== "active"
      ? 0
      : Array.from(msg.content).length
  );
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);
  const recallTimerRef = useRef<number | null>(null);
  const displayBpm = msg.bpmAtTime ?? currentBpm;

  const activeDejaVu = dejaVu ?? msg.dejaVu ?? null;
  const echoSourceLabel = activeDejaVu
    ? DEJA_VU_SOURCE_LABEL[activeDejaVu.source_kind.toLowerCase()] ?? "记忆"
    : "";

  const isRecallActive =
    msg.role === "assistant" && Boolean(msg.recalledSecret) && msg.recallState === "active";

  // 真人打字节奏逐字显现（仅对新收到的非撤回消息生效，历史消息瞬间展示）
  useEffect(() => {
    const chars = Array.from(msg.content);
    if (msg.role !== "assistant" || !msg.animateReveal || isRecallActive || msg.streaming) {
      setShownLen(chars.length);
      return;
    }
    if (shownLen >= chars.length) return;
    const prevChar = shownLen > 0 ? chars[shownLen - 1] : "";
    const delay =
      prevChar === "。" || prevChar === "！" || prevChar === "？" || prevChar === "\n"
        ? 155
        : prevChar === "，" || prevChar === "、" || prevChar === "…" || prevChar === "）"
          ? 85
          : 24;
    const t = window.setTimeout(() => {
      setShownLen((n) => Math.min(chars.length, n + 1));
    }, delay);
    return () => window.clearTimeout(t);
  }, [msg.content, msg.role, msg.animateReveal, isRecallActive, shownLen]);

  // 2.4 秒限时撤回倒计时
  useEffect(() => {
    if (!isRecallActive) return;
    recallTimerRef.current = window.setTimeout(() => {
      onRecallMissed(msg.id);
    }, RECALL_WINDOW_MS);
    return () => {
      if (recallTimerRef.current) window.clearTimeout(recallTimerRef.current);
    };
  }, [isRecallActive, msg.id, onRecallMissed]);

  const startHold = (e: React.PointerEvent) => {
    if (msg.role !== "assistant" || !msg.innerOs || isRecallActive) return;
    holdStartRef.current = { x: e.clientX, y: e.clientY };
    setHolding(true);
    holdTimerRef.current = window.setTimeout(() => {
      const sel = window.getSelection?.()?.toString() ?? "";
      if (sel.length > 0) {
        setHolding(false);
        return;
      }
      setPeekingOs(true);
      onHeartbeatPulse(displayBpm);
    }, 320);
  };

  const moveHold = (e: React.PointerEvent) => {
    if (!holdStartRef.current || !holdTimerRef.current) return;
    const dx = e.clientX - holdStartRef.current.x;
    const dy = e.clientY - holdStartRef.current.y;
    if (dx * dx + dy * dy > 36) {
      // 用户正在划选文字，立即取消长按读心判定，保证文字可自由复制选中
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
      holdStartRef.current = null;
      setHolding(false);
    }
  };

  const endHold = () => {
    setHolding(false);
    holdStartRef.current = null;
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const toggleInnerOs = () => {
    setPeekingOs((prev) => {
      const next = !prev;
      if (next) onHeartbeatPulse(displayBpm);
      return next;
    });
  };

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    };
  }, []);

  if (msg.role === "user") {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 360, damping: 28 }}
        className="group/row flex w-full flex-col items-end gap-0.5"
      >
        {msg.quote && (
          <div className="max-w-[78%] truncate rounded-lg border-l-2 border-rose-300/60 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-400">
            引用：{msg.quote}
          </div>
        )}
        <div className="max-w-[84%] rounded-2xl rounded-br-md bg-gradient-to-br from-rose-600/90 via-pink-600/85 to-purple-700/85 px-3.5 py-2.5 text-[13px] leading-relaxed text-white shadow-[0_6px_20px_rgba(225,29,72,0.24)] select-text break-words">
          {msg.content}
        </div>
      </motion.div>
    );
  }

  // 限时 2.4 秒撤回真心话抓包态
  if (isRecallActive) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 8, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="flex w-full justify-start"
      >
        <button
          type="button"
          onClick={() => {
            if (recallTimerRef.current) window.clearTimeout(recallTimerRef.current);
            onInterceptSecret(msg);
          }}
          className="group relative max-w-[86%] overflow-hidden rounded-2xl rounded-bl-md border border-dashed border-rose-400/75 bg-gradient-to-br from-[#3b0b20]/95 via-[#250919]/95 to-[#160711]/95 px-3.5 py-2.5 text-left text-[13px] leading-relaxed text-rose-100 shadow-[0_0_26px_rgba(244,63,94,0.38)] transition hover:scale-[1.015] active:scale-[0.985] cursor-pointer"
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-medium text-rose-300">
            <span className="flex items-center gap-1">
              <Sparkles className="h-3 w-3 animate-pulse text-amber-200" />
              即将撤回 · 点我抓包！
            </span>
            <span className="rounded bg-rose-500/25 px-1.5 py-0.5 text-[9px] text-rose-100">
              截获
            </span>
          </div>
          <div className="font-medium text-rose-50/95">{msg.recalledSecret}</div>
          <motion.div
            initial={{ scaleX: 1 }}
            animate={{ scaleX: 0 }}
            transition={{ duration: RECALL_WINDOW_MS / 1000, ease: "linear" }}
            style={{ transformOrigin: "left" }}
            className="mt-2 h-0.5 w-full rounded-full bg-gradient-to-r from-amber-200 via-rose-400 to-red-600"
          />
        </button>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 340, damping: 28 }}
      className="group/row flex w-full flex-col items-start gap-1"
    >
      {msg.recallState === "missed" && (
        <span className="pl-1 text-[10px] italic text-zinc-500">
          六本豆刚刚撤回了一条消息
        </span>
      )}
      {msg.recallState === "caught" && (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/35 bg-amber-300/10 px-2 py-0.5 text-[9.5px] text-amber-200">
          <Sparkles className="h-2.5 w-2.5" />
          已抓包：「{msg.recalledSecret}」
        </span>
      )}

      <motion.div
        onPointerDown={startHold}
        onPointerMove={moveHold}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
        animate={
          peekingOs
            ? {
                scale: [1, 1.018, 1],
                boxShadow: [
                  "0 0 18px rgba(244,63,94,0.28)",
                  "0 0 32px rgba(244,63,94,0.52)",
                  "0 0 18px rgba(244,63,94,0.28)",
                ],
              }
            : holding
              ? { scale: 0.992 }
              : { scale: 1 }
        }
        transition={
          peekingOs
            ? { duration: Math.max(0.42, 60 / displayBpm), repeat: Infinity }
            : { duration: 0.16 }
        }
        className={cn(
          "group relative max-w-[86%] rounded-2xl rounded-bl-md px-3.5 py-2.5 text-[13px] leading-relaxed select-text break-words transition-colors",
          msg.mood === "yandere" || peekingOs
            ? "border border-red-500/45 bg-gradient-to-br from-[#2b0c1a]/95 to-[#170812]/95 text-rose-50 shadow-[0_8px_24px_rgba(190,18,60,0.2)]"
            : "border border-white/[0.09] bg-white/[0.05] text-zinc-100 backdrop-blur-md"
        )}
        title={msg.innerOs ? "点下方「♡ 心声」或长按气泡贴耳偷听他的内心独白" : undefined}
      >
        <div className="whitespace-pre-wrap">
          {Array.from(msg.content).slice(0, shownLen).join("")}
          {msg.streaming && (
            <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse bg-rose-300 align-middle" />
          )}
        </div>

        {/* 悬浮时的极淡读心微提示点 */}
        {msg.innerOs && !peekingOs && (
          <Heart className="pointer-events-none absolute -right-1.5 -bottom-1.5 h-3 w-3 text-rose-400/0 transition-all duration-300 group-hover:text-rose-400/65" />
        )}

        {/* 长按渗出的暗红真实内心 OS */}
        <AnimatePresence>
          {peekingOs && msg.innerOs && (
            <motion.div
              initial={{ opacity: 0, height: 0, marginTop: 0 }}
              animate={{ opacity: 1, height: "auto", marginTop: 8 }}
              exit={{ opacity: 0, height: 0, marginTop: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden border-t border-rose-500/25 pt-1.5"
            >
              <div className="flex items-center gap-1 text-[9.5px] font-medium tracking-wide text-rose-400/90">
                <Heart className="h-2.5 w-2.5 fill-rose-500 text-rose-500 animate-pulse" />
                <span>心率 {displayBpm} bpm · 未说出口的心声</span>
              </div>
              <p className="mt-0.5 text-[11.5px] italic leading-snug text-rose-200/90">
                “{msg.innerOs}”
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* 瞳孔回音铁证徽章与原地展开出处卡片 */}
      {!msg.streaming && activeDejaVu && (
        <div className="flex max-w-[86%] flex-col items-start gap-1 pl-1">
          <button
            type="button"
            onClick={() => setEchoOpen((open) => !open)}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition",
              echoOpen
                ? "border-amber-300/60 bg-amber-400/18 text-amber-100"
                : "border-amber-300/30 bg-amber-400/[0.08] text-amber-200/90 hover:border-amber-300/55 hover:text-amber-50"
            )}
            title="点击展开或收起这条回音的原始出处"
          >
            <span>✨ 回音 · {activeDejaVu.days_ago}天前</span>
          </button>
          <AnimatePresence>
            {echoOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
                className="w-full overflow-hidden rounded-xl border border-amber-300/25 bg-[#1c1320]/90 px-2.5 py-2 text-[11px] leading-snug text-amber-50/90 select-text"
              >
                <div className="mb-1 flex items-center gap-1.5 text-[9.5px] font-medium text-amber-300/90">
                  <span className="rounded bg-amber-400/15 px-1.5 py-0.5">
                    {echoSourceLabel}
                  </span>
                  <span className="text-zinc-400">{activeDejaVu.days_ago}天前留下的印记</span>
                </div>
                <p className="break-words whitespace-pre-wrap text-zinc-200/95">
                  {activeDejaVu.excerpt}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* 极简悬浮微操作：心声开关 / 引用 / 重说 / 复制（流式生成中隐藏） */}
      {!msg.streaming && msg.content.trim().length > 0 && (
        <div className="flex items-center gap-1 pl-1 text-[9.5px] text-zinc-500">
          {msg.innerOs && (
            <button
              type="button"
              onClick={toggleInnerOs}
              className={cn(
                "inline-flex cursor-pointer items-center gap-0.5 rounded-full border px-1.5 py-0.5 transition",
                peekingOs
                  ? "border-rose-400/55 bg-rose-500/20 text-rose-200"
                  : "border-rose-400/20 bg-rose-500/[0.06] text-rose-300/80 hover:border-rose-400/45 hover:text-rose-100"
              )}
              title="贴耳偷听未说出口的内心 OS"
            >
              <Heart className={cn("h-2.5 w-2.5", peekingOs && "fill-rose-400 text-rose-400")} />
              <span>{peekingOs ? "收起心声" : "心声"}</span>
            </button>
          )}
          <div className="flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover/row:opacity-100">
            {onQuote && (
              <button
                type="button"
                onClick={() => onQuote(msg.content)}
                className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-white/[0.07] hover:text-zinc-200"
                title="引用这句话回复"
              >
                <Quote className="h-2.5 w-2.5" />
                引用
              </button>
            )}
            {isLastAssistant && onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-white/[0.07] hover:text-amber-200"
                title="让他重新说一遍"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                重说
              </button>
            )}
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(msg.content).catch(() => {})}
              className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-white/[0.07] hover:text-zinc-200"
              title="复制"
            >
              <Copy className="h-2.5 w-2.5" />
              复制
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
};

export const ChatBubble = React.memo(ChatBubbleInner);
