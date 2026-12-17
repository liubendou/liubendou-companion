import type { MoodKey, PetHitArea, PetRenderer, PetVisualState } from "./types";

const MOOD_THEME: Record<
  MoodKey,
  { eyeColor: string; aura: string; blush: number; mouthPath: string; browLeft: string; browRight: string; darkOverlay: number }
> = {
  tsundere: {
    eyeColor: "#ff477e",
    aura: "rgba(255, 71, 126, 0.22)",
    blush: 0.22,
    mouthPath: "M 91 127 Q 100 123 109 127",
    browLeft: "M 69 83 L 89 90",
    browRight: "M 131 83 L 111 90",
    darkOverlay: 0.05,
  },
  yandere: {
    eyeColor: "#ff1744",
    aura: "rgba(255, 23, 68, 0.48)",
    blush: 0.35,
    mouthPath: "M 90 124 Q 100 132 110 124",
    browLeft: "M 67 87 Q 79 79 89 86",
    browRight: "M 133 87 Q 121 79 111 86",
    darkOverlay: 0.56,
  },
  shy: {
    eyeColor: "#ff6b9d",
    aura: "rgba(255, 107, 157, 0.36)",
    blush: 0.85,
    mouthPath: "M 94 126 Q 100 123 106 126",
    browLeft: "M 70 89 Q 79 84 89 86",
    browRight: "M 130 89 Q 121 84 111 86",
    darkOverlay: 0,
  },
  pout: {
    eyeColor: "#9c88ff",
    aura: "rgba(156, 136, 255, 0.25)",
    blush: 0.15,
    mouthPath: "M 93 127 L 107 126",
    browLeft: "M 69 84 L 89 89",
    browRight: "M 131 84 L 111 89",
    darkOverlay: 0.2,
  },
  happy: {
    eyeColor: "#ff5c8a",
    aura: "rgba(255, 92, 138, 0.36)",
    blush: 0.5,
    mouthPath: "M 89 123 Q 100 133 111 123",
    browLeft: "M 70 84 Q 79 79 88 84",
    browRight: "M 130 84 Q 121 79 112 84",
    darkOverlay: 0,
  },
  sleepy: {
    eyeColor: "#8c9eff",
    aura: "rgba(120, 140, 255, 0.24)",
    blush: 0.25,
    mouthPath: "M 95 126 Q 100 128 105 126",
    browLeft: "M 70 88 L 88 86",
    browRight: "M 130 88 L 112 86",
    darkOverlay: 0.22,
  },
};

/**
 * 默认轻量桌宠渲染器：男版「六本豆」（黑发狼尾冷峻少年，带视线追踪与部位互动）
 */
export class DefaultKuroiPet implements PetRenderer {
  readonly id = "liubendou-vector-pet";
  readonly name = "六本豆轻量桌宠";

  private root: HTMLElement | null = null;
  private touchHandler: ((part: PetHitArea) => void) | null = null;
  private pokeTimestamps: number[] = [];
  private currentMood: MoodKey = "tsundere";
  private onMouseMoveBound = (e: MouseEvent) => this.trackEyes(e);

  mount(container: HTMLElement): void {
    this.root = container;
    this.render("tsundere", false);
    window.addEventListener("mousemove", this.onMouseMoveBound);
  }

  onTouch(handler: (part: PetHitArea) => void): void {
    this.touchHandler = handler;
  }

  setState(state: PetVisualState): void {
    this.currentMood = state.mood;
    this.render(state.mood, state.isTyping);
  }

  unmount(): void {
    window.removeEventListener("mousemove", this.onMouseMoveBound);
    if (this.root) this.root.innerHTML = "";
  }

  private emitTouch(basePart: "head" | "cheek"): void {
    const now = Date.now();
    this.pokeTimestamps = this.pokeTimestamps.filter((t) => now - t < 2400);
    this.pokeTimestamps.push(now);

    const part: PetHitArea = this.pokeTimestamps.length >= 4 ? "poke_spam" : basePart;
    if (part === "poke_spam") {
      this.pokeTimestamps = [];
    }
    this.touchHandler?.(part);
  }

  private trackEyes(e: MouseEvent): void {
    if (!this.root) return;
    const rect = this.root.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = Math.max(-3.5, Math.min(3.5, (e.clientX - cx) / 55));
    const dy = Math.max(-2.2, Math.min(2.2, (e.clientY - cy) / 55));
    const pupils = this.root.querySelectorAll<SVGCircleElement>(".kuroi-pupil");
    pupils.forEach((p) => {
      p.setAttribute("transform", `translate(${dx.toFixed(2)}, ${dy.toFixed(2)})`);
    });
  }

