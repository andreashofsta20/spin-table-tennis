export type Sfx = 'hit' | 'wall' | 'score' | 'tick' | 'go' | 'win' | 'lose' | 'click';

/** Tiny synthesizer – no audio files, so there's nothing to download. */
export class Audio {
  enabled = true;
  volume = 0.7;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  /** Must be called from a user gesture at least once. */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, opts: { slide?: number; delay?: number; pan?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.enabled || this.volume <= 0) return;
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (opts.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain * this.volume, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node: AudioNode = osc;
    node.connect(g);
    node = g;
    if (opts.pan !== undefined && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, opts.pan));
      node.connect(p);
      node = p;
    }
    node.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  play(name: Sfx, intensity = 0, pan = 0): void {
    switch (name) {
      case 'hit':
        this.tone(320 + intensity * 420, 0.13, 'triangle', 0.5, { pan, slide: 200 + intensity * 300 });
        this.tone(900 + intensity * 600, 0.05, 'square', 0.12, { pan });
        break;
      case 'wall':
        this.tone(180 + intensity * 80, 0.07, 'sine', 0.35, { pan, slide: 120 });
        break;
      case 'score':
        this.tone(520, 0.4, 'sawtooth', 0.22, { slide: 90 });
        this.tone(260, 0.4, 'sine', 0.3, { slide: 60 });
        break;
      case 'tick':
        this.tone(660, 0.09, 'sine', 0.35);
        break;
      case 'go':
        this.tone(990, 0.22, 'sine', 0.4);
        this.tone(1480, 0.22, 'triangle', 0.15);
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.28, 'triangle', 0.35, { delay: i * 0.1 }));
        this.tone(1047, 0.7, 'sine', 0.25, { delay: 0.4 });
        break;
      case 'lose':
        [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.3, 'sawtooth', 0.18, { delay: i * 0.13, slide: f * 0.9 }));
        break;
      case 'click':
        this.tone(560, 0.05, 'triangle', 0.25);
        break;
    }
  }
}
