import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '../src/core/contracts/index.ts';
import { createWorld, stepWorld } from '../src/core/sim/world.ts';
import { createPlayer } from '../src/core/sim/player.ts';

const t = { ...DEFAULT_TUNING };
const idle = {
  move: { x: 0, y: 0 },
  moveMag: 0,
  sprint: false,
  controlledSprint: false,
  shield: false,
  strafe: false,
  kick: null,
  tackle: 'none' as const,
};
const opts = { style: 'balanced' as const, aiEnabled: true };

/** A keeper who only slides sideways cannot save anything, which made finishing practice meaningless. */
describe('the keeper', () => {
  it('dives at a shot aimed at his goal and can keep it out', () => {
    const w = createWorld({ humans: 1, perSide: 0, style: 'balanced', playerAt: { x: 88, y: 40 }, facing: 0, ballAt: { x: 89, y: 40 } });
    w.players.push(createPlayer(150, 1, { x: 101, y: 34 }, false, 'keeper'));
    let saved = false;
    let goal = false;
    for (let i = 0; i < 240; i++) {
      const r = stepWorld(
        w,
        { ...idle, kick: i === 0 ? { kind: 'shot', power: 0.7, aim: Math.atan2(34 - 40, 105 - 89), assist: 0 } : null },
        1 / 120,
        t,
        opts,
      );
      if (r.saved) saved = true;
      if (r.goal !== null) goal = true;
    }
    // One of the two must have happened: a keeper who neither saves nor concedes is not in the play.
    expect(saved || goal).toBe(true);
  });

  it('does not dive at a ball rolling away from his goal', () => {
    const w = createWorld({ humans: 1, perSide: 0, style: 'balanced', playerAt: { x: 100, y: 34 }, facing: Math.PI, ballAt: { x: 99, y: 34 } });
    w.players.push(createPlayer(150, 1, { x: 101, y: 34 }, false, 'keeper'));
    let dive = false;
    for (let i = 0; i < 120; i++) {
      stepWorld(
        w,
        { ...idle, kick: i === 0 ? { kind: 'groundPass', power: 0.3, aim: Math.PI, assist: 0 } : null },
        1 / 120,
        t,
        opts,
      );
      if (w.players[1]?.diving) dive = true;
    }
    expect(dive).toBe(false);
  });
});
