import { TICK_HZ } from '../contracts/game-state';
import type { BallState, PlayerState } from '../contracts/game-state';
import type { Vec } from '../contracts/input';
import { GOAL, moveBall } from './ball';
import type { Kick } from './kicks';
import type { Tuning } from './tuning';

export const DT = 1 / TICK_HZ;
export const TICK_MS = 1000 / TICK_HZ;
/** A dribbled ball is hit with backspin, so it checks up for you instead of running away. m/s² */
export const CHECK_UP = 9;
export const MAX_CONTROL_HEIGHT = 1.6;

export function clamp(v: number, limit: number): number { return Math.max(-limit, Math.min(limit, v)); }
export function lerp([a, b]: readonly [number, number], t: number): number { return a + (b - a) * t; }
export function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
export function turn(from: number, to: number, max: number): number { const d = wrap(to - from); return wrap(from + Math.max(-max, Math.min(max, d))); }
export function dist(a: Vec, b: Vec): number { return Math.hypot(a.x - b.x, a.y - b.y); }

export interface Gait { top: number; burst: boolean; /** Keep looking the same way while moving. */ strafe: boolean }

/** One tick of running, for you and for everyone else. Does not keep anyone on the pitch. */
export function moveBody(p: PlayerState, move: Vec, gait: Gait, k: Tuning): void {
  const { top, burst } = gait;
  const was = Math.hypot(p.vel.x, p.vel.y);
  let dx = move.x * top - p.vel.x;
  let dy = move.y * top - p.vel.y;
  const change = Math.hypot(dx, dy);
  // Grip fades from jog to sprint with real speed, so letting go of R2 before a turn is worth it.
  const fast = Math.min(1, Math.max(0, (was - k.jogSpeed) / Math.max(0.1, k.sprintSpeed - k.jogSpeed)));
  const grip = burst ? k.jogTurn * 1.5 : k.jogTurn + (k.sprintTurn - k.jogTurn) * fast;
  if (change > grip * DT) { dx *= (grip * DT) / change; dy *= (grip * DT) / change; }
  p.vel.x += dx; p.vel.y += dy;
  const now = Math.hypot(p.vel.x, p.vel.y);
  const cap = was + (burst ? 2 : 1) * k.acceleration * DT;
  if (now > cap) { p.vel.x *= cap / now; p.vel.y *= cap / now; }
  p.pos.x += p.vel.x * DT; p.pos.y += p.vel.y * DT;
  if (Math.hypot(move.x, move.y) > 0.05 && !gait.strafe) p.facing = turn(p.facing, Math.atan2(move.y, move.x), 14 * DT);
}

/** Between touches, a ball you are running after slows to meet you. */
export function checkUp(p: PlayerState, b: BallState): void {
  const ahead = { x: b.vel.x - p.vel.x, y: b.vel.y - p.vel.y };
  const pace = Math.hypot(ahead.x, ahead.y);
  if (b.z < 0.1 && pace > 0 && ahead.x * (b.pos.x - p.pos.x) + ahead.y * (b.pos.y - p.pos.y) > 0) {
    const f = Math.min(1, (CHECK_UP * DT) / pace);
    b.vel.x -= ahead.x * f; b.vel.y -= ahead.y * f;
  }
}

export interface TouchStyle { sprint: boolean; controlled: boolean; settingUp: boolean; first: boolean; still: boolean; cushion: boolean }

