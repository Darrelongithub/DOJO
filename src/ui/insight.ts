import { areaReports, beaten, beltFor } from '../coach/areas';
import type { AreaReport, SkillArea } from '../coach/areas';
import { buildMoves, buildSkills, isReady, reportAll } from '../coach/mastery';
import type { Report } from '../coach/mastery';
import { MIN_READY } from '../coach/overload';
import { planSession, priorities, weekly } from '../coach/plan';
import type { Block, Priority, Weekly } from '../coach/plan';
import { habitNotes } from '../coach/progress';
import { coachStats } from '../coach/stats';
import { MOVES } from '../config/moves';
import type { PlayHost } from './flow';

/** Everything worked out from the log, in one place, fresh each time a screen opens. */
export interface Insight {
  areas: Map<SkillArea, AreaReport>; hands: Map<string, Report>; moves: Map<string, Report>; belt: ReturnType<typeof beltFor>; priorities: Priority[]; habits: string[]; weekly: Weekly;
  plan: (minutes: number) => Block[]; stats: (focus?: string | null) => Record<string, number>;
}
export function insight(host: PlayHost): Insight {
  const now = Date.now();
  const { attempts: { list }, progress: { value: p }, store } = host;
  const hands = reportAll(buildSkills(store.preset, store.value.targetMs), list, now);
  const moves = reportAll(buildMoves(MOVES, store.value.targetMs), list, now);
  const areas = areaReports(list, hands, moves);
  const open = (c: 'attack' | 'defend'): boolean => [...hands.values()].filter((r) => r.skill.action.context === c && isReady(r)).length >= MIN_READY;
  return {
    areas, hands, moves, belt: beltFor(areas, beaten(list)), priorities: priorities(areas, p.journal, now), habits: habitNotes(p.habits, host.nameOf), weekly: weekly(list, p.journal, now),
    plan: (minutes) => planSession({ minutes, areas, journal: p.journal, benched: p.benched, pressureOpen: { attack: open('attack'), defend: open('defend') }, now }),
    stats: (focus = null) => coachStats(areas, hands, list, p, focus),
  };
}
