import { BUTTONS } from '../contracts/input';
import type { Button, Vec } from '../contracts/input';
import { s } from './dom';
import { shapePath } from './glyphs';

const STICK_R = 46;
const TRAVEL = 34;
const L: Vec = { x: 292, y: 300 };
const R: Vec = { x: 508, y: 300 };

/** Our own line-drawn pad. Only touches the DOM for values that changed. */
export class PadView {
  readonly el: SVGSVGElement;
  private parts = new Map<Button, SVGElement>();
  private shown = new Map<string, string>();
  private fills = new Map<Button, SVGElement>();
  private knobs: Record<'left' | 'right', SVGElement>;
  private rings: SVGElement[] = [];

  constructor() {
    const btn = (b: Button, shape: SVGElement, ...extra: SVGElement[]): SVGGElement => {
      const g = s('g', { class: 'btn' }, shape, ...extra); this.parts.set(b, g); return g;
    };
    const round = (b: Button, x: number, y: number, r: number): SVGGElement =>
      btn(b, s('circle', { cx: x, cy: y, r }), s('path', { d: shapePath(b) ?? '', transform: `translate(${x - 18} ${y - 18}) scale(1.5)`, class: 'mark' }));
    const label = (t: string, x: number, y: number): SVGTextElement => s('text', { x, y, 'text-anchor': 'middle', class: 'padtext' }, t);
    const pill = (b: Button, t: string, x: number, y: number, w: number, hgt: number): SVGGElement =>
      btn(b, s('rect', { x, y, width: w, height: hgt, rx: 9 }), label(t, x + w / 2, y + hgt / 2 + 7));
    const trigger = (b: Button, t: string, x: number): SVGGElement => {
      const fill = s('rect', { x, y: 12, width: 110, height: 50, class: 'depth', transform: 'scale(1 0)' });
      this.fills.set(b, fill);
      const id = `clip-${b}`;
      return s('g', {}, s('clipPath', { id }, s('rect', { x, y: 12, width: 110, height: 50, rx: 14 })),
        btn(b, s('rect', { x, y: 12, width: 110, height: 50, rx: 14 }), s('g', { 'clip-path': `url(#${id})` }, fill), label(t, x + 55, 45)));
    };
    const stick = (b: Button, at: Vec): [SVGGElement, SVGGElement] => {
      const ring = s('circle', { cx: at.x, cy: at.y, r: 0, class: 'dead' });
      this.rings.push(ring);
      const knob = s('g', { class: 'knob' }, btn(b, s('circle', { cx: at.x, cy: at.y, r: 30 })));
      return [s('g', {}, s('circle', { cx: at.x, cy: at.y, r: STICK_R + 6, class: 'well' }), knob, ring), knob];
    };
    const [ls, lk] = stick('l3', L);
    const [rs, rk] = stick('r3', R);
    this.knobs = { left: lk, right: rk };

    this.el = s('svg', { viewBox: '0 0 800 470', class: 'pad', role: 'img', 'aria-label': 'Live controller view' },
      trigger('l2', 'L2', 130), trigger('r2', 'R2', 560),
      pill('l1', 'L1', 130, 72, 110, 30), pill('r1', 'R1', 560, 72, 110, 30),
      s('path', { class: 'body', d: 'M205 112H595C668 112 702 158 718 226L748 366C760 428 706 462 664 424L596 358H204L136 424C94 462 40 428 52 366L82 226C98 158 132 112 205 112Z' }),
      btn('touch', s('rect', { x: 298, y: 128, width: 204, height: 92, rx: 12 })),
      pill('share', 'SHARE', 218, 122, 68, 26), pill('options', 'OPTIONS', 514, 122, 76, 26),
      round('up', 178, 180, 21), round('down', 178, 264, 21), round('left', 136, 222, 21), round('right', 220, 222, 21),
      round('triangle', 622, 176, 24), round('cross', 622, 268, 24), round('square', 576, 222, 24), round('circle', 668, 222, 24),
      btn('ps', s('circle', { cx: 400, cy: 312, r: 15 })), ls, rs);
  }

  update(values: readonly number[], left: Vec, right: Vec, deadzone: number): void {
    BUTTONS.forEach((b, i) => {
      const v = values[i] ?? 0;
      const el = this.parts.get(b);
      if (el) this.set(b, v >= 0.25 ? 'btn on' : 'btn', (x) => { el.setAttribute('class', x); });
      const fill = this.fills.get(b);
      if (fill) this.set(`${b}-depth`, `translate(0 ${(62 * (1 - v)).toFixed(1)}) scale(1 ${v.toFixed(3)})`, (x) => { fill.setAttribute('transform', x); });
    });
    for (const [k, v] of [['left', left], ['right', right]] as const) {
      this.set(k, `translate(${(v.x * TRAVEL).toFixed(1)} ${(v.y * TRAVEL).toFixed(1)})`, (x) => { this.knobs[k].setAttribute('transform', x); });
    }
    this.set('dead', (deadzone * TRAVEL).toFixed(1), (x) => { for (const r of this.rings) r.setAttribute('r', x); });
  }

  private set(key: string, value: string, write: (v: string) => void): void {
    if (this.shown.get(key) !== value) { this.shown.set(key, value); write(value); }
  }
}
