import { describe, expect, it } from 'vitest';
import { DrillRun, MAX_MISSES } from '../src/coach/drill-run';
import { drillLevel, drillReports, PLACEMENT } from '../src/coach/levels';
import { CLASSIC } from '../src/config/controls-classic';
import { DRILLS } from '../src/config/drills';
import { moveById } from '../src/config/moves';
import type { Attempt } from '../src/contracts/attempt';
import type { Drill } from '../src/contracts/drill';
import { cleanTuning } from '../src/sim/tuning';
import { Bot } from './bot';

const start = (d: Drill, level: number, seed = 1): DrillRun => {
  let n = 0;
  return new DrillRun(d, { level, tuning: cleanTuning({}), seed }, { record: () => undefined, id: () => `r${++n}`, wallClock: () => 1 });
};
const finish = (r: DrillRun, bot: Bot | null): DrillRun => {
  for (let i = 0; i < 120 * 60 * 6 && r.state.kind !== 'finished'; i++) { const a = bot?.step() ?? { stick: { x: 0, y: 0 }, sprint: false }; r.step(a.stick, a.sprint); }
  return r;
};

describe('pitch drills', () => {
  it('only names actions and drills that exist', () => {
    const ids = new Set(DRILLS.map((d) => d.id));
    expect(ids.size).toBe(DRILLS.length);
    for (const d of DRILLS) {
      for (const a of d.actionIds) expect(CLASSIC.actions.some((x) => x.id === a) || moveById.has(a), `${d.id}: ${a}`).toBe(true);
      for (const p of d.prerequisites) expect(ids.has(p), `${d.id} needs ${p}`).toBe(true);
    }
  });
  it.each(DRILLS.map((d) => [d.id, d] as const))('%s can be won by a decent player and lost by standing still', (_, d) => {
    const runs = [1, 2, 3].map((seed) => { const r = start(d, 1, seed); return finish(r, new Bot(r)); });
    const won = runs.reduce((n, r) => n + r.done.filter((a) => a.result === 'hit').length, 0);
    const notes = runs.flatMap((r) => r.done.map((a) => a.note)).join(', ');
    expect(won, notes).toBeGreaterThanOrEqual(3);
    const idles = [1, 2, 3].map((seed) => finish(start(d, 1, seed), null));
    const rate = (l: DrillRun[]): number => { const a = l.flatMap((r) => r.done); return a.filter((x) => x.result === 'hit').length / a.length; };
    expect(idles.some((r) => r.state.kind === 'finished' && r.state.failed && r.misses === MAX_MISSES)).toBe(true);
    expect(rate(idles)).toBeLessThan(0.45);
  });
  it('still finishes at the hardest level', () => {
    for (const d of DRILLS) { const r = start(d, 10); finish(r, new Bot(r)); expect(r.state.kind, d.id).toBe('finished'); expect(r.done.every((a) => a.level === 10)).toBe(true); }
  });
  it('gives the same picture for the same rep, so a ghost is a fair race', () => {
    const d = DRILLS[0]; if (!d) throw new Error('none');
    expect(JSON.stringify(start(d, 3).match.men.map((m) => m.pos))).toBe(JSON.stringify(start(d, 3).match.men.map((m) => m.pos)));
    expect(JSON.stringify(start(d, 3).match.men.map((m) => m.pos))).not.toBe(JSON.stringify(start(d, 3, 2).match.men.map((m) => m.pos)));
  });
});

describe('levels', () => {
  const rep = (ok: boolean, drillId = 'fin-box', level = 1): Attempt => ({ v: 1, id: Math.random().toString(), sessionId: 's', at: 1, drillId, area: 'finishing', requestedActionId: null, performedActionId: null, result: ok ? 'hit' : 'missed', responseMs: null, power: null, targetPower: null, targetMs: null, level, hinted: false, nearMiss: null, inputs: [], note: ok ? null : 'Keeper saved it' });
  const five = (good: number): Attempt[] => Array.from({ length: 5 }, (_, i) => rep(i < good));
  it('climbs with four of five, holds in between, backs off with one', () => {
    expect(drillLevel(five(4), 'fin-box')).toBe(2);
    expect(drillLevel([...five(5), ...five(4), ...five(3)], 'fin-box')).toBe(3);
    expect(drillLevel([...five(5), ...five(4), ...five(1)], 'fin-box')).toBe(2);
    expect(drillLevel(five(0), 'fin-box')).toBe(1);
  });
  it('starts where the placement test put you', () => { expect(drillLevel([rep(true, `${PLACEMENT}finishing`, 4), ...five(4)], 'fin-box', 1, 'finishing')).toBe(5);
    expect(drillReports(DRILLS, [rep(true, `${PLACEMENT}finishing`, 4)]).get('fin-1v1')?.level).toBe(4); expect(drillReports(DRILLS, [rep(true, `${PLACEMENT}finishing`, 4)]).get('pass-rondo')?.level).toBe(1); });
  it('says why you keep missing and opens the next drill after three good reps', () => {
    const r = drillReports(DRILLS, five(3));
    expect(r.get('fin-box')).toMatchObject({ tries: 5, why: { text: 'Keeper saved it', count: 2 } });
    expect(r.get('fin-finesse')?.open).toBe(true);
    expect(drillReports(DRILLS, five(2)).get('fin-finesse')?.open).toBe(false);
  });
});
