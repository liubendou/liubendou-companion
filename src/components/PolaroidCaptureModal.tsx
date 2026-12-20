import React, { useEffect, useRef } from "react";
import { downloadDataUrl } from "../pet/polaroidCard";
import { PetSoundEngine } from "../pet/soundFx";

export interface PolaroidCaptureModalProps {
  open: boolean;
  dataUrl: string | null;
  caption: string;
  mood: string;
  onClose: () => void;
  onRetake?: () => void;
}

/**
 * 暗房显影拍立得弹窗
 * - 打开时播放快门 + 相纸滑擦拟音，并触发 1.1s 乳白欠曝 → 清晰成片 CSS 显影过渡
 * - 纯本地下载保存 WebP/PNG，无网络上传
 */
export const PolaroidCaptureModal: React.FC<PolaroidCaptureModalProps> = ({
  open,
  dataUrl,
  caption,
  mood,
  onClose,
  onRetake,
}) => {
  const lastSoundUrlRef = useRef<string | null>(null);
  const isYandere = mood === "yandere";

  useEffect(() => {
    if (!open || !dataUrl) {
      lastSoundUrlRef.current = null;
      return;
    }
    if (lastSoundUrlRef.current === dataUrl) return;
    lastSoundUrlRef.current = dataUrl;

    const sound = PetSoundEngine.shared();
    sound.playCameraShutter();
    const timer = window.setTimeout(() => {
      sound.playFilmEject();
    }, 85);
    return () => window.clearTimeout(timer);
  }, [open, dataUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !dataUrl) return null;

  const handleSave = () => {
    const ext = dataUrl.startsWith("data:image/webp") ? "webp" : "png";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    downloadDataUrl(dataUrl, `liubendou-polaroid-${mood}-${stamp}.${ext}`);
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="拍立得纪念卡"
    >
      <style>{`
        @keyframes lbd-polaroid-develop {
          0% {
            opacity: 0.92;
            transform: translateY(34px) scale(0.95) rotate(-2.2deg);
            filter: brightness(1.85) contrast(0.35) saturate(0.2);
          }
          38% {
            opacity: 1;
            transform: translateY(6px) scale(1) rotate(-1.1deg);
            filter: brightness(1.38) contrast(0.62) saturate(0.55);
          }
          100% {
            opacity: 1;
            transform: translateY(0) scale(1) rotate(-0.6deg);
            filter: brightness(1) contrast(1) saturate(1);
          }
        }
        .lbd-polaroid-film {
          animation: lbd-polaroid-develop 1.1s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
      `}</style>

      <div
        className="flex max-h-[92vh] w-full max-w-[392px] flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`w-full overflow-hidden rounded-xl border shadow-2xl ${
            isYandere ? "border-rose-500/60 bg-[#1a060f]" : "border-amber-200/40 bg-[#f6f1e6]"
          }`}
        >
          <img
            key={dataUrl.slice(0, 64) + dataUrl.length}
            src={dataUrl}
            alt={caption || "六本豆拍立得纪念卡"}
            className="lbd-polaroid-film block h-auto w-full select-none object-contain"
          />
        </div>

        <div className="flex w-full items-center justify-center gap-2">
          <button
            type="button"
            onClick={handleSave}
            className={`cursor-pointer rounded-full px-4 py-2 text-[12px] font-semibold transition ${
              isYandere
                ? "bg-rose-600 text-white hover:bg-rose-500"
                : "bg-amber-300 text-zinc-900 hover:bg-amber-200"
            }`}
          >
            保存纪念卡
          </button>
          {onRetake && (
            <button
              type="button"
              onClick={onRetake}
              className="cursor-pointer rounded-full border border-white/20 bg-white/10 px-3.5 py-2 text-[12px] text-white transition hover:bg-white/20"
            >
              再拍一张
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full border border-white/15 bg-black/50 px-3.5 py-2 text-[12px] text-zinc-200 transition hover:bg-black/75"
          >
            收起
          </button>
        </div>

        <div className={`text-center text-[11px] ${isYandere ? "text-rose-200/85" : "text-zinc-300/85"}`}>
          {isYandere ? "专属留档 · 不许删（仅保存在你的本地电脑）" : "100% 本地合成显影 · 零云端上传"}
        </div>
      </div>
    </div>
  );
};

export default PolaroidCaptureModal;
