/**
 * The world: the join between input, players, ball and AI. One function, `stepWorld`, is the only
 * place state changes. Everything is deterministic given (state, intent, tuning, dt), which is what
 * makes a replay, an "ideal line" and a unit test possible.
 */

import type {
  HumanIntent,
  KickRequest,
  PlayerState,
  TuningValues,
  Vec2,
  WorldState,
} from '../contracts/index.ts';
import { clamp, wrapAngle } from '../math.ts';
import { createBall, stepBall, strike } from './ball.ts';
import { createPlayer, stepPlayer, touchQuality, type MoveIntent } from './player.ts';
import { performKick } from './kick.ts';
import { PITCH, formation433, goalCentre, attackingGoal, isGoal } from './pitch.ts';
import { planAi, type AiRole, type AiStyle, wantsTackle } from './ai.ts';

export interface WorldOptions {
  /** 1 human + N AI per side, or a lone player on an empty pitch. */
  humans: number;
  perSide: number;
  style: AiStyle;
  seed?: number;
  /** Drill scenes place people by hand. */
  ballAt?: Vec2;
  playerAt?: Vec2;
  facing?: number;
}

const ROLES_BY_INDEX: AiRole[] = [
  'keeper',
  'centreBack',
  'centreBack',
  'fullBack',
  'fullBack',
  'holdingMid',
  'mid',
  'mid',
  'winger',
  'winger',
  'striker',
];

export function createWorld(opts: WorldOptions): WorldState {
  const players: PlayerState[] = [];
  const home = formation433(0);
  const away = formation433(1);

  // `perSide: 0` means a lone player on an empty pitch, so the humans must still exist. Without this
  // the drill screens crashed on the first tick: there was no players[0] to give to the camera.
  const homeCount = Math.max(opts.perSide, opts.humans);
  for (let i = 0; i < homeCount; i++) {
    const spot = home[i] ?? { x: 52, y: 34 };
    players.push(createPlayer(i, 0, opts.playerAt && i === 0 ? opts.playerAt : spot, i < opts.humans));
  }
  for (let i = 0; i < opts.perSide; i++) {
    const spot = away[i] ?? { x: 53, y: 34 };
    players.push(createPlayer(100 + i, 1, spot, false));
  }
  const human = players[0]!;
  if (opts.facing !== undefined) human.facing = opts.facing;

  const ballPos = opts.ballAt ?? { x: human.pos.x + 1.1, y: human.pos.y };
  return {
    tick: 0,
    clock: 0,
    pitch: PITCH,
    ball: createBall(ballPos),
    players,
    score: [0, 0],
    epoch: 0,
    awaitingRestart: false,
  };
}

export const emptyIntent: HumanIntent = {
  move: { x: 0, y: 0 },
  moveMag: 0,
  sprint: false,
  controlledSprint: false,
  shield: false,
  strafe: false,
  kick: null,
  tackle: 'none',
};

export interface StepResult {
  goal: 0 | 1 | null;
  /** Set when a keeper got a hand to it. Drills want this: "beat the keeper" needs to know he tried. */
  saved?: boolean;
  kicked: ReturnType<typeof performKick> | null;
  bounced: boolean;
  /** Set when the human took the ball off an opponent. */
  tackleWon: boolean;
  /** Set when the ball was knocked away from the human. */
  turnover: boolean;
}

const BALL_CONTROL_RADIUS = 1.35;

/** A keeper is whoever holds the keeper role, or the last man back when no role is set. */
function isKeeper(p: PlayerState, w: WorldState): boolean {
  if (p.role === 'keeper') return true;
  if (p.role) return false;
  const mates = w.players.filter((m) => m.team === p.team);
  const goalX = p.team === 0 ? 0 : PITCH.length;
  const nearest = [...mates].sort((a, b) => Math.abs(a.pos.x - goalX) - Math.abs(b.pos.x - goalX))[0];
  return nearest?.id === p.id;
}

