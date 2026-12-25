import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { CALM, Forge } from '../src/coach/forge';
import { CHAIN, chainLevel, clash, pickChain, PRESSURE, pressureBest, pressureLimit, pressureNote } from '../src/coach/overload';
import { attemptSchema } from '../src/contracts/attempt';
import { buildSkills, FORGE, hintDelay, notes, pace, pickSkill, reportAll, weights } from '../src/coach/mastery';
import { POWER, powerBias, PowerLab, powerLevel } from '../src/coach/power';
import { AttemptStore } from '../src/coach/store';
import { CLASSIC } from '../src/config/controls-classic';
import type { Attempt } from '../src/contracts/attempt';
import type { ActionDef } from '../src/contracts/input';
import { InputEngine } from '../src/input/engine';
import { frameAt, perform } from '../src/input/script';
import type { Segment } from '../src/input/script';

const DAY = 86_400_000;
const NOW = 100 * DAY;
let n = 0;
const make = (over: Partial<Attempt> = {}): Attempt => ({
  v: 1, id: `a${++n}`, sessionId: 's', at: NOW, drillId: FORGE, area: 'pad-fluency', requestedActionId: 'shot', performedActionId: 'shot',
  result: 'hit', responseMs: 500, power: null, targetPower: null, targetMs: null, hinted: false, nearMiss: null, inputs: [], ...over,
});
const many = (count: number, over: Partial<Attempt> = {}): Attempt[] => Array.from({ length: count }, () => make(over));
const skills = buildSkills(CLASSIC, 700);
const report = (a: Attempt[], id: string, now = NOW): NonNullable<ReturnType<ReturnType<typeof reportAll>['get']>> => {
  const r = reportAll(skills, a, now).get(id);
  if (!r) throw new Error(id);
  return r;
};
const action = (id: string): ActionDef => { const a = CLASSIC.actions.find((x) => x.id === id); if (!a) throw new Error(id); return a; };

describe('mastery', () => {
  it('needs 90% of 20 and the target time', () => {
    expect(report(many(19), 'shot').state).toBe('learning');
    expect(report(many(20), 'shot').state).toBe('solid');
    expect(report([...many(17), ...many(3, { result: 'wrong' })], 'shot').state).toBe('learning');
    expect(report([...many(18), ...many(2, { result: 'wrong' })], 'shot').state).toBe('solid');
    expect(report(many(20, { responseMs: 701 }), 'shot').state).toBe('learning');
  });
  it('ignores hinted and cancelled tries', () => {
    expect(report([...many(30, { hinted: true }), ...many(5, { result: 'cancelled' })], 'shot')).toMatchObject({ tries: 0, state: 'learning' });
  });
  it('unlocks in order, and never re-locks', () => {
    expect(report([], 'finesse-shot').state).toBe('locked');
    expect(report(many(20), 'finesse-shot').state).toBe('learning');
    expect(report(many(20), 'power-shot').state).toBe('locked');
    expect(report([...many(20), ...many(20, { result: 'wrong' })], 'finesse-shot').state).toBe('learning');
  });
  it('leaves no skill impossible to reach', () => {
    const got = new Set<string>();
    for (let i = 0; i < skills.length; i++) for (const s of skills) if (s.needs.every((x) => got.has(x))) got.add(s.action.id);
    expect(got.size).toBe(skills.length);
  });
  it('brings solid skills back after two days, and calls them automatic once they survive it', () => {
    const old = many(20, { at: NOW - 3 * DAY });
    expect(report(old, 'shot')).toMatchObject({ state: 'solid', due: true });
    expect(report([...old, ...many(5)], 'shot')).toMatchObject({ state: 'automatic', due: false });
    expect(report([...old, ...many(5)], 'shot', NOW + 8 * DAY).due).toBe(true);
  });
});

