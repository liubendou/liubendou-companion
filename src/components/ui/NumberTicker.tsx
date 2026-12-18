import React, { useEffect, useState } from "react";
import { animate } from "motion";
import { cn } from "../../lib/cn";

interface NumberTickerProps {
  value: number;
  className?: string;
}

/**
 * Magic UI 风格数字平滑滚动计数器（等宽数字防抖动）
 */
export const NumberTicker: React.FC<NumberTickerProps> = ({ value, className }) => {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const controls = animate(display, value, {
      duration: 0.55,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
  }, [value]);

  return (
    <span className={cn("tabular-nums tracking-tight", className)}>
      {display.toLocaleString("zh-CN")}
    </span>
  );
};
