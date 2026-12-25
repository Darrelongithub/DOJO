import { describe, expect, it } from 'vitest';
import { MOVES, moveById } from '../src/config/moves';
import type { Facing, Move, MoveMod } from '../src/config/moves';
import { MoveReader, MoveSpotter } from '../src/input/moves';
import type { Outcome } from '../src/input/moves';
import { performMove } from '../src/input/script';
import type { Segment } from '../src/input/script';
import { buildMoves, buildSkills, reportAll, weights } from '../src/coach/mastery';
import { pickFinish } from '../src/coach/overload';
import { CLASSIC } from '../src/config/controls-classic';
import type { Attempt } from '../src/contracts/attempt';
import { run, started } from './helpers';

const get = (id: string): Move => { const m = moveById.get(`sk-${id}`); if (!m) throw new Error(id); return m; };
const C = { x: 0, y: 0 };
function read(want: Move, segments: Segment[], facing: Facing = 'up'): Outcome | null {
  const r = new MoveReader();
  r.begin(want, facing);
  let t = 0;
  for (const s of [...segments, { ms: 1200 }]) for (let e = 0; e < s.ms; e += 4) {
    t += 4;
    const out = r.step(t, s.left ?? C, s.right ?? C, new Set((s.down ?? []) as MoveMod[]));
    if (out) return out;
  }
  return null;
}
const doing = (code: string, ...mods: MoveMod[]): Segment[] => performMove({ code, mods });
const fail = (want: string, segments: Segment[], facing: Facing = 'up'): Extract<Outcome, { ok: false }> => {
  const o = read(get(want), segments, facing);
  if (!o || o.ok) throw new Error(`expected a failure, got ${JSON.stringify(o)}`);
  return o;
};

describe('skill moves', () => {
  for (const facing of ['up', 'right', 'left'] as const) it(`reads every move done cleanly, running ${facing}`, () => {
    for (const m of MOVES) expect(read(m, performMove(m, facing), facing), m.id).toMatchObject({ ok: true });
  });
  it('never accepts one move as another', () => {
    // A roll and cut really does begin with a ball roll, which counts as soon as the ball is rolling.
    const begins = (did: Move, want: Move): boolean => want.code.endsWith('_') && did.code.startsWith(`${want.code},`);
    for (const want of MOVES) for (const did of MOVES) if (want !== did && !begins(did, want)) expect(read(want, performMove(did))?.ok, `${did.id} for ${want.id}`).not.toBe(true);
  });
  it('no two moves share an input', () => { expect(new Set(MOVES.map((m) => m.code + m.mods.join())).size).toBe(MOVES.length); });
  it('still works while holding the left stick forward', () => {
    for (const m of MOVES) expect(read(m, performMove(m).map((s) => ({ ...s, left: s.left ?? { x: 0, y: -1 } }))), m.id).toMatchObject({ ok: true });
  });
  it('is not fooled by sloppy angles', () => {
    expect(read(get('body-feint-left'), [{ ms: 60, right: { x: 0.8, y: 0.45 } }, { ms: 60 }])).toMatchObject({ ok: true });
    expect(read(get('heel-flick'), [{ ms: 40, right: { x: 0.3, y: -0.9 } }, { ms: 20 }, { ms: 40, right: { x: -0.3, y: 0.9 } }, { ms: 60 }])).toMatchObject({ ok: true });
  });
  it('names the move you did instead', () => {
    expect(fail('ball-roll-left', doing('L'))).toMatchObject({ performed: 'sk-body-feint-right', tip: 'Too short. Keep the stick there until the ball rolls.' });
    expect(fail('body-feint-right', doing('L_'))).toMatchObject({ performed: 'sk-ball-roll-left', tip: 'You held it too long. Flick and let go.' });
    expect(fail('stop-turn-left', doing('UL'))).toMatchObject({ performed: 'sk-stepover-left', tip: 'That was one sweep. Let the stick come back to the middle between flicks.' });
    expect(fail('stepover-left', doing('U,L'))).toMatchObject({ performed: 'sk-stop-turn-left', tip: 'You let go halfway. Sweep round the edge in one go.' });
  });
  it('explains the other mistakes', () => {
    expect(fail('ball-roll-left', doing('R_')).tip).toBe('Wrong side.');
    expect(fail('drag-back', doing('lD')).tip).toBe('Hold L1 + R1 before you move the stick.');
    expect(fail('lane-change-left', doing('L_')).tip).toBe('Hold L1 before you move the stick.');
    expect(fail('ball-roll-left', doing('L_', 'l1'))).toMatchObject({ performed: 'sk-lane-change-left', tip: 'Let go of L1.' });
    expect(fail('heel-flick', doing('U')).tip).toBe('You stopped halfway.');
    expect(fail('heel-flick', doing('D,U'))).toMatchObject({ performed: 'sk-simple-rainbow', tip: 'The stick went back, then forward.' });
    expect(fail('heel-flick', doing('D,D'))).toMatchObject({ performed: null, tip: 'The stick went back, then back.' });
  });
  it('turns with the player', () => {
    // Running right, forward is right: the up-screen version of a heel flick is wrong.
    expect(fail('heel-flick', performMove(get('heel-flick'), 'up'), 'right').tip).toBe('The stick went left, then right.');
    expect(read(get('heel-flick'), [{ ms: 50, right: { x: 1, y: 0 } }, { ms: 30 }, { ms: 50, right: { x: -1, y: 0 } }, { ms: 50 }], 'right')).toMatchObject({ ok: true });
  });
  it('sends you out on the side the move is named after, except the cuts, which are named after the roll', () => {
    expect([get('body-feint-left').code, get('body-feint-right').code]).toEqual(['R', 'L']);
    expect([get('cut-left').code, get('cut-right').code]).toEqual(['L_,lR', 'R_,lL']);
  });
  it('waits while nothing happens', () => { expect(read(get('elastico'), [{ ms: 3000, left: { x: 0, y: -1 } }])).toBeNull(); });
  it('opens the easiest essentials first', () => {
    const w = weights(reportAll(buildMoves(MOVES.filter((m) => m.tier === 'essential'), 700), [], 0), 'attack');
    expect([...w].filter(([, v]) => v > 0).map(([id]) => id)).toEqual(['sk-ball-roll-left', 'sk-ball-roll-right', 'sk-body-feint-left', 'sk-body-feint-right']);
  });
});

