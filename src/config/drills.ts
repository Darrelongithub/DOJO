import { drillSchema } from '../contracts/drill';
import type { Drill, DrillInput } from '../contracts/drill';
import { MOVES } from './moves';

type P = DrillInput['scenario']['players'][number];
type B = P['behaviour'];
const us = (x: number, y: number, behaviour: B, from = 1): P => ({ team: 'home', pos: { x, y }, behaviour, from });
const them = (x: number, y: number, behaviour: B, from = 1): P => ({ team: 'away', pos: { x, y }, behaviour, from });
const keeper = them(51.5, 0, 'keeper');
const ours = us(-51.5, 0, 'keeper');

type Short = Pick<DrillInput, 'id' | 'title' | 'area' | 'brief' | 'actionIds' | 'win'> & Partial<Omit<DrillInput, 'scenario' | 'v'>>;
/** Validated like anything from outside, so the built-in drills and the AI's obey the same rules. */
const drill = (d: Short, ball: [number, number], players: P[], gates: [number, number][] = []): Drill => drillSchema.parse({
  v: 1, prerequisites: [], strict: false, difficulty: 1, reps: 10, timeLimitS: 10, count: 1, start: 'open', side: 'home', ...d,
  scenario: { ball: { x: ball[0], y: ball[1] }, players, gates: gates.map(([x, y]) => ({ x, y })) },
});

