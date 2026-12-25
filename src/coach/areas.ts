import { DRILLS } from '../config/drills';
import { SITUATIONS } from '../config/situations';
import type { Attempt } from '../contracts/attempt';
import { SKILL_AREAS } from '../contracts/drill';
import { drillReports } from './levels';
import type { DrillReport, Unit } from './levels';
import type { Report } from './mastery';

export type SkillArea = (typeof SKILL_AREAS)[number];
export const AREA_NAMES: Record<SkillArea, string> = {
  'pad-fluency': 'Pad', 'first-touch': 'First touch', passing: 'Passing', dribbling: 'Dribbling', finishing: 'Finishing', crossing: 'Crossing', defending: 'Defending',
  'keeper-penalties': 'Keeper and penalties', 'set-pieces': 'Set pieces', decisions: 'Decisions', tactics: 'Tactics', composure: 'Composure',
};
export const DECIDE = 'decide';
export const TACTICS_QUIZ = 'tactics';
const QUIZZES: readonly Unit[] = [
  { id: DECIDE, title: 'What now?', area: 'decisions', prerequisites: [], difficulty: 1 },
  { id: TACTICS_QUIZ, title: 'Tactics', area: 'tactics', prerequisites: [], difficulty: 1 },
];
/** Everything with a level, wherever it is played. */
export const UNITS: readonly Unit[] = [...DRILLS, ...QUIZZES, ...SITUATIONS];
/** Reps before a level counts for a belt, so a placement guess is not a belt. */
const PROVEN = 5;

export interface AreaReport { area: SkillArea; /** 0 to 9, from results only. */ level: number; tries: number; units: DrillReport[]; lastAt: number }

export function unitReports(attempts: readonly Attempt[]): Map<string, DrillReport> { return drillReports(UNITS, attempts); }
export function areaReports(attempts: readonly Attempt[], hands: Map<string, Report>, moves: Map<string, Report>): Map<SkillArea, AreaReport> {
  const units = [...unitReports(attempts).values()];
  const solid = (m: Map<string, Report>): number => [...m.values()].filter((r) => r.state === 'solid' || r.state === 'automatic').length;
  return new Map(SKILL_AREAS.map((area) => {
    const mine = units.filter((u) => u.area === area);
    const scores = mine.map((u) => (u.tries >= PROVEN ? u.level - 1 : 0));
    // Twenty solid actions is a full pad; twelve solid skill moves is a full bag.
    if (area === 'pad-fluency') scores.push(Math.min(9, solid(hands) / 2));
    if (area === 'dribbling') scores.push(Math.min(9, solid(moves) * 0.75));
    let tries = mine.reduce((n, u) => n + u.tries, 0);
    let lastAt = Math.max(0, ...mine.map((u) => u.lastAt));
    for (const a of attempts) if (a.area === area && (area === 'pad-fluency' || (area === 'dribbling' && a.requestedActionId?.startsWith('sk-') && !mine.some((u) => u.id === a.drillId)))) { tries++; lastAt = Math.max(lastAt, a.at); }
    return [area, { area, level: scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length), tries, units: mine, lastAt }];
  }));
}

export interface Belt { id: string; name: string; colour: string; need: { areas: number; level: number; boss?: string } }
export const BELTS: readonly Belt[] = [
  { id: 'white', name: 'White', colour: '#eef5ef', need: { areas: 0, level: 0 } },
  { id: 'yellow', name: 'Yellow', colour: '#f2cf3b', need: { areas: 4, level: 1 } },
  { id: 'orange', name: 'Orange', colour: '#f08a3c', need: { areas: 8, level: 1 } },
  { id: 'green', name: 'Green', colour: '#4fbf6b', need: { areas: 12, level: 2 } },
  { id: 'blue', name: 'Blue', colour: '#4c8df0', need: { areas: 12, level: 3 } },
  { id: 'brown', name: 'Brown', colour: '#9a6a43', need: { areas: 12, level: 5 } },
  { id: 'black', name: 'Black', colour: '#050806', need: { areas: 12, level: 7, boss: 'mirror' } },
];
export function beaten(attempts: readonly Attempt[]): Set<string> { return new Set(attempts.filter((a) => a.drillId.startsWith('boss:') && a.result === 'hit').map((a) => a.drillId.slice(5))); }

/** The best belt whose condition, and every one below it, holds right now, with what the next one still wants. */
export function beltFor(areas: Map<SkillArea, AreaReport>, bosses: ReadonlySet<string>): { belt: Belt; next: Belt | null; have: number } {
  const count = (level: number): number => [...areas.values()].filter((a) => a.level >= level).length;
  let i = 0;
  for (let n = 1; n < BELTS.length; n++) { const b = BELTS[n]; if (!b || count(b.need.level) < b.need.areas || (b.need.boss && !bosses.has(b.need.boss))) break; i = n; }
  const next = BELTS[i + 1] ?? null;
  return { belt: BELTS[i] ?? (BELTS[0] as Belt), next, have: next ? count(next.need.level) : 12 };
}
