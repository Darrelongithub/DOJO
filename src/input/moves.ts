import type { Vec } from '../contracts/input';
import { MOVES } from '../config/moves';
import type { Facing, Move, MoveMod } from '../config/moves';

const OUT = 0.65;
const HOME = 0.35;
/** Longer than this away from the centre and a flick becomes a hold. Our guess, not EA's number. */
export const STICK_HOLD_MS = 200;
/** A shoulder button may land this long after the stick moves and still count. */
const MOD_GRACE_MS = 40;
const SETTLE_MS = 250;
const UNFINISHED_MS = 600;
const HOLD_GAP_MS = 400;

type Side = 'U' | 'R' | 'D' | 'L';
/** Quarter turns clockwise from "up the screen". */
export const TURNS: Record<Facing, number> = { up: 0, right: 1, left: 3 };
export function turn(v: Vec, quarters: number): Vec {
  let { x, y } = v;
  for (let i = 0; i < (quarters + 4) % 4; i++) [x, y] = [-y, x];
  return { x, y };
}
const near = (v: Vec): Side => (Math.abs(v.x) > Math.abs(v.y) ? (v.x > 0 ? 'R' : 'L') : v.y > 0 ? 'D' : 'U');
/** Only within 35 degrees of an axis, so a sweep passes clearly from one side to the next. */
const axis = (v: Vec): Side | null => (Math.max(Math.abs(v.x), Math.abs(v.y)) >= 0.82 * Math.hypot(v.x, v.y) ? near(v) : null);

interface Trip { path: string; start: number; end: number | null; held: boolean; peak: Vec }
export type Outcome = { ok: true; t: number } | { ok: false; t: number; performed: string | null; tip: string };

const text = (p: Trip): string => p.path + (p.held && p.path.length === 1 ? '_' : '');
const SAY: Record<string, string> = { U: 'forward', R: 'right', D: 'back', L: 'left' };
const names = (mods: MoveMod[]): string => mods.map((m) => m.toUpperCase()).join(' + ');

/** Watches both sticks for one asked-for skill move and says exactly how it went wrong. */
export class MoveReader {
  private want: Move | null = null;
  private quarters = 0;
  private trips: Trip[] = [];
  private open: Trip | null = null;
  private left: Side | null | undefined;
  private mods = new Set<MoveMod>();
  private lastAt = 0;

  begin(move: Move, facing: Facing): void {
    this.want = move; this.quarters = TURNS[facing]; this.trips = []; this.open = null; this.left = undefined; this.mods.clear();
  }

  step(t: number, leftRaw: Vec, rightRaw: Vec, held: ReadonlySet<MoveMod>): Outcome | null {
    if (!this.want) return null;
    this.readRight(t, turn(rightRaw, -this.quarters));
    this.readLeft(t, turn(leftRaw, -this.quarters), held);
    const first = this.trips[0];
    if (!first) return null;
    if (t - first.start <= MOD_GRACE_MS) for (const m of held) this.mods.add(m);
    const result = this.judge(t, this.want, first);
    if (result) this.want = null;
    return result;
  }

  private readRight(t: number, v: Vec): void {
    const mag = Math.hypot(v.x, v.y);
    if (!this.open) {
      if (mag < OUT) return;
      this.open = { path: axis(v) ?? '', start: t, end: null, held: false, peak: v };
      this.trips.push(this.open);
      return;
    }
    const p = this.open;
    if (mag < HOME) {
      if (!p.path) p.path = near(p.peak);
      p.end = t; this.lastAt = t; this.open = null;
      return;
    }
    if (mag > Math.hypot(p.peak.x, p.peak.y)) p.peak = v;
    const a = mag >= OUT ? axis(v) : null;
    if (a && a !== p.path.at(-1)) p.path += a;
    if (t - p.start >= STICK_HOLD_MS) { p.held = true; if (!p.path) p.path = near(p.peak); }
  }

  /** Running forward while you do a move is normal, so the left stick only counts where a move uses it. */
  private readLeft(t: number, v: Vec, held: ReadonlySet<MoveMod>): void {
    const mag = Math.hypot(v.x, v.y);
    const now = mag >= OUT ? axis(v) : mag < HOME ? null : this.left;
    const before = this.left;
    this.left = now;
    if (before === undefined || !now || now === before || now === 'U') return;
    const last = this.trips.at(-1);
    const afterHold = last?.held === true && last.end !== null && t - last.end <= HOLD_GAP_MS;
    const dragging = now === 'D' && ((held.has('l1') && held.has('r1')) || this.want?.code.startsWith('l') === true);
    if (!this.open && !afterHold && !dragging) return;
    this.trips.push({ path: `l${now}`, start: t, end: t, held: false, peak: v });
    this.lastAt = t;
  }

  private judge(t: number, want: Move, first: Trip): Outcome | null {
    const parts = want.code.split(',');
    const done = this.trips.map(text).join(',') === want.code;
    const last = parts.at(-1) ?? '';
    const flick = last.length === 1;
    if (done && !(flick && this.open)) {
      // Let the shoulder button's grace run out before deciding it is missing.
      if (!want.mods.every((m) => this.mods.has(m)) && t - first.start <= MOD_GRACE_MS) return null;
      if (want.mods.length === this.mods.size && want.mods.every((m) => this.mods.has(m))) return { ok: true, t };
      return this.fail(t, want);
    }
    const possible = this.trips.length <= parts.length && this.trips.every((p, i) => {
      const part = parts[i] ?? '';
      if (p !== this.open) return text(p) === part;
      return part.replace('_', '').startsWith(p.path) && !(p.held && part.length === 1);
    });
    const quiet = this.open ? 0 : t - this.lastAt;
    if (possible) return quiet > UNFINISHED_MS ? this.fail(t, want) : null;
    if (this.open ? this.open.held && t - this.open.start > STICK_HOLD_MS * 2 : quiet > SETTLE_MS) return this.fail(t, want);
    return null;
  }

  private fail(t: number, want: Move): Outcome {
    const did = this.trips.map(text).join(',');
    const same = (m: Move): boolean => m.code === did && m.mods.length === this.mods.size && m.mods.every((x) => this.mods.has(x));
    return { ok: false, t, performed: MOVES.find(same)?.id ?? null, tip: this.tip(want, did) };
  }

  private tip(want: Move, did: string): string {
    const missing = want.mods.filter((m) => !this.mods.has(m));
    if (did === want.code) return missing.length ? `Hold ${names(missing)} before you move the stick.` : `Let go of ${names([...this.mods].filter((m) => !want.mods.includes(m)))}.`;
    const flat = (s: string): string => s.replace(/[_,]/g, '');
    if (flat(did) === flat(want.code)) {
      if (did.split(',').length < want.code.split(',').length) return 'That was one sweep. Let the stick come back to the middle between flicks.';
      if (did.split(',').length > want.code.split(',').length) return 'You let go halfway. Sweep round the edge in one go.';
      return want.code.includes('_') ? 'Too short. Keep the stick there until the ball rolls.' : 'You held it too long. Flick and let go.';
    }
    if (flat(did) === flat(want.code).replace(/[LR]/g, (c) => (c === 'L' ? 'R' : 'L'))) return 'Wrong side.';
    if (flat(want.code).startsWith(flat(did))) return 'You stopped halfway.';
    const words = did.split(',').map((p) => (p.startsWith('l') ? 'left stick ' : '') + [...p.replace(/[l_]/g, '')].map((c) => SAY[c] ?? '').join(' round to '));
    return `The stick went ${words.join(', then ')}.`;
  }
}
