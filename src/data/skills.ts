/**
 * The skill catalogue: what Combo Forge can teach, with the two notes the brief requires on every
 * action ("use it when" / "leave it when"), the scenarios for the `read` and `pressure` stages, and a
 * demo scene the `watch` stage plays.
 *
 * Scenario design rule: every scenario must contain at least one defensible alternative that is not
 * the best answer, and at least one clearly wrong answer with a reason. If a situation only has one
 * conceivable answer it teaches nothing about judgement, so it does not ship.
 */

import type { Scenario, SceneSpec } from '../core/contracts/index.ts';
import type { BtnId } from '../core/contracts/index.ts';

/** The starting picture for the live pitch: where you stand, where the ball is, who is around. */
export interface DemoScene {
  player: { x: number; y: number };
  /** Facing in radians: +x is toward the goal you attack. */
  facing: number;
  ball: { x: number; y: number };
  defenders?: { x: number; y: number }[];
  keeper?: { x: number; y: number };
}

export interface SkillEntry {
  id: string;
  name: string;
  nameLines: [string] | [string, string];
  area: number;
  stars?: number;
  buttons: BtnId[];
  /** Reps before the `do` stage can clear. */
  reps: number;
  useWhen: string;
  leaveWhen: string;
  whyItWorks: string;
  homework: string;
  demo: DemoScene;
  scenarios: Scenario[];
}

const FROZEN = (o: Partial<SceneSpec> = {}): SceneSpec => ({
  player: { x: 78, y: 52, facing: -0.5 },
  ball: { x: 78.8, y: 51.2 },
  defenders: [{ x: 84, y: 47, closing: true }],
  teammates: [{ x: 88, y: 30 }],
  keeper: { x: 101, y: 34 },
  lanes: [],
  ...o,
});

