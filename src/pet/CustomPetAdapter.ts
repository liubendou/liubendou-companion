import type { MoodKey, PetHitArea, PetRenderer, PetVisualState } from "./types";

/**
 * 预留给用户自研桌宠（Live2D / Spine / VRM / 独立精灵动画）的标准接入适配器骨架
 * 接入步骤：
 * 1. 把你的 Live2D / Spine / PNG 序列帧渲染逻辑写进 mount() 与 setState()
 * 2. 在 src/main.ts 把 `new DefaultKuroiPet()` 替换为 `new CustomPetAdapter()` 即可无缝热切换
 */
export const MOOD_TO_EXPRESSION_MAP: Record<MoodKey, { expression: string; motion: string }> = {
  tsundere: { expression: "exp_tsundere", motion: "tap_cross_arms" },
  yandere: { expression: "exp_yandere_stare", motion: "idle_lean_close" },
  shy: { expression: "exp_blush_melt", motion: "tap_cover_face" },
  pout: { expression: "exp_pout_cold", motion: "idle_turn_away" },
  happy: { expression: "exp_clingy_smile", motion: "idle_sway" },
  sleepy: { expression: "exp_sleepy_soft", motion: "idle_yawn" },
};

export class CustomPetAdapter implements PetRenderer {
  readonly id = "custom-pet-adapter";
  readonly name = "自定义桌宠模块（待接入）";

  private container: HTMLElement | null = null;
  private touchHandler: ((part: PetHitArea) => void) | null = null;

  mount(container: HTMLElement): void {
    this.container = container;
    this.container.innerHTML = `<div class="pet-custom-slot">自定义桌宠挂载槽就绪</div>`;
  }

  setState(state: PetVisualState): void {
    const mapped = MOOD_TO_EXPRESSION_MAP[state.mood];
    // 在这里调用你的 Live2D / Spine / VRM SDK，例如：
    // live2dModel.expression(mapped.expression);
    // live2dModel.motion(mapped.motion);
    void mapped;
  }

  onTouch(handler: (part: PetHitArea) => void): void {
    this.touchHandler = handler;
  }

  triggerHit(part: PetHitArea): void {
    this.touchHandler?.(part);
  }

  unmount(): void {
    if (this.container) this.container.innerHTML = "";
  }
}
