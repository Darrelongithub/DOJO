import { describe, expect, it } from 'vitest';
import type { BallState } from '../src/contracts/game-state';
import type { Vec } from '../src/contracts/input';
import { crossLine, moveBall } from '../src/sim/ball';
import { cleanTuning, DEFAULTS, PARAMS } from '../src/sim/tuning';
import { BOARDS, DT, TICK_MS, World } from '../src/sim/world';
import type { WorldEvent } from '../src/sim/world';

const T = cleanTuning({});
const O: Vec = { x: 0, y: 0 };
const ballAt = (over: Partial<BallState>): BallState => ({ pos: { x: 0, y: 0 }, z: 0, vel: { x: 0, y: 0 }, vz: 0, spin: { side: 0, top: 0 }, ...over });

class Rig {
  w: World;
  log: WorldEvent[] = [];
  private seq = 0;
  constructor(tuning: Record<string, number> = {}) { this.w = new World(cleanTuning(tuning)); this.run(300); }
  run(ms: number, move: Vec = O): this { for (let i = 0; i < Math.round(ms / TICK_MS); i++) this.log.push(...this.w.step(move)); return this; }
  press(actionId: string, supersedes?: number): number { const seq = ++this.seq; this.w.command({ type: 'start', seq, actionId, ...(supersedes === undefined ? {} : { supersedes }) }); return seq; }
  release(seq: number, holdMs: number, cancelled = false): void { this.w.command({ type: 'end', seq, holdMs, cancelled }); }
  kick(actionId: string, holdMs: number, move: Vec = { x: 1, y: 0 }, after = 2500): this { const s = this.press(actionId); this.run(holdMs, move); this.release(s, holdMs); return this.run(after, move); }
  of<K extends WorldEvent['type']>(type: K): Extract<WorldEvent, { type: K }>[] { return this.log.filter((e): e is Extract<WorldEvent, { type: K }> => e.type === type); }
  get gap(): number { return Math.hypot(this.w.ball.pos.x - this.w.player.pos.x, this.w.ball.pos.y - this.w.player.pos.y); }
}

describe('ball', () => {
  it('rolls to a stop', () => {
    const b = ballAt({ vel: { x: 15, y: 0 } });
    for (let i = 0; i < 120 * 12; i++) moveBall(b, DT, T);
    expect(b.vel.x).toBe(0);
    expect(b.pos.x).toBeGreaterThan(20);
  });
  it('bounces lower each time, then settles', () => {
    const b = ballAt({ z: 5 });
    const hits: number[] = [];
    for (let i = 0; i < 120 * 10; i++) { const e = moveBall(b, DT, T); if (e?.type === 'bounce') hits.push(e.speed); }
    expect(hits.length).toBeGreaterThan(2);
    expect(hits).toEqual([...hits].sort((x, y) => y - x));
    expect([b.z, b.vz]).toEqual([0, 0]);
  });
  it('bends to the kicker\'s left with side spin, without speeding up', () => {
    const b = ballAt({ vel: { x: 20, y: 0 }, vz: 6, spin: { side: 0.5, top: 0 } });
    for (let i = 0; i < 90; i++) moveBall(b, DT, T);
    expect(b.pos.y).toBeLessThan(-1);
    expect(Math.hypot(b.vel.x, b.vel.y)).toBeLessThan(20);
  });
});

describe('goal line', () => {
  const cross = (y: number, z: number): string | undefined => crossLine(ballAt({ pos: { x: 52.7, y }, z, vel: { x: 30, y: 0 } }), { x: 52.4, y, z })?.type;
  it('tells goal, frame and wide apart', () => {
    expect(cross(0, 1)).toBe('goal');
    expect(cross(3.4, 0.2)).toBe('goal');
    expect(cross(3.66, 1)).toBe('post');
    expect(cross(-3.66, 1)).toBe('post');
    expect(cross(0, 2.44)).toBe('post');
    expect(cross(0, 3)).toBe('out');
    expect(cross(5, 0)).toBe('out');
  });
  it('sends a post shot back into play', () => {
    const b = ballAt({ pos: { x: 52.7, y: 3.66 }, vel: { x: 30, y: 0 } });
    crossLine(b, { x: 52.4, y: 3.66, z: 0 });
    expect(b.vel.x).toBeLessThan(0);
    expect(b.pos.x).toBeLessThan(52.5);
  });
});

