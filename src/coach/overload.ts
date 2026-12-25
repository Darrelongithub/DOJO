import type { Attempt } from '../contracts/attempt';
import type { ActionDef, Context } from '../contracts/input';
import { isCorrect, isReady } from './mastery';
import type { Note, Report } from './mastery';

export const CHAIN = 'chain';
export const FINISH = 'skill-finish';
export const PRESSURE = 'pressure';
export const LIVES = 3;
/** Fewer than this and chains or pressure would just be the same two moves. */
export const MIN_READY = 3;

/** Runs of moves that belong together in a match. Used when you know every part. */
const PATTERNS: readonly string[][] = [
  ['ground-pass', 'through-pass'], ['pass-and-go', 'through-pass', 'shot'], ['sprint', 'shot'], ['ground-pass', 'sprint', 'finesse-shot'], ['shield', 'ground-pass'],
  ['through-pass', 'sprint', 'shot'], ['curved-run', 'through-pass'], ['pass-and-follow', 'through-pass', 'shot'], ['trigger-run', 'through-pass', 'low-driven-shot'], ['fake-shot', 'finesse-shot'], ['stop-ball', 'driven-ground-pass'], ['call-support', 'ground-pass', 'lob-pass'],
  ['switch-player', 'jockey'], ['jockey', 'standing-tackle'], ['switch-player', 'jockey', 'standing-tackle'], ['sprint-jockey', 'jockey', 'standing-tackle'], ['manual-switch', 'contain'], ['switch-player', 'slide-tackle'],
];

/** Would the pad read the end of one move and the start of the next as a different, two-press move? */
export function clash(a: ActionDef, b: ActionDef, all: readonly ActionDef[]): boolean {
  const x = a.binding;
  if (x.type !== 'press' || x.mods.length) return false;
  const y = b.binding;
  const next = y.type === 'press' && !y.mods.length ? y.button : y.type === 'sequence' ? y.first : y.type === 'state' && y.hold.length === 1 ? y.hold[0] : null;
  if (y.type === 'sequence' && y.first === x.button) return true;
  return all.some((s) => s.binding.type === 'sequence' && s.binding.first === x.button && s.binding.then === next);
}

/** Taps, flicks and L1/R1 holds do not break up a two-press move, so look past them for the last real press. */
function fits(before: readonly ActionDef[], next: ActionDef, all: readonly ActionDef[]): boolean {
  const last = before.findLast((a) => {
    const b = a.binding;
    return b.type === 'press' || b.type === 'sequence' || (b.type === 'state' && !b.hold.every((x) => x === 'l1' || x === 'r1'));
  });
  return !last || !clash(last, next, all);
}

export interface ChainLevel { level: number; length: number; stretch: number }
/** Chains get longer and faster: seven of eight inside the time moves up, three or fewer moves down. */
export function chainLevel(attempts: readonly Attempt[], drill = CHAIN): ChainLevel {
  const levels: [number, number][] = [[2, 1.6], [2, 1.35], [2, 1.15], [3, 1.4], [3, 1.2], [3, 1], [4, 1.15], [4, 1], [4, 0.85]];
  let level = 0;
  let run: boolean[] = [];
  for (const a of attempts) {
    if (a.drillId !== drill || a.result === 'cancelled') continue;
    run.push(a.result === 'hit');
    if (run.length < 8) continue;
    const good = run.slice(-8).filter(Boolean).length;
    if (good >= 7 && level < levels.length - 1) { level++; run = []; } else if (good <= 3 && level > 0) { level--; run = []; }
  }
  const [length, stretch] = levels[level] ?? [2, 1.6];
  return { level: level + 1, length, stretch };
}

