import { moveById } from './moves';
import type { MoveMod } from './moves';

/** Where the left stick goes: a corner, any way, or back the way you came. */
export type Aim = 'U' | 'R' | 'D' | 'L' | 'UL' | 'UR' | 'any' | 'back';
/** One way to do a move. `codes` are alternatives in the language of moves.ts. */
export type Way =
  | { kind: 'stick'; codes: string[]; mods: MoveMod[] }
  /** Square or Circle, then Cross: a fake shot. */
  | { kind: 'fake'; mods: MoveMod[]; aim: Aim | null }
  /** Press the right stick in. */
  | { kind: 'click'; mods: MoveMod[]; times: 1 | 2; pull: boolean }
  /** Shoulder buttons only: hold the first, and tap or hold the second. */
  | { kind: 'shoulders'; hold: MoveMod; then: MoveMod; tap: boolean }
  /** Hold the left stick forward. */
  | { kind: 'push' };

export interface LibraryMove {
  id: string; name: string;
  /** 0 is a juggling trick. */
  stars: 0 | 1 | 2 | 3 | 4 | 5;
  ways: Way[];
  /** When the game listens for it, from its own list, plus our note for guided moves. */
  when: string;
  /** 27: every source calls it new. 'late': not on FC 26's launch list, but guides disagree on whether FC 27 or an FC 26 update brought it. */
  since: 27 | 'late' | null;
  /** Something the sources do not settle. Shown as "unconfirmed". */
  doubt: string | null;
  /** Guides that say something else than the game's own list. */
  differs: string | null;
}
type Extra = Partial<Pick<LibraryMove, 'when' | 'since' | 'doubt' | 'differs'>>;
type Stars = LibraryMove['stars'];

const at = (stars: Stars) => {
  const make = (id: string, name: string, ways: Way[], x: Extra = {}): LibraryMove => ({ id: `sk-${id}`, name, stars, ways, when: x.when ?? '', since: x.since ?? null, doubt: x.doubt ?? null, differs: x.differs ?? null });
  return {
    make,
    /** `code` may hold alternatives split by |, and `mods` is written "l2 r1". */
    stick: (id: string, name: string, code: string, mods = '', x: Extra = {}): LibraryMove => make(id, name, [stick(code, mods)], x),
    fake: (id: string, name: string, mods: string, aim: Aim | null, x: Extra = {}): LibraryMove => make(id, name, [fake(mods, aim)], x),
    /** A move from the guided path, so its progress is shared. */
    guided: (id: string, x: Extra = {}): LibraryMove => {
      const m = moveById.get(`sk-${id}`);
      if (!m) throw new Error(`No guided move ${id}`);
      return make(id, m.name, [{ kind: 'stick', codes: [m.code], mods: m.mods }], { when: m.when, ...x });
    },
  };
};
const mods = (s: string): MoveMod[] => s.split(' ').filter((x): x is MoveMod => x !== '');
const stick = (code: string, m = ''): Way => ({ kind: 'stick', codes: code.split('|'), mods: mods(m) });
const fake = (m: string, aim: Aim | null): Way => ({ kind: 'fake', mods: mods(m), aim });
const ANY = 'U|R|D|L';
export const STILL = 'Standing still.';
const RUNNING = 'While running.';
const JOGGING = 'While jogging.';
const late = { since: 'late' } as const;

const one = at(1); const two = at(2); const three = at(3); const four = at(4); const five = at(5); const air = at(0);

/**
 * Every move on FC 27's own skill moves list, in its order, on Classic controls.
 * Read on 25 Dec 2026 from pcgames.de's launch photos of the menu (Xbox buttons, German names) and translated; English names follow the fan guides.
 * Compared with fifplay.com, keymap.io, fifauteam.com and realsport101.com. Where a guide differs, the game wins.
 */
