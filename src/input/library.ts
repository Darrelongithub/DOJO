import type { Aim, LibraryMove, Way } from '../config/library';
import type { Facing, MoveMod } from '../config/moves';
import type { Button, Vec } from '../contracts/input';
import { MoveReader, TURNS, names, turn } from './moves';
import type { Outcome } from './moves';

/** Longest gap between Square or Circle and Cross. All times here are our guesses, not EA's. */
const FAKE_MS = 600;
/** The left stick may land this long after Cross. */
const AIM_MS = 250;
const TWICE_MS = 500;
const TAP_MS = 250;
const HELD_MS = 200;
const PUSH_MS = 300;
const OUT = 0.65;

type Held = ReadonlySet<Button>;
interface Part { step(t: number, left: Vec, right: Vec, held: Held): Outcome | null }
const good = (t: number): Outcome => ({ ok: true, t });
const bad = (t: number, tip: string): Outcome => ({ ok: false, t, performed: null, tip });

/** R2 is the sprint button, so it only counts against you where a move uses it. */
const shoulders = (held: Held, want: readonly MoveMod[]): MoveMod[] => (['l1', 'r1', 'l2', 'r2'] as const).filter((m) => held.has(m) && (m !== 'r2' || want.includes('r2')));
function wrongMods(held: Held, want: readonly MoveMod[]): string | null {
  const have = shoulders(held, want);
  const missing = want.filter((m) => !have.includes(m));
  if (missing.length) return `Hold ${names(missing)} first.`;
  const extra = have.filter((m) => !want.includes(m));
  return extra.length ? `Let go of ${names(extra)}.` : null;
}

const ANGLE: Record<Exclude<Aim, 'any'>, number> = { U: -90, UR: -45, R: 0, D: 90, back: 90, L: 180, UL: -135 };
const AIM_WORDS: Record<Aim, string> = { U: 'forward', UR: 'forward and right', R: 'right', D: 'back', back: 'back the way you came', L: 'left', UL: 'forward and left', any: 'any way' };
/** Within 40 degrees, which leaves a little overlap between a side and its corners. */
function aimed(v: Vec, aim: Aim): boolean {
  if (Math.hypot(v.x, v.y) < OUT) return false;
  if (aim === 'any') return true;
  const off = Math.abs((Math.atan2(v.y, v.x) * 180) / Math.PI - ANGLE[aim]) % 360;
  return Math.min(off, 360 - off) <= 40;
}

class SticksPart implements Part {
  private readonly readers: MoveReader[];
  private readonly failed: Extract<Outcome, { ok: false }>[] = [];
  constructor(private readonly way: Extract<Way, { kind: 'stick' }>, facing: Facing) {
    this.readers = way.codes.map((code) => { const r = new MoveReader(); r.begin({ code, mods: way.mods }, facing); return r; });
  }
  step(t: number, left: Vec, right: Vec, held: Held): Outcome | null {
    const mods = new Set(shoulders(held, this.way.mods));
    for (const r of this.readers) {
      const out = r.step(t, left, right, mods);
      // R2 on top turns this one into the kneeling header.
      if (out?.ok && this.way.codes[0] === 'U' && this.way.mods.join() === 'l2' && held.has('r2')) return bad(t, 'Let go of R2. That makes it a kneeling header.');
      if (out?.ok) return out;
      if (out) this.failed.push(out);
    }
    if (this.failed.length < this.readers.length) return null;
    // Of several sides, explain the one you came closest to.
    const vague = (tip: string): number => (tip.startsWith('The stick went') ? 2 : tip === 'Wrong side.' ? 1 : 0);
    const best = [...this.failed].sort((a, b) => vague(a.tip) - vague(b.tip))[0];
    return best ? { ...best, t } : null;
  }
}

