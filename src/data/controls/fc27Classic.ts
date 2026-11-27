/**
 * FC 27 Classic preset.
 *
 * Provenance: fifplay.com/fc-27-controls (184 listed actions, Classic layout, PS4/PS5) checked
 * 2026-11-27, cross-checked for skill moves against realsport101 and dotesports. Button names and
 * combinations are facts from that page; the structure, ids and purpose lines are ours.
 *
 * If your game is a different version or preset, YOUR in-game list wins: this file is data, and the
 * settings screen lets an action be rebound or disabled without a rebuild.
 *
 * Contested entries carry `contested` and are shown with a caveat in the controls sheet.
 */

import type { ControlAction, ControlPreset } from '../../core/contracts/index.ts';

const A = (
  id: string,
  name: string,
  situation: ControlAction['situation'],
  area: number,
  buttons: ControlAction['steps'][number]['chord']['buttons'],
  purpose: string,
  extra: Partial<ControlAction> = {},
): ControlAction => ({
  id,
  name,
  situation,
  area,
  steps: [{ chord: { buttons } }],
  purpose,
  source: 'fifplay FC 27 Classic',
  ...extra,
});

const SEQ = (
  id: string,
  name: string,
  situation: ControlAction['situation'],
  area: number,
  steps: ControlAction['steps'],
  purpose: string,
  extra: Partial<ControlAction> = {},
): ControlAction => ({
  id,
  name,
  situation,
  area,
  steps,
  purpose,
  source: 'fifplay FC 27 Classic',
  ...extra,
});