describe('dribbling', () => {
  it('keeps the ball through a jogging right-angle turn', () => {
    const r = new Rig().run(1500, { x: 1, y: 0 }).run(1500, { x: 0, y: 1 });
    expect(r.w.hasBall).toBe(true);
    expect(r.gap).toBeLessThan(1.3);
    expect(r.w.player.pos.y).toBeGreaterThan(5);
  });
  it('keeps the ball through a jogging about-turn', () => {
    const r = new Rig().run(1200, { x: 1, y: 0 }).run(1500, { x: -1, y: 0 });
    expect(r.w.hasBall).toBe(true);
    expect(r.gap).toBeLessThan(1.3);
  });
  it('pushes further ahead and turns wider when sprinting', () => {
    const go = (sprint: boolean): { lead: number; wide: number } => {
      const r = new Rig();
      if (sprint) r.press('sprint');
      let lead = 0;
      for (let i = 0; i < 150; i++) { r.run(TICK_MS, { x: 1, y: 0 }); lead = Math.max(lead, r.gap); }
      const x = r.w.player.pos.x;
      r.run(900, { x: 0, y: 1 });
      return { lead, wide: r.w.player.pos.x - x };
    };
    const jog = go(false); const sprint = go(true);
    expect(sprint.lead).toBeGreaterThan(jog.lead + 0.5);
    expect(sprint.wide).toBeGreaterThan(jog.wide * 2);
  });
  it('can sprint in a straight line without losing it', () => {
    const r = new Rig(); r.press('sprint'); r.run(2300, { x: 1, y: 0 });
    expect(r.w.hasBall).toBe(true);
  });
  it('faces forward while strafing', () => {
    const r = new Rig(); r.press('strafe-dribble'); r.run(800, { x: 0, y: 1 });
    expect(r.w.player.facing).toBe(0);
    expect(r.w.hasBall).toBe(true);
  });
});

describe('kicking', () => {
  it('goes harder the longer you hold', () => {
    const speed = (ms: number): number => new Rig().kick('ground-pass', ms, { x: 0, y: 1 }).of('kick')[0]?.speed ?? 0;
    expect(speed(100)).toBeLessThan(speed(500));
    expect(speed(1000)).toBe(speed(1600));
  });
  it('never swallows a shot taken at full sprint, whenever you let go', () => {
    for (let wait = 500; wait < 1300; wait += 45) {
      const r = new Rig(); r.w.player.pos.x = 5; r.w.newBall(); r.press('sprint');
      r.run(wait, { x: 1, y: 0 }); r.kick('shot', 60, { x: 1, y: 0 }, 550);
      expect(r.of('kick'), `after ${wait} ms`).toHaveLength(1);
    }
  });
  it('scores with a sensible shot and skies a full-power one', () => {
    expect(new Rig().kick('shot', 450).of('goal')).toHaveLength(1);
    expect(new Rig().kick('shot', 1000).of('out')).toHaveLength(1);
  });
  it('curls a finesse shot and still finds the target', () => {
    const r = new Rig().kick('finesse-shot', 500, { x: 1, y: 0.1 });
    expect(r.of('goal')).toHaveLength(1);
  });
  it('assist pulls a wide shot inside the post, and does nothing at 0', () => {
    const wide = { x: 0.98, y: 0.2 };
    expect(new Rig({ assist: 100 }).kick('low-driven-shot', 400, wide).of('goal')).toHaveLength(1);
    expect(new Rig({ assist: 0 }).kick('low-driven-shot', 400, wide).of('goal')).toHaveLength(0);
  });
  it('strikes first time when the button is let go just before the ball arrives', () => {
    const r = new Rig();
    r.w.ball = ballAt({ pos: { x: 34, y: 0 }, vel: { x: -13, y: 0 } }); r.w.hasBall = false;
    r.run(100); r.kick('shot', 150, { x: 1, y: 0 }, 1200);
    expect(r.of('kick')).toMatchObject([{ firstTime: true }]);
  });
  it('forgets a kick when the ball never comes', () => {
    const r = new Rig();
    r.w.ball = ballAt({ pos: { x: 0, y: 20 } }); r.w.hasBall = false;
    r.kick('shot', 200, O, 1000);
    r.w.ball = ballAt({ pos: { x: r.w.player.pos.x + 0.5, y: 0 } });
    expect(r.run(500).of('kick')).toEqual([]);
  });
  it('comes back off a board', () => {
    const r = new Rig();
    const { pos } = r.w.player;
    const to = BOARDS[0] ?? O;
    r.kick('ground-pass', 300, norm({ x: to.x - pos.x, y: to.y - pos.y }), 1500);
    expect(r.of('board').length).toBeGreaterThan(0);
  });
});

