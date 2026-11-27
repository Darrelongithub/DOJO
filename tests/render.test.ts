import { describe, expect, it } from 'vitest';
import { homeCamera, project, TOKENS } from '../src/core/sim/render.ts';

/**
 * The renderer's projection. These are not pixel tests: they are the geometry facts that make the
 * pitch readable, and the ones that broke.
 *
 * The bug this exists for: the first projection lerped twice and clamped to the frame, so every point
 * outside the camera window piled up in one corner. The pitch rendered as a sliver in the bottom right
 * and the player was drawn on top of the goal.
 */

const VP = { width: 960, height: 620, dpr: 1 };
const cam = homeCamera();
/** A wide camera that asks for the whole length: used for tests about the entire pitch at once. */
const whole = homeCamera();

describe('pitch projection', () => {
  it('fits the whole pitch in the frame when the camera asks for it', () => {
    for (const x of [0, 52.5, 105]) {
      for (const y of [0, 34, 68]) {
        const s = project({ x, y }, 0, whole, VP);
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x).toBeLessThanOrEqual(VP.width);
        expect(s.y).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeLessThanOrEqual(VP.height);
      }
    }
  });

  it('puts the far goal at the top and your own goal at the bottom', () => {
    const far = project({ x: 105, y: 34 }, 0, whole, VP);
    const own = project({ x: 0, y: 34 }, 0, whole, VP);
    expect(far.y).toBeLessThan(own.y);
    expect(own.y - far.y).toBeGreaterThan(VP.height * 0.5);
  });

  it('makes the pitch a trapezoid: the far end is narrower than the near end', () => {
    const farWidth = project({ x: 105, y: 68 }, 0, whole, VP).x - project({ x: 105, y: 0 }, 0, whole, VP).x;
    const nearWidth = project({ x: 0, y: 68 }, 0, whole, VP).x - project({ x: 0, y: 0 }, 0, whole, VP).x;
    expect(nearWidth).toBeGreaterThan(farWidth * 1.2);
  });

  it('keeps the near end inside the frame width', () => {
    const left = project({ x: 0, y: 0 }, 0, whole, VP);
    const right = project({ x: 0, y: 68 }, 0, whole, VP);
    expect(left.x).toBeGreaterThan(-2);
    expect(right.x).toBeLessThan(VP.width + 2);
  });

  it('is monotonic in x: a ball further up the pitch is further up the screen', () => {
    let last = Infinity;
    for (let x = 0; x <= 105; x += 5) {
      const sy = project({ x, y: 34 }, 0, whole, VP).y;
      expect(sy).toBeLessThan(last);
      last = sy;
    }
  });

  it('reads attack direction correctly: y increases to the right', () => {
    expect(project({ x: 60, y: 60 }, 0, cam, VP).x).toBeGreaterThan(project({ x: 60, y: 20 }, 0, cam, VP).x);
  });

  it('draws height above the ground, never below it', () => {
    const ground = project({ x: 60, y: 34 }, 0, cam, VP);
    const air = project({ x: 60, y: 34 }, 2, cam, VP);
    expect(air.y).toBeLessThan(ground.y);
    // A ball at crossbar height has to be a visible fraction of the frame, not a pixel.
    expect(ground.y - air.y).toBeGreaterThan(VP.height * 0.06);
  });

  it('does not clamp: a point beyond the pitch goes off the frame', () => {
    const beyond = project({ x: 140, y: 34 }, 0, cam, VP);
    expect(beyond.y).toBeLessThan(0);
  });

  it('zooms when a drill narrows the span, without letting the width overflow', () => {
    const drill = { x: 80, y: 34, span: 60, tilt: 0.55 };
    const far = project({ x: 105, y: 34 }, 0, drill, VP);
    const own = project({ x: 55, y: 34 }, 0, drill, VP);
    expect(own.y - far.y).toBeGreaterThan(VP.height * 0.4);
    // At any zoom the 68 m width stays on screen, or the winger would be unclickable off the edge.
    for (const y of [0, 68]) {
      const s = project({ x: 80, y }, 0, drill, VP);
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(VP.width);
    }
  });
});

describe('theme tokens', () => {
  it('match the stylesheet, so the pitch cannot drift from the panels', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('../src/ui/theme.css', import.meta.url), 'utf8');
    const pairs: [string, string][] = [
      ['--ink', TOKENS.ink],
      ['--turf', TOKENS.turf],
      ['--turf-2', TOKENS.turf2],
      ['--chalk', TOKENS.chalk],
      ['--flare', TOKENS.flare],
      ['--muted', TOKENS.muted],
      ['--line', TOKENS.line],
      ['--good', TOKENS.good],
      ['--info', TOKENS.info],
      ['--bad', TOKENS.bad],
    ];
    for (const [name, value] of pairs) {
      const m = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
      expect(m, `${name} missing from theme.css`).not.toBeNull();
      expect(m![1]!.toUpperCase(), `${name} drifted`).toBe(value.toUpperCase());
    }
  });
});
