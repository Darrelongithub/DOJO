import type { Tweak } from '../contracts/api';
import { drillSchema } from '../contracts/drill';
import type { Drill } from '../contracts/drill';

const clampTo = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
/** Turns a coach's suggestion into a real drill, or null when it cannot be one. Works from our own drill, so it always has a way to win. */
export function composeDrill(t: Tweak, drills: ReadonlyMap<string, Drill>): Drill | null {
  const base = drills.get(t.basedOn);
  if (!base) return null;
  const attack = base.side === 'home';
  const { ball } = base.scenario;
  const extra = t.extraDefenders.slice(0, 3).map((p) => ({ x: clampTo(p.x, -50, 50), y: clampTo(p.y, -32, 32) }))
    // Nobody may start on top of the ball.
    .filter((p) => Math.hypot(p.x - ball.x, p.y - ball.y) > 4)
    .map((pos) => ({ team: attack ? 'away' as const : 'home' as const, pos, behaviour: attack ? 'press' as const : 'mark' as const, from: 1 }));
  const p = drillSchema.safeParse({
    ...base, id: `coach-${base.id}`.slice(0, 60), title: t.title.trim().slice(0, 80) || base.title, prerequisites: [],
    reps: Math.round(clampTo(t.reps, 4, 15)), timeLimitS: clampTo(t.timeLimitS, Math.max(3, base.timeLimitS * 0.6), base.timeLimitS * 1.6),
    scenario: { ...base.scenario, players: [...base.scenario.players, ...extra].slice(0, 22) },
  });
  return p.success ? p.data : null;
}
