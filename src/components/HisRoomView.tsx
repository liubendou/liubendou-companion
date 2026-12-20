import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  Clock,
  Footprints,
  Hourglass,
  Image as ImageIcon,
  KeyRound,
  Minus,
  Radio,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { MoodKey } from "../pet/types";
import type { FriendPostcard, PolaroidItem, RoomSummary } from "../lib/v7Types";
import type { VaultTab } from "./SecretVaultDrawer";
import { LoftMiniGame } from "./LoftMiniGame";

interface HisRoomViewProps {
  summary: RoomSummary | null;
  mood: MoodKey;
  cortisol: number;
  nowPlaying: string | null;
  activeBuff: string | null;
  roamerEnabled: boolean;
  visitingFriend: FriendPostcard | null;
  stageOpen?: boolean;
  stagePlaying?: boolean;
  stageTrackTitle?: string;
  stageAccent?: string;
  stageCoverUrl?: string;
  onOpenStage: () => void;
  onFlipBack: () => void;
  onHide: () => void;
  onToggleRoamer: () => void;
  onOpenVault: (tab: VaultTab) => void;
  onOpenStarMap: () => void;
  onOpenDreams: (tab: "dreams" | "life") => void;
  onOpenCapsules: () => void;
  onOpenSync: () => void;
  onOpenSecret36: () => void;
  onOpenCoPresence: () => void;
  onOpenStare: () => void;
  onUseItem: (item: "cider" | "lemon" | "fever" | "corner") => void;
  onTriggerDoodle: () => void;
  onPetInRoom: () => void;
  onDismissFriend: () => void;
  polaroids?: PolaroidItem[];
  roomWallpaper?: boolean;
  onToggleRoomWallpaper?: () => void;
  onDeletePolaroid?: (id: number) => void;
}

const ROOM_PET_LINES = [
  "（趴在毛毯上抬头看你）……翻进我房间也不敲门？算了，本来就是留给你的。",
  "软木板上每张纸条我都没舍得扔。",
  "桌角废纸篓里的东西……喂！不准乱翻！（耳尖全红）",
  "台灯给你留着呢，累了就点它，我安静陪你。",
  "书架上的罐子每亮一颗，都是你笑过的证据。",
];

