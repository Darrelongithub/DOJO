import type { Unit } from '../coach/levels';
import type { StyleId } from '../sim/styles';
import type { Team } from '../sim/match';

export interface Situation extends Unit { brief: string; score: [number, number]; seconds: number; kickOff: Team; style: StyleId; /** What counts as handling it. */ need: 'keep-lead' | 'level' | 'win' | 'no-goal' }
const base = { area: 'composure', prerequisites: [] as readonly string[], difficulty: 1 } as const;
/** Short pieces of a match where the score and the clock are the opponent. */
export const SITUATIONS: readonly Situation[] = [
  { ...base, id: 'comp-lead', title: 'Protect a lead', brief: 'You are 1-0 up with a minute left. Keep the ball, take no risks, never pass across your own goal.', score: [1, 0], seconds: 60, kickOff: 1, style: 'press', need: 'keep-lead' },
  { ...base, id: 'comp-chase', title: 'Chase a goal', brief: '0-1 down, 80 seconds. That is plenty. Build one good attack instead of three bad ones.', score: [0, 1], seconds: 80, kickOff: 0, style: 'bus', need: 'level' },
  { ...base, id: 'comp-last', title: 'Last minute', brief: '1-1, one attack each. Score, and do not lose it on the way.', score: [1, 1], seconds: 50, kickOff: 0, style: 'counter', need: 'win' },
  { ...base, id: 'comp-after', title: 'Straight after conceding', brief: 'They just scored. The next 45 seconds decide the match: calm passes, nothing silly.', score: [0, 1], seconds: 45, kickOff: 0, style: 'press', need: 'no-goal' },
];
