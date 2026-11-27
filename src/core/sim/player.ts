/**
 * Player movement. The feel of the whole game lives in this file, so the rules are deliberate:
 *
 *  - Turning has a cost, and turning while sprinting has a much bigger cost. That single rule is
 *    what makes a sprint feel like a commitment and a jog feel like control.
 *  - Acceleration and deceleration are separate numbers. Stopping is faster than starting, which is
 *    what lets a good defender stand still and a bad one slide past.
 *  - Sprinting drains energy, and low energy caps top speed and turn rate. Sprint spamming has a
 *    price, as it does in the real game.
 *  - Shielding and strafing trade speed for ball retention and body shape.
 *  - Ball control is a state, not a boolean: a heavy touch is a moment where the ball is not yours.
 *
 * The player never gets more acceleration than the tuning allows, and neither does an AI: the same
 * function moves both.
 */

import type { PlayerState, TuningValues, Vec2 } from '../contracts/index.ts';
import { angleDiff, clamp, rotateToward } from '../math.ts';

export interface MoveIntent {
  /** Desired direction, already deadzoned and normalised-ish. */
  dir: Vec2;
  /** 0..1 magnitude of the stick. */
  mag: number;
  sprint: boolean;
  controlledSprint: boolean;
  shield: boolean;
  strafe: boolean;
}

export function createPlayer(
  id: number,
  team: 0 | 1,
  pos: Vec2,
  human = false,
  role?: PlayerState['role'],
): PlayerState {
  return {
    id,
    team,
    pos: { ...pos },
    vel: { x: 0, y: 0 },
    facing: team === 0 ? 0 : Math.PI,
    energy: 1,
    control: 0,
    human,
    anchor: { ...pos },
    urgency: 0,
    cooldown: 0,
    sprinting: false,
    shielding: false,
    strafing: false,
    role,
    diving: null,
  };
}

export function maxSpeed(p: PlayerState, intent: MoveIntent, t: TuningValues): number {
  let base: number;
  if (intent.shield) base = t['move.runSpeed'] * t['move.shieldSpeedFactor'];
  else if (intent.strafe) base = t['move.runSpeed'] * t['move.strafeSpeedFactor'];
  else if (intent.sprint) base = t['move.sprintSpeed'];
  else if (intent.controlledSprint) base = t['move.controlledSprintSpeed'];
  else base = t['move.runSpeed'];

  // Energy throttles the top end rather than cutting it dead: at zero energy you can still jog.
  const energyFactor = 0.72 + 0.28 * clamp(p.energy, 0, 1);
  const magFactor = clamp(intent.mag, 0, 1);
  return base * energyFactor * (0.35 + 0.65 * magFactor);
}

/**
 * Where the player wants to face:
 *  - with the ball or shielding: the movement direction, so the body stays between ball and defender
 *  - strafing: the movement direction, but facing is held (that is the point of a strafe)
 *  - otherwise: movement direction if moving, else current facing
 */
function desiredFacing(p: PlayerState, intent: MoveIntent): number {
  if (intent.strafe) return p.facing; // strafe keeps the body square
  if (Math.hypot(intent.dir.x, intent.dir.y) > 0.2) return Math.atan2(intent.dir.y, intent.dir.x);
  return p.facing;
}

export function stepPlayer(p: PlayerState, intent: MoveIntent, dt: number, t: TuningValues): void {
  p.cooldown = Math.max(0, p.cooldown - dt);
  // A dive is a commitment, not a state: it clears as soon as the cooldown does.
  if (p.diving && p.cooldown <= 0) p.diving = null;

  // --- energy
  p.sprinting = intent.sprint && !intent.shield;
  if (p.sprinting) p.energy = Math.max(0, p.energy - t['move.sprintEnergyDrain'] * dt);
  else p.energy = Math.min(1, p.energy + t['move.energyRecover'] * dt);

  p.shielding = intent.shield;
  p.strafing = intent.strafe;

  // --- facing
  const want = desiredFacing(p, intent);
  const sprinting = intent.sprint && !intent.shield && intent.mag > 0.4;
  const baseTurn = sprinting ? t['move.turnRateSprint'] : t['move.turnRate'];
  const turnRate = baseTurn * (0.55 + 0.45 * clamp(p.energy, 0, 1));
  p.facing = rotateToward(p.facing, want, turnRate * dt);

  // --- acceleration budget
  const top = maxSpeed(p, intent, t);
  const targetVx = intent.dir.x * top;
  const targetVy = intent.dir.y * top;

  const turning = Math.abs(angleDiff(want, Math.atan2(p.vel.y, p.vel.x)));
  const speedNow = Math.hypot(p.vel.x, p.vel.y);
  // A sharp turn at speed costs forward momentum: that is the "turning cost" made visible.
  const turnPenalty = speedNow > 1 ? 1 - clamp((turning / Math.PI) * 0.55, 0, 0.55) : 1;

  const wantDecel = speedNow > top + 0.05;
  const rate = (wantDecel ? t['move.decel'] : t['move.accel']) * turnPenalty;
  const maxDelta = rate * dt;

  const dx = targetVx - p.vel.x;
  const dy = targetVy - p.vel.y;
  const d = Math.hypot(dx, dy);
  if (d <= maxDelta || d === 0) {
    p.vel.x = targetVx;
    p.vel.y = targetVy;
  } else {
    p.vel.x += (dx / d) * maxDelta;
    p.vel.y += (dy / d) * maxDelta;
  }

  // Strafing and shielding cannot reach full lateral speed; they are for control, not travel.
  p.pos.x = clamp(p.pos.x + p.vel.x * dt, 0.6, 104.4);
  p.pos.y = clamp(p.pos.y + p.vel.y * dt, 0.6, 67.4);

  // Control decays unless the ball is at the player's feet; the ball layer refreshes it.
  p.control = Math.max(0, p.control - dt * 1.6);
}

/** Distance the player can cover in `sec` seconds from a standing start, for drill spacing. */
export function reachIn(sec: number, t: TuningValues): number {
  const v = t['move.runSpeed'];
  const a = t['move.accel'];
  const tAcc = v / a;
  if (sec <= tAcc) return 0.5 * a * sec * sec;
  return 0.5 * a * tAcc * tAcc + v * (sec - tAcc);
}

/**
 * How "usable" a touch is: the further ahead the ball is relative to facing, and the faster the
 * player is going, the looser the control. The dribble layer uses this to decide touch strength.
 */
export function touchQuality(p: PlayerState, ballPos: Vec2, t: TuningValues): number {
  const ahead = { x: ballPos.x - p.pos.x, y: ballPos.y - p.pos.y };
  const d = Math.hypot(ahead.x, ahead.y);
  const ideal = t['kick.touchDistance'];
  const distanceScore = clamp(1 - Math.abs(d - ideal) / (ideal * 2.2), 0, 1);
  const angle = Math.abs(angleDiff(Math.atan2(ahead.y, ahead.x), p.facing));
  const angleScore = clamp(1 - angle / 1.4, 0, 1);
  const speedScore = clamp(1 - Math.hypot(p.vel.x, p.vel.y) / (t['move.sprintSpeed'] * 1.1), 0, 1);
  return 0.45 * distanceScore + 0.35 * angleScore + 0.2 * speedScore;
}