describe('drill choice', () => {
  it('leans towards mistakes and skips locked skills', () => {
    const log = [...many(20, { result: 'wrong', performedActionId: 'ground-pass' }), ...many(20, { requestedActionId: 'ground-pass', performedActionId: 'ground-pass', responseMs: 900 })];
    const w = weights(reportAll(skills, log, NOW), 'attack');
    expect(w.get('shot') ?? 0).toBeGreaterThan(w.get('ground-pass') ?? 0);
    expect(w.get('finesse-shot')).toBe(0);
    let seed = 3; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let last: string | null = null;
    for (let i = 0; i < 300; i++) {
      const id = pickSkill(w, last, rnd);
      expect(id).not.toBe(last);
      expect(w.get(id ?? '')).toBeGreaterThan(0);
      last = id;
    }
  });
  it('opens four skills at a time, the most useful first', () => {
    const open = (c: 'attack' | 'defend'): string[] => [...weights(reportAll(skills, [], NOW), c)].filter(([, v]) => v > 0).map(([id]) => id).sort();
    expect(open('attack')).toEqual(['ground-pass', 'shot', 'sprint', 'through-pass']);
    expect(open('defend')).toEqual(['contain', 'jockey', 'standing-tackle', 'switch-player']);
  });
  it('still has something to pick when everything is automatic', () => {
    const log = skills.flatMap((s) => [...many(20, { requestedActionId: s.action.id, at: NOW - 3 * DAY }), ...many(5, { requestedActionId: s.action.id })]);
    expect(pickSkill(weights(reportAll(skills, log, NOW), 'defend'), null, () => 0.5)).not.toBeNull();
  });
  it('fades hints as you improve and brings them back when you slip', () => {
    expect(hintDelay([], 'shot')).toBe(0);
    expect(hintDelay(many(8), 'shot')).toBeNull();
    expect(hintDelay([...many(4), ...many(4, { result: 'wrong' })], 'shot')).toBe(1500);
    expect(hintDelay(many(8, { result: 'missed' }), 'shot')).toBe(0);
  });
});

describe('coach notes', () => {
  const name = (id: string): string => action(id).name;
  it('says nothing without data', () => { expect(notes(reportAll(skills, many(4, { result: 'wrong' }), NOW), name)).toEqual([]); });
  it('quotes the real numbers and the reason', () => {
    const log = [...many(4), ...many(6, { result: 'wrong', requestedActionId: 'shot', performedActionId: 'ground-pass', nearMiss: { reason: 'late-modifier', ms: 40 } })];
    expect(notes(reportAll(skills, log, NOW), name)).toEqual([{ actionId: 'shot', text: 'Shoot: 6 of your last 10 went wrong. 6 came out as Ground pass. The modifier was late 6 times, by about 40 ms. Hold it first, then press.' }]);
  });
});

/** Runs the real recogniser into the real drill. */
function play(want: string, segments: Segment[], targetMs = 1e4): Attempt | undefined {
  const steps = want.split('>').map((id) => { const s = skills.find((x) => x.action.id === id); if (!s) throw new Error(id); return s; });
  const context = steps[0]?.action.context ?? 'attack';
  const engine = new InputEngine({ preset: CLASSIC, context, deadzone: 0.12 });
  const out: Attempt[] = [];
  const forge = new Forge({ next: () => ({ steps, hintDelay: null, targetMs, limitMs: 6000 }), record: (x) => out.push(x), id: () => `f${++n}`, wallClock: () => NOW });
  forge.start(0, CLASSIC.actions.filter((x) => x.context === context), { ...CALM, total: 1 });
  let t = 0;
  const tick = (s?: Segment): void => { t += 4; const f = frameAt(t, s); for (const e of engine.step(f)) forge.onEvent(e); if (t % 16 === 0) forge.frame(t, !s?.down?.length && !s?.left && !s?.right); };
  while (forge.state.kind !== 'ask' || forge.state.shownAt === null) tick();
  for (const s of segments) for (let e = 0; e < s.ms; e += 4) tick(s);
  while (!out.length) tick();
  return out[0];
}

describe('combo forge', () => {
  for (const a of CLASSIC.actions) it(`accepts ${a.context} ${a.name}`, () => {
    expect(play(a.id, perform(a.binding))).toMatchObject({ result: 'hit', performedActionId: a.id, hinted: false });
  });
  it('names what you did instead, and why', () => {
    expect(play('finesse-shot', [{ ms: 200 }, { ms: 48, down: ['circle'] }, { ms: 60, down: ['circle', 'r1'] }])).toMatchObject({ result: 'wrong', performedActionId: 'shot', nearMiss: { reason: 'late-modifier', ms: 48 } });
    expect(play('ground-pass', perform(action('shot').binding))).toMatchObject({ result: 'wrong', performedActionId: 'shot' });
  });
  it('fails a two-step move that stops halfway', () => { expect(play('low-driven-shot', perform(action('shot').binding))).toMatchObject({ result: 'wrong', performedActionId: 'shot' }); });
  it('explains a two-step move that was too slow', () => {
    expect(play('low-driven-shot', [{ ms: 100, down: ['circle'] }, { ms: 520 }, { ms: 100, down: ['circle'] }])).toMatchObject({ result: 'wrong', nearMiss: { reason: 'slow-sequence' } });
  });
  it('lets you sprint while answering', () => {
    const go = { x: 1, y: 0 };
    expect(play('ground-pass', [{ ms: 200, down: ['r2'], left: go }, { ms: 80, down: ['r2', 'cross'], left: go }])).toMatchObject({ result: 'hit' });
  });
  it('allows L2 to land before R2', () => { expect(play('sprint-jockey', [{ ms: 200, down: ['l2'] }, { ms: 200, down: ['l2', 'r2'] }])).toMatchObject({ result: 'hit' }); });
  it('times out', () => { expect(play('shot', [])).toMatchObject({ result: 'missed', performedActionId: null, responseMs: null }); });
});

