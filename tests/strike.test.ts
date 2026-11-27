import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../src/core/contracts/index.ts';
import { createWorld, stepWorld } from '../src/core/sim/world.ts';
import { createBall, detectGoal, strike } from '../src/core/sim/ball.ts';
import { PITCH } from '../src/core/sim/pitch.ts';

const t = { ...DEFAULT_TUNING };
const idle = {
  move: { x: 0, y: 0 },
  moveMag: 0,
  sprint: false,
  controlledSprint: false,
  shield: false,
  strafe: false,
  kick: null,
  tackle: 'none' as const,
};

/**
 * These two are regression tests for bugs found while building Combo Forge, not decoration:
 *  - aim was treated as an offset from facing in one place and an absolute direction everywhere else,
 *    which put every shot 27 degrees off and made the ghost line a lie;
 *  - detectGoal tested only `x + r < 0`, so a ball in the far net read as a goal for the wrong team.
 */
describe('striking the ball', () => {
  it('keeps the ball above the turf when struck with lift', () => {
    const ball = createBall({ x: 80, y: 50 });
    strike(ball, { power: 0.7, aim: 0, lift: t['kick.liftAngle'], tuning: t });
    expect(ball.vz).toBeGreaterThan(0);
    expect(ball.z).toBeGreaterThan(0);
  });

  it('flies where the aim points, not facing plus aim', () => {
    const w = createWorld({
      humans: 1,
      perSide: 0,
      style: 'balanced',
      playerAt: { x: 80, y: 55 },
      facing: -0.55,
      ballAt: { x: 80.9, y: 54.2 },
    });
    // Aim straight right along the pitch: x should grow, y should stay put.
    const aim = 0;
    for (let i = 0; i < 240; i++) {
      const r = stepWorld(w, { ...idle, kick: i === 0 ? { kind: 'shot', power: 0.6, aim, assist: 0 } : null }, 1 / 120, t, {
        style: 'balanced',
        aiEnabled: false,
      });
      void r;
    }
    expect(w.ball.pos.x).toBeGreaterThan(86);
    expect(Math.abs(w.ball.pos.y - 54.2)).toBeLessThan(6);
  });

  it('scores only for the team attacking the net the ball went into', () => {
    const ball = createBall({ x: PITCH.length - 0.05, y: 34 });
    ball.pos.x = PITCH.length + 0.3;
    expect(detectGoal(ball)).toBe(0);

    const other = createBall({ x: 0.05, y: 34 });
    other.pos.x = -0.3;
    expect(detectGoal(other)).toBe(1);

    const wide = createBall({ x: PITCH.length + 0.3, y: 10 });
    expect(detectGoal(wide)).toBeNull();
  });

  it('does not score a ball that has not fully crossed the line', () => {
    const ball = createBall({ x: PITCH.length - 0.05, y: 34 });
    ball.pos.x = PITCH.length - 0.02;
    expect(detectGoal(ball)).toBeNull();
  });
});
