export type Sfx = 'hit' | 'smash' | 'bounce' | 'net' | 'toss' | 'point' | 'lose' | 'win' | 'click' | 'tick' | 'cheer' | 'serve';

const ROOTS = [57, 53, 48, 55]; // A F C G (MIDI) – 2 bars each
const SCALE = [0, 3, 5, 7, 10]; // minor pentatonic
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class Audio {
  enabled = true;
  volume = 0.7;
  musicOn = true;
  musicVolume = 0.5;
  intensity = 0;
  private ctx: AudioContext | null = null;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private noise: AudioBuffer | null = null;
  private timer = 0;
  private nextTime = 0;
  private step = 0;
  private running = false;
  private muffled = false;

  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      const master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
      this.sfxBus = ctx.createGain();
      this.sfxBus.connect(master);
      this.musicFilter = ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 18000;
      this.musicBus = ctx.createGain();
      this.musicBus.connect(this.musicFilter).connect(master);
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.applyVolumes();
  }

  applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(this.enabled ? this.volume : 0, t, 0.02);
    this.musicBus.gain.setTargetAtTime(this.musicOn ? this.musicVolume * 0.55 : 0, t, 0.05);
  }

  /** Muffles the music (pause / level-up) for a sense of depth. */
  muffle(on: boolean): void {
    if (!this.ctx || on === this.muffled) return;
    this.muffled = on;
    this.musicFilter.frequency.setTargetAtTime(on ? 420 : 18000, this.ctx.currentTime, 0.08);
  }

  // ───────── sfx ─────────
  private tone(freq: number, dur: number, type: OscillatorType, gain: number, o: { slide?: number; delay?: number; pan?: number; bus?: AudioNode } = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.enabled) return;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    let out: AudioNode = g;
    if (o.pan !== undefined && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      g.connect(p);
      out = p;
    }
    out.connect(o.bus ?? this.sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private burst(dur: number, gain: number, freq: number, type: BiquadFilterType, o: { delay?: number; pan?: number; bus?: AudioNode; q?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loopStart = Math.random() * 0.5;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(o.bus ?? this.sfxBus);
    src.start(t0, Math.random() * 0.5, dur + 0.05);
  }

  play(name: Sfx, v = 0, pan = 0): void {
    if (!this.ctx || !this.enabled) return;
    switch (name) {
      case 'hit': {
        const f = 520 + v * 380;
        this.tone(f, 0.07, 'triangle', 0.35, { slide: f * 0.55, pan });
        this.tone(f * 2.4, 0.03, 'square', 0.06, { pan });
        this.burst(0.05, 0.28, 3200, 'bandpass', { pan, q: 1.2 });
        break;
      }
      case 'smash':
        this.tone(300, 0.14, 'sawtooth', 0.25, { slide: 90, pan });
        this.burst(0.18, 0.4, 1500, 'bandpass', { pan });
        break;
      case 'bounce':
        this.tone(980 + v * 200, 0.045, 'sine', 0.28, { slide: 620, pan });
        this.burst(0.03, 0.15, 5200, 'highpass', { pan });
        break;
      case 'net':
        this.tone(230, 0.09, 'triangle', 0.2, { slide: 140, pan });
        this.burst(0.08, 0.14, 2600, 'highpass', { pan });
        break;
      case 'toss':
        this.tone(420, 0.18, 'sine', 0.12, { slide: 760 });
        break;
      case 'serve':
        this.tone(660, 0.09, 'triangle', 0.18);
        break;
      case 'point':
        this.tone(520, 0.2, 'triangle', 0.2);
        this.tone(780, 0.28, 'triangle', 0.16, { delay: 0.09 });
        break;
      case 'lose':
        this.tone(300, 0.35, 'sawtooth', 0.14, { slide: 130 });
        break;
      case 'win':
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.2, { delay: i * 0.09 }));
        break;
      case 'cheer':
        this.burst(1.2, 0.2, 1100, 'bandpass', { q: 0.4 });
        this.burst(0.9, 0.16, 2400, 'bandpass', { q: 0.5, delay: 0.1 });
        break;
      case 'click':
        this.tone(560, 0.05, 'triangle', 0.14);
        break;
      case 'tick':
        this.tone(660, 0.08, 'sine', 0.18);
        break;
    }
  }

  // ───────── generative music ─────────
  startMusic(): void {
    if (!this.ctx || this.running) return;
    this.running = true;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.step = 0;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  stopMusic(): void {
    this.running = false;
    clearInterval(this.timer);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicOn) {
      if (ctx) this.nextTime = Math.max(this.nextTime, ctx.currentTime);
      return;
    }
    const bpm = 120 + this.intensity * 22;
    const sixteenth = 60 / bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += sixteenth;
      this.step++;
    }
  }

  private mTone(freq: number, t0: number, dur: number, type: OscillatorType, gain: number, lp?: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node: AudioNode = osc;
    if (lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lp;
      node.connect(f);
      node = f;
    }
    node.connect(g).connect(this.musicBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private playStep(step: number, t: number): void {
    const I = this.intensity;
    const s = step % 16;
    const bar = Math.floor(step / 16);
    const root = ROOTS[Math.floor(bar / 2) % 4]!;
    const ctx = this.ctx!;
    // kick
    if (s % 4 === 0 && I > 0.08) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      g.gain.setValueAtTime(0.9, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(g).connect(this.musicBus);
      o.start(t);
      o.stop(t + 0.25);
    }
    // hats
    if (I > 0.25 && (s % 2 === 1 || (I > 0.7 && s % 2 === 0))) this.burst(0.04, 0.12 + I * 0.08, 8000, 'highpass', { delay: t - ctx.currentTime, bus: this.musicBus });
    // snare
    if (I > 0.45 && (s === 4 || s === 12)) this.burst(0.14, 0.35, 1800, 'bandpass', { delay: t - ctx.currentTime, bus: this.musicBus, q: 0.6 });
    // bass (offbeat 8ths)
    if (s % 2 === 0) {
      const note = root - 12 + (s % 8 === 6 ? 7 : 0);
      this.mTone(mtof(note), t, 0.22, 'sawtooth', 0.22 + I * 0.1, 380 + I * 700);
    }
    // pad on bar start
    if (s === 0 && bar % 2 === 0) {
      [0, 7, 12].forEach((iv) => this.mTone(mtof(root + iv), t, 3.4, 'triangle', 0.05, 1200));
    }
    // arp
    if (I > 0.5 && s % 2 === 0) {
      const idx = (step * 3 + Math.floor(step / 8)) % SCALE.length;
      const note = root + 12 + SCALE[idx]! + (s % 8 === 4 ? 12 : 0);
      this.mTone(mtof(note), t, 0.12, 'square', 0.04 + I * 0.03, 3200);
    }
  }
}
