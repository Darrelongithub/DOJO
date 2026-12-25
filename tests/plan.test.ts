import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { areaReports, beltFor } from '../src/coach/areas';
import { GameRun, bossPlan, matchPlan, situationPlan } from '../src/coach/game-run';
import { buildMoves, buildSkills, reportAll } from '../src/coach/mastery';
import { bench, homework, ladderStep, planSession, priorities, weekly, weeklyLines } from '../src/coach/plan';
import { habitNotes, ProgressStore } from '../src/coach/progress';
import { Quiz } from '../src/coach/quiz';
import { coachStats, statLabel } from '../src/coach/stats';
import { progressSchema } from '../src/contracts/progress';
import { TacticPad, TACTICS } from '../src/coach/tactics';
import { BOSSES } from '../src/config/bosses';
import { CLASSIC } from '../src/config/controls-classic';
import { drillById } from '../src/config/drills';
import { MOVES } from '../src/config/moves';
import { SCENES, TACTIC_QUESTIONS } from '../src/config/questions';
import { SITUATIONS } from '../src/config/situations';
import type { Attempt } from '../src/contracts/attempt';
import { SKILL_AREAS } from '../src/contracts/drill';
import type { JournalEntry } from '../src/contracts/progress';
import { DrillRun } from '../src/coach/drill-run';
import type { MatchEvent } from '../src/sim/match';
import { cleanTuning } from '../src/sim/tuning';
import { fullMatch } from '../src/sim/kickoff';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
let n = 0;
const rep = (drillId: string, area: Attempt['area'], ok = true, at = NOW - 1000, level: number | null = 1): Attempt => ({ v: 1, id: `a${++n}`, sessionId: 's', at, drillId, area, requestedActionId: null, performedActionId: null, result: ok ? 'hit' : 'missed', responseMs: 500, power: null, targetPower: null, targetMs: null, level, note: ok ? null : 'Tackled', hinted: false, nearMiss: null, inputs: [] });
const many = (k: number, ...a: Parameters<typeof rep>): Attempt[] => Array.from({ length: k }, () => rep(...a));
const reportsOf = (list: Attempt[]) => areaReports(list, reportAll(buildSkills(CLASSIC, 700), list, NOW), reportAll(buildMoves(MOVES, 700), list, NOW));
const game = (over: Partial<JournalEntry>): JournalEntry => ({ id: `j${++n}`, at: NOW - 1000, opponent: 'mate', kind: 'friend', difficulty: null, us: 1, them: 2, shots: null, possession: null, tackles: null, conceded: [], note: '', ...over });
const hooks = { record: () => undefined, id: () => `i${++n}`, wallClock: () => NOW, random: () => 0.4 };

describe('scenes and questions', () => {
  it('covers all twelve areas with something to play', () => {
    const covered = reportsOf([]);
    for (const a of SKILL_AREAS) expect((covered.get(a)?.units.length ?? 0) > 0 || a === 'pad-fluency', a).toBe(true);
  });
  it('every scene can be set up and played out', () => {
    for (const s of SCENES) {
      const r = new DrillRun(s.drill, { level: 1, tuning: cleanTuning({}) }, hooks);
      for (let i = 0; i < 120 * 60 && r.state.kind !== 'finished'; i++) r.step({ x: 0, y: 0 }, false);
      expect(r.done.length, s.drill.id).toBe(1);
      expect(new Set(s.options).size).toBe(4);
    }
  });
  it('every tactic question has an answer that exists', () => { for (const q of TACTIC_QUESTIONS) if ('tactic' in q) expect(TACTICS.some((t) => t.id === q.tactic), q.id).toBe(true); });
});

