import { expect, it } from 'vitest';
import { BUTTONS } from '../src/contracts/input';
import { mappingSchema, RemapWizard, snapshot, STANDARD, toFrame, WIZARD_STEPS } from '../src/input/mapping';
import type { Snapshot } from '../src/input/mapping';

/** Like a DS4 on a plain Linux HID driver: scrambled buttons, triggers and D-pad on axes. */
class OddPad {
  buttons = Array.from({ length: 13 }, () => 0);
  axes = [0, 0, 0, 0, 0, 0, 0, 0]; // lx ly l2 rx ry r2 hatx haty; triggers read 0 until first moved
  snap(): Snapshot { return { buttons: [...this.buttons], axes: [...this.axes] }; }
}
const order = ['square', 'cross', 'circle', 'triangle', 'l1', 'r1', '-', '-', 'share', 'options', 'l3', 'r3'];

function push(p: OddPad, name: string, on: boolean): void {
  const axis: Record<string, [number, number, number]> = {
    l2: [2, 1, -1], r2: [5, 1, -1], up: [7, -1, 0], down: [7, 1, 0], left: [6, -1, 0], right: [6, 1, 0],
    lx: [0, 1, 0], ly: [1, 1, 0], rx: [3, 1, 0], ry: [4, 1, 0],
  };
  const a = axis[name];
  if (a) p.axes[a[0]] = on ? a[1] : a[2]; else p.buttons[order.indexOf(name)] = Number(on);
}

it('wizard learns an odd pad, including triggers that lie about their rest position', () => {
  const p = new OddPad();
  const w = new RemapWizard();
  let t = 0;
  const wait = (ms: number): void => { for (const end = t + ms; t < end; t += 8) w.step(t, p.snap()); };
  wait(300);
  for (const s of WIZARD_STEPS) {
    const name = s.kind === 'button' ? s.button : s.axis;
    push(p, name, true); wait(100); push(p, name, false); wait(500);
  }
  expect(w.done).toBe(true);
  expect(mappingSchema.safeParse(w.mapping).success).toBe(true);
  expect(toFrame(0, p.snap(), w.mapping).buttons.every((b) => b === 0)).toBe(true);
  for (const b of BUTTONS.slice(0, 16)) {
    push(p, b, true);
    expect(toFrame(0, p.snap(), w.mapping).buttons.map((v, i) => (v ? BUTTONS[i] : '')).filter(Boolean)).toEqual([b]);
    push(p, b, false);
  }
  push(p, 'ry', true);
  expect(toFrame(0, p.snap(), w.mapping).right).toEqual({ x: 0, y: 1 });
});

it('reads a single-axis D-pad, diagonals included', () => {
  const m = { buttons: { up: { type: 'hat', index: 0, at: -1 }, right: { type: 'hat', index: 0, at: -3 / 7 } }, axes: {} } as const;
  const at = (v: number): number[] => { const f = toFrame(0, { buttons: [], axes: [v] }, m).buttons; return [f[12] ?? 9, f[15] ?? 9]; };
  expect(at(-1)).toEqual([1, 0]);
  expect(at(-5 / 7)).toEqual([1, 1]);
  expect(at(-3 / 7)).toEqual([0, 1]);
  expect(at(1)).toEqual([1, 0]);
  expect(at(9 / 7)).toEqual([0, 0]);
});

it('survives short pads and junk values', () => {
  const s = snapshot({ buttons: [{ value: NaN, pressed: false }, { value: 0, pressed: true }], axes: [NaN, 5] });
  const f = toFrame(0, s, STANDARD);
  expect(f.buttons).toHaveLength(BUTTONS.length);
  expect(f.buttons.slice(0, 3)).toEqual([0, 1, 0]);
  expect([f.left, f.right]).toEqual([{ x: 0, y: 1 }, { x: 0, y: 0 }]);
});
