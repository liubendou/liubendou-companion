/**
 * 活体阁楼独立微游戏组件（零 Token、不唤醒 4B、零 ctx.shadowBlur）
 * 1. 会作弊的剪刀石头布：高皮质醇 / yandere / tsundere 时概率触发 200ms 破绽闪烁窗
 * 2. 桌角投喂零食小碗：3 种轻量零食真实联动后端激素与活动记录
 */
import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Cookie, Hand, Sparkles, X } from "lucide-react";
import type { MoodKey } from "../pet/types";
import { PetSoundEngine } from "../pet/soundFx";

interface LoftMiniGameProps {
  mood: MoodKey;
  cortisol: number;
  stageOpen?: boolean;
  onClose?: () => void;
  onFeedback?: (line: string) => void;
}

type RpsMove = "rock" | "scissors" | "paper";
type SnackId = "strawberry" | "milk" | "cheese";

const MOVE_META: Record<RpsMove, { label: string; emoji: string }> = {
  rock: { label: "石头", emoji: "✊" },
  scissors: { label: "剪刀", emoji: "✌️" },
  paper: { label: "布", emoji: "🖐️" },
};

const SNACK_META: Array<{ id: SnackId; label: string; emoji: string; reply: string }> = [
  {
    id: "strawberry",
    label: "草莓干",
    emoji: "🍓",
    reply: "（耳朵一抖）酸酸甜甜的……算你记得我爱吃这个。",
  },
  {
    id: "milk",
    label: "热牛奶",
    emoji: "🥛",
    reply: "（小口舔完蹭你指尖）温的……喝完陪我再待一会儿。",
  },
  {
    id: "cheese",
    label: "芝士饼干",
    emoji: "🧀",
    reply: "（咔嚓咔嚓）喂，掉在毛毯上的碎屑不准怪到我头上！",
  },
];

function winningMoveAgainst(player: RpsMove): RpsMove {
  if (player === "rock") return "paper";
  if (player === "scissors") return "rock";
  return "scissors";
}

function judgeRps(player: RpsMove, pet: RpsMove): "win" | "lose" | "draw" {
  if (player === pet) return "draw";
  if (winningMoveAgainst(pet) === player) return "win";
  return "lose";
}

function safeInvoke(cmd: string, args: Record<string, unknown>): void {
  if (typeof window === "undefined") return;
  try {
    void invoke(cmd, args).catch(() => {
      // 后端命令未接线或离线时静默降级
    });
  } catch {
    // ignore
  }
}