export const LIBRARY: readonly LibraryMove[] = [
  one.stick('directional-nutmeg', 'Directional nutmeg', ANY, 'l1 r1', { when: 'Aim the stick where the ball should go.' }),
  one.make('ball-juggle', 'Ball juggle', [{ kind: 'shoulders', hold: 'l2', then: 'r1', tap: true }], { when: STILL }),
  one.fake('open-fake-left', 'Open up fake shot left', 'l1', 'UL'),
  one.fake('open-fake-right', 'Open up fake shot right', 'l1', 'UR'),
  one.make('flick-up-volley', 'Flick up for volley', [{ kind: 'click', mods: [], times: 1, pull: false }]),
  one.stick('first-time-feint-turn', 'First time feint turn', 'lD', 'l1 r1', { when: 'As the pass reaches you.' }),
  one.fake('giant-fake-shot', 'Giant fake shot', 'l2', null, { when: STILL, ...late }),
  one.stick('kneeling-header', 'Kneeling header', 'U', 'l2 r2', { when: 'Only with the Trickster PlayStyle.', since: 27, differs: 'Most guides say L2 + R1.' }),

  two.stick('feint-forward-turn', 'Feint forward and turn', 'D,D'),
  two.guided('body-feint-right', { differs: 'Two guides have left and right swapped.' }),
  two.guided('body-feint-left', { differs: 'Two guides have left and right swapped.' }),
  two.guided('stepover-right'), two.guided('stepover-left'),
  two.stick('reverse-stepover-right', 'Reverse stepover right', 'RU'),
  two.stick('reverse-stepover-left', 'Reverse stepover left', 'LU'),
  two.guided('ball-roll-left'), two.guided('ball-roll-right'), two.guided('drag-back'),
  two.stick('big-feint-left', 'Big feint left', 'L', 'l2', late),
  two.stick('big-feint-right', 'Big feint right', 'R', 'l2', late),
  two.stick('stop-and-go', 'Stop and go', 'D,U', 'l2', late),
  two.make('drag-to-drag', 'Drag to drag', [fake('l2', null), stick('D_', 'l2')], { ...late, differs: 'Guides ask for the fake shot and then the stick. The game says one or the other.' }),
  two.stick('quick-ball-rolls', 'Quick ball rolls', 'D_', '', { differs: 'One guide says 4 stars, as it was in FC 26.' }),

  three.fake('foot-to-foot', 'Foot to foot', 'l2', 'U', late),
  three.guided('heel-flick'),
  three.guided('roulette-right', { differs: 'One guide stops the sweep at the top.' }),
  three.guided('roulette-left', { differs: 'One guide stops the sweep at the top.' }),
  three.stick('fake-left-go-right', 'Fake left and go right', 'LDR'),
  three.stick('fake-right-go-left', 'Fake right and go left', 'RDL'),
  three.fake('heel-chop-left', 'Heel chop left', 'l2', 'L', { when: RUNNING }),
  three.fake('heel-chop-right', 'Heel chop right', 'l2', 'R', { when: RUNNING }),
  three.stick('lateral-heel', 'Lateral heel to heel', 'L,R|R,L', 'l1', late),
  three.stick('feint-left-exit-right', 'Feint left and exit right', 'LDR'),
  three.stick('feint-right-exit-left', 'Feint right and exit left', 'RDL'),
  three.stick('stutter-feint', 'Stutter feint', 'L,R|R,L', 'l2'),
  three.stick('explosive-stepover', 'Explosive stepover', 'UL|UR', 'l1', late),

  four.make('ball-hop', 'Ball hop', [{ kind: 'click', mods: ['l1'], times: 1, pull: false }], { when: STILL }),
  four.stick('ball-roll-drag', 'Ball roll drag', 'U,L|U,R', 'l1'),
  four.stick('drag-back-turn', 'Drag back turn', 'D_', 'l2'),
  four.stick('flair-nutmegs', 'Flair nutmegs', ANY, 'l1 r1', { when: 'Aim the stick where the ball should go.', differs: 'Two guides say L2 + R1.' }),
  four.stick('heel-to-heel', 'Heel to heel', 'U,D'),
  four.stick('drag-turn', 'Drag turn', 'D,L|D,R', '', { ...late, differs: 'Two guides start forward instead of back.' }),
  four.guided('simple-rainbow', { differs: 'Two guides add a second flick forward.' }),
  four.stick('spin-left', 'Spin left', 'DRUL', 'l2 r1', { differs: 'Guides give R1 alone, or a shorter sweep.' }),
  four.stick('spin-right', 'Spin right', 'DLUR', 'l2 r1', { differs: 'Guides give R1 alone, or a shorter sweep.' }),
  four.guided('stop-turn-left', { differs: 'One guide says standing, not running.' }), four.guided('stop-turn-right', { differs: 'One guide says standing, not running.' }),
  four.guided('cut-left', { differs: 'Guides disagree on which one is called left.' }),
  four.guided('cut-right', { differs: 'Guides disagree on which one is called left.' }),
  four.fake('fake-pass', 'Fake pass', 'r2', null, { when: STILL }),
  four.fake('fake-pass-left', 'Fake pass exit left', 'r2', 'UL', { when: STILL }),
  four.fake('fake-pass-right', 'Fake pass exit right', 'r2', 'UR', { when: STILL }),
  four.fake('scoop-turn', 'Standing scoop turn', '', 'any', { when: STILL, ...late }),
  four.guided('lane-change-left'), four.guided('lane-change-right'),
  four.stick('flair-roulette', 'Flair roulette', 'DLU|DRU', 'l1', late),
  four.stick('four-touch', 'Four touch skill', 'D,D', 'l2', late),
  four.stick('skilled-bridge', 'Skilled bridge', 'U,D', 'l2', late),
  four.stick('drag-to-chop', 'Drag to chop', 'RDL|LDR', 'l2', late),
  four.make('first-time-spin', 'First time spin', [{ kind: 'shoulders', hold: 'l1', then: 'r1', tap: false }], { when: 'As the pass reaches you.', ...late, differs: 'Two guides say 5 stars.' }),
  four.guided('three-touch-left'), four.guided('three-touch-right'),
  four.stick('drag-back-spin-left', 'Drag back spin left', 'D,L'),
  four.stick('drag-back-spin-right', 'Drag back spin right', 'D,R'),
  four.stick('drag-to-heel', 'Drag to heel', 'D,L|D,R', 'l1'),
  four.stick('heel-to-ball-roll', 'Heel to ball roll', 'U,D', 'l1'),
  four.stick('ball-roll-cut-180', 'Ball roll cut', 'D,D', 'l1'),
  four.stick('stepover-ball-left', 'Stepover ball left', 'U,L', 'l1', late),
  four.stick('stepover-ball-right', 'Stepover ball right', 'U,R', 'l1', late),
  four.stick('ball-roll-spin', 'Ball roll spin', 'L_,U|R_,U', '', { since: 27, differs: 'Two guides add L1.' }),
  four.fake('fake-turn', 'Fake turn', '', 'back', { when: JOGGING, since: 27, differs: 'Two guides leave out the second button, and one says 3 stars.' }),

  five.guided('elastico'), five.guided('reverse-elastico'),
  five.stick('elastico-variation', 'Elastico variation', 'RDL|LDR', 'l2', late),
  five.stick('advanced-rainbow', 'Advanced rainbow', 'D,U_,U'),
  five.guided('hocus-pocus'),
  five.stick('triple-elastico', 'Triple elastico', 'DRDL'),
  five.stick('roll-flick-left', 'Ball roll and flick left', 'L_,U', '', { when: RUNNING, differs: 'Two guides have left and right swapped.' }),
  five.stick('roll-flick-right', 'Ball roll and flick right', 'R_,U', '', { when: RUNNING, differs: 'Two guides have left and right swapped.' }),
  five.stick('heel-flick-turn', 'Heel flick turn', 'U,D', 'l2 r1'),
  five.stick('sombrero-flick', 'Sombrero flick', 'U,U,D', '', { when: STILL }),
  five.stick('turn-spin-left', 'Turn and spin left', 'U,L'),
  five.stick('turn-spin-right', 'Turn and spin right', 'U,R'),
  five.stick('roll-fake-left', 'Ball roll fake left', 'L_,R_', '', { when: STILL }),
  five.stick('roll-fake-right', 'Ball roll fake right', 'R_,L_', '', { when: STILL }),
  five.stick('roll-fake-turn', 'Ball roll fake turn', 'U,L|U,R', 'l2'),
  five.stick('roll-fake', 'Ball roll fake', 'L_,R_|R_,L_', '', { when: STILL }),
  five.fake('rabona-fake', 'Rabona fake', 'l2', 'D', { when: JOGGING }),
  five.stick('elastico-chop-left', 'Elastico chop left', 'RDL', 'l2 r1'),
  five.stick('elastico-chop-right', 'Elastico chop right', 'LDR', 'l2 r1'),
  five.stick('alternate-elastico-chop', 'Alternate elastico chop', 'D,L|D,R', 'l2 r1', late),
  five.stick('spin-flick', 'Spin flick', 'U,R', 'l2 r1'),
  five.stick('flick-over', 'Flick over', 'U_'),
  five.stick('tornado-spin', 'Tornado spin', 'U,L', 'l2 r1'),
  five.stick('heel-fake', 'Heel fake', 'L,R|R,L', 'l2'),
  five.stick('flair-rainbow', 'Flair rainbow', 'D,U', 'l1'),
  five.stick('drag-stepover-left', 'Drag stepover left', 'RDL', 'l1', late),
  five.stick('drag-stepover-right', 'Drag stepover right', 'LDR', 'l1', late),
  five.stick('stepover-combo', 'Stepover combo', 'U', 'l2', { when: JOGGING, since: 27, doubt: 'The game says stick forward plus a direction, but not which stick, and guides disagree. DOJO checks the flick only.' }),
  five.make('drag-back-sombrero', 'Drag back sombrero', [{ kind: 'click', mods: ['l1', 'r1'], times: 1, pull: true }], { ...late, differs: 'Two guides say L2 + R1 and the right stick.' }),
  five.fake('running-fake-drag', 'Running fake drag', 'l2', 'U', { when: RUNNING, ...late }),

  air.stick('juggle-sombrero-back', 'Sombrero flick backwards', 'lD', 'l2 r1'),
  air.stick('juggle-sombrero-left', 'Sombrero flick left', 'lL', 'l2 r1'),
  air.stick('juggle-sombrero-right', 'Sombrero flick right', 'lR', 'l2 r1'),
  air.stick('around-the-world', 'Around the world', 'O', 'l2'),
  air.stick('air-elastico', 'In-air elastico', 'R,L', 'l2'),
  air.stick('reverse-air-elastico', 'Reverse in-air elastico', 'L,R', 'l2'),
  air.make('juggle-flick-up', 'Flick up', [{ kind: 'push' }], { differs: 'One guide adds L2.' }),
  air.make('chest-flick', 'Chest flick', [{ kind: 'click', mods: ['l2'], times: 2, pull: false }]),
  air.stick('double-around-the-world', 'T. around the world', 'O,U', 'l2'),
];
export const libraryById = new Map(LIBRARY.map((m) => [m.id, m]));

const signs = (m: LibraryMove): string[] => m.ways.flatMap((w) => (w.kind === 'stick' ? w.codes.map((c) => `${[...w.mods].sort().join('+')} ${c}`) : [JSON.stringify(w)]));
/** Other moves with exactly the same input. The game picks one by your player's stars and what they are doing. */
export function twins(m: LibraryMove): LibraryMove[] {
  const mine = new Set(signs(m));
  return LIBRARY.filter((x) => x !== m && signs(x).some((s) => mine.has(s)));
}
