export interface Param<K extends string = string> { key: K; group: string; name: string; value: number; min: number; max: number; step: number; unit: string }
const p = (group: string) => <K extends string>(key: K, name: string, value: number, min: number, max: number, step: number, unit = ''): Param<K> => ({ key, group, name, value, min, max, step, unit });
const run = p('Running');
const touch = p('Touch');
const kick = p('Kicking');
const ball = p('Ball');
const juice = p('Effects');

/** Every feel number in one place. These are our starting guesses, not EA's values. */
export const PARAMS = [
  run('jogSpeed', 'Jog speed', 5, 2, 8, 0.1, 'm/s'),
  run('controlledSpeed', 'Controlled sprint speed', 6.6, 3, 9, 0.1, 'm/s'),
  run('sprintSpeed', 'Sprint speed', 8.2, 5, 11, 0.1, 'm/s'),
  run('slowSpeed', 'Strafe and shield speed', 2.8, 1, 5, 0.1, 'm/s'),
  run('acceleration', 'Acceleration', 12, 3, 30, 0.5, 'm/s²'),
  run('jogTurn', 'Jog turning grip', 32, 8, 80, 1, 'm/s²'),
  run('sprintTurn', 'Sprint turning grip', 16, 4, 60, 1, 'm/s²'),
  touch('reach', 'Reach', 1.05, 0.5, 2, 0.05, 'm'),
  touch('closeTouch', 'Close touch distance', 0.75, 0.3, 1.2, 0.05, 'm'),
  touch('sprintTouch', 'Sprint touch distance', 1.9, 0.6, 4, 0.1, 'm'),
  touch('firstTouch', 'First touch bounce', 0.16, 0, 0.6, 0.01),
  kick('fullPowerMs', 'Time to full power', 1000, 400, 2000, 50, 'ms'),
  kick('assist', 'Aim assist', 50, 0, 100, 5, '%'),
  kick('passSpeed', 'Pass speed', 1, 0.5, 1.6, 0.05, '×'),
  kick('shotSpeed', 'Shot speed', 1, 0.5, 1.6, 0.05, '×'),
  kick('shotLift', 'Shot height', 1, 0.3, 2, 0.05, '×'),
  kick('curve', 'Curve', 1, 0, 2.5, 0.05, '×'),
  kick('passDelay', 'Pass wind-up', 40, 0, 300, 10, 'ms'),
  kick('shotDelay', 'Shot and double-tap wind-up', 180, 0, 500, 10, 'ms'),
  kick('earlyMs', 'Early kick memory', 350, 0, 1200, 25, 'ms'),
  ball('gravity', 'Gravity', 9.8, 4, 20, 0.2, 'm/s²'),
  ball('airDrag', 'Air drag', 0.012, 0, 0.04, 0.001),
  ball('grass', 'Grass drag', 2.2, 0.3, 6, 0.1, 'm/s²'),
  ball('bounce', 'Bounce', 0.6, 0.1, 0.9, 0.02),
  juice('hitStop', 'Hit-stop', 45, 0, 150, 5, 'ms'),
  juice('shake', 'Camera shake', 1, 0, 2, 0.1, '×'),
  juice('volume', 'Sound', 60, 0, 100, 5, '%'),
  juice('zoom', 'Pitch in view', 42, 30, 80, 2, 'm'),
];

export const DEFAULTS: Readonly<Record<string, number>> = Object.fromEntries(PARAMS.map((x) => [x.key, x.value]));

export type Tuning = Record<(typeof PARAMS)[number]['key'], number>;

/** Keeps known, in-range numbers and fills the rest with defaults. */
export function cleanTuning(raw: unknown): Tuning {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(PARAMS.map((x) => {
    const v = Object.hasOwn(src, x.key) ? src[x.key] : undefined;
    return [x.key, typeof v === 'number' && Number.isFinite(v) ? Math.min(x.max, Math.max(x.min, v)) : x.value];
  })) as Tuning;
}
