import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Loader2, MoonStar, Sparkles, X } from "lucide-react";
import type { ConstellationGraph, StarNode } from "../lib/v7Types";

interface StarMapModalProps {
  open: boolean;
  graph: ConstellationGraph | null;
  dreaming: boolean;
  onClose: () => void;
  onTriggerDream: () => void;
}

const KIND_STYLE: Record<string, { color: string; glow: string; label: string }> = {
  core: { color: "#fef3c7", glow: "rgba(251,191,36,0.9)", label: "主星" },
  dream: { color: "#c4b5fd", glow: "rgba(167,139,250,0.85)", label: "梦境" },
  highlight: { color: "#fde047", glow: "rgba(250,204,21,0.85)", label: "高光" },
  secret: { color: "#fda4af", glow: "rgba(244,63,94,0.85)", label: "秘密" },
  diary: { color: "#fb7185", glow: "rgba(225,29,72,0.8)", label: "日记" },
  music: { color: "#67e8f9", glow: "rgba(34,211,238,0.8)", label: "听歌" },
  promise: { color: "#6ee7b7", glow: "rgba(52,211,153,0.8)", label: "印记" },
  person: { color: "#f9a8d4", glow: "rgba(236,72,153,0.75)", label: "人物" },
  topic: { color: "#e9d5ff", glow: "rgba(192,132,252,0.7)", label: "线索" },
  memory: { color: "#e4e4e7", glow: "rgba(228,228,231,0.65)", label: "记忆" },
};

