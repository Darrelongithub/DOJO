/** All sounds are synthesised. Browsers keep audio off until a click or key press, so this may start silent. */
export class Sound {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  volume = 0.6;

  constructor() {
    const unlock = (): void => { this.unlock(); };
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
  }

  private unlock(): void {
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    } catch { /* no audio device: stay silent */ }
  }
  get ready(): boolean { return this.ctx?.state === 'running'; }

  kick(power: number): void { this.tone(150 + power * 60, 45, 0.1, 0.5 + power * 0.5); this.hiss(1400, 0.04, 0.15 + power * 0.3); }
  touch(hard: boolean): void { this.tone(120, 60, 0.05, hard ? 0.35 : 0.1); }
  bounce(speed: number): void { this.tone(110, 50, 0.07, Math.min(0.4, speed * 0.04)); }
  board(): void { this.tone(210, 90, 0.12, 0.45); }
  post(): void { this.tone(860, 840, 0.7, 0.35, 'triangle'); this.tone(1730, 1700, 0.4, 0.15, 'triangle'); }
  goal(): void { this.hiss(2600, 0.35, 0.5); this.tone(392, 392, 0.16, 0.2, 'triangle', 0.1); this.tone(587, 587, 0.35, 0.2, 'triangle', 0.24); }

  whistle(): void { this.tone(2350, 2300, 0.28, 0.12, 'triangle'); this.tone(2480, 2440, 0.28, 0.1, 'triangle', 0.02); }

  hit(): void { this.tone(660, 880, 0.09, 0.22, 'triangle'); }
  miss(): void { this.tone(170, 110, 0.18, 0.4, 'triangle'); }

  private out(gain: number, length: number, delay: number): { ctx: AudioContext; node: GainNode; at: number } | null {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.volume <= 0) return null;
    const node = ctx.createGain();
    const at = ctx.currentTime + delay;
    node.gain.setValueAtTime(gain * this.volume, at);
    node.gain.exponentialRampToValueAtTime(0.0001, at + length);
    node.connect(ctx.destination);
    return { ctx, node, at };
  }
  private tone(from: number, to: number, length: number, gain: number, type: OscillatorType = 'sine', delay = 0): void {
    const o = this.out(gain, length, delay);
    if (!o) return;
    const osc = o.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, o.at);
    osc.frequency.exponentialRampToValueAtTime(to, o.at + length);
    osc.connect(o.node); osc.start(o.at); osc.stop(o.at + length);
  }
  private hiss(freq: number, length: number, gain: number): void {
    const o = this.out(gain, length, 0);
    if (!o) return;
    if (!this.noise) {
      this.noise = o.ctx.createBuffer(1, o.ctx.sampleRate / 2, o.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = o.ctx.createBufferSource();
    const filter = o.ctx.createBiquadFilter();
    src.buffer = this.noise; filter.type = 'bandpass'; filter.frequency.value = freq;
    src.connect(filter).connect(o.node); src.start(o.at); src.stop(o.at + length);
  }
}
