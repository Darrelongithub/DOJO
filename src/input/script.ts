import { BUTTONS } from '../contracts/input';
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
    case 'tap': return [rest, { ms: 80, down: [b.button] }, rest];
    case 'state': return [rest, { ms: b.minHoldMs + 200, down: b.hold, left: b.stick === 'moved' ? RIGHT : CENTRE }, rest];
    case 'rightStick': return [rest, { ms: 80, right: RIGHT }, rest];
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
