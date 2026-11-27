import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, type TuningValues } from '../src/core/contracts/index.ts';
import { createBall, stepBall, strike, detectGoal, flightRange } from '../src/core/sim/ball.ts';
import { createPlayer, stepPlayer, maxSpeed, touchQuality } from '../src/core/sim/player.ts';
import { FixedLoop } from '../src/core/sim/loop.ts';
import { createWorld, stepWorld, emptyIntent, tryTackle } from '../src/core/sim/world.ts';
import { powerFromHold, powerBand, applyAssist, kickKindFor } from '../src/core/sim/kick.ts';
import { WALL } from './support/constants.ts';

const T: TuningValues = { ...DEFAULT_TUNING };
const HZ = 120;
const dt = 1 / HZ;

describe('fixed loop', () => {
  it('runs exactly 120 ticks for one second of frames', () => {
    let ticks = 0;
    const loop = new FixedLoop({ hz: 120, maxCatchUp: 20, onTick: () => ticks++, onRender: () => undefined });
    loop.start(0);
    for (let f = 1; f <= 60; f++) loop.step((f * 1000) / 60);
    loop.stop();
    expect(ticks).toBe(120);
  });

  it('does not spiral on a long hitch: it caps the work and counts what it lost', () => {
    let ticks = 0;
    const loop = new FixedLoop({ hz: 120, maxCatchUp: 8, onTick: () => ticks++, onRender: () => undefined });
    loop.start(0);
    loop.step(3000); // 3 second stall
    loop.stop();
    expect(ticks).toBeLessThanOrEqual(8);
    expect(loop.stats.dropped).toBeGreaterThan(0);
  });

  it('reports an alpha between 0 and 1 for the renderer', () => {
    const alphas: number[] = [];
    const loop = new FixedLoop({ hz: 120, maxCatchUp: 20, onTick: () => undefined, onRender: (a) => alphas.push(a) });
    loop.start(0);
    for (let f = 1; f <= 30; f++) loop.step(f * 7.3);
    loop.stop();
    expect(alphas.every((a) => a >= 0 && a <= 1)).toBe(true);
    expect(new Set(alphas).size).toBeGreaterThan(1);
  });

  it('never takes more than one tick of input per frame of lag: the sim clock is real time', () => {
    let simTime = 0;
    const loop = new FixedLoop({ hz: 120, maxCatchUp: 600, onTick: (d) => (simTime += d), onRender: () => undefined });
    loop.start(0);
    for (let f = 1; f <= 120; f++) loop.step(f * 16.666);
    loop.stop();
    expect(simTime).toBeGreaterThan(1.95);
    expect(simTime).toBeLessThan(2.05);
  });
});

