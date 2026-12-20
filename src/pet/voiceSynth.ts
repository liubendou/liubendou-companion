/**
 * 零显存流式拟声语调光标（适配后端 lib.rs 累积 preview 字符串）
 * - 持久化开关 localStorage["lbd_voice_synth_enabled"]（默认 true）
 * - 内置 <think>...</think>、[mood:...]、<os>...</os> 状态机：绝对不念出标签字符
 * - 识别进入 <os>...</os> 时自动切换为 isOs=true 的耳畔私语包络
 * - 切后台 (document.hidden) 或关闭开关时静默跳过
 */
import { PetSoundEngine } from "./soundFx";
import { resolveEffectivePan } from "./spatialAudio";

const VOICE_SYNTH_STORAGE_KEY = "lbd_voice_synth_enabled";

export function isVoiceSynthEnabled(): boolean {
  try {
    if (typeof window === "undefined") return true;
    const raw = window.localStorage.getItem(VOICE_SYNTH_STORAGE_KEY);
    return raw === null ? true : raw !== "0";
  } catch {
    return true;
  }
}

export function setVoiceSynthEnabled(enabled: boolean): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(VOICE_SYNTH_STORAGE_KEY, enabled ? "1" : "0");
    }
  } catch {
    // ignore
  }
}

function isVoiceableChar(ch: string): boolean {
  // 中文、日文假名、英文字母、数字、以及决定尾音的句末标点
  return /[\u4e00-\u9fff\u3040-\u30ffA-Za-z0-9？！?!…]/.test(ch);
}

export class StreamingVoiceCursor {
  private prevLen = 0;
  private inThink = false;
  private inOs = false;
  private inAngleTag = false;
  private inBracketTag = false;
  private tagBuf = "";
  private charTick = 0;

  reset(): void {
    this.prevLen = 0;
    this.inThink = false;
    this.inOs = false;
    this.inAngleTag = false;
    this.inBracketTag = false;
    this.tagBuf = "";
    this.charTick = 0;
  }

  feed(cumulativePreview: string, mood: string, bpm: number, pan?: number): void {
    if (!cumulativePreview) return;
    if (typeof document !== "undefined" && document.hidden) {
      this.prevLen = cumulativePreview.length;
      return;
    }
    if (!isVoiceSynthEnabled()) {
      this.prevLen = cumulativePreview.length;
      return;
    }

    // 若新流长度变短，说明新一轮生成开始
    if (cumulativePreview.length < this.prevLen) {
      this.reset();
    }
    if (cumulativePreview.length === this.prevLen) return;

    const delta = cumulativePreview.slice(this.prevLen);
    this.prevLen = cumulativePreview.length;

    let candidateChar = "";
    let candidateIsOs = this.inOs;

    for (let i = 0; i < delta.length; i++) {
      const ch = delta[i];

      if (this.inAngleTag) {
        if (ch === ">") {
          const tag = this.tagBuf.trim().toLowerCase();
          if (tag === "think") this.inThink = true;
          else if (tag === "/think") this.inThink = false;
          else if (tag === "os") this.inOs = true;
          else if (tag === "/os") this.inOs = false;
          this.inAngleTag = false;
          this.tagBuf = "";
        } else if (this.tagBuf.length < 32) {
          this.tagBuf += ch;
        }
        continue;
      }

      if (this.inBracketTag) {
        if (ch === "]") {
          this.inBracketTag = false;
          this.tagBuf = "";
        } else if (this.tagBuf.length < 32) {
          this.tagBuf += ch;
        }
        continue;
      }

      if (ch === "<") {
        this.inAngleTag = true;
        this.tagBuf = "";
        continue;
      }
      if (ch === "[") {
        this.inBracketTag = true;
        this.tagBuf = "";
        continue;
      }

      if (this.inThink) continue;

      if (isVoiceableChar(ch)) {
        this.charTick += 1;
        // 句末标点优先发声表达语调起伏，普通字符每 2 字择一采样避免过密
        if (/[？！?!…]/.test(ch) || this.charTick % 2 === 1) {
          candidateChar = ch;
          candidateIsOs = this.inOs;
        }
      }
    }

    if (candidateChar) {
      const effectivePan = resolveEffectivePan(pan);
      PetSoundEngine.shared().playSyllableVoice(candidateChar, mood, bpm, candidateIsOs, effectivePan);
    }
  }
}
