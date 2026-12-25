import type { Mod } from '../contracts/input';

export type MoveMod = Mod | 'l2' | 'r2';
export type Tier = 'essential' | 'spicy';
export type Facing = 'up' | 'right' | 'left';
/**
 * `code` is what the sticks do, seen from behind the player (U is the way they face), comma between separate trips from the centre:
 * U = flick, U_ = hold, URD = sweep round the edge without letting go, O = full circle, lD = left stick.
 */
export interface Move { id: string; name: string; tier: Tier; stars: number; mods: MoveMod[]; code: string; when: string }

const move = (tier: Tier) => (id: string, name: string, stars: number, code: string, when: string, ...mods: MoveMod[]): Move => ({ id: `sk-${id}`, name, tier, stars, mods, code, when });
const need = move('essential');
const show = move('spicy');

/**
 * The guided path. FC 27, Classic, checked on 25 Dec 2026 against photos of the game's own skill moves list; see library.ts.
 * Easiest first: new moves open in this order.
 */
export const MOVES: readonly Move[] = [
  need('ball-roll-left', 'Ball roll left', 2, 'L_', 'Shift the ball to open a passing or shooting lane.'),
  need('ball-roll-right', 'Ball roll right', 2, 'R_', 'Shift the ball to open a passing or shooting lane.'),
  // EA names a feint after the side you leave on, so the stick goes the other way.
  need('body-feint-left', 'Body feint left', 2, 'R', 'One on one. Sell the right, leave on the left.'),
  need('body-feint-right', 'Body feint right', 2, 'L', 'One on one. Sell the left, leave on the right.'),
  need('drag-back', 'Drag back', 2, 'lD', 'Run into a wall of defenders? Pull it back and pass.', 'l1', 'r1'),
  need('stop-turn-left', 'Stop and turn left', 4, 'U,L', 'Sprinting down the line, cut across a defender who is chasing.'),
  need('stop-turn-right', 'Stop and turn right', 4, 'U,R', 'Sprinting down the line, cut across a defender who is chasing.'),
  need('heel-flick', 'Heel flick', 3, 'U,D', 'Space ahead and a defender beside you. Burst past.'),
  need('roulette-left', 'Roulette left', 3, 'DRUL', 'Spin away just before the tackle comes in.'),
  need('roulette-right', 'Roulette right', 3, 'DLUR', 'Spin away just before the tackle comes in.'),
  // Named after the roll, not the cut.
  need('cut-left', 'Ball roll cut left', 4, 'L_,lR', 'They follow the roll to the left. You go right.'),
  need('cut-right', 'Ball roll cut right', 4, 'R_,lL', 'They follow the roll to the right. You go left.'),

  show('stepover-left', 'Stepover left', 2, 'UL', 'Looks great, fools fewer people. Use it when they are standing off.'),
  show('stepover-right', 'Stepover right', 2, 'UR', 'Looks great, fools fewer people. Use it when they are standing off.'),
  show('lane-change-left', 'Lane change left', 4, 'L_', 'Slide past one defender with room beside you.', 'l1'),
  show('lane-change-right', 'Lane change right', 4, 'R_', 'Slide past one defender with room beside you.', 'l1'),
  show('three-touch-left', 'Three touch roulette left', 4, 'D,L', 'Drag it away from a lunge, then go.', 'l2'),
  show('three-touch-right', 'Three touch roulette right', 4, 'D,R', 'Drag it away from a lunge, then go.', 'l2'),
  show('elastico', 'Elastico', 5, 'RDL', 'With 3 or 4 stars the same sweep gives Fake right and go left.'),
  show('reverse-elastico', 'Reverse elastico', 5, 'LDR', 'With 3 or 4 stars the same sweep gives Fake left and go right.'),
  show('simple-rainbow', 'Simple rainbow', 4, 'D,U', 'Pure disrespect. Only when you are already winning.'),
  show('hocus-pocus', 'Hocus pocus', 5, 'DLDR', 'Pure disrespect. Only when you are already winning.'),
];
export const moveById = new Map(MOVES.map((m) => [m.id, m]));