describe('skill, then finish', () => {
  const attempts = Array.from({ length: 12 }, (_, i): Attempt => ({ v: 1, id: `a${i}`, sessionId: 's', at: i + 1, drillId: 'combo-forge', area: 'dribbling', requestedActionId: 'sk-ball-roll-left', performedActionId: null, result: 'hit', responseMs: 600, power: null, targetPower: null, targetMs: null, hinted: false, nearMiss: null, inputs: [] }));
  const moves = reportAll(buildMoves(MOVES, 700), attempts, 20);
  const attack = reportAll(buildSkills(CLASSIC, 700), attempts, 20);
  it('pairs a known move with a shot or a pass', () => {
    const got = [0, 0.99].map((r) => pickFinish(moves, attack, null, () => r)?.map((x) => x.skill.action.id));
    expect(got).toEqual([['sk-ball-roll-left', 'shot'], ['sk-ball-roll-left', 'ground-pass']]);
    expect(pickFinish(reportAll(buildMoves(MOVES, 700), [], 0), attack, null, () => 0)).toBeNull();
  });
});

describe('two shoulder buttons tapped together', () => {
  it('is one curved run, not two other things', () => {
    expect(started(run('attack', [{ ms: 50 }, { ms: 60, down: ['l1', 'r1'] }, { ms: 300 }]))).toEqual(['curved-run']);
    expect(started(run('attack', [{ ms: 50 }, { ms: 20, down: ['r1'] }, { ms: 60, down: ['l1', 'r1'] }, { ms: 20, down: ['l1'] }, { ms: 300 }]))).toEqual(['curved-run']);
  });
  it('leaves single taps and shoulder combos alone', () => {
    expect(started(run('attack', [{ ms: 50 }, { ms: 80, down: ['l1'] }, { ms: 300 }]))).toEqual(['trigger-run']);
    expect(started(run('attack', [{ ms: 50 }, { ms: 60, down: ['l1', 'r1'] }, { ms: 60, down: ['l1', 'r1', 'circle'] }, { ms: 300 }]))).toEqual(['power-shot']);
  });
});

describe('spotting a move nobody asked for', () => {
  const spot = (segments: Segment[], quarters = 0): string[] => {
    const s = new MoveSpotter(); const out: string[] = [];
    let t = 0;
    for (const seg of [...segments, { ms: 900 }]) for (let e = 0; e < seg.ms; e += 4) {
      t += 4;
      const m = s.step(t, quarters, seg.left ?? C, seg.right ?? C, new Set((seg.down ?? []) as MoveMod[]));
      if (m) out.push(m.id);
    }
    return out;
  };
  it('names every move exactly once', () => { for (const m of MOVES) expect(spot(performMove(m)), m.id).toEqual([m.id]); });
  it('names them when the player runs the other way', () => { for (const m of MOVES) expect(spot(performMove(m, 'left'), 3), m.id).toEqual([m.id]); });
  it('does one after another and ignores running about', () => {
    expect(spot([...performMove(get('ball-roll-left')), { ms: 900 }, ...performMove(get('heel-flick'))])).toEqual(['sk-ball-roll-left', 'sk-heel-flick']);
    expect(spot([{ ms: 2000, left: { x: 1, y: 0 } }])).toEqual([]);
  });
});
