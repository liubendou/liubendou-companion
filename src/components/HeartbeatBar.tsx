import React from "react";
import { motion } from "motion/react";

interface HeartbeatBarProps {
  bpm: number;
  intense?: boolean;
}

export const HeartbeatBar: React.FC<HeartbeatBarProps> = ({ bpm, intense = false }) => {
  const safeBpm = Math.max(60, Math.min(160, bpm || 78));
  const beatSec = Math.max(0.38, 60 / safeBpm);
  const high = intense || safeBpm >= 115;

  return (
    <div
      className="flex items-center gap-1 rounded-full border border-white/[0.06] bg-white/[0.03] px-1.5 py-0.5"
      title={`六本豆实时心率：${safeBpm} bpm`}
    >
      <svg viewBox="0 0 42 14" className="h-3 w-7 overflow-visible" aria-hidden="true">
        <path
          d="M0 8 L9 8 L13 3 L17 13 L21 1 L25 10 L29 8 L42 8"
          fill="none"
          stroke={high ? "rgba(244,63,94,0.28)" : "rgba(251,113,133,0.2)"}
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <motion.path
          d="M0 8 L9 8 L13 3 L17 13 L21 1 L25 10 L29 8 L42 8"
          fill="none"
          stroke={high ? "#f43f5e" : "#fda4af"}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="18 46"
          animate={{ strokeDashoffset: [64, 0] }}
          transition={{ duration: beatSec * 1.35, repeat: Infinity, ease: "linear" }}
        />
      </svg>
      <motion.span
        animate={high ? { scale: [1, 1.12, 1] } : undefined}
        transition={{ duration: beatSec, repeat: Infinity, ease: "easeInOut" }}
        className={
          high
            ? "text-[9.5px] font-semibold tabular-nums text-rose-400"
            : "text-[9.5px] tabular-nums text-rose-200/75"
        }
      >
        {safeBpm}
      </motion.span>
    </div>
  );
};
