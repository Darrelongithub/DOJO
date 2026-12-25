import { z } from 'zod';
import { BUTTONS } from '../contracts/input';
import type { Button, PadFrame } from '../contracts/input';

const sourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('button'), index: z.number().int().min(0).max(63) }),
  /** Triggers and D-pads sometimes arrive as axes: reads 0 at `rest`, 1 at `full`. */
  z.object({ type: z.literal('axis'), index: z.number().int().min(0).max(31), rest: z.number(), full: z.number() }),
  /** One axis carrying all eight D-pad directions as evenly spaced values, resting outside -1..1. */
  z.object({ type: z.literal('hat'), index: z.number().int().min(0).max(31), at: z.number() }),
]);
export type Source = z.infer<typeof sourceSchema>;
const axisSchema = z.object({ index: z.number().int().min(0).max(31), sign: z.union([z.literal(1), z.literal(-1)]) });
export const STICK_AXES = ['lx', 'ly', 'rx', 'ry'] as const;
export type StickAxis = (typeof STICK_AXES)[number];

export const mappingSchema = z.object({
  buttons: z.partialRecord(z.enum(BUTTONS), sourceSchema),
  axes: z.partialRecord(z.enum(STICK_AXES), axisSchema),
});
export type PadMapping = z.infer<typeof mappingSchema>;

/** The parts of a browser Gamepad we read. */
export interface RawPad { buttons: readonly { value: number; pressed: boolean }[]; axes: readonly number[] }
export interface Snapshot { buttons: number[]; axes: number[] }

export const STANDARD: PadMapping = {
  buttons: Object.fromEntries(BUTTONS.map((b, index) => [b, { type: 'button', index }])) as PadMapping['buttons'],
  axes: { lx: { index: 0, sign: 1 }, ly: { index: 1, sign: 1 }, rx: { index: 2, sign: 1 }, ry: { index: 3, sign: 1 } },
};

const finite = (n: number | undefined): number => (n !== undefined && Number.isFinite(n) ? n : 0);
const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

export function snapshot(pad: RawPad): Snapshot {
  return {
    buttons: pad.buttons.map((b) => Math.max(clamp01(finite(b.value)), b.pressed ? Number(!b.value) : 0)),
    axes: pad.axes.map((a) => finite(a)),
  };
}

const HAT_STEP = 2 / 7;
function readSource(s: Snapshot, src: Source | undefined): number {
  if (!src) return 0;
  if (src.type === 'button') return s.buttons[src.index] ?? 0;
  const v = s.axes[src.index];
  if (v === undefined) return 0;
  if (src.type === 'axis') return clamp01((v - src.rest) / (src.full - src.rest || 1));
  if (Math.abs(v) > 1.05) return 0;
  const d = Math.abs(v - src.at);
  // Diagonals sit one step either side, wrapping from the last value back to the first.
  return Math.min(d, 8 * HAT_STEP - d) <= HAT_STEP * 1.2 ? 1 : 0;
}

export function toFrame(t: number, s: Snapshot, m: PadMapping): PadFrame {
  const axis = (k: StickAxis): number => {
    const a = m.axes[k];
    return a ? Math.max(-1, Math.min(1, (s.axes[a.index] ?? 0) * a.sign)) : 0;
  };
  return { t, buttons: BUTTONS.map((b) => readSource(s, m.buttons[b])), left: { x: axis('lx'), y: axis('ly') }, right: { x: axis('rx'), y: axis('ry') } };
}

export type WizardStep = { kind: 'button'; button: Button } | { kind: 'axis'; axis: StickAxis };
export const WIZARD_STEPS: readonly WizardStep[] = [
  ...BUTTONS.slice(0, 16).map((button) => ({ kind: 'button', button }) as const),
  ...STICK_AXES.map((axis) => ({ kind: 'axis', axis }) as const),
];

const SETTLE_MS = 150;

/** "Press this button" capture. Feed it samples; it learns each control's rest and full positions. */
export class RemapWizard {
  readonly mapping: PadMapping = { buttons: {}, axes: {} };
  index = 0;
  private rest: Snapshot | null = null;
  private quietSince: number | null = null;
  private prev: Snapshot | null = null;
  private found: { kind: 'button' | 'axis'; index: number; rest: number; far: number; released: boolean } | null = null;

  get current(): WizardStep | null { return WIZARD_STEPS[this.index] ?? null; }
  get done(): boolean { return this.index >= WIZARD_STEPS.length; }
  /** True once the control moved and we are waiting for it to be let go. */
  get waitingForRelease(): boolean { return this.found !== null; }

  skip(): void { if (!this.done) this.next(); }

  step(t: number, s: Snapshot): void {
    if (this.done) return;
    const still = this.prev !== null && maxChange(this.prev, s) < 0.05;
    this.prev = s;
    if (!still) this.quietSince = null;
    else this.quietSince ??= t;
    const settled = this.quietSince !== null && t - this.quietSince >= SETTLE_MS;

    if (!this.rest) {
      if (settled && !s.buttons.some((b) => b > 0.5)) this.rest = s;
      return;
    }
    if (!this.found) { this.detect(s, this.rest); return; }

    const f = this.found;
    const v = (f.kind === 'button' ? s.buttons : s.axes)[f.index] ?? 0;
    if (!f.released) {
      if (Math.abs(v - f.far) > 0.5) f.released = true;
      else if (Math.abs(v - f.rest) > Math.abs(f.far - f.rest)) f.far = v;
      return;
    }
    if (!settled) return;
    // Rest is read again here: Linux reports 0 for a trigger axis until its first movement, then -1.
    this.save(f.kind, f.index, v, f.far);
    this.next();
    this.rest = s;
  }

  private detect(s: Snapshot, rest: Snapshot): void {
    const step = this.current;
    let best = 0.5;
    const scan = (kind: 'button' | 'axis', now: number[], was: number[]): void => now.forEach((v, index) => {
      const change = Math.abs(v - (was[index] ?? 0));
      if (change > best) { best = change; this.found = { kind, index, rest: was[index] ?? 0, far: v, released: false }; }
    });
    // Analog triggers often report both a button and an axis. For buttons, prefer whichever is the button.
    if (step?.kind === 'button') scan('button', s.buttons, rest.buttons);
    if (!this.found) scan('axis', s.axes, rest.axes);
  }

  private save(kind: 'button' | 'axis', index: number, rest: number, far: number): void {
    const step = this.current;
    if (step?.kind === 'axis') this.mapping.axes[step.axis] = { index, sign: far > rest ? 1 : -1 };
    else if (step) {
      this.mapping.buttons[step.button] = kind === 'button' ? { type: 'button', index }
        : Math.abs(rest) > 1.05 ? { type: 'hat', index, at: far }
          : { type: 'axis', index, rest, full: far };
    }
  }

  private next(): void { this.index++; this.found = null; this.rest = null; this.quietSince = null; }
}

function maxChange(a: Snapshot, b: Snapshot): number {
  const d = (x: number[], y: number[]): number => x.reduce((m, v, i) => Math.max(m, Math.abs(v - (y[i] ?? 0))), 0);
  return Math.max(d(a.buttons, b.buttons), d(a.axes, b.axes));
}
