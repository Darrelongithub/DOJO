import { BUTTONS } from '../contracts/input';
import type { Aim, Way } from '../config/library';
import type { Facing, Move } from '../config/moves';
import { TURNS, turn } from './moves';
import type { Binding, Button, PadFrame, Vec } from '../contracts/input';

/** A stretch of time with a fixed pad state. Used by the fake pad and the tests. */
export interface Segment { ms: number; down?: Button[]; left?: Vec; right?: Vec }

const CENTRE: Vec = { x: 0, y: 0 };
const RIGHT: Vec = { x: 1, y: 0 };

export function frameAt(t: number, s: Segment | undefined): PadFrame {
  return { t, buttons: BUTTONS.map((b) => (s?.down?.includes(b) ? 1 : 0)), left: s?.left ?? CENTRE, right: s?.right ?? CENTRE };
}

/** Clean inputs that should produce exactly this binding. */
export function perform(b: Binding): Segment[] {
  const rest = { ms: 60 };
  switch (b.type) {
    case 'press': return [rest, ...(b.mods.length ? [{ ms: 60, down: [...b.mods] }] : []), { ms: 100, down: [...b.mods, b.button] }, rest];
    case 'sequence': {
      const left = b.needsDirection ? RIGHT : CENTRE;
      return [rest, { ms: 100, down: [b.first], left }, { ms: 80, left }, { ms: 100, down: [b.then], left }, rest];
    }
    case 'tap': return [rest, { ms: 80, down: b.and ? [b.button, b.and] : [b.button] }, rest];
    case 'state': return [rest, { ms: b.minHoldMs + 200, down: b.hold, left: b.stick === 'moved' ? RIGHT : CENTRE }, rest];
    case 'rightStick': return [rest, { ms: 80, right: RIGHT }, rest];
  }
}

const AIM: Record<string, Vec> = { U: { x: 0, y: -1 }, R: { x: 1, y: 0 }, D: { x: 0, y: 1 }, L: { x: -1, y: 0 } };
/** Clean stick work for a skill move, as if the player faces that way. */
export function performMove(m: Pick<Move, 'mods' | 'code'>, facing: Facing = 'up'): Segment[] {
  const at = (deg: number): Vec => turn({ x: Math.cos(deg), y: Math.sin(deg) }, TURNS[facing]);
  const aim = (c: string): Vec => turn(AIM[c] ?? CENTRE, TURNS[facing]);
  const down: Button[] = [...m.mods];
  const out: Segment[] = [{ ms: 60 }, { ms: 60, down }];
  for (const part of m.code.replace('O', 'URDLU').split(',')) {
    if (part.startsWith('l')) { out.push({ ms: 80, down, left: aim(part.slice(1)) }); continue; }
    const sides = [...part.replace('_', '')];
    out.push({ ms: part.endsWith('_') ? 240 : sides.length > 1 ? 16 : 60, down, right: aim(sides[0] ?? 'U') });
    for (let i = 1; i < sides.length; i++) {
      const a = AIM[sides[i - 1] ?? ''] ?? CENTRE;
      const b = AIM[sides[i] ?? ''] ?? CENTRE;
      const from = Math.atan2(a.y, a.x);
      const by = Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
      for (let k = 1; k <= 6; k++) out.push({ ms: 12, down, right: at(from + (by * k) / 6) });
    }
    out.push({ ms: 40, down });
  }
  return [...out, { ms: 60 }];
}

const CORNER = Math.SQRT1_2;
const AIMS: Record<Aim, Vec> = { U: { x: 0, y: -1 }, R: RIGHT, D: { x: 0, y: 1 }, L: { x: -1, y: 0 }, UL: { x: -CORNER, y: -CORNER }, UR: { x: CORNER, y: -CORNER }, any: RIGHT, back: { x: 0, y: 1 } };
/** Clean input for one way of doing a library move. `side` picks between alternatives. */
export function performWay(w: Way, facing: Facing = 'up', side = 0): Segment[] {
  const rest = { ms: 60 };
  const aim = (a: Aim): Vec => turn(AIMS[a], TURNS[facing]);
  switch (w.kind) {
    case 'stick': return performMove({ code: w.codes[side] ?? '', mods: w.mods }, facing);
    case 'fake': {
      const left = w.aim ? aim(w.aim) : CENTRE;
      return [rest, { ms: 60, down: w.mods }, { ms: 80, down: [...w.mods, side ? 'circle' : 'square'] }, { ms: 40, down: w.mods, left }, { ms: 80, down: [...w.mods, 'cross'], left }, rest];
    }
    case 'click': {
      const left = w.pull ? aim('D') : CENTRE;
      const click: Segment[] = [{ ms: 60, down: [...w.mods, 'r3'], left }, { ms: 80, down: w.mods, left }];
      return [rest, { ms: 60, down: w.mods, left }, ...click, ...(w.times === 2 ? click : []), rest];
    }
    case 'shoulders': return [rest, { ms: 60, down: [w.hold] }, { ms: w.tap ? 100 : 260, down: [w.hold, w.then] }, { ms: 60, down: [w.hold] }, rest];
    case 'push': return [rest, { ms: 360, left: aim('U') }, rest];
  }
}

/** Full circle of the right stick. */
export function rotateStick(ms: number, clockwise = true): Segment[] {
  const n = 24;
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * 2 * Math.PI * (clockwise ? 1 : -1);
    return { ms: ms / (n + 1), right: { x: Math.cos(a), y: Math.sin(a) } };
  });
}
