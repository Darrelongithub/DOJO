import type { Attempt } from '../contracts/attempt';
import { CONCEDED, LADDER } from '../contracts/progress';
import type { JournalEntry, ProgressData } from '../contracts/progress';
import { SKILL_AREAS } from '../contracts/drill';
import { AREA_NAMES, DECIDE, TACTICS_QUIZ } from './areas';
import type { AreaReport, SkillArea } from './areas';
import { worked } from './levels';
import { isCorrect, median } from './mastery';

const DAY = 86_400_000;
export type Block =
  | { kind: 'hands'; side: 'attack' | 'defend' | 'moves'; drill: 'combos' | 'pressure' | 'essential'; why: string }
  | { kind: 'drill'; id: string; why: string }
  | { kind: 'quiz'; quiz: 'decide' | 'tactics'; why: string }
  | { kind: 'situation'; id: string; why: string };
/** Roughly, including the walk between them. */
const MINUTES = 2.5;

/** The opponent is a human, so what stops humans counts for more. */
const MATTERS: Record<SkillArea, number> = { 'pad-fluency': 1, 'first-touch': 1, passing: 1.25, dribbling: 0.9, finishing: 1.1, crossing: 0.75, defending: 1.5, 'keeper-penalties': 0.7, 'set-pieces': 0.7, decisions: 1.25, tactics: 0.7, composure: 1 };

export function concededAreas(journal: readonly JournalEntry[], last = 5): Map<SkillArea, number> {
  const out = new Map<SkillArea, number>();
  for (const j of journal.slice(-last)) for (const c of j.conceded) { const a = CONCEDED[c][1]; out.set(a, (out.get(a) ?? 0) + 1); }
  return out;
}

export interface Priority { area: SkillArea; score: number; why: string }
/** What to work on, with the number that says so. */
export function priorities(areas: Map<SkillArea, AreaReport>, journal: readonly JournalEntry[], now: number): Priority[] {
  const leaks = concededAreas(journal);
  return SKILL_AREAS.map((area) => {
    const r = areas.get(area);
    const level = r?.level ?? 0;
    const leak = leaks.get(area) ?? 0;
    const days = r?.lastAt ? (now - r.lastAt) / DAY : null;
    const score = ((10 - level) / 10) * MATTERS[area] + leak * 0.25 + (days === null ? 0.15 : Math.min(0.2, days * 0.03));
    const worst = r?.units.filter((u) => u.why && u.tries >= 4).sort((a, b) => (a.recent ?? 1) - (b.recent ?? 1))[0];
    const why = leak ? `${leak} of the goals in your last ${Math.min(5, journal.length)} real matches came from this.`
      : !r?.tries ? 'Not trained yet.' : worst?.why ? `${worst.title}: "${worst.why.text}" ${worst.why.count} times lately.` : `Level ${level.toFixed(1)} of 9.`;
    return { area, score, why };
  }).sort((a, b) => b.score - a.score);
}

/** The block that trains an area right now. `turn` walks through its drills. */
export function blockFor(area: SkillArea, areas: Map<SkillArea, AreaReport>, why: string, turn: number, benched: Record<string, number> = {}, handsReady = false): Block {
  if (area === 'pad-fluency') return { kind: 'hands', side: turn % 2 ? 'defend' : 'attack', drill: 'combos', why };
  if (area === 'decisions') return { kind: 'quiz', quiz: DECIDE, why };
  if (area === 'tactics') return { kind: 'quiz', quiz: TACTICS_QUIZ, why };
  const units = (areas.get(area)?.units ?? []).filter((u) => u.open);
  const list = units.filter((u) => !(u.id in benched));
  // Weakest first, then the next one along.
  const sorted = (list.length ? list : units).sort((a, b) => a.level - b.level || a.tries - b.tries);
  if (area === 'dribbling' && turn % 2 === 1) return { kind: 'hands', side: 'moves', drill: handsReady ? 'pressure' : 'essential', why };
  const u = sorted[turn % Math.max(1, sorted.length)];
  if (!u) return { kind: 'hands', side: 'attack', drill: 'combos', why };
  return area === 'composure' ? { kind: 'situation', id: u.id, why } : { kind: 'drill', id: u.id, why };
}