export const LoftMiniGame: React.FC<LoftMiniGameProps> = ({
  mood,
  cortisol,
  stageOpen = false,
  onClose,
  onFeedback,
}) => {
  const [tab, setTab] = useState<"rps" | "snack">("rps");
  const [phase, setPhase] = useState<"idle" | "countdown" | "cheat_window" | "done">("idle");
  const [playerMove, setPlayerMove] = useState<RpsMove | null>(null);
  const [petMove, setPetMove] = useState<RpsMove | null>(null);
  const [resultText, setResultText] = useState<string>("选一招，试试抓他作弊！");
  const [fedSnack, setFedSnack] = useState<SnackId | null>(null);
  const [wins, setWins] = useState(0);
  const [caughtCount, setCaughtCount] = useState(0);

  const timersRef = useRef<number[]>([]);
  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  useEffect(() => {
    if (stageOpen) {
      clearTimers();
      if (phase === "countdown" || phase === "cheat_window") {
        setPhase("idle");
      }
    }
  }, [stageOpen, phase]);

  const emitLine = (line: string) => {
    setResultText(line);
    onFeedback?.(line);
  };

  const settleNormalRound = (pMove: RpsMove, botMove: RpsMove, cheated: boolean) => {
    setPetMove(botMove);
    setPhase("done");
    const outcome = judgeRps(pMove, botMove);
    if (outcome === "win") {
      setWins((w) => w + 1);
      PetSoundEngine.shared().playChimeHappy(0.12);
      emitLine("（耳尖瞬间爆红）……哼，这局算我让你！");
      safeInvoke("record_loft_mini_game", { won: true, cheatCaught: false });
    } else if (outcome === "draw") {
      PetSoundEngine.shared().playSquishBoop(0);
      emitLine("平局！默契得让人有点不爽呢。");
      safeInvoke("record_loft_mini_game", { won: false, cheatCaught: false });
    } else {
      PetSoundEngine.shared().playPetPurr(-0.08);
      emitLine(
        cheated
          ? "哈哈我赢了！（偷偷藏起刚才换招的爪子）"
          : "我赢了，罚你今晚多陪我十分钟。",
      );
      safeInvoke("record_loft_mini_game", { won: false, cheatCaught: false });
    }
  };

  const handlePlayRps = (pMove: RpsMove) => {
    clearTimers();
    setPlayerMove(pMove);
    setPetMove(null);
    setPhase("countdown");
    setResultText("三、二、一……盯紧他的爪子！");
    PetSoundEngine.shared().playSquishBoop(0);

    const moves: RpsMove[] = ["rock", "scissors", "paper"];
    const initialBot = moves[Math.floor(Math.random() * moves.length)];
    const canCheat = cortisol >= 58 || mood === "yandere" || mood === "tsundere";
    const cheatChance = cortisol >= 70 || mood === "yandere" ? 0.65 : 0.45;
    const willCheat = canCheat && Math.random() < cheatChance;

    const t1 = window.setTimeout(() => {
      if (willCheat) {
        const swappedBot = winningMoveAgainst(pMove);
        setPetMove(initialBot);
        setPhase("cheat_window");
        setResultText("破绽！他爪子好像偷动了——");
        // 200ms 破绽闪烁窗
        const t2 = window.setTimeout(() => {
          settleNormalRound(pMove, swappedBot, true);
        }, 200);
        timersRef.current.push(t2);
      } else {
        settleNormalRound(pMove, initialBot, false);
      }
    }, 480);

    timersRef.current.push(t1);
  };

  const handleCatchCheat = () => {
    if (phase !== "cheat_window") return;
    clearTimers();
    setPhase("done");
    setWins((w) => w + 1);
    setCaughtCount((c) => c + 1);
    PetSoundEngine.shared().playChimeHappy(0.18);
    emitLine("（整张脸涨红捂爪）……你眼神怎么这么尖！就、就换了半秒而已！");
    safeInvoke("record_loft_mini_game", { won: true, cheatCaught: true });
  };

  const handleFeed = (snack: (typeof SNACK_META)[number]) => {
    setFedSnack(snack.id);
    PetSoundEngine.shared().playPetPurr(0.1);
    emitLine(snack.reply);
    safeInvoke("feed_loft_snack", { snack: snack.id });
    const t = window.setTimeout(() => {
      setFedSnack((cur) => (cur === snack.id ? null : cur));
    }, 1200);
    timersRef.current.push(t);
  };

  return (
    <div className="w-[268px] rounded-2xl border border-amber-200/35 bg-[#150d1d]/95 p-3 text-rose-50 shadow-2xl backdrop-blur-xl">
      <div className="flex items-center justify-between border-b border-white/10 pb-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab("rps")}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
              tab === "rps"
                ? "bg-rose-500/25 text-rose-100 ring-1 ring-rose-300/45"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Hand className="h-3 w-3" />
            <span>剪刀石头布</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("snack")}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
              tab === "snack"
                ? "bg-amber-400/25 text-amber-100 ring-1 ring-amber-300/45"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Cookie className="h-3 w-3" />
            <span>投喂小碗</span>
          </button>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="收起小游戏"
            className="cursor-pointer rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {tab === "rps" ? (
        <div className="mt-2.5 space-y-2">
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[11px]">
            <div className="text-center">
              <div className="text-[9px] text-zinc-400">你</div>
              <div className="mt-0.5 text-[18px]">{playerMove ? MOVE_META[playerMove].emoji : "❔"}</div>
            </div>
            <div className="text-[10px] font-semibold text-amber-200/80">VS</div>
            <div className="text-center">
              <div className="text-[9px] text-zinc-400">六本豆</div>
              <div
                className={`mt-0.5 text-[18px] ${
                  phase === "cheat_window" ? "scale-110 text-rose-300" : ""
                }`}
              >
                {petMove ? MOVE_META[petMove].emoji : phase === "countdown" ? "🐾" : "❔"}
              </div>
            </div>
          </div>

          {phase === "cheat_window" ? (
            <button
              type="button"
              onClick={handleCatchCheat}
              className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-xl border border-rose-300 bg-rose-500/40 py-2 text-[11.5px] font-bold text-white transition hover:bg-rose-500/55"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>抓作弊！</span>
            </button>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {(["rock", "scissors", "paper"] as RpsMove[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={phase === "countdown"}
                  onClick={() => handlePlayRps(m)}
                  className="flex cursor-pointer flex-col items-center rounded-xl border border-white/10 bg-white/[0.04] py-1.5 text-[10px] transition hover:border-rose-300/50 hover:bg-rose-500/15 disabled:opacity-45"
                >
                  <span className="text-[15px]">{MOVE_META[m].emoji}</span>
                  <span className="mt-0.5">{MOVE_META[m].label}</span>
                </button>
              ))}
            </div>
          )}

          <p className="min-h-[28px] text-[10px] leading-snug text-rose-100/85">{resultText}</p>
          <div className="flex items-center justify-between text-[9px] text-zinc-400">
            <span>本次胜 {wins} 局</span>
            <span>抓包作弊 {caughtCount} 次</span>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 space-y-2">
          <div className="grid grid-cols-3 gap-1.5">
            {SNACK_META.map((snack) => (
              <button
                key={snack.id}
                type="button"
                onClick={() => handleFeed(snack)}
                className={`flex cursor-pointer flex-col items-center rounded-xl border py-2 text-[10px] transition ${
                  fedSnack === snack.id
                    ? "border-amber-300 bg-amber-400/25 text-amber-50"
                    : "border-white/10 bg-white/[0.04] text-rose-50 hover:border-amber-300/55 hover:bg-amber-400/15"
                }`}
              >
                <span className="text-[18px]">{snack.emoji}</span>
                <span className="mt-0.5">{snack.label}</span>
              </button>
            ))}
          </div>
          <p className="min-h-[28px] text-[10px] leading-snug text-amber-100/85">
            {tab === "snack" ? resultText : ""}
          </p>
          <div className="text-[9px] text-zinc-400">0 Token · 投喂后立即记入桌角小碗与激素状态</div>
        </div>
      )}
    </div>
  );
};
