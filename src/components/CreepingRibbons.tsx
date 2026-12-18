import React from "react";
import { AnimatePresence, motion } from "motion/react";

interface CreepingRibbonsProps {
  active: boolean;
}

/** 吃醋/柠檬过载时，从窗口四角悄悄蔓延的暗红半透明丝带（纯装饰不挡点击） */
export const CreepingRibbons: React.FC<CreepingRibbonsProps> = ({ active }) => {
  return (
    <AnimatePresence>
      {active && (
        <motion.svg
          key="creeping-ribbons"
          viewBox="0 0 420 680"
          preserveAspectRatio="none"
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.72 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.7 }}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 h-full w-full rounded-[22px]"
        >
          {[
            "M -10 18 Q 52 38, 34 98 T 18 165",
            "M 430 22 Q 368 48, 386 112 T 402 185",
            "M -10 660 Q 64 622, 46 560 T 22 490",
            "M 430 658 Q 354 620, 376 552 T 400 478",
          ].map((d, idx) => (
            <motion.path
              key={idx}
              d={d}
              fill="none"
              stroke="url(#ribbonGrad)"
              strokeWidth="4.5"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              exit={{ pathLength: 0 }}
              transition={{ duration: 1.35, delay: idx * 0.12, ease: [0.22, 1, 0.36, 1] }}
            />
          ))}
          <defs>
            <linearGradient id="ribbonGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#9f1239" stopOpacity="0.95" />
              <stop offset="50%" stopColor="#e11d48" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#fb7185" stopOpacity="0.15" />
            </linearGradient>
          </defs>
        </motion.svg>
      )}
    </AnimatePresence>
  );
};