export interface PlanInput { minutes: number; areas: Map<SkillArea, AreaReport>; journal: readonly JournalEntry[]; benched: Record<string, number>; pressureOpen: Record<'attack' | 'defend', boolean>; now: number }
const same = (a: Block, b: Block): boolean => JSON.stringify({ ...a, why: '' }) === JSON.stringify({ ...b, why: '' });
/** Warm-up, two weak skills, one review, one pressure round. Longer sessions add more of the two weak ones. */
export function planSession(o: PlanInput): Block[] {
  const list = priorities(o.areas, o.journal, o.now).filter((p) => p.area !== 'pad-fluency');
  const [a, b] = list;
  if (!a || !b) return [];
  const slots = Math.max(4, Math.round(o.minutes / MINUTES));
  const out: Block[] = [{ kind: 'hands', side: a.area === 'defending' ? 'defend' : 'attack', drill: 'combos', why: 'Warm-up.' }];
  for (let i = 0; i < slots - 3; i++) {
    const p = i % 2 ? b : a;
    // The same set twice only when nothing else is open: another area teaches more than a rerun.
    const options = [p, p === a ? b : a, ...list.slice(2)].flatMap((x) => [0, 1, 2, 3].map((k) => blockFor(x.area, o.areas, x.why, Math.floor(i / 2) + k, o.benched)));
    const fresh = options.find((x) => !out.some((y) => same(x, y)));
    out.push(fresh ?? blockFor(p.area, o.areas, p.why, Math.floor(i / 2), o.benched));
  }
  if (slots === 4) out.push(blockFor(b.area, o.areas, b.why, 0, o.benched));
  // Something you are already good at, before it rusts.
  const review = [...o.areas.values()].filter((r) => r.tries && r.area !== a.area && r.area !== b.area && r.area !== 'pad-fluency').sort((x, y) => x.lastAt - y.lastAt)[0];
  if (review) { const days = Math.floor((o.now - review.lastAt) / DAY); out.push(blockFor(review.area, o.areas, days >= 1 ? `Review. Last trained ${days} ${days === 1 ? 'day' : 'days'} ago.` : 'Review.', 0, o.benched)); }
  const side = o.pressureOpen.defend ? 'defend' : 'attack';
  if (o.pressureOpen[side] && a.area !== 'composure') out.push({ kind: 'hands', side, drill: 'pressure', why: 'Pressure round.' });
  else out.push({ ...blockFor('composure', o.areas, 'Pressure round.', 0, o.benched) });
  return out;
}

