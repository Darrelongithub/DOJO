import { describe, expect, it } from 'vitest';
import { CLASSIC } from '../src/config/controls-classic';
import { BUTTONS } from '../src/contracts/input';
import type { Button } from '../src/contracts/input';
import { InputEngine } from '../src/input/engine';
import { frameAt, perform } from '../src/input/script';
import type { Segment } from '../src/input/script';
import { of, run, started } from './helpers';

const right = { x: 1, y: 0 };

describe('every action in the preset', () => {
  // 4 ms is Chrome's own sampling; 16.7 ms is the worst case if only frames were polled.
  for (const step of [4, 16.7]) for (const a of CLASSIC.actions) it(`${a.context}: ${a.name} at ${step} ms`, () => {
    const got = started(run(a.context, perform(a.binding), step));
    const b = a.binding;
    // A sequence starts as its first press, then gets upgraded.
    const first = b.type === 'sequence' ? CLASSIC.actions.find((x) => x.binding.type === 'press' && x.binding.button === b.first && !x.binding.mods.length && x.context === a.context)?.id : undefined;
    expect(got).toEqual(first ? [first, a.id] : [a.id]);
  });
});

describe('modifiers', () => {
  it('counts a modifier landing in the same sample', () => {
    expect(started(run('attack', [{ ms: 20 }, { ms: 80, down: ['cross', 'r1'] }, { ms: 20 }]))).toEqual(['driven-ground-pass']);
  });
  it('passes normally while sprinting', () => {
    expect(started(run('attack', [{ ms: 20 }, { ms: 80, down: ['r2'], left: right }, { ms: 80, down: ['r2', 'cross'], left: right }, { ms: 20 }]))).toEqual(['sprint', 'ground-pass']);
  });
  it('does not call a used modifier a tap or a hold', () => {
    expect(started(run('attack', [{ ms: 20 }, { ms: 40, down: ['l1'], left: right }, { ms: 400, down: ['l1', 'circle'], left: right }, { ms: 20 }]))).toEqual(['chip-shot']);
  });
  it('uses the newest modifier when L1 + R1 has no action of its own', () => {
    const keys: Segment[] = [{ ms: 20 }, { ms: 40, down: ['l1'] }, { ms: 40, down: ['l1', 'r1'] }, { ms: 40, down: ['l1', 'r1', 'cross'] }, { ms: 20 }];
    expect(started(run('attack', keys, 4, { ...CLASSIC, actions: CLASSIC.actions.filter((a) => a.id !== 'pass-and-follow') }))).toEqual(['driven-ground-pass']);
    expect(started(run('attack', keys))).toEqual(['pass-and-follow']);
  });
});

describe('near misses', () => {
  it('reports a late modifier', () => {
    const ev = run('attack', [{ ms: 20 }, { ms: 40, down: ['circle'] }, { ms: 60, down: ['circle', 'r1'] }, { ms: 20 }]);
    expect(started(ev)).toEqual(['shot']);
    expect(of(ev, 'nearMiss')).toMatchObject([{ wanted: 'finesse-shot', got: 'shot', reason: 'late-modifier', ms: 40 }]);
  });
  it('reports a modifier let go too early', () => {
    const ev = run('attack', [{ ms: 20 }, { ms: 60, down: ['r1'] }, { ms: 40 }, { ms: 60, down: ['circle'] }, { ms: 20 }]);
    expect(started(ev)).toContain('shot');
    expect(of(ev, 'nearMiss')).toMatchObject([{ wanted: 'finesse-shot', reason: 'early-release' }]);
  });
  it('reports a fake shot with no direction, and plays the pass', () => {
    const ev = run('attack', [{ ms: 20 }, { ms: 60, down: ['circle'] }, { ms: 60 }, { ms: 60, down: ['cross'] }, { ms: 20 }]);
    expect(started(ev)).toEqual(['shot', 'ground-pass']);
    expect(of(ev, 'nearMiss')).toMatchObject([{ wanted: 'fake-shot', reason: 'no-direction' }]);
  });
  it('reports a slow second press', () => {
    const ev = run('attack', [{ ms: 20 }, { ms: 60, down: ['circle'] }, { ms: 500 }, { ms: 60, down: ['circle'] }, { ms: 20 }]);
    expect(started(ev)).toEqual(['shot', 'shot']);
    expect(of(ev, 'nearMiss')).toMatchObject([{ wanted: 'low-driven-shot', reason: 'slow-sequence' }]);
  });
  it('treats two unrelated presses as two actions', () => {
    const ev = run('attack', [{ ms: 20 }, { ms: 60, down: ['circle'] }, { ms: 1000 }, { ms: 60, down: ['circle'] }, { ms: 20 }]);
    expect(started(ev)).toEqual(['shot', 'shot']);
    expect(of(ev, 'nearMiss')).toEqual([]);
  });
});

