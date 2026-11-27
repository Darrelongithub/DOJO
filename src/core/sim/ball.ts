/**
 * The ball is its own physical body. Not a projectile parented to a player.
 *
 * What it models, and why each matters to the real game:
 *  - Rolling friction and air drag as separate regimes, so a firm pass on the ground behaves
 *    differently from the same pass chipped.
 *  - Height with gravity and bounce, so crosses, chips and volleys are possible, and the shadow sells
 *    the height read.
 *  - Spin producing curve through a Magnus term, so a finesse shot bends and a driven pass does not.
 *  - Spin decay, so the ball curves late rather than drifting from the moment it is struck.
 *
 * Everything is in metres and seconds. Coefficients come from the tuning registry, never from
 * literals here, because the player has to be able to feel them into place.
 */

import type { BallState, TuningValues, Vec2 } from '../contracts/index.ts';
import { PITCH, GOAL_HEIGHT } from './pitch.ts';

export interface BallEnv {
  tuning: TuningValues;
}

export function createBall(pos: Vec2): BallState {
  return {
    pos: { ...pos },
    vel: { x: 0, y: 0 },
    z: 0,
    vz: 0,
    spin: 0,
    topspin: 0,
    lastTouch: null,
    lastTouchPlayer: null,
  };
}

/**
 * One 1/120 s step.
 *
 * Order matters: integrate spin decay first (so the Magnus force uses this tick's spin), then the
 * Magnus acceleration, then drag, then position, then height, then the ground contact.
 */
export function stepBall(b: BallState, dt: number, env: BallEnv): { bounced: boolean; goal: 0 | 1 | null } {
  const t = env.tuning;
  const airborne = b.z > 1e-4 || b.vz > 0;
  const speed = Math.hypot(b.vel.x, b.vel.y);

  // Spin decays toward zero over a second or two depending on the tuning.
  const decay = Math.max(0, 1 - t['ball.spinDecay'] * dt);
  b.spin *= decay;
  b.topspin *= decay;

  // Magnus: a spinning ball curves perpendicular to travel, scaled by speed. Side spin bends it in
  // the horizontal plane; top/back spin lifts or drops it vertically.
  if (airborne && speed > 0.5) {
    const nx = -b.vel.y / speed;
    const ny = b.vel.x / speed;
    const lateral = b.spin * t['ball.magnus'] * Math.min(speed, 30) * 0.03;
    b.vel.x += nx * lateral * dt;
    b.vel.y += ny * lateral * dt;
    const lift = b.topspin * t['ball.magnus'] * Math.min(speed, 30) * 0.012;
    b.vz += lift * dt;
  }

  if (airborne) {
    const drag = Math.max(0, 1 - t['ball.airDrag'] * dt);
    b.vel.x *= drag;
    b.vel.y *= drag;
    b.vz -= t['ball.gravity'] * dt;
  } else {
    // Rolling: friction proportional to speed, with a floor so it actually stops.
    const f = t['ball.rollFriction'] * dt;
    const next = Math.max(0, speed - (speed * f + 0.05 * dt));
    if (speed > 1e-6) {
      const k = next / speed;
      b.vel.x *= k;
      b.vel.y *= k;
    } else {
      b.vel.x = 0;
      b.vel.y = 0;
    }
  }

  b.pos.x += b.vel.x * dt;
  b.pos.y += b.vel.y * dt;

  let bounced = false;
  if (airborne) {
    b.z += b.vz * dt;
    if (b.z <= 0) {
      b.z = 0;
      const wasRolling = Math.abs(b.vz) < 1.2;
      const restitution = wasRolling ? t['ball.rollBounce'] : t['ball.bounce'];
      b.vz = -b.vz * restitution;
      if (b.vz < 1.1) b.vz = 0; // settle instead of jittering forever
      else bounced = true;
      // A bounce scrubs some horizontal speed: a ball landing hard does not run on.
      if (bounced) {
        b.vel.x *= 0.82;
        b.vel.y *= 0.82;
      }
    }
    if (b.z > t['ball.maxHeight']) {
      b.z = t['ball.maxHeight'];
      b.vz = Math.min(0, b.vz);
    }
  }

  // Boundaries. A ball that reaches the goal mouth is NOT walled off; the line itself decides.
  // Everything else rebounds, deliberately lossily, because the drills want a ball that stays near.
  const goalNow = detectGoal(b);
  const r = t['ball.radius'];
  if (b.pos.y < r) {
    b.pos.y = r;
    b.vel.y = Math.abs(b.vel.y) * 0.55;
    b.spin *= -0.4;
  }
  if (b.pos.y > PITCH.width - r) {
    b.pos.y = PITCH.width - r;
    b.vel.y = -Math.abs(b.vel.y) * 0.55;
    b.spin *= -0.4;
  }
  // The end line is a wall everywhere except the goal mouth. A ball heading into the net must be
  // allowed to cross the line completely, otherwise a shot that is a goal bounces off nothing.
  const inMouth = PITCH.goals.some((g) => b.pos.y > g.yMin && b.pos.y < g.yMax);
  if (b.pos.x < r && !inMouth) {
    b.pos.x = r;
    b.vel.x = Math.abs(b.vel.x) * 0.55;
  }
  if (b.pos.x > PITCH.length - r && !inMouth) {
    b.pos.x = PITCH.length - r;
    b.vel.x = -Math.abs(b.vel.x) * 0.55;
  }
  // Once past the line, the net takes the pace out and stops the ball ending up in the stands.
  if (b.pos.x < -0.2 || b.pos.x > PITCH.length + 0.2) {
    b.vel.x *= 0.55;
    b.vel.y *= 0.55;
    if (b.pos.x < -2.2) {
      b.pos.x = -2.2;
      b.vel.x = 0;
    }
    if (b.pos.x > PITCH.length + 2.2) {
      b.pos.x = PITCH.length + 2.2;
      b.vel.x = 0;
    }
  }

  return { bounced, goal: goalNow };
}