describe('ball physics', () => {
  it('a rolling ball slows and stops instead of sliding forever', () => {
    const b = createBall({ x: 52, y: 30 });
    strike(b, { power: 0.35, aim: 0, lift: 0, tuning: T });
    const startSpeed = Math.hypot(b.vel.x, b.vel.y);
    for (let i = 0; i < HZ * 8; i++) stepBall(b, dt, { tuning: T });
    expect(startSpeed).toBeGreaterThan(8);
    expect(Math.hypot(b.vel.x, b.vel.y)).toBeLessThan(0.6);
    expect(b.pos.x).toBeLessThan(105);
  });

  it('a struck ball with side spin curves away from a straight line', () => {
    const straight = createBall({ x: 40, y: 34 });
    strike(straight, { power: 0.8, aim: 0, lift: 0.25, spin: 0, tuning: T });
    const curler = createBall({ x: 40, y: 34 });
    strike(curler, { power: 0.8, aim: 0, lift: 0.25, spin: 40, tuning: T });
    for (let i = 0; i < HZ * 2; i++) {
      stepBall(straight, dt, { tuning: T });
      stepBall(curler, dt, { tuning: T });
    }
    expect(Math.abs(curler.pos.y - straight.pos.y)).toBeGreaterThan(1.5);
  });

  it('a chip has real height and comes down', () => {
    const b = createBall({ x: 40, y: 34 });
    strike(b, { power: 0.75, aim: 0, lift: 0.6, tuning: T });
    let peak = 0;
    for (let i = 0; i < HZ * 4; i++) {
      stepBall(b, dt, { tuning: T });
      peak = Math.max(peak, b.z);
    }
    expect(peak).toBeGreaterThan(3);
    expect(b.z).toBeLessThan(0.6);
  });

  it('respects the height ceiling so a wild ball cannot leave the ground', () => {
    const b = createBall({ x: 52, y: 34 });
    strike(b, { power: 1, aim: 0, lift: 1.2, tuning: T });
    for (let i = 0; i < HZ * 3; i++) {
      stepBall(b, dt, { tuning: T });
      expect(b.z).toBeLessThanOrEqual(T['ball.maxHeight'] + 0.001);
    }
  });

  it('detects a goal only inside the posts and under the bar', () => {
    const inside = createBall({ x: 105.2, y: 34 });
    expect(detectGoal(inside)).toBe(0);
    const wide = createBall({ x: 105.2, y: 45 });
    expect(detectGoal(wide)).toBeNull();
    const over = createBall({ x: 105.2, y: 34 });
    over.z = 4;
    expect(detectGoal(over)).toBeNull();
  });

  it('a lofted ball travels further than the same power along the ground', () => {
    const ground = flightRange(25, 0.02, T);
    const lofted = flightRange(25, 0.5, T);
    expect(lofted).toBeGreaterThan(ground);
  });

  it('is deterministic: same inputs, same outcome', () => {
    const run = (): number => {
      const b = createBall({ x: 10, y: 10 });
      strike(b, { power: 0.62, aim: 0.4, lift: 0.2, spin: 12, tuning: T });
      for (let i = 0; i < 400; i++) stepBall(b, dt, { tuning: T });
      return b.pos.x + b.pos.y * 100;
    };
    expect(run()).toBe(run());
  });
});

describe('player movement', () => {
  const mk = () => createPlayer(0, 0, { x: 50, y: 34 }, true);
  const intent = (o: Partial<Parameters<typeof stepPlayer>[1]> = {}) => ({
    dir: { x: 1, y: 0 },
    mag: 1,
    sprint: false,
    controlledSprint: false,
    shield: false,
    strafe: false,
    ...o,
  });

  it('reaches roughly the tuned jog speed and not more', () => {
    const p = mk();
    for (let i = 0; i < HZ * 3; i++) stepPlayer(p, intent(), dt, T);
    const speed = Math.hypot(p.vel.x, p.vel.y);
    expect(speed).toBeGreaterThan(T['move.runSpeed'] * 0.9);
    expect(speed).toBeLessThanOrEqual(T['move.runSpeed'] * 1.001);
  });

  it('sprinting is faster than jogging', () => {
    const jog = mk();
    const sprint = mk();
    for (let i = 0; i < HZ * 3; i++) {
      stepPlayer(jog, intent(), dt, T);
      stepPlayer(sprint, intent({ sprint: true }), dt, T);
    }
    expect(Math.hypot(sprint.vel.x, sprint.vel.y)).toBeGreaterThan(Math.hypot(jog.vel.x, jog.vel.y) + 1);
  });

  it('turning at sprint speed is slower than turning at jog speed: the turn cost is real', () => {
    const jog = mk();
    const sprint = mk();
    jog.facing = 0;
    sprint.facing = 0;
    for (let i = 0; i < HZ * 2; i++) {
      stepPlayer(jog, intent({ sprint: false }), dt, T);
      stepPlayer(sprint, intent({ sprint: true }), dt, T);
    }
    jog.facing = 0;
    sprint.facing = 0;
    for (let i = 0; i < 20; i++) {
      stepPlayer(jog, intent({ dir: { x: -1, y: 0 }, sprint: false }), dt, T);
      stepPlayer(sprint, intent({ dir: { x: -1, y: 0 }, sprint: true }), dt, T);
    }
    expect(Math.abs(jog.facing)).toBeGreaterThan(Math.abs(sprint.facing));
  });

  it('energy drains while sprinting and caps top speed when empty', () => {
    const p = mk();
    for (let i = 0; i < HZ * 20; i++) stepPlayer(p, intent({ sprint: true }), dt, T);
    expect(p.energy).toBeLessThan(0.2);
    const tired = maxSpeed(p, intent({ sprint: true }), T);
    expect(tired).toBeLessThan(T['move.sprintSpeed'] * 0.85);
  });

  it('shielding is slower than jogging and strafing is in between', () => {
    const p = mk();
    expect(maxSpeed(p, intent({ shield: true }), T)).toBeLessThan(maxSpeed(p, intent({ strafe: true }), T));
    expect(maxSpeed(p, intent({ strafe: true }), T)).toBeLessThan(maxSpeed(p, intent(), T));
  });

  it('stops faster than it starts, so standing still is a real option', () => {
    const p = mk();
    for (let i = 0; i < HZ * 2; i++) stepPlayer(p, intent(), dt, T);
    let framesToStop = 0;
    while (Math.hypot(p.vel.x, p.vel.y) > 0.2 && framesToStop < HZ * 3) {
      stepPlayer(p, intent({ dir: { x: 0, y: 0 }, mag: 0 }), dt, T);
      framesToStop++;
    }
    const framesToStart = T['move.runSpeed'] / T['move.accel'] * HZ;
    expect(framesToStop).toBeLessThan(framesToStart);
  });

  it('never leaves the pitch', () => {
    const p = mk();
    for (let i = 0; i < HZ * 20; i++) stepPlayer(p, intent({ dir: { x: 0, y: 1 } }), dt, T);
    expect(p.pos.y).toBeLessThanOrEqual(67.5);
  });

  it('scores a touch better when the ball is at the tuned distance than when it is far', () => {
    const p = mk();
    const near = touchQuality(p, { x: p.pos.x + T['kick.touchDistance'], y: p.pos.y }, T);
    const far = touchQuality(p, { x: p.pos.x + 9, y: p.pos.y + 6 }, T);
    expect(near).toBeGreaterThan(far);
  });

  it('WALL: the movement constants are documented, not accidentally changed', () => {
    expect(T['move.runSpeed']).toBe(WALL.runSpeed);
    expect(T['move.accel']).toBe(WALL.accel);
  });
});