describe('chains', () => {
  const all = (c: 'attack' | 'defend'): ActionDef[] => CLASSIC.actions.filter((a) => a.context === c);
  const known = reportAll(skills, skills.flatMap((s) => many(20, { requestedActionId: s.action.id })), NOW);
  it('every chain the picker can offer is really playable', () => {
    let seed = 5; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const c of ['attack', 'defend'] as const) for (let i = 0; i < 400; i++) {
      const chain = pickChain(known, c, 2 + (i % 3), null, rnd);
      if (!chain) throw new Error('no chain');
      const id = chain.map((r) => r.skill.action.id).join('>');
      expect(play(id, chain.flatMap((r) => perform(r.skill.action.binding))), id).toMatchObject({ result: 'hit', requestedActionId: id });
    }
  });
  it('knows which moves would blur together', () => {
    expect(clash(action('shot'), action('shot'), all('attack'))).toBe(true);
    expect(clash(action('shot'), action('ground-pass'), all('attack'))).toBe(true);
    expect(clash(action('ground-pass'), action('shot'), all('attack'))).toBe(false);
    expect(clash(action('finesse-shot'), action('ground-pass'), all('attack'))).toBe(false);
  });
  it('fails on a wrong move halfway', () => {
    expect(play('ground-pass>through-pass', [...perform(action('ground-pass').binding), ...perform(action('shot').binding)])).toMatchObject({ result: 'wrong', performedActionId: 'shot' });
  });
  it('accepts a hold you were already doing', () => {
    expect(play('switch-player>jockey>standing-tackle', [{ ms: 100, down: ['l2'] }, { ms: 60, down: ['l2', 'l1'] }, { ms: 60, down: ['l2'] }, { ms: 60, down: ['l2', 'circle'] }])).toMatchObject({ result: 'hit' });
  });
  it('is slow, not right, past the target', () => { expect(play('ground-pass>shot', [{ ms: 400 }, ...perform(action('ground-pass').binding), ...perform(action('shot').binding)], 500)).toMatchObject({ result: 'slow' }); });
  it('needs three known moves', () => { expect(pickChain(reportAll(skills, many(20), NOW), 'attack', 2, null, () => 0.5)).toBeNull(); });
  it('gets longer and faster, and backs off', () => {
    const c = (k: number, result: 'hit' | 'slow'): Attempt[] => many(k, { drillId: CHAIN, result });
    expect(chainLevel([])).toMatchObject({ level: 1, length: 2 });
    expect(chainLevel(c(24, 'hit'))).toMatchObject({ level: 4, length: 3 });
    expect(chainLevel([...c(24, 'hit'), ...c(8, 'slow')]).level).toBe(3);
  });
});

