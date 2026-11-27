/**
 * Opponents are code, never an LLM. This is the off-ball and defending brain.
 *
 * Behaviour note (see SCOUT.md): one role anchor that slides with the ball, one urgency value from
 * ball distance and possession, then seek + separation + a press or cover term. The important
 * constraint is that an AI player is moved by the same stepPlayer as the human, with the same
 * acceleration and turn budgets, so it can be beaten by a good turn and cannot teleport.
 */

import type { PlayerState, Vec2 } from '../contracts/index.ts';
import { clamp } from '../math.ts';
import { PITCH } from './pitch.ts';

export type AiRole = 'keeper' | 'centreBack' | 'fullBack' | 'holdingMid' | 'mid' | 'winger' | 'striker';
export type AiStyle = 'balanced' | 'highPress' | 'lowBlock' | 'counter';

export interface AiContext {
  ball: Vec2;
  ballOwner: 0 | 1 | null;
  team: 0 | 1;
  style: AiStyle;
  /** The human player's team is the one being defended against. */
  defendingTeam: 0 | 1;
}

export interface AiPlan {
  dir: Vec2;
  mag: number;
  sprint: boolean;
  controlledSprint: boolean;
  shield: boolean;
  strafe: boolean;
}

const STYLE_SHIFT: Record<AiStyle, { line: number; press: number; compact: number }> = {
  balanced: { line: 0, press: 0.55, compact: 0.5 },
  highPress: { line: 8, press: 0.95, compact: 0.75 },
  lowBlock: { line: -10, press: 0.22, compact: 0.28 },
  counter: { line: -4, press: 0.4, compact: 0.45 },
};

/** Where this player wants to be, given the ball and its role. */
export function anchorFor(role: AiRole, ctx: AiContext, lineBase: Vec2): Vec2 {
  const s = STYLE_SHIFT[ctx.style];
  const teamDir = ctx.team === 0 ? 1 : -1;
  const ballX = ctx.ball.x;
  const offset = (ballX - 52.5) * 0.55; // the whole block slides with the ball

  // A defender pulls toward its own goal as the ball comes closer; a striker stays high.
  const depthByRole: Record<AiRole, number> = {
    keeper: 0,
    centreBack: 0.35,
    fullBack: 0.45,
    holdingMid: 0.55,
    mid: 0.7,
    winger: 0.85,
    striker: 0.95,
  };
  const depth = depthByRole[role];
  let x = lineBase.x + offset * depth * teamDir + s.line * teamDir * (1 - depth * 0.5);
  x = clamp(x, teamDir > 0 ? 4 : 12, teamDir > 0 ? 93 : 101);

  // Lateral: mark the nearest dangerous space, staying compact in the middle unless you are a winger.
  const towardsBall = clamp((ctx.ball.y - lineBase.y) * (role === 'winger' ? 0.65 : 0.4), -14, 14);
  const compactness = 1 - s.compact;
  const y = lineBase.y + towardsBall * compactness;
  return { x, y: clamp(y, 3, PITCH.width - 3) };
}

/**
 * The plan. Pressing is a decision: only the closest defender goes for the ball, everyone else holds
 * shape. That single rule is what stops the AI from looking like a swarm, and it is what a human
 * defender has to learn to do too (the brief's "not diving in").
 */
export function planAi(
  p: PlayerState,
  role: AiRole,
  ctx: AiContext,
  mates: PlayerState[],
): AiPlan {
  const s = STYLE_SHIFT[ctx.style];
  const toBall = { x: ctx.ball.x - p.pos.x, y: ctx.ball.y - p.pos.y };
  const distBall = Math.hypot(toBall.x, toBall.y);
  const defending = ctx.ballOwner !== ctx.team;

  const isClosest = mates
    .filter((m) => m.id !== p.id && m.team === p.team)
    .every((m) => Math.hypot(ctx.ball.x - m.pos.x, ctx.ball.y - m.pos.y) >= distBall);

  const anchor = anchorFor(role, ctx, p.anchor);
  let target: Vec2 = anchor;
  let urgency = 0.35;
  let sprint = false;

  if (defending) {
    if (role === 'keeper') {
      // Keeper tracks the ball laterally, stays on the line otherwise.
      const home = { x: p.team === 0 ? 3 : 102, y: 34 };
      target = { x: home.x, y: clamp(home.y + (ctx.ball.y - 34) * 0.25, 30, 38) };
      urgency = 0.2;
    } else if (isClosest && distBall < 28) {
      // Press: aim a little in front of the ball carrier, not at the ball, so you intercept.
      const ahead = 1.8 + s.press * 2.2;
      const ballSpeed = 1;
      target = { x: ctx.ball.x + ahead * ballSpeed, y: ctx.ball.y };
      urgency = 0.95;
      sprint = distBall > 9 && p.energy > 0.25;
    } else {
      // Hold shape, but shift toward the ball's lane.
      const cover = 0.25 + s.press * 0.25;
      target = {
        x: anchor.x + (ctx.ball.x - anchor.x) * cover,
        y: anchor.y + (ctx.ball.y - anchor.y) * cover * 0.8,
      };
      urgency = 0.4;
      sprint = distBall > 22 && p.energy > 0.4;
    }
  } else {
    // In possession (a teammate has it): support, do not crowd.
    const supportDist = 14;
    const dx = p.pos.x - ctx.ball.x;
    const dy = p.pos.y - ctx.ball.y;
    const d = Math.max(1, Math.hypot(dx, dy));
    target = { x: ctx.ball.x + (dx / d) * supportDist, y: ctx.ball.y + (dy / d) * supportDist };
    urgency = 0.45;
    sprint = d > 26 && p.energy > 0.5;
  }

  // Separation: push away from teammates closer than 4 m so nobody stacks.
  let sepX = 0;
  let sepY = 0;
  for (const m of mates) {
    if (m.id === p.id) continue;
    const dx = p.pos.x - m.pos.x;
    const dy = p.pos.y - m.pos.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.01 && d < 4) {
      sepX += (dx / d) * (4 - d);
      sepY += (dy / d) * (4 - d);
    }
  }

  const want = { x: target.x - p.pos.x + sepX * 1.6, y: target.y - p.pos.y + sepY * 1.6 };
  const mag = Math.min(1, Math.hypot(want.x, want.y) / 6);
  const dir = Math.hypot(want.x, want.y) > 0.01 ? { x: want.x / Math.hypot(want.x, want.y), y: want.y / Math.hypot(want.x, want.y) } : { x: 0, y: 0 };

  p.anchor = anchor;
  p.urgency = urgency;

  return {
    dir,
    mag,
    sprint: sprint && p.energy > 0.15,
    controlledSprint: false,
    shield: false,
    strafe: false,
  };
}

/** Tackle decision. Deliberately conservative: a good AI does not dive in either. */
export function wantsTackle(
  p: PlayerState,
  distBall: number,
  ballOwner: 0 | 1 | null,
  team: 0 | 1,
  style: AiStyle,
): 'none' | 'stand' | 'slide' {
  if (ballOwner === team) return 'none';
  if (p.cooldown > 0) return 'none';
  const aggression = STYLE_SHIFT[style].press;
  if (distBall < 1.6 && aggression > 0.4) return 'stand';
  if (distBall < 2.6 && aggression > 0.8) return 'slide';
  return 'none';
}