class FakePart implements Part {
  private before: Held | null = null;
  private kickAt: number | null = null;
  private crossAt: number | null = null;
  constructor(private readonly way: Extract<Way, { kind: 'fake' }>, private readonly quarters: number) {}
  step(t: number, leftRaw: Vec, _right: Vec, held: Held): Outcome | null {
    const pressed = (b: Button): boolean => held.has(b) && this.before?.has(b) === false;
    const { mods, aim } = this.way;
    const kick = pressed('square') || pressed('circle');
    const cross = pressed('cross');
    this.before = new Set(held);
    if (this.crossAt === null) {
      if (kick) this.kickAt = t;
      if (cross) {
        if (this.kickAt === null) return bad(t, 'Square or Circle first, then Cross.');
        // With no other shoulder button, holding R2 turns it into a fake pass.
        const tip = wrongMods(held, mods) ?? (!mods.length && held.has('r2') ? 'Let go of R2. That makes it a fake pass.' : null);
        if (tip) return bad(t, tip);
        this.crossAt = t;
      } else if (this.kickAt !== null && t - this.kickAt > FAKE_MS) return bad(t, 'Press Cross straight after, before the kick comes.');
    }
    if (this.crossAt === null) return null;
    if (!aim || aimed(turn(leftRaw, -this.quarters), aim)) return good(t);
    return t - this.crossAt > AIM_MS ? bad(t, `Push the left stick ${AIM_WORDS[aim]} as you press Cross.`) : null;
  }
}

class ClickPart implements Part {
  private before = true;
  private first: number | null = null;
  constructor(private readonly way: Extract<Way, { kind: 'click' }>, private readonly quarters: number) {}
  step(t: number, leftRaw: Vec, _right: Vec, held: Held): Outcome | null {
    const now = held.has('r3');
    const click = now && !this.before;
    this.before = now;
    if (click) {
      const tip = wrongMods(held, this.way.mods);
      if (tip) return bad(t, tip);
      if (this.way.pull && !aimed(turn(leftRaw, -this.quarters), 'D')) return bad(t, 'Hold the left stick back, then press R3.');
      if (this.way.times === 1 || this.first !== null) return good(t);
      this.first = t;
    }
    return this.first !== null && t - this.first > TWICE_MS ? bad(t, 'Press R3 twice, quickly.') : null;
  }
}

class ShouldersPart implements Part {
  private both: number | null = null;
  private touched = false;
  constructor(private readonly way: Extract<Way, { kind: 'shoulders' }>) {}
  step(t: number, _left: Vec, _right: Vec, held: Held): Outcome | null {
    const { hold, then, tap } = this.way;
    const a = held.has(hold);
    const b = held.has(then);
    if (this.both === null) {
      if (a && b) { this.both = t; return null; }
      if (tap && b) return bad(t, `Hold ${names([hold])} first.`);
      if (a || b) this.touched = true;
      else if (this.touched) return bad(t, `You need ${names([hold])} and ${names([then])} together.`);
      return null;
    }
    const lasted = t - this.both;
    if (tap) return !b ? (a ? good(t) : bad(t, `Keep ${names([hold])} held.`)) : lasted > TAP_MS ? bad(t, `Only tap ${names([then])}.`) : null;
    return !a || !b ? bad(t, 'Keep both held until the ball comes.') : lasted >= HELD_MS ? good(t) : null;
  }
}

class PushPart implements Part {
  /** Running forward when the question comes does not count: push again. */
  private armed = false;
  private since: number | null = null;
  constructor(private readonly quarters: number) {}
  step(t: number, leftRaw: Vec): Outcome | null {
    const v = turn(leftRaw, -this.quarters);
    const up = aimed(v, 'U');
    if (!up) {
      this.armed = true;
      if (this.since !== null) return bad(t, 'Too short. Keep the stick there.');
      return Math.hypot(v.x, v.y) >= 0.9 ? bad(t, 'Push the left stick forward.') : null;
    }
    if (!this.armed) return null;
    this.since ??= t;
    return t - this.since >= PUSH_MS ? good(t) : null;
  }
}

/** Watches the pad for one asked-for move from the library, whatever it is made of. */
export class LibraryReader {
  private parts: Part[] = [];

  begin(move: Pick<LibraryMove, 'ways'>, facing: Facing): void {
    this.parts = move.ways.map((w) => {
      switch (w.kind) {
        case 'stick': return new SticksPart(w, facing);
        case 'fake': return new FakePart(w, TURNS[facing]);
        case 'click': return new ClickPart(w, TURNS[facing]);
        case 'shoulders': return new ShouldersPart(w);
        case 'push': return new PushPart(TURNS[facing]);
      }
    });
  }

  /** `held` is every button that is down. */
  step(t: number, left: Vec, right: Vec, held: Held): Outcome | null {
    // Where a move can be done two ways, each only reacts to its own buttons, so the first verdict is about the one you tried.
    for (const p of this.parts) {
      const out = p.step(t, left, right, held);
      if (out) { this.parts = []; return out; }
    }
    return null;
  }
}
