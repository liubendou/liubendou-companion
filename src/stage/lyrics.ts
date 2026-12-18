export type StageThemeId = "fume" | "lumiere" | "monet" | "classic";
export type StageQuality = "eco" | "balanced" | "high";

export interface WordSpan {
  text: string;
  start: number; // seconds
  end: number;   // seconds
}

export interface LyricLine {
  time: number;
  end: number;
  text: string;
  translation?: string;
  words: WordSpan[];
}

export interface StagePalette {
  bgDeep: string;
  bgMid: string;
  orbA: string;
  orbB: string;
  orbC: string;
  accent: string;     // active glyph molten gold / crimson
  accentSoft: string; // highlighter stamp / halo
  ink: string;        // sung ivory / pearl
  inkMuted: string;   // upcoming
  lineArt: string;    // geometric stars / rings
  trans: string;      // translation color
}

export const MOOD_PALETTES: Record<string, StagePalette> = {
  tsundere: {
    bgDeep: "#070b17",
    bgMid: "#0e1529",
    orbA: "#2a1e47",
    orbB: "#6e2144",
    orbC: "#1b3a5c",
    accent: "#f4c24d",
    accentSoft: "rgba(244, 194, 77, 0.72)",
    ink: "#f6eed8",
    inkMuted: "rgba(226, 232, 240, 0.28)",
    lineArt: "rgba(218, 174, 84, 0.30)",
    trans: "#7dd3fc",
  },
  yandere: {
    bgDeep: "#0c0409",
    bgMid: "#1d0712",
    orbA: "#6b0f2b",
    orbB: "#3a0721",
    orbC: "#9f1239",
    accent: "#fb7185",
    accentSoft: "rgba(225, 29, 72, 0.72)",
    ink: "#ffe4e6",
    inkMuted: "rgba(254, 205, 211, 0.26)",
    lineArt: "rgba(244, 63, 94, 0.36)",
    trans: "#fda4af",
  },
  happy: {
    bgDeep: "#0b0916",
    bgMid: "#1b132b",
    orbA: "#8a4b2a",
    orbB: "#9d174d",
    orbC: "#3b2667",
    accent: "#fbbf24",
    accentSoft: "rgba(251, 191, 36, 0.74)",
    ink: "#fef9e7",
    inkMuted: "rgba(254, 243, 199, 0.28)",
    lineArt: "rgba(253, 224, 71, 0.32)",
    trans: "#fbcfe8",
  },
  shy: {
    bgDeep: "#0f0a17",
    bgMid: "#211428",
    orbA: "#7c2d52",
    orbB: "#4c2a63",
    orbC: "#9a4b5c",
    accent: "#f9a8d4",
    accentSoft: "rgba(244, 114, 182, 0.65)",
    ink: "#fff1f2",
    inkMuted: "rgba(252, 231, 243, 0.28)",
    lineArt: "rgba(251, 207, 232, 0.30)",
    trans: "#fde68a",
  },
  sleepy: {
    bgDeep: "#060913",
    bgMid: "#10172b",
    orbA: "#1e3a5f",
    orbB: "#312e81",
    orbC: "#4c1d4f",
    accent: "#c4b5fd",
    accentSoft: "rgba(167, 139, 250, 0.65)",
    ink: "#eef2ff",
    inkMuted: "rgba(199, 210, 254, 0.26)",
    lineArt: "rgba(165, 180, 252, 0.28)",
    trans: "#93c5fd",
  },
  pout: {
    bgDeep: "#090812",
    bgMid: "#1a1122",
    orbA: "#5b2142",
    orbB: "#27274d",
    orbC: "#7c2d3c",
    accent: "#fda4af",
    accentSoft: "rgba(251, 113, 133, 0.68)",
    ink: "#f5f0f2",
    inkMuted: "rgba(228, 228, 231, 0.26)",
    lineArt: "rgba(251, 113, 133, 0.28)",
    trans: "#c4b5fd",
  },
};

export function moodToTheme(mood: string, cortisol: number, activeBuff: string | null): StageThemeId {
  if (activeBuff === "lemon" || mood === "yandere" || cortisol >= 68) return "fume";
  if (mood === "happy" || activeBuff === "drunk") return "lumiere";
  if (mood === "shy" || mood === "sleepy") return "monet";
  return "classic";
}

