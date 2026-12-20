import React, { useEffect, useRef } from "react";
import {
  findActiveLineIndex,
  qualityConfig,
  type LyricLine,
  type StagePalette,
  type StageQuality,
} from "./lyrics";

interface FumeCanvasProps {
  lines: LyricLine[];
  timeRef: React.MutableRefObject<number>;
  energyRef: React.MutableRefObject<number>;
  palette: StagePalette;
  quality: StageQuality;
  title: string;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  rot: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / 4;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/// 浮名 (Fume) —— 纯 2D Canvas 电影级排字摄影机（极低显存 ~20-35 MB，专为 RTX 3050 + 8GB 优化）
/// 视觉特征：午夜丝绒底色 + 淡化手稿背景全文 + 细金四角星/轨线 + 超宽衬线主词横向跟拍 + 琥珀金高亮印章
export const FumeCanvas: React.FC<FumeCanvasProps> = ({
  lines,
  timeRef,
  energyRef,
  palette,
  quality,
  title,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const camXRef = useRef(0);
  const stampXRef = useRef(0);
  const stampWRef = useRef(36);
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

    const serifFont = `"Noto Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif`;

    const draw = (ts: number) => {
      raf = window.requestAnimationFrame(draw);
      if (document.hidden || ts - lastDraw < frameInterval) return;
      const dt = Math.min(0.06, Math.max(0.012, (ts - lastDraw) / 1000));
      lastDraw = ts;

      const sec = ts * 0.001;
      const now = timeRef.current;
      const energy = energyRef.current;

      // 1. 午夜丝绒径向渐变底色
      const bg = ctx.createRadialGradient(
        width * (0.48 + Math.sin(sec * 0.22) * 0.06),
        height * 0.46,
        width * 0.05,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.78
      );
      bg.addColorStop(0, palette.bgMid);
      bg.addColorStop(0.65, palette.bgDeep);
      bg.addColorStop(1, "#03050b");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // 2. 细金几何四角星与轨线
      ctx.save();
      ctx.strokeStyle = palette.lineArt;
      ctx.lineWidth = 1;
      drawFourPointStar(
        ctx,
        width * 0.67 + Math.sin(sec * 0.35) * 8,
        height * 0.30,
        (64 + energy * 14) * (width / 1080),
        (28 + energy * 5) * (width / 1080),
        sec * 0.08 + 0.35
      );
      drawFourPointStar(
        ctx,
        width * 0.11,
        height * 0.32 + Math.cos(sec * 0.28) * 6,
        (46 + energy * 10) * (width / 1080),
        (20 + energy * 4) * (width / 1080),
        -sec * 0.06 + 0.12
      );
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(width * 0.78, height * 0.52, Math.max(width, height) * 0.34, 2.2, 4.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(width * 0.22, height * 0.72, Math.max(width, height) * 0.42, 4.4, 5.5);
      ctx.stroke();
      ctx.restore();

      const activeIdx = findActiveLineIndex(lines, now);
      if (activeIdx !== lastLineRef.current) {
        lastLineRef.current = activeIdx;
        lineEnterRef.current = ts;
      }

      // 3. 淡化手稿背景全文（错落两栏排布，复刻浮名标志性书页层次）
      const bgSize = Math.max(15, Math.min(26, width * 0.022));
      ctx.save();
      ctx.font = `400 ${bgSize}px ${serifFont}`;
      ctx.textBaseline = "middle";
      const anchor = Math.max(0, activeIdx);
      for (let d = -5; d <= 6; d++) {
        const idx = anchor + d;
        if (idx < 0 || idx >= lines.length || idx === activeIdx) continue;
        const l = lines[idx];
        const colX = d % 2 === 0 ? width * 0.52 : width * 0.06;
        const rowY = height * 0.48 + d * (bgSize * 1.92) + Math.sin(sec * 0.4 + idx) * 2;
        const dist = Math.abs(d);
        const alpha = dist === 1 ? 0.36 : Math.max(0.05, 0.16 - dist * 0.024);
        ctx.fillStyle = palette.ink;
        ctx.globalAlpha = alpha;
        ctx.fillText(l.text, colX, rowY);
      }
      ctx.restore();

      if (activeIdx < 0 || !lines[activeIdx]) {
        // 间奏 / 等待歌词：优雅居中歌名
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

      // 4. 巨幅横向衬线主歌词 + 摄影机平滑跟拍 + 琥珀金高亮印章
      const cur = lines[activeIdx];
      const mainSize = Math.max(38, Math.min(82, width * 0.072));
      const tracking = mainSize * 0.06;
      ctx.font = `600 ${mainSize}px ${serifFont}`;
      ctx.textBaseline = "middle";

      const glyphs = cur.words;
      const widths: number[] = [];
      const offsets: number[] = [];
      let totalW = 0;
      for (const g of glyphs) {
        const gw = ctx.measureText(g.text).width;
        offsets.push(totalW);
        widths.push(gw);
        totalW += gw + tracking;
      }

      let activeG = glyphs.length - 1;
      for (let i = 0; i < glyphs.length; i++) {
        if (now < glyphs[i].end) {
          activeG = i;
          break;
        }
      }

      const targetGlyphX = (offsets[activeG] ?? 0) + (widths[activeG] ?? 20) * 0.5;
      // 摄影机目标：让当前字稳定落在画面 50%~56% 黄金位置
      const desiredCam = totalW > width * 0.78 ? targetGlyphX - width * 0.52 : totalW * 0.5 - width * 0.5;
      const lerp = 1 - Math.exp(-dt * 5.2);
      camXRef.current += (desiredCam - camXRef.current) * lerp;

      const stampLerp = 1 - Math.exp(-dt * 13.0);
      const tgtStampX = (offsets[activeG] ?? 0) - 4;
      const tgtStampW = (widths[activeG] ?? 28) + 8;
      if (ts - lineEnterRef.current < 40) {
        stampXRef.current = tgtStampX;
        stampWRef.current = tgtStampW;
        camXRef.current = desiredCam;
      } else {
        stampXRef.current += (tgtStampX - stampXRef.current) * stampLerp;
        stampWRef.current += (tgtStampW - stampWRef.current) * stampLerp;
      }

      const enterP = Math.min(1, (ts - lineEnterRef.current) / 360);
      const enterEase = 1 - Math.pow(1 - enterP, 3);
      const baseY = height * 0.48 + (1 - enterEase) * 18;

      ctx.save();
      ctx.translate(-camXRef.current, baseY);

      // 琥珀金高亮矩形印章（略高于字顶，复刻 preview-fume.png 标志性色块）
      ctx.save();
      ctx.fillStyle = palette.accentSoft;
      ctx.globalAlpha = (0.68 + energy * 0.18) * enterEase;
      ctx.fillRect(stampXRef.current, -mainSize * 0.62, stampWRef.current, mainSize * 0.46);
      ctx.restore();

      // 逐字绘制
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i];
        const gx = offsets[i];
        if (gx - camXRef.current < -mainSize * 2 || gx - camXRef.current > width + mainSize * 2) {
          continue;
        }
        const sung = now >= g.end;
        const isAct = i === activeG;
        const gp = isAct ? Math.max(0, Math.min(1, (now - g.start) / Math.max(0.08, g.end - g.start))) : sung ? 1 : 0;

        ctx.save();
        const lift = isAct ? -Math.sin(gp * Math.PI) * (5 + energy * 5) : 0;
        ctx.translate(gx, lift);
        if (isAct) {
          ctx.globalAlpha = enterEase;
          if (q.blur) {
            // 双层半透明柔光描边替代高开销 shadowBlur，稳 60fps
            ctx.save();
            ctx.lineJoin = "round";
            ctx.strokeStyle = palette.accent;
            ctx.globalAlpha = (0.14 + energy * 0.1) * enterEase;
            ctx.lineWidth = 10 + energy * 6;
            ctx.strokeText(g.text, 0, 0);
            ctx.globalAlpha = (0.28 + energy * 0.14) * enterEase;
            ctx.lineWidth = 3.5;
            ctx.strokeText(g.text, 0, 0);
            ctx.restore();
          }
          ctx.fillStyle = palette.accent;
        } else if (sung) {
          if (q.blur) {
            ctx.save();
            ctx.fillStyle = "rgba(246, 238, 216, 0.22)";
            ctx.globalAlpha = 0.5 * enterEase;
            ctx.fillText(g.text, 0, 1.2);
            ctx.restore();
          }
          ctx.fillStyle = palette.ink;
          ctx.globalAlpha = 0.96 * enterEase;
        } else {
          ctx.fillStyle = palette.accent;
          ctx.globalAlpha = 0.48 * enterEase;
        }
        ctx.fillText(g.text, 0, 0);
        ctx.restore();
      }
      ctx.restore();

      // 5. 底部淡蓝译文行
      if (cur.translation) {
        ctx.save();
        ctx.font = `400 ${Math.max(12, Math.min(17, width * 0.015))}px ${serifFont}`;
        ctx.fillStyle = palette.trans;
        ctx.globalAlpha = 0.78 * enterEase;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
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