describe('quiz', () => {
  it('shuffles, marks right and wrong, and runs out of time', () => {
    const got: Attempt[] = [];
    let r = 7; const random = (): number => { r = (r * 48271) % 2147483647; return r / 2147483647; };
    const q = new Quiz('decide', 1, 3, [], { ...hooks, random, record: (a) => got.push(a) });
    const slots = new Set<number>();
    for (let i = 0; i < 3; i++) {
      q.next(1000);
      if (q.state.kind !== 'ask') throw new Error('should ask');
      const at = q.state.q.options?.indexOf(q.state.q.right) ?? -1; slots.add(at);
      const keys = ['triangle', 'circle', 'cross', 'square'] as const;
      if (i === 0) q.press(1500, keys[at] ?? 'cross'); else if (i === 1) q.press(1500, keys[(at + 1) % 4] ?? 'cross'); else q.tick(1000 + q.limitMs + 1);
    }
    q.next(1); expect(q.state.kind).toBe('finished');
    expect(got.map((a) => a.result)).toEqual(['hit', 'wrong', 'missed']);
    expect(new Quiz('decide', 10, 3, [], hooks).limitMs).toBeLessThan(3000);
  });
  it('brings wrong answers back first', () => {
    const miss = { ...rep('decide', 'decisions', false), requestedActionId: 'dec-keeper' };
    const rest = SCENES.filter((s) => s.drill.id !== 'dec-keeper').map((s) => ({ ...rep('decide', 'decisions'), requestedActionId: s.drill.id }));
    const q = new Quiz('decide', 1, 1, [...rest, miss], hooks); q.next(0);
    expect(q.state.kind === 'ask' && q.state.q.id).toBe('dec-keeper');
  });
  it('reads quick tactics from two presses and forgets a stale first one', () => {
    const p = new TacticPad();
    expect(p.press('up', 0)).toBeNull(); expect(p.press('left', 300)?.id).toBe('team-press');
    p.press('up', 1000); expect(p.press('left', 4000)).toBeNull(); expect(p.open).toBeNull();
    p.press('right', 5000); expect(p.press('left', 5200)?.id).toBe('defending');
    const m = fullMatch({ players: 5, style: 'balanced', level: 0.3, minutes: 1, seed: 1, tuning: cleanTuning({}) });
    expect(p.last?.tactic.apply(m.plan, 0).mentality).toBe(-1);
  });
});

describe('bosses and situations', () => {
  const run = (id: string): { g: GameRun; send: (...e: MatchEvent[]) => void } => {
    const b = BOSSES.find((x) => x.id === id); if (!b) throw new Error(id);
    const g = new GameRun(bossPlan(b), { tuning: cleanTuning({}), seed: 1, known: null });
    return { g, send: (...e) => { g.match.step = () => e; g.step({ x: 0, y: 0 }, false); } };
  };
  const goal = (actionId: string, header = false, team: 0 | 1 = 0): MatchEvent => ({ type: 'goal', team, by: 1, user: true, actionId, header, speed: 20, y: 1, z: 0 });
  const pass: MatchEvent = { type: 'gain', by: 1, team: 0, user: true, from: null, how: 'pass' };
  it('each falls only to its own skill', () => {
    const tower = run('tower'); tower.send(goal('shot')); expect(tower.g.result).toBeNull(); tower.send(goal('shot', true)); expect(tower.g.result?.good).toBe(true);
    const cat = run('cat'); cat.send(goal('power-shot')); expect(cat.g.health).toBe(2); cat.send(goal('chip-shot')); expect(cat.g.health).toBe(1);
    const swarm = run('swarm'); swarm.send(pass, pass); expect(swarm.g.health).toBe(4); swarm.send(pass); expect(swarm.g.health).toBe(3);
    const thief = run('thief');
    thief.send({ type: 'gain', by: 1, team: 0, user: true, from: 1, how: 'tackle' }); expect(thief.g.health).toBe(4);
    thief.send({ type: 'tackle', by: 1, user: true, won: false, actionId: 'standing-tackle', why: '' }); expect(thief.g.health).toBe(5);
    const bouncer = run('bouncer'); bouncer.send({ type: 'skill', id: 'x', worked: false, why: '' }); expect(bouncer.g.health).toBe(4); bouncer.send({ type: 'fake', worked: true }); expect(bouncer.g.health).toBe(3);
    const wall = run('wall'); wall.g.match.ball.pos.x = 25; wall.send({ type: 'kick', by: 1, team: 0, user: true, actionId: 'shot', power: 0.5, speed: 20, firstTime: false, header: false, to: null }, goal('shot')); expect(wall.g.health).toBe(2);
    wall.g.match.ball.pos.x = 2; wall.send({ type: 'kick', by: 1, team: 0, user: true, actionId: 'shot', power: 0.5, speed: 20, firstTime: false, header: false, to: null }, goal('shot')); expect(wall.g.health).toBe(1);
  });
  it('beats you with three goals', () => { const { g, send } = run('mirror'); for (let i = 0; i < 3; i++) send(goal('shot', false, 1)); expect(g.result?.good).toBe(false); });
  it('situations judge the score, and every one ends by itself', () => {
    for (const s of SITUATIONS) {
      const g = new GameRun(situationPlan(s, 3), { tuning: cleanTuning({}), seed: 2, known: null });
      for (let i = 0; i < 120 * 500 && !g.result; i++) g.step({ x: 0, y: 0 }, false);
      expect(g.result, s.id).not.toBeNull();
    }
    const g = new GameRun(matchPlan('bus', 5, 3, 1), { tuning: cleanTuning({}), seed: 2, known: null });
    for (let i = 0; i < 120 * 400 && !g.result; i++) g.step({ x: 0, y: 0 }, false);
    expect(g.result).not.toBeNull(); expect(g.possession).toBeGreaterThanOrEqual(0);
  });
});

