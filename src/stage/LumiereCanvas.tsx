import React, { useEffect, useRef } from "react";
import {
  findActiveLineIndex,
  qualityConfig,
  type LyricLine,
  type StagePalette,
  type StageQuality,
} from "./lyrics";

interface LumiereCanvasProps {
  lines: LyricLine[];
  timeRef: React.MutableRefObject<number>;
  energyRef: React.MutableRefObject<number>;
  palette: StagePalette;
  quality: StageQuality;
  title: string;
}

/// 流光 (Lumière) —— 极轻 2D Canvas 动态倾斜书法逐字 + 熔金光晕绽放（零 PixiJS！）
export const LumiereCanvas: React.FC<LumiereCanvasProps> = ({
  lines,
  timeRef,
  energyRef,
  palette,
  quality,
  title,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastLineRef = useRef(-2);
  const lineEnterRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const q = qualityConfig(quality);
    const frameInterval = 1000 / q.fps;
    let lastDraw = 0;
    let raf = 0;
    let width = 1;
    let height = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.max(1, Math.floor(width * q.dpr));
      canvas.height = Math.max(1, Math.floor(height * q.dpr));
      ctx.setTransform(q.dpr, 0, 0, q.dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const serifFont = `"Noto Serif SC", "Songti SC", "KaiTi", "STKaiti", Georgia, serif`;
    const props = Array.from({ length: q.particles }, (_, i) => ({
      x: ((i * 73 + 19) % 100) / 100,
      y: ((i * 41 + 11) % 100) / 100,
      kind: i % 4, // 0 filled disc, 1 ring, 2 triangle, 3 tiny sparkle
      r: 10 + (i % 5) * 14,
      sp: 0.12 + (i % 4) * 0.08,
      ph: i * 1.3,
    }));

    const draw = (ts: number) => {
      raf = window.requestAnimationFrame(draw);
      if (document.hidden || ts - lastDraw < frameInterval) return;
      lastDraw = ts;

      const sec = ts * 0.001;
      const now = timeRef.current;
      const energy = energyRef.current;

      // 1. 深邃暗场底色
      const bg = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        16,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.72
      );
      bg.addColorStop(0, palette.bgMid);
      bg.addColorStop(0.7, palette.bgDeep);
      bg.addColorStop(1, "#020308");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // 2. 极简漂浮几何线稿（圆环 / 实心柔圆 / 三角 / 星点，复刻 preview-lumi.png）
      for (const p of props) {
        const px = p.x * width + Math.sin(sec * p.sp + p.ph) * 22;
        const py = p.y * height + Math.cos(sec * p.sp * 0.9 + p.ph) * 16;
        const pr = p.r * (1 + energy * 0.14);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(sec * 0.1 * (p.kind % 2 === 0 ? 1 : -1) + p.ph);
        if (p.kind === 0) {
          ctx.fillStyle = palette.orbC;
          ctx.globalAlpha = 0.22;
          ctx.beginPath();
          ctx.arc(0, 0, pr, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 1) {
          ctx.strokeStyle = palette.lineArt;
          ctx.globalAlpha = 0.35;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(0, 0, pr * 1.35, 0, Math.PI * 2);
          ctx.stroke();
        } else if (p.kind === 2) {
          ctx.fillStyle = palette.orbA;
          ctx.globalAlpha = 0.28;
          ctx.beginPath();
          ctx.moveTo(0, -pr);
          ctx.lineTo(pr * 0.9, pr * 0.75);
          ctx.lineTo(-pr * 0.9, pr * 0.75);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.strokeStyle = palette.accent;
          ctx.globalAlpha = 0.3 + energy * 0.35;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(-6, 0);
          ctx.lineTo(6, 0);
          ctx.moveTo(0, -6);
          ctx.lineTo(0, 6);
          ctx.stroke();
        }
        ctx.restore();
      }

      const activeIdx = findActiveLineIndex(lines, now);
      if (activeIdx !== lastLineRef.current) {
        lastLineRef.current = activeIdx;
        lineEnterRef.current = ts;
      }

      if (activeIdx < 0 || !lines[activeIdx]) {
        ctx.save();
        ctx.font = `600 ${Math.max(24, Math.min(44, width * 0.04))}px ${serifFont}`;
        ctx.fillStyle = palette.ink;
        ctx.globalAlpha = 0.78;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(title || "等待旋律响起…", width * 0.5, height * 0.48);
        ctx.restore();
        return;
      }

      // 3. 倾斜动态排字主词 + 当前字熔金光晕绽放
      const cur = lines[activeIdx];
      const enterP = Math.min(1, (ts - lineEnterRef.current) / 380);
      const enterEase = 1 - Math.pow(1 - enterP, 3);
      const angles = [-0.048, 0.036, -0.026, 0.042];
      const tilt = angles[activeIdx % angles.length] * enterEase;

      const glyphs = cur.words;
      let fontSize = Math.max(30, Math.min(72, width * 0.064));
      ctx.font = `italic 600 ${fontSize}px ${serifFont}`;
      const rawTotal = ctx.measureText(cur.text).width + glyphs.length * fontSize * 0.06;
      if (rawTotal > width * 0.84) {
        fontSize = Math.max(22, fontSize * ((width * 0.84) / rawTotal));
        ctx.font = `italic 600 ${fontSize}px ${serifFont}`;
      }

      const gap = fontSize * 0.05;
      const gWidths = glyphs.map((g) => ctx.measureText(g.text).width);
      const totalW = gWidths.reduce((a, b) => a + b + gap, 0);

      let activeG = glyphs.length - 1;
      for (let i = 0; i < glyphs.length; i++) {
        if (now < glyphs[i].end) {
          activeG = i;
          break;
        }
      }

      ctx.save();
      ctx.translate(width * 0.5, height * 0.47 + (1 - enterEase) * 20);
      ctx.rotate(tilt);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      let x = -totalW * 0.5;
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i];
        const gw = gWidths[i];
        const cx = x + gw * 0.5;
        x += gw + gap;

        const sung = now >= g.end;
        const isAct = i === activeG;
        const gp = isAct ? Math.max(0, Math.min(1, (now - g.start) / Math.max(0.08, g.end - g.start))) : sung ? 1 : 0;
        const waveY = Math.sin(sec * 2.2 + i * 0.65) * 3.5;

        ctx.save();
        ctx.translate(cx, waveY + (isAct ? -Math.sin(gp * Math.PI) * 8 : 0));
        if (isAct) {
          const sc = 1.0 + Math.sin(gp * Math.PI) * (0.18 + energy * 0.08);
          ctx.scale(sc, sc);
          // 熔金径向光斑
          const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, fontSize * 1.1);
          halo.addColorStop(0, palette.accentSoft);
          halo.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(0, 0, fontSize * 1.1, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = palette.accent;
          ctx.globalAlpha = enterEase;
        } else if (sung) {
          ctx.fillStyle = palette.ink;
          ctx.globalAlpha = 0.94 * enterEase;
        } else {
          ctx.fillStyle = palette.ink;
          ctx.globalAlpha = 0.14 * enterEase;
        }
        ctx.fillText(g.text, 0, 0);
        ctx.restore();
      }
      ctx.restore();

      if (cur.translation) {
        ctx.save();
        ctx.font = `400 ${Math.max(12, Math.min(17, width * 0.015))}px ${serifFont}`;
        ctx.fillStyle = palette.trans;
        ctx.globalAlpha = 0.8 * enterEase;
        ctx.textAlign = "center";
        ctx.fillText(cur.translation, width * 0.5, height * 0.80);
        ctx.restore();
      }
    };

    raf = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [lines, palette, quality, title, timeRef, energyRef]);

  return <canvas ref={canvasRef} className="block h-full w-full" />;
};
