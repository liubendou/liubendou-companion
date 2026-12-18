import React, { useEffect, useRef } from "react";
import { findActiveLineIndex, type LyricLine, type StagePalette, type StageQuality } from "./lyrics";

interface LowResMeshProps {
  palette: StagePalette;
  quality: StageQuality;
  painterly?: boolean;
}

/// 超低显存（<3 MB VRAM）液态极光 / 莫奈油画离屏 0.18x 缩放渐变背景
const LowResMeshCanvas: React.FC<LowResMeshProps> = ({ palette, quality, painterly }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d", { alpha: false });
    if (!ctx) return;

    c.width = quality === "eco" ? 160 : 240;
    c.height = quality === "eco" ? 96 : 144;
    const fps = quality === "eco" ? 16 : 24;
    const step = 1000 / fps;
    let last = 0;
    let raf = 0;

    const draw = (ts: number) => {
      raf = window.requestAnimationFrame(draw);
      if (document.hidden || ts - last < step) return;
      last = ts;
      const t = ts * 0.00038;
      const w = c.width;
      const h = c.height;

      ctx.fillStyle = palette.bgDeep;
      ctx.fillRect(0, 0, w, h);

      const blobs = painterly
        ? [
            { x: 0.25 + Math.sin(t) * 0.18, y: 0.32 + Math.cos(t * 0.8) * 0.14, r: 0.62, col: palette.orbA },
            { x: 0.72 + Math.cos(t * 1.1) * 0.16, y: 0.28 + Math.sin(t * 0.9) * 0.16, r: 0.58, col: palette.orbB },
            { x: 0.48 + Math.sin(t * 0.7) * 0.2, y: 0.74 + Math.cos(t * 1.2) * 0.12, r: 0.66, col: palette.orbC },
            { x: 0.8 + Math.sin(t * 1.3) * 0.12, y: 0.72, r: 0.42, col: palette.accentSoft },
          ]
        : [
            { x: 0.2 + Math.sin(t * 1.2) * 0.18, y: 0.25 + Math.cos(t) * 0.18, r: 0.65, col: palette.orbA },
            { x: 0.78 + Math.cos(t * 0.9) * 0.18, y: 0.65 + Math.sin(t * 1.1) * 0.18, r: 0.7, col: palette.orbB },
            { x: 0.48 + Math.sin(t * 0.8) * 0.22, y: 0.82, r: 0.55, col: palette.orbC },
          ];

      ctx.globalCompositeOperation = "lighter";
      for (const b of blobs) {
        const gx = b.x * w;
        const gy = b.y * h;
        const gr = b.r * Math.max(w, h);
        const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
        grad.addColorStop(0, b.col);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgba(6, 4, 12, 0.28)";
      ctx.fillRect(0, 0, w, h);
    };

    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [palette, quality, painterly]);

  return (
    <canvas
      ref={ref}
      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      style={{ filter: quality === "eco" ? "blur(18px) saturate(1.15)" : "blur(28px) saturate(1.2)" }}
    />
  );
};

interface SharedStageProps {
  lines: LyricLine[];
  nowSec: number;
  energy: number;
  palette: StagePalette;
  quality: StageQuality;
  title: string;
  artist: string;
  coverUrl: string;
  mood: string;
  playing: boolean;
  onSeek: (sec: number) => void;
}

