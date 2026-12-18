import React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Download, ShieldCheck, X } from "lucide-react";

export interface UpdateInfo {
  has_update: boolean;
  current_version: string;
  latest_version: string;
  channel: string;
  url: string;
  sha256: string;
  size: number;
  notes: string[];
  pub_date: string;
  notify?: boolean;
  force?: boolean;
  push_message?: string;
}

export interface UpdateProgress {
  downloaded: number;
  total: number;
  percent: number;
  stage: string;
}

interface UpdateModalProps {
  open: boolean;
  info: UpdateInfo | null;
  progress: UpdateProgress | null;
  installing: boolean;
  error: string | null;
  onClose: () => void;
  onInstall: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  info,
  progress,
  installing,
  error,
  onClose,
  onInstall,
}) => {
  return (
    <AnimatePresence>
      {open && info && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex items-center justify-center rounded-[22px] bg-black/70 p-4 backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 6 }}
            className="w-full max-w-[330px] rounded-2xl border border-rose-400/30 bg-[#140d1f]/98 p-4 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
          >
            <div className="mb-2.5 flex items-start justify-between">
              <div>
                <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-rose-50">
                  <Download className="h-4 w-4 text-rose-400" />
                  <span>发现新版本 v{info.latest_version}</span>
                  {info.force && (
                    <span className="rounded-full bg-rose-500/35 px-1.5 py-0.5 text-[9px] text-rose-100">
                      重要推送
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[10.5px] text-zinc-400">
                  当前 v{info.current_version} · 仅更新 ~{Math.max(1, Math.round((info.size || 17 * 1024 * 1024) / 1048576))} MB，保留全部记忆与本地模型
                </div>
              </div>
              {!installing && (
                <button
                  onClick={onClose}
                  className="rounded-lg p-1 text-zinc-500 hover:bg-white/10 hover:text-zinc-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {info.push_message && (
              <div className="mb-2.5 rounded-xl border border-amber-300/30 bg-amber-300/[0.08] px-2.5 py-1.5 font-serif text-[11px] leading-relaxed text-amber-100">
                “{info.push_message}”
              </div>
            )}

            {info.notes.length > 0 && (
              <ul className="lbd-scroll mb-3 max-h-36 space-y-1 overflow-y-auto rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5 text-[11px] leading-relaxed text-zinc-200">
                {info.notes.map((n, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-rose-400" />
                    <span>{n}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="mb-3 flex items-center gap-1.5 text-[10px] text-emerald-300/80">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>SHA-256 完整性校验 · 北京节点高速直连 · 不重下 2.52 GB 模型</span>
            </div>

            {progress && (
              <div className="mb-3 space-y-1">
                <div className="flex items-center justify-between text-[10.5px] text-rose-200">
                  <span className="truncate">{progress.stage}</span>
                  <span className="tabular-nums">{progress.percent.toFixed(0)}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-rose-500 via-pink-400 to-amber-200"
                    animate={{ width: `${Math.min(100, progress.percent)}%` }}
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="mb-2.5 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[10.5px] text-red-200">
                {error}
              </div>
            )}

            <div className="flex items-center gap-2">
              {!installing && (
                <button
                  onClick={onClose}
                  className="flex-1 rounded-xl border border-white/10 py-2 text-[11.5px] text-zinc-300 transition hover:bg-white/[0.06] cursor-pointer"
                >
                  稍后再说
                </button>
              )}
              <button
                disabled={installing}
                onClick={onInstall}
                className="flex-1 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 py-2 text-[11.5px] font-semibold text-white shadow-[0_6px_18px_rgba(225,29,72,0.4)] transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
              >
                {installing ? "升级准备中..." : "立即更新"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
