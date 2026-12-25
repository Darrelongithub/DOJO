/** Speeds in m/s, loft in degrees, both from no power to full. `curl` is how hard it bends. */
export interface Kick { kind: 'pass' | 'shot'; speed: [number, number]; loft: [number, number]; curl: number; top: number; delayMs?: number }
const pass = (speed: [number, number], loft = 0, top = 0): Kick => ({ kind: 'pass', speed, loft: [loft, loft], curl: 0, top });
const shot = (speed: [number, number], loft: [number, number], curl = 0, top = 0, delayMs?: number): Kick => ({ kind: 'shot', speed, loft, curl, top, ...(delayMs === undefined ? {} : { delayMs }) });

export const KICKS: Readonly<Record<string, Kick>> = {
  'ground-pass': pass([9, 21]),
  'driven-ground-pass': pass([16, 28], 1),
  'pass-and-go': pass([9, 21]),
  'pass-and-follow': pass([9, 21]),
  'precision-pass': pass([9, 23]),
  'through-pass': pass([10, 23]),
  'driven-through': pass([16, 29], 1),
  'dinked-through': pass([9, 18], 28, -0.05),
  'lobbed-through': pass([12, 24], 38, -0.05),
  'lob-pass': pass([12, 24], 32),
  'high-lob': pass([12, 23], 48),
  'driven-lob': pass([16, 29], 20),
  'ground-cross': pass([15, 27], 2),
  shot: shot([17, 33], [3, 17]),
  'finesse-shot': shot([16, 27], [5, 19], 0.55),
  'chip-shot': shot([10, 17], [42, 52], 0, -0.03),
  'low-driven-shot': shot([20, 33], [0.5, 3]),
  'power-shot': shot([30, 39], [2, 9], 0, 0.05, 380),
};
export const FAKES: ReadonlySet<string> = new Set(['fake-shot', 'fake-pass']);
/** These can still turn into something else on a second press, so they wait for it. */
export const UPGRADABLE: ReadonlySet<string> = new Set(['shot', 'through-pass', 'lob-pass']);
