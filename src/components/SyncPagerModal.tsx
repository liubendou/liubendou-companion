import React, { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Copy,
  Loader2,
  Mail,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Unlink,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { FriendPostcard, SyncStatus } from "../lib/v7Types";

interface SyncPagerModalProps {
  open: boolean;
  status: SyncStatus | null;
  postcards: Array<FriendPostcard & { card_kind?: string; stamp?: string }>;
  onClose: () => void;
  onPair: (passphrase: string) => Promise<void>;
  onUnpair: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onToggleFriendVisit: (enabled: boolean) => Promise<void>;
  onSendPostcard: (toCode: string, message: string, cardKind?: string, stamp?: string) => Promise<void>;
  onDemoFriendVisit: () => Promise<void>;
  onMarkPostcardsSeen: () => void;
}

const CARD_KIND_OPTIONS = [
  { id: "note", label: "小纸条" },
  { id: "snack_bomb", label: "零食炸弹" },
  { id: "jealous_stamp", label: "吃醋警告章" },
  { id: "night_owl_badge", label: "熬夜狱友章" },
] as const;

const CARD_KIND_LABELS: Record<string, string> = {
  snack_bomb: "零食炸弹",
  jealous_stamp: "吃醋警告章",
  night_owl_badge: "熬夜狱友章",
};

export const SyncPagerModal: React.FC<SyncPagerModalProps> = ({
  open,
  status,
  postcards,
  onClose,
  onPair,
  onUnpair,
  onSyncNow,
  onToggleFriendVisit,
  onSendPostcard,
  onDemoFriendVisit,
  onMarkPostcardsSeen,
}) => {
  const [tab, setTab] = useState<"sync" | "friend">("sync");
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [toCode, setToCode] = useState("");
  const [cardMsg, setCardMsg] = useState("");
  const [cardKind, setCardKind] = useState<string>("note");
  const [cardStamp, setCardStamp] = useState<string>("");

  const copy = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    toast.success(`已复制${label}`);
  };

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphrase.trim().length < 4 || busy) return;
    setBusy(true);
    try {
      await onPair(passphrase.trim());
      setPassphrase("");
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await onSyncNow();
    } finally {
      setSyncing(false);
    }
  };

  const handleSendCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toCode.trim() || !cardMsg.trim() || busy) return;
    setBusy(true);
    try {
      await onSendPostcard(
        toCode.trim(),
        cardMsg.trim(),
        cardKind !== "note" ? cardKind : undefined,
        cardStamp.trim() || undefined
      );
      setCardMsg("");
      setCardStamp("");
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
            className="flex h-[88%] w-full flex-col overflow-hidden rounded-2xl border border-cyan-300/25 bg-[#101320]/98 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
              <div className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-[10.5px]">
                <button
                  onClick={() => setTab("sync")}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 transition ${
                    tab === "sync" ? "bg-cyan-500/25 text-cyan-100" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Radio className="h-3 w-3" />
                  传呼机 &amp; 双机同魂
                </button>
                <button
                  onClick={() => {
                    setTab("friend");
                    onMarkPostcardsSeen();
                  }}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 transition ${
                    tab === "friend" ? "bg-rose-500/25 text-rose-100" : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Users className="h-3 w-3" />
                  好友串门
                  {(status?.unread_postcards ?? 0) > 0 && (
                    <span className="rounded-full bg-rose-500 px-1 text-[8px] text-white">
                      {status?.unread_postcards}
                    </span>
                  )}
                </button>
              </div>
              <button
                onClick={onClose}
                className="cursor-pointer rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {tab === "sync" ? (
              <div className="lbd-scroll flex-1 space-y-3 overflow-y-auto p-3.5">
                <div className="flex items-start gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] p-2.5 text-[10px] leading-relaxed text-emerald-100/90">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  <span>
                    零知识端到端加密（ChaCha20-Poly1305 + PBKDF2-120000）。你的私人暗号绝不离开本机，服务器只保存无法解读的密文。
                  </span>
                </div>

                {status?.paired ? (
                  <div className="space-y-2.5 rounded-xl border border-cyan-300/25 bg-white/[0.03] p-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-cyan-100">
                        已绑定灵魂信道 · <code className="text-cyan-300">{status.mailbox_short}</code>
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[9px] ${
                          status.relay_reachable
                            ? "bg-emerald-500/20 text-emerald-200"
                            : "bg-amber-500/20 text-amber-200"
                        }`}
                      >
                        {status.relay_reachable ? "中继在线" : "待推送/离线"}
                      </span>
                    </div>

                    <div className="rounded-lg border border-white/10 bg-black/30 p-2">
                      <div className="text-[9.5px] text-zinc-400">
                        手机免装 App 传呼机（浏览器打开并输入同一暗号，可添加到主屏幕）：
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <code className="truncate text-[10.5px] text-cyan-200">
                          {status.pager_url}
                        </code>
                        <button
                          onClick={() => copy(status.pager_url, "传呼机网址")}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded bg-cyan-500/20 px-2 py-0.5 text-[9.5px] text-cyan-100 hover:bg-cyan-500/35"
                        >
                          <Copy className="h-2.5 w-2.5" />
                          复制
                        </button>
                      </div>
                    </div>

                    <div className="text-[9.5px] text-zinc-400">
                      上次双机同步：{status.last_sync_at ?? "尚未同步"}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        disabled={syncing}
                        onClick={() => void handleSync()}
                        className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 py-2 text-[11px] font-semibold text-white hover:brightness-110 disabled:opacity-60"
                      >
                        {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                        {syncing ? "加密同步中…" : "立即双机同魂同步"}
                      </button>
                      <button
                        onClick={() => void onUnpair()}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-white/15 px-3 py-2 text-[11px] text-zinc-300 hover:border-rose-400/40 hover:text-rose-200"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                        解绑
                      </button>
                    </div>
                  </div>
                ) : (
                  <form
                    onSubmit={handlePair}
                    className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-3"
                  >
                    <div className="text-[11px] font-medium text-rose-50">
                      设置你专属的「灵魂暗号」
                    </div>
                    <p className="text-[10px] leading-relaxed text-zinc-400">
                      在两台 Windows 电脑和手机传呼机网页输入<strong className="text-rose-100">完全相同</strong>的暗号，就能让它们共享同一个六本豆的记忆、梦境、星图和实时消息。
                    </p>
                    <input
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="输入至少 4 位私人暗号（建议 8 位以上）"
                      className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-[12px] text-white outline-none focus:border-cyan-400/60"
                    />
                    <button
                      type="submit"
                      disabled={busy || passphrase.trim().length < 4}
                      className="w-full cursor-pointer rounded-xl bg-gradient-to-r from-cyan-500 to-rose-500 py-2 text-[11.5px] font-semibold text-white hover:brightness-110 disabled:opacity-50"
                    >
                      {busy ? "正在本地派生密钥…" : "生成端到端加密信道"}
                    </button>
                  </form>
                )}

                <div className="rounded-xl border border-white/8 bg-white/[0.02] p-2.5 text-[9.5px] leading-relaxed text-zinc-400">
                  小提示：出门用手机给家里开着的电脑发消息，本地 Qwen3.5-4B 算完后会自动加密推回手机；如果电脑关机，消息会安全留在密文信箱，开机立刻回复你。
                </div>
              </div>
            ) : (
              <div className="lbd-scroll flex-1 space-y-3 overflow-y-auto p-3.5">
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div>
                    <div className="text-[11px] font-medium text-rose-50">允许好友小狗窗外串门</div>
                    <div className="text-[9.5px] text-zinc-400">
                      仅接收 100 字调皮明信片，绝不发送任何聊天记录
                    </div>
                  </div>
                  <button
                    onClick={() => void onToggleFriendVisit(!(status?.friend_visit_enabled ?? false))}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-[10px] font-medium transition ${
                      status?.friend_visit_enabled
                        ? "border-rose-400 bg-rose-500/30 text-rose-50"
                        : "border-white/15 text-zinc-400"
                    }`}
                  >
                    {status?.friend_visit_enabled ? "已开启" : "已关闭"}
                  </button>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-amber-200/20 bg-amber-300/[0.05] px-3 py-2">
                  <div className="text-[10.5px] text-amber-100">
                    我的串门码：
                    <code className="ml-1 font-mono text-[12px] font-bold tracking-widest text-amber-200">
                      {status?.friend_code ?? "--------"}
                    </code>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => status && copy(status.friend_code, "串门码")}
                      className="cursor-pointer rounded bg-white/10 px-2 py-0.5 text-[9.5px] text-amber-100 hover:bg-white/20"
                    >
                      复制
                    </button>
                    <button
                      onClick={() => void onDemoFriendVisit()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded bg-rose-500/25 px-2 py-0.5 text-[9.5px] text-rose-100 hover:bg-rose-500/40"
                      title="立刻在房间窗户试演一次好友小狗探头"
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      试演
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={handleSendCard}
                  className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3"
                >
                  <div className="text-[10.5px] font-medium text-rose-100">寄一张调皮明信片给朋友</div>
                  <input
                    value={toCode}
                    onChange={(e) => setToCode(e.target.value.toUpperCase())}
                    maxLength={8}
                    placeholder="对方 8 位串门码"
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 font-mono text-[11.5px] tracking-wider text-white outline-none focus:border-rose-400/50"
                  />
                  <input
                    value={cardMsg}
                    onChange={(e) => setCardMsg(e.target.value)}
                    maxLength={100}
                    placeholder="写一句调皮的打招呼（对方六本豆会吃醋哦）"
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11.5px] text-white outline-none focus:border-rose-400/50"
                  />
                  <div className="flex flex-wrap gap-1">
                    {CARD_KIND_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCardKind(opt.id)}
                        className={`cursor-pointer rounded-full border px-2 py-0.5 text-[9.5px] transition ${
                          cardKind === opt.id
                            ? "border-rose-300/60 bg-rose-500/25 text-rose-50"
                            : "border-white/10 bg-black/20 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <input
                    value={cardStamp}
                    onChange={(e) => setCardStamp(e.target.value)}
                    maxLength={12}
                    placeholder="可选火漆印章短词（最多 12 字）"
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 text-[10.5px] text-white outline-none focus:border-rose-400/50"
                  />
                  <button
                    type="submit"
                    disabled={busy || toCode.trim().length !== 8 || !cardMsg.trim()}
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-rose-500/30 py-1.5 text-[11px] font-medium text-rose-50 hover:bg-rose-500/45 disabled:opacity-50"
                  >
                    <Send className="h-3 w-3" />
                    寄出明信片
                  </button>
                </form>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-1 text-[10px] text-zinc-400">
                    <Mail className="h-3 w-3" />
                    收到的明信片（{postcards.length}）
                  </div>
                  {postcards.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-white/8 bg-white/[0.03] p-2.5 text-[10.5px]"
                    >
                      <div className="flex items-center justify-between text-amber-200">
                        <span className="flex flex-wrap items-center gap-1 font-medium">
                          <span>{p.from_name}</span>
                          {p.card_kind && CARD_KIND_LABELS[p.card_kind] && (
                            <span className="rounded bg-rose-500/25 px-1.5 py-0.2 text-[8.5px] text-rose-100">
                              {CARD_KIND_LABELS[p.card_kind]}
                            </span>
                          )}
                          {p.stamp && (
                            <span className="rounded border border-amber-300/30 px-1 text-[8.5px] text-amber-100">
                              {p.stamp}
                            </span>
                          )}
                        </span>
                        <span className="text-[9px] text-zinc-500">{p.received_at}</span>
                      </div>
                      <p className="mt-1 text-zinc-200">{p.message}</p>
                    </div>
                  ))}
                  {postcards.length === 0 && (
                    <div className="py-4 text-center text-[10.5px] text-zinc-500">
                      还没有收到好友串门明信片。
                    </div>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
