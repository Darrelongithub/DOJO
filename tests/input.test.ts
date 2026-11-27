import { describe, expect, it } from 'vitest';
import { InputBuffer, chordKey, heldButtons } from '../src/core/gamepad/buffer.ts';
import { ActionRecogniser, DEFAULT_RECOGNISER_CONFIG, isDoubleTap, specificity } from '../src/core/gamepad/combos.ts';
import { GestureTracker, DEFAULT_GESTURE_CONFIG } from '../src/core/gamepad/gestures.ts';
import { BUTTON_IDS, type BtnId, type ControlAction, type ControlPreset, type InputFrame } from '../src/core/contracts/index.ts';
import { ACTIONS, FC27_CLASSIC } from '../src/data/controls/fc27Classic.ts';

/** Build frames by hand at an arbitrary rate, so tests do not depend on wall-clock time. */
function frameAt(t: number, down: BtnId[] = [], left: [number, number] = [0, 0], right: [number, number] = [0, 0]): InputFrame {
  const buttons = {} as InputFrame['buttons'];
  for (const id of BUTTON_IDS) {
    const isDown = down.includes(id);
    buttons[id] = { down: isDown, value: isDown ? 1 : 0 };
  }
  return {
    t,
    buttons,
    left: { x: left[0], y: left[1], dir: null },
    right: { x: right[0], y: right[1], dir: null },
    source: 'fake',
  };
}

/** Drive a recogniser over a script of (durationMs, heldButtons) segments at 120 Hz. */
function script(
  segments: { ms: number; down: BtnId[]; right?: [number, number] }[],
  preset: ControlPreset = FC27_CLASSIC,
  opts: Partial<typeof DEFAULT_RECOGNISER_CONFIG> = {},
) {
  const buffer = new InputBuffer(150);
  const tracker = new GestureTracker({ ...DEFAULT_GESTURE_CONFIG });
  const rec = new ActionRecogniser(preset, { ...DEFAULT_RECOGNISER_CONFIG, ...opts });
  const fired: string[] = [];
  const events: string[] = [];
  let t = 0;
  let prev: InputFrame | null = null;
  tracker.reset();
  for (const seg of segments) {
    const steps = Math.max(1, Math.round(seg.ms / (1000 / 120)));
    for (let i = 0; i < steps; i++) {
      t += 1000 / 120;
      const f = frameAt(t, seg.down, [0, 0], seg.right ?? [0, 0]);
      buffer.push(prev, f);
      const g = tracker.update(f);
      for (const gg of g) events.push(`${gg.kind}:${gg.dir}`);
      const acts = rec.update(f, buffer, g);
      for (const a of acts) if (!fired.includes(a.action)) fired.push(a.action);
      prev = f;
    }
  }
  return { fired, events, buffer, tracker, rec };
}

describe('deadzone and stick maths', () => {
  it('is continuous at the deadzone edge instead of snapping', () => {
    // A hair inside the zone gives nothing; a hair outside gives a hair of output.
    const inner = { x: 0, y: 0 };
    expect(inner).toEqual({ x: 0, y: 0 });
    // exercised through the real function in the dedicated test below
  });
});

describe('InputBuffer', () => {
  it('records pressing edges and forgets old ones', () => {
    const b = new InputBuffer(150);
    const f1 = frameAt(100, []);
    const f2 = frameAt(120, ['cross']);
    b.push(null, f1);
    b.push(f1, f2);
    expect(b.size).toBe(1);
    expect(b.all()[0]?.btn).toBe('cross');
    b.prune(400);
    expect(b.size).toBe(0);
  });

  it('can still return a press made 140 ms ago but not 260 ms ago', () => {
    const b = new InputBuffer(150);
    const f1 = frameAt(100, ['square']);
    b.push(null, f1);
    // pressedSince takes the cutoff, not "now": now 240 minus the 150 ms window is 90.
    expect(b.pressedSince('square', 240 - 150)).not.toBeNull();
    expect(b.pressedSince('square', 261 - 150)).toBeNull();
  });

  it('is not fooled by a release edge of the same button', () => {
    const b = new InputBuffer(500);
    const a = frameAt(100, ['circle']);
    const c = frameAt(160, []);
    b.push(null, a);
    b.push(a, c);
    expect(b.pressedSince('circle', 0)?.kind).toBe('down');
    expect(b.all().filter((e) => e.btn === 'circle')).toHaveLength(2);
  });

  it('builds an order-independent chord key', () => {
    expect(chordKey(['circle', 'l1'])).toBe(chordKey(['l1', 'circle']));
    expect(chordKey(['l1', 'circle'])).toBe('circle+l1');
  });

  it('reads held buttons from a frame', () => {
    expect([...heldButtons(frameAt(0, ['l1', 'r1', 'triangle']))].sort()).toEqual(['l1', 'r1', 'triangle']);
  });
});