/** One dribbling touch. Returns the time until the next one, and whether the ball arrived hard. */
export function touchBall(p: PlayerState, b: BallState, move: Vec, how: TouchStyle, k: Tuning): { gapMs: number; hard: boolean } {
  const speed = Math.hypot(p.vel.x, p.vel.y);
  const want = Math.hypot(move.x, move.y);
  const rel = { x: b.vel.x - p.vel.x, y: b.vel.y - p.vel.y };
  const incoming = Math.hypot(rel.x, rel.y);
  // Winding up a kick shortens the touch, so the ball is there when the foot arrives.
  const sprinting = !how.settingUp && how.sprint && speed > k.jogSpeed;
  const fast = !how.settingUp && how.controlled && speed > k.jogSpeed;
  const lead = sprinting ? k.sprintTouch : fast ? (k.closeTouch + k.sprintTouch) / 2.4 : k.closeTouch;
  const dir = want > 0.05 ? Math.atan2(move.y, move.x) : p.facing;
  const gapTime = sprinting ? 0.42 : fast ? 0.26 : 0.16;
  const tx = p.pos.x + Math.cos(dir) * lead - b.pos.x;
  const ty = p.pos.y + Math.sin(dir) * lead - b.pos.y;
  const carry = how.still ? 0 : 1;
  // Just hard enough to run out of steam at the lead distance.
  const far = Math.hypot(tx, ty);
  const push = Math.min(1 / gapTime, Math.sqrt(2 * CHECK_UP * far) / (far || 1));
  b.vel.x = p.vel.x * carry + tx * push;
  b.vel.y = p.vel.y * carry + ty * push;
  b.spin = { side: 0, top: 0 };
  const hard = how.first && incoming > 6;
  if (hard) {
    // A hard ball bounces off you unless you slow down and cushion it.
    const loose = k.firstTouch * (speed > k.jogSpeed + 0.5 ? 2 : 1) * (how.cushion ? 0.3 : 1);
    b.vel.x += rel.x * loose; b.vel.y += rel.y * loose;
  }
  if (b.z > 0.2) b.vz = Math.min(b.vz, 0) * 0.2; else { b.z = 0; b.vz = 0; }
  return { gapMs: gapTime * 1000, hard };
}

export interface Strike { speed: number; lift: number }
export function strike(kick: Kick, power: number, k: Tuning): Strike {
  return {
    speed: lerp(kick.speed, power) * (kick.kind === 'shot' ? k.shotSpeed : k.passSpeed),
    lift: Math.min(75, lerp(kick.loft, Math.pow(power, 1.5)) * (kick.kind === 'shot' ? k.shotLift : 1)) * (Math.PI / 180),
  };
}
export function launch(b: BallState, kick: Kick, { speed, lift }: Strike, angle: number, k: Tuning): BallState {
  return {
    pos: { ...b.pos }, z: b.z, vel: { x: Math.cos(angle) * speed * Math.cos(lift), y: Math.sin(angle) * speed * Math.cos(lift) }, vz: speed * Math.sin(lift),
    spin: { side: kick.curl * k.curve, top: kick.top },
  };
}

/** Pulls a shot towards the inside of the posts by the assist share. `goalX` is the goal line on the side you are facing. */
export function aimShot(ball: BallState, aim: number, kick: Kick, s: Strike, goalX: number, share: number, k: Tuning): number {
  const from = ball.pos;
  const dx = goalX - from.x;
  const inside = GOAL.half - 0.45;
  const y = Math.max(-inside, Math.min(inside, from.y + Math.tan(aim) * dx));
  const ideal = Math.atan2(y - from.y, dx);
  // Someone aiming well away from goal means it.
  if (Math.abs(dx) < 0.5 || Math.abs(wrap(ideal - aim)) > 0.7) return aim;
  const angle = aim + wrap(ideal - aim) * share;
  if (!kick.curl) return angle;
  // Start a curling shot wide by however much it is going to bend.
  const targetY = from.y + Math.tan(angle) * dx;
  let a = angle;
  for (let i = 0; i < 4; i++) {
    const b = launch(ball, kick, s, a, k);
    for (let n = 0; n < 360 && (goalX - b.pos.x) * dx > 0; n++) moveBall(b, DT, k);
    if ((goalX - b.pos.x) * dx > 0) return angle;
    a += wrap(Math.atan2(targetY - from.y, dx) - Math.atan2(b.pos.y - from.y, b.pos.x - from.x));
  }
  return Math.abs(wrap(a - angle)) < 0.6 ? a : angle;
}
