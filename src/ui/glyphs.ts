import type { Binding, Button } from '../contracts/input';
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
      case 'tap': return [note('tap'), glyph(b.button)];
      case 'state': return [note('hold'), ...plus(b.hold), ...(b.stick === 'moved' ? [note('+ left stick')] : b.stick === 'neutral' ? [note('stick centred')] : [])];
      case 'rightStick': return [note('right stick')];
    }
  })();
  return h('span', { class: 'prompt' }, ...parts);
}
