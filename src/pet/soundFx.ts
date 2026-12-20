/**
 * 零外部音频文件依赖、零版权的轻量 Web Audio 空间治愈 & 心声混响引擎
 * - 全局共享单例 AudioContext 与静音状态（持久化到 localStorage，杜绝多实例泄漏）
 * - 支持 StereoPannerNode 双耳空间方位声场（例如右侧边缘探头在右耳轻响）
 * - 支持 <os> 内心独白专属「贴耳低通呼吸 + 实时 BPM 双搏心跳」双耳混响通道
 */
const MUTE_STORAGE_KEY = "lbd_sound_muted";

export class PetSoundEngine {
  private static instance: PetSoundEngine | null = null;

  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private _muted = false;
  private lastCollarBellMs = 0;
  private lastGlassWipeMs = 0;
  private lastSyllableMs = 0;
  private activeVoiceOsc: OscillatorNode | null = null;
  private activeVoiceGain: GainNode | null = null;

  constructor() {
    if (PetSoundEngine.instance) {
      return PetSoundEngine.instance;
    }
    try {
      this._muted =
        typeof window !== "undefined" &&
        window.localStorage.getItem(MUTE_STORAGE_KEY) === "1";
    } catch {
      this._muted = false;
    }
    PetSoundEngine.instance = this;
  }