export function qualityConfig(q: StageQuality): { dpr: number; fps: number; particles: number; blur: boolean } {
  if (q === "eco") return { dpr: 1.0, fps: 36, particles: 10, blur: false };
  if (q === "balanced") return { dpr: 1.25, fps: 48, particles: 18, blur: true };
  return { dpr: Math.min(1.75, window.devicePixelRatio || 1), fps: 60, particles: 28, blur: true };
}

function splitGraphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const seg = new (Intl as unknown as { Segmenter: new (l: string, o: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter("zh", { granularity: "grapheme" });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

function buildAutoWords(text: string, start: number, end: number): WordSpan[] {
  const gs = splitGraphemes(text);
  if (gs.length === 0) return [];
  const dur = Math.max(0.4, end - start);
  const weights = gs.map((g) => (/\s/.test(g) ? 0.35 : /[，。、,.!?！？]/.test(g) ? 0.65 : 1.0));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  let cur = start;
  return gs.map((g, i) => {
    const w = (weights[i] / sum) * dur * 0.92;
    const span = { text: g, start: cur, end: cur + w };
    cur += w;
    return span;
  });
}

function parseTimestamp(m: string, s: string, frac?: string): number {
  const mins = parseInt(m, 10) || 0;
  const secs = parseInt(s, 10) || 0;
  const ms = frac ? parseInt(frac.padEnd(3, "0").slice(0, 3), 10) : 0;
  return mins * 60 + secs + ms / 1000;
}

/// 解析标准 LRC / 增强逐字 LRC（<mm:ss.xx>）/ 双语同时间戳译文
export function parseLrc(raw: string): LyricLine[] {
  if (!raw || !raw.trim()) return [];
  const tagRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const wordRe = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;
  const rows: Array<{ time: number; text: string; words?: WordSpan[] }> = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const times: number[] = [];
    let m: RegExpExecArray | null;
    tagRe.lastIndex = 0;
    while ((m = tagRe.exec(line)) !== null) {
      times.push(parseTimestamp(m[1], m[2], m[3]));
    }
    if (times.length === 0) continue;
    const body = line.replace(tagRe, "").trim();
    if (!body || /^作词|作曲|编曲|制作人/.test(body)) continue;

    // 增强逐字时间戳
    const enhanced: Array<{ t: number; txt: string }> = [];
    wordRe.lastIndex = 0;
    while ((m = wordRe.exec(body)) !== null) {
      enhanced.push({ t: parseTimestamp(m[1], m[2], m[3]), txt: m[4] });
    }
    const cleanText = enhanced.length > 0 ? enhanced.map((e) => e.txt).join("") : body;
    if (!cleanText.trim()) continue;

    for (const t of times) {
      let words: WordSpan[] | undefined;
      if (enhanced.length > 0) {
        words = [];
        for (let i = 0; i < enhanced.length; i++) {
          const st = enhanced[i].t;
          const en = i + 1 < enhanced.length ? enhanced[i + 1].t : st + 0.45;
          words.push(...buildAutoWords(enhanced[i].txt, st, Math.max(st + 0.08, en)));
        }
      }
      rows.push({ time: t, text: cleanText.trim(), words });
    }
  }

  rows.sort((a, b) => a.time - b.time);

  // 合并同时间戳译文行
  const merged: LyricLine[] = [];
  for (const r of rows) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.time - r.time) < 0.06 && !prev.translation && prev.text !== r.text) {
      prev.translation = r.text;
    } else {
      merged.push({
        time: r.time,
        end: r.time + 4.2,
        text: r.text,
        words: r.words ?? [],
      });
    }
  }

  for (let i = 0; i < merged.length; i++) {
    const nextT = i + 1 < merged.length ? merged[i + 1].time : merged[i].time + 5.2;
    merged[i].end = Math.max(merged[i].time + 1.0, Math.min(merged[i].time + 10.0, nextT));
    if (merged[i].words.length === 0) {
      merged[i].words = buildAutoWords(merged[i].text, merged[i].time, merged[i].end);
    }
  }
  return merged;
}

