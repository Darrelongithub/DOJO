import type { Direction8, InputEvent, Vec } from '../contracts/input';

/** Radial deadzone rescaled so output still starts at 0 and reaches 1. Never exceeds length 1. */
export function applyDeadzone(v: Vec, deadzone: number): Vec {
  const mag = Math.hypot(v.x, v.y);
  if (!(mag > deadzone) || mag === 0) return { x: 0, y: 0 };
  const out = Math.min(1, (mag - deadzone) / (1 - deadzone));
  return { x: (v.x / mag) * out, y: (v.y / mag) * out };
}

const DIRS: Direction8[] = ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right'];
export function direction8(v: Vec): Direction8 {
  const i = Math.round(Math.atan2(v.y, v.x) / (Math.PI / 4));
  return DIRS[(i + 8) % 8] as Direction8;
}

const OUT = 0.7;
const HOME = 0.3;
const FLICK_MAX_MS = 250;
const HOLD_MS = 300;
const ROTATE_MIN_DEG = 135;

/** Reads one stick trip, from leaving centre to coming back, as a push, flick, hold or rotate. */
export class GestureReader {
  private trip: { start: number; last: number; turned: number; peak: Vec; peakMag: number; settledAt: number; settledTurn: number; held: boolean } | null = null;

  reset(): void { this.trip = null; }

  step(t: number, v: Vec): InputEvent[] {
    const mag = Math.hypot(v.x, v.y);
    const events: InputEvent[] = [];
    if (!this.trip) {
      if (mag < OUT) return events;
      this.trip = { start: t, last: Math.atan2(v.y, v.x), turned: 0, peak: v, peakMag: mag, settledAt: t, settledTurn: 0, held: false };
      events.push({ type: 'stickPush', t, dir: direction8(v) });
      return events;
    }
    const s = this.trip;
    if (mag >= HOME) {
      // Angle is noise near the centre, so only trust it while the stick is well out.
      const a = Math.atan2(v.y, v.x);
      let d = a - s.last;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      s.last = a;
      s.turned += (d * 180) / Math.PI;
      if (mag > s.peakMag) { s.peak = v; s.peakMag = mag; }
      if (Math.abs(s.turned - s.settledTurn) > 25 || mag < OUT) { s.settledAt = t; s.settledTurn = s.turned; }
      if (!s.held && t - s.settledAt >= HOLD_MS && Math.abs(s.turned) < ROTATE_MIN_DEG) {
        s.held = true;
        events.push({ type: 'stickHold', t, dir: direction8(v) });
      }
      return events;
    }
    const ms = t - s.start;
    if (Math.abs(s.turned) >= ROTATE_MIN_DEG) {
      // Screen y points down, so a growing angle is clockwise to the eye.
      events.push({ type: 'rotate', t, degrees: Math.round(Math.abs(s.turned)), clockwise: s.turned > 0, ms });
    } else if (!s.held && ms <= FLICK_MAX_MS) {
      events.push({ type: 'flick', t, dir: direction8(s.peak), ms });
    }
    this.trip = null;
    return events;
  }
}
