/**
 * From button to ball. This is the join between the input layer and the physics, and the place where
 * "feel" is actually decided.
 *
 * The two rules that matter most:
 *  1. Power comes from hold length and is only *known at release*. So the kick is resolved on the
 *     release edge, not on the press: holding longer must genuinely mean more, which it cannot if the
 *     shot fires on the press. The bar in Power Lab reads the same function.
 *  2. Aim is the left stick at the moment of release, blended with assist. Assist is a slider, so the
 *     same code covers "fully manual" and "training wheels" and the player can feel the difference.
 */

import type {
  ControlAction,
  KickKind,
  KickRequest,
  PlayerState,
  TuningValues,
  Vec2,
} from '../contracts/index.ts';
import { clamp, wrapAngle } from '../math.ts';
import { strike, type BallEnv } from './ball.ts';
import type { BallState } from '../contracts/index.ts';
import { goalCentre, attackingGoal } from './pitch.ts';

/** Hold length in ms → 0..1 power, using the same curve the bar draws. */
export function powerFromHold(holdMs: number, t: TuningValues): number {
  const full = t['kick.holdFull'] * 1000;
  if (full <= 0) return 1;
  const raw = clamp(holdMs / full, 0, 1);
  // Gentle through the middle, decisive at the top: that is what makes a bar controllable.
  return Math.pow(raw, 0.85);
}

/** Which kick a recognised action means, in the current situation. */
export function kickKindFor(actionId: string, action?: ControlAction): KickKind | null {
  switch (actionId) {
    case 'groundPass':
      return 'groundPass';
    case 'drivenGroundPass':
    case 'precisionGroundPass':
      return 'drivenPass';
    case 'throughPass':
    case 'dinkedThroughPass':
    case 'lobbedThroughPass':
    case 'drivenThroughPass':
      return 'throughPass';
    case 'lobPass':
    case 'lobCross':
    case 'precisionLob':
    case 'flairLob':
      return 'lob';
    case 'groundCross':
      return 'groundCross';
    case 'drivenCross':
    case 'drivenGroundCross':
      return 'cross';
    case 'shoot':
    case 'lowDrivenShot':
      return 'shot';
    case 'finesseShot':
    case 'lowDrivenFinesse':
    case 'flairShot':
      return 'finesse';
    case 'chipShot':
      return 'chip';
    case 'powerShot':
    case 'lowDrivenPower':
      return 'power';
    default:
      // Any action tagged as an attacking kick with no explicit mapping still needs an answer.
      if (action?.situation === 'attacking') return 'groundPass';
      return null;
  }
}

/** Base lift and spin per kick kind, before the player's aim is folded in. */
export function kickProfile(kind: KickKind, t: TuningValues): { lift: number; spinSign: number; spin: number; topspin: number } {
  switch (kind) {
    case 'groundPass':
      return { lift: 0, spinSign: 0, spin: 0, topspin: 0 };
    case 'drivenPass':
      return { lift: 0.02, spinSign: 0, spin: 0, topspin: 0 };
    case 'throughPass':
      return { lift: 0.06, spinSign: 0, spin: 0, topspin: 0 };
    case 'lob':
      return { lift: t['kick.loftAngle'] * 1.1, spinSign: 0, spin: 0, topspin: -2 };
    case 'cross':
      return { lift: t['kick.loftAngle'] * 0.85, spinSign: 1, spin: 4, topspin: 0 };
    case 'groundCross':
      return { lift: 0.03, spinSign: 1, spin: 6, topspin: 0 };
    case 'shot':
      return { lift: t['kick.liftAngle'], spinSign: 0, spin: 0, topspin: 0 };
    case 'finesse':
      return { lift: t['kick.liftAngle'] * 1.15, spinSign: 1, spin: t['kick.finesseSpin'], topspin: 0 };
    case 'chip':
      return { lift: t['kick.loftAngle'] * 1.35, spinSign: 0, spin: 0, topspin: -4 };
    case 'power':
      return { lift: t['kick.liftAngle'] * 1.6, spinSign: 0, spin: 0, topspin: 0 };
    case 'lowDriven':
      return { lift: 0.015, spinSign: 0, spin: 0, topspin: 0 };
  }
}

/** Where the left stick is pointing relative to the player's facing, in radians. */
export function aimFromStick(p: PlayerState, stick: Vec2, mag: number): number {
  if (mag < 0.18) return p.facing; // no stick = straight ahead
  return Math.atan2(stick.y, stick.x);
}

/**
 * Aim assist. `strength` 0..100. At 0 the aim is exactly the stick. At 100 it is fully pulled to the
 * best target inside the cone. In between it is a blend, and the cone narrows as strength drops, so
 * the player can feel the difference instead of guessing.
 */
