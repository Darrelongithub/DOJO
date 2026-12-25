import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Forge } from '../src/coach/forge';
import { buildSkills, FORGE, hintDelay, notes, pickSkill, reportAll, weights } from '../src/coach/mastery';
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
  result: 'hit', responseMs: 500, power: null, targetPower: null, hinted: false, nearMiss: null, inputs: [], ...over,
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
function play(want: string, segments: Segment[]): Attempt | undefined {
  const a = action(want);
  const skill = skills.find((s) => s.action.id === want);
  if (!skill) throw new Error(want);
  const engine = new InputEngine({ preset: CLASSIC, context: a.context, deadzone: 0.12 });
  const out: Attempt[] = [];
  const forge = new Forge({ next: () => ({ skill, hintDelay: null }), record: (x) => out.push(x), id: () => `f${++n}`, wallClock: () => NOW });
  forge.start(0, CLASSIC.actions.filter((x) => x.context === a.context), 1);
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
