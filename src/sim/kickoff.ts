import { Match, dirOf } from './match';
import type { Habits, ManSetup, Team } from './match';
import { SHAPES, SIZES, STYLES } from './styles';
import type { StyleId } from './styles';
import type { Tuning } from './tuning';

export interface MatchOptions { players: 5 | 7 | 11; style: StyleId; level: number; minutes: number; seed: number; tuning: Tuning; known?: Habits | null; score?: [number, number]; kickOff?: Team }

/** Two full teams in formation, you kick off. */
export function fullMatch(o: MatchOptions): Match {
  const size = SIZES[o.players] ?? { x: 27, y: 18 };
  const team = (t: Team): ManSetup[] => (SHAPES[o.players] ?? []).map(([x, y], i) => {
    const home = { x: (x * 2 - 1) * size.x, y: y * size.y };
    return { team: t, role: i === 0 ? 'keeper' : t === 0 && i === (SHAPES[o.players]?.length ?? 0) - 1 ? 'user' : 'team', home, pos: { x: home.x * dirOf(t), y: home.y * dirOf(t) } };
  });
  return new Match({
    size, men: [...team(0), ...team(1)], ball: { x: 0, y: 0 }, tuning: o.tuning, styles: [STYLES.balanced, STYLES[o.style]], level: o.level, seed: o.seed, rules: true,
    clockS: o.minutes * 60, start: { kind: 'kick-off', team: o.kickOff ?? 0 }, known: o.known ?? null, ...(o.score ? { score: o.score } : {}),
  });
}