export function applyAssist(
  aim: number,
  from: Vec2,
  strength: number,
  cone: number,
  targets: Vec2[],
): { aim: number; target: Vec2 | null; pulledBy: number } {
  if (strength <= 0 || targets.length === 0) return { aim, target: null, pulledBy: 0 };
  const maxAngle = (cone * Math.PI) / 180;
  let best: Vec2 | null = null;
  let bestErr = Infinity;
  for (const target of targets) {
    const want = Math.atan2(target.y - from.y, target.x - from.x);
    const err = Math.abs(wrapAngle(want - aim));
    if (err <= maxAngle && err < bestErr) {
      bestErr = err;
      best = target;
    }
  }
  if (!best) return { aim, target: null, pulledBy: 0 };
  const want = Math.atan2(best.y - from.y, best.x - from.x);
  const w = clamp(strength / 100, 0, 1);
  const blended = wrapAngle(aim + wrapAngle(want - aim) * w);
  return { aim: blended, target: best, pulledBy: Math.abs(wrapAngle(blended - aim)) };
}

const SHOT_KINDS: ReadonlySet<KickKind> = new Set<KickKind>(['shot', 'finesse', 'chip', 'power', 'lowDriven']);

/**
 * Resolve a kick request into a physical strike.
 * Returns what actually happened, so drills can score it and the coach can cite it.
 */
export function performKick(
  ball: BallState,
  p: PlayerState,
  req: KickRequest,
  targets: { passes: Vec2[]; goal: Vec2 },
  env: BallEnv,
): {
  kind: KickKind;
  aim: number;
  power: number;
  assisted: boolean;
  pulledByRad: number;
  speed: number;
} {
  const t = env.tuning;
  const isShot = SHOT_KINDS.has(req.kind);
  const strength = isShot ? t['assist.shot'] : t['assist.pass'];
  const cone = t['assist.cone'];
  const cands = isShot ? [targets.goal] : targets.passes;

  // `req.aim` is the left stick's direction in radians (absolute, world space), not an offset. The
  // contracts say offset, but every caller and the aim helper treat it as a direction, and mixing the
  // two put every shot 27 degrees off. This is the one place it is resolved.
  const baseAim = req.aim;
  const applied = applyAssist(baseAim, p.pos, strength, cone, cands);
  const aim = applied.aim;

  const prof = kickProfile(req.kind, t);
  // Aim off-centre puts bend on the ball; that is how a curled pass beats a man.
  const offset = wrapAngle(aim - p.facing);
  const sideSpin = prof.spinSign * Math.sign(offset || 1) * t['kick.sideSpin'] * Math.min(1, Math.abs(offset) / (Math.PI / 3));

  strike(ball, {
    power: req.power,
    aim,
    lift: prof.lift,
    spin: prof.spin + (prof.spinSign !== 0 ? 0 : sideSpin),
    topspin: prof.topspin,
    tuning: t,
    playerId: p.id,
    team: p.team,
  });

  // A weak touch is a light touch: the player's control state decides how clean the contact is.
  const contact = 0.72 + 0.28 * clamp(p.control, 0, 1);
  ball.vel.x *= contact;
  ball.vel.y *= contact;
  ball.vz *= contact;

  return {
    kind: req.kind,
    aim,
    power: req.power,
    assisted: applied.target !== null,
    pulledByRad: applied.pulledBy,
    speed: Math.hypot(ball.vel.x, ball.vel.y),
  };
}

/** Convenience: a shot at the goal centre, used to seed the "ideal" ghost line in Combo Forge. */
export function idealShotFrom(p: PlayerState, kind: KickKind, t: TuningValues): { aim: number; lift: number } {
  const goal = goalCentre(attackingGoal(p.team));
  const aim = Math.atan2(goal.y - p.pos.y, goal.x - p.pos.x);
  return { aim, lift: kickProfile(kind, t).lift };
}

/**
 * Power-band feedback: how close a hold was to the marked zone. Power Lab scores on this and
 * the `do` stage uses it for the one-line correction.
 */
export function powerBand(holdMs: number, zoneCentre: number, zoneHalfWidth: number, t: TuningValues): {
  power: number;
  inZone: boolean;
  overshoot: number;
  direction: 'short' | 'good' | 'long';
} {
  const power = powerFromHold(holdMs, t);
  const err = power - zoneCentre;
  const inZone = Math.abs(err) <= zoneHalfWidth;
  return {
    power,
    inZone,
    overshoot: Math.abs(err),
    direction: err < -zoneHalfWidth ? 'short' : err > zoneHalfWidth ? 'long' : 'good',
  };
}
