import React, { useEffect, useMemo, useState } from "react";
import { useTauriEvents } from "../lib/useTauriEvents";

interface WallpaperSnapshot {
  mood: string;
  cortisol: number;
  now_playing: string | null;
  low_ram: boolean;
  quality: string;
  level: number;
  active_buff: string | null;
  intimacy?: number;
  affinity?: number;
}

interface PendantMeta {
  id: string;
  label: string;
  minAffinity: number;
  color: string;
  path: string;
}

const SHELF_PENDANTS: PendantMeta[] = [
  {
    id: "bell",
    label: "铜铃",
    minAffinity: 15,
    color: "#fbbf24",
    path: "M12 4a6 6 0 0 0-6 6v3l-2 2v1h16v-1l-2-2v-3a6 6 0 0 0-6-6zm0 16a2.5 2.5 0 0 0 2.4-2h-4.8A2.5 2.5 0 0 0 12 20z",
  },
  {
    id: "heart_lock",
    label: "红丝带心锁",
    minAffinity: 35,
    color: "#fb7185",
    path: "M12 21s-7-4.4-7-9.6A4 4 0 0 1 12 8.8a4 4 0 0 1 7 2.6C19 16.6 12 21 12 21z",
  },
  {
    id: "crescent",
    label: "月牙牌",
    minAffinity: 60,
    color: "#fde68a",
    path: "M15.5 3.5a8.5 8.5 0 1 0 5 15.2A7 7 0 0 1 15.5 3.5z",
  },
];

