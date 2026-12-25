import type { Attempt } from '../contracts/attempt';
import type { Drill } from '../contracts/drill';


const BLOCK = 5;
export const TOP_LEVEL = 10;
/** Level at which a pitch drill counts as solid, and as automatic. */
export const SOLID_AT = 5;
export const AUTOMATIC_AT = 8;
export const worked = (a: Attempt): boolean => a.result === 'hit' || a.result === 'slow';
export const PLACEMENT = 'placement:';

/** Every five reps: four or more good and it gets harder, one or none and it backs off. */
export function drillLevel(attempts: readonly Attempt[], id: string, start = 1, area?: Drill['area']): number {
  let level = start; let good = 0; let n = 0;
  for (const a of attempts) {
    // A placement result opens every drill in that area at that level.
    if (area !== undefined && a.drillId === PLACEMENT + area) { level = Math.max(level, a.level ?? 1); good = 0; n = 0; continue; }
    if (a.drillId !== id || a.result === 'cancelled') continue;
    n++; if (worked(a)) good++;
    if (n < BLOCK) continue;
    if (good >= 4) level = Math.min(TOP_LEVEL, level + 1); else if (good <= 1) level = Math.max(1, level - 1);
    n = 0; good = 0;
  }
  return level;
}

export interface DrillReport { id: string; title: string; area: Drill['area']; level: number; best: number; tries: number; recent: number | null; lastAt: number; open: boolean; why: { text: string; count: number } | null }

export type Unit = Pick<Drill, 'id' | 'title' | 'area' | 'difficulty'> & { readonly prerequisites: readonly string[] };
/** One line per drill for the map, the coach and the session planner. */
export function drillReports(drills: readonly Unit[], attempts: readonly Attempt[]): Map<string, DrillReport> {
  const by = new Map<string, Attempt[]>();
  for (const a of attempts) { const l = by.get(a.drillId); if (l) l.push(a); else by.set(a.drillId, [a]); }
  const out = new Map<string, DrillReport>();
  for (const d of drills) {
    const mine = by.get(d.id) ?? [];
    const last = mine.filter((a) => a.result !== 'cancelled').slice(-10);
    const tally = new Map<string, number>();
    for (const a of last) if (!worked(a) && a.note) tally.set(a.note, (tally.get(a.note) ?? 0) + 1);
    const top = [...tally].sort((a, b) => b[1] - a[1])[0];
    out.set(d.id, {
      id: d.id, title: d.title, area: d.area, level: drillLevel([...(by.get(PLACEMENT + d.area) ?? []), ...mine].sort((a, b) => a.at - b.at), d.id, d.difficulty, d.area), best: Math.max(0, ...mine.filter(worked).map((a) => a.level ?? 1)), tries: mine.length,
      recent: last.length ? last.filter(worked).length / last.length : null, lastAt: mine.at(-1)?.at ?? 0,
      open: mine.length > 0 || d.prerequisites.every((p) => (by.get(p) ?? []).filter(worked).length >= 3),
      why: top ? { text: top[0], count: top[1] } : null,
    });
  }
  return out;
}
