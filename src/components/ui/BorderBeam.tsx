import React, { useEffect, useState } from "react";
import { cn } from "../../lib/cn";

interface BorderBeamProps {
  className?: string;
  colorFrom?: string;
  colorTo?: string;
  durationSec?: number;
}

/**
 * Magic UI 风格流光边框微动效：沿着玻璃边缘缓缓流转的极细光束，颜色随六本豆情绪实时渐变
 * - 采用紧凑 -inset-[46%] 对角线覆盖，相比 -inset-[120%] 降低约 70% GPU 合成面积
 * - 窗口隐藏/最小化时自动暂停旋转动画，零后台 GPU 占用
 */
export const BorderBeam: React.FC<BorderBeamProps> = ({
  className,
  colorFrom = "#fb7185",
  colorTo = "#e5c07b",
  durationSec = 9,
}) => {
  const [paused, setPaused] = useState(() =>
    typeof document !== "undefined" ? document.hidden : false
  );

  useEffect(() => {
    const onVis = () => setPaused(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 rounded-[inherit] overflow-hidden",
        className
      )}
    >
      <div
        className="absolute -inset-[46%] opacity-55 will-change-transform"
        style={{
          background: `conic-gradient(from 0deg, transparent 0deg, transparent 275deg, ${colorFrom} 325deg, ${colorTo} 355deg, transparent 360deg)`,
          animation: `spinBeam ${durationSec}s linear infinite`,
          animationPlayState: paused ? "paused" : "running",
        }}
      />
      {/* 内部遮罩保留精致 1px 流光细边 */}
      <div className="absolute inset-[1px] rounded-[inherit] bg-[#0b0912]/94" />
    </div>
  );
};
