import { describe, expect, it } from 'vitest';
import type { Vec } from '../src/contracts/input';
import { Match, noHabits } from '../src/sim/match';
import type { ManSetup, MatchEvent, MatchSetup } from '../src/sim/match';
import { SHAPES, SIZES, STYLES } from '../src/sim/styles';
import type { StyleId } from '../src/sim/styles';
import { cleanTuning } from '../src/sim/tuning';
import { fullMatch } from '../src/sim/kickoff';

const go = { x: 1, y: 0 };
const none = { x: 0, y: 0 };
function scene(men: ManSetup[], ball: Vec, extra: Partial<MatchSetup> = {}): Match {
  return new Match({ size: { x: 52.5, y: 34 }, men, ball, tuning: cleanTuning({}), styles: [STYLES.balanced, STYLES.balanced], level: 0.5, seed: 3, rules: false, clockS: null, ...extra });
}
function play(g: Match, ms: number, stick: Vec | ((g: Match) => Vec) = none, sprint = false): MatchEvent[] {
  const out: MatchEvent[] = [];
  for (let t = 0; t < ms; t += 1000 / 120) out.push(...g.step(typeof stick === 'function' ? stick(g) : stick, sprint));
  return out;
}
let seq = 0;
function press(g: Match, actionId: string, holdMs: number, stick: Vec = none): MatchEvent[] {
  g.command({ type: 'start', seq: ++seq, actionId });
  const out = play(g, holdMs, stick);
  g.command({ type: 'end', seq, holdMs, cancelled: false });
  return out;
}
const has = (e: MatchEvent[], type: MatchEvent['type']): boolean => e.some((x) => x.type === type);

