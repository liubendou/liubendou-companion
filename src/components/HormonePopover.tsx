import React from "react";
import { motion } from "motion/react";
import { BookHeart, Ghost, Home, Music2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { SpotlightCard } from "./ui/SpotlightCard";
import { cn } from "../lib/cn";

export interface HormoneBarItem {
  label: string;
  value: number;
  color: string;
}

interface HormonePopoverProps {
  hormoneBars: HormoneBarItem[];
  trustBase: number;
  repairCount: number;
  appVersion: string;
  brainLabel: string;
  engineBackend: string;
  checkingUpdate: boolean;
  onEnterRoom: () => void;
  onOpenStage: () => void;
  onOpenStudio: (tab?: "companion" | "memories" | "brain" | "diag") => void;
  onToggleMini: () => void;
  onCheckUpdate: () => void;
}

/** v0.10.0 极简心率仪表浮层（原 20+ 杂乱开关已全部迁移至独立按需「控制中心与记忆档案馆」） */
export const HormonePopover: React.FC<HormonePopoverProps> = ({
  hormoneBars,
  trustBase,
  repairCount,
  appVersion,
  brainLabel,
  engineBackend,
  checkingUpdate,
  onEnterRoom,
  onOpenStage,
  onOpenStudio,
  onToggleMini,
  onCheckUpdate,
}) => {
  return (
    <motion.div
      key="hormones-drawer"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="relative z-20 overflow-hidden px-3 pb-2"
    >
      <SpotlightCard className="p-3">
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          {hormoneBars.map((bar) => (
            <div key={bar.label} className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-zinc-400">{bar.label}</span>
                <span className="tabular-nums font-medium text-zinc-200">
                  {Math.round(bar.value)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                <motion.div
                  className={cn("h-full rounded-full bg-gradient-to-r", bar.color)}
                  animate={{ width: `${Math.min(100, Math.max(0, bar.value))}%` }}
                  transition={{ type: "spring", stiffness: 180, damping: 24 }}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="mt-2.5 space-y-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-amber-200/90">
              信任底座（已完成 {repairCount} 次勾小指修复）
            </span>
            <span className="tabular-nums font-medium text-amber-100">
              {Math.round(trustBase)} / 100
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 via-rose-300 to-amber-100"
              animate={{ width: `${Math.min(100, Math.max(0, trustBase))}%` }}
              transition={{ type: "spring", stiffness: 160, damping: 24 }}
            />
          </div>
        </div>

        {/* 4 个高定直达入口 */}
        <div className="mt-3 grid grid-cols-2 gap-1.5 text-[10.5px]">
          <button
            onClick={onEnterRoom}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-amber-300/25 bg-amber-300/[0.08] py-1.5 font-medium text-amber-100 transition hover:bg-amber-300/20"
          >
            <Home className="h-3.5 w-3.5 text-amber-200" />
            <span>进入他的阁楼</span>
          </button>
          <button
            onClick={onOpenStage}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-rose-300/25 bg-rose-500/[0.1] py-1.5 font-medium text-rose-100 transition hover:bg-rose-500/22"
          >
            <Music2 className="h-3.5 w-3.5 text-rose-300" />
            <span>声色歌词舞台</span>
          </button>
          <button
            onClick={() => onOpenStudio("memories")}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] py-1.5 font-medium text-zinc-100 transition hover:bg-white/10"
          >
            <BookHeart className="h-3.5 w-3.5 text-pink-300" />
            <span>记忆档案馆</span>
          </button>
          <button
            onClick={() => onOpenStudio("companion")}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-cyan-300/25 bg-cyan-500/[0.08] py-1.5 font-medium text-cyan-100 transition hover:bg-cyan-500/20"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-200" />
            <span>控制中心与设置</span>
          </button>
        </div>

        <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.06] pt-2 text-[10px] text-zinc-400">
          <button
            onClick={() => onOpenStudio("brain")}
            className="truncate text-left hover:text-amber-100 cursor-pointer"
            title="点击切换本地 4B / 5070 局域网 / 云端 API"
          >
            v{appVersion} · {brainLabel || engineBackend.toUpperCase()}
          </button>
          <div className="flex shrink-0 items-center gap-1">
            <button
              onClick={onToggleMini}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-zinc-300 transition hover:bg-white/10 hover:text-rose-100"
              title="切换纯桌宠迷你模式"
            >
              <Ghost className="h-2.5 w-2.5" />
              纯桌宠
            </button>
            <button
              disabled={checkingUpdate}
              onClick={onCheckUpdate}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/10 px-2 py-0.5 text-rose-200 transition hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw className={cn("h-2.5 w-2.5", checkingUpdate && "animate-spin")} />
              {checkingUpdate ? "检查中" : "检查更新"}
            </button>
          </div>
        </div>
      </SpotlightCard>
    </motion.div>
  );
};
