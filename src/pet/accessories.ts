import type { MoodKey } from "./types";

export type AccessoryId = "none" | "daisy" | "strawberry" | "sunglasses" | "demon_horns" | "crown";

export interface AccessorySpec {
  id: AccessoryId;
  label: string;
  icon: string;
  unlockIntimacy: number;
}

export const ACCESSORY_LIST: AccessorySpec[] = [
  { id: "none", label: "原版蓝结", icon: "🎀", unlockIntimacy: 0 },
  { id: "daisy", label: "奶油雏菊", icon: "🌼", unlockIntimacy: 0 },
  { id: "strawberry", label: "元气草莓", icon: "🍓", unlockIntimacy: 0 },
  { id: "sunglasses", label: "酷狗墨镜", icon: "🕶️", unlockIntimacy: 0 },
  { id: "demon_horns", label: "病娇恶魔角", icon: "😈", unlockIntimacy: 0 },
  { id: "crown", label: "专属皇冠", icon: "👑", unlockIntimacy: 0 },
];

export interface HeadAnchor {
  cx: number;
  topY: number;
  eyeY: number;
  scale: number;
}

/**
 * 按情绪调整头部锚点（百分比坐标，对应 512x512 归一化后的小马头部位置）
 */
export const HEAD_ANCHOR_BY_MOOD: Record<MoodKey, HeadAnchor> = {
  happy: { cx: 0.50, topY: 0.14, eyeY: 0.36, scale: 1.0 },
  tsundere: { cx: 0.49, topY: 0.14, eyeY: 0.35, scale: 1.0 },
  yandere: { cx: 0.49, topY: 0.15, eyeY: 0.36, scale: 1.02 },
  shy: { cx: 0.50, topY: 0.14, eyeY: 0.35, scale: 1.0 },
  pout: { cx: 0.47, topY: 0.14, eyeY: 0.35, scale: 0.96 },
  sleepy: { cx: 0.42, topY: 0.42, eyeY: 0.58, scale: 0.88 },
};

export function getInterpolatedHeadAnchor(
  prevMood: MoodKey,
  curMood: MoodKey,
  blend: number,
): HeadAnchor {
  const a = HEAD_ANCHOR_BY_MOOD[prevMood] ?? HEAD_ANCHOR_BY_MOOD.tsundere;
  const b = HEAD_ANCHOR_BY_MOOD[curMood] ?? HEAD_ANCHOR_BY_MOOD.tsundere;
  const t = Math.max(0, Math.min(1, blend));
  return {
    cx: a.cx + (b.cx - a.cx) * t,
    topY: a.topY + (b.topY - a.topY) * t,
    eyeY: a.eyeY + (b.eyeY - a.eyeY) * t,
    scale: a.scale + (b.scale - a.scale) * t,
  };
}

/**
 * 在 Canvas 叠层上精确绘制可爱动态头饰（自动跟随小马呼吸、歪头、跨姿态平滑插值与 2.5D 视差）
 */
