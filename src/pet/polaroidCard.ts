/**
 * 一次性离屏拍立得 / 黑胶纪念卡 & 每周罪证周报长图合成器
 * - 平时 0MB 常驻内存，仅渲染瞬间创建离屏 canvas，导出 DataURL 后立即置空释放
 * - 复用 paperCanvas.ts 共享棉纸纹理、心电折线、火漆印与换行工具
 * - 零外部图片、零 ctx.shadowBlur
 */
import {
  createCottonPaperPattern,
  drawEcgPolyline,
  drawWaxSeal,
  wrapTextLines,
} from "./paperCanvas";

export interface PolaroidCardInput {
  petCanvas: HTMLCanvasElement;
  mood: string;
  heartRate: number;
  caption: string;
  osLine?: string;
  trackTitle?: string;
  trackArtist?: string;
  accentColor?: string;
  accessoryLabel?: string;
  pendantLabel?: string;
  timestampText?: string;
  mimeType?: "image/webp" | "image/png";
}

export interface WeeklyReportCardInput {
  week_key: string;
  generated_at: string;
  total_chats_7d: number;
  late_night_count: number;
  top_song_title: string;
  top_song_artist: string;
  top_song_plays: number;
  repair_count_7d: number;
  ledge_rescues: number;
  hideseek_wins: number;
  rps_wins: number;
  rps_cheats_caught: number;
  top_memory_excerpt: string;
  top_memory_recalls: number;
  ending_count: number;
  dominant_mood: string;
  heart_rate_bpm: number;
  verdict: string;
}

const MOOD_BADGE_MAP: Record<string, { label: string; bg: string; fg: string }> = {
  tsundere: { label: "傲娇抱爪", bg: "#f9d6e4", fg: "#7d2148" },
  yandere: { label: "红丝带锁死", bg: "#590d22", fg: "#ffd6e0" },
  shy: { label: "捂脸破防", bg: "#ffe3ec", fg: "#9a2a54" },
  pout: { label: "背身冷战", bg: "#e2dcfa", fg: "#3f2e7a" },
  happy: { label: "招手贴贴", bg: "#fff0d6", fg: "#8a4b08" },
  sleepy: { label: "棉花糖打盹", bg: "#e2e6f5", fg: "#39487a" },
};