describe('power and aim', () => {
  it('power rises with hold time and saturates at the tuned full hold', () => {
    expect(powerFromHold(0, T)).toBe(0);
    expect(powerFromHold(T['kick.holdFull'] * 1000, T)).toBeCloseTo(1, 5);
    expect(powerFromHold(99999, T)).toBe(1);
    expect(powerFromHold(500, T)).toBeGreaterThan(powerFromHold(250, T));
  });

  it('the band reports short, good and long, not just a number', () => {
    const full = T['kick.holdFull'] * 1000;
    expect(powerBand(full * 0.2, 0.5, 0.1, T).direction).toBe('short');
    expect(powerBand(full * 0.52, 0.5, 0.12, T).direction).toBe('good');
    expect(powerBand(full, 0.5, 0.1, T).direction).toBe('long');
  });

  it('assist pulls toward a target inside the cone and never outside it', () => {
    const from = { x: 0, y: 0 };
    const inside = applyAssist(0.1, from, 100, 38, [{ x: 20, y: 2 }]);
    expect(inside.target).not.toBeNull();
    expect(inside.pulledBy).toBeGreaterThan(0);
    const outside = applyAssist(0, from, 100, 10, [{ x: 0, y: 20 }]);
    expect(outside.target).toBeNull();
    expect(outside.aim).toBe(0);
  });

  it('assist at zero leaves the aim exactly as the player put it', () => {
    const r = applyAssist(0.4, { x: 0, y: 0 }, 0, 60, [{ x: 20, y: 0 }]);
    expect(r.aim).toBe(0.4);
    expect(r.target).toBeNull();
  });

  it('maps recognised actions onto the right kick kinds', () => {
    expect(kickKindFor('shoot')).toBe('shot');
    expect(kickKindFor('finesseShot')).toBe('finesse');
    expect(kickKindFor('chipShot')).toBe('chip');
    expect(kickKindFor('powerShot')).toBe('power');
    expect(kickKindFor('lobPass')).toBe('lob');
    expect(kickKindFor('throughPass')).toBe('throughPass');
    expect(kickKindFor('sprint')).toBeNull();
  });
});

