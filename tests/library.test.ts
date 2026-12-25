import { describe, expect, it } from 'vitest';
import { LIBRARY, libraryById, twins } from '../src/config/library';
import type { LibraryMove } from '../src/config/library';
import { MOVES } from '../src/config/moves';
import type { Facing } from '../src/config/moves';
import type { Button } from '../src/contracts/input';
import { LibraryReader } from '../src/input/library';
import type { Outcome } from '../src/input/moves';
import { performMove, performWay, rotateStick } from '../src/input/script';
import type { Segment } from '../src/input/script';
import { buildLibrary, buildMoves } from '../src/coach/mastery';

const C = { x: 0, y: 0 };
const get = (id: string): LibraryMove => { const m = libraryById.get(`sk-${id}`); if (!m) throw new Error(id); return m; };
function read(m: LibraryMove, segments: Segment[], facing: Facing = 'up'): Outcome | null {
  const r = new LibraryReader();
  r.begin(m, facing);
  let t = 0;
  for (const s of [...segments, { ms: 1200 }]) for (let e = 0; e < s.ms; e += 4) {
    t += 4;
    const out = r.step(t, s.left ?? C, s.right ?? C, new Set<Button>(s.down ?? []));
    if (out) return out;
  }
  return null;
}
const tip = (id: string, segments: Segment[], facing: Facing = 'up'): string => {
  const o = read(get(id), segments, facing);
  if (!o || o.ok) throw new Error(`expected a failure, got ${JSON.stringify(o)}`);
  return o.tip;
};

describe('the full catalogue', () => {
  it('has as many moves as the list inside the game', () => {
    expect([1, 2, 3, 4, 5, 0].map((s) => LIBRARY.filter((m) => m.stars === s).length)).toEqual([8, 15, 13, 35, 30, 9]);
    expect(new Set(LIBRARY.map((m) => m.id)).size).toBe(110);
    expect(new Set(LIBRARY.map((m) => m.name)).size).toBe(110);
  });
  it('contains the whole guided path with the same stars and the same target', () => {
    const lib = new Map(buildLibrary(LIBRARY, 700).map((s) => [s.action.id, s.targetMs]));
    for (const m of buildMoves(MOVES, 700)) expect(lib.get(m.action.id), m.action.id).toBe(m.targetMs);
    for (const m of MOVES) expect(libraryById.get(m.id)?.stars, m.id).toBe(m.stars);
  });
  it('calls exactly four moves new in 27', () => {
    expect(LIBRARY.filter((m) => m.since === 27).map((m) => m.name)).toEqual(['Kneeling header', 'Ball roll spin', 'Fake turn', 'Stepover combo']);
  });
  for (const facing of ['up', 'right', 'left'] as const) it(`can be drilled in full, every way of doing each move, running ${facing}`, () => {
    for (const m of LIBRARY) for (const w of m.ways) for (let i = 0; i < (w.kind === 'stick' ? w.codes.length : 2); i++) {
      expect(read(m, performWay(w, facing, i), facing), `${m.id} ${JSON.stringify(w)} ${i}`).toMatchObject({ ok: true });
    }
  });
  it('knows which moves share an input', () => {
    expect(twins(get('heel-flick')).map((m) => m.name)).toEqual(['Heel to heel']);
    expect(twins(get('giant-fake-shot')).map((m) => m.name)).toEqual(['Drag to drag']);
    expect(twins(get('ball-hop'))).toEqual([]);
  });
  it('never takes a move with a different input for the one asked', () => {
    // These really do begin with, or contain, the one asked for: a flick or a roll starts a longer move, a fake shot with a direction is still a fake shot.
    const inside = (did: LibraryMove, want: LibraryMove): boolean => did.ways.some((d) => want.ways.some((w) => {
      if (d.kind === 'stick' && w.kind === 'stick') return [...d.mods].sort().join() === [...w.mods].sort().join() && d.codes.some((c) => w.codes.some((x) => c.startsWith(`${x},`)));
      // Drag back sombrero is a drag back with R3 on top.
      if (d.kind === 'click' && d.pull && w.kind === 'stick') return w.codes.includes('lD') && w.mods.join() === d.mods.join();
      if (d.kind === 'fake' && w.kind === 'fake') return d.mods.join() === w.mods.join() && (w.aim === null || w.aim === 'any');
      return false;
    }));
    // L1 + R1 held is the whole of First time spin, and everything else with L1 + R1 passes through it.
    const holds = (m: LibraryMove): boolean => m.ways.some((w) => 'mods' in w && w.mods.includes('l1') && w.mods.includes('r1'));
    for (const want of LIBRARY) for (const did of LIBRARY) {
      const way = did.ways[0];
      if (!way || want === did || twins(want).includes(did) || inside(did, want) || (want.id === 'sk-first-time-spin' && holds(did))) continue;
      expect(read(want, performWay(way))?.ok, `${did.id} for ${want.id}`).not.toBe(true);
    }
  });
});

