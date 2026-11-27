/**
 * Fixed-step loop with interpolated rendering.
 *
 * Why this exists: the brief demands a fixed 120 Hz simulation and interpolated drawing, with "no
 * smoothing that adds input delay". So the simulation is fed exactly 1/120 s slices, and the renderer
 * is handed a blend factor between the last two states. The blend is applied to DRAWING ONLY — the
 * sim never reads a smoothed value, and input is applied on the tick it arrives.
 *
 * A hitch is not swallowed: if more than `maxCatchUp` steps are owed, the loop runs them (up to a
 * cap) so physics stays honest, and reports the overtime so the UI can show it rather than hide it.
 */

export interface LoopStats {
  ticks: number;
  dropped: number;
  maxStepOverrunMs: number;
  lastFrameMs: number;
  fps: number;
  /** 0..1 blend from the previous simulation state to the current one. */
  alpha: number;
}

export interface LoopOptions {
  hz: number;
  /** Hard ceiling on steps per frame, so a 2 s stall cannot freeze the tab. */
  maxCatchUp: number;
  onTick: (dt: number) => void;
  onRender: (alpha: number, stats: LoopStats) => void;
}

export class FixedLoop {
  private accumulator = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  private ticks = 0;
  private dropped = 0;
  private maxOverrun = 0;
  private lastFrameMs = 16.7;
  private fpsEma = 60;
  private readonly dt: number;
  private readonly schedule: (cb: (t: number) => void) => number;
  private readonly cancel: (h: number) => void;

  constructor(
    private readonly opts: LoopOptions,
    scheduler: { schedule: (cb: (t: number) => void) => number; cancel: (h: number) => void } | null = null,
  ) {
    this.dt = 1 / opts.hz;
    // Injectable so a test can step the loop with no browser, and so a headless drill can run faster
    // than real time if it ever needs to.
    const hasRaf = typeof requestAnimationFrame === 'function';
    this.schedule =
      scheduler?.schedule ??
      (hasRaf ? (cb) => requestAnimationFrame(cb) : (cb) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
    this.cancel = scheduler?.cancel ?? (hasRaf ? (h) => cancelAnimationFrame(h) : (h) => clearTimeout(h));
  }

  get stats(): LoopStats {
    return {
      ticks: this.ticks,
      dropped: this.dropped,
      maxStepOverrunMs: this.maxOverrun,
      lastFrameMs: this.lastFrameMs,
      fps: this.fpsEma,
      alpha: this.accumulator / this.dt,
    };
  }

  start(now = performance.now()): void {
    if (this.running) return;
    this.running = true;
    this.last = now;
    this.accumulator = 0;
    const frame = (t: number): void => {
      if (!this.running) return;
      this.step(t);
      this.raf = this.schedule(frame);
    };
    this.raf = this.schedule(frame);
  }

  stop(): void {
    this.running = false;
    this.cancel(this.raf);
  }

  /** Advance the simulation for a frame timestamp. Exposed so tests can drive it deterministically. */
  step(now: number): void {
    const rawDelta = (now - this.last) / 1000;
    this.last = now;
    this.lastFrameMs = rawDelta * 1000;
    this.fpsEma = this.fpsEma * 0.9 + (rawDelta > 0 ? 1 / rawDelta : 60) * 0.1;

    // A tab that was backgrounded reports a huge delta. Clamp it, and count what we threw away.
    const clamped = Math.min(rawDelta, 0.25);
    if (rawDelta > 0.25) this.dropped += Math.round((rawDelta - 0.25) * this.opts.hz);
    this.accumulator += clamped;

    let steps = 0;
    while (this.accumulator >= this.dt && steps < this.opts.maxCatchUp) {
      this.opts.onTick(this.dt);
      this.accumulator -= this.dt;
      this.ticks++;
      steps++;
    }
    if (this.accumulator >= this.dt) {
      // Still behind: give up on the backlog this frame rather than spiral.
      const owed = Math.floor(this.accumulator / this.dt);
      this.dropped += owed;
      this.accumulator = 0;
    }
    this.maxOverrun = Math.max(this.maxOverrun, steps * this.dt * 1000 - clamped * 1000);
    this.opts.onRender(Math.max(0, Math.min(1, this.accumulator / this.dt)), this.stats);
  }
}

/**
 * Slide a value toward a target with a hard cap on how far it may move per call. Used for camera
 * follow, where smoothing is wanted, never for input or physics.
 */
export function smooth(current: number, target: number, rate: number, dt: number): number {
  const delta = target - current;
  const maxStep = rate * dt;
  if (Math.abs(delta) <= maxStep) return target;
  return current + Math.sign(delta) * maxStep;
}