export const ACTIONS: ControlAction[] = [
  // ---------------- movement
  A('sprint', 'Sprint', 'movement', 2, ['r2'], 'Push the ball further and run faster; turns wider.'),
  A('controlledSprint', 'Controlled sprint', 'movement', 2, ['r1'], 'Faster than a jog, ball stays close.'),
  A('shield', 'Shield / Jockey', 'movement', 2, ['l2'], 'Put your body between ball and defender; also jockey when defending.'),
  A('strafe', 'Strafe dribble', 'movement', 4, ['l1'], 'Move sideways while keeping your body square to goal.'),
  A('stopBall', 'Stop ball', 'movement', 2, ['r2'], 'Standing still with no direction on R2.'),
  A('stopAndFace', 'Stop and face goal', 'movement', 2, ['l1'], 'No stick direction, L1: square up to goal.'),
  A('sprintJockey', 'Sprint jockey', 'defending', 7, ['l2', 'r2'], 'Jockey at speed. Use when the attacker is running at you from far.'),

  // ---------------- simple attacking
  A('groundPass', 'Ground pass', 'attacking', 3, ['cross'], 'Short, along the floor. The pass you will use most.'),
  A('lobPass', 'Lob pass / cross / header', 'attacking', 6, ['square'], 'Lofted ball into a channel or the box.'),
  A('throughPass', 'Through pass', 'attacking', 3, ['triangle'], 'Into the space behind the defence.'),
  A('shoot', 'Shoot', 'attacking', 5, ['circle'], 'Standard strike. Power from hold length.'),
  SEQ(
    'lowDrivenShot',
    'Low driven shot',
    'attacking',
    5,
    [{ chord: { buttons: ['circle'] } }, { chord: { buttons: ['circle'] }, withinMs: 420 }],
    'Circle, then Circle again after power-up. Flat and fast.',
  ),
  A('chipShot', 'Chip shot', 'attacking', 5, ['l1', 'circle'], 'Over a rushing keeper. Small hold, high lift.'),
  A('finesseShot', 'Finesse shot', 'attacking', 5, ['r1', 'circle'], 'Bends into the far corner. The highest-value shot to master.'),
  SEQ(
    'lowDrivenFinesse',
    'Low driven finesse',
    'attacking',
    5,
    [{ chord: { buttons: ['r1', 'circle'] } }, { chord: { buttons: ['circle'] }, withinMs: 420 }],
    'Finesse then Circle after power-up.',
  ),
  A('powerShot', 'Power shot', 'attacking', 5, ['l1', 'r1', 'circle'], 'Long range, slow wind-up, very fast. Do not use under pressure.'),
  SEQ(
    'lowDrivenPower',
    'Low driven power shot',
    'attacking',
    5,
    [{ chord: { buttons: ['l1', 'r1', 'circle'] } }, { chord: { buttons: ['circle'] }, withinMs: 420 }],
    'Power shot then Circle after power-up.',
  ),

  // ---------------- advanced attacking
  A('drivenGroundPass', 'Driven ground pass', 'advanced', 3, ['r1', 'cross'], 'Firmer and flatter than a ground pass. Beat the press.'),
  A('precisionGroundPass', 'Precision ground pass', 'advanced', 3, ['r1', 'triangle'], 'Manual weight and direction; no assist.'),
  A('precisionLob', 'Precision lob pass', 'advanced', 6, ['r1', 'square'], 'Manual-height lofted pass.'),
  A('passAndGo', 'Pass and go', 'advanced', 3, ['l1', 'cross'], 'Pass and immediately sprint into space.'),
  A('passAndFollow', 'Pass and follow', 'advanced', 3, ['l1', 'r1', 'cross'], 'Pass and follow the ball with a supporting run.'),
  A('drivenThroughPass', 'Driven through pass', 'advanced', 3, ['l1', 'r1', 'triangle'], 'Fast through ball along the turf.'),
  A('lobbedThroughPass', 'Lobbed through pass', 'advanced', 3, ['l1', 'triangle'], 'Lofted ball over the line for a runner.'),
  SEQ(
    'dinkedThroughPass',
    'Dinked through pass',
    'advanced',
    3,
    [{ chord: { buttons: ['triangle'] } }, { chord: { buttons: ['triangle'] }, withinMs: 420 }],
    'Triangle, Triangle: soft dink over the last defender.',
  ),
  A('lobCross', 'High lob / cross', 'advanced', 6, ['l1', 'square'], 'Slow, high ball for a tall target.'),
  SEQ(
    'groundCross',
    'Ground cross',
    'advanced',
    6,
    [{ chord: { buttons: ['square'] } }, { chord: { buttons: ['square'] }, withinMs: 420 }],
    'Drilled along the floor across the box.',
  ),
  A('drivenCross', 'Driven lob / cross', 'advanced', 6, ['l1', 'r1', 'square'], 'Flat, hard cross. Best for back-post runners.'),
  SEQ(
    'drivenGroundCross',
    'Driven ground cross',
    'advanced',
    6,
    [{ chord: { buttons: ['l1', 'r1', 'square'] } }, { chord: { buttons: ['square'] }, withinMs: 420 }],
    'Flat and along the ground.',
  ),
  A('triggerRun', 'Trigger run', 'advanced', 11, ['l1'], 'Send a teammate on a run (no direction held).'),
  A('callSupport', 'Call for support', 'advanced', 11, ['r1'], 'Bring a teammate closer.'),
  A('triggerCurvedRuns', 'Trigger curved runs', 'advanced', 11, ['l1', 'r1'], 'With a stick direction: teammates curve their runs.'),
  A('dummyPass', 'Dummy a pass', 'advanced', 3, ['r1'], 'No direction, R1 held: let the ball run past you.'),
  A('letBallRun', 'Let ball run', 'advanced', 2, ['r1'], 'Hold R1 and move away from the ball.'),
  A('flickUpVolley', 'Flick up for volley', 'advanced', 5, ['r3'], 'Right stick flick with no other input: pop it up for a volley.'),
  A('flairPass', 'Flair pass / swerve', 'advanced', 3, ['l2', 'cross'], 'Outside-of-the-foot pass with swerve.'),
  A('flairShot', 'Flair shot', 'advanced', 5, ['l2', 'circle'], 'Trivela. Bends the other way; use on the wrong foot.'),
  A('flairLob', 'Flair lob / cross', 'advanced', 6, ['l2', 'square'], 'Outside-the-foot cross.'),
  A('flairThrough', 'Flair through pass', 'advanced', 3, ['l2', 'triangle'], 'Outside-the-foot through ball.'),
  A('playerLock', 'Player lock', 'advanced', 11, ['l3', 'r3'], 'Lock onto a player and use the right stick to switch.'),
  A('hardSuperCancel', 'Hard super cancel', 'advanced', 11, ['l1', 'r1', 'l2', 'r2'], 'Abandon the current action completely.'),

  // ---------------- fake shots and passes (sequences)
  SEQ(
    'fakeShot',
    'Fake shot',
    'advanced',
    4,
    [
      { chord: { buttons: ['circle'] } },
      { chord: { buttons: ['cross'] }, withinMs: 380 },
    ],
    'Circle then Cross + direction. The most useful skill in the game for creating a yard.',
  ),
  SEQ(
    'fakePass',
    'Fake pass',
    'advanced',
    4,
    [
      { chord: { buttons: ['square'] } },
      { chord: { buttons: ['cross'] }, withinMs: 380 },
    ],
    'Square then Cross + direction.',
  ),
  SEQ(
    'fakeShotStop',
    'Fake shot to stop',
    'advanced',
    4,
    [
      { chord: { buttons: ['circle'] } },
      { chord: { buttons: ['cross'] }, withinMs: 380 },
    ],
    'Circle then Cross with no direction: stop dead, keeper commits.',
    { contested: 'Shares its chord path with Fake shot; the difference is only the stick.' },
  ),

  // ---------------- defending
  A('switchPlayer', 'Switch player', 'defending', 7, ['l1'], 'Move control to the nearest player. Do it early, not when the shot is loaded.'),
  A('iconSwitch', 'Icon switch', 'defending', 7, ['r3'], 'Precise switch by icon.'),
  A('tackle', 'Standing tackle', 'defending', 7, ['circle'], 'Timed poke. Missing it leaves you facing the wrong way.'),
  A('hardTackle', 'Hard tackle', 'defending', 7, ['r1', 'circle'], 'Stronger, slower, more likely to be beaten if mistimed.'),
  A('slideTackle', 'Slide tackle', 'defending', 7, ['square'], 'Last resort. Recovery is long.'),
  A('hardSlide', 'Hard slide tackle', 'defending', 7, ['r1', 'square'], 'Even longer recovery.'),
  A('contain', 'Contain', 'defending', 7, ['cross'], 'Hold Cross. Shadow the attacker; do not commit.'),
  A('teammateContain', 'Teammate contain', 'defending', 7, ['r1'], 'Hold R1. A second defender presses while you hold shape.'),
  A('keeperRush', 'Keeper rush', 'defending', 8, ['triangle'], 'Hold Triangle: keeper comes out.'),
  A('clearance', 'Clearance', 'defending', 7, ['circle'], 'In your own box, Circle clears.'),
  A('jockey', 'Jockey', 'defending', 7, ['l2'], 'Hold L2: stay in front, do not dive in.'),

  // ---------------- tactics
  A('quickTactics', 'Quick tactics menu', 'tactics', 11, ['dpadUp'], 'D-pad up, then a direction.'),
  SEQ('offsideTrap', 'Offside trap', 'tactics', 11, [
    { chord: { buttons: ['dpadUp'] } },
    { chord: { buttons: ['dpadUp'] }, withinMs: 700 },
  ], 'D-pad up, up. Step the line forward.'),
  SEQ('teamPress', 'Team press', 'tactics', 11, [
    { chord: { buttons: ['dpadUp'] } },
    { chord: { buttons: ['dpadLeft'] }, withinMs: 700 },
  ], 'D-pad up, left. Everyone presses at once.'),
  SEQ('extraStriker', 'Extra striker', 'tactics', 11, [
    { chord: { buttons: ['dpadUp'] } },
    { chord: { buttons: ['dpadRight'] }, withinMs: 700 },
  ], 'D-pad up, right.'),
  SEQ('getInBox', 'Get in the box', 'tactics', 11, [
    { chord: { buttons: ['dpadUp'] } },
    { chord: { buttons: ['dpadDown'] }, withinMs: 700 },
  ], 'D-pad up, down.'),
  A('tacticalFocus', 'Tactical focus', 'tactics', 11, ['dpadRight'], 'D-pad right.'),
  A('myTactics', 'My tactics', 'tactics', 11, ['dpadLeft'], 'D-pad left.'),
  A('substitution', 'Substitution', 'tactics', 11, ['dpadDown'], 'D-pad down, down.'),

  // ---------------- skill moves (star-rated, ordered later by the curriculum)
  A('ballRollRight', 'Ball roll right', 'skill', 4, [], 'Hold right stick right.', {
    optionalButtons: [],
    stars: 2,
    gesture: { kind: 'hold', dir: 'right' },
  }),
  A('ballRollLeft', 'Ball roll left', 'skill', 4, [], 'Hold right stick left.', {
    stars: 2,
    gesture: { kind: 'hold', dir: 'left' },
  }),
  A('bodyFeintRight', 'Body feint right', 'skill', 4, [], 'Flick right stick left.', {
    stars: 2,
    gesture: { kind: 'flick', dir: 'left' },
  }),
  A('bodyFeintLeft', 'Body feint left', 'skill', 4, [], 'Flick right stick right.', {
    stars: 2,
    gesture: { kind: 'flick', dir: 'right' },
  }),
  A('stepoverRight', 'Stepover right', 'skill', 4, [], 'Rotate right stick up to right.', {
    stars: 2,
    gesture: { kind: 'rotate', from: 'up', to: 'right', clockwise: true },
  }),
  A('stepoverLeft', 'Stepover left', 'skill', 4, [], 'Rotate right stick up to left.', {
    stars: 2,
    gesture: { kind: 'rotate', from: 'up', to: 'left', clockwise: false },
  }),
  A('heelFlick', 'Heel flick', 'skill', 4, [], 'Flick right stick up, then down.', {
    stars: 3,
    gesture: { kind: 'flick', dir: 'up' },
    contested: 'Listed at 3★ by two sources and 4★ by one; the input is the same.',
  }),
  A('rouletteRight', 'Roulette right', 'skill', 4, [], 'Rotate right stick down through right.', {
    stars: 3,
    gesture: { kind: 'rotate', from: 'down', to: 'right', clockwise: true },
  }),
  A('rouletteLeft', 'Roulette left', 'skill', 4, [], 'Rotate right stick down through left.', {
    stars: 3,
    gesture: { kind: 'rotate', from: 'down', to: 'left', clockwise: false },
  }),
  A('dragBack', 'Drag back', 'skill', 4, ['l1', 'r2'], 'Hold L1 + R1, then pull left stick down.', {
    stars: 2,
    gesture: { kind: 'flick', dir: 'down', stick: 'left' },
    contested: 'Some lists write this as L1 + R1; one writes L2 + R2. Both are shipped, unbound to each other.',
  }),
  A('dragBackAlt', 'Drag back (alt binding)', 'skill', 4, ['l2', 'r2'], 'Hold L2 + R2, then pull left stick down.', {
    stars: 2,
    gesture: { kind: 'flick', dir: 'down', stick: 'left' },
    contested: 'Alternative reading of the same move.',
  }),
  A('simpleRainbow', 'Simple rainbow', 'skill', 4, [], 'Flick right stick down, then up.', {
    stars: 4,
    gesture: { kind: 'flick', dir: 'down' },
  }),
  A('laneChangeLeft', 'Lane change left', 'skill', 4, ['l1'], 'Hold L1, hold right stick left.', {
    stars: 4,
    gesture: { kind: 'hold', dir: 'left' },
  }),
  A('laneChangeRight', 'Lane change right', 'skill', 4, ['l1'], 'Hold L1, hold right stick right.', {
    stars: 4,
    gesture: { kind: 'hold', dir: 'right' },
  }),
  A('dragTurn', 'Drag turn', 'skill', 4, [], 'Flick right stick down, then left or right.', {
    stars: 4,
    gesture: { kind: 'flick', dir: 'down' },
  }),
  A('firstTimeSpin', 'First time spin', 'skill', 4, ['l1', 'r1'], 'Hold L1 + R1 as the ball arrives.', {
    stars: 4,
    // Timing move, not a stick gesture: the skill is in when you press, so it is scored by the
    // drill clock rather than by the gesture tracker.
    timed: true,
  }),
  A('elastico', 'Elastico', 'skill', 4, [], 'Rotate right stick right through down to left.', {
    stars: 5,
    gesture: { kind: 'rotate', from: 'right', to: 'left', clockwise: false },
  }),
  A('reverseElastico', 'Reverse elastico', 'skill', 4, [], 'Rotate right stick left through down to right.', {
    stars: 5,
    gesture: { kind: 'rotate', from: 'left', to: 'right', clockwise: true },
  }),
  A('hocusPocus', 'Hocus pocus', 'skill', 4, [], 'Rotate right stick down to left, then left to right.', {
    stars: 5,
    gesture: { kind: 'rotate', from: 'down', to: 'left', clockwise: false },
  }),
  A('spinLeft', 'Spin left', 'skill', 4, ['l2', 'r1'], 'Hold L2 + R1, rotate right stick counter-clockwise.', {
    stars: 4,
    gesture: { kind: 'rotate', from: 'up', to: 'left', clockwise: false },
    contested: 'Listed as L2 + R1 by one source and R2 + R1 by another. This is the L2 + R1 reading.',
  }),
  A('spinRight', 'Spin right', 'skill', 4, ['l2', 'r1'], 'Hold L2 + R1, rotate right stick clockwise.', {
    stars: 4,
    gesture: { kind: 'rotate', from: 'up', to: 'right', clockwise: true },
    contested: 'Same conflict as Spin left.',
  }),
  A('sombreroFlick', 'Sombrero flick', 'skill', 4, [], 'Flick right stick up twice, then down.', {
    stars: 5,
    gesture: { kind: 'flick', dir: 'up', count: 2 },
  }),
  A('ballHop', 'Ball hop', 'skill', 4, ['l1', 'r3'], 'Hold L1 + press R3.', { stars: 4, timed: true }),
  A('flairNutmegs', 'Flair nutmegs', 'skill', 4, ['l1', 'r1'], 'Hold L1 + R1, right stick in a direction.', {
    stars: 4,
    gesture: { kind: 'flick', dir: 'up' },
  }),
  A('directionalNutmeg', 'Directional nutmeg', 'skill', 4, ['l1', 'r1'], 'Hold L1 + R1 + right stick direction.', {
    stars: 1,
    gesture: { kind: 'flick', dir: 'up' },
  }),

  // ---------------- keeper
  A('gkDropKick', 'Drop kick', 'keeper', 8, ['circle'], 'Keeper: long kick from hands.'),
  A('gkThrow', 'Throw / pass', 'keeper', 8, ['cross'], 'Keeper: quick throw to a full-back.'),
  A('gkDropBall', 'Drop ball', 'keeper', 8, ['triangle'], 'Keeper: drop and play.'),
  A('gkPickUp', 'Pick up ball', 'keeper', 8, ['r1'], 'Keeper: collect.'),
  A('gkDrivenThrow', 'Driven throw', 'keeper', 8, ['r1', 'cross'], 'Keeper: fast, flat distribution.'),
  A('gkMove', 'Move goalkeeper', 'keeper', 8, ['r3'], 'Hold R3 and move the right stick.'),
  A('gkJockey', 'Jockey', 'keeper', 8, ['l2'], 'Keeper: hold LT to set your feet.'),
  A('gkRush', 'Rush', 'keeper', 8, ['triangle'], 'Keeper: hold to close the angle.'),

  // ---------------- set pieces
  A('fkGroundPass', 'Free kick ground pass', 'setpiece', 9, ['cross'], 'Free kick: short.'),
  A('fkLob', 'Free kick lob / cross', 'setpiece', 9, ['square'], 'Free kick: into the box.'),
  A('fkWallJump', 'Wall jump', 'setpiece', 9, ['triangle'], 'Defending a free kick: jump the wall.'),
  A('fkWallCharge', 'Wall charge', 'setpiece', 9, ['cross'], 'Defending a free kick: charge the wall.'),
  A('fkMoveWall', 'Move wall', 'setpiece', 9, ['l2'], 'Defending a free kick: shift the wall with L2 / R2.'),
  A('fkMoveKeeper', 'Move goalkeeper', 'setpiece', 9, ['square'], 'Free kick: square or circle nudges the keeper.'),
  A('cornerLob', 'Corner lob cross', 'setpiece', 9, ['square'], 'Corner: standard delivery.'),
  A('cornerPass', 'Corner pass', 'setpiece', 9, ['cross'], 'Corner: short.'),
  A('cornerTactics', 'Corner tactics', 'setpiece', 9, ['dpadDown'], 'Corner: D-pad down opens run options.'),
  A('throwShort', 'Short throw in', 'setpiece', 9, ['cross'], 'Throw-in: short.'),
  A('throwShortManual', 'Short throw in (manual)', 'setpiece', 9, ['triangle'], 'Throw-in: manual short.'),
  A('throwLong', 'Long throw in', 'setpiece', 9, ['square'], 'Throw-in: hold for a long one.'),
  A('throwFake', 'Fake throw', 'setpiece', 9, ['square', 'cross'], 'Square + Cross together.'),
  A('penShoot', 'Penalty', 'setpiece', 8, ['circle'], 'Penalty: aim with the left stick, shoot with Circle.'),
  A('penFinesse', 'Penalty finesse', 'setpiece', 8, ['r1', 'circle'], 'Penalty: side-foot into the corner.'),
  A('penChip', 'Penalty chip', 'setpiece', 8, ['l1', 'circle'], 'Penalty: Panenka. High risk.'),
];

export const FC27_CLASSIC: ControlPreset = {
  id: 'fc27-classic',
  name: 'FC 27 Classic',
  provenance:
    'Classic layout, checked against fifplay.com/fc-27-controls on 2026-11-27. Every action carries its source and any dispute. Your in-game list wins.',
  actions: ACTIONS,
};

export const PRESETS: ControlPreset[] = [FC27_CLASSIC];

export function presetById(id: string): ControlPreset {
  return PRESETS.find((p) => p.id === id) ?? FC27_CLASSIC;
}

export function actionsForArea(area: number): ControlAction[] {
  return ACTIONS.filter((a) => a.area === area);
}

export function skillMovesByStars(): ControlAction[] {
  return ACTIONS.filter((a) => a.situation === 'skill').sort((a, b) => (a.stars ?? 0) - (b.stars ?? 0));
}
