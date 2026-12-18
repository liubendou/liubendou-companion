import React from "react";
import { cn } from "../../lib/cn";

interface BorderBeamProps {
  className?: string;
  colorFrom?: string;
  colorTo?: string;
  durationSec?: number;
}

/**
 * Magic UI 风格流光边框微动效：沿着玻璃边缘缓缓流转的极细光束，颜色随六本豆情绪实时渐变
 */
export const BorderBeam: React.FC<BorderBeamProps> = ({
  className,
  colorFrom = "#fb7185",
  colorTo = "#e5c07b",
  durationSec = 9,
}) => {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 rounded-[inherit] overflow-hidden",
        className
      )}
    >
      <div
        className="absolute -inset-[120%] opacity-55"
        style={{
          background: `conic-gradient(from 0deg, transparent 0deg, transparent 275deg, ${colorFrom} 325deg, ${colorTo} 355deg, transparent 360deg)`,
          animation: `spinBeam ${durationSec}s linear infinite`,
        }}
      />
      {/* 内部遮罩保留精致 1px 流光细边 */}
      <div className="absolute inset-[1px] rounded-[inherit] bg-[#0b0912]/94" />
    </div>
  );
};