describe('reading the library', () => {
  const fake = (mods: Button[], second: Segment, gap = 40): Segment[] => [{ ms: 40, down: mods }, { ms: 60, down: [...mods, 'square'] }, { ms: gap, down: mods }, second, { ms: 60 }];
  it('explains a bad fake', () => {
    expect(tip('giant-fake-shot', fake([], { ms: 60, down: ['cross'] }))).toBe('Hold L2 first.');
    expect(tip('scoop-turn', fake(['l2'], { ms: 60, down: ['l2', 'cross'], left: { x: 1, y: 0 } }))).toBe('Let go of L2.');
    expect(tip('giant-fake-shot', [{ ms: 60, down: ['l2', 'cross'] }].flatMap((s) => [{ ms: 40, down: ['l2'] as Button[] }, s as Segment]))).toBe('Square or Circle first, then Cross.');
    expect(tip('giant-fake-shot', fake(['l2'], { ms: 60, down: ['l2', 'cross'] }, 800))).toBe('Press Cross straight after, before the kick comes.');
    expect(tip('heel-chop-left', fake(['l2'], { ms: 400, down: ['l2', 'cross'], left: { x: 1, y: 0 } }))).toBe('Push the left stick left as you press Cross.');
  });
  it('does not mind sprinting, unless the move uses R2', () => {
    expect(read(get('heel-chop-left'), fake(['l2', 'r2'], { ms: 60, down: ['l2', 'r2', 'cross'], left: { x: -1, y: 0 } }))).toMatchObject({ ok: true });
    expect(tip('fake-pass', fake([], { ms: 60, down: ['cross'] }))).toBe('Hold R2 first.');
    expect(tip('scoop-turn', fake(['r2'], { ms: 60, down: ['r2', 'cross'], left: { x: 1, y: 0 } }))).toBe('Let go of R2. That makes it a fake pass.');
    expect(tip('kneeling-header', performMove({ code: 'U', mods: ['l2'] }))).toBe('Hold R2 before you move the stick.');
  });
  it('explains clicks and shoulder buttons', () => {
    expect(tip('ball-hop', [{ ms: 40 }, { ms: 60, down: ['r3'] }])).toBe('Hold L1 first.');
    expect(tip('chest-flick', [{ ms: 40, down: ['l2'] }, { ms: 60, down: ['l2', 'r3'] }, { ms: 700, down: ['l2'] }])).toBe('Press R3 twice, quickly.');
    expect(tip('drag-back-sombrero', [{ ms: 40, down: ['l1', 'r1'] }, { ms: 60, down: ['l1', 'r1', 'r3'] }])).toBe('Hold the left stick back, then press R3.');
    expect(tip('ball-juggle', [{ ms: 40 }, { ms: 60, down: ['r1'] }])).toBe('Hold L2 first.');
    expect(tip('ball-juggle', [{ ms: 40, down: ['l2'] }, { ms: 400, down: ['l2', 'r1'] }])).toBe('Only tap R1.');
    expect(tip('first-time-spin', [{ ms: 40, down: ['l1'] }, { ms: 60, down: ['l1', 'r1'] }])).toBe('Keep both held until the ball comes.');
    expect(tip('first-time-spin', [{ ms: 40 }, { ms: 60, down: ['l1'] }])).toBe('You need L1 and R1 together.');
  });
  it('takes a full circle from any starting point, either way round', () => {
    for (const cw of [true, false]) expect(read(get('around-the-world'), rotateStick(400, cw).map((s) => ({ ...s, down: ['l2'] as Button[] })))).toMatchObject({ ok: true });
    // Starting between two sides
    const skew: Segment[] = Array.from({ length: 25 }, (_, i) => ({ ms: 16, down: ['l2'], right: { x: Math.cos((i / 24) * 2 * Math.PI + 0.8), y: Math.sin((i / 24) * 2 * Math.PI + 0.8) } }));
    expect(read(get('around-the-world'), skew)).toMatchObject({ ok: true });
    expect(tip('around-the-world', performMove({ code: 'RDL', mods: ['l2'] }))).toBe('Go all the way round the edge.');
  });
  it('explains the closest side when either will do', () => {
    expect(tip('stutter-feint', performMove({ code: 'R', mods: ['l2'] }))).toBe('You stopped halfway.');
    expect(tip('drag-to-chop', performMove({ code: 'RDL', mods: [] }))).toBe('Hold L2 before you move the stick.');
  });
  it('wants a fresh push for the juggling flick', () => {
    const up = { x: 0, y: -1 };
    expect(read(get('juggle-flick-up'), [{ ms: 900, left: up }])?.ok).not.toBe(true);
    expect(tip('juggle-flick-up', [{ ms: 40 }, { ms: 100, left: up }])).toBe('Too short. Keep the stick there.');
  });
});