/// 莫奈 (Monet) —— 左侧诗意歌词轨 + 右侧「六本豆实时立绘 / 封面」画廊相框 + 油画渐变背景
export const MonetStage: React.FC<SharedStageProps> = ({
  lines,
  nowSec,
  energy,
  palette,
  quality,
  title,
  artist,
  coverUrl,
  mood,
  playing,
  onSeek,
}) => {
  const [showCover, setShowCover] = React.useState(false);
  const activeIdx = findActiveLineIndex(lines, nowSec);
  const visibleStart = Math.max(0, activeIdx - 2);
  const visibleEnd = Math.min(lines.length, Math.max(6, activeIdx + 5));
  const slice = lines.slice(visibleStart, visibleEnd);

  const sprite = `./pets/maltese/${
    ["happy", "pout", "shy", "sleepy", "tsundere", "yandere"].includes(mood) ? mood : "shy"
  }.webp`;

  return (
    <div className="relative flex h-full w-full items-center justify-between overflow-hidden px-10 pt-14 pb-24">
      <LowResMeshCanvas palette={palette} quality={quality} painterly />

      {/* 左侧歌词轨 */}
      <div className="relative z-10 flex w-[58%] flex-col justify-center gap-4 pr-6">
        <div className="font-serif text-[11px] tracking-[0.28em] text-amber-100/70 uppercase">
          {artist ? `${artist} · ` : ""}MONET GALLERY
        </div>
        {slice.length === 0 ? (
          <div className="font-serif text-3xl font-semibold text-rose-50/85">
            {title || "等待旋律响起…"}
          </div>
        ) : (
          slice.map((line, i) => {
            const realIdx = visibleStart + i;
            const isAct = realIdx === activeIdx;
            const dist = Math.abs(realIdx - activeIdx);
            return (
              <button
                key={`${realIdx}-${line.time}`}
                onClick={() => onSeek(line.time)}
                style={{
                  opacity: isAct ? 1 : Math.max(0.2, 0.62 - dist * 0.16),
                  transform: isAct ? `translateX(8px) scale(1.03)` : "translateX(0)",
                  color: isAct ? palette.ink : "rgba(244,244,245,0.8)",
                  textShadow: isAct ? `0 0 24px ${palette.accentSoft}` : undefined,
                }}
                className="cursor-pointer text-left font-serif transition-all duration-300"
              >
                <div className={isAct ? "text-[28px] leading-snug font-semibold" : "text-[17px] leading-snug"}>
                  {line.text}
                </div>
                {line.translation && isAct && (
                  <div className="mt-1 text-[13px] opacity-80" style={{ color: palette.trans }}>
                    {line.translation}
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>

      {/* 右侧画廊立绘相框（点击可在六本豆立绘 / 专辑封面间切换） */}
      <div className="relative z-10 flex w-[38%] flex-col items-center justify-center">
        <button
          onClick={() => coverUrl && setShowCover((v) => !v)}
          title={coverUrl ? "点击切换六本豆立绘 / 专辑封面" : "六本豆陪你听歌"}
          style={{
            transform: `translateY(${playing ? -energy * 6 : 0}px) rotate(${playing ? -1.5 : 0}deg)`,
          }}
          className="group relative flex h-[290px] w-[232px] cursor-pointer flex-col items-center justify-between overflow-hidden rounded-[22px] border border-amber-100/35 bg-[#f7efe6]/12 p-4 shadow-[0_28px_70px_rgba(0,0,0,0.58)] backdrop-blur-xl transition-transform duration-300"
        >
          <div className="relative flex h-[218px] w-full items-center justify-center overflow-hidden rounded-2xl bg-[#110a18]/55">
            {showCover && coverUrl ? (
              <img src={coverUrl} alt={title} className="h-full w-full object-cover" />
            ) : (
              <img
                src={sprite}
                alt="六本豆"
                className="h-[88%] w-[88%] object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.7)]"
              />
            )}
          </div>
          <div className="w-full text-center">
            <div className="truncate font-serif text-[13px] font-semibold text-amber-50">
              {title || "六本豆的画室"}
            </div>
            {/* 迷你节拍柱 */}
            <div className="mt-1.5 flex h-2 items-end justify-center gap-1">
              {[0.5, 0.9, 0.7, 1.0, 0.6].map((k, idx) => (
                <span
                  key={idx}
                  className="w-1 rounded-full transition-all duration-150"
                  style={{
                    height: `${Math.max(25, Math.min(100, (playing ? 30 + energy * 75 : 22) * k))}%`,
                    background: palette.accent,
                  }}
                />
              ))}
            </div>
          </div>
        </button>
      </div>
    </div>
  );
};

/// 经典 (Classic) —— 液态极光网格背景 + 逐字流光扫色滚动歌词
export const ClassicStage: React.FC<SharedStageProps> = ({
  lines,
  nowSec,
  palette,
  quality,
  title,
  artist,
  coverUrl,
  playing,
  onSeek,
}) => {
  const activeIdx = findActiveLineIndex(lines, nowSec);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeIdx]);

  return (
    <div className="relative flex h-full w-full items-center overflow-hidden px-10 pt-14 pb-24">
      <LowResMeshCanvas palette={palette} quality={quality} />

      {/* 左侧迷你旋转黑胶/封面 */}
      <div className="relative z-10 hidden w-[34%] flex-col items-center justify-center pr-6 md:flex">
        <div
          className="relative flex h-56 w-56 items-center justify-center rounded-full border-4 border-white/15 bg-[#0a080f] shadow-[0_28px_70px_rgba(0,0,0,0.75)]"
          style={{
            animation: playing ? "spinBeam 18s linear infinite" : undefined,
          }}
        >
          <div className="h-44 w-44 overflow-hidden rounded-full border border-white/15 bg-[#181022]">
            <img
              src={coverUrl || "./room/his-room.webp"}
              alt={title}
              className="h-full w-full object-cover"
            />
          </div>
          <span className="absolute h-6 w-6 rounded-full border-2 border-amber-200/60 bg-[#0b0912]" />
        </div>
        <div className="mt-5 max-w-[230px] text-center">
          <div className="truncate font-serif text-[16px] font-semibold text-white">
            {title || "等待播放"}
          </div>
          <div className="mt-0.5 truncate text-[12px] text-zinc-300/80">
            {artist || "六本豆 · 声色舞台"}
          </div>
        </div>
      </div>

      {/* 右侧居中滚动逐字扫色歌词 */}
      <div className="lbd-scroll relative z-10 flex h-full flex-1 flex-col gap-5 overflow-y-auto px-4 py-[28vh]">
        {lines.length === 0 ? (
          <div className="text-center font-serif text-2xl text-rose-50/75">
            {title ? `正在播放《${title}》· 暂未匹配到同步歌词` : "拖入音乐或点击下方「告白 PV 试演」"}
          </div>
        ) : (
          lines.map((line, idx) => {
            const isAct = idx === activeIdx;
            const past = idx < activeIdx;
            const pct = isAct
              ? Math.max(0, Math.min(100, ((nowSec - line.time) / Math.max(0.4, line.end - line.time)) * 100))
              : past
                ? 100
                : 0;
            return (
              <button
                key={`${idx}-${line.time}`}
                ref={isAct ? activeRef : undefined}
                onClick={() => onSeek(line.time)}
                className={`cursor-pointer text-left transition-all duration-300 ${
                  isAct ? "scale-[1.03] origin-left" : past ? "opacity-45" : "opacity-28 hover:opacity-65"
                }`}
              >
                <div
                  className={isAct ? "font-serif text-[30px] leading-snug font-bold" : "font-serif text-[20px] leading-snug font-medium"}
                  style={{
                    backgroundImage: `linear-gradient(90deg, ${palette.accent} 0%, ${palette.ink} ${pct.toFixed(1)}%, rgba(255,255,255,0.28) ${Math.min(100, pct + 8).toFixed(1)}%)`,
                    WebkitBackgroundClip: "text",
                    backgroundClip: "text",
                    color: "transparent",
                    filter: isAct && quality !== "eco" ? `drop-shadow(0 0 14px ${palette.accentSoft})` : undefined,
                  }}
                >
                  {line.text}
                </div>
                {line.translation && (
                  <div className="mt-1 text-[13px] opacity-75" style={{ color: palette.trans }}>
                    {line.translation}
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