describe('match engine', () => {
  it('gives the ball to a team-mate and hands you control of him', () => {
    const g = scene([{ team: 0, pos: { x: 0, y: 0 }, role: 'user' }, { team: 0, pos: { x: 15, y: 1 }, role: 'static' }], { x: 0.5, y: 0 });
    press(g, 'ground-pass', 300, go);
    const e = play(g, 2000);
    expect(e.some((x) => x.type === 'gain' && x.by === 1 && x.how === 'pass')).toBe(true);
    expect(g.me.id).toBe(1);
  });
  it('lets a defender cut out a pass straight at him', () => {
    const g = scene([{ team: 0, pos: { x: 0, y: 0 }, role: 'user' }, { team: 0, pos: { x: 15, y: 0 }, role: 'static' }, { team: 1, pos: { x: 7, y: 0 }, role: 'static' }], { x: 0.5, y: 0 });
    press(g, 'ground-pass', 300, go);
    expect(play(g, 1500).some((x) => x.type === 'gain' && x.team === 1)).toBe(true);
  });
  it('wins a close tackle and punishes one from too far', () => {
    const set = (x: number): Match => scene([{ team: 0, pos: { x, y: 0 }, role: 'user', facing: 0 }, { team: 1, pos: { x: 4, y: 0 }, role: 'static' }], { x: 3.4, y: 0 });
    const near = set(2.3); near.command({ type: 'start', seq: ++seq, actionId: 'standing-tackle' });
    expect(play(near, 20).some((x) => x.type === 'tackle' && x.won)).toBe(true);
    expect(near.owner?.team).toBe(0);
    const far = set(0); far.command({ type: 'start', seq: ++seq, actionId: 'standing-tackle' });
    expect(play(far, 20).some((x) => x.type === 'tackle' && !x.won)).toBe(true);
    expect(far.me.busy).toBe('beaten');
  });
  it('gives a penalty for taking a man out in your box', () => {
    const g = scene([{ team: 0, pos: { x: -42.6, y: 0 }, role: 'user' }, { team: 0, pos: { x: -52, y: 0 }, role: 'keeper' }, { team: 1, pos: { x: -44, y: 0 }, role: 'static' }], { x: -44.6, y: 0 }, { rules: true });
    g.command({ type: 'start', seq: ++seq, actionId: 'slide-tackle' });
    const e = play(g, 30);
    expect(e.some((x) => x.type === 'foul' && x.penalty)).toBe(true);
    expect(g.restart?.kind).toBe('penalty');
    expect(g.me.keeper).toBe(true);
  });
  it('makes a well-timed skill beat a man and a late one lose the ball', () => {
    const set = (gap: number): Match => scene([{ team: 0, pos: { x: 0, y: 0 }, role: 'user' }, { team: 1, pos: { x: gap, y: 0 }, role: 'static' }], { x: 0.5, y: 0 });
    const good = set(2.5); good.skill('sk-ball-roll-left');
    expect(play(good, 10).some((x) => x.type === 'skill' && x.worked)).toBe(true);
    expect(good.men[1]?.busy).toBe('beaten');
    const late = set(0.9); late.ball.pos.x = 0.3; late.owner = late.me; late.side = 0; late.skill('sk-ball-roll-left');
    expect(play(late, 10).some((x) => x.type === 'skill' && !x.worked)).toBe(true);
    expect(late.owner).not.toBe(late.me);
  });
  it('a cut leaves on the other side from the roll it is named after', () => {
    for (const [id, side] of [['sk-cut-left', 1], ['sk-cut-right', -1], ['sk-body-feint-left', -1]] as const) {
      const g = scene([{ team: 0, pos: { x: 0, y: 0 }, role: 'user' }], { x: 0.5, y: 0 });
      g.skill(id);
      expect(Math.sign(g.me.vel.y), id).toBe(side);
    }
  });
  it('stops falling for a skill you keep repeating', () => {
    const g = scene([{ team: 0, pos: { x: 0, y: 0 }, role: 'user' }, { team: 1, pos: { x: 2.5, y: 0 }, role: 'static' }], { x: 0.5, y: 0 }, { known: { ...noHabits(), skills: { 'sk-roulette-left': 20 } } });
    g.skill('sk-roulette-left');
    expect(play(g, 10).some((x) => x.type === 'skill' && !x.worked && x.why.includes('seen'))).toBe(true);
  });
  it('shielding keeps a tackler off, standing still does not', () => {
    const set = (shield: boolean): MatchEvent[] => {
      const g = scene([{ team: 0, pos: { x: 0, y: 0 }, role: 'user' }, { team: 1, pos: { x: 5, y: 0 }, role: 'press' }], { x: 0.5, y: 0 }, { level: 1 });
      if (shield) g.command({ type: 'start', seq: ++seq, actionId: 'shield' });
      return play(g, 2500);
    };
    expect(set(false).some((x) => x.type === 'gain' && x.team === 1)).toBe(true);
    expect(set(true).some((x) => x.type === 'gain' && x.team === 1)).toBe(false);
  });
  it('flags a run that went too early, and not one that waited', () => {
    const set = (x: number): MatchEvent[] => {
      const g = scene([{ team: 0, pos: { x: 10, y: 0 }, role: 'user' }, { team: 0, pos: { x, y: 0 }, role: 'static' }, { team: 1, pos: { x: 25, y: 9 }, role: 'static' }, { team: 1, pos: { x: 52, y: 0 }, role: 'keeper' }], { x: 10.5, y: 0 }, { rules: true });
      const e = press(g, 'ground-pass', 400, go);
      return [...e, ...play(g, 2500)];
    };
    expect(has(set(30), 'offside')).toBe(true);
    expect(has(set(22), 'offside')).toBe(false);
  });
  it.each(['corner', 'throw-in', 'free-kick', 'penalty', 'goal-kick', 'kick-off'] as const)('restarts a %s for both sides', (kind) => {
    for (const team of [0, 1] as const) {
      const g = fullMatch({ players: 11, style: 'balanced', level: 0.5, minutes: 4, seed: 5, tuning: cleanTuning({}) });
      g.setRestart(kind, team, kind === 'corner' ? { x: team ? -52.5 : 52.5, y: 34 } : { x: 10, y: 20 });
      const e = play(g, 1);
      if (team === 0) { g.command({ type: 'start', seq: ++seq, actionId: 'lob-pass' }); play(g, 300); g.command({ type: 'end', seq, holdMs: 300, cancelled: false }); }
      e.push(...play(g, 2500));
      expect(e.some((x) => x.type === 'kick' && x.team === team), `${kind} team ${team}`).toBe(true);
      expect(g.restart).not.toMatchObject({ kind, at: 0 });
    }
  });
  it('replays exactly from the same seed and inputs', () => {
    const once = (): string => { const g = fullMatch({ players: 7, style: 'press', level: 0.7, minutes: 1, seed: 11, tuning: cleanTuning({}) }); const e = play(g, 15_000, (x) => ({ x: Math.sin(x.tick / 90), y: Math.cos(x.tick / 70) })); return JSON.stringify([e, g.ball]); };
    expect(once()).toBe(once());
  });
  it.each(Object.keys(STYLES) as StyleId[])('plays a whole %s match without breaking', (style) => {
    for (const players of [5, 11] as const) {
      const g = fullMatch({ players, style, level: 0.8, minutes: 1.5, seed: 9, tuning: cleanTuning({}) });
      const e: MatchEvent[] = [];
      for (let i = 0; i < 120 * 60 * 4 && !g.over; i++) {
        e.push(...g.step({ x: Math.sin(i / 200), y: Math.cos(i / 170) }, i % 400 < 200));
        if (i % 90 === 0) { g.command({ type: 'start', seq: ++seq, actionId: g.attacking ? 'ground-pass' : 'standing-tackle' }); }
        if (i % 90 === 40) g.command({ type: 'end', seq, holdMs: 330, cancelled: false });
        if (i % 500 === 0) for (const m of g.men) {
          expect(Number.isFinite(m.pos.x + m.pos.y + g.ball.pos.x + g.ball.z)).toBe(true);
          expect(Math.abs(m.pos.x)).toBeLessThanOrEqual((SIZES[players]?.x ?? 0) + 2);
        }
      }
      expect(g.over).toBe(true);
      expect(e.filter((x) => x.type === 'kick' && x.team === 1).length).toBeGreaterThan(5);
    }
  });
  it('has a formation for every size', () => { for (const n of [5, 7, 11]) expect(SHAPES[n]).toHaveLength(n); });
});
