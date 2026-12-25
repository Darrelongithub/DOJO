import type { Binding, Button } from '../contracts/input';
import type { Aim, LibraryMove, Way } from '../config/library';
import type { Facing, MoveMod } from '../config/moves';
import { TURNS } from '../input/moves';
import { h, s } from './dom';

export const BUTTON_NAMES: Record<Button, string> = {
  cross: 'Cross', circle: 'Circle', square: 'Square', triangle: 'Triangle', l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2',
  share: 'Share', options: 'Options', l3: 'L3', r3: 'R3', up: 'D-pad up', down: 'D-pad down', left: 'D-pad left', right: 'D-pad right',
  ps: 'PS button', touch: 'Touchpad click',
};
const SHAPES: Partial<Record<Button, string>> = {
  cross: 'M7 7 17 17M17 7 7 17', circle: 'M12 6.2a5.8 5.8 0 1 0 .01 0Z', square: 'M7 7h10v10H7Z', triangle: 'M12 5.8 18 16.5H6Z',
  up: 'M12 6v12M7 11l5-5 5 5', down: 'M12 18V6M7 13l5 5 5-5', left: 'M6 12h12M11 7l-5 5 5 5', right: 'M18 12H6M13 7l5 5-5 5',
};
export function shapePath(b: Button): string | undefined { return SHAPES[b]; }

/** A button prompt, drawn in code. */
export function glyph(b: Button): HTMLElement {
  const d = SHAPES[b];
  const label = { role: 'img', 'aria-label': BUTTON_NAMES[b] };
  return d ? h('span', { class: 'glyph', ...label }, s('svg', { viewBox: '0 0 24 24' }, s('path', { d })))
    : h('span', { class: 'glyph wide', ...label }, BUTTON_NAMES[b]);
}

export function prompt(b: Binding): HTMLElement {
  const note = (t: string): HTMLElement => h('span', { class: 'note' }, t);
  const plus = (list: Button[]): Node[] => list.flatMap((x, i) => (i ? [note('+'), glyph(x)] : [glyph(x)]));
  const parts: Node[] = (() => {
    switch (b.type) {
      case 'press': return plus([...b.mods, b.button]);
      case 'sequence': return [glyph(b.first), note('then'), glyph(b.then), ...(b.needsDirection ? [note('+ direction')] : [])];
      case 'tap': return [note('tap'), ...plus(b.and ? [b.button, b.and] : [b.button])];
      case 'state': return [note('hold'), ...plus(b.hold), ...(b.stick === 'moved' ? [note('+ left stick')] : b.stick === 'neutral' ? [note('stick centred')] : [])];
      case 'rightStick': return [note('right stick')];
    }
  })();
  return h('span', { class: 'prompt' }, ...parts);
}

/** 7 and 9 are the corners forward and left, forward and right. */
const DEG: Record<string, number> = { U: -90, R: 0, D: 90, L: 180, 7: -135, 9: -45 };
/** One stick, seen from above. A line is a flick, a line ending in a dot is a hold, a curve is a sweep round the edge. */
function stick(part: string, quarters: number, says?: string): HTMLElement {
  const isLeft = part.startsWith('l');
  const hold = part.endsWith('_');
  const sides = [...part.replace(/[l_]/g, '')];
  const xy = (deg: number, r: number): [number, number] => { const a = ((deg + quarters * 90) * Math.PI) / 180; return [50 + Math.cos(a) * r, 50 + Math.sin(a) * r]; };
  let deg = DEG[sides[0] ?? 'U'] ?? 0;
  const pts: [number, number][] = [[50, 50], xy(deg, 34)];
  sides.slice(1).forEach((c, i) => {
    let by = ((DEG[c] ?? 0) - deg) % 360;
    if (by > 180) by -= 360;
    if (by < -180) by += 360;
    // Doubling back would draw over itself, so each leg runs a little further in.
    for (let k = 1; k <= 10; k++) pts.push(xy(deg + (by * k) / 10, 34 - i * 4 - (k / 10) * 4));
    deg += by;
  });
  const end = pts.at(-1) ?? [50, 50];
  const prev = pts.at(-2) ?? [50, 50];
  const a = Math.atan2(end[1] - prev[1], end[0] - prev[0]);
  const wing = (d: number): string => `${end[0] - Math.cos(a + d) * 13} ${end[1] - Math.sin(a + d) * 13}`;
  return h('span', { class: 'stick' }, s('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' },
    s('circle', { class: 'rim', cx: 50, cy: 50, r: 46 }),
    s('path', { d: `M${pts.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}` }),
    hold ? s('circle', { class: 'dot', cx: end[0], cy: end[1], r: 9 }) : s('path', { d: `M${wing(0.6)}L${end[0]} ${end[1]}L${wing(-0.6)}` })),
  h('span', { class: 'note' }, says ?? `${isLeft ? 'left stick' : 'right stick'}${hold ? ', hold' : sides.length > 1 ? ', sweep' : ', flick'}`));
}

const AIMS: Record<Exclude<Aim, 'any'>, string> = { U: 'lU', R: 'lR', D: 'lD', L: 'lL', UL: 'l7', UR: 'l9', back: 'lD' };
function wayParts(w: Way, facing: Facing): Node[] {
  const note = (t: string): HTMLElement => h('span', { class: 'note' }, t);
  const q = TURNS[facing];
  const holding = (m: MoveMod[]): Node[] => (m.length ? [note('hold'), ...m.flatMap((b) => [glyph(b), note('+')])] : []);
  switch (w.kind) {
    case 'stick': {
      if (w.codes.length > 2) return [...holding(w.mods), note('right stick, flick any way')];
      return [...holding(w.mods), ...w.codes.flatMap((code, k) => [...(k ? [note('or')] : []), ...code.split(',').flatMap((p, i) =>
        [...(i ? [note('then')] : []), p === 'O' ? stick('URDLU', q, 'right stick, full circle') : stick(p, q)])])];
    }
    case 'fake': return [...holding(w.mods), glyph('square'), note('or'), glyph('circle'), note('then'), glyph('cross'),
      ...(!w.aim ? [] : w.aim === 'any' ? [note('+ left stick, any way')] : [note('+'), stick(AIMS[w.aim], q, w.aim === 'back' ? 'left stick, back' : 'left stick')])];
    case 'click': return [...holding(w.mods), ...(w.pull ? [stick('lD_', q)] : []), glyph('r3'), note(w.times === 2 ? 'press the stick in, twice' : 'press the stick in')];
    case 'shoulders': return w.tap ? [note('hold'), glyph(w.hold), note('tap'), glyph(w.then)] : [note('hold'), glyph(w.hold), note('+'), glyph(w.then)];
    case 'push': return [stick('lU_', q)];
  }
}
export function movePrompt(m: Pick<LibraryMove, 'ways'>, facing: Facing): HTMLElement {
  return h('span', { class: 'prompt move' }, ...m.ways.flatMap((w, i) => [...(i ? [h('span', { class: 'note' }, 'or')] : []), ...wayParts(w, facing)]));
}