/**
 * Advance the world by `dt` seconds (1/120 from the loop). `intent` is the human's resolved input,
 * or null for a demo/AI-only tick.
 */
export function stepWorld(
  w: WorldState,
  intent: HumanIntent | null,
  dt: number,
  t: TuningValues,
  opts: { style: AiStyle; aiEnabled: boolean },
): StepResult {
  w.tick++;
  w.clock += dt;

  const human = w.players.find((p) => p.human) ?? null;
  const owner = ballOwner(w, t);
  const res: StepResult = { goal: null, saved: false, kicked: null, bounced: false, tackleWon: false, turnover: false };

  // ---- human player
  if (human && intent) {
    const mi: MoveIntent = {
      dir: intent.move,
      mag: intent.moveMag,
      sprint: intent.sprint,
      controlledSprint: intent.controlledSprint,
      shield: intent.shield,
      strafe: intent.strafe,
    };
    stepPlayer(human, mi, dt, t);
    if (intent.kick) {
      res.kicked = performKick(w.ball, human, intent.kick, targetsFor(w, human, t), { tuning: t });
      human.control = 0;
      human.cooldown = intent.kick.kind === 'shot' || intent.kick.kind === 'finesse' || intent.kick.kind === 'power' ? 0.32 : 0.14;
    }
    if (intent.tackle !== 'none') {
      const won = tryTackle(w, human, intent.tackle, t);
      res.tackleWon = won;
      if (!won) res.turnover = true;
    }
  }

  // ---- AI players
  if (opts.aiEnabled) {
    for (const p of w.players) {
      if (p.human) continue;
      // An explicit role wins: a drill can place a keeper and mean it. Otherwise the roster order decides.
      const role =
        p.role ??
        (ROLES_BY_INDEX[Math.min(ROLES_BY_INDEX.length - 1, w.players.filter((x) => x.team === p.team).indexOf(p))] ??
          'mid');
      const plan = planAi(
        p,
        role,
        { ball: w.ball.pos, ballOwner: owner, team: p.team, style: opts.style, defendingTeam: p.team === 0 ? 0 : 1 },
        w.players.filter((m) => m.team === p.team),
      );
      stepPlayer(p, plan, dt, t);
      const distBall = Math.hypot(w.ball.pos.x - p.pos.x, w.ball.pos.y - p.pos.y);
      const tackle = wantsTackle(p, distBall, owner, p.team, opts.style);
      if (tackle !== 'none' && owner !== p.team) {
        p.cooldown = 0.45;
        if (distBall < 1.9) {
          // A successful AI tackle knocks the ball away from the human and gives control up.
          const away = { x: w.ball.pos.x - p.pos.x, y: w.ball.pos.y - p.pos.y };
          const d = Math.max(0.01, Math.hypot(away.x, away.y));
          strike(w.ball, { power: 0.28, aim: Math.atan2(away.y / d, away.x / d), lift: 0.05, tuning: t, team: p.team, playerId: p.id });
          if (human && owner === human.team) res.turnover = true;
        }
      }
    }
  }

  // ---- keeper: dive at a shot that is going to pass close to him
  if (opts.aiEnabled) {
    for (const p of w.players) {
      if (p.human || p.team === w.ball.lastTouch) continue;
      if (!isKeeper(p, w)) continue;
      if (p.cooldown > 0) continue;
      const goalX = p.team === 0 ? 0 : PITCH.length;
      const toBallX = Math.abs(w.ball.pos.x - goalX);
      const speed = Math.hypot(w.ball.vel.x, w.ball.vel.y);
      const headingAtGoal = Math.abs(w.ball.vel.x) > 1 && Math.sign(w.ball.vel.x) === Math.sign(goalX - w.ball.pos.x);
      if (toBallX > 20 || speed < 9 || !headingAtGoal || w.ball.z > 2.4) continue;
      // Where the ball will be when it reaches his line. That is where he dives, not where it is now.
      const timeToLine = Math.max(0, toBallX) / Math.max(1, Math.abs(w.ball.vel.x));
      const predictedY = w.ball.pos.y + w.ball.vel.y * timeToLine;
      const reach = 3.1 + Math.min(1.2, speed / 30);
      const canReach = Math.abs(predictedY - p.pos.y) < reach && w.ball.z < 2.1;
      p.cooldown = 0.9;
      p.diving = canReach ? 'reach' : 'wrong';
      if (canReach) {
        // A save is a deflection, not a catch: the ball goes wide rather than dying at his feet.
        const away = { x: w.ball.pos.x - goalX, y: predictedY - 34 };
        const d = Math.max(0.01, Math.hypot(away.x, away.y));
        strike(w.ball, {
          power: 0.34,
          aim: Math.atan2(away.y / d, away.x / d),
          lift: 0.18,
          tuning: t,
          team: p.team,
          playerId: p.id,
        });
        res.saved = true;
      }
    }
  }

  // ---- ball
  const before = { ...w.ball.pos };
  const b = stepBall(w.ball, dt, { tuning: t });
  res.bounced = b.bounced;
  if (!w.awaitingRestart) {
    const goal = isGoal(
      { x: (before.x + w.ball.pos.x) / 2, y: (before.y + w.ball.pos.y) / 2 },
      w.ball.z,
      t['ball.radius'],
    );
    if (goal !== null) {
      res.goal = goal;
      w.score[goal]++;
      w.epoch++;
      w.awaitingRestart = true;
    }
  }

  // ---- control: whoever is closest to a slow-enough ball gains it
  const nearest = closestToBall(w);
  if (nearest) {
    const d = Math.hypot(nearest.pos.x - w.ball.pos.x, nearest.pos.y - w.ball.pos.y);
    const speed = Math.hypot(w.ball.vel.x, w.ball.vel.y);
    if (d < BALL_CONTROL_RADIUS && speed < 11 && w.ball.z < 1.2) {
      const q = touchQuality(nearest, w.ball.pos, t);
      nearest.control = clamp(nearest.control + q * dt * 6, 0, 1);
      // Dribble touch: keep the ball a tuned gap ahead, and slow it so it does not run away.
      const gap = t['kick.touchDistance'] * (nearest.sprinting ? 1.7 : 1);
      const wantX = nearest.pos.x + Math.cos(nearest.facing) * gap;
      const wantY = nearest.pos.y + Math.sin(nearest.facing) * gap;
      const pull = 6.5 * q;
      w.ball.vel.x += (wantX - w.ball.pos.x) * pull * dt * 2;
      w.ball.vel.y += (wantY - w.ball.pos.y) * pull * dt * 2;
      const cap = t['move.runSpeed'] * (nearest.sprinting ? 1.35 : 1.05);
      const s = Math.hypot(w.ball.vel.x, w.ball.vel.y);
      if (s > cap) {
        w.ball.vel.x *= cap / s;
        w.ball.vel.y *= cap / s;
      }
      w.ball.lastTouch = nearest.team;
      w.ball.lastTouchPlayer = nearest.id;
    }
  }

  return res;
}

