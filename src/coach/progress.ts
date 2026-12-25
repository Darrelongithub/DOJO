import { progressSchema } from '../contracts/progress';
import type { ProgressData } from '../contracts/progress';
import type { Habits } from '../sim/match';
import { database, DOCS } from './db';

const KEY = 'progress';
/** Keep the ghost file small enough to back up. */
const MAX_GHOSTS = 80;

export class ProgressStore {
  value: ProgressData = progressSchema.parse({});
  saved = true;

  static async open(): Promise<ProgressStore> {
    const s = new ProgressStore();
    try { s.value = progressSchema.parse((await (await database()).get(DOCS, KEY) as unknown) ?? {}); } catch { s.saved = false; }
    return s;
  }
  async update(change: Partial<ProgressData>): Promise<void> {
    this.value = { ...this.value, ...change };
    const keys = Object.keys(this.value.ghosts);
    if (keys.length > MAX_GHOSTS) this.value.ghosts = Object.fromEntries(Object.entries(this.value.ghosts).slice(-MAX_GHOSTS));
    try { await (await database()).put(DOCS, this.value, KEY); this.saved = true; } catch { this.saved = false; }
  }
  /** From a backup: anything damaged falls back on its own. Journal and films are joined, the rest is replaced. */
  async restore(raw: unknown): Promise<void> {
    if (typeof raw !== 'object' || raw === null) return;
    const next = progressSchema.parse(raw);
    const join = <T extends { id: string; at: number }>(a: T[], b: T[]): T[] => [...new Map([...a, ...b].map((x) => [x.id, x])).values()].sort((x, y) => x.at - y.at);
    await this.update({ ...next, journal: join(this.value.journal, next.journal), films: join(this.value.films, next.films) });
  }
  /** Older habits fade, so breaking one is noticed. */
  learn(h: Habits): Promise<void> {
    const old = this.value.habits;
    const mix = (a: number, b: number): number => Math.round((a * 0.9 + b) * 100) / 100;
    const skills: Record<string, number> = {};
    for (const id of new Set([...Object.keys(old.skills), ...Object.keys(h.skills)])) { const v = mix(old.skills[id] ?? 0, h.skills[id] ?? 0); if (v > 0.2) skills[id] = v; }
    const pair = (a: { left: number; right: number }, b: { left: number; right: number }): { left: number; right: number } => ({ left: mix(a.left, b.left), right: mix(a.right, b.right) });
    return this.update({ habits: { skills, shots: pair(old.shots, h.shots), turns: pair(old.turns, h.turns), tackles: { won: mix(old.tackles.won, h.tackles.won), lost: mix(old.tackles.lost, h.tackles.lost) } } });
  }
}

/** What an opponent who has watched you would say, with the counts behind it. */
export function habitNotes(h: Habits, nameOf: (id: string) => string): string[] {
  const out: string[] = [];
  const n = (v: number): number => Math.round(v);
  const lean = (what: string, v: { left: number; right: number }): void => {
    const total = v.left + v.right; const top = Math.max(v.left, v.right);
    if (total >= 8 && top / total >= 0.68) out.push(`You ${what} ${v.left > v.right ? 'left' : 'right'} ${n(top)} times out of ${n(total)}. Do the other one.`);
  };
  lean('turn', h.turns); lean('shoot', h.shots);
  const skills = Object.entries(h.skills).sort((a, b) => b[1] - a[1]); const all = skills.reduce((a, [, v]) => a + v, 0);
  if (skills[0] && all >= 10 && skills[0][1] / all > 0.4) out.push(`${nameOf(skills[0][0])} is ${Math.round((skills[0][1] / all) * 100)}% of your skill moves. Anyone will see it coming.`);
  const t = h.tackles.won + h.tackles.lost;
  if (t >= 8 && h.tackles.lost / t > 0.5) out.push(`You miss ${n(h.tackles.lost)} of ${n(t)} tackles. Jockey first, tackle second.`);
  return out;
}