function hashAngle(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export const StarMapModal: React.FC<StarMapModalProps> = ({
  open,
  graph,
  dreaming,
  onClose,
  onTriggerDream,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selected, setSelected] = useState<StarNode | null>(null);
  const panRef = useRef({ x: 0, y: 0, zoom: 1 });
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; px: number; py: number; moved: boolean }>({
    active: false,
    sx: 0,
    sy: 0,
    px: 0,
    py: 0,
    moved: false,
  });

  // 稳定黄金角螺旋布局（不乱跳）
  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number; r: number }>();
    if (!graph) return map;
    const golden = Math.PI * (3 - Math.sqrt(5));
    graph.nodes.forEach((n, idx) => {
      if (n.id === "core") {
        map.set(n.id, { x: 0, y: 0, r: 9 });
        return;
      }
      const jitter = (hashAngle(n.id) - 0.5) * 0.45;
      const angle = idx * golden + jitter;
      const dist = 58 + Math.sqrt(idx) * 34 + hashAngle(n.label) * 16;
      map.set(n.id, {
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
        r: Math.min(7.5, Math.max(3.4, 2.8 + n.weight * 1.15)),
      });
    });
    return map;
  }, [graph]);

  const bgStars = useMemo(
    () =>
      Array.from({ length: 110 }, (_, i) => ({
        x: (hashAngle(`bx${i}`) - 0.5) * 900,
        y: (hashAngle(`by${i}`) - 0.5) * 900,
        r: 0.5 + hashAngle(`br${i}`) * 1.2,
        ph: hashAngle(`bp${i}`) * Math.PI * 2,
      })),
    []
  );

  useEffect(() => {
    if (!open || !canvasRef.current || !graph) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const render = (t: number) => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      const sec = t * 0.001;
      const { x: px, y: py, zoom } = panRef.current;

      // 深空夜幕渐变
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.44, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      bg.addColorStop(0, "#1c1030");
      bg.addColorStop(0.55, "#0d0818");
      bg.addColorStop(1, "#05030a");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.translate(w / 2 + px, h / 2 + py - 12);
      ctx.scale(zoom, zoom);

      // 背景微星
      for (const s of bgStars) {
        const a = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(sec * 1.4 + s.ph));
        ctx.fillStyle = `rgba(226, 232, 240, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 因果星线
      for (const e of graph.edges) {
        const a = positions.get(e.from);
        const b = positions.get(e.to);
        if (!a || !b) continue;
        const isSel = selected && (selected.id === e.from || selected.id === e.to);
        const isCausal = e.from !== "core" && e.to !== "core";
        ctx.strokeStyle = isSel
          ? "rgba(251, 113, 133, 0.85)"
          : isCausal
            ? "rgba(244, 63, 94, 0.42)"
            : "rgba(253, 230, 138, 0.16)";
        ctx.lineWidth = isSel ? 1.5 : isCausal ? 1.1 : 0.7;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        if ((isSel || isCausal) && zoom >= 0.85) {
          ctx.fillStyle = "rgba(254, 205, 211, 0.72)";
          ctx.font = "9px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(e.relation, (a.x + b.x) / 2, (a.y + b.y) / 2 - 3);
        }
      }

      // 记忆星辰
      for (const n of graph.nodes) {
        const p = positions.get(n.id);
        if (!p) continue;
        const st = KIND_STYLE[n.kind] ?? KIND_STYLE.memory;
        const pulse = 1 + 0.12 * Math.sin(sec * 2.1 + hashAngle(n.id) * 10);
        const isSel = selected?.id === n.id;
        const r = p.r * pulse * (isSel ? 1.35 : 1);

        const glow = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, r * 3.4);
        glow.addColorStop(0, st.glow);
        glow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 3.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = st.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();

        if (isSel) {
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.fillStyle = isSel ? "#fff" : "rgba(244, 244, 245, 0.82)";
        ctx.font = n.id === "core" ? "600 10.5px serif" : "9.5px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(n.label, p.x, p.y + r + 11);
      }

      ctx.restore();
      raf = window.requestAnimationFrame(render);
    };

    raf = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(raf);
  }, [open, graph, positions, bgStars, selected]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      sx: e.clientX,
      sy: e.clientY,
      px: panRef.current.x,
      py: panRef.current.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.sx;
    const dy = e.clientY - dragRef.current.sy;
    if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
    panRef.current.x = dragRef.current.px + dx;
    panRef.current.y = dragRef.current.py + dy;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved || !canvasRef.current || !graph) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const { x: px, y: py, zoom } = panRef.current;
    const wx = (e.clientX - rect.left - (rect.width / 2 + px)) / zoom;
    const wy = (e.clientY - rect.top - (rect.height / 2 + py - 12)) / zoom;

    let best: StarNode | null = null;
    let bestD = 22 / zoom;
    for (const n of graph.nodes) {
      const p = positions.get(n.id);
      if (!p) continue;
      const d = Math.hypot(wx - p.x, wy - p.y);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    setSelected(best);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    panRef.current.zoom = Math.min(2.2, Math.max(0.55, panRef.current.zoom * factor));
  };

  const linkedLabels = useMemo(() => {
    if (!selected || !graph) return [];
    const byId = new Map(graph.nodes.map((n) => [n.id, n.label]));
    return graph.edges
      .filter((e) => e.from === selected.id || e.to === selected.id)
      .slice(0, 5)
      .map((e) => {
        const other = e.from === selected.id ? byId.get(e.to) : byId.get(e.from);
        return `${e.relation} · ${other ?? ""}`;
      });
  }, [selected, graph]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-50 flex flex-col overflow-hidden rounded-[22px] bg-[#06030c]/98"
        >
          <div className="z-10 flex items-center justify-between border-b border-white/10 bg-[#0c0717]/88 px-3.5 py-2.5 backdrop-blur-md">
            <div>
              <div className="flex items-center gap-1.5 font-serif text-[13px] font-semibold text-amber-100">
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                <span>双人关系星图</span>
              </div>
              <div className="text-[9.5px] text-zinc-400">
                {graph?.nodes.length ?? 0} 颗记忆星 · {graph?.edges.length ?? 0} 条线索 · 可拖拽/滚轮缩放
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                disabled={dreaming}
                onClick={onTriggerDream}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-violet-300/40 bg-violet-500/20 px-2.5 py-1 text-[10px] text-violet-100 transition hover:bg-violet-500/35 disabled:opacity-60"
              >
                {dreaming ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <MoonStar className="h-3 w-3 text-violet-200" />
                )}
                <span>{dreaming ? "做梦整理中…" : "小睡整理记忆"}</span>
              </button>
              <button
                onClick={onClose}
                className="cursor-pointer rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative flex-1">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onWheel={handleWheel}
              className="h-full w-full cursor-grab active:cursor-grabbing"
            />

            {/* 图例 */}
            <div className="pointer-events-none absolute top-2 left-2.5 flex flex-wrap gap-1.5">
              {["dream", "highlight", "secret", "music", "diary", "memory"].map((k) => (
                <span
                  key={k}
                  className="inline-flex items-center gap-1 rounded-full bg-black/45 px-1.5 py-0.5 text-[8.5px] text-zinc-300"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: KIND_STYLE[k].color }}
                  />
                  {KIND_STYLE[k].label}
                </span>
              ))}
            </div>

            {/* 选中星辰详情 */}
            <AnimatePresence>
              {selected && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  className="absolute right-3 bottom-3 left-3 rounded-2xl border border-amber-200/30 bg-[#140d22]/94 p-3 shadow-2xl backdrop-blur-xl"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[8.5px] text-amber-200">
                        {(KIND_STYLE[selected.kind] ?? KIND_STYLE.memory).label}
                      </span>
                      <span className="ml-1.5 font-serif text-[12.5px] font-semibold text-rose-50">
                        {selected.label}
                      </span>
                    </div>
                    <span className="text-[9px] text-zinc-400">{selected.created_at}</span>
                  </div>
                  <p className="lbd-scroll mt-1.5 max-h-24 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-zinc-200">
                    {selected.detail}
                  </p>
                  {linkedLabels.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1 border-t border-white/10 pt-1.5">
                      {linkedLabels.map((l, i) => (
                        <span
                          key={i}
                          className="rounded-full border border-rose-400/25 bg-rose-500/10 px-2 py-0.5 text-[8.5px] text-rose-200"
                        >
                          {l}
                        </span>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