describe('belts', () => {
  it('cannot come from placement or from a few reps', () => {
    const placed = SKILL_AREAS.map((a) => rep(`placement:${a}`, a, true, NOW, 9));
    expect(beltFor(reportsOf(placed), new Set()).belt.id).toBe('white');
  });
  it('comes from levels climbed, and says what is missing', () => {
    const list = [...many(5, 'decide', 'decisions'), ...many(5, 'tactics', 'tactics'), ...SITUATIONS.flatMap((s) => many(5, s.id, 'composure'))];
    const b = beltFor(reportsOf(list), new Set()); expect(b.belt.id).toBe('white'); expect(b.have).toBe(3);
    const more = [...list, ...['fin-box', 'fin-1v1', 'fin-finesse', 'fin-first', 'fin-long'].flatMap((d) => many(5, d, 'finishing'))];
    expect(beltFor(reportsOf(more), new Set()).belt.id).toBe('yellow');
  });
});

describe('daily plan', () => {
  const input = { minutes: 20, journal: [] as JournalEntry[], benched: {}, pressureOpen: { attack: false, defend: false }, now: NOW };
  it('has a warm-up, weak areas, a review and a pressure round, and grows with time', () => {
    const list = many(6, 'pass-rondo', 'passing', true, NOW - 3 * DAY);
    const p = planSession({ ...input, areas: reportsOf(list) });
    expect(p[0]?.kind).toBe('hands'); expect(p.at(-1)?.why).toBe('Pressure round.');
    expect(p.some((b) => b.kind === 'drill' && b.id.startsWith('def-'))).toBe(true);
    expect(planSession({ ...input, minutes: 45, areas: reportsOf(list) }).length).toBeGreaterThan(p.length);
    for (const b of p) if (b.kind === 'drill') expect(drillById.has(b.id)).toBe(true);
  });
  it('does not give a new player the same set twice in a row of seven', () => {
    const p = planSession({ ...input, areas: reportsOf([]) }).map((b) => JSON.stringify({ ...b, why: '' }));
    expect(p).toHaveLength(7); expect(new Set(p).size).toBe(7);
  });
  it('follows how you concede in real matches', () => {
    const journal = [game({ conceded: ['set-piece', 'set-piece', 'set-piece'] }), game({ conceded: ['set-piece', 'set-piece'] })];
    const top = priorities(reportsOf([]), journal, NOW)[0];
    expect(top?.area).toBe('set-pieces'); expect(top?.why).toContain('5 of the goals');
  });
  it('gives new homework each time', () => {
    const p = priorities(reportsOf([]), [], NOW); const a = homework(p, null, NOW); const b = homework(p, a, NOW);
    expect(a.tasks).toHaveLength(3); expect(b.tasks.some((t) => a.tasks.some((x) => x.id === t.id))).toBe(false);
  });
  it('climbs the ladder on repeated wins only', () => {
    const win = (us: number): JournalEntry => game({ kind: 'ai', difficulty: 'Beginner', us, them: 1 });
    expect(ladderStep('Beginner', [win(2), win(3)]).move).toBe(0); expect(ladderStep('Beginner', [win(2), win(0), win(3), win(2)]).move).toBe(1);
    expect(ladderStep('Amateur', [win(2), win(3), win(3)]).move).toBe(0);
  });
});