  private render(mood: MoodKey, isTyping: boolean): void {
    if (!this.root) return;
    const t = MOOD_THEME[mood] ?? MOOD_THEME.tsundere;
    const isYandere = mood === "yandere";
    const isSleepy = mood === "sleepy";

    this.root.innerHTML = `
      <div class="pet-stage mood-${mood} ${isTyping ? "is-typing" : ""}" style="--pet-aura:${t.aura}">
        <svg viewBox="0 0 200 185" class="pet-svg" aria-label="六本豆">
          <defs>
            <radialGradient id="yandereShade" cx="50%" cy="22%" r="68%">
              <stop offset="0%" stop-color="#080310" stop-opacity="${t.darkOverlay}" />
              <stop offset="100%" stop-color="#080310" stop-opacity="0" />
            </radialGradient>
          </defs>

          <!-- 少年后脑狼尾碎发（点击区域：揉头） -->
          <g class="hit-head" style="cursor:pointer">
            <path d="M 46 94 C 42 36, 158 36, 154 94 L 160 144 L 144 134 L 138 150 L 126 135 L 74 135 L 62 150 L 56 134 L 40 144 Z" fill="#171422"/>
            <!-- 几缕翘起的呆毛/凌乱碎发 -->
            <path d="M 88 42 Q 100 24 109 42" fill="none" stroke="#171422" stroke-width="5" stroke-linecap="round"/>
          </g>

          <!-- 左右耳 + 银色耳钉 -->
          <ellipse cx="54" cy="108" rx="6" ry="10" fill="#fce4dc"/>
          <ellipse cx="146" cy="108" rx="6" ry="10" fill="#fce4dc"/>
          <circle cx="53" cy="116" r="2.2" fill="#d9e4ff"/>
          <circle cx="147" cy="116" r="2.2" fill="#ff3366"/>

          <!-- 略带棱角的冷峻少年脸型（点击区域：戳脸） -->
          <g class="hit-cheek" style="cursor:pointer">
            <path d="M 56 96 C 56 62, 144 62, 144 96 C 144 128, 122 146, 100 148 C 78 146, 56 128, 56 96 Z" fill="#fce4dc"/>
            <!-- 病娇顶部阴翳 -->
            <path d="M 56 96 C 56 62, 144 62, 144 96 C 144 115, 122 124, 100 124 C 78 124, 56 115, 56 96 Z" fill="url(#yandereShade)"/>
            <!-- 凌厉少年碎刘海 -->
            <path d="M 50 92 L 62 66 L 72 90 L 86 62 L 98 92 L 112 64 L 126 90 L 138 68 L 150 92 C 146 48, 54 48, 50 92 Z" fill="#171422"/>
            <!-- 剑眉 -->
            <path d="${t.browLeft}" stroke="#1c1426" stroke-width="2.7" fill="none" stroke-linecap="round"/>
            <path d="${t.browRight}" stroke="#1c1426" stroke-width="2.7" fill="none" stroke-linecap="round"/>
            <!-- 窄锐凤眼 -->
            <ellipse cx="79" cy="102" rx="9.5" ry="${isSleepy ? 3.8 : 7.2}" fill="#fff"/>
            <ellipse cx="121" cy="102" rx="9.5" ry="${isSleepy ? 3.8 : 7.2}" fill="#fff"/>
            <circle class="kuroi-pupil" cx="79" cy="102.5" r="${isYandere ? 5.6 : 4.8}" fill="${t.eyeColor}"/>
            <circle class="kuroi-pupil" cx="121" cy="102.5" r="${isYandere ? 5.6 : 4.8}" fill="${t.eyeColor}"/>
            <circle class="kuroi-pupil" cx="79" cy="102.5" r="${isYandere ? 3.0 : 2.1}" fill="#120816"/>
            <circle class="kuroi-pupil" cx="121" cy="102.5" r="${isYandere ? 3.0 : 2.1}" fill="#120816"/>
            <!-- 上眼线 -->
            <path d="M 68 98 Q 79 93 89 98" stroke="#160f1e" stroke-width="2.3" fill="none" stroke-linecap="round"/>
            <path d="M 111 98 Q 121 93 132 98" stroke="#160f1e" stroke-width="2.3" fill="none" stroke-linecap="round"/>
            <!-- 眼眸高光（病娇模式高光熄灭增强压迫盯视感） -->
            ${
              isYandere
                ? `<circle cx="76" cy="99.5" r="1.1" fill="#ff8aa8" opacity="0.5"/>
                   <circle cx="118" cy="99.5" r="1.1" fill="#ff8aa8" opacity="0.5"/>`
                : `<circle cx="76" cy="99.5" r="2.2" fill="#ffffff"/>
                   <circle cx="118" cy="99.5" r="2.2" fill="#ffffff"/>`
            }
            <!-- 腮红 -->
            <ellipse cx="68" cy="115" rx="7.5" ry="3.8" fill="#ff5c8a" opacity="${t.blush}"/>
            <ellipse cx="132" cy="115" rx="7.5" ry="3.8" fill="#ff5c8a" opacity="${t.blush}"/>
            <!-- 嘴巴 -->
            <path d="${t.mouthPath}" stroke="#7b4250" stroke-width="2.2" fill="none" stroke-linecap="round"/>
          </g>

          <!-- 暗黑高领立领外套 -->
          <path d="M 74 146 L 126 146 L 140 176 L 60 176 Z" fill="#1e172c"/>
          <path d="M 86 146 L 100 162 L 114 146" fill="none" stroke="#ff3366" stroke-width="2"/>
        </svg>
        <div class="pet-mood-badge">${this.moodBadgeText(mood)}</div>
      </div>
    `;

    this.root.querySelector(".hit-head")?.addEventListener("click", () => this.emitTouch("head"));
    this.root.querySelector(".hit-cheek")?.addEventListener("click", () => this.emitTouch("cheek"));
  }

  private moodBadgeText(mood: MoodKey): string {
    const map: Record<MoodKey, string> = {
      tsundere: "毒舌傲娇",
      yandere: "占有欲发作",
      shy: "耳红破防",
      pout: "沉脸冷战",
      happy: "黏人宠溺",
      sleepy: "深夜脆弱",
    };
    return map[mood] ?? this.currentMood;
  }
}
