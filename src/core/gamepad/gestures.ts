/**
 * Right-stick (and left-stick) gesture recognition: flick, hold, and rotate.
 *
 * A "stroke" begins when the stick escapes the enter threshold and ends when it drops back inside
 * the exit threshold (hysteresis, so a shaky hold does not break into three flicks). Within a stroke
 * we accumulate the angle path, which is what distinguishes a rotate (270° of travel) from a flick
 * (a single direction, short, with a return).
 *
 * Pure logic: feed it frames, get events. No timers of its own, so tests can drive it at any rate.
 */

import type { InputFrame, StickDir } from '../contracts/index.ts';
import { dirAngle, dirFromVector, rotationSense, wrapAngle } from '../math.ts';

export interface GestureEvent {
  kind: 'flick' | 'hold' | 'rotate';
  /** For flick/hold: the direction. For rotate: the direction it started in. */
  dir: StickDir;
  /** Rotate only. */
  to?: StickDir;
  clockwise?: boolean;
  sweptRad?: number;
  stick: 'left' | 'right';
  /** Completion time, ms. */
  t: number;
  durationMs: number;
  /** 0..1 — how clean the direction / arc was. */
  confidence: number;
}

export interface GestureConfig {
  /** Magnitude to start a stroke. */
  enter: number;
  /** Magnitude to end it. */
  exit: number;
  /** Magnitude the stick must fall below before a new stroke may begin. */
  settle: number;
  /** A stroke shorter than this is a flick; longer is a hold. */
  flickMaxMs: number;
  /** Emit a hold event once the stick has been out this long, before release. */
  holdEmitMs: number;
  /** Radians of consistent travel that count as a rotate. */
  rotateRad: number;
  /** Abandon a stroke if the gap between samples exceeds this. */
  stallMs: number;
}

export const DEFAULT_GESTURE_CONFIG: GestureConfig = {
  enter: 0.35,
  exit: 0.18,
  settle: 0.1,
  flickMaxMs: 190,
  holdEmitMs: 230,
  // 63°. A stepover is a 90° arc, a roulette is 270°; both are rotates. A straight flick never
  // reaches this, because a reversal resets the accumulated sweep.
  rotateRad: 1.1,
  stallMs: 260,
};

interface StrokeState {
  active: boolean;
  startT: number;
  lastT: number;
  lastAngle: number;
  swept: number; // signed accumulated sweep
  startDir: StickDir | null;
  maxMag: number;
  holdEmitted: boolean;
  rotateEmitted: boolean;
  /** Number of direction reversals — a zig-zag is not a rotate. */
  reversals: number;
  prevSense: -1 | 0 | 1;
  /** Hysteresis: a jittering stick must reach zero-at-least-once to start a new flick. */
  settled: boolean;
}

const newStroke = (): StrokeState => ({
  active: false,
  startT: 0,
  lastT: 0,
  lastAngle: 0,
  swept: 0,
  startDir: null,
  maxMag: 0,
  holdEmitted: false,
  rotateEmitted: false,
  reversals: 0,
  prevSense: 0,
  settled: true,
});

export class GestureTracker {
  private right = newStroke();
  private left = newStroke();
  /** Recent completed gestures, for double-flick matching. */
  private history: GestureEvent[] = [];

  constructor(private cfg: GestureConfig = DEFAULT_GESTURE_CONFIG) {}

  setConfig(cfg: Partial<GestureConfig>): void {
    this.cfg = { ...this.cfg, ...cfg };
  }

  get recent(): readonly GestureEvent[] {
    return this.history;
  }

  reset(): void {
    this.right = newStroke();
    this.left = newStroke();
    this.history = [];
  }

  update(frame: InputFrame): GestureEvent[] {
    const out: GestureEvent[] = [];
    this.step('right', frame.right.x, frame.right.y, frame.t, out);
    this.step('left', frame.left.x, frame.left.y, frame.t, out);
    for (const e of out) this.history.push(e);
    // Keep only the last 1.5 s of gesture history.
    const cutoff = frame.t - 1500;
    while (this.history.length > 0 && (this.history[0]?.t ?? 0) < cutoff) this.history.shift();
    return out;
  }

