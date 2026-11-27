/**
 * Standard gamepad mapping → our BtnId space.
 * Indices are exactly the W3C "standard" layout (DualShock 4 on Chrome reports `mapping === 'standard'`).
 * Values: triggers are analog 0..1, every other button is 0 or 1.
 */

import { BUTTON_IDS, type BtnId } from '../contracts/index.ts';

export const STANDARD_INDEX: Record<BtnId, number | null> = {
  cross: 0,
  circle: 1,
  square: 2,
  triangle: 3,
  l1: 4,
  r1: 5,
  l2: 6,
  r2: 7,
  share: 8,
  options: 9,
  l3: 10,
  r3: 11,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15,
  touchpad: null,
};

export const ANALOG_BUTTONS: ReadonlySet<BtnId> = new Set<BtnId>(['l2', 'r2']);

/** A trigger counts as "down" past this value, which matches the point the game reacts. */
export const TRIGGER_DOWN_AT = 0.35;

export interface RawPad {
  buttons: { pressed: boolean; value: number }[];
  axes: (number | null)[];
  mapping: string;
}

export interface NormalisedPad {
  buttons: Record<BtnId, { down: boolean; value: number }>;
  axes: [number, number, number, number];
}

export function normalisePad(pad: RawPad, index: Record<BtnId, number | null> = STANDARD_INDEX): NormalisedPad {
  const buttons = {} as Record<BtnId, { down: boolean; value: number }>;
  for (const id of BUTTON_IDS) {
    const i = index[id];
    const raw = i === null ? undefined : pad.buttons[i];
    const value = raw ? clamp01(raw.value) : 0;
    const down = ANALOG_BUTTONS.has(id) ? value >= TRIGGER_DOWN_AT : Boolean(raw?.pressed);
    buttons[id] = { down, value };
  }
  const ax = (i: number): number => {
    const v = pad.axes[i];
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
  };
  return { buttons, axes: [ax(0), ax(1), ax(2), ax(3)] };
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/**
 * D-pad on some pads (and on Firefox for some drivers) arrives on axis 9, not as buttons 12-15.
 * If buttons 12-15 are all absent for a while but axis 9 moves, fall back to it.
 */
export function mergeHatAxis(pad: NormalisedPad, hat: number): NormalisedPad {
  if (Math.abs(hat) < 0.5) return pad;
  const out = { ...pad, buttons: { ...pad.buttons } };
  const set = (id: BtnId) => {
    out.buttons[id] = { down: true, value: 1 };
  };
  if (hat < -0.5) set('dpadLeft');
  if (hat > 0.5) set('dpadRight');
  return out;
}

/** Cached "is this a real standard pad" test, used by the remap wizard trigger. */
export function isStandard(pad: { mapping?: string } | null | undefined): boolean {
  return pad?.mapping === 'standard';
}

export type { BtnId };