// ---------- match night ----------
const TASKS: { id: string; area: SkillArea; text: string }[] = [
  { id: 'hw-jockey', area: 'defending', text: 'Defend one whole half with only jockey and standing tackle. No slides.' },
  { id: 'hw-switch', area: 'defending', text: 'Switch player before you chase, every time.' },
  { id: 'hw-second', area: 'defending', text: 'Never pull a centre back out of the line. Use a midfielder.' },
  { id: 'hw-three', area: 'passing', text: 'Make three passes before every attack.' },
  { id: 'hw-early', area: 'passing', text: 'Pass before anyone reaches you, ten times.' },
  { id: 'hw-one', area: 'dribbling', text: 'Use one skill move you trained, at least three times, two steps before the defender.' },
  { id: 'hw-shield', area: 'first-touch', text: 'When you are stuck, hold L2 and pass back instead of turning.' },
  { id: 'hw-inside', area: 'finishing', text: 'Only shoot from inside the box, with half power.' },
  { id: 'hw-corner', area: 'finishing', text: 'Score one finesse shot from inside the box.' },
  { id: 'hw-cut', area: 'crossing', text: 'Get to the byline and cut it back instead of crossing.' },
  { id: 'hw-short', area: 'set-pieces', text: 'Take every throw-in short and keep the ball.' },
  { id: 'hw-pen', area: 'keeper-penalties', text: 'If it goes to penalties, wait for the run-up before you dive.' },
  { id: 'hw-look', area: 'decisions', text: 'Before every pass, find the free man on the other side.' },
  { id: 'hw-sit', area: 'tactics', text: 'When you lead after 75 minutes, press D-pad right then left for Defending.' },
  { id: 'hw-calm', area: 'composure', text: 'After you concede, keep the ball for five passes from kick-off.' },
  { id: 'hw-pad', area: 'pad-fluency', text: 'Use a driven pass (R1 + Cross) five times.' },
];
/** Two or three things to try at your mate's, picked from your weak spots. The same task does not come twice running. */
export function homework(list: readonly Priority[], last: ProgressData['homework'], now: number): NonNullable<ProgressData['homework']> {
  const old = new Set(last?.tasks.map((t) => t.id));
  const picked: (typeof TASKS)[number][] = [];
  for (const p of list) { const t = TASKS.find((x) => x.area === p.area && !old.has(x.id)); if (t && picked.length < 3) picked.push(t); }
  return { at: now, tasks: picked.map((t) => ({ ...t, done: null })) };
}

/** Up only on repeated results: three wins in your last four at this difficulty. Down after four straight defeats. */
export function ladderStep(current: ProgressData['ladder'], journal: readonly JournalEntry[]): { move: -1 | 0 | 1; wins: number; of: number } {
  const here = journal.filter((j) => j.kind === 'ai' && j.difficulty === current).slice(-4);
  const wins = here.filter((j) => j.us > j.them).length;
  const i = LADDER.indexOf(current);
  const move = wins >= 3 && i < LADDER.length - 1 ? 1 : here.length === 4 && here.every((j) => j.us < j.them) && i > 0 ? -1 : 0;
  return { move, wins, of: here.length };
}

// ---------- weekly report ----------
export interface Weekly { reps: number; days: number; up: { area: SkillArea; from: number; to: number }[]; flat: SkillArea[]; reaction: { now: number; before: number } | null; transfer: { area: SkillArea; before: number; now: number; matches: number; verdict: 'showing' | 'not-showing' | 'unclear' }[]; matches: { won: number; drawn: number; lost: number } }