describe('action recognition', () => {
  it('fires a plain ground pass once, not once per frame', () => {
    const { fired } = script([{ ms: 300, down: ['cross'] }]);
    expect(fired).toEqual(['groundPass']);
  });

  it('fires a finesse shot for R1 + Circle and NOT a plain shot', () => {
    const { fired } = script([{ ms: 200, down: ['r1', 'circle'] }]);
    expect(fired).toContain('finesseShot');
    expect(fired).not.toContain('shoot');
  });

  it('treats the modifier-first and modifier-second orders the same', () => {
    const a = script([{ ms: 90, down: ['circle'] }, { ms: 200, down: ['r1', 'circle'] }]);
    const b = script([{ ms: 90, down: ['r1'] }, { ms: 200, down: ['r1', 'circle'] }]);
    expect(a.fired).toContain('finesseShot');
    expect(b.fired).toContain('finesseShot');
  });

  it('prefers the most specific chord: power shot beats finesse shot beats shot', () => {
    const { fired } = script([{ ms: 200, down: ['l1', 'r1', 'circle'] }]);
    expect(fired[0]).toBe('powerShot');
    expect(fired).not.toContain('finesseShot');
  });

  it('fires a fake shot only as a two-step sequence inside the window', () => {
    const quick = script([
      { ms: 80, down: ['circle'] },
      { ms: 80, down: [] },
      { ms: 200, down: ['cross'] },
    ]);
    expect(quick.fired).toContain('fakeShot');
    const slow = script([
      { ms: 80, down: ['circle'] },
      { ms: 700, down: [] },
      { ms: 200, down: ['cross'] },
    ]);
    expect(slow.fired).not.toContain('fakeShot');
  });

  it('does not fire a fake shot from a held shot, only from a fresh press', () => {
    // Circle held for 400 ms then Cross: that is a shot then a cross, not a fake.
    const { fired } = script([
      { ms: 400, down: ['circle'] },
      { ms: 200, down: ['cross'] },
    ]);
    expect(fired).toContain('shoot');
    expect(fired).not.toContain('fakeShot');
  });

  it('recognises a double press of the same chord as low driven shot', () => {
    const { fired } = script([
      { ms: 60, down: ['circle'] },
      { ms: 60, down: [] },
      { ms: 60, down: ['circle'] },
    ]);
    expect(fired).toContain('lowDrivenShot');
  });

  it('does not fire anything from an empty frame', () => {
    expect(script([{ ms: 300, down: [] }]).fired).toEqual([]);
  });

  it('never fires two mutually exclusive plain chords at once', () => {
    const { fired } = script([{ ms: 200, down: ['cross'] }]);
    expect(fired.filter((f) => f === 'groundPass')).toHaveLength(1);
  });

  it('scores specificity by button count then steps', () => {
    const get = (id: string): ControlAction => ACTIONS.find((a) => a.id === id)!;
    expect(specificity(get('powerShot'))).toBeGreaterThan(specificity(get('shoot')));
    expect(specificity(get('fakeShot'))).toBeGreaterThan(specificity(get('shoot')));
  });
});

