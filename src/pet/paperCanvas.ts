/**
 * 共享棉纸质感与离屏 Canvas 绘件工具
 * - 供拍立得卡 (polaroidCard.ts) 与每周罪证周报长图复用，零重复代码
 * - 严禁使用 ctx.shadowBlur，所有阴影/压纹均为多层几何渐变
 */

export function createCottonPaperPattern(
  ctx: CanvasRenderingContext2D,
  isDark: boolean,
): CanvasPattern | null {
  const tile = document.createElement("canvas");
  tile.width = 64;
  tile.height = 64;
  const tctx = tile.getContext("2d");
  if (!tctx) return null;

  tctx.clearRect(0, 0, 64, 64);
  for (let i = 0; i < 420; i++) {
    const x = (i * 37) % 64;
    const y = (i * 53 + Math.floor(i / 8) * 7) % 64;
    const dark = (i & 1) === 0;
    tctx.fillStyle = isDark
      ? dark
        ? "rgba(255, 220, 228, 0.045)"
        : "rgba(0, 0, 0, 0.09)"
      : dark
        ? "rgba(120, 96, 78, 0.038)"
        : "rgba(255, 255, 255, 0.22)";
    tctx.fillRect(x, y, 1, 1);
  }
  for (let i = 0; i < 24; i++) {
    const fx = (i * 19 + 5) % 64;
    const fy = (i * 29 + 11) % 64;
    tctx.strokeStyle = isDark ? "rgba(255, 190, 205, 0.035)" : "rgba(130, 108, 86, 0.04)";
    tctx.lineWidth = 0.7;
    tctx.beginPath();
    tctx.moveTo(fx, fy);
    tctx.lineTo(fx + ((i % 3) + 2), fy + (i % 2 === 0 ? 1 : -1));
    tctx.stroke();
  }

  const pattern = ctx.createPattern(tile, "repeat");
  tile.width = 0;
  tile.height = 0;
  return pattern;
}

export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const lines: string[] = [];
  let cur = "";
  for (const ch of clean) {
    if (ch === "\n") {
      lines.push(cur);
      cur = "";
      if (lines.length >= maxLines) break;
      continue;
    }
    const next = cur + ch;
    if (ctx.measureText(next).width > maxWidth && cur.length > 0) {
      lines.push(cur);
      cur = ch;
      if (lines.length >= maxLines) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] = last.length > 1 ? `${last.slice(0, -1)}…` : `${last}…`;
        return lines;
      }
    } else {
      cur = next;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

export function drawEcgPolyline(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  bpm: number,
  strokeColor: string,
): void {
  const safeBpm = Math.max(58, Math.min(170, bpm));
  const beats = Math.max(2.2, Math.min(4.8, safeBpm / 34));
  const amp = height * (0.34 + Math.min(0.28, Math.max(0, (safeBpm - 70) / 220)));

  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.85;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();

  const steps = Math.max(96, Math.floor(width * 0.8));
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const phase = (u * beats) % 1;
    let v = 0;
    if (phase > 0.12 && phase < 0.22) {
      v = -Math.sin(((phase - 0.12) / 0.1) * Math.PI) * amp * 0.26;
    } else if (phase >= 0.31 && phase < 0.35) {
      v = amp * 0.24;
    } else if (phase >= 0.35 && phase < 0.4) {
      v = -amp * 1.15;
    } else if (phase >= 0.4 && phase < 0.45) {
      v = amp * 0.48;
    } else if (phase >= 0.56 && phase < 0.72) {
      v = -Math.sin(((phase - 0.56) / 0.16) * Math.PI) * amp * 0.38;
    }
    const px = x + u * width;
    const py = y + height * 0.56 + v;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawWaxSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  isYandere: boolean,
  isSleepy: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);

  // 不规则外压纹（多层微偏圆，零 shadowBlur）
  ctx.fillStyle = isYandere ? "rgba(42, 4, 14, 0.32)" : "rgba(70, 42, 32, 0.16)";
  ctx.beginPath();
  ctx.arc(1.5, 2.5, radius + 3.5, 0, Math.PI * 2);
  ctx.fill();

  const outerGrad = ctx.createRadialGradient(-radius * 0.28, -radius * 0.3, 2, 0, 0, radius + 3);
  if (isYandere) {
    outerGrad.addColorStop(0, "#d91642");
    outerGrad.addColorStop(0.62, "#7f0e2c");
    outerGrad.addColorStop(1, "#3d0514");
  } else if (isSleepy) {
    outerGrad.addColorStop(0, "#8f7e99");
    outerGrad.addColorStop(0.65, "#5c4d66");
    outerGrad.addColorStop(1, "#3c3144");
  } else {
    outerGrad.addColorStop(0, "#e1667c");
    outerGrad.addColorStop(0.65, "#a8324b");
    outerGrad.addColorStop(1, "#6d1b2d");
  }
  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const wobble = 1 + Math.sin(a * 5 + 0.6) * 0.05 + Math.cos(a * 3) * 0.035;
    const r = radius * wobble;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // 内压环
  ctx.strokeStyle = isYandere ? "rgba(255, 168, 186, 0.45)" : "rgba(255, 228, 220, 0.45)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  // 中心微印（小肉垫）
  ctx.fillStyle = isYandere ? "rgba(255, 210, 220, 0.85)" : "rgba(255, 240, 232, 0.88)";
  ctx.beginPath();
  ctx.arc(0, 3, radius * 0.16, 0, Math.PI * 2);
  ctx.fill();
  [
    [-radius * 0.2, -radius * 0.12],
    [0, -radius * 0.22],
    [radius * 0.2, -radius * 0.12],
  ].forEach(([tx, ty]) => {
    ctx.beginPath();
    ctx.ellipse(tx, ty, radius * 0.08, radius * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  // 病娇专属裂纹
  if (isYandere) {
    ctx.strokeStyle = "rgba(26, 2, 8, 0.78)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-radius * 0.82, -radius * 0.28);
    ctx.lineTo(-radius * 0.18, -radius * 0.05);
    ctx.lineTo(radius * 0.12, radius * 0.22);
    ctx.lineTo(radius * 0.76, radius * 0.42);
    ctx.moveTo(-radius * 0.18, -radius * 0.05);
    ctx.lineTo(-radius * 0.34, radius * 0.56);
    ctx.stroke();
  }

  ctx.restore();
}