/** Pass targets: teammates ahead of the ball, plus the goal. */
export function targetsFor(w: WorldState, p: PlayerState, _t: TuningValues): { passes: Vec2[]; goal: Vec2 } {
  const passes = w.players
    .filter((m) => m.team === p.team && m.id !== p.id)
    .filter((m) => Math.hypot(m.pos.x - p.pos.x, m.pos.y - p.pos.y) < 45)
    .map((m) => ({
      // Aim where the runner will be, not where he is: a pass into feet is a pass into a tackle.
      x: m.pos.x + m.vel.x * 0.45,
      y: m.pos.y + m.vel.y * 0.45,
    }));
  return { passes, goal: goalCentre(attackingGoal(p.team)) };
}

export function ballOwner(w: WorldState, t: TuningValues): 0 | 1 | null {
  let best: PlayerState | null = null;
  let bestD = Infinity;
  for (const p of w.players) {
    const d = Math.hypot(p.pos.x - w.ball.pos.x, p.pos.y - w.ball.pos.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (!best || bestD > t['kick.touchDistance'] * 1.6 || w.ball.z > 1.4) return null;
  return best.team;
}

function closestToBall(w: WorldState): PlayerState | null {
  let best: PlayerState | null = null;
  let bestD = Infinity;
  for (const p of w.players) {
    const d = Math.hypot(p.pos.x - w.ball.pos.x, p.pos.y - w.ball.pos.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/**
 * Tackling. A tackle is a contest: distance, angle, and whether the attacker was shielding.
 * A miss costs the tackler his recovery and leaves him behind the ball, which is exactly the
 * punishment the brief's defending curriculum is built around.
 */
export function tryTackle(w: WorldState, p: PlayerState, kind: 'stand' | 'hard' | 'slide', t: TuningValues): boolean {
  const opponent = w.players
    .filter((o) => o.team !== p.team)
    .map((o) => ({ o, d: Math.hypot(o.pos.x - w.ball.pos.x, o.pos.y - w.ball.pos.y) }))
    .sort((a, b) => a.d - b.d)[0];
  if (!opponent) return false;

  const distToBall = Math.hypot(p.pos.x - w.ball.pos.x, p.pos.y - w.ball.pos.y);
  const reach = kind === 'slide' ? 2.9 : kind === 'hard' ? 2.1 : 1.6;
  p.cooldown = kind === 'slide' ? 0.85 : kind === 'hard' ? 0.55 : 0.36;

  if (distToBall > reach) {
    // Whiff. The recovery is already on the cooldown; the attacker keeps the ball.
    return false;
  }
  // Shielding beats a standing tackle; you need to go round it.
  const shielded = opponent.o.shielding && kind === 'stand';
  if (shielded) return false;

  const dir = { x: opponent.o.pos.x - p.pos.x, y: opponent.o.pos.y - p.pos.y };
  const d = Math.max(0.01, Math.hypot(dir.x, dir.y));
  strike(w.ball, {
    power: kind === 'slide' ? 0.4 : kind === 'hard' ? 0.32 : 0.18,
    aim: Math.atan2(dir.y / d, dir.x / d),
    lift: kind === 'slide' ? 0.12 : 0.02,
    tuning: t,
    team: p.team,
    playerId: p.id,
  });
  opponent.o.control = 0;
  return true;
}

/** Reset for a drill or a goal: put everyone back, put the ball back. */
export function resetScene(w: WorldState, ballAt: Vec2, playerAt?: Vec2, facing?: number): void {
  w.epoch++;
  w.awaitingRestart = false;
  w.ball.pos = { ...ballAt };
  w.ball.vel = { x: 0, y: 0 };
  w.ball.z = 0;
  w.ball.vz = 0;
  w.ball.spin = 0;
  w.ball.topspin = 0;
  const human = w.players.find((p) => p.human);
  if (human && playerAt) {
    human.pos = { ...playerAt };
    human.vel = { x: 0, y: 0 };
    human.control = 1;
    human.cooldown = 0;
    if (facing !== undefined) human.facing = facing;
  }
}

/** A read-only snapshot for the "ideal vs attempt" overlay. */
export interface GhostSample {
  t: number;
  ball: Vec2;
  player: Vec2;
}

export function sample(w: WorldState): GhostSample {
  const human = w.players.find((p) => p.human);
  return {
    t: w.clock,
    ball: { ...w.ball.pos },
    player: human ? { ...human.pos } : { x: 0, y: 0 },
  };
}

/** Signed shortest angle from a player's facing to a point, for aim readouts. */
export function angleToPoint(from: Vec2, facing: number, to: Vec2): number {
  return wrapAngle(Math.atan2(to.y - from.y, to.x - from.x) - facing);
}

export type { KickRequest };
