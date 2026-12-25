import { describe, expect, it } from 'vitest';
import { InputBuffer } from '../src/input/buffer';
import { rotateStick } from '../src/input/script';
import { applyDeadzone, direction8 } from '../src/input/sticks';
import { of, run } from './helpers';

describe('deadzone', () => {
  it('is radial, continuous at the edge, and reaches exactly 1', () => {
    expect(applyDeadzone({ x: 0.08, y: 0.08 }, 0.12)).toEqual({ x: 0, y: 0 });
    expect(Math.hypot(...Object.values(applyDeadzone({ x: 0.1211, y: 0 }, 0.12)))).toBeLessThan(0.01);
    expect(applyDeadzone({ x: 1, y: 0 }, 0.12).x).toBe(1);
    const corner = applyDeadzone({ x: 1, y: 1 }, 0.12);
    expect(Math.hypot(corner.x, corner.y)).toBeCloseTo(1);
  });
  it('handles zero deadzone at rest', () => { expect(applyDeadzone({ x: 0, y: 0 }, 0)).toEqual({ x: 0, y: 0 }); });
});

it('names directions with up being negative y', () => {
  expect(direction8({ x: 0, y: -1 })).toBe('up');
  expect(direction8({ x: 1, y: 1 })).toBe('down-right');
  expect(direction8({ x: -1, y: 0 })).toBe('left');
  expect(direction8({ x: -1, y: -0.01 })).toBe('left');
});

describe('right stick gestures', () => {
  const up = { x: 0, y: -1 };
  it('flick', () => {
    const ev = run('attack', [{ ms: 20 }, { ms: 100, right: up }, { ms: 40 }]);
    expect(of(ev, 'flick')).toMatchObject([{ dir: 'up' }]);
    expect(of(ev, 'stickHold')).toEqual([]);
  });
  it('hold, without also being a flick', () => {
    const ev = run('attack', [{ ms: 20 }, { ms: 500, right: up }, { ms: 40 }]);
    expect(of(ev, 'stickHold')).toMatchObject([{ dir: 'up' }]);
    expect(of(ev, 'flick')).toEqual([]);
  });
  it('rotate, with direction', () => {
    for (const cw of [true, false]) {
      const ev = run('attack', [{ ms: 20 }, ...rotateStick(400, cw), { ms: 40 }]);
      expect(of(ev, 'rotate')).toHaveLength(1);
      expect(of(ev, 'rotate')[0]?.clockwise).toBe(cw);
      expect(of(ev, 'rotate')[0]?.degrees).toBeGreaterThan(330);
      expect([...of(ev, 'flick'), ...of(ev, 'stickHold')]).toEqual([]);
    }
  });
  it('ignores a half push', () => {
    expect(run('attack', [{ ms: 20 }, { ms: 100, right: { x: 0.5, y: 0 } }, { ms: 40 }])).toEqual([]);
  });
});

it('buffer keeps an input for 150 ms and hands it out once', () => {
  const b = new InputBuffer<{ t: number; id: string }>();
  b.push({ t: 0, id: 'pass' });
  expect(b.consume(150, 150, (i) => i.id === 'shot')).toBeNull();
  expect(b.consume(150, 150, (i) => i.id === 'pass')?.id).toBe('pass');
  expect(b.consume(150, 150, () => true)).toBeNull();
  b.push({ t: 200, id: 'shot' });
  expect(b.consume(351, 150, () => true)).toBeNull();
});