describe('sequences', () => {
  it('allows a long power-up before the second press and names what it replaced', () => {
    const ev = run('attack', [{ ms: 20 }, { ms: 900, down: ['circle'] }, { ms: 80 }, { ms: 60, down: ['circle'] }, { ms: 20 }]);
    const [shot, low] = of(ev, 'actionStart');
    expect(low).toMatchObject({ actionId: 'low-driven-shot', supersedes: shot?.seq });
  });
  it('catches the second button while the first is still down', () => {
    expect(started(run('attack', [{ ms: 20 }, { ms: 60, down: ['circle'], left: right }, { ms: 60, down: ['circle', 'cross'], left: right }, { ms: 20 }]))).toEqual(['shot', 'fake-shot']);
  });
  it('does not chain a third tap', () => {
    const tap = [{ ms: 60, down: ['triangle'] as Button[] }, { ms: 60 }];
    expect(started(run('attack', [{ ms: 20 }, ...tap, ...tap, ...tap]))).toEqual(['through-pass', 'dinked-through', 'through-pass']);
  });
});

describe('holds and power', () => {
  it('fills power over one second', () => {
    const half = of(run('attack', [{ ms: 20 }, { ms: 500, down: ['circle'] }, { ms: 20 }]), 'actionEnd');
    expect(half[0]?.power).toBeCloseTo(0.5, 1);
    expect(of(run('attack', [{ ms: 20 }, { ms: 1500, down: ['circle'] }, { ms: 20 }]), 'actionEnd')[0]?.power).toBe(1);
  });
  it('moves between jockey and sprint jockey', () => {
    expect(started(run('defend', [{ ms: 20 }, { ms: 80, down: ['l2'] }, { ms: 80, down: ['l2', 'r2'] }, { ms: 80, down: ['l2'] }, { ms: 20 }]))).toEqual(['jockey', 'sprint-jockey', 'jockey']);
  });
  it('reports a double tap', () => {
    expect(of(run('attack', [{ ms: 20 }, { ms: 60, down: ['cross'] }, { ms: 60 }, { ms: 60, down: ['cross'] }]), 'doubleTap')).toHaveLength(1);
  });
});

describe('robustness', () => {
  const make = (): InputEngine => new InputEngine({ preset: CLASSIC, context: 'attack', deadzone: 0.12 });
  it('ignores the press that woke the pad until it is let go', () => {
    const e = make();
    expect(e.step(frameAt(0, { ms: 1, down: ['circle'] }))).toEqual([]);
    expect(e.step(frameAt(50, undefined))).toEqual([]);
    expect(started(e.step(frameAt(60, { ms: 1, down: ['circle'] })))).toEqual(['shot']);
  });
  it('cancels everything on disconnect', () => {
    const e = make();
    e.step(frameAt(0, undefined));
    e.step(frameAt(4, { ms: 1, down: ['circle', 'r2'], left: right }));
    const ev = e.reset(100);
    expect(of(ev, 'actionEnd').map((x) => [x.actionId, x.cancelled]).sort()).toEqual([['shot', true], ['sprint', true]]);
    expect(of(ev, 'release')).toHaveLength(2);
    expect(e.reset(110)).toEqual([]);
  });
  it('does not chatter around the trigger threshold', () => {
    const e = make();
    const events = [e.step(frameAt(0, undefined))];
    for (let t = 4; t < 400; t += 4) {
      const f = frameAt(t, undefined);
      f.buttons[BUTTONS.indexOf('r2')] = 0.22 + 0.05 * Math.sin(t);
      events.push(e.step(f));
    }
    expect(of(events.flat(), 'press')).toHaveLength(1);
  });
  it('balances every start with an end under random mashing', () => {
    let seed = 7;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const context of ['attack', 'defend'] as const) {
      const segs = Array.from({ length: 4000 }, () => ({
        ms: 4 + rnd() * 120, down: BUTTONS.filter(() => rnd() < 0.2),
        left: { x: rnd() * 2 - 1, y: rnd() * 2 - 1 }, right: { x: rnd() * 2 - 1, y: rnd() * 2 - 1 },
      }));
      const ev = run(context, [...segs, { ms: 500 }]);
      // Right-stick starts are instant marks with no hold, so they have no end.
      const instant = context === 'attack' ? 'skill-stick' : 'manual-switch';
      const starts = of(ev, 'actionStart').filter((e) => e.actionId !== instant).map((e) => e.seq).sort((a, b) => a - b);
      const ends = of(ev, 'actionEnd').map((e) => e.seq).sort((a, b) => a - b);
      expect(starts.length).toBeGreaterThan(1000);
      expect(ends).toEqual(starts);
      expect(of(ev, 'press').length).toBe(of(ev, 'release').length);
    }
  });
});
