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

export type PendantId = "none" | "brass_bell" | "ribbon_lock" | "crescent_tag";

export interface CollarPendant {
  id: PendantId;
  name: string;
  icon: string;
  desc: string;
  unlockIntimacy: number;
}

export const PENDANT_LIST: CollarPendant[] = [
  { id: "none", name: "不佩戴挂件", icon: "✨", desc: "清爽裸颈", unlockIntimacy: 0 },
  { id: "brass_bell", name: "鸣铃铜铛", icon: "🔔", desc: "甩动会响清脆空间铜铃", unlockIntimacy: 15 },
  { id: "ribbon_lock", name: "红丝带心锁", icon: "🔐", desc: "高心率时泛起微光暗红丝绒", unlockIntimacy: 35 },
  { id: "crescent_tag", name: "暗夜月牙牌", icon: "🌙", desc: "深夜陪伴专属银色吊牌", unlockIntimacy: 60 },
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
  pendulumAngle = 0,
): void {
  if (accessory === "none") return;

  const anchor = getInterpolatedHeadAnchor(prevMood, mood, blend);
  const cx = width * anchor.cx + parallaxX;
  const topY = height * anchor.topY + parallaxY;
  const eyeY = height * anchor.eyeY + parallaxY * 0.8;
  const s = (Math.min(width, height) / 180) * anchor.scale;
  const bob = Math.sin(timeSec * 3.1) * 1.4 * s;
  const swing = Math.max(-0.48, Math.min(0.48, pendulumAngle));

  ctx.save();

  if (accessory === "daisy") {
    ctx.translate(cx - 12 * s, topY + 6 * s + bob);
    ctx.rotate(Math.sin(timeSec * 2.4) * 0.08 - 0.12 + swing * 0.65);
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
    ctx.rotate(-0.22 + Math.sin(timeSec * 2.8) * 0.06 + swing * 0.72);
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
    const slideY = Math.min(4.8, Math.abs(swing) * 9.5) * s;
    ctx.translate(cx - 1 * s, eyeY + bob * 0.45 + slideY);
    ctx.rotate((mood === "pout" ? -0.14 : -0.04) + swing * 0.35);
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
    ctx.rotate(swing * 0.25);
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
    ctx.rotate(-0.08 + Math.sin(timeSec * 2.2) * 0.05 + swing * 0.58);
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

/**
 * 纯 Canvas2D 金属 / 丝绒项圈垂坠挂件（随 2-DOF 阻尼摆角度晃动 + 随角度移动高光斜条，零 shadowBlur）
 */
export function drawCollarPendant(
  ctx: CanvasRenderingContext2D,
  id: PendantId,
  anchorX: number,
  anchorY: number,
  scale: number,
  pendulumAngle: number,
  heartPulse = 0,
  cortisol = 0,
): void {
  if (id === "none") return;

  const s = Math.max(0.4, scale);
  const angle = Math.max(-0.92, Math.min(0.92, pendulumAngle));
  const sheenShift = Math.sin(angle * 2.6) * 3.8 * s;
  const highStress = Math.max(0, Math.min(1, (cortisol - 45) / 50));

  ctx.save();
  ctx.translate(anchorX, anchorY);

  // 纤细项圈锚环（固定于颈前）
  ctx.strokeStyle =
    id === "ribbon_lock"
      ? "#9f1239"
      : id === "crescent_tag"
        ? "#cbd5e1"
        : "#d4a44d";
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.arc(0, 0, 2.6 * s, 0, Math.PI * 2);
  ctx.stroke();

  // 围绕颈环中心做真实摆动
  ctx.rotate(angle);

  if (id === "brass_bell") {
    // 吊环短链
    ctx.strokeStyle = "#b8862b";
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.moveTo(0, 1.8 * s);
    ctx.lineTo(0, 6.2 * s);
    ctx.stroke();

    // 黄铜铃球（线性渐变 + 角度高光斜条）
    const bellR = 8.4 * s;
    const cy = 12.6 * s;
    const brass = ctx.createLinearGradient(-bellR, cy - bellR, bellR, cy + bellR);
    brass.addColorStop(0, "#fff2ad");
    brass.addColorStop(0.32, "#e8b64c");
    brass.addColorStop(0.74, "#a66d1c");
    brass.addColorStop(1, "#5c390b");
    ctx.fillStyle = brass;
    ctx.strokeStyle = "#4d2f09";
    ctx.lineWidth = 1.3 * s;
    ctx.beginPath();
    ctx.arc(0, cy, bellR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 腰线压槽
    ctx.strokeStyle = "#7a4e10";
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    ctx.moveTo(-bellR * 0.94, cy + 0.6 * s);
    ctx.quadraticCurveTo(0, cy + 3.0 * s, bellR * 0.94, cy + 0.6 * s);
    ctx.stroke();

    // 铃铛十字发声口
    ctx.strokeStyle = "#331e05";
    ctx.lineWidth = 1.45 * s;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-bellR * 0.42, cy + 4.4 * s);
    ctx.lineTo(bellR * 0.42, cy + 4.4 * s);
    ctx.stroke();
    ctx.fillStyle = "#261603";
    ctx.beginPath();
    ctx.arc(0, cy + 4.4 * s, 1.8 * s, 0, Math.PI * 2);
    ctx.fill();

    // 随摆角移动的金属斜高光
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, cy, bellR - 0.8 * s, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = "rgba(255, 252, 224, 0.58)";
    ctx.lineWidth = 2.8 * s;
    ctx.beginPath();
    ctx.moveTo(-5 * s + sheenShift, cy - bellR);
    ctx.lineTo(2 * s + sheenShift, cy + bellR);
    ctx.stroke();
    ctx.restore();
  } else if (id === "ribbon_lock") {
    const pulseGlow = Math.max(heartPulse * 0.65, highStress * 0.8);
    // 暗红丝绒蝴蝶结双尾
    const velvet = ctx.createLinearGradient(-12 * s, 0, 12 * s, 12 * s);
    velvet.addColorStop(0, "#be123c");
    velvet.addColorStop(0.55, "#881337");
    velvet.addColorStop(1, "#4c0519");
    ctx.fillStyle = velvet;
    ctx.beginPath();
    ctx.moveTo(0, 1.5 * s);
    ctx.lineTo(-10 * s, -2.5 * s);
    ctx.quadraticCurveTo(-13 * s, 2.5 * s, -8.5 * s, 5.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 1.5 * s);
    ctx.lineTo(10 * s, -2.5 * s);
    ctx.quadraticCurveTo(13 * s, 2.5 * s, 8.5 * s, 5.5 * s);
    ctx.closePath();
    ctx.fill();

    // 高心率微光光晕（纯径向渐变，零 shadowBlur）
    const cy = 14 * s;
    if (pulseGlow > 0.08) {
      const aura = ctx.createRadialGradient(0, cy, 1.5 * s, 0, cy, 14 * s);
      aura.addColorStop(0, `rgba(255, 56, 100, ${(0.22 + pulseGlow * 0.36).toFixed(3)})`);
      aura.addColorStop(1, "rgba(255, 56, 100, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, cy, 14 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // 锁梁
    ctx.strokeStyle = "#f2c6c2";
    ctx.lineWidth = 1.65 * s;
    ctx.beginPath();
    ctx.arc(0, cy - 4.5 * s, 3.8 * s, Math.PI, 0, false);
    ctx.stroke();

    // 暗红丝绒心形锁体
    const heartGrad = ctx.createLinearGradient(-8 * s, cy - 6 * s, 8 * s, cy + 10 * s);
    heartGrad.addColorStop(0, pulseGlow > 0.35 ? "#ff4d79" : "#e11d48");
    heartGrad.addColorStop(0.55, "#881337");
    heartGrad.addColorStop(1, "#3b0718");
    ctx.fillStyle = heartGrad;
    ctx.strokeStyle = "#f4b4b4";
    ctx.lineWidth = 1.0 * s;
    ctx.beginPath();
    ctx.moveTo(0, cy + 8.5 * s);
    ctx.bezierCurveTo(-11 * s, cy + 0.8 * s, -8.5 * s, cy - 7.5 * s, 0, cy - 1.5 * s);
    ctx.bezierCurveTo(8.5 * s, cy - 7.5 * s, 11 * s, cy + 0.8 * s, 0, cy + 8.5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 角度斜高光
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = "rgba(255, 224, 232, 0.48)";
    ctx.lineWidth = 2.1 * s;
    ctx.beginPath();
    ctx.moveTo(-4 * s + sheenShift * 0.8, cy - 8 * s);
    ctx.lineTo(1.5 * s + sheenShift * 0.8, cy + 9 * s);
    ctx.stroke();
    ctx.restore();

    // 玫瑰金钥匙孔
    ctx.fillStyle = "#fde2cf";
    ctx.beginPath();
    ctx.arc(0, cy + 0.8 * s, 1.5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-0.8 * s, cy + 1.5 * s);
    ctx.lineTo(0.8 * s, cy + 1.5 * s);
    ctx.lineTo(1.2 * s, cy + 4.4 * s);
    ctx.lineTo(-1.2 * s, cy + 4.4 * s);
    ctx.closePath();
    ctx.fill();
  } else if (id === "crescent_tag") {
    // 银细链
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.3 * s;
    ctx.beginPath();
    ctx.moveTo(0, 2 * s);
    ctx.lineTo(0, 7.2 * s);
    ctx.stroke();

    const cy = 15 * s;
    const rOuter = 8.8 * s;
    const silver = ctx.createLinearGradient(-rOuter, cy - rOuter, rOuter, cy + rOuter);
    silver.addColorStop(0, "#f8fafc");
    silver.addColorStop(0.45, "#cbd5e1");
    silver.addColorStop(0.82, "#64748b");
    silver.addColorStop(1, "#334155");

    // 银色月牙吊牌
    ctx.fillStyle = silver;
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1.1 * s;
    ctx.beginPath();
    ctx.arc(0, cy, rOuter, 0.35 * Math.PI, 1.72 * Math.PI, false);
    ctx.quadraticCurveTo(-2.4 * s, cy - 0.5 * s, Math.cos(0.35 * Math.PI) * rOuter, cy + Math.sin(0.35 * Math.PI) * rOuter);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 随摆角移动的银光斜条
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
    ctx.lineWidth = 2.4 * s;
    ctx.beginPath();
    ctx.moveTo(-6 * s + sheenShift, cy - rOuter);
    ctx.lineTo(2 * s + sheenShift, cy + rOuter);
    ctx.stroke();
    ctx.restore();

    // 月湾处小银星
    ctx.fillStyle = "#e0f2fe";
    ctx.beginPath();
    const sx = 3.8 * s;
    const sy = cy - 1.8 * s;
    const sr = 2.6 * s;
    ctx.moveTo(sx, sy - sr);
    ctx.quadraticCurveTo(sx, sy, sx + sr, sy);
    ctx.quadraticCurveTo(sx, sy, sx, sy + sr);
    ctx.quadraticCurveTo(sx, sy, sx - sr, sy);
    ctx.quadraticCurveTo(sx, sy, sx, sy - sr);
    ctx.fill();
  }

  ctx.restore();
}