/** A ball crossing the goal line, inside the posts and under the bar. */
export function detectGoal(b: BallState): 0 | 1 | null {
  const r = 0.11;
  for (const g of PITCH.goals) {
    if (b.z - r > GOAL_HEIGHT) continue;
    // The whole ball must be over the line, which is why this is pos ± radius, not pos. There is a goal
    // at each end, so both ends have to be tested: checking only one made every goal look like a goal
    // for the team defending that end, and made the other net silent.
    const crossed = b.pos.x + r < 0 || b.pos.x - r > PITCH.length;
    if (!crossed) continue;
    if (b.pos.y > g.yMin && b.pos.y < g.yMax) {
      // A goal in the left net is a goal for the team attacking right (team 0), and vice versa.
      const scoredByRight = b.pos.x + r < 0;
      return scoredByRight ? 1 : 0;
    }
  }
  return null;
}

/**
 * Strike the ball. `power` 0..1, `aim` radians, `lift` radians above the ground.
 * The impulse model: speed is interpolated along a curve, so the first 20% of the power bar moves the
 * ball much less than the last 20%. That is what makes a power bar feel like a power bar.
 */
export function strike(
  b: BallState,
  opts: {
    power: number;
    aim: number;
    lift: number;
    spin?: number;
    topspin?: number;
    tuning: TuningValues;
    playerId?: number;
    team?: 0 | 1;
    /** Partial contact: 0..1, a weak touch when the player is stretching. */
    contact?: number;
  },
): void {
  const t = opts.tuning;
  const p = Math.max(0, Math.min(1, opts.power)) ** t['kick.powerCurve'];
  const minS = t['kick.minSpeed'];
  const maxS = t['kick.maxSpeed'];
  const speed = (minS + (maxS - minS) * p) * (opts.contact ?? 1);
  // `lift` is a screenshot-free positive angle in radians above the ground. The vertical component is
  // positive here: the pitch's y axis maps to screen depth, but z is screen up, and a negative vz would
  // drive the ball under the turf, where it would roll with no spin and no gravity.
  b.vel.x = Math.cos(opts.aim) * speed * Math.cos(opts.lift);
  b.vel.y = Math.sin(opts.aim) * speed * Math.cos(opts.lift);
  b.vz = Math.sin(opts.lift) * speed;
  b.z = Math.max(b.z, 0.001);
  b.spin = opts.spin ?? 0;
  b.topspin = opts.topspin ?? 0;
  if (opts.playerId !== undefined) b.lastTouchPlayer = opts.playerId;
  if (opts.team !== undefined) b.lastTouch = opts.team;
}

/** How far a ball struck at this speed for this lift will first touch the ground. Aiming aid only. */
export function flightRange(speed: number, lift: number, tuning: TuningValues): number {
  const vz = Math.sin(lift) * speed;
  if (vz <= 0.1) return 0;
  const time = (2 * vz) / tuning['ball.gravity'];
  return Math.abs(Math.cos(lift) * speed * time);
}

/** Seconds until the ball is likely to be reachable at `dist` metres, for drill timing. */
export function timeToReach(b: BallState, p: Vec2): number {
  const d = Math.hypot(b.pos.x - p.x, b.pos.y - p.y);
  const s = Math.max(0.5, Math.hypot(b.vel.x, b.vel.y));
  return d / s;
}