const share = (list: readonly Attempt[]): number => list.filter(worked).length / Math.max(1, list.length);
/** This week against the one before, and whether trained areas leak fewer goals in real matches. */
export function weekly(attempts: readonly Attempt[], journal: readonly JournalEntry[], now: number): Weekly {
  const week = attempts.filter((a) => a.at > now - 7 * DAY);
  const before = attempts.filter((a) => a.at <= now - 7 * DAY && a.at > now - 14 * DAY);
  const mean = (list: readonly Attempt[]): number => { const l = list.flatMap((a) => (a.level !== null && a.level !== undefined && worked(a) ? [a.level] : [])); return l.length ? l.reduce((x, y) => x + y, 0) / l.length : 0; };
  const up: Weekly['up'] = []; const flat: SkillArea[] = [];
  for (const area of SKILL_AREAS) {
    const now7 = week.filter((a) => a.area === area); const old = before.filter((a) => a.area === area);
    if (now7.length < 8 || old.length < 8) continue;
    // Levels where there are levels, hit rate everywhere else.
    const to = mean(now7) || share(now7) * 10; const from = mean(old) || share(old) * 10;
    if (to - from >= 0.4) up.push({ area, from, to }); else flat.push(area);
  }
  const time = (l: readonly Attempt[]): number | null => { const t = l.flatMap((a) => (a.drillId === 'combo-forge' && isCorrect(a) && a.responseMs !== null ? [a.responseMs] : [])); return t.length >= 10 ? median(t) : null; };
  const t1 = time(week); const t0 = time(before);

  // Goals let in per match, by cause: matches before you trained it against matches since.
  const transfer: Weekly['transfer'] = [];
  for (const area of new Set(Object.values(CONCEDED).map((c) => c[1]))) {
    const mine = attempts.filter((a) => a.area === area);
    const first = mine[0]?.at;
    if (first === undefined || mine.length < 20) continue;
    const rate = (l: readonly JournalEntry[]): number => l.reduce((n, j) => n + j.conceded.filter((c) => CONCEDED[c][1] === area).length, 0) / Math.max(1, l.length);
    const late = journal.filter((j) => j.at > Math.max(first + 7 * DAY, now - 21 * DAY)); const early = journal.filter((j) => j.at <= first + 7 * DAY);
    const enough = late.length >= 2 && early.length >= 2;
    transfer.push({ area, before: rate(early), now: rate(late), matches: late.length, verdict: !enough ? 'unclear' : rate(late) < rate(early) * 0.8 ? 'showing' : now - first >= 14 * DAY ? 'not-showing' : 'unclear' });
  }
  const recent = journal.filter((j) => j.at > now - 7 * DAY);
  return {
    reps: week.length, days: new Set(week.map((a) => new Date(a.at).toDateString())).size, up, flat, reaction: t1 !== null && t0 !== null ? { now: t1, before: t0 } : null, transfer,
    matches: { won: recent.filter((j) => j.us > j.them).length, drawn: recent.filter((j) => j.us === j.them).length, lost: recent.filter((j) => j.us < j.them).length },
  };
}
export function weeklyLines(w: Weekly): string[] {
  if (!w.reps) return ['No reps this week, so there is nothing to report.'];
  const out = [`${w.reps} reps on ${w.days} ${w.days === 1 ? 'day' : 'days'}.`];
  for (const u of w.up) out.push(`${AREA_NAMES[u.area]} went from ${u.from.toFixed(1)} to ${u.to.toFixed(1)}.`);
  if (w.flat.length) out.push(`No movement: ${w.flat.map((a) => AREA_NAMES[a]).join(', ')}.`);
  if (w.reaction) out.push(`Buttons take you ${Math.round(w.reaction.now)} ms, ${Math.round(w.reaction.before)} the week before.`);
  for (const t of w.transfer) {
    if (t.verdict === 'showing') out.push(`${AREA_NAMES[t.area]} is showing in real matches: ${t.before.toFixed(1)} goals a match from it before, ${t.now.toFixed(1)} now.`);
    if (t.verdict === 'not-showing') out.push(`${AREA_NAMES[t.area]} is not showing in real matches yet: ${t.now.toFixed(1)} goals a match, ${t.before.toFixed(1)} before. Your plan switches to another drill for it.`);
  }
  if (!w.transfer.some((t) => t.verdict !== 'unclear')) out.push('Not enough real matches logged to say what carries over. Log your next match night.');
  return out;
}
/** Two weeks without transfer: rest the drill you did most in that area and use another. */
export function bench(w: Weekly, attempts: readonly Attempt[], areas: Map<SkillArea, AreaReport>, old: Record<string, number>, now: number): Record<string, number> {
  const out = Object.fromEntries(Object.entries(old).filter(([, at]) => now - at < 21 * DAY));
  for (const t of w.transfer) {
    if (t.verdict !== 'not-showing') continue;
    const units = areas.get(t.area)?.units ?? [];
    if (units.length < 2 || units.some((u) => u.id in out)) continue;
    const count = (id: string): number => attempts.filter((a) => a.drillId === id && a.at > now - 14 * DAY).length;
    const most = [...units].sort((a, b) => count(b.id) - count(a.id))[0];
    if (most) out[most.id] = now;
  }
  return out;
}