/** You always attack to the right. Positions are nudged and mirrored every rep, so learn the picture, not the spot. */
export const DRILLS: readonly Drill[] = [
  drill({ id: 'touch-gates', title: 'Ball control gates', area: 'first-touch', brief: 'Take the ball through every gate. Let go of sprint before you turn.', actionIds: ['sprint', 'controlled-sprint'], win: 'reach', timeLimitS: 16 },
    [10, 0], [us(9.4, 0, 'user')], [[20, 7], [28, -5], [37, 6], [30, 14]]),
  drill({ id: 'touch-turn', title: 'Receive and turn', area: 'first-touch', brief: 'The pass is coming with a man on your back. First touch away from him, then go.', actionIds: ['controlled-sprint', 'sprint', 'shield'], win: 'beat', timeLimitS: 9 },
    [6, 0], [us(5.4, 0, 'static'), us(20, 1, 'user'), them(24, 0, 'press')]),
  drill({ id: 'touch-shield', title: 'Hold it up', area: 'first-touch', brief: 'Keep the ball until the clock runs out. Hold L2 and keep your body between him and it.', actionIds: ['shield'], win: 'keep', timeLimitS: 6 },
    [20, 0], [us(19.4, 0, 'user'), them(26, 2, 'press'), them(24, -7, 'press', 6)]),

  drill({ id: 'pass-rondo', title: 'Keep ball', area: 'passing', brief: 'Six passes in a row. Look before it arrives, pass before they do.', actionIds: ['ground-pass'], win: 'passes', count: 6, timeLimitS: 24 },
    [12, 0], [us(11.4, 0, 'user'), us(20, -9, 'static'), us(20, 9, 'static'), us(29, 0, 'static'), us(20, 1.5, 'static'), them(17, 4, 'press'), them(24, -4, 'press', 4), them(22, 5, 'press', 8)]),
  drill({ id: 'pass-through', title: 'Through ball', area: 'passing', brief: 'Wait for the runner to come off his man, then put it in front of him.', actionIds: ['through-pass', 'driven-through', 'lobbed-through', 'dinked-through', 'precision-pass'], strict: true, win: 'passes', prerequisites: ['pass-rondo'] },
    [14, 0], [us(13.4, 0, 'user'), us(31, -6, 'run'), us(31, 8, 'run'), them(26, -2, 'mark'), them(25, 5, 'mark', 3), them(20, 0, 'press', 5)]),
  drill({ id: 'pass-one-two', title: 'One-two', area: 'passing', brief: 'Pass and go, then give it back into his run. Two passes, both with L1.', actionIds: ['pass-and-go', 'pass-and-follow'], strict: true, win: 'passes', count: 2, prerequisites: ['pass-rondo'] },
    [12, 0], [us(11.4, 0, 'user'), us(21, -7, 'static'), them(20, 0, 'press'), them(28, -4, 'mark', 4)]),
  drill({ id: 'pass-switch', title: 'Switch the play', area: 'passing', brief: 'They are all on this side. Lob it to the free man on the other.', actionIds: ['lob-pass', 'high-lob', 'driven-lob', 'lobbed-through'], strict: true, win: 'passes', prerequisites: ['pass-rondo'] },
    [14, -16], [us(13.4, -16, 'user'), us(20, 14, 'static'), us(22, -9, 'static'), them(20, -13, 'press'), them(18, -3, 'mark'), them(22, 4, 'mark', 4)]),

  drill({ id: 'drib-one', title: 'Take him on', area: 'dribbling', brief: 'One defender. Slow him down, change direction, then sprint past.', actionIds: ['sprint', 'strafe-dribble'], win: 'beat' },
    [16, 0], [us(15.4, 0, 'user'), them(24, 0, 'press'), them(30, -4, 'press', 7)]),
  drill({ id: 'drib-skill', title: 'Beat him with a skill', area: 'dribbling', brief: 'Two to three steps away, not on top of him. Any skill or fake, then go.', actionIds: ['fake-shot', 'fake-pass', ...MOVES.slice(0, 12).map((m) => m.id)], strict: true, win: 'beat', prerequisites: ['drib-one'] },
    [16, 0], [us(15.4, 0, 'user'), them(24, 0, 'press'), them(32, 3, 'press', 6)]),
  drill({ id: 'drib-tight', title: 'Tight space', area: 'dribbling', brief: 'Stay on the ball with men around you. Small touches, no sprint.', actionIds: ['strafe-dribble', 'shield', 'controlled-sprint'], win: 'keep', timeLimitS: 7 },
    [20, 0], [us(19.4, 0, 'user'), them(28, 5, 'press'), them(27, -6, 'press', 3), them(12, 6, 'press', 7)]),

  drill({ id: 'fin-box', title: 'Edge of the box', area: 'finishing', brief: 'One touch to set it, then hit a corner. About half power.', actionIds: ['shot', 'low-driven-shot', 'finesse-shot'], win: 'goal', timeLimitS: 6 },
    [35, 4], [us(34.4, 4, 'user'), keeper, them(43, 1, 'press', 5)]),
  drill({ id: 'fin-1v1', title: 'One on one', area: 'finishing', brief: 'Clean through with someone chasing. Pick your finish early.', actionIds: ['shot', 'low-driven-shot', 'chip-shot', 'finesse-shot'], win: 'goal', timeLimitS: 8 },
    [24, -3], [us(23.4, -3, 'user'), keeper, them(17, -6, 'press'), them(18, 4, 'press', 5)]),
  drill({ id: 'fin-finesse', title: 'Finesse to the far post', area: 'finishing', brief: 'Cut in from the side and bend it round him. Only R1 + Circle counts.', actionIds: ['finesse-shot'], strict: true, win: 'goal', timeLimitS: 7, prerequisites: ['fin-box'] },
    [36, 13], [us(35.4, 13, 'user'), keeper, them(43, 7, 'press', 4)]),
  drill({ id: 'fin-first', title: 'First time', area: 'finishing', brief: 'The pass is coming. Start your shot before it gets to you.', actionIds: ['shot', 'low-driven-shot', 'finesse-shot'], win: 'first-time', timeLimitS: 6, prerequisites: ['fin-box'] },
    [38, -15], [us(37.4, -15, 'static'), us(39, 3, 'user'), keeper, them(43, 6, 'press', 6)]),
  drill({ id: 'fin-long', title: 'From distance', area: 'finishing', brief: 'Bodies in the way. Find a gap and hit it hard from outside the box.', actionIds: ['power-shot', 'shot', 'finesse-shot', 'low-driven-shot'], win: 'goal', timeLimitS: 7, prerequisites: ['fin-box'] },
    [27, 0], [us(26.4, 0, 'user'), keeper, them(38, -4, 'static'), them(38, 4, 'static', 3), them(33, 0, 'press', 5)]),

  drill({ id: 'cross-head', title: 'Cross and head it', area: 'crossing', brief: 'Swing it in, then attack the ball. Press shoot while it is in the air.', actionIds: ['lob-pass', 'driven-lob', 'high-lob', 'shot'], win: 'header', timeLimitS: 9 },
    [41, -25], [us(40.4, -25, 'user'), us(43, 1, 'static'), us(41, 6, 'static'), us(45, -3, 'static'), keeper, them(43, 3.2, 'static', 4), them(45, -5, 'static', 7)]),
  drill({ id: 'cross-cutback', title: 'Cut it back', area: 'crossing', brief: 'Get to the line, roll it back, finish first time.', actionIds: ['ground-pass', 'ground-cross', 'driven-ground-pass', 'shot'], win: 'first-time', timeLimitS: 10 },
    [43, -14], [us(42.4, -14, 'user'), us(41, 1, 'static'), us(43, 6, 'static'), keeper, them(46, -5, 'press'), them(44, 3.5, 'static', 6)]),

  drill({ id: 'def-jockey', title: 'Do not dive in', area: 'defending', brief: 'Stay goal side with L2 and make him slow. Holding him up is winning.', actionIds: ['jockey', 'sprint-jockey', 'contain'], win: 'stop', timeLimitS: 7, side: 'away' },
    [-20, 0], [us(-29, 0, 'user'), ours, them(-19.4, 0, 'attack')]),
  drill({ id: 'def-tackle', title: 'Win it', area: 'defending', brief: 'Wait for the touch that is too long, then Circle. Miss and he is gone.', actionIds: ['standing-tackle', 'jockey'], win: 'win-ball', timeLimitS: 9, side: 'away', prerequisites: ['def-jockey'] },
    [-16, 3], [us(-26, 1, 'user'), ours, them(-15.4, 3, 'attack')]),
  drill({ id: 'def-switch', title: 'Right man, right time', area: 'defending', brief: 'Two of them. Switch to the closest man before you chase.', actionIds: ['switch-player', 'manual-switch', 'jockey', 'standing-tackle'], win: 'win-ball', timeLimitS: 14, side: 'away', prerequisites: ['def-tackle'] },
    [-10, -8], [us(-22, -5, 'user'), us(-24, 7, 'team'), ours, them(-9.4, -8, 'team'), them(-12, 9, 'team'), them(-14, 0, 'team', 5)]),
  drill({ id: 'def-lane', title: 'Cut the pass', area: 'defending', brief: 'Do not chase the ball. Stand where he wants to pass.', actionIds: ['jockey', 'switch-player', 'teammate-contain'], win: 'win-ball', timeLimitS: 16, side: 'away', prerequisites: ['def-jockey'] },
    [-8, 0], [us(-16, 0, 'user'), us(-22, -8, 'team'), us(-22, 8, 'team'), ours, them(-7.4, 0, 'team'), them(-13, -12, 'team'), them(-13, 12, 'team'), them(-20, 0, 'team', 6)]),
  drill({ id: 'def-two-one', title: 'Two against one', area: 'defending', brief: 'You are alone. Block the pass, delay the runner, make the keeper’s job easy.', actionIds: ['jockey', 'contain', 'keeper-rush'], win: 'stop', timeLimitS: 11, side: 'away', prerequisites: ['def-tackle'] },
    [-20, -4], [us(-31, 0, 'user'), ours, them(-19.4, -4, 'team'), them(-21, 7, 'team')]),

  drill({ id: 'keep-pens', title: 'Save penalties', area: 'keeper-penalties', brief: 'Watch his run, then right stick to dive. Going early is a guess.', actionIds: ['manual-switch'], win: 'save', timeLimitS: 6, start: 'penalty', side: 'away' },
    [-41.5, 0], [us(-52.3, 0, 'user'), them(-41, 0, 'team')]),
  drill({ id: 'keep-shots', title: 'Shot stopping', area: 'keeper-penalties', brief: 'Left stick to line up with the ball, right stick to dive.', actionIds: ['manual-switch'], win: 'save', timeLimitS: 8, side: 'away' },
    [-30, 5], [us(-51, 0, 'user'), them(-29.4, 5, 'attack')]),
  drill({ id: 'pens-take', title: 'Take penalties', area: 'keeper-penalties', brief: 'Aim with the left stick, short press. Do not change your mind.', actionIds: ['shot', 'finesse-shot', 'chip-shot', 'low-driven-shot'], win: 'goal', timeLimitS: 9, start: 'penalty' },
    [41.5, 0], [us(40.8, 0, 'user'), keeper]),

  drill({ id: 'set-corner', title: 'Attack a corner', area: 'set-pieces', brief: 'Square to lob it in, then hold R1 to slip through the crowd and press shoot.', actionIds: ['lob-pass', 'driven-lob', 'shot'], win: 'goal', timeLimitS: 14, start: 'corner', reps: 8 },
    [52.5, -34], [us(51, -33, 'user'), us(45, 0, 'team'), us(43, 4, 'team'), us(42, -4, 'team'), us(35, 0, 'team'), keeper, them(46, 1, 'team'), them(45, -3, 'team', 3), them(43, 5, 'team', 6)]),
  drill({ id: 'set-corner-def', title: 'Defend a corner', area: 'set-pieces', brief: 'Pick the man in the middle, go to the ball, clear it with Circle.', actionIds: ['standing-tackle', 'switch-player'], win: 'stop', timeLimitS: 9, start: 'corner', side: 'away', reps: 8 },
    [-52.5, 34], [us(-46, 0, 'user'), us(-45, 4, 'team'), us(-44, -4, 'team'), ours, them(-51, 33, 'team'), them(-45, 1, 'team'), them(-43, 5, 'team'), them(-43, -5, 'team', 4), them(-37, 0, 'team', 7)]),
  drill({ id: 'set-free', title: 'Shoot a free kick', area: 'set-pieces', brief: 'Bend it over the wall. Finesse, a bit over half power, aim outside the post.', actionIds: ['finesse-shot', 'shot', 'power-shot'], win: 'goal', timeLimitS: 14, start: 'free-kick', reps: 8 },
    [31, 5], [us(30.3, 5, 'user'), keeper, them(40, 3, 'static'), them(40, 4, 'static'), them(40, 2, 'static', 4)]),
  drill({ id: 'set-free-def', title: 'Defend a free kick', area: 'set-pieces', brief: 'Wide free kick. Mark the runner, first to the ball, get rid of it.', actionIds: ['standing-tackle', 'switch-player'], win: 'stop', timeLimitS: 9, start: 'free-kick', side: 'away', reps: 8 },
    [-34, 22], [us(-43, 2, 'user'), us(-44, -4, 'team'), us(-42, 7, 'team'), ours, them(-33, 22, 'team'), them(-41, 1, 'team'), them(-41, -6, 'team'), them(-40, 7, 'team', 5)]),
  drill({ id: 'set-throw', title: 'Keep a throw-in', area: 'set-pieces', brief: 'Throw to the free man and keep it. Two more passes and you are out.', actionIds: ['ground-pass', 'lob-pass'], win: 'passes', count: 3, timeLimitS: 20, start: 'throw-in' },
    [8, 34], [us(8, 33, 'user'), us(16, 28, 'team'), us(4, 26, 'team'), us(14, 18, 'team'), them(14, 25, 'team'), them(7, 23, 'team', 4)]),
  drill({ id: 'set-throw-def', title: 'Win back a throw-in', area: 'set-pieces', brief: 'Stand in front of his man, not behind. Take it as it drops.', actionIds: ['jockey', 'standing-tackle', 'switch-player'], win: 'win-ball', timeLimitS: 14, start: 'throw-in', side: 'away' },
    [-8, -34], [us(-15, -26, 'user'), us(-9, -24, 'team'), ours, them(-8, -33, 'team'), them(-14, -28, 'team'), them(-4, -26, 'team'), them(-16, -18, 'team', 5)]),
];
export const drillById = new Map(DRILLS.map((d) => [d.id, d]));
