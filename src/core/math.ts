import type { StickDir, Vec2 } from './contracts/index.ts';

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const len = (x: number, y: number): number => Math.hypot(x, y);
export const TAU = Math.PI * 2;

/** Wrap to (-PI, PI]. */
export function wrapAngle(a: number): number {
  let r = a % TAU;
  if (r <= -Math.PI) r += TAU;
  if (r > Math.PI) r -= TAU;
  return r;
}

export function angleDiff(a: number, b: number): number {
  return wrapAngle(a - b);
}

/** Move `cur` toward `target` at most `maxDelta`. */
export function approach(cur: number, target: number, maxDelta: number): number {
  const d = target - cur;
  if (Math.abs(d) <= maxDelta) return target;
  return cur + Math.sign(d) * maxDelta;
}

/** Rotate `from` angle toward `to` by at most `maxStep` radians. */
export function rotateToward(from: number, to: number, maxStep: number): number {
  const d = angleDiff(to, from);
  if (Math.abs(d) <= maxStep) return to;
  return wrapAngle(from + Math.sign(d) * maxStep);
}

/**
 * Radial deadzone with rescaling so the output is continuous: a stick at deadzone edge gives 0,
 * at full deflection gives 1, and the region in between is mapped linearly. No snap at the edge —
 * that is what makes passing weight feel digital.
 */
export function radialDeadzone(x: number, y: number, deadzone: number): { x: number; y: number; mag: number } {
  const m = len(x, y);
  if (m <= deadzone || m === 0) return { x: 0, y: 0, mag: 0 };
  const scaled = clamp((m - deadzone) / (1 - deadzone), 0, 1);
  const k = scaled / m;
  return { x: x * k, y: y * k, mag: scaled };
}

const DIRS: { dir: StickDir; a: number }[] = [
  { dir: 'right', a: 0 },
  { dir: 'upRight', a: -Math.PI / 4 },
  { dir: 'up', a: -Math.PI / 2 },
  { dir: 'upLeft', a: (-3 * Math.PI) / 4 },
  { dir: 'left', a: Math.PI },
  { dir: 'downLeft', a: (3 * Math.PI) / 4 },
  { dir: 'down', a: Math.PI / 2 },
  { dir: 'downRight', a: Math.PI / 4 },
];

/** Angle in screen space: +x right, +y down (gamepad convention). */
export function dirFromVector(x: number, y: number): StickDir | null {
  if (x === 0 && y === 0) return null;
  const a = Math.atan2(y, x);
  let best: StickDir = 'right';
  let bestDiff = Infinity;
  for (const d of DIRS) {
    const diff = Math.abs(wrapAngle(a - d.a));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = d.dir;
    }
  }
  return best;
}

export function vectorFromDir(dir: StickDir): Vec2 {
  const found = DIRS.find((d) => d.dir === dir);
  const a = found ? found.a : 0;
  return { x: Math.cos(a), y: Math.sin(a) };
}

export function dirAngle(dir: StickDir): number {
  const found = DIRS.find((d) => d.dir === dir);
  return found ? found.a : 0;
}

/** Rotational sense between two angles, shortest way. Returns -1 (counter-clockwise) or 1. */
export function rotationSense(a0: number, a1: number): -1 | 1 {
  return wrapAngle(a1 - a0) >= 0 ? 1 : -1;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 0 ? ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2 : (s[mid] ?? 0);
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function round(v: number, places = 2): number {
  const f = 10 ** places;
  return Math.round(v * f) / f;
}

/** Deterministic PRNG so drills and tests are reproducible from a seed. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}