function exportCanvasSafely(
  canvas: HTMLCanvasElement,
  preferredMime: "image/webp" | "image/png" = "image/webp",
): string {
  let dataUrl = "";
  try {
    dataUrl = canvas.toDataURL(preferredMime, 0.92);
    if (!dataUrl.startsWith(`data:${preferredMime}`)) {
      dataUrl = canvas.toDataURL("image/png");
    }
  } catch {
    try {
      dataUrl = canvas.toDataURL("image/png");
    } catch {
      dataUrl = "";
    }
  }
  // 立即释放离屏画布，常驻 0MB
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

function maskExcerptText(raw: string): string {
  const clean = raw.trim();
  if (!clean) return "（本周暂无置顶记忆摘录）";
  const chars = Array.from(clean);
  if (chars.length <= 4) return chars.map((c, i) => (i === 0 ? c : "█")).join("");
  return chars
    .map((ch, idx) => {
      if (/\s|[，。！？、；：,.!?;:（）()「」“”"']/.test(ch)) return ch;
      if (idx < 2 || idx >= chars.length - 2) return ch;
      return idx % 3 === 0 ? ch : "▓";
    })
    .join("");
}

export function renderPolaroidCardDataUrl(input: PolaroidCardInput): string {
  const W = 540;
  const H = 720;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return "";
  }

  const moodKey = input.mood in MOOD_BADGE_MAP ? input.mood : "tsundere";
  const isYandere = moodKey === "yandere";
  const isSleepy = moodKey === "sleepy";
  const accent = input.accentColor || (isYandere ? "#f43f5e" : "#e59a54");
  const badge = MOOD_BADGE_MAP[moodKey];

  // 1. 相纸底色 + 棉纸纤维纹理
  const paperGrad = ctx.createLinearGradient(0, 0, W, H);
  if (isYandere) {
    paperGrad.addColorStop(0, "#240a14");
    paperGrad.addColorStop(0.55, "#1b0811");
    paperGrad.addColorStop(1, "#13050c");
  } else if (isSleepy) {
    paperGrad.addColorStop(0, "#efe8df");
    paperGrad.addColorStop(1, "#dfd5ca");
  } else {
    paperGrad.addColorStop(0, "#fbf8f1");
    paperGrad.addColorStop(1, "#f0e8db");
  }
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, W, H);

  const grain = createCottonPaperPattern(ctx, isYandere);
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, W, H);
  }

  // 外框细线
  ctx.strokeStyle = isYandere ? "rgba(251, 113, 133, 0.28)" : "rgba(130, 108, 86, 0.22)";
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, W - 20, H - 20);

  // 2. 照片视窗
  const px = 36;
  const py = 36;
  const pw = W - 72;
  const ph = 438;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, 10);
  ctx.clip();

  const winBg = ctx.createLinearGradient(px, py, px, py + ph);
  if (isYandere) {
    winBg.addColorStop(0, "#350d1e");
    winBg.addColorStop(0.6, "#1f0814");
    winBg.addColorStop(1, "#10040a");
  } else if (isSleepy) {
    winBg.addColorStop(0, "#3c3b52");
    winBg.addColorStop(1, "#1e1f2d");
  } else if (moodKey === "pout") {
    winBg.addColorStop(0, "#332a52");
    winBg.addColorStop(1, "#1a162c");
  } else if (moodKey === "happy") {
    winBg.addColorStop(0, "#4b332f");
    winBg.addColorStop(1, "#26191a");
  } else {
    winBg.addColorStop(0, "#352135");
    winBg.addColorStop(1, "#1b1121");
  }
  ctx.fillStyle = winBg;
  ctx.fillRect(px, py, pw, ph);

  // 可选黑胶唱片边弧
  if (input.trackTitle) {
    const vx = px + pw * 0.84;
    const vy = py + ph * 0.44;
    const vr = 172;
    ctx.save();
    ctx.fillStyle = "#101014";
    ctx.beginPath();
    ctx.arc(vx, vy, vr, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    for (let r = vr - 10; r >= 68; r -= 9) {
      ctx.lineWidth = r % 27 === 0 ? 1.2 : 0.6;
      ctx.beginPath();
      ctx.arc(vx, vy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(vx, vy, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#141016";
    ctx.beginPath();
    ctx.arc(vx, vy, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 柔和舞台聚光
  const spot = ctx.createRadialGradient(
    px + pw * 0.46,
    py + ph * 0.56,
    20,
    px + pw * 0.46,
    py + ph * 0.56,
    260,
  );
  spot.addColorStop(0, isYandere ? "rgba(244, 63, 94, 0.34)" : "rgba(255, 224, 198, 0.24)");
  spot.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = spot;
  ctx.fillRect(px, py, pw, ph);

  // 活体帧绘制
  if (input.petCanvas.width > 0 && input.petCanvas.height > 0) {
    const srcW = input.petCanvas.width;
    const srcH = input.petCanvas.height;
    const fit = Math.min((pw * 0.84) / srcW, (ph * 0.88) / srcH);
    const dw = srcW * fit;
    const dh = srcH * fit;
    const dx = px + (input.trackTitle ? pw * 0.42 - dw * 0.5 : (pw - dw) * 0.5);
    const dy = py + ph - dh - 14;
    ctx.drawImage(input.petCanvas, dx, dy, dw, dh);
  }

  // 轻微暖灰胶片暗角
  const vig = ctx.createRadialGradient(
    px + pw / 2,
    py + ph / 2,
    pw * 0.28,
    px + pw / 2,
    py + ph / 2,
    pw * 0.78,
  );
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, isSleepy ? "rgba(42, 36, 32, 0.32)" : "rgba(8, 4, 12, 0.36)");
  ctx.fillStyle = vig;
  ctx.fillRect(px, py, pw, ph);

  // 情绪徽章
  ctx.save();
  ctx.font = `600 13px "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
  const badgeW = ctx.measureText(badge.label).width + 24;
  ctx.fillStyle = badge.bg;
  ctx.beginPath();
  ctx.roundRect(px + 14, py + 14, badgeW, 26, 13);
  ctx.fill();
  ctx.fillStyle = badge.fg;
  ctx.textBaseline = "middle";
  ctx.fillText(badge.label, px + 26, py + 27);
  ctx.restore();

  // 左下歌名条（若有）
  if (input.trackTitle) {
    const label = input.trackArtist
      ? `♪ ${input.trackTitle} · ${input.trackArtist}`
      : `♪ ${input.trackTitle}`;
    ctx.save();
    ctx.font = `500 12px "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
    const maxW = pw - 28;
    const clipped = wrapTextLines(ctx, label, maxW - 22, 1)[0] || label;
    const chipW = Math.min(maxW, ctx.measureText(clipped).width + 22);
    ctx.fillStyle = "rgba(10, 6, 16, 0.66)";
    ctx.beginPath();
    ctx.roundRect(px + 14, py + ph - 38, chipW, 24, 12);
    ctx.fill();
    ctx.fillStyle = "#ffe8d6";
    ctx.textBaseline = "middle";
    ctx.fillText(clipped, px + 25, py + ph - 26);
    ctx.restore();
  }

  ctx.restore();

  // 视窗压痕细框
  ctx.strokeStyle = isYandere ? "rgba(255, 120, 150, 0.35)" : "rgba(110, 88, 72, 0.22)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, 10);
  ctx.stroke();

  // 3. ECG 心电折线 + 实时 BPM
  const inkMain = isYandere ? "#ffe4ec" : "#2f2524";
  const inkSub = isYandere ? "#fda4af" : "#786259";
  const ecgColor = isYandere ? "#ff4d79" : isSleepy ? "#74658c" : "#cf4b6b";

  drawEcgPolyline(ctx, px, 492, pw - 96, 36, input.heartRate, ecgColor);
  ctx.save();
  ctx.font = `700 16px ui-monospace, SFMono-Regular, Consolas, monospace`;
  ctx.fillStyle = ecgColor;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(`${Math.round(Math.max(40, input.heartRate))} BPM`, px + pw, 510);
  ctx.restore();

  // 4. 配文与 <os> 心声
  ctx.save();
  ctx.font = `600 19px "Noto Serif SC", "Songti SC", "STSong", Georgia, serif`;
  ctx.fillStyle = inkMain;
  ctx.textBaseline = "top";
  const captionLines = wrapTextLines(ctx, input.caption || "定格这一秒的心跳。", pw - 106, 2);
  let textY = 544;
  for (const line of captionLines) {
    ctx.fillText(line, px, textY);
    textY += 27;
  }

  if (input.osLine) {
    ctx.font = `italic 14px "Noto Serif SC", "Songti SC", "STSong", Georgia, serif`;
    ctx.fillStyle = inkSub;
    const osLines = wrapTextLines(ctx, `“${input.osLine}”`, pw - 106, 2);
    textY += 4;
    for (const line of osLines) {
      ctx.fillText(line, px, textY);
      textY += 20;
    }
  }
  ctx.restore();

  // 5. 底部落款 + 火漆印
  const nowStr =
    input.timestampText ||
    new Date().toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  const tags = [input.accessoryLabel, input.pendantLabel].filter(Boolean).join(" · ");

  ctx.save();
  ctx.font = `500 11.5px ui-monospace, SFMono-Regular, Consolas, monospace`;
  ctx.fillStyle = isYandere ? "rgba(253, 164, 175, 0.78)" : "rgba(120, 98, 86, 0.76)";
  ctx.textBaseline = "bottom";
  ctx.fillText(tags ? `${nowStr}  |  ${tags}` : nowStr, px, H - 30);

  if (isYandere) {
    ctx.font = `600 12.5px "Noto Serif SC", "Songti SC", Georgia, serif`;
    ctx.fillStyle = "#ff5c84";
    ctx.textAlign = "right";
    ctx.fillText("专属留档 · 不许删", W - 122, H - 30);
  }
  ctx.restore();

  drawWaxSeal(ctx, W - 76, H - 72, 34, isYandere, isSleepy);
  return exportCanvasSafely(canvas, input.mimeType ?? "image/webp");
}

/**
 * 一次性离屏渲染 540×960 每周罪证周报长图（导出即释放，常驻 0MB、零 shadowBlur）
 */
export function renderWeeklyReportCardDataUrl(
  input: WeeklyReportCardInput,
  maskSensitive = true,
): string {
  const W = 540;
  const H = 960;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return "";
  }

  const moodKey = input.dominant_mood in MOOD_BADGE_MAP ? input.dominant_mood : "tsundere";
  const isYandere = moodKey === "yandere";
  const isSleepy = moodKey === "sleepy";
  const badge = MOOD_BADGE_MAP[moodKey];

  const inkMain = isYandere ? "#ffe4ec" : "#2c2220";
  const inkSub = isYandere ? "#fda4af" : "#786259";
  const accent = isYandere ? "#f43f5e" : isSleepy ? "#6f6188" : "#c0395b";
  const cardBg = isYandere ? "rgba(255, 190, 208, 0.06)" : "rgba(255, 252, 246, 0.72)";
  const cardBorder = isYandere ? "rgba(251, 113, 133, 0.25)" : "rgba(130, 104, 84, 0.2)";

  // 1. 棉纸底纹背景
  const paperGrad = ctx.createLinearGradient(0, 0, W, H);
  if (isYandere) {
    paperGrad.addColorStop(0, "#240a14");
    paperGrad.addColorStop(0.5, "#190710");
    paperGrad.addColorStop(1, "#11040a");
  } else if (isSleepy) {
    paperGrad.addColorStop(0, "#eee8df");
    paperGrad.addColorStop(1, "#dfd6cb");
  } else {
    paperGrad.addColorStop(0, "#fcf8f0");
    paperGrad.addColorStop(1, "#efe5d7");
  }
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, W, H);

  const grain = createCottonPaperPattern(ctx, isYandere);
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, W, H);
  }

  // 双层书刊边框
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.lineWidth = 0.8;
  ctx.strokeRect(20, 20, W - 40, H - 40);

  const px = 42;
  const pw = W - 84;

  // 2. 顶部黑胶唱片装饰与档案标题
  ctx.save();
  const vx = W - 88;
  const vy = 96;
  ctx.fillStyle = "#100e14";
  ctx.beginPath();
  ctx.arc(vx, vy, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.09)";
  for (let r = 46; r >= 22; r -= 6) {
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.arc(vx, vy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(vx, vy, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#141016";
  ctx.beginPath();
  ctx.arc(vx, vy, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.font = `600 11px ui-monospace, SFMono-Regular, Consolas, monospace`;
  ctx.fillStyle = accent;
  ctx.textBaseline = "top";
  ctx.fillText(`CASE FILE · ${input.week_key || "WEEKLY"}`, px, 46);

  ctx.font = `700 28px "Noto Serif SC", "Songti SC", "STSong", Georgia, serif`;
  ctx.fillStyle = inkMain;
  ctx.fillText("每周罪证周报", px, 70);

  ctx.font = `500 12.5px "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
  ctx.fillStyle = inkSub;
  ctx.fillText(`偷记小本本 · 结算于 ${input.generated_at || "刚刚"}`, px, 110);

  // 主导情绪徽章
  ctx.font = `600 12px "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
  const badgeText = `主导状态 · ${badge.label}`;
  const badgeW = ctx.measureText(badgeText).width + 22;
  ctx.fillStyle = badge.bg;
  ctx.beginPath();
  ctx.roundRect(px, 138, badgeW, 24, 12);
  ctx.fill();
  ctx.fillStyle = badge.fg;
  ctx.textBaseline = "middle";
  ctx.fillText(badgeText, px + 11, 150);
  ctx.restore();

  // 分隔线
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px, 182);
  ctx.lineTo(px + pw, 182);
  ctx.stroke();

  // 3. 2×3 罪证数据网格
  const stats = [
    {
      label: "深夜 00-05 点抓包",
      value: `${input.late_night_count} 次`,
      sub: `本周共互动 ${input.total_chats_7d} 次`,
    },
    {
      label: "和好次数",
      value: `${input.repair_count_7d} 次`,
      sub: "别以为哄好就算了",
    },
    {
      label: "悬崖打捞 / 捉迷藏",
      value: `${input.ledge_rescues} / ${input.hideseek_wins}`,
      sub: "屏幕边沿黑历史",
    },
    {
      label: "剪刀石头布战绩",
      value: `${input.rps_wins} 胜`,
      sub: `抓包作弊 ${input.rps_cheats_caught} 次`,
    },
    {
      label: "单曲循环 Top 1",
      value: `${input.top_song_plays} 次`,
      sub: input.top_song_title || "暂无播放记录",
    },
    {
      label: "结局火漆收集",
      value: `${input.ending_count} / 9`,
      sub: "恋物档案室进度",
    },
  ];

  const gap = 12;
  const cellW = (pw - gap) / 2;
  const cellH = 84;
  let gridY = 202;

  stats.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = px + col * (cellW + gap);
    const y = gridY + row * (cellH + gap);

    ctx.save();
    ctx.fillStyle = cardBg;
    ctx.strokeStyle = cardBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, cellW, cellH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.textBaseline = "top";
    ctx.font = `500 11px "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
    ctx.fillStyle = inkSub;
    ctx.fillText(item.label, x + 14, y + 12);

    ctx.font = `700 22px ui-monospace, SFMono-Regular, Consolas, monospace`;
    ctx.fillStyle = accent;
    ctx.fillText(item.value, x + 14, y + 32);

    ctx.font = `500 10.5px "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
    ctx.fillStyle = inkSub;
    const clippedSub = wrapTextLines(ctx, item.sub, cellW - 28, 1)[0] || item.sub;
    ctx.fillText(clippedSub, x + 14, y + 61);
    ctx.restore();
  });

  // 4. 置顶黑胶曲目条
  const songY = gridY + 3 * (cellH + gap) + 12;
  ctx.save();
  ctx.fillStyle = cardBg;
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(px, songY, pw, 62, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = "top";
  ctx.font = `600 11px ui-monospace, SFMono-Regular, Consolas, monospace`;
  ctx.fillStyle = accent;
  ctx.fillText("VINYL LOOP TOP 1", px + 16, songY + 12);

  ctx.font = `600 15px "Noto Serif SC", "Songti SC", Georgia, serif`;
  ctx.fillStyle = inkMain;
  const songLine = input.top_song_title
    ? `♪ ${input.top_song_title}${input.top_song_artist ? ` · ${input.top_song_artist}` : ""}`
    : "♪ 本周还没一起听完一首歌";
  const clippedSong = wrapTextLines(ctx, songLine, pw - 32, 1)[0] || songLine;
  ctx.fillText(clippedSong, px + 16, songY + 32);
  ctx.restore();

  // 5. 置顶记忆摘录（支持私密打码）
  const memY = songY + 78;
  const memH = 128;
  ctx.save();
  ctx.fillStyle = cardBg;
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(px, memY, pw, memH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = "top";
  ctx.font = `600 11px "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
  ctx.fillStyle = accent;
  ctx.fillText(
    `置顶记忆摘录 · 被他反复翻出 ${input.top_memory_recalls} 次${maskSensitive ? " · 已私密打码" : ""}`,
    px + 16,
    memY + 14,
  );

  const displayExcerpt = maskSensitive
    ? maskExcerptText(input.top_memory_excerpt)
    : input.top_memory_excerpt.trim() || "（本周暂无置顶记忆摘录）";
  ctx.font = `500 14.5px "Noto Serif SC", "Songti SC", Georgia, serif`;
  ctx.fillStyle = inkMain;
  const excerptLines = wrapTextLines(ctx, `“${displayExcerpt}”`, pw - 32, 3);
  let ey = memY + 42;
  for (const line of excerptLines) {
    ctx.fillText(line, px + 16, ey);
    ey += 24;
  }
  ctx.restore();

  // 6. 心电折线
  const ecgY = memY + memH + 22;
  drawEcgPolyline(ctx, px, ecgY, pw - 92, 36, input.heart_rate_bpm || 82, accent);
  ctx.save();
  ctx.font = `700 15px ui-monospace, SFMono-Regular, Consolas, monospace`;
  ctx.fillStyle = accent;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(`${Math.round(Math.max(40, input.heart_rate_bpm || 82))} BPM`, px + pw, ecgY + 18);
  ctx.restore();

  // 7. 毒舌总评 + 火漆印
  const verdictY = ecgY + 56;
  ctx.save();
  ctx.font = `600 11px "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
  ctx.fillStyle = inkSub;
  ctx.textBaseline = "top";
  ctx.fillText("六本豆本周结案评语：", px, verdictY);

  ctx.font = `600 18px "Noto Serif SC", "Songti SC", "STSong", Georgia, serif`;
  ctx.fillStyle = inkMain;
  const verdictLines = wrapTextLines(
    ctx,
    input.verdict || "哼，下周也不许偷偷溜走。",
    pw - 102,
    3,
  );
  let vyText = verdictY + 24;
  for (const line of verdictLines) {
    ctx.fillText(line, px, vyText);
    vyText += 28;
  }
  ctx.restore();

  // 底部签章行
  ctx.save();
  ctx.font = `500 11px ui-monospace, SFMono-Regular, Consolas, monospace`;
  ctx.fillStyle = isYandere ? "rgba(253, 164, 175, 0.72)" : "rgba(120, 98, 86, 0.72)";
  ctx.textBaseline = "bottom";
  ctx.fillText("LIUBENDOU ARCHIVE · LOCAL ONLY", px, H - 38);
  if (isYandere) {
    ctx.font = `600 12px "Noto Serif SC", "Songti SC", Georgia, serif`;
    ctx.fillStyle = "#ff5c84";
    ctx.textAlign = "right";
    ctx.fillText("证物封存 · 禁止销毁", W - 124, H - 38);
  }
  ctx.restore();

  drawWaxSeal(ctx, W - 82, H - 84, 38, isYandere, isSleepy);
  return exportCanvasSafely(canvas, "image/webp");
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  if (!dataUrl || typeof document === "undefined") return;
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
