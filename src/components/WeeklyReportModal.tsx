/**
 * 每周罪证周报弹窗（540×960 离屏合成预览 + 私密打码开关 + 一键本地保存）
 * - 默认开启「私密打码」保护置顶记忆摘录隐私
 * - 绝不自动写入同步相册，仅用户主动点击后下载本地文件
 * - 零 ctx.shadowBlur
 */
import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Download, Eye, EyeOff, RefreshCw, X } from "lucide-react";
import {
  downloadDataUrl,
  renderWeeklyReportCardDataUrl,
  type WeeklyReportCardInput,
} from "../pet/polaroidCard";

interface WeeklyReportModalProps {
  open: boolean;
  report: WeeklyReportCardInput | null;
  loading?: boolean;
  onClose: () => void;
  onRefresh?: () => void;
}

export const WeeklyReportModal: React.FC<WeeklyReportModalProps> = ({
  open,
  report,
  loading = false,
  onClose,
  onRefresh,
}) => {
  const [maskSensitive, setMaskSensitive] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string>("");

  useEffect(() => {
    if (!open || !report) {
      setPreviewUrl("");
      return;
    }
    const url = renderWeeklyReportCardDataUrl(report, maskSensitive);
    setPreviewUrl(url);
  }, [open, report, maskSensitive]);

  const handleSave = () => {
    if (!previewUrl || !report) return;
    const isPng = previewUrl.startsWith("data:image/png");
    const ext = isPng ? "png" : "webp";
    const key = (report.week_key || "weekly").replace(/[^a-zA-Z0-9_-]/g, "");
    downloadDataUrl(previewUrl, `liubendou-weekly-${key}.${ext}`);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/72 p-4 backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 10 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-[380px] flex-col overflow-hidden rounded-2xl border border-amber-200/25 bg-[#150d1c]/95 text-rose-50 shadow-2xl"
          >
            {/* 头部 */}
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div>
                <h3 className="font-serif text-[14px] font-semibold text-amber-100">
                  每周罪证周报
                </h3>
                <p className="text-[10px] text-rose-200/70">
                  {report?.week_key ? `档案号 ${report.week_key}` : "偷记小本本 · 仅本地保存"}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {onRefresh && (
                  <button
                    type="button"
                    onClick={onRefresh}
                    disabled={loading}
                    title="刷新周报统计"
                    className="cursor-pointer rounded-full border border-white/15 bg-white/5 p-1.5 text-amber-100 transition hover:bg-white/10 disabled:opacity-40"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭周报"
                  className="cursor-pointer rounded-full border border-white/15 bg-white/5 p-1.5 text-zinc-300 transition hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 预览区 */}
            <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-[#0c0712] p-3">
              {loading && !previewUrl ? (
                <div className="text-[12px] text-amber-100/70">正在翻查本周罪证…</div>
              ) : previewUrl ? (
                <img
                  src={previewUrl}
                  alt="每周罪证周报预览"
                  draggable={false}
                  className="max-h-[58vh] w-auto rounded-lg border border-amber-200/20 object-contain shadow-xl"
                />
              ) : (
                <div className="text-center text-[11.5px] leading-relaxed text-zinc-400">
                  暂无本周周报数据。
                  <br />
                  先和六本豆聊几句再回来翻小本本吧。
                </div>
              )}
            </div>

            {/* 底部操作栏 */}
            <div className="flex items-center justify-between gap-2 border-t border-white/10 px-4 py-3">
              <button
                type="button"
                onClick={() => setMaskSensitive((v) => !v)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                  maskSensitive
                    ? "border-emerald-300/45 bg-emerald-500/15 text-emerald-100"
                    : "border-rose-300/35 bg-rose-500/15 text-rose-100"
                }`}
              >
                {maskSensitive ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
                <span>{maskSensitive ? "私密打码：开" : "私密打码：关"}</span>
              </button>

              <button
                type="button"
                onClick={handleSave}
                disabled={!previewUrl}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-amber-300/50 bg-amber-400/20 px-3.5 py-1.5 text-[11px] font-semibold text-amber-100 transition hover:bg-amber-400/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>保存本地长图</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