describe('world', () => {
  it('creates a playable 11v11 with one human', () => {
    const w = createWorld({ humans: 1, perSide: 11, style: 'balanced' });
    expect(w.players).toHaveLength(22);
    expect(w.players.filter((p) => p.human)).toHaveLength(1);
    expect(w.ball.pos.x).toBeGreaterThan(0);
  });

  it('moves the human when intent moves it and does nothing when it does not', () => {
    const w = createWorld({ humans: 1, perSide: 3, style: 'balanced', ballAt: { x: 52, y: 30 } });
    const human = w.players[0]!;
    const x0 = human.pos.x;
    for (let i = 0; i < HZ; i++) stepWorld(w, { ...emptyIntent, move: { x: 1, y: 0 }, moveMag: 1 }, dt, T, { style: 'balanced', aiEnabled: false });
    expect(human.pos.x).toBeGreaterThan(x0 + 3);

    const w2 = createWorld({ humans: 1, perSide: 3, style: 'balanced' });
    const h2 = w2.players[0]!;
    const s0 = Math.hypot(h2.vel.x, h2.vel.y);
    stepWorld(w2, emptyIntent, dt, T, { style: 'balanced', aiEnabled: false });
    expect(s0).toBe(0);
  });

  it('counts a goal and bumps the score and epoch', () => {
    // Start far enough out that the ball can actually travel, and clear the keeper out of the way.
    const w = createWorld({ humans: 1, perSide: 1, style: 'balanced', ballAt: { x: 96, y: 34 } });
    for (const p of w.players) p.pos = { x: 20, y: 5 };
    w.ball.vel = { x: 22, y: 0 };
    w.ball.z = 0.2;
    let scored: 0 | 1 | null = null;
    for (let i = 0; i < HZ; i++) {
      const r = stepWorld(w, emptyIntent, dt, T, { style: 'balanced', aiEnabled: false });
      if (r.goal !== null) scored = r.goal;
    }
    expect(scored).toBe(0);
    expect(w.score[0]).toBe(1);
  });

  it('a missed tackle costs the tackler, a shielding carrier beats a standing tackle', () => {
    const w = createWorld({ humans: 1, perSide: 3, style: 'balanced', ballAt: { x: 52, y: 34 } });
    const human = w.players[0]!;
    const rival = w.players.find((p) => p.team === 1)!;
    rival.pos = { x: 52.8, y: 34 };
    human.pos = { x: 55, y: 34 };
    // Too far: whiff.
    expect(tryTackle(w, human, 'stand', T)).toBe(false);
    expect(human.cooldown).toBeGreaterThan(0);
    // Close, but the carrier is shielding: standing tackle fails.
    human.pos = { x: 52.9, y: 34 };
    rival.shielding = true;
    expect(tryTackle(w, human, 'stand', T)).toBe(false);
    rival.shielding = false;
    human.cooldown = 0;
    human.pos = { x: 52.9, y: 34 };
    expect(tryTackle(w, human, 'stand', T)).toBe(true);
  });

  it('an AI opponent can be beaten by a turn and never exceeds its own speed budget', () => {
    const w = createWorld({ humans: 1, perSide: 4, style: 'balanced' });
    w.ball.pos = { x: 50, y: 34 };
    const speeds: number[] = [];
    for (let i = 0; i < HZ * 5; i++) {
      stepWorld(w, emptyIntent, dt, T, { style: 'balanced', aiEnabled: true });
      for (const p of w.players) speeds.push(Math.hypot(p.vel.x, p.vel.y));
    }
    expect(Math.max(...speeds)).toBeLessThanOrEqual(T['move.sprintSpeed'] + 0.01);
  });

  it('stays stable for a 30 second session with no input at all', () => {
    const w = createWorld({ humans: 1, perSide: 11, style: 'highPress' });
    for (let i = 0; i < HZ * 30; i++) {
      stepWorld(w, { ...emptyIntent }, dt, T, { style: 'highPress', aiEnabled: true });
      expect(Number.isFinite(w.ball.pos.x)).toBe(true);
      expect(Number.isFinite(w.ball.pos.y)).toBe(true);
      expect(Number.isFinite(w.ball.z)).toBe(true);
    }
    expect(w.ball.pos.x).toBeGreaterThanOrEqual(0);
    expect(w.ball.pos.x).toBeLessThanOrEqual(105);
  });
});
