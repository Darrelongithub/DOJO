/**
 * Pitch geometry, in metres, real scale. All of the sim works in metres and seconds; only the
 * renderer converts to pixels. That is what lets the same numbers be reasoned about against a real
 * match ("that pass was 18 m").
 */

import type { Goal, Pitch, Vec2 } from '../contracts/index.ts';

export const PITCH: Pitch = {
  length: 105,
  width: 68,
  goals: [
    { team: 0, x: 0, yMin: 34 - 3.66, yMax: 34 + 3.66 },
    { team: 1, x: 105, yMin: 34 - 3.66, yMax: 34 + 3.66 },
  ] as [Goal, Goal],
  box: { depth: 16.5, width: 40.32 },
};

export const GOAL_HEIGHT = 2.44;
export const PENALTY_SPOT_X = 11;
export const SPOT_Y = PITCH.width / 2;

export const clampToPitch = (p: Vec2, margin = 0): Vec2 => ({
  x: Math.min(PITCH.length - margin, Math.max(margin, p.x)),
  y: Math.min(PITCH.width - margin, Math.max(margin, p.y)),
});

/** Which goal a team attacks. Team 0 attacks +x. */
export function attackingGoal(team: 0 | 1): Goal {
  return PITCH.goals[team === 0 ? 1 : 0]!;
}

export function ownGoal(team: 0 | 1): Goal {
  return PITCH.goals[team === 0 ? 0 : 1]!;
}

export function goalCentre(g: Goal): Vec2 {
  return { x: g.x, y: (g.yMin + g.yMax) / 2 };
}

/** True if a ball at this position, below the bar, is inside the goal mouth. */
export function isGoal(pos: Vec2, z: number, radius: number): 0 | 1 | null {
  if (z - radius > GOAL_HEIGHT) return null;
  for (const g of PITCH.goals) {
    const insideX = g.x === 0 ? pos.x - radius <= 0 : pos.x + radius >= PITCH.length;
    const insideY = pos.y > g.yMin && pos.y < g.yMax;
    if (insideX && insideY) return g.team === 0 ? 1 : 0; // scorer is the other team
  }
  return null;
}

/** Distance from a point to the centre of a goal, used by shot assist and shot quality. */
export function distanceToGoal(p: Vec2, team: 0 | 1): number {
  const c = goalCentre(attackingGoal(team));
  return Math.hypot(c.x - p.x, c.y - p.y);
}

/**
 * The angle the goal mouth subtends from a point. A big angle means an easy finish; the brief's
 * finishing drills score against this, and the coach cites it.
 */
export function goalAngle(p: Vec2, team: 0 | 1): number {
  const g = attackingGoal(team);
  const a1 = Math.atan2(g.yMin - p.y, g.x - p.x);
  const a2 = Math.atan2(g.yMax - p.y, g.x - p.x);
  let d = Math.abs(a1 - a2);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
}

/** Is this point inside the penalty box of `team`'s own goal (i.e. defending it)? */
export function inOwnBox(p: Vec2, team: 0 | 1): boolean {
  const g = ownGoal(team);
  const yMin = PITCH.width / 2 - PITCH.box.width / 2;
  const yMax = PITCH.width / 2 + PITCH.box.width / 2;
  if (p.y < yMin || p.y > yMax) return false;
  return g.x === 0 ? p.x <= PITCH.box.depth : p.x >= PITCH.length - PITCH.box.depth;
}

/** Standard 4-3-3 anchor points in our x/y space, kick-off orientation, team 0 attacking +x. */
export function formation433(team: 0 | 1): Vec2[] {
  const line = (x: number, ys: number[]): Vec2[] => ys.map((y) => ({ x, y }));
  const back = team === 0 ? 18 : 105 - 18;
  const mid = team === 0 ? 42 : 105 - 42;
  const front = team === 0 ? 68 : 105 - 68;
  return [
    ...line(team === 0 ? 5 : 100, [34]),
    ...line(back, [8, 24, 44, 60]),
    ...line(mid, [18, 34, 50]),
    ...line(front, [12, 34, 56]),
  ];
}

/** Where the ball is when a drill starts, so every drill begins from a known state. */
export function kickoffSpot(team: 0 | 1): Vec2 {
  return { x: PITCH.length / 2, y: PITCH.width / 2 + (team === 0 ? 1.5 : -1.5) };
}