export function pickChain(reports: Map<string, Report>, context: Context, length: number, last: string | null, random: () => number): Report[] | null {
  const ready = [...reports.values()].filter((r) => r.skill.action.context === context && isReady(r));
  if (ready.length < MIN_READY) return null;
  const all = [...reports.values()].map((r) => r.skill.action).filter((a) => a.context === context);
  const byId = new Map(ready.map((r) => [r.skill.action.id, r]));
  const real = PATTERNS.filter((p) => p.length === length && p.join('>') !== last).map((p) => p.map((id) => byId.get(id)));
  const known = real.filter((p): p is Report[] => p.every((r, i) =>
    r !== undefined && fits(p.slice(0, i).flatMap((x) => (x ? [x.skill.action] : [])), r.skill.action, all)));
  // Mostly real football, with some random ones so you cannot learn the list.
  if (known.length && random() < 0.65) return known[Math.floor(random() * known.length)] ?? null;
  for (let tries = 0; tries < 60; tries++) {
    const out: Report[] = [];
    while (out.length < length) {
      const pool = ready.filter((r) => r !== out.at(-1) && fits(out.map((x) => x.skill.action), r.skill.action, all));
      const pick = pool[Math.floor(random() * pool.length)];
      if (!pick) break;
      out.push(pick);
    }
    if (out.length === length && out.map((r) => r.skill.action.id).join('>') !== last) return out;
  }
  return null;
}

/** What to do with the half yard a skill buys you. Shooting and passing are always on offer; the rest once you know them. */
const EXITS = ['shot', 'ground-pass', 'finesse-shot', 'low-driven-shot', 'through-pass', 'sprint'];
export function pickFinish(moves: Map<string, Report>, attack: Map<string, Report>, last: string | null, random: () => number): Report[] | null {
  const ready = [...moves.values()].filter(isReady);
  const exits = EXITS.flatMap((id, i) => { const r = attack.get(id); return r && (i < 2 || isReady(r)) ? [r] : []; });
  const pairs = ready.flatMap((m) => exits.map((e) => [m, e])).filter((p) => p.map((r) => r.skill.action.id).join('>') !== last);
  return pairs[Math.floor(random() * pairs.length)] ?? null;
}

/** Later moves can be planned while the first is happening, so they get less time each. */
export function chainTarget(parts: readonly Report[], stretch: number): number {
  return Math.round(parts.reduce((s, r, i) => s + r.paceMs * (i ? 0.7 : 1), 0) * stretch);
}

/** Pressure shrinks the time you get by 6% for every four you survive, down to just under your own best pace. */
export function pressureLimit(r: Report, survived: number): number {
  return Math.round(r.paceMs * Math.max(0.9, 1.7 * Math.pow(0.94, Math.floor(survived / 4))));
}

export function pressureBest(attempts: readonly Attempt[], side: Context | 'moves', exceptSession = ''): number {
  const area = side === 'moves' ? 'dribbling' : side === 'defend' ? 'defending' : 'pad-fluency';
  const by = new Map<string, number>();
  for (const a of attempts) if (a.drillId === PRESSURE && a.area === area && a.result === 'hit' && a.sessionId !== exceptSession) by.set(a.sessionId, (by.get(a.sessionId) ?? 0) + 1);
  return Math.max(0, ...by.values());
}

/** The move that falls apart when it matters: fine when calm, not under pressure. */
export function pressureNote(attempts: readonly Attempt[], reports: Map<string, Report>, nameOf: (id: string) => string): Note | null {
  let worst: { drop: number; note: Note } | null = null;
  for (const [id, r] of reports) {
    if (!isReady(r) || r.accuracy === null) continue;
    const hot = attempts.filter((a) => a.drillId === PRESSURE && a.requestedActionId === id).slice(-20);
    if (hot.length < 8) continue;
    const right = hot.filter(isCorrect).length;
    const drop = r.accuracy - right / hot.length;
    if (drop >= 0.2 && drop > (worst?.drop ?? 0)) worst = { drop, note: { actionId: id, text: `${nameOf(id)}: ${Math.round(r.accuracy * 100)}% when calm, but only ${right} of ${hot.length} under pressure.` } };
  }
  return worst?.note ?? null;
}
