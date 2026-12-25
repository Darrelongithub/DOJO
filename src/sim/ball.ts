import type { BallState } from '../contracts/game-state';
import type { Tuning } from './tuning';

export const PITCH = { x: 52.5, y: 34 } as const;
export const GOAL = { half: 3.66, height: 2.44, depth: 2 } as const;
const BALL_R = 0.11;
const FRAME_R = 0.06 + BALL_R;

export type BallHit = { type: 'bounce'; speed: number } | { type: 'post'; speed: number } | { type: 'goal'; speed: number; y: number; z: number } | { type: 'out' };

/** Flight and roll only: no goals or boards. Also used to predict curling shots. */
export function moveBall(b: BallState, dt: number, k: Tuning): BallHit | null {
  const speed = Math.hypot(b.vel.x, b.vel.y);
  const airborne = b.z > 0.001 || b.vz > 0;
  if (airborne) {
    const total = Math.hypot(speed, b.vz);
    const drag = 1 / (1 + k.airDrag * total * dt);
    // Bend sideways relative to travel, so the ball turns without gaining speed.
    const turn = -b.spin.side * dt;
    const cos = Math.cos(turn); const sin = Math.sin(turn);
    const { x, y } = b.vel;
    b.vel.x = (x * cos - y * sin) * drag;
    b.vel.y = (x * sin + y * cos) * drag;
    b.vz = b.vz * drag - (k.gravity + b.spin.top * speed) * dt;
  } else if (speed > 0) {
    const f = Math.max(0, speed - (k.grass + k.airDrag * speed * speed) * dt) / speed;
    b.vel.x *= f; b.vel.y *= f;
  }
  const fade = Math.exp(-(airborne ? 0.5 : 4) * dt);
  b.spin.side *= fade; b.spin.top *= fade;
  b.pos.x += b.vel.x * dt; b.pos.y += b.vel.y * dt; b.z += b.vz * dt;
  if (b.z <= 0 && b.vz < 0) {
    const down = -b.vz;
    b.z = 0;
    b.vz = down * k.bounce;
    if (b.vz < 0.7) { b.vz = 0; return null; }
    b.vel.x *= 0.85; b.vel.y *= 0.85;
    return { type: 'bounce', speed: down };
  }
  return null;
}

/** Goal frame, goal and out of play, from where the ball crossed the line this tick (so fast shots cannot tunnel through a post). */
export function crossLine(b: BallState, was: { x: number; y: number; z: number }, size: { x: number; y: number } = PITCH): BallHit | null {
  const side = Math.sign(b.pos.x);
  if (Math.abs(b.pos.x) >= size.x && Math.abs(was.x) < size.x) {
    const f = (size.x - Math.abs(was.x)) / (Math.abs(b.pos.x) - Math.abs(was.x));
    const y = was.y + (b.pos.y - was.y) * f;
    const z = was.z + (b.z - was.z) * f;
    const speed = Math.hypot(b.vel.x, b.vel.y, b.vz);
    const postGap = Math.abs(y) - GOAL.half;
    const barGap = z - GOAL.height;
    const post = Math.abs(postGap) < FRAME_R && z < GOAL.height + FRAME_R;
    const bar = Math.abs(barGap) < FRAME_R && Math.abs(y) < GOAL.half + FRAME_R;
    if (post || bar) {
      // Where it catches the frame decides how it comes off: dead centre straight back, a graze carries on.
      const off = (post ? postGap : barGap) / FRAME_R;
      const back = 1 - 2 * off * off;
      if (back > 0) {
        b.pos = { x: side * (size.x - 0.01), y }; b.z = Math.max(0, z);
        b.vel.x *= -0.7 * back;
        if (post) b.vel.y += Math.sign(y) * off * speed * 0.6; else b.vz += off * speed * 0.6;
        b.spin = { side: 0, top: 0 };
        return { type: 'post', speed };
      }
      if (off > 0) return { type: 'out' };
    }
    return postGap < 0 && barGap < 0 ? { type: 'goal', speed, y, z } : { type: 'out' };
  }
  return Math.abs(b.pos.y) > size.y && Math.abs(was.y) <= size.y ? { type: 'out' } : null;
}

/** Keeps a scored ball inside the netting. */
export function holdInNet(b: BallState, dt: number, x: number = PITCH.x): void {
  const side = Math.sign(b.pos.x);
  const back = x + GOAL.depth;
  if (Math.abs(b.pos.x) > back) { b.pos.x = side * back; b.vel.x *= -0.08; }
  if (Math.abs(b.pos.x) < x + BALL_R) { b.pos.x = side * (x + BALL_R); b.vel.x = 0; }
  if (Math.abs(b.pos.y) > GOAL.half) { b.pos.y = Math.sign(b.pos.y) * GOAL.half; b.vel.y *= -0.08; }
  if (b.z > GOAL.height) { b.z = GOAL.height; b.vz = 0; }
  const f = Math.exp(-3 * dt);
  b.vel.x *= f; b.vel.y *= f;
}