describe('weekly report', () => {
  it('compares weeks, checks transfer and swaps a drill that does not carry over', () => {
    const list = [...many(10, 'def-tackle', 'defending', true, NOW - 20 * DAY, 2), ...many(10, 'def-tackle', 'defending', true, NOW - 10 * DAY, 2), ...many(10, 'def-tackle', 'defending', true, NOW - 2 * DAY, 4)];
    const journal = [22, 21].map((d) => game({ at: NOW - d * DAY, conceded: ['cross'] })).concat([3, 2].map((d) => game({ at: NOW - d * DAY, conceded: ['cross', 'dribble'] })));
    const w = weekly(list, journal, NOW);
    expect(w.up[0]).toMatchObject({ area: 'defending', from: 2, to: 4 });
    expect(w.transfer[0]).toMatchObject({ area: 'defending', verdict: 'not-showing' });
    expect(weeklyLines(w).join(' ')).toContain('not showing');
    const b = bench(w, list, reportsOf(list), {}, NOW); expect(Object.keys(b)).toEqual(['def-tackle']);
    const p = planSession({ minutes: 20, journal, benched: b, areas: reportsOf(list), pressureOpen: { attack: false, defend: false }, now: NOW });
    expect(p.some((x) => x.kind === 'drill' && x.id === 'def-tackle')).toBe(false);
  });
  it('says so when there is nothing to go on', () => { expect(weeklyLines(weekly([], [], NOW))[0]).toContain('nothing to report'); });
});

describe('numbers for the coach', () => {
  it('sends only what was measured and names it in plain words', () => {
    expect(Object.keys(coachStats(reportsOf([]), new Map(), [], progressSchema.parse({})))).toEqual([]);
    const name = (id: string): string => (id === 'def-jockey' ? 'Do not dive in' : id);
    expect(statLabel('def-jockey.rate', 30, name)).toBe('Do not dive in: 30% good'); expect(statLabel('real.concededPerMatch', 2.5, name)).toBe('real, conceded per match: 2.5');
  });
});

describe('saved progress', () => {
  it('keeps good fields when others are corrupt, and joins journals on restore', async () => {
    const s = await ProgressStore.open();
    await s.update({ journal: [game({ id: 'one' })] });
    await s.restore({ journal: [game({ id: 'two' }), { nonsense: true }], ladder: 'Champion of the world', minutes: 30, habits: 7 });
    expect(s.value.journal.map((j) => j.id).sort()).toEqual(['one', 'two']); expect(s.value.ladder).toBe('Beginner'); expect(s.value.minutes).toBe(30);
    expect((await ProgressStore.open()).value.journal).toHaveLength(2);
  });
  it('notices habits with counts and lets old ones fade', async () => {
    const s = await ProgressStore.open();
    const h = { skills: { 'sk-a': 12, 'sk-b': 2 }, shots: { left: 9, right: 1 }, turns: { left: 1, right: 1 }, tackles: { won: 2, lost: 9 } };
    await s.learn(h);
    const notes = habitNotes(s.value.habits, (x) => x);
    expect(notes.join(' ')).toContain('shoot left 9 times out of 10'); expect(notes.join(' ')).toContain('miss 9 of 11'); expect(notes.join(' ')).toContain('86%');
    for (let i = 0; i < 40; i++) await s.learn({ skills: {}, shots: { left: 0, right: 0 }, turns: { left: 0, right: 0 }, tackles: { won: 0, lost: 0 } });
    expect(habitNotes(s.value.habits, (x) => x)).toEqual([]);
  });
});