describe('overload', () => {
  const at = (k: number, responseMs: number): Attempt[] => many(k, { responseMs });
  it('starts from your own speed', () => { expect(pace(at(10, 900), 700)).toBe(873); expect(pace(at(10, 500), 700)).toBe(485); });
  it('tightens while you beat it, holds when you are on the edge, eases when you drop', () => {
    const start = pace(at(10, 600), 700);
    expect(pace([...at(10, 600), ...at(10, 500)], 700)).toBeLessThan(start);
    expect(pace([...at(10, 600), ...at(6, 500), ...at(4, 800)], 700)).toBe(start);
    expect(pace([...at(10, 600), ...at(10, 800)], 700)).toBeGreaterThan(start);
  });
  it('settles just under a steady player\'s speed instead of running away', () => {
    let seed = 9; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const p = pace(Array.from({ length: 600 }, () => make({ responseMs: 450 + rnd() * 200 })), 700);
    expect(p).toBeGreaterThan(500); expect(p).toBeLessThan(680);
  });
  it('never goes past the limits', () => { expect(pace(at(2000, 10), 700)).toBe(350); expect(pace(many(500, { result: 'wrong' }), 700)).toBe(1400); });
  it('pressure shortens the time as you survive', () => {
    const r = report(many(20), 'shot');
    expect(pressureLimit(r, 8)).toBeLessThan(pressureLimit(r, 0));
    expect(pressureLimit(r, 1000)).toBe(Math.round(r.paceMs * 0.9));
  });
  it('remembers the best run and spots moves that crack', () => {
    const hot = [...many(4, { drillId: PRESSURE, sessionId: 'x' }), ...many(6, { drillId: PRESSURE, sessionId: 'x', result: 'missed' })];
    const log = [...many(20), ...hot];
    expect(pressureBest(log, 'attack')).toBe(4);
    expect(pressureBest(log, 'attack', 'x')).toBe(0);
    expect(pressureNote(log, reportAll(skills, log, NOW), (i) => action(i).name)?.text).toBe('Shoot: 100% when calm, but only 4 of 10 under pressure.');
  });
  it('ends a pressure round when the lives run out', () => {
    const skill = skills[0]; if (!skill) throw new Error();
    const f = new Forge({ next: () => ({ steps: [skill], hintDelay: null, targetMs: 100, limitMs: 100 }), record: () => undefined, id: () => 'i', wallClock: () => NOW });
    f.start(0, [], { ...CALM, drill: PRESSURE, total: Infinity, lives: 3 });
    for (let t = 0; t < 20_000 && f.state.kind !== 'finished'; t += 16) f.frame(t, true);
    expect(f.state.kind).toBe('finished');
    expect(f.done).toHaveLength(3);
  });
  it('still reads reps saved before targets were recorded', () => {
    const old: Partial<Attempt> = make(); delete old.targetMs;
    expect(attemptSchema.parse(old).targetMs).toBeNull();
  });
});

describe('power lab', () => {
  const lab = (hold: number, id = 'shot'): Attempt | undefined => {
    const out: Attempt[] = [];
    const l = new PowerLab({ record: (a) => out.push(a), history: () => [], id: () => `p${++n}`, wallClock: () => NOW, random: () => 0.5 });
    l.start(0, [action('shot')], 1000);
    l.onEvent({ type: 'actionStart', t: 500, seq: 1, actionId: id });
    l.onEvent({ type: 'actionEnd', t: 500 + hold, seq: 1, actionId: id, holdMs: hold, power: 0, cancelled: false });
    return out[0];
  };
  it('scores the hold against the target', () => {
    expect(lab(550)).toMatchObject({ result: 'hit', targetPower: 0.55, power: 0.55, responseMs: 500 });
    expect(lab(900)).toMatchObject({ result: 'missed', power: 0.9 });
  });
  it('takes the bar away as you improve and gives it back if you collapse', () => {
    const p = (c: number, r: 'hit' | 'missed'): Attempt[] => many(c, { drillId: POWER, result: r });
    expect(powerLevel([]).bar).toBe('shown');
    expect(powerLevel(p(30, 'hit')).bar).toBe('hidden');
    expect(powerLevel([...p(30, 'hit'), ...p(20, 'missed')]).bar).toBe('shown');
  });
  it('spots a habit of overhitting', () => {
    expect(powerBias(many(5, { drillId: POWER, power: 0.8, targetPower: 0.6 }))).toBeNull();
    expect(powerBias(many(12, { drillId: POWER, power: 0.8, targetPower: 0.6 }))?.bias).toBeCloseTo(0.2);
  });
});

it('storage survives a reopen, drops corrupt rows, and merges backups without duplicates', async () => {
  const s = await AttemptStore.open();
  const a = make({ at: NOW - 5 }); const b = make();
  await s.add(b); await s.add(a);
  expect(await s.merge([a, { junk: true }, make(), null])).toEqual({ added: 1, skipped: 3 });
  expect(await s.merge('nope')).toEqual({ added: 0, skipped: 0 });
  const again = await AttemptStore.open();
  expect(again.saved).toBe(true);
  expect(again.list).toHaveLength(3);
  expect(again.list[0]?.id).toBe(a.id);
});

it('stays quick with a year of training', () => {
  const log = Array.from({ length: 60_000 }, (_, i) => make({ requestedActionId: skills[i % skills.length]?.action.id ?? 'shot', at: NOW - 60_000 + i, result: i % 7 ? 'hit' : 'wrong' }));
  const t = performance.now();
  reportAll(skills, log, NOW);
  const ms = performance.now() - t;
  console.log(`60,000 attempts: ${ms.toFixed(0)} ms`);
  expect(ms).toBeLessThan(1500);
});