export function drawAccessoryOverlay(
  ctx: CanvasRenderingContext2D,
  accessory: AccessoryId,
  mood: MoodKey,
  width: number,
  height: number,
  timeSec: number,
  prevMood: MoodKey = mood,
  blend = 1,
  parallaxX = 0,
  parallaxY = 0,
): void {
  if (accessory === "none") return;

  const anchor = getInterpolatedHeadAnchor(prevMood, mood, blend);
  const cx = width * anchor.cx + parallaxX;
  const topY = height * anchor.topY + parallaxY;
  const eyeY = height * anchor.eyeY + parallaxY * 0.8;
  const s = (Math.min(width, height) / 180) * anchor.scale;
  const bob = Math.sin(timeSec * 3.1) * 1.4 * s;

  ctx.save();

  if (accessory === "daisy") {
    ctx.translate(cx - 12 * s, topY + 6 * s + bob);
    ctx.rotate(Math.sin(timeSec * 2.4) * 0.08 - 0.12);
    // 6片奶油白花瓣
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3);
      ctx.fillStyle = "#fffdf5";
      ctx.strokeStyle = "#8a6852";
      ctx.lineWidth = 1.4 * s;
      ctx.beginPath();
      ctx.ellipse(0, -8 * s, 4.2 * s, 6.4 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = "#ffd54f";
    ctx.strokeStyle = "#8a6852";
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    ctx.arc(0, 0, 4.8 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (accessory === "strawberry") {
    ctx.translate(cx - 14 * s, topY + 7 * s + bob);
    ctx.rotate(-0.22 + Math.sin(timeSec * 2.8) * 0.06);
    ctx.fillStyle = "#ff5c7c";
    ctx.strokeStyle = "#7a3040";
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.moveTo(0, -9 * s);
    ctx.bezierCurveTo(10 * s, -9 * s, 10 * s, 6 * s, 0, 11 * s);
    ctx.bezierCurveTo(-10 * s, 6 * s, -10 * s, -9 * s, 0, -9 * s);
    ctx.fill();
    ctx.stroke();
    // 草莓籽
    ctx.fillStyle = "#ffe89e";
    [[-3, -2], [3, -1], [0, 3], [-2, 5], [3, 4]].forEach(([x, y]) => {
      ctx.beginPath();
      ctx.arc(x * s, y * s, 1.0 * s, 0, Math.PI * 2);
      ctx.fill();
    });
    // 绿叶
    ctx.fillStyle = "#66cc7a";
    ctx.strokeStyle = "#2f6b3d";
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    ctx.moveTo(-7 * s, -7 * s);
    ctx.quadraticCurveTo(0, -13 * s, 7 * s, -7 * s);
    ctx.quadraticCurveTo(0, -4 * s, -7 * s, -7 * s);
    ctx.fill();
    ctx.stroke();
  } else if (accessory === "sunglasses") {
    ctx.translate(cx - 1 * s, eyeY + bob * 0.45);
    ctx.rotate(mood === "pout" ? -0.14 : -0.04);
    ctx.fillStyle = "rgba(18, 16, 26, 0.92)";
    ctx.strokeStyle = "#f2c97d";
    ctx.lineWidth = 1.8 * s;

    // 左镜片
    ctx.beginPath();
    ctx.roundRect(-29 * s, -9 * s, 25 * s, 16 * s, 6 * s);
    ctx.fill();
    ctx.stroke();
    // 右镜片
    ctx.beginPath();
    ctx.roundRect(4 * s, -9 * s, 25 * s, 16 * s, 6 * s);
    ctx.fill();
    ctx.stroke();
    // 鼻梁
    ctx.beginPath();
    ctx.moveTo(-4 * s, -2 * s);
    ctx.quadraticCurveTo(0, -5 * s, 4 * s, -2 * s);
    ctx.stroke();
    // 高光斜杠
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 1.8 * s;
    ctx.beginPath();
    ctx.moveTo(-23 * s, -5 * s);
    ctx.lineTo(-17 * s, 3 * s);
    ctx.moveTo(10 * s, -5 * s);
    ctx.lineTo(16 * s, 3 * s);
    ctx.stroke();
  } else if (accessory === "demon_horns") {
    ctx.translate(cx - 2 * s, topY + 2 * s + bob * 0.7);
    const drawHorn = (dir: number) => {
      ctx.save();
      ctx.scale(dir, 1);
      const grad = ctx.createLinearGradient(16 * s, 4 * s, 26 * s, -16 * s);
      grad.addColorStop(0, "#231426");
      grad.addColorStop(0.65, "#6b1532");
      grad.addColorStop(1, "#ff2a5f");
      ctx.fillStyle = grad;
      ctx.strokeStyle = "#180a1a";
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.moveTo(12 * s, 6 * s);
      ctx.quadraticCurveTo(26 * s, 2 * s, 25 * s, -15 * s);
      ctx.quadraticCurveTo(16 * s, -6 * s, 6 * s, 2 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawHorn(-1);
    drawHorn(1);
  } else if (accessory === "crown") {
    ctx.translate(cx - 6 * s, topY - 1 * s + bob);
    ctx.rotate(-0.08 + Math.sin(timeSec * 2.2) * 0.05);
    const grad = ctx.createLinearGradient(0, -14 * s, 0, 8 * s);
    grad.addColorStop(0, "#fff2a6");
    grad.addColorStop(0.5, "#ffd24c");
    grad.addColorStop(1, "#e59a24");
    ctx.fillStyle = grad;
    ctx.strokeStyle = "#8a5c14";
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.moveTo(-14 * s, 7 * s);
    ctx.lineTo(-17 * s, -8 * s);
    ctx.lineTo(-6 * s, -1 * s);
    ctx.lineTo(0, -13 * s);
    ctx.lineTo(6 * s, -1 * s);
    ctx.lineTo(17 * s, -8 * s);
    ctx.lineTo(14 * s, 7 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 中心红宝石
    ctx.fillStyle = "#ff3b6b";
    ctx.beginPath();
    ctx.arc(0, 1.5 * s, 2.8 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