describe('second presses', () => {
  const upgrade = (id: string, gapMs: number): Rig => {
    const r = new Rig(); const s = r.press('shot'); r.run(300); r.release(s, 300); r.run(gapMs);
    const u = r.press(id, s); r.run(50); r.release(u, 50); return r.run(600, { x: 1, y: 0 });
  };
  it('turns a shot into a low driven shot, keeping its power', () => {
    expect(upgrade('low-driven-shot', 100).of('kick')).toMatchObject([{ actionId: 'low-driven-shot', power: 0.3 }]);
  });
  it('says so when it came too late', () => {
    const r = upgrade('low-driven-shot', 260);
    expect(r.of('kick')).toMatchObject([{ actionId: 'shot' }]);
    expect(r.of('tooLate')).toHaveLength(1);
  });
  it('fakes: no kick, still on the ball', () => {
    const r = upgrade('fake-shot', 80);
    expect(r.of('kick')).toEqual([]);
    expect(r.of('fake')).toHaveLength(1);
    expect(r.w.hasBall).toBe(true);
  });
});

function norm(v: Vec): Vec { const m = Math.hypot(v.x, v.y); return { x: v.x / m, y: v.y / m }; }

describe('robustness', () => {
  const soak = (tuning: Record<string, number>, ticks: number): string => {
    let seed = 11;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const r = new Rig(tuning);
    const ids = ['shot', 'finesse-shot', 'ground-pass', 'high-lob', 'power-shot', 'sprint', 'shield', 'strafe-dribble', 'stop-ball', 'chip-shot'];
    let move = O; let seq = 0; let since = 0;
    for (let i = 0; i < ticks; i++) {
      if (i % 40 === 0) { move = norm({ x: rnd() - 0.45, y: rnd() - 0.5 }); if (seq) r.release(seq, i - since, rnd() < 0.1); since = i; seq = r.press(ids[Math.floor(rnd() * ids.length)] ?? 'shot'); }
      r.run(TICK_MS, move);
      const { ball: b, player: p } = r.w;
      if (![b.pos.x, b.pos.y, b.z, b.vel.x, b.vz, p.pos.x, p.pos.y, p.facing].every(Number.isFinite) || Math.abs(b.pos.x) > 200) throw new Error(`broke at tick ${i}`);
    }
    return JSON.stringify([r.w.ball, r.w.player, r.log.length]);
  };
  it('survives 20 minutes of mashing and replays identically', () => { expect(soak({}, 144_000)).toBe(soak({}, 144_000)); }, 30_000);
  it('survives every slider at either end', () => {
    for (const end of ['min', 'max'] as const) soak(Object.fromEntries(PARAMS.map((x) => [x.key, x[end]])), 20_000);
  }, 30_000);
  it('repairs bad tuning files', () => {
    expect(cleanTuning(null)).toEqual(DEFAULTS);
    expect(cleanTuning({ jogSpeed: 999, reach: 'x', gravity: null, junk: 1 })).toEqual({ ...DEFAULTS, jogSpeed: 8 });
  });
});