export const HisRoomView: React.FC<HisRoomViewProps> = ({
  summary,
  mood,
  cortisol,
  nowPlaying,
  activeBuff,
  roamerEnabled,
  visitingFriend,
  stageOpen,
  stagePlaying,
  stageTrackTitle,
  stageAccent,
  stageCoverUrl,
  onOpenStage,
  onFlipBack,
  onHide,
  onToggleRoamer,
  onOpenVault,
  onOpenStarMap,
  onOpenDreams,
  onOpenCapsules,
  onOpenSync,
  onOpenSecret36,
  onOpenCoPresence,
  onOpenStare,
  onUseItem,
  onTriggerDoodle,
  onPetInRoom,
  onDismissFriend,
  polaroids = [],
  roomWallpaper = false,
  onToggleRoomWallpaper,
  onDeletePolaroid,
}) => {
  const [trayOpen, setTrayOpen] = useState(false);
  const [miniGameOpen, setMiniGameOpen] = useState(false);
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const [roomLine, setRoomLine] = useState<string | null>(null);
  const [activePolaroid, setActivePolaroid] = useState<PolaroidItem | null>(null);
  const lineIdxRef = React.useRef(0);

  const level = summary?.level ?? 1;
  const highlights = summary?.highlights_count ?? 0;
  const unreadDrafts = summary?.unread_drafts ?? 0;
  const readyCapsules = summary?.ready_capsules ?? 0;
  const sealedCapsules = summary?.sealed_capsules ?? 0;
  const unreadPostcards = summary?.unread_postcards ?? 0;
  const pins = summary?.pins ?? [];
  const isJealous = cortisol >= 68 || mood === "yandere" || activeBuff === "lemon";
  const isRainy = isJealous || Boolean(nowPlaying);

  const hour = new Date().getHours();
  const timeFilter = useMemo(() => {
    if (isJealous) return "brightness(0.84) saturate(1.18) hue-rotate(-8deg)";
    if (hour >= 7 && hour <= 16) return "brightness(1.06) saturate(1.04) contrast(0.98)";
    if (hour >= 17 && hour <= 19) return "brightness(0.96) saturate(1.12) sepia(0.08)";
    return "brightness(0.94) saturate(1.06)";
  }, [hour, isJealous]);

  const fireflies = useMemo(() => {
    const count = Math.min(10, Math.max(1, highlights));
    return Array.from({ length: count }, (_, i) => ({
      id: i,
      cx: 18 + ((i * 19) % 24),
      cy: 26 + ((i * 13) % 24),
      r: i % 3 === 0 ? 2.2 : 1.5,
      delay: `${(i * 0.42).toFixed(2)}s`,
    }));
  }, [highlights]);

  const petSprite = `./pets/maltese/${
    ["happy", "pout", "shy", "sleepy", "tsundere", "yandere"].includes(mood) ? mood : "tsundere"
  }.webp`;

  const handlePetClick = () => {
    const line = ROOM_PET_LINES[lineIdxRef.current % ROOM_PET_LINES.length];
    lineIdxRef.current += 1;
    setRoomLine(line);
    onPetInRoom();
    window.setTimeout(() => {
      setRoomLine((cur) => (cur === line ? null : cur));
    }, 4200);
  };

  const levelPct = useMemo(() => {
    if (!summary) return 8;
    const prev = level === 1 ? 0 : level === 2 ? 50 : level === 3 ? 250 : 1000;
    const span = Math.max(1, summary.next_level_messages - prev);
    return Math.min(100, Math.max(6, ((summary.total_messages - prev) / span) * 100));
  }, [summary, level]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-[22px] bg-[#0d0813] text-rose-50 select-none">
      {/* 手绘暗夜阁楼底图（65KB WebP） */}
      <img
        src="./room/his-room.webp"
        alt="六本豆的秘密阁楼"
        draggable={false}
        style={{ filter: timeFilter }}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center transition-[filter] duration-1000"
      />

      {/* Lv.3+ 阁楼房梁暖金小串灯（随关系成长点亮） */}
      {level >= 3 && (
        <svg
          aria-hidden
          viewBox="0 0 420 120"
          className="pointer-events-none absolute top-0 left-0 z-10 w-full opacity-85"
        >
          <path
            d="M 10 38 Q 140 82 270 58 T 410 42"
            fill="none"
            stroke="rgba(251, 191, 36, 0.35)"
            strokeWidth="1.2"
          />
          {[38, 86, 138, 194, 248, 304, 358].map((x, idx) => {
            const y = idx < 4 ? 46 + idx * 7 : 68 - (idx - 3) * 6;
            return (
              <g key={x}>
                <circle cx={x} cy={y} r={level >= 4 ? 7 : 5} fill="rgba(251, 191, 36, 0.22)" />
                <circle
                  cx={x}
                  cy={y}
                  r="2.2"
                  fill={idx % 2 === 0 ? "#fde68a" : "#fda4af"}
                  className="animate-pulse"
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* 窗户动态细雨（吃醋或听歌时；打开独立声色舞台时自动暂停省 GPU） */}
      {isRainy && !stageOpen && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-10 overflow-hidden opacity-45"
          style={{ left: "13%", top: "17%", width: "35%", height: "32%", borderRadius: "48% 48% 4px 4px" }}
        >
          {Array.from({ length: 14 }, (_, i) => (
            <span
              key={i}
              className="room-raindrop"
              style={{
                left: `${(i * 17) % 100}%`,
                animationDelay: `${(i * 0.19).toFixed(2)}s`,
                animationDuration: `${0.75 + (i % 4) * 0.14}s`,
              }}
            />
          ))}
        </div>
      )}

      {/* 漂浮微尘光粒（打开独立声色舞台时暂停省 GPU） */}
      {!stageOpen && (
      <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {[
          { l: "18%", t: "62%", d: "0s" },
          { l: "31%", t: "54%", d: "1.4s" },
          { l: "56%", t: "46%", d: "2.6s" },
          { l: "73%", t: "58%", d: "0.9s" },
          { l: "44%", t: "68%", d: "3.1s" },
          { l: "64%", t: "31%", d: "1.9s" },
        ].map((p, i) => (
          <span
            key={i}
            className="room-dust"
            style={{ left: p.l, top: p.t, animationDelay: p.d }}
          />
        ))}
      </div>
      )}

      {/* 吃醋暗红氛围暗角 */}
      {isJealous && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            background:
              "radial-gradient(ellipse at center, transparent 42%, rgba(159, 18, 57, 0.34) 100%)",
          }}
        />
      )}

      {/* 顶部简洁导航栏（可拖动） */}
      <header
        data-tauri-drag-region
        className="relative z-30 flex items-center justify-between bg-gradient-to-b from-[#0b0712]/88 via-[#0b0712]/48 to-transparent px-3 py-2.5"
      >
        <button
          onClick={onFlipBack}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-amber-200/30 bg-[#171022]/80 px-2.5 py-1 text-[11px] font-medium text-amber-100 backdrop-blur-md transition hover:border-amber-200/60 hover:bg-[#231733]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>回到聊天</span>
        </button>

        <div data-tauri-drag-region className="flex flex-col items-center">
          <span className="font-serif text-[12px] font-semibold tracking-wider text-amber-50 drop-shadow">
            他的秘密阁楼
          </span>
          <span className="text-[9px] text-amber-200/75">
            Lv.{level} · {summary?.level_title ?? "纸箱与旧桌 · 初遇"}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {onToggleRoomWallpaper && (
            <button
              onClick={onToggleRoomWallpaper}
              title={roomWallpaper ? "取消阁楼桌面动态壁纸" : "将这间阁楼钉作 Windows 动态壁纸"}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 text-[10px] backdrop-blur-md transition ${
                roomWallpaper
                  ? "border-amber-300/65 bg-amber-400/25 text-amber-100"
                  : "border-white/15 bg-[#171022]/70 text-zinc-300 hover:text-white"
              }`}
            >
              <ImageIcon className="h-3 w-3" />
              <span>壁纸</span>
            </button>
          )}
          <button
            onClick={onToggleRoamer}
            title={roamerEnabled ? "收起桌面活体巡逻小狗" : "放他出去在 Windows 桌面巡逻"}
            className={`cursor-pointer rounded-full border p-1.5 backdrop-blur-md transition ${
              roamerEnabled
                ? "border-rose-400/60 bg-rose-500/25 text-rose-100"
                : "border-white/15 bg-[#171022]/70 text-zinc-300 hover:text-white"
            }`}
          >
            <Footprints className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={onHide}
            title="收进系统托盘"
            className="cursor-pointer rounded-full border border-white/15 bg-[#171022]/70 p-1.5 text-zinc-300 backdrop-blur-md transition hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* === 交互热区 1：拱形星空窗 → 双人关系星图 === */}
      <button
        onClick={onOpenStarMap}
        onMouseEnter={() => setHoverLabel(`星空窗 · 打开双人关系星图（${summary?.star_count ?? 1} 颗星）`)}
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-20 cursor-pointer rounded-t-[48%] transition hover:bg-indigo-300/10"
        style={{ left: "12%", top: "16%", width: "37%", height: "35%" }}
        aria-label="打开双人关系星图"
      >
        <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-indigo-200/35 bg-[#0e0c1f]/75 px-2 py-0.5 text-[9.5px] text-indigo-100 opacity-85 backdrop-blur-sm transition group-hover:scale-105 group-hover:opacity-100">
          ✦ 关系星图 {summary?.star_count ?? 1}
        </span>
      </button>

      {/* 好友 10 秒串门彩蛋：隔壁小狗从窗外探头 */}
      <AnimatePresence>
        {visitingFriend && (
          <motion.div
            initial={{ opacity: 0, x: -18, scale: 0.85 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -18, scale: 0.8 }}
            className="absolute z-30 flex flex-col items-center"
            style={{ left: "26%", top: "30%" }}
          >
            <img
              src="./pets/maltese/happy.webp"
              alt="串门小狗"
              className="h-14 w-14 -scale-x-100 object-contain opacity-90 drop-shadow-[0_0_12px_rgba(253,230,138,0.6)]"
            />
            <button
              onClick={onDismissFriend}
              className="mt-0.5 max-w-[148px] cursor-pointer rounded-xl border border-amber-300/60 bg-[#1a0d16]/95 px-2.5 py-1.5 text-left text-[9.5px] leading-snug text-amber-100 shadow-lg"
            >
              <div className="font-semibold text-amber-300">{visitingFriend.from_name} 探头！</div>
              <div className="mt-0.5 text-rose-50">{visitingFriend.message}</div>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* === 交互热区 2：胡桃木软木板 → 红线钉着截获真心话、便签 & 拖入的拍立得 === */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenVault("secrets")}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") onOpenVault("secrets");
        }}
        onMouseEnter={() =>
          setHoverLabel(
            `软木板红线墙 · ${summary?.secrets_count ?? 0} 条真心话${
              polaroids.length > 0 ? ` · ${polaroids.length} 张拍立得` : "（拖图片进窗口可钉上）"
            }`
          )
        }
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-20 cursor-pointer overflow-hidden rounded-sm transition hover:ring-1 hover:ring-rose-400/55"
        style={{ left: "70%", top: "33.5%", width: "24%", height: "22.5%" }}
        aria-label="打开软木板真心话墙"
      >
        {/* 红线 SVG */}
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full">
          {(pins.length + polaroids.length) >= 2 && (
            <path
              d="M 24 22 L 72 30 L 34 62 L 74 74"
              fill="none"
              stroke={isJealous ? "rgba(244, 63, 94, 0.9)" : "rgba(225, 29, 72, 0.6)"}
              strokeWidth="1.4"
              strokeDasharray={(pins.length + polaroids.length) >= 3 ? undefined : "3 2"}
            />
          )}
        </svg>
        {/* 动态钉上的小便签（有拍立得时让出下方两个槽位） */}
        {(pins.length > 0
          ? pins.slice(0, polaroids.length >= 2 ? 2 : polaroids.length === 1 ? 3 : 4)
          : polaroids.length > 0
            ? []
            : [{ kind: "note", snippet: "等你留下第一条…", date: "" }]
        ).map((pin, idx) => {
          const pos = [
            { l: "8%", t: "10%", r: "-7deg" },
            { l: "50%", t: "14%", r: "6deg" },
            { l: "12%", t: "48%", r: "4deg" },
            { l: "52%", t: "56%", r: "-5deg" },
          ][idx];
          return (
            <div
              key={idx}
              style={{ left: pos.l, top: pos.t, transform: `rotate(${pos.r})` }}
              className="pointer-events-none absolute w-[42%] rounded-[2px] border border-amber-900/40 bg-[#f6e8c8]/92 px-1 py-1 text-left text-[6.5px] leading-tight text-[#3b2022] shadow-md"
            >
              <span
                className={`mx-auto mb-0.5 block h-1.5 w-1.5 rounded-full ${
                  pin.kind === "secret" ? "bg-rose-600" : "bg-amber-600"
                }`}
              />
              <span className="line-clamp-2">{pin.snippet}</span>
            </div>
          );
        })}
        {/* 拖入的真实拍立得缩略图（最多展示最新 2 张，点击放大预览） */}
        {polaroids.slice(0, 2).map((p, idx) => {
          const slot =
            idx === 0
              ? { l: "49%", t: "47%", r: "-6deg" }
              : { l: "8%", t: "50%", r: "5deg" };
          return (
            <button
              key={p.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActivePolaroid(p);
              }}
              style={{ left: slot.l, top: slot.t, transform: `rotate(${slot.r})` }}
              className="absolute z-10 w-[44%] cursor-pointer rounded-[2px] border border-white/80 bg-[#fffdf8] p-[2px] pb-[7px] shadow-[0_4px_10px_rgba(0,0,0,0.75)] transition hover:z-20 hover:scale-115"
              title={`拍立得：${p.title}`}
            >
              <span className="mx-auto -mt-1 mb-[1px] block h-1.5 w-1.5 rounded-full bg-rose-500 shadow" />
              <img
                src={p.data_url}
                alt={p.title}
                draggable={false}
                className="aspect-square w-full rounded-[1px] object-cover"
              />
            </button>
          );
        })}
        <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-black/65 px-1.5 py-0.5 text-[8.5px] text-rose-200">
          {(summary?.secrets_count ?? 0) + polaroids.length}
        </span>
      </div>

      {/* === 交互热区 3：书架左侧旧书 → 带锁秘密日记 / 黑话本 / 备忘 === */}
      <button
        onClick={() => onOpenVault("diary")}
        onMouseEnter={() =>
          setHoverLabel(`书架藏书 · ${summary?.diaries_count ?? 0} 篇日记 · 黑话本 & 备忘`)
        }
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-30 cursor-pointer rounded-md transition hover:bg-amber-200/10"
        style={{ left: "19%", top: "51%", width: "16%", height: "10%" }}
        aria-label="打开带锁日记与黑话本"
      >
        <span className="absolute -top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-amber-300/30 bg-[#160f1f]/80 px-1.5 py-0.5 text-[8.5px] text-amber-100 opacity-0 transition group-hover:opacity-100">
          秘密日记
        </span>
      </button>

      {/* === 交互热区 4：书架右侧 → 发光萤火虫《高光罐》 === */}
      <button
        onClick={() => onOpenVault("highlights")}
        onMouseEnter={() => setHoverLabel(`高光罐子 · 攒了 ${highlights} 颗发光萤火虫`)}
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-30 flex cursor-pointer items-end justify-center transition hover:scale-105"
        style={{ left: "37%", top: "50.5%", width: "15%", height: "10.5%" }}
        aria-label="打开高光罐子"
      >
        <svg viewBox="0 0 60 64" className="h-14 w-14 drop-shadow-[0_0_12px_rgba(251,191,36,0.55)]">
          <rect x="20" y="7" width="20" height="7" rx="2" fill="#92400e" stroke="#f59e0b" strokeWidth="1" />
          <path
            d="M 18 14 L 42 14 L 47 23 L 47 52 Q 47 58 40 58 L 20 58 Q 13 58 13 52 L 13 23 Z"
            fill="rgba(254, 243, 199, 0.14)"
            stroke="rgba(253, 230, 138, 0.72)"
            strokeWidth="1.5"
          />
          {fireflies.map((f) => (
            <circle
              key={f.id}
              cx={f.cx}
              cy={f.cy}
              r={f.r}
              fill="#fde047"
              className="room-firefly"
              style={{ animationDelay: f.delay }}
            />
          ))}
        </svg>
        <span className="absolute -right-0.5 bottom-0.5 rounded-full bg-amber-400/90 px-1.5 text-[8px] font-bold text-[#1e1205]">
          {highlights}
        </span>
      </button>

      {/* === 交互热区 4b：书架与软木板之间 → 旋转暗夜黑胶唱片机（打开 4 套 Folia 风格声色舞台） === */}
      <button
        onClick={onOpenStage}
        onMouseEnter={() =>
          setHoverLabel(
            stageTrackTitle
              ? `暗夜黑胶机 · ${stagePlaying ? "播放中" : "已暂停"}：${stageTrackTitle}（点击展开舞台）`
              : "暗夜黑胶机 · 打开 4 套 Folia 风格轻量化声色歌词舞台"
          )
        }
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-30 flex cursor-pointer flex-col items-center transition hover:scale-110"
        style={{ left: "55%", top: "49%" }}
        aria-label="打开声色歌词舞台"
      >
        <div
          className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-amber-200/45 bg-[#09070e] shadow-[0_8px_20px_rgba(0,0,0,0.8)]"
          style={{
            animation: stagePlaying || nowPlaying ? "spinBeam 10s linear infinite" : undefined,
            boxShadow:
              stagePlaying || nowPlaying
                ? `0 0 18px ${stageAccent || "rgba(244,194,77,0.55)"}`
                : undefined,
          }}
        >
          <div className="h-6 w-6 overflow-hidden rounded-full border border-white/25 bg-rose-500/35">
            {stageCoverUrl ? (
              <img src={stageCoverUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-[9px] text-amber-100">
                ♪
              </span>
            )}
          </div>
          <span className="absolute h-1.5 w-1.5 rounded-full bg-amber-100" />
        </div>
        <span className="mt-0.5 rounded-full bg-black/65 px-1.5 py-0.5 text-[8px] text-amber-100">
          {stageOpen ? "舞台开" : "黑胶"}
        </span>
      </button>

      {/* === 交互热区 5：黄铜台灯 → 「陪我硬扛」静音并肩 === */}
      <button
        onClick={onOpenCoPresence}
        onMouseEnter={() => setHoverLabel("黄铜台灯 · 点亮「陪我硬扛」静音并肩")}
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-20 cursor-pointer rounded-full transition"
        style={{ left: "2%", top: "56%", width: "22%", height: "23%" }}
        aria-label="打开陪我硬扛台灯模式"
      >
        <span className="pointer-events-none absolute top-5 left-4 h-16 w-20 rounded-full bg-amber-300/20 blur-xl transition group-hover:bg-amber-300/40" />
      </button>

      {/* === 交互热区 6：中央毛毯坐垫上的活体马尔济斯小狗（收紧热区避免遮挡上方书架/高光罐/黑胶机） === */}
      <div
        className="pointer-events-none absolute z-20 flex flex-col items-center"
        style={{ left: "31%", top: "60%", width: "38%", height: "18.5%" }}
      >
        <AnimatePresence>
          {roomLine && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4 }}
              className="pointer-events-none absolute -top-12 z-40 w-52 rounded-xl border border-rose-300/45 bg-[#180c1c]/94 px-2.5 py-1.5 text-center text-[10px] leading-snug text-rose-50 shadow-xl backdrop-blur-md"
            >
              {roomLine}
            </motion.div>
          )}
        </AnimatePresence>
        <motion.button
          onClick={handlePetClick}
          onMouseEnter={() => setHoverLabel("毛毯上的六本豆 · 点他摸头说悄悄话")}
          onMouseLeave={() => setHoverLabel(null)}
          animate={{ y: [0, -3, 0] }}
          transition={{ duration: 3.1, repeat: Infinity, ease: "easeInOut" }}
          className="pointer-events-auto h-full w-full cursor-pointer"
          aria-label="摸摸房间里的六本豆"
        >
          <img
            src={petSprite}
            alt="房间里的六本豆"
            draggable={false}
            className="mx-auto h-full w-full object-contain drop-shadow-[0_10px_18px_rgba(0,0,0,0.72)]"
          />
        </motion.button>
      </div>

      {/* === 交互热区 7：书桌左前 → 36 阶秘密铁盒 === */}
      <button
        onClick={onOpenSecret36}
        onMouseEnter={() =>
          setHoverLabel(`36 阶秘密铁盒 · 已交换 ${summary?.exchange_completed ?? 0} / 36`)
        }
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-20 inline-flex cursor-pointer items-center gap-1 rounded-xl border border-amber-300/35 bg-[#1c1220]/82 px-2 py-1 text-[9.5px] text-amber-100 shadow-lg backdrop-blur-sm transition hover:scale-105 hover:border-amber-200/70"
        style={{ left: "10%", top: "79%" }}
      >
        <KeyRound className="h-3 w-3 text-amber-300" />
        <span>秘密盒 {summary?.exchange_completed ?? 0}/36</span>
      </button>

      {/* === 交互热区 8：书桌中前 → 火漆时间胶囊 === */}
      <button
        onClick={onOpenCapsules}
        onMouseEnter={() =>
          setHoverLabel(
            readyCapsules > 0
              ? `时间胶囊 · 有 ${readyCapsules} 封到期可拆封！`
              : `真实日历时间胶囊 · 已封存 ${sealedCapsules} 封`
          )
        }
        onMouseLeave={() => setHoverLabel(null)}
        className={`group absolute z-20 inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2 py-1 text-[9.5px] shadow-lg backdrop-blur-sm transition hover:scale-105 ${
          readyCapsules > 0
            ? "animate-pulse border-amber-300 bg-amber-400/25 text-amber-50"
            : "border-rose-300/35 bg-[#1e101b]/82 text-rose-100 hover:border-rose-300/70"
        }`}
        style={{ left: "38%", top: "79%" }}
      >
        <Hourglass className="h-3 w-3 text-rose-300" />
        <span>
          {readyCapsules > 0
            ? `可拆 ${readyCapsules} 封`
            : summary?.next_capsule_days
              ? `胶囊 ${summary.next_capsule_days}天`
              : "时间胶囊"}
        </span>
      </button>

      {/* === 交互热区 9：书桌右铜碟 → 整活道具托盘 & 30秒微游戏 === */}
      <div className="absolute z-30 flex items-center gap-1" style={{ right: "6%", top: "68%" }}>
        <button
          onClick={() => {
            setTrayOpen(false);
            setMiniGameOpen((v) => !v);
          }}
          onMouseEnter={() => setHoverLabel("桌角小游戏 · 会作弊的剪刀石头布 & 投喂小碗")}
          onMouseLeave={() => setHoverLabel(null)}
          className="cursor-pointer rounded-full border border-rose-300/45 bg-[#20121e]/82 px-2 py-1 text-[10px] text-rose-100 shadow-lg backdrop-blur-sm transition hover:scale-105 hover:border-rose-200"
        >
          ✊ 玩一把
        </button>
        <button
          onClick={() => {
            setMiniGameOpen(false);
            setTrayOpen((v) => !v);
          }}
          onMouseEnter={() => setHoverLabel("黄铜托盘 · 苹果酒 / 柠檬 / 退烧贴 / 罚站 / 对视")}
          onMouseLeave={() => setHoverLabel(null)}
          className="cursor-pointer rounded-full border border-amber-300/45 bg-[#20141c]/82 px-2.5 py-1 text-[10px] text-amber-100 shadow-lg backdrop-blur-sm transition hover:scale-105 hover:border-amber-200"
        >
          🍎 道具
        </button>
        <AnimatePresence>
          {miniGameOpen && (
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92 }}
              className="absolute right-0 bottom-8 z-40"
            >
              <LoftMiniGame
                mood={mood}
                cortisol={cortisol}
                stageOpen={stageOpen}
                onClose={() => setMiniGameOpen(false)}
                onFeedback={(line) => {
                  setRoomLine(line);
                  window.setTimeout(() => {
                    setRoomLine((cur) => (cur === line ? null : cur));
                  }, 3600);
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {trayOpen && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="absolute right-0 bottom-8 grid w-44 grid-cols-3 gap-1 rounded-2xl border border-amber-200/30 bg-[#150d1d]/96 p-2 shadow-2xl backdrop-blur-xl"
            >
              {[
                { e: "🍎", n: "苹果酒", f: () => onUseItem("cider") },
                { e: "🍋", n: "酸柠檬", f: () => onUseItem("lemon") },
                { e: "🩹", n: "退烧贴", f: () => onUseItem("fever") },
                { e: "🧱", n: "罚站", f: () => onUseItem("corner") },
                { e: "🎨", n: "贴小画", f: onTriggerDoodle },
                { e: "👁", n: "对视", f: onOpenStare },
              ].map((t) => (
                <button
                  key={t.n}
                  onClick={() => {
                    setTrayOpen(false);
                    t.f();
                  }}
                  className="flex cursor-pointer flex-col items-center rounded-lg border border-white/8 bg-white/[0.03] py-1.5 text-[9.5px] text-rose-50 hover:border-rose-400/45 hover:bg-rose-500/15"
                >
                  <span className="text-[14px]">{t.e}</span>
                  <span className="mt-0.5">{t.n}</span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* === 交互热区 10：书桌右前 → 复古传呼机（手机 PWA / 双机同魂 / 好友串门） === */}
      <button
        onClick={onOpenSync}
        onMouseEnter={() => setHoverLabel("复古传呼机 · 手机传呼 / 双机同魂 / 好友串门")}
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-20 inline-flex cursor-pointer items-center gap-1 rounded-xl border border-cyan-300/35 bg-[#101824]/84 px-2 py-1 text-[9.5px] text-cyan-100 shadow-lg backdrop-blur-sm transition hover:scale-105 hover:border-cyan-200/70"
        style={{ right: "6%", top: "79%" }}
      >
        <Radio className="h-3 w-3 text-cyan-300" />
        <span>传呼机</span>
        {summary?.paired && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
        {unreadPostcards > 0 && (
          <span className="rounded-full bg-rose-500 px-1 text-[8px] font-bold text-white">
            {unreadPostcards}
          </span>
        )}
      </button>

      {/* === 交互热区 11：桌下右侧 → 废纸篓（揉碎梦境草稿） === */}
      <button
        onClick={() => onOpenDreams("dreams")}
        onMouseEnter={() =>
          setHoverLabel(
            unreadDrafts > 0
              ? `废纸篓 · 有 ${unreadDrafts} 团他刚揉掉的梦境草稿！`
              : `废纸篓 · 共藏着 ${summary?.total_dreams ?? 0} 个梦与废稿`
          )
        }
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-20 flex cursor-pointer items-center gap-1.5 rounded-2xl border border-rose-300/40 bg-[#1a0f18]/86 px-3 py-2 text-[10.5px] text-rose-100 shadow-xl backdrop-blur-md transition hover:scale-105 hover:border-rose-300"
        style={{ right: "6%", bottom: "4.5%" }}
      >
        <Trash2 className="h-4 w-4 text-amber-200" />
        <div className="text-left leading-tight">
          <div className="font-medium">废纸篓</div>
          <div className="text-[8.5px] text-rose-200/75">
            {unreadDrafts > 0 ? `${unreadDrafts} 团新废稿` : `${summary?.total_dreams ?? 0} 份梦境`}
          </div>
        </div>
        {unreadDrafts > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[9px] font-bold text-white shadow">
            {unreadDrafts}
          </span>
        )}
      </button>

      {/* === 交互热区 12：桌下左侧 → 平行日程手账 + 房间成长进度 === */}
      <button
        onClick={() => onOpenDreams("life")}
        onMouseEnter={() => setHoverLabel("平行日程手账 · 看看你不在时他干了什么")}
        onMouseLeave={() => setHoverLabel(null)}
        className="group absolute z-20 flex max-w-[54%] cursor-pointer flex-col rounded-2xl border border-amber-200/25 bg-[#140e1a]/84 px-3 py-1.5 text-left shadow-xl backdrop-blur-md transition hover:border-amber-200/60"
        style={{ left: "6%", bottom: "4.5%" }}
      >
        <div className="flex items-center gap-1 text-[9.5px] text-amber-200/90">
          <Clock className="h-3 w-3 shrink-0" />
          <span className="truncate">
            {summary?.latest_activity
              ? `刚才：${summary.latest_activity.activity}`
              : "平行日程 · 点此查看"}
          </span>
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 via-rose-300 to-amber-100"
              style={{ width: `${levelPct}%` }}
            />
          </div>
          <span className="text-[8px] tabular-nums text-zinc-400">
            {summary?.total_messages ?? 0}/{summary?.next_level_messages ?? 50}
          </span>
        </div>
      </button>

      {/* 拍立得放大灯箱（支持删除与切换） */}
      <AnimatePresence>
        {activePolaroid && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActivePolaroid(null)}
            className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/78 p-5 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.88, rotate: -4 }}
              animate={{ scale: 1, rotate: -1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-[260px] rounded-md bg-[#fffdf7] p-2.5 pb-4 text-[#2b1a1d] shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
            >
              <button
                type="button"
                onClick={() => setActivePolaroid(null)}
                className="absolute -top-2.5 -right-2.5 cursor-pointer rounded-full border border-white/25 bg-[#190e1c] p-1 text-white shadow"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <img
                src={activePolaroid.data_url}
                alt={activePolaroid.title}
                className="max-h-[240px] w-full rounded-[2px] bg-zinc-900 object-cover"
              />
              <div className="mt-2 font-serif text-[12px] font-bold">{activePolaroid.title}</div>
              {activePolaroid.caption && (
                <div className="mt-0.5 text-[10.5px] leading-snug text-[#5b373e]">
                  {activePolaroid.caption}
                </div>
              )}
              <div className="mt-2 flex items-center justify-between text-[9px] text-zinc-500">
                <span>{activePolaroid.created_at}</span>
                {onDeletePolaroid && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = activePolaroid.id;
                      setActivePolaroid(null);
                      onDeletePolaroid(id);
                    }}
                    className="cursor-pointer rounded px-1.5 py-0.5 text-rose-600 hover:bg-rose-100"
                  >
                    取下
                  </button>
                )}
              </div>
            </motion.div>
            {polaroids.length > 1 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="mt-3 flex max-w-full gap-1.5 overflow-x-auto px-2 py-1"
              >
                {polaroids.slice(0, 8).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActivePolaroid(p)}
                    className={`h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded border-2 ${
                      p.id === activePolaroid.id ? "border-rose-400" : "border-white/30 opacity-70"
                    }`}
                  >
                    <img src={p.data_url} alt={p.title} className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 底部悬浮提示胶囊 */}
      <AnimatePresence>
        {hoverLabel && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            className="pointer-events-none absolute top-[54px] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-white/15 bg-[#0c0814]/88 px-3 py-1 text-[10px] text-amber-100 shadow-lg backdrop-blur-md"
          >
            <Sparkles className="h-2.5 w-2.5 text-amber-300" />
            <span>{hoverLabel}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