export const SKILL_CATALOGUE: Record<string, SkillEntry> = {
  finesseShot: {
    id: 'finesseShot',
    name: 'Finesse shot',
    nameLines: ['Finesse', 'shot'],
    area: 5,
    buttons: ['r1', 'circle'],
    reps: 20,
    useWhen: 'You are angled near the edge of the box, with a yard of space and the far corner open.',
    leaveWhen: 'A defender is tight on your shooting side, or a teammate is free in front of goal.',
    whyItWorks: 'The bend beats the keeper to the far post even when he has the near side covered.',
    homework: 'Score one goal with R1 + Circle from outside the box, in a match you still win or draw.',
    demo: {
      player: { x: 80, y: 55 },
      facing: -0.55,
      ball: { x: 80.9, y: 54.2 },
      defenders: [{ x: 86, y: 49 }],
      keeper: { x: 102, y: 34 },
    },
    scenarios: [
      {
        id: 'finesse-1',
        prompt: 'Half a yard of space on the corner of the box. The keeper has drifted to your side.',
        scene: FROZEN({}),
        best: 'finesseShot',
        defensible: [
          { action: 'groundPass', tradeoff: 'The square ball is safe, but your teammate is 18 m out with two men in the lane.' },
          { action: 'chipShot', tradeoff: 'The keeper is not off his line enough for a chip. You lose the safe corner.' },
        ],
        wrong: [
          { action: 'powerShot', why: 'The wind-up costs you the half yard; the defender is already closing.' },
          { action: 'slideTackle', why: 'You have the ball. Do not tackle.' },
        ],
        pressure: { clockMs: 2600, closing: true },
      },
      {
        id: 'finesse-2',
        prompt: 'Defender tight on your right side, keeper covering the near post. Teammate free at the back post.',
        scene: FROZEN({ defenders: [{ x: 80.5, y: 53.5, closing: true }], teammates: [{ x: 99, y: 42 }] }),
        best: 'groundPass',
        defensible: [
          { action: 'finesseShot', tradeoff: 'You can curl it, but from this angle the bend has to clear two bodies.' },
        ],
        wrong: [
          { action: 'powerShot', why: 'No space to wind up. The defender is a metre away.' },
          { action: 'lobPass', why: 'A lofted ball into a crowded six-yard box is a giveaway.' },
        ],
        pressure: { clockMs: 2400, closing: true },
      },
    ],
  },

  throughPass: {
    id: 'throughPass',
    name: 'Through pass',
    nameLines: ['Through', 'pass'],
    area: 3,
    buttons: ['triangle'],
    reps: 15,
    useWhen: 'A runner is moving into space behind a defender who is facing his own goal.',
    leaveWhen: 'The defence is deep and compact, or the runner is already level with the last man.',
    whyItWorks: 'It attacks the space, not the man, so it beats a defender who is watching the ball.',
    homework: 'Create one goal from a first-time through ball, in a match you win.',
    demo: {
      player: { x: 55, y: 40 },
      facing: 0.1,
      ball: { x: 55.9, y: 40 },
      defenders: [{ x: 70, y: 34 }],
      keeper: { x: 100, y: 34 },
    },
    scenarios: [
      {
        id: 'through-1',
        prompt: 'Their line is high and your striker is pointing at the space behind it.',
        scene: FROZEN({ player: { x: 55, y: 34, facing: 0 }, teammates: [{ x: 72, y: 28 }], defenders: [{ x: 66, y: 30 }] }),
        best: 'throughPass',
        defensible: [{ action: 'lobbedThroughPass', tradeoff: 'Slower in the air, but safer over a high line. The keeper may sweep.' }],
        wrong: [
          { action: 'groundPass', why: 'Into feet, with the defender goalside. That is a turnover.' },
          { action: 'shoot', why: '40 m out with three bodies in front of you.' },
        ],
        pressure: { clockMs: 2600, closing: true },
      },
    ],
  },

  groundPass: {
    id: 'groundPass',
    name: 'Ground pass',
    nameLines: ['Ground', 'pass'],
    area: 3,
    buttons: ['cross'],
    reps: 15,
    useWhen: 'A teammate is free with a clear lane and time on the ball.',
    leaveWhen: 'The lane is blocked, or the receiver has a man on his shoulder and no space to turn.',
    whyItWorks: 'It keeps the ball, and it keeps the tempo you built.',
    homework: 'Complete a match with over 85% pass accuracy.',
    demo: {
      player: { x: 50, y: 34 },
      facing: 0, ball: { x: 50.9, y: 34 }, defenders: [], keeper: { x: 100, y: 34 } },
    scenarios: [
      {
        id: 'pass-1',
        prompt: 'Two midfielders ahead, one of them in space with his back to a marker.',
        scene: FROZEN({ player: { x: 45, y: 34, facing: 0 }, teammates: [{ x: 60, y: 28 }, { x: 62, y: 42 }], defenders: [{ x: 63, y: 28 }] }),
        best: 'groundPass',
        defensible: [{ action: 'drivenGroundPass', tradeoff: 'Firmer and faster, but harder for a marked man to control first time.' }],
        wrong: [{ action: 'shoot', why: '50 m from goal with two defenders in the lane.' }],
        pressure: { clockMs: 2600, closing: true },
      },
    ],
  },

  jockey: {
    id: 'jockey',
    name: 'Jockey',
    nameLines: ['Jockey'],
    area: 7,
    buttons: ['l2'],
    reps: 12,
    useWhen: 'The attacker is running at you and you have cover behind.',
    leaveWhen: 'You are the last man, or the ball is loose and reachable.',
    whyItWorks: 'You stay in front and force him wide, so the shot is harder than the pass he wanted.',
    homework: 'Win a match without making more than three slide tackles.',
    demo: {
      player: { x: 82, y: 34 },
      facing: Math.PI, ball: { x: 86, y: 34 }, defenders: [], keeper: { x: 88, y: 34 } },
    scenarios: [
      {
        id: 'jockey-1',
        prompt: 'He is running at you from 12 m. Your other centre-back is behind you.',
        scene: FROZEN({ player: { x: 78, y: 34, facing: 0 }, ball: { x: 88, y: 34 }, defenders: [{ x: 78, y: 38 }], keeper: { x: 96, y: 34 } }),
        best: 'jockey',
        defensible: [{ action: 'contain', tradeoff: 'Similar idea, but the second defender stops tracking; you lose the cover.' }],
        wrong: [
          { action: 'slideTackle', why: 'A slide at 12 m is a free man through on goal. This is the habit we are removing.' },
          { action: 'hardTackle', why: 'You are not in range. That is a step out of the line.' },
        ],
        pressure: { clockMs: 2000, closing: true },
      },
      {
        id: 'jockey-2',
        prompt: 'The ball is loose two metres away and he has overrun it.',
        scene: FROZEN({ player: { x: 70, y: 34, facing: 0 }, ball: { x: 72, y: 34 }, defenders: [{ x: 73, y: 34 }], keeper: { x: 95, y: 34 } }),
        best: 'tackle',
        defensible: [{ action: 'contain', tradeoff: 'Safe, but you give him time to recover the ball and face you up again.' }],
        wrong: [{ action: 'jockey', why: 'He does not have the ball. Jockeying a loose ball is how you lose a yard.' }],
        pressure: { clockMs: 2000, closing: true },
      },
    ],
  },

  ballRollRight: {
    id: 'ballRollRight',
    name: 'Ball roll',
    nameLines: ['Ball', 'roll'],
    area: 4,
    stars: 2,
    buttons: [],
    reps: 15,
    useWhen: 'A defender is committed to one side and there is space to roll into.',
    leaveWhen: 'He is standing off you and waiting, or you are in your own third.',
    whyItWorks: 'It moves the ball without moving your body, which buys the half yard a good defender never gives.',
    homework: 'Beat a man with a ball roll and keep the ball, in a match.',
    demo: {
      player: { x: 60, y: 34 },
      facing: 0, ball: { x: 60.9, y: 34 }, defenders: [{ x: 66, y: 34 }], keeper: { x: 100, y: 34 } },
    scenarios: [
      {
        id: 'roll-1',
        prompt: 'He has squared you up but his weight is on the wrong foot.',
        scene: FROZEN({ player: { x: 62, y: 34, facing: 0 }, ball: { x: 62.9, y: 34 }, defenders: [{ x: 65, y: 33 }], keeper: { x: 100, y: 34 } }),
        best: 'ballRollRight',
        defensible: [{ action: 'strafe', tradeoff: 'You keep the ball, but you do not gain the yard, so he stays with you.' }],
        wrong: [{ action: 'shoot', why: 'He is a metre away and you have no backlift. That is a block.' }],
        pressure: { clockMs: 2200, closing: true },
      },
    ],
  },
};

export function scenarioFor(entry: SkillEntry, index: number): Scenario {
  const list = entry.scenarios;
  if (list.length === 0) {
    return {
      id: 'empty',
      prompt: 'No scenario authored for this skill yet.',
      scene: FROZEN({}),
      best: 'groundPass',
      defensible: [],
      wrong: [],
    };
  }
  return list[index % list.length]!;
}

export const SKILL_ORDER = Object.keys(SKILL_CATALOGUE);
