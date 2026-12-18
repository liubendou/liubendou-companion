import React, { useRef } from "react";
import { motion, useMotionValue, useSpring } from "motion/react";
import { cn } from "../../lib/cn";

interface MagneticButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  strength?: number;
  active?: boolean;
}

/**
 * Aceternity / Motion Primitives 风格物理磁性微互动按钮
 * 鼠标掠过时产生柔和物理磁吸，点击时带真实弹簧阻尼回弹
 */
export const MagneticButton: React.FC<MagneticButtonProps> = ({
  children,
  className,
  strength = 0.24,
  active = false,
  onClick,
  title,
  type = "button",
  disabled,
}) => {
  const ref = useRef<HTMLButtonElement>(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 360, damping: 24, mass: 0.5 });
  const sy = useSpring(my, { stiffness: 360, damping: 24, mass: 0.5 });

  const handleMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    const el = ref.current;
    if (!el || disabled) return;
    const rect = el.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    mx.set(dx * strength);
    my.set(dy * strength);
  };

  const handleLeave = () => {
    mx.set(0);
    my.set(0);
  };

  return (
    <motion.button
      ref={ref}
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{ x: sx, y: sy }}
      whileTap={{ scale: 0.92 }}
      whileHover={{ scale: 1.04 }}
      transition={{ type: "spring", stiffness: 450, damping: 26 }}
      className={cn(
        "relative inline-flex items-center justify-center gap-1 rounded-xl border text-xs font-medium transition-colors cursor-pointer select-none",
        active
          ? "border-rose-400/50 bg-rose-500/20 text-rose-100 shadow-[0_0_16px_rgba(244,63,94,0.22)]"
          : "border-white/10 bg-white/[0.04] text-zinc-300 hover:border-rose-300/35 hover:bg-white/[0.09] hover:text-white",
        disabled && "opacity-40 pointer-events-none",
        className
      )}
    >
      {children}
    </motion.button>
  );
};
