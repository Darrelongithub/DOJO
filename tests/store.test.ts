import { describe, expect, it } from 'vitest';
import { sanitiseTuning, DEFAULT_TUNING, TUNING_LIST, clampToSpec } from '../src/core/contracts/index.ts';
import { loadTuning, loadSettings, tuningRef } from '../src/ui/store.ts';

/**
 * Persistence must survive a hostile environment: no storage at all, garbage in storage, and values
 * outside the declared range. A corrupt save must never brick the app.
 */
describe('tuning persistence', () => {
  it('loads defaults when there is no storage (SSR, private mode)', () => {
    expect(loadTuning()).toEqual(DEFAULT_TUNING);
    expect(loadSettings().preset).toBe('fc27-classic');
  });

  it('exposes a live reference the render loop can read', () => {
    expect(tuningRef.current['ball.gravity']).toBe(9.81);
  });

  it('drops junk values and keeps good ones', () => {
    const merged = sanitiseTuning({ 'ball.gravity': 12.5, 'move.accel': 'fast', nope: 4 });
    // gravity's step is 0.2, so a saved 12.5 legitimately snaps to 12.6
    expect(merged['ball.gravity']).toBe(12.6);
    expect(merged['move.accel']).toBe(DEFAULT_TUNING['move.accel']);
    expect(Object.keys(merged)).toHaveLength(TUNING_LIST.length);
  });

  it('clamps out-of-range saves instead of trusting them', () => {
    const merged = sanitiseTuning({ 'ball.gravity': 9999, 'input.deadzone': -3 });
    expect(merged['ball.gravity']).toBe(25);
    expect(merged['input.deadzone']).toBe(0);
  });

  it('snaps to the declared step so the panel and the sim agree', () => {
    const spec = TUNING_LIST.find((s) => s.key === 'move.runSpeed')!;
    expect(clampToSpec(spec, 6.444)).toBe(6.4);
  });

  it('ignores a save that is not an object at all', () => {
    expect(sanitiseTuning('garbage')).toEqual(DEFAULT_TUNING);
    expect(sanitiseTuning(null)).toEqual(DEFAULT_TUNING);
    expect(sanitiseTuning(42)).toEqual(DEFAULT_TUNING);
  });
});