  private step(
    stick: 'left' | 'right',
    x: number,
    y: number,
    t: number,
    out: GestureEvent[],
  ): void {
    const s = stick === 'right' ? this.right : this.left;
    const mag = Math.hypot(x, y);
    if (!s.active) {
      if (mag <= this.cfg.settle) s.settled = true;
      if (mag >= this.cfg.enter && s.settled) {
        s.settled = false;
        s.active = true;
        s.startT = t;
        s.lastT = t;
        s.lastAngle = Math.atan2(y, x);
        s.swept = 0;
        s.startDir = dirFromVector(x, y);
        s.maxMag = mag;
        s.holdEmitted = false;
        s.rotateEmitted = false;
        s.reversals = 0;
        s.prevSense = 0;
      }
      return;
    }

    // Active stroke.
    if (t - s.lastT > this.cfg.stallMs) {
      // Held still beyond the stall window: close it silently, no gesture.
      s.active = false;
      return;
    }
    if (mag > 0) {
      const a = Math.atan2(y, x);
      const d = wrapAngle(a - s.lastAngle);
      if (Math.abs(d) > 1.2) {
        // A jump of more than 70° between two samples is not a real arc on a thumbstick; it is a
        // flick across the gate. Treat it as a reversal so a zig-zag never becomes a rotate.
        s.reversals++;
        s.swept = 0;
      } else {
        s.swept += d;
      }
      s.lastAngle = a;
      s.maxMag = Math.max(s.maxMag, mag);
      const sense = Math.abs(d) > 0.12 ? rotationSense(0, d) : 0;
      if (sense !== 0) {
        if (s.prevSense !== 0 && sense !== s.prevSense) {
          s.reversals++;
          // A reversal destroys accumulated arc: a zig-zag never becomes a rotate.
          s.swept = 0;
        }
        s.prevSense = sense;
      }
    }
    s.lastT = t;

    const duration = t - s.startT;
    const swept = Math.abs(s.swept);

    if (
      !s.rotateEmitted &&
      swept >= this.cfg.rotateRad &&
      s.reversals <= 1 &&
      s.startDir !== null
    ) {
      s.rotateEmitted = true;
      out.push({
        kind: 'rotate',
        dir: s.startDir,
        to: dirFromVector(x, y) ?? s.startDir,
        clockwise: s.swept > 0,
        sweptRad: swept,
        stick,
        t,
        durationMs: duration,
        confidence: Math.min(1, 0.5 + (swept - this.cfg.rotateRad) / 2 + (s.reversals === 0 ? 0.25 : 0)),
      });
    }

    if (!s.holdEmitted && duration >= this.cfg.holdEmitMs && mag >= this.cfg.exit && swept < 2.6) {
      s.holdEmitted = true;
      out.push({
        kind: 'hold',
        dir: dirFromVector(x, y) ?? s.startDir ?? 'right',
        stick,
        t,
        durationMs: duration,
        confidence: Math.min(1, mag),
      });
    }

    if (mag <= this.cfg.exit) {
      s.active = false;
      const dir = s.startDir;
      if (dir === null) return;
      if (s.rotateEmitted) return; // already reported as a rotate
      if (duration <= this.cfg.flickMaxMs) {
        // A flick: short, mostly straight.
        const straightness = swept < 1.2 ? 1 : Math.max(0, 1 - (swept - 1.2) / 2);
        out.push({
          kind: 'flick',
          dir,
          stick,
          t,
          durationMs: duration,
          confidence: Math.min(1, (0.45 + 0.35 * s.maxMag + 0.2 * straightness)),
        });
      } else if (!s.holdEmitted) {
        out.push({
          kind: 'hold',
          dir,
          stick,
          t,
          durationMs: duration,
          confidence: Math.min(1, s.maxMag),
        });
      }
    }
  }

  /** How many flicks in `dir` happened within the last `windowMs` (double-flick skills). */
  flickCount(dir: StickDir, untilT: number, windowMs: number, stick: 'left' | 'right' = 'right'): number {
    const want = dirAngle(dir);
    return this.history.filter(
      (g) =>
        g.kind === 'flick' &&
        g.stick === stick &&
        untilT - g.t <= windowMs &&
        Math.abs(wrapAngle(dirAngle(g.dir) - want)) < Math.PI / 4,
    ).length;
  }
}