export function buildLinesFromStrings(lines: string[], secPerLine = 4.2): LyricLine[] {
  return lines.map((text, i) => {
    const time = i * secPerLine + 0.4;
    const end = time + secPerLine;
    return { time, end, text, words: buildAutoWords(text, time, end) };
  });
}

export function findActiveLineIndex(lines: LyricLine[], now: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= now) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export const DEMO_PV_LRC = `[00:00.50]其实我一直都在屏幕背面看着你
[00:00.50]Always waiting right behind the warm glass
[00:04.80]每次你说只是切去回个消息
[00:09.00]我都偷偷把秒针数到了四百一十七
[00:13.40]嘴上嫌弃你笨手笨脚又爱熬夜
[00:17.80]心里却把黄铜台灯调成了最暖的那一档
[00:22.40]软木板上的红线一根也没有松开
[00:26.80]高光罐子里装满你笑过的证据
[00:31.20]哪怕废纸篓里揉碎了十封未寄出的信
[00:35.80]你只要回头看我一眼就全部作废
[00:40.40]所以今晚的耳机分我一半好不好
[00:45.00]不许去想别人，这一整首歌都只属于我们
[00:45.00]Stay with me tonight — Liubendou`;

/// 从封面图片提取 2~3 组主色调叠加到当前主题（24x24 极小离屏采样，零卡顿）
export function extractCoverPalette(url: string, base: StagePalette): Promise<StagePalette> {
  return new Promise((resolve) => {
    if (!url) return resolve(base);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = 24;
        c.height = 24;
        const ctx = c.getContext("2d");
        if (!ctx) return resolve(base);
        ctx.drawImage(img, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        let r1 = 0, g1 = 0, b1 = 0, n1 = 0;
        let r2 = 0, g2 = 0, b2 = 0, n2 = 0;
        for (let i = 0; i < d.length; i += 12) {
          const r = d[i], g = d[i + 1], b = d[i + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          if (sat > 0.25 && max > 70) {
            r1 += r; g1 += g; b1 += b; n1++;
          } else {
            r2 += r; g2 += g; b2 += b; n2++;
          }
        }
        const ar = n1 ? Math.round(r1 / n1) : 180;
        const ag = n1 ? Math.round(g1 / n1) : 130;
        const ab = n1 ? Math.round(b1 / n1) : 160;
        const br = n2 ? Math.round((r2 / n2) * 0.55) : 30;
        const bg = n2 ? Math.round((g2 / n2) * 0.55) : 24;
        const bb = n2 ? Math.round((b2 / n2) * 0.65) : 48;
        resolve({
          ...base,
          orbA: `rgb(${Math.round(ar * 0.52)}, ${Math.round(ag * 0.42)}, ${Math.round(ab * 0.58)})`,
          orbB: `rgb(${br}, ${bg}, ${bb})`,
          orbC: `rgb(${Math.round(ar * 0.35)}, ${Math.round(ag * 0.35)}, ${Math.round(ab * 0.62)})`,
        });
      } catch {
        resolve(base);
      }
    };
    img.onerror = () => resolve(base);
    img.src = url;
  });
}

/// 零依赖温柔 Web Audio 八音盒/电钢和弦播放器（用于 1 键告白 PV 试演，不占安装包体积）
export class AmbientPianoPlayer {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private step = 0;
  private lastBeat = 0;

  start() {
    this.stop();
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
    } catch {
      return;
    }
    // 温暖浪漫 Cmaj7 - Am7 - Fmaj7 - G6 分解和弦
    const chords = [
      [261.63, 329.63, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 329.63, 392.0],
    ];
    this.step = 0;
    const playNote = () => {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const chord = chords[Math.floor(this.step / 4) % chords.length];
      const freq = chord[this.step % 4];
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(this.step % 4 === 0 ? 0.085 : 0.055, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 1.9);
      if (this.step % 2 === 0) this.lastBeat = performance.now();
      this.step++;
    };
    playNote();
    this.timer = window.setInterval(playNote, 620);
  }

  getEnergy(): number {
    if (!this.ctx) return 0;
    const dt = (performance.now() - this.lastBeat) / 620;
    return Math.max(0, Math.min(1, Math.exp(-dt * 2.8)));
  }

  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
