import type { Attempt } from '../contracts/attempt';
import { CONCEDED } from '../contracts/progress';
import type { ProgressData } from '../contracts/progress';
import type { AreaReport, SkillArea } from './areas';
import type { Report } from './mastery';

const UNITS: Record<string, [string, string]> = { level: ['level', ''], rate: ['', '% good'], tries: ['', ' tries'], rightRate: ['', '% right'], medianMs: ['', ' ms'] };
/** "def-jockey.rate" with 30 becomes "Do not dive in: 30% good". */
export function statLabel(key: string, value: number, nameOf: (id: string) => string): string {
  const dot = key.indexOf('.');
  const id = key.slice(0, dot); const what = key.slice(dot + 1);
  const u = UNITS[what];
  const name = nameOf(id);
  return u ? `${name}: ${u[0] ? `${u[0]} ` : ''}${value}${u[1]}` : `${name === id ? id : name}, ${what.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${value}`;
}

const MAX = 90;
const r1 = (v: number): number => Math.round(v * 10) / 10;
/** The compact numbers the AI coach gets instead of raw logs. Only what has been measured is in here. */
export function coachStats(areas: Map<SkillArea, AreaReport>, hands: Map<string, Report>, attempts: readonly Attempt[], p: ProgressData, focus: string | null = null): Record<string, number> {
  const out: Record<string, number> = {};
  const put = (k: string, v: number | null | undefined): void => { if (v !== null && v !== undefined && Number.isFinite(v) && Object.keys(out).length < MAX) out[k] = r1(v); };
  const units = [...areas.values()].flatMap((a) => a.units).filter((u) => u.tries).sort((a, b) => Number(b.id === focus) - Number(a.id === focus) || b.lastAt - a.lastAt).slice(0, 14);
  for (const u of units) {
    put(`${u.id}.level`, u.level); put(`${u.id}.rate`, (u.recent ?? 0) * 100); put(`${u.id}.tries`, u.tries);
    if (u.why) put(`${u.id}.failed as "${u.why.text}"`, u.why.count);
  }
  for (const a of areas.values()) if (a.tries) put(`${a.area}.level`, a.level);
  const slow = [...hands.values()].filter((h) => h.tries >= 5).sort((a, b) => (a.accuracy ?? 1) - (b.accuracy ?? 1)).slice(0, 5);
  for (const h of slow) { put(`${h.skill.action.id}.rightRate`, (h.accuracy ?? 0) * 100); put(`${h.skill.action.id}.medianMs`, h.medianMs); }
  const games = p.journal.slice(-5);
  if (games.length) {
    put('real.matches', games.length); put('real.won', games.filter((g) => g.us > g.them).length);
    put('real.scoredPerMatch', games.reduce((n, g) => n + g.us, 0) / games.length); put('real.concededPerMatch', games.reduce((n, g) => n + g.them, 0) / games.length);
    for (const c of Object.keys(CONCEDED) as (keyof typeof CONCEDED)[]) { const n = games.reduce((k, g) => k + g.conceded.filter((x) => x === c).length, 0); if (n) put(`real.goalsAgainstFrom.${c}`, n); }
  }
  const { tackles } = p.habits;
  if (tackles.won + tackles.lost >= 5) put('habit.tacklesMissedRate', (tackles.lost / (tackles.won + tackles.lost)) * 100);
  const week = attempts.filter((a) => a.at > (attempts.at(-1)?.at ?? 0) - 7 * 86_400_000);
  if (week.length) { put('week.reps', week.length); put('week.days', new Set(week.map((a) => new Date(a.at).toDateString())).size); }
  return out;
}