const isTauri = Boolean(typeof window !== "undefined" && (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

/**
 * 极轻暗夜阁楼动态壁纸（专为 RTX 3050 + 8GB RAM 设计）
 * - 9:16 手绘阁楼居中羽化展示 + 柔焦暗夜氛围延展（宽屏 16:9/21:9 零裁切变形）
 * - eco/低内存档零粒子，页面被遮挡/隐藏时自动暂停 CSS 动画
 */
const RoomWallpaperView: React.FC = () => {
  const [snap, setSnap] = useState<WallpaperSnapshot>({
    mood: "tsundere",
    cortisol: 25,
    now_playing: null,
    low_ram: true,
    quality: "eco",
    level: 1,
    active_buff: null,
  });
  const [hidden, setHidden] = useState(false);
  const [hour, setHour] = useState(() => new Date().getHours());

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    const clock = window.setInterval(() => setHour(new Date().getHours()), 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.clearInterval(clock);
    };
  }, []);

  useTauriEvents(
    {
      "stage-mood-sync": (ev) => {
        const p = ev.payload as {
          mood?: string;
          cortisol?: number;
          active_buff?: string | null;
          intimacy?: number;
          affinity?: number;
        };
        setSnap((prev) => ({
          ...prev,
          mood: p.mood || prev.mood,
          cortisol: typeof p.cortisol === "number" ? p.cortisol : prev.cortisol,
          active_buff: "active_buff" in p ? (p.active_buff ?? null) : prev.active_buff,
          intimacy: typeof p.intimacy === "number" ? p.intimacy : prev.intimacy,
          affinity: typeof p.affinity === "number" ? p.affinity : prev.affinity,
        }));
      },
      "buff-expired": () => {
        setSnap((prev) => ({ ...prev, active_buff: null }));
      },
      "media-update": (ev) => {
        const p = ev.payload as { track: string | null };
        setSnap((prev) => ({ ...prev, now_playing: p.track }));
      },
      "stage-track-sync": (ev) => {
        const p = ev.payload as { title: string; playing: boolean };
        setSnap((prev) => ({
          ...prev,
          now_playing: p.playing ? p.title || prev.now_playing : null,
        }));
      },
      "stage-closed": () => {
        void import("@tauri-apps/api/core")
          .then(({ invoke }) => invoke<WallpaperSnapshot>("get_wallpaper_snapshot"))
          .then((s) =>
            setSnap((prev) => ({
              ...s,
              intimacy: typeof s.intimacy === "number" ? s.intimacy : prev.intimacy,
              affinity: typeof s.affinity === "number" ? s.affinity : prev.affinity,
            }))
          )
          .catch(() => {});
      },
      "desktop-settings-updated": (ev) => {
        const p = ev.payload as { wallpaper_quality?: string };
        if (p?.wallpaper_quality) {
          setSnap((prev) => ({ ...prev, quality: p.wallpaper_quality! }));
        }
      },
      "room-updated": () => {
        void import("@tauri-apps/api/core")
          .then(async ({ invoke }) => {
            const [snapRes, statusRes] = await Promise.allSettled([
              invoke<WallpaperSnapshot>("get_wallpaper_snapshot"),
              invoke<{ hormones?: { intimacy?: number } }>("get_status"),
            ]);
            setSnap((prev) => {
              const nextSnap = snapRes.status === "fulfilled" ? snapRes.value : prev;
              const statusIntimacy =
                statusRes.status === "fulfilled" &&
                typeof statusRes.value?.hormones?.intimacy === "number"
                  ? statusRes.value.hormones.intimacy
                  : undefined;
              return {
                ...nextSnap,
                intimacy:
                  statusIntimacy ??
                  (typeof nextSnap.intimacy === "number" ? nextSnap.intimacy : prev.intimacy),
                affinity:
                  typeof nextSnap.affinity === "number" ? nextSnap.affinity : prev.affinity,
              };
            });
          })
          .catch(() => {});
      },
    },
    isTauri
  );

  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    const init = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const [snapRes, statusRes] = await Promise.allSettled([
          invoke<WallpaperSnapshot>("get_wallpaper_snapshot"),
          invoke<{ hormones?: { intimacy?: number } }>("get_status"),
        ]);
        if (cancelled) return;
        const statusIntimacy =
          statusRes.status === "fulfilled" &&
          typeof statusRes.value?.hormones?.intimacy === "number"
            ? statusRes.value.hormones.intimacy
            : undefined;
        setSnap((prev) => {
          const nextSnap = snapRes.status === "fulfilled" ? snapRes.value : prev;
          return {
            ...nextSnap,
            intimacy:
              statusIntimacy ??
              (typeof nextSnap.intimacy === "number" ? nextSnap.intimacy : prev.intimacy),
            affinity:
              typeof nextSnap.affinity === "number" ? nextSnap.affinity : prev.affinity,
          };
        });
      } catch {
        // ignore
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const isJealous = snap.cortisol >= 68 || snap.mood === "yandere" || snap.active_buff === "lemon";
  const isLateNight = hour >= 22 || hour < 6;
  const eco = snap.low_ram || snap.quality === "eco";
  const showFrost = !eco && (isLateNight || isJealous);
  const currentAffinity = snap.intimacy ?? snap.affinity ?? snap.level * 12;
  const unlockedPendants = useMemo(
    () => SHELF_PENDANTS.filter((p) => currentAffinity >= p.minAffinity),
    [currentAffinity]
  );
  const timeFilter = useMemo(() => {
    if (isJealous) return "brightness(0.78) saturate(1.16) hue-rotate(-8deg)";
    if (hour >= 7 && hour <= 16) return "brightness(1.04) saturate(1.02)";
    if (hour >= 17 && hour <= 19) return "brightness(0.92) saturate(1.1) sepia(0.08)";
    return "brightness(0.86) saturate(1.04)";
  }, [hour, isJealous]);

  const safeMood = ["happy", "pout", "shy", "sleepy", "tsundere", "yandere"].includes(snap.mood)
    ? snap.mood
    : "tsundere";

  return (
    <div className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-[#09060e] select-none">
      {/* 宽屏柔焦延展背景 */}
      <img
        src="./room/his-room.webp"
        alt=""
        draggable={false}
        style={{ filter: `${timeFilter} blur(34px) brightness(0.42)` }}
        className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover"
      />

      {/* 居中清晰手绘阁楼（左右温柔羽化融入暗夜） */}
      <div
        className="relative h-full max-w-[100vw]"
        style={{
          aspectRatio: "9 / 16",
          WebkitMaskImage:
            "linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%)",
          maskImage:
            "linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%)",
        }}
      >
        <img
          src="./room/his-room.webp"
          alt="六本豆的秘密阁楼"
          draggable={false}
          style={{ filter: timeFilter }}
          className="h-full w-full object-cover transition-[filter] duration-1000"
        />

        {/* Lv.3+ 暖金小串灯 */}
        {snap.level >= 3 && (
          <svg
            aria-hidden
            viewBox="0 0 420 120"
            className="pointer-events-none absolute top-0 left-0 w-full opacity-80"
          >
            <path
              d="M 10 38 Q 140 82 270 58 T 410 42"
              fill="none"
              stroke="rgba(251, 191, 36, 0.35)"
              strokeWidth="1.2"
            />
            {[38, 108, 180, 250, 320, 380].map((x, idx) => {
              const y = idx < 3 ? 46 + idx * 8 : 66 - (idx - 2) * 7;
              return (
                <circle
                  key={x}
                  cx={x}
                  cy={y}
                  r="2.4"
                  fill={idx % 2 === 0 ? "#fde68a" : "#fda4af"}
                />
              );
            })}
          </svg>
        )}

        {/* 温和呼吸的小狗剪影 */}
        <img
          src={`./pets/maltese/${safeMood}.webp`}
          alt="六本豆"
          draggable={false}
          style={{
            left: "50%",
            bottom: "15%",
            transform: "translateX(-50%)",
            animation: hidden ? "none" : "petBreathe 3.2s ease-in-out infinite",
          }}
          className="pointer-events-none absolute w-[34%] object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.75)]"
        />
      </div>

      {/* 非低内存档才渲染少量柔和飘尘 */}
      {!eco && !hidden && (
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden opacity-55">
          {[
            { l: "22%", t: "35%", d: "0s" },
            { l: "48%", t: "24%", d: "1.6s" },
            { l: "68%", t: "58%", d: "2.4s" },
            { l: "78%", t: "32%", d: "0.9s" },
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
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse at center, transparent 48%, rgba(159, 18, 57, 0.32) 100%)",
          }}
        />
      )}

      {/* 静态边缘微霜渐变层（非 eco 档且深夜/吃醋时开启，纯 CSS 零交互） */}
      {showFrost && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background: isJealous
              ? "radial-gradient(ellipse at center, transparent 62%, rgba(251, 113, 133, 0.14) 88%, rgba(226, 232, 240, 0.18) 100%)"
              : "radial-gradient(ellipse at center, transparent 64%, rgba(226, 232, 240, 0.13) 90%, rgba(186, 230, 253, 0.19) 100%)",
          }}
        />
      )}

      {/* 阁楼搁板角落：已解锁项圈挂件单路径 SVG 剪影陈列 */}
      {unlockedPendants.length > 0 && (
        <div
          aria-hidden
          className="pointer-events-none absolute top-6 right-7 flex items-center gap-2 rounded-full border border-amber-200/15 bg-[#120b1b]/55 px-2.5 py-1.5 backdrop-blur-sm"
        >
          {unlockedPendants.map((pendant) => (
            <svg
              key={pendant.id}
              viewBox="0 0 24 24"
              className="h-4 w-4 opacity-90"
              aria-label={pendant.label}
            >
              <path d={pendant.path} fill={pendant.color} />
            </svg>
          ))}
        </div>
      )}

      {/* 听歌时右下角极简旋转黑胶提示 */}
      {snap.now_playing && (
        <div className="pointer-events-none absolute right-6 bottom-12 flex items-center gap-2.5 rounded-full border border-amber-200/25 bg-[#120b1b]/70 px-3 py-1.5 text-[12px] text-amber-100/90 backdrop-blur-md">
          <span
            style={{ animation: hidden ? "none" : "spinBeam 9s linear infinite" }}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-amber-200/50 bg-[#07050b] text-[10px]"
          >
            ♪
          </span>
          <span className="max-w-[260px] truncate">{snap.now_playing.split(" · ")[0]}</span>
        </div>
      )}
    </div>
  );
};

export default RoomWallpaperView;
