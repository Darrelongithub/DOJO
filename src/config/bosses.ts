import type { SkillArea } from '../coach/areas';
import type { StyleId } from '../sim/styles';

/** What hurts a boss. The counting is in src/coach/game-run.ts. */
export type Weakness = 'long-goal' | 'passes' | 'header' | 'skill' | 'win-ball' | 'placed' | 'goal';
export interface Boss { id: string; name: string; area: SkillArea; brag: string; tip: string; style: StyleId; players: 5 | 7; level: number; minutes: number; health: number; weakness: Weakness; mirror?: boolean }

export const BOSSES: readonly Boss[] = [
  { id: 'thief', name: 'The Thief', area: 'defending', brag: 'He wants you to dive in.', tip: 'Win the ball five times: tackle, or cut out a pass. A missed tackle heals him.', style: 'balanced', players: 5, level: 2, minutes: 3, health: 5, weakness: 'win-ball' },
  { id: 'swarm', name: 'The Swarm', area: 'passing', brag: 'Everyone hunts you.', tip: 'Three passes in a row hurts it. Hold the ball and it eats you.', style: 'press', players: 5, level: 3, minutes: 3, health: 4, weakness: 'passes' },
  { id: 'bouncer', name: 'The Bouncer', area: 'dribbling', brag: 'Nobody walks past.', tip: 'Beat a man with a skill or a fake, two to three steps away. Repeat the same one and it stops working.', style: 'balanced', players: 5, level: 4, minutes: 3, health: 4, weakness: 'skill' },
  { id: 'wall', name: 'The Wall', area: 'finishing', brag: 'Everyone stays in the box.', tip: 'Only goals from outside the box count.', style: 'bus', players: 5, level: 3, minutes: 4, health: 2, weakness: 'long-goal' },
  { id: 'cat', name: 'The Cat', area: 'finishing', brag: 'Saves everything hit hard.', tip: 'Placed goals only: finesse, chip or low driven.', style: 'balanced', players: 5, level: 6, minutes: 4, health: 2, weakness: 'placed' },
  { id: 'tower', name: 'The Tower', area: 'crossing', brag: 'Strong on the ground, slow in the air.', tip: 'Only headers count. Get wide, lob it in, press shoot while it is in the air.', style: 'bus', players: 7, level: 3, minutes: 5, health: 1, weakness: 'header' },
  { id: 'mirror', name: 'The Mirror', area: 'composure', brag: 'It has watched every match you played here.', tip: 'It knows your favourite skill, side and turn. Do the other thing. Three goals beats it.', style: 'counter', players: 7, level: 7, minutes: 5, health: 3, weakness: 'goal', mirror: true },
];