  static shared(): PetSoundEngine {
    return PetSoundEngine.instance ?? new PetSoundEngine();
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(val: boolean) {
    this._muted = Boolean(val);
    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(MUTE_STORAGE_KEY, this._muted ? "1" : "0");
      }
    } catch {
      // ignore
    }
  }

  private ensureContext(): AudioContext | null {
    if (this._muted || typeof window === "undefined") return null;
    if (!this.ctx || this.ctx.state === "closed") {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.noiseBuf = null;
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private connectPanned(ctx: AudioContext, source: AudioNode, pan = 0): void {
    const clamped = Math.max(-0.92, Math.min(0.92, pan));
    if (typeof ctx.createStereoPanner === "function" && Math.abs(clamped) > 0.01) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clamped, ctx.currentTime);
      source.connect(panner);
      panner.connect(ctx.destination);
    } else {
      source.connect(ctx.destination);
    }
  }

  private ensurePinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuf && this.noiseBuf.sampleRate === ctx.sampleRate) {
      return this.noiseBuf;
    }
    const len = Math.floor(ctx.sampleRate * 0.9);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const out = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      out[i] = (b0 + b1 + b2 + w * 0.1848) * 0.14;
    }
    this.noiseBuf = buf;
    return buf;
  }

  /** 摸头搓毛时的柔和暖心“啵哩”音效（支持空间声像 pan） */
  playPetPurr(pan = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.22);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(gain);
    this.connectPanned(ctx, gain, pan);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  /** 捏脸/戳脸时的 Q 弹“啵”音 */
  playSquishBoop(pan = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(610, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    this.connectPanned(ctx, gain, pan);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  /** 狂戳触发病娇红丝带抓光标时的低沉心跳 */
  playYandereHeartbeat(pan = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.17].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      const base = idx === 0 ? 105 : 88;
      osc.frequency.setValueAtTime(base, now + offset);
      osc.frequency.exponentialRampToValueAtTime(46, now + offset + 0.12);

      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.11, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);

      osc.connect(gain);
      this.connectPanned(ctx, gain, pan);
      osc.start(now + offset);
      osc.stop(now + offset + 0.15);
    });
  }

  /**
   * 方向 A 专属：<os> 内心独白「贴耳呼吸 + 实时 BPM 胸腔共鸣」双耳混响通道
   * 点开或长按 <os> 心声时触发：低通丝绒呼吸声像贴近耳畔，伴随与当前 BPM 同步的双搏心跳与双耳微差共鸣
   */
  playInnerOsResonance(bpm = 96, pan = -0.28): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const safeBpm = Math.max(58, Math.min(160, bpm));
    const lubDubGap = Math.max(0.13, Math.min(0.24, 15.5 / safeBpm));

    // 1. 实时 BPM 锁相胸腔双搏（Lub-Dub）
    [0, lubDubGap].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = "sine";
      const f0 = idx === 0 ? 96 + (safeBpm - 80) * 0.18 : 80 + (safeBpm - 80) * 0.14;
      osc.frequency.setValueAtTime(f0, now + offset);
      osc.frequency.exponentialRampToValueAtTime(38, now + offset + 0.15);

      lp.type = "lowpass";
      lp.frequency.setValueAtTime(190, now + offset);

      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.15 : 0.115, now + offset + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.17);

      osc.connect(lp);
      lp.connect(gain);
      this.connectPanned(ctx, gain, pan * 0.5);
      osc.start(now + offset);
      osc.stop(now + offset + 0.18);
    });

    // 2. 贴耳 380Hz 低通暖息声（丝绒粉噪包络）
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensurePinkNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(380, now);
    bp.Q.setValueAtTime(1.6, now);
    const lpBreath = ctx.createBiquadFilter();
    lpBreath.type = "lowpass";
    lpBreath.frequency.setValueAtTime(760, now);
    const breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(0.001, now);
    breathGain.gain.linearRampToValueAtTime(0.055, now + 0.09);
    breathGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    noise.connect(bp);
    bp.connect(lpBreath);
    lpBreath.connect(breathGain);
    this.connectPanned(ctx, breathGain, pan);
    noise.start(now);
    noise.stop(now + 0.5);

    // 3. 左右双耳微频差暖暗共鸣尾韵（216Hz / 219.5Hz 营造近耳私语空间感）
    [
      { freq: 216, earPan: -0.65 },
      { freq: 219.5, earPan: 0.65 },
    ].forEach(({ freq, earPan }) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + 0.02);
      g.gain.setValueAtTime(0.0008, now + 0.02);
      g.gain.linearRampToValueAtTime(0.018, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.56);
      osc.connect(g);
      this.connectPanned(ctx, g, earPan);
      osc.start(now + 0.02);
      osc.stop(now + 0.58);
    });
  }

  /** 屏幕右侧边缘探头时的空间轻响（默认右耳 pan=0.82） */
  playEdgePeekWhisper(pan = 0.82): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.12);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.038, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    this.connectPanned(ctx, g, pan);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  /** 扔球落地弹跳“咚”音 */
  playBallBounce(intensity = 1, pan = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    const startFreq = 260 + intensity * 140;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.09);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(Math.min(0.08, 0.03 + intensity * 0.04), now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(gain);
    this.connectPanned(ctx, gain, pan);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** 接住网球 / 换头饰时的清脆铃铛叮当 */
  playChimeHappy(pan = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [880, 1174.66].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);

      gain.gain.setValueAtTime(0.001, now + idx * 0.07);
      gain.gain.linearRampToValueAtTime(0.055, now + idx * 0.07 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.25);

      osc.connect(gain);
      this.connectPanned(ctx, gain, pan);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.26);
    });
  }

  /** 吃醋暂停 / 舞台急停时的「滋——咔」黑胶刮盘急停拟音 */
  playVinylScratchStop(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.11);

    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1800, now);
    lp.frequency.exponentialRampToValueAtTime(420, now + 0.11);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.125);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);

    // 结尾轻微唱针擦盘颗粒
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensurePinkNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(2100, now + 0.07);
    bp.Q.setValueAtTime(2.2, now + 0.07);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now + 0.07);
    ng.gain.linearRampToValueAtTime(0.045, now + 0.078);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    noise.start(now + 0.07);
    noise.stop(now + 0.125);
  }

  /** 项圈铜铃双泛音空间轻响（1320Hz + 2690Hz，140ms 指数衰减，180ms 冷却防连发） */
  playCollarBell(intensity: number, pan = 0): void {
    const perfNow = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (perfNow - this.lastCollarBellMs < 180) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.lastCollarBellMs = perfNow;

    const k = Math.max(0.15, Math.min(1, intensity));
    const now = ctx.currentTime;
    const partials: Array<{ freq: number; peakGain: number }> = [
      { freq: 1320, peakGain: 0.055 * k },
      { freq: 2690, peakGain: 0.03 * k },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(p.freq, now);
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.linearRampToValueAtTime(Math.max(0.002, p.peakGain), now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
      osc.connect(gain);
      this.connectPanned(ctx, gain, pan);
      osc.start(now);
      osc.stop(now + 0.15);
    }
  }

  /** 指尖擦过玻璃雾面的清脆粉噪摩擦声（bandpass 1400→2200Hz Q=2.8，75ms 节流防炸音） */
  playGlassWipe(speed: number, pan = 0): void {
    const perfNow = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (perfNow - this.lastGlassWipeMs < 75) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.lastGlassWipeMs = perfNow;

    const sp = Math.max(0, Math.min(1, speed));
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensurePinkNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1400 + sp * 420, now);
    bp.frequency.linearRampToValueAtTime(1820 + sp * 380, now + 0.068);
    bp.Q.setValueAtTime(2.8, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(0.022 + sp * 0.03, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.072);

    noise.connect(bp);
    bp.connect(gain);
    this.connectPanned(ctx, gain, pan);
    noise.start(now);
    noise.stop(now + 0.078);
  }

  /** 小马凑近玻璃轻轻哈气留雾（0.35s 低通 320Hz 暖息） */
  playWarmBreath(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.ensurePinkNoiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(320, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(0.068, now + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.35);

    noise.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.36);
  }

  /** 拍立得机械快门咔嚓声（12ms 1800Hz 粉噪 + 90Hz 顿挫） */
  playCameraShutter(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.ensurePinkNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1800, now);
    bp.Q.setValueAtTime(2.0, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.095, now + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.012);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.018);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(90, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.05);
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.11, now + 0.004);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.058);
    osc.connect(og);
    og.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  /** 拍立得相纸吐出滑擦声（280ms 950→1350Hz 粉噪，增益 0.04） */
  playFilmEject(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.ensurePinkNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(950, now);
    bp.frequency.linearRampToValueAtTime(1350, now + 0.28);
    bp.Q.setValueAtTime(1.8, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(0.04, now + 0.03);
    gain.gain.setValueAtTime(0.036, now + 0.2);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.29);
  }

  /**
   * 零显存流式拟声语调单音节（动物森友会/Undertale 风格）
   * - 内置 60ms 最小节流冷却 + 单声道并发上限 <= 1（启动新音节前主动收尾上一节点防爆音）
   * - 字符码确定性映射基频 + BiquadFilter(bandpass) 模拟元音张合，按情绪调整语调斜率
   * - isOs=true 时切换低通耳畔私语包络
   */
  playSyllableVoice(ch: string, mood: string, bpm = 82, isOs = false, pan = 0): void {
    const perfNow = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (perfNow - this.lastSyllableMs < 60) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.lastSyllableMs = perfNow;

    const now = ctx.currentTime;

    // 单声道并发上限 <= 1：主动快速收尾上一个活跃发声包络
    if (this.activeVoiceOsc) {
      try {
        this.activeVoiceGain?.gain.cancelScheduledValues(now);
        this.activeVoiceGain?.gain.setTargetAtTime(0.0001, now, 0.008);
        this.activeVoiceOsc.stop(now + 0.015);
      } catch {
        // ignore already stopped
      }
      this.activeVoiceOsc = null;
      this.activeVoiceGain = null;
    }

    const code = ch.charCodeAt(0) || 65;
    const norm = (code % 17) / 16; // 0..1 确定性音高偏置
    const bpmShift = Math.max(-0.06, Math.min(0.12, (bpm - 82) / 360));

    // 按情绪设定基频范围、包络斜率与波形
    let baseFreq = 320;
    let slopeRatio = 1.06;
    let duration = 0.072;
    let peakGain = 0.036;
    let wave: OscillatorType = "triangle";

    switch (mood) {
      case "tsundere":
        baseFreq = 330 + norm * 145;
        slopeRatio = 1.24; // 傲娇尾音上挑
        duration = 0.074;
        peakGain = 0.038;
        wave = "triangle";
        break;
      case "shy":
        baseFreq = 415 + norm * 175;
        slopeRatio = 1.12; // 害羞软糯高音
        duration = 0.068;
        peakGain = 0.029;
        wave = "sine";
        break;
      case "yandere":
        baseFreq = 195 + norm * 85;
        slopeRatio = 0.88; // 吃醋/病娇压低
        duration = 0.088;
        peakGain = 0.04;
        wave = "triangle";
        break;
      case "pout":
        baseFreq = 250 + norm * 90;
        slopeRatio = 0.9; // 委屈下垂
        duration = 0.078;
        peakGain = 0.031;
        wave = "sine";
        break;
      case "sleepy":
        baseFreq = 225 + norm * 75;
        slopeRatio = 0.84; // 困倦缓沉
        duration = 0.105;
        peakGain = 0.024;
        wave = "sine";
        break;
      case "happy":
      default:
        baseFreq = 360 + norm * 165;
        slopeRatio = 1.16;
        duration = 0.068;
        peakGain = 0.036;
        wave = "triangle";
        break;
    }

    baseFreq *= 1 + bpmShift;

    // 标点尾音微调
    if (ch === "？" || ch === "?") {
      slopeRatio = Math.max(slopeRatio, 1.32);
      duration = Math.min(0.11, duration + 0.018);
    } else if (ch === "！" || ch === "!") {
      slopeRatio *= 1.08;
      peakGain = Math.min(0.048, peakGain * 1.18);
    } else if (ch === "…") {
      slopeRatio = 0.86;
      peakGain *= 0.72;
      duration = Math.min(0.12, duration + 0.02);
    }

    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(95, Math.min(1400, baseFreq * slopeRatio)),
      now + duration,
    );

    // bandpass 共振峰模拟元音张合
    const vowelFreqs = [680, 920, 1280, 1650, 2040];
    const formant = ctx.createBiquadFilter();
    formant.type = "bandpass";
    formant.frequency.setValueAtTime(vowelFreqs[code % vowelFreqs.length], now);
    formant.Q.setValueAtTime(isOs ? 1.3 : 2.1, now);

    const gain = ctx.createGain();
    const effectiveGain = isOs ? peakGain * 0.62 : peakGain;
    gain.gain.setValueAtTime(0.0006, now);
    gain.gain.linearRampToValueAtTime(effectiveGain, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + duration);

    osc.connect(formant);
    if (isOs) {
      // <os> 耳畔私语低通柔化通道
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(980, now);
      formant.connect(lp);
      lp.connect(gain);
      this.connectPanned(ctx, gain, pan === 0 ? -0.22 : pan);
    } else {
      formant.connect(gain);
      this.connectPanned(ctx, gain, pan);
    }

    this.activeVoiceOsc = osc;
    this.activeVoiceGain = gain;
    osc.onended = () => {
      if (this.activeVoiceOsc === osc) {
        this.activeVoiceOsc = null;
        this.activeVoiceGain = null;
      }
    };

    osc.start(now);
    osc.stop(now + duration + 0.018);
  }

  dispose(): void {
    if (this.activeVoiceOsc) {
      try {
        this.activeVoiceOsc.stop();
      } catch {
        // ignore
      }
      this.activeVoiceOsc = null;
      this.activeVoiceGain = null;
    }
    if (this.ctx && this.ctx.state !== "closed") {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.noiseBuf = null;
  }
}