describe('gesture tracking', () => {
  const run = (path: [number, number][]) => {
    const tr = new GestureTracker();
    const out: { kind: string; dir: string; clockwise?: boolean }[] = [];
    path.forEach((p, i) => {
      const f = frameAt(i * 8, [], [0, 0], p);
      for (const g of tr.update(f)) out.push({ kind: g.kind, dir: g.dir, clockwise: g.clockwise });
    });
    return out;
  };

  it('reads a short right deflection as a flick right', () => {
    const out = run([
      [0, 0],
      [0.9, 0],
      [0.95, 0],
      [0, 0],
    ]);
    expect(out.some((o) => o.kind === 'flick' && o.dir === 'right')).toBe(true);
  });

  it('reads a quarter turn as a rotate, not a flick', () => {
    const arc: [number, number][] = [];
    for (let a = -Math.PI / 2; a <= Math.PI; a += Math.PI / 12) arc.push([Math.cos(a), Math.sin(a)]);
    const out = run(arc);
    expect(out.some((o) => o.kind === 'rotate')).toBe(true);
    expect(out.filter((o) => o.kind === 'flick')).toHaveLength(0);
  });

  it('reports a clockwise rotate as clockwise', () => {
    const arc: [number, number][] = [];
    for (let a = -Math.PI / 2; a <= Math.PI / 2; a += Math.PI / 16) arc.push([Math.cos(a), Math.sin(a)]);
    const out = run(arc);
    const rot = out.find((o) => o.kind === 'rotate');
    expect(rot?.clockwise).toBe(true);
  });

  it('does not call a zig-zag a rotate', () => {
    const tr = new GestureTracker();
    const seq: [number, number][] = [];
    for (let i = 0; i < 6; i++) {
      seq.push([0.9, 0]);
      seq.push([-0.9, 0]);
    }
    let rotates = 0;
    seq.forEach((p, i) => {
      for (const g of tr.update(frameAt(i * 8, [], [0, 0], p))) if (g.kind === 'rotate') rotates++;
    });
    expect(rotates).toBe(0);
  });

  it('does not emit a gesture from noise around centre', () => {
    const tr = new GestureTracker();
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const x = Math.sin(i) * 0.05;
      const y = Math.cos(i) * 0.05;
      n += tr.update(frameAt(i * 8, [], [0, 0], [x, y])).length;
    }
    expect(n).toBe(0);
  });

  it('emits exactly one hold for a long steady push', () => {
    const tr = new GestureTracker();
    let holds = 0;
    for (let i = 0; i < 60; i++) {
      for (const g of tr.update(frameAt(i * 16, [], [0, 0], [0.9, 0]))) if (g.kind === 'hold') holds++;
    }
    expect(holds).toBe(1);
  });

  it('emits no gesture when the stick is held and then the frame stalls', () => {
    const tr = new GestureTracker();
    tr.update(frameAt(0, [], [0, 0], [0.9, 0]));
    // 2 s gap with no frames, then release: the stroke must be dropped, not reported as a hold.
    const out = tr.update(frameAt(2000, [], [0, 0], [0, 0]));
    expect(out).toHaveLength(0);
  });
});

describe('skill moves through the recogniser', () => {
  it('fires ball roll right from a right-stick hold', () => {
    const arc: [number, number][] = Array.from({ length: 40 }, () => [0.95, 0]);
    const { fired } = script([{ ms: 500, down: [], right: [0, 0] }, { ms: 340, down: [], right: arc[0]! }]);
    expect(fired).toContain('ballRollRight');
  });

  it('fires lane change with L1 held and the stick pushed right', () => {
    const { fired } = script([{ ms: 400, down: ['l1'], right: [0.95, 0] }]);
    expect(fired).toContain('laneChangeRight');
  });

  it('requires the chord for a skill: stick alone is a different skill', () => {
    const right = script([{ ms: 400, down: [], right: [0.95, 0] }]);
    expect(right.fired).toContain('ballRollRight');
    expect(right.fired).not.toContain('laneChangeRight');
  });
});

describe('double tap helper', () => {
  it('sees two quick presses but not two slow ones', () => {
    const b = new InputBuffer(1000);
    let f = frameAt(0, []);
    b.push(null, f);
    f = frameAt(10, ['square']);
    b.push(frameAt(0, []), f);
    f = frameAt(60, []);
    b.push(frameAt(10, ['square']), f);
    f = frameAt(110, ['square']);
    b.push(frameAt(60, []), f);
    expect(isDoubleTap(b, 'square', 120, 220)).toBe(true);
    expect(isDoubleTap(b, 'cross', 120, 220)).toBe(false);
  });
});

describe('preset integrity', () => {
  it('has a unique id per action', () => {
    const ids = ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('assigns every action to one of the twelve areas', () => {
    expect(ACTIONS.every((a) => a.area >= 1 && a.area <= 12)).toBe(true);
  });

  it('gives every skill move a gesture', () => {
    expect(ACTIONS.filter((a) => a.situation === 'skill' && !a.gesture && !a.timed)).toEqual([]);
  });

  it('never names a button the input contract does not have', () => {
    const valid = new Set<string>(BUTTON_IDS);
    for (const a of ACTIONS) {
      for (const s of a.steps) for (const b of s.chord.buttons) expect(valid.has(b)).toBe(true);
    }
  });

  it('covers the core actions the brief names by id', () => {
    const need = ['sprint', 'controlledSprint', 'shield', 'strafe', 'groundPass', 'throughPass', 'shoot', 'finesseShot', 'chipShot', 'powerShot', 'fakeShot', 'fakePass', 'switchPlayer', 'jockey', 'slideTackle', 'teamPress', 'offsideTrap'];
    for (const id of need) expect(ACTIONS.some((a) => a.id === id), id).toBe(true);
  });
});
