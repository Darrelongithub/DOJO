import type { ActionDef, Context, ControlPreset, NearMissReason } from '../contracts/input';
import type { Attempt } from '../contracts/attempt';
import type { LibraryMove } from '../config/library';
import type { Move } from '../config/moves';

export const FORGE = 'combo-forge';
const WINDOW = 20;
const PASS = 0.9;
const DAY = 86_400_000;
/** Solid skills come back after two days, automatic ones after a week. */
const REVIEW_DAYS = { solid: 2, automatic: 7 } as const;
const MAX_LEARNING = 4;
/** What a match asks for most comes first. Anything not listed follows in preset order. */
const FIRST = ['ground-pass', 'shot', 'sprint', 'through-pass', 'lob-pass', 'finesse-shot', 'jockey', 'switch-player', 'standing-tackle', 'contain', 'sprint-jockey'];
const rank = (id: string): number => { const i = FIRST.indexOf(id); return i < 0 ? FIRST.length : i; };

export type SkillState = 'locked' | 'learning' | 'solid' | 'automatic';
export interface Skill { action: ActionDef; needs: string[]; targetMs: number }
export interface Report {
  skill: Skill;
  state: SkillState;
  /** Tries without a hint, all time. */
  tries: number;
  /** Over the last 20 tries without a hint; null before the first. */
  accuracy: number | null;
  medianMs: number | null;
  /** The time you are being pushed towards right now. */
  paceMs: number;
  due: boolean;
  /** What you usually do instead, and the usual reason, over recent tries. */
  mixUp: { actionId: string; count: number; of: number } | null;
  slip: { reason: NearMissReason; count: number; medianMs: number } | null;
}

/** The skill tree falls out of the controls: learn the plain button, then its modifiers, then its two-step moves. */
export function buildSkills(preset: ControlPreset, baseMs: number): Skill[] {
  const plain = (c: Context, button: string): string[] =>
    preset.actions.filter((a) => a.context === c && a.binding.type === 'press' && a.binding.button === button && !a.binding.mods.length).map((a) => a.id);
  return preset.actions.map((action) => {
    const b = action.binding;
    const c = action.context;
    switch (b.type) {
      case 'press': {
        if (!b.mods.length) return { action, needs: [], targetMs: baseMs };
        const single = b.mods.length < 2 ? [] : preset.actions.filter((a) => a.context === c && a.binding.type === 'press' && a.binding.button === b.button && a.binding.mods.length === 1).map((a) => a.id);
        return { action, needs: [...plain(c, b.button), ...single], targetMs: baseMs + 150 * b.mods.length };
      }
      case 'sequence': return { action, needs: [...new Set([...plain(c, b.first), ...plain(c, b.then)])], targetMs: baseMs + 350 };
      case 'state': return { action, needs: [], targetMs: baseMs + b.minHoldMs + 100 * (b.hold.length - 1) };
      default: return { action, needs: [], targetMs: baseMs + 100 };
    }
  });
}

/** Skill moves in the same shape, so they get the same targets, reviews and pressure. The game decides nothing here: times are our starting guess. */
export function buildMoves(moves: readonly Move[], baseMs: number): Skill[] {
  return moves.map((m) => moveSkill(m, baseMs + stickMs(m.code, m.mods.length)));
}
function stickMs(code: string, mods: number): number {
  const parts = code.replace('O', 'URDLU').split(',');
  const sweeps = parts.reduce((n, p) => n + p.replace(/[l_]/g, '').length - 1, 0);
  return (parts.length - 1) * 200 + sweeps * 130 + (code.includes('_') ? 200 : 0) + (mods ? 120 : 0);
}
const moveSkill = (m: { id: string; name: string }, targetMs: number): Skill => ({ action: { id: m.id, name: m.name, context: 'attack', binding: { type: 'rightStick' }, power: false }, needs: [], targetMs });

/** The whole catalogue. A guided move keeps its id and its target, so progress counts in both places. */
export function buildLibrary(moves: readonly LibraryMove[], baseMs: number): Skill[] {
  return moves.map((m) => {
    const w = m.ways[0];
    const extra = !w ? 0 : w.kind === 'stick' ? stickMs(w.codes[0] ?? '', w.mods.length)
      : w.kind === 'fake' ? 250 + (w.mods.length ? 120 : 0) + (w.aim ? 100 : 0)
      : w.kind === 'click' ? w.times * 100 + (w.mods.length ? 120 : 0) + (w.pull ? 150 : 0)
      : w.kind === 'shoulders' ? 250 : 350;
    return moveSkill(m, baseMs + extra);
  });
}

export function median(v: number[]): number | null {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}
export function isCorrect(a: Attempt): boolean { return a.result === 'hit' || a.result === 'slow'; }
const times = (list: readonly Attempt[]): number[] => list.flatMap((a) => (isCorrect(a) && a.responseMs !== null ? [a.responseMs] : []));

function passes(window: Attempt[], targetMs: number): boolean {
  if (window.length < WINDOW || window.filter(isCorrect).length < WINDOW * PASS) return false;
  const m = median(times(window));
  return m !== null && m <= targetMs;
}

const BLOCK = 10;
/**
 * Progressive overload. Starts from your own speed, then after every ten hint-free tries:
 * eight or more right and inside the target tightens it 7%, four or fewer eases it 7%.
 * Solid still means the fixed base target, so getting faster never takes a skill away from you.
 */
export function pace(tries: readonly Attempt[], baseMs: number): number {
  const keep = (v: number): number => Math.max(baseMs * 0.5, Math.min(baseMs * 2, v));
  if (tries.length < BLOCK) return Math.round(baseMs * 1.5);
  const start = median(times(tries.slice(0, BLOCK)));
  let target = keep(start === null ? baseMs * 2 : start * 0.97);
  for (let i = BLOCK; i + BLOCK <= tries.length; i += BLOCK) {
    let good = 0;
    for (let j = i; j < i + BLOCK; j++) { const a = tries[j]; if (a && isCorrect(a) && a.responseMs !== null && a.responseMs <= target) good++; }
    target = keep(good >= 8 ? target * 0.93 : good <= 4 ? target * 1.07 : target);
  }
  return Math.round(target);
}

/** Known well enough to be used under pressure and in chains. */
export function isReady(r: Report): boolean { return r.tries >= 10 && (r.accuracy ?? 0) >= 0.8; }

export function reportAll(skills: Skill[], attempts: readonly Attempt[], now: number): Map<string, Report> {
  const by = new Map<string, Attempt[]>();
  for (const a of attempts) {
    if (a.drillId !== FORGE || a.hinted || a.result === 'cancelled' || a.requestedActionId === null) continue;
    const l = by.get(a.requestedActionId);
    if (l) l.push(a); else by.set(a.requestedActionId, [a]);
  }
  const firstSolid = new Map<string, number>();
  for (const s of skills) {
    const l = by.get(s.action.id) ?? [];
    for (let i = WINDOW; i <= l.length; i++) if (passes(l.slice(i - WINDOW, i), s.targetMs)) { firstSolid.set(s.action.id, l[i - 1]?.at ?? now); break; }
  }
  return new Map(skills.map((skill) => {
    const id = skill.action.id;
    const all = by.get(id) ?? [];
    const recent = all.slice(-WINDOW);
    const since = firstSolid.get(id);
    const lastAt = all.at(-1)?.at ?? 0;
    // Once earned, a prerequisite stays earned: a bad day must not lock you out of things you were already training.
    const unlocked = all.length > 0 || skill.needs.every((n) => firstSolid.has(n));
    let state: SkillState = unlocked ? 'learning' : 'locked';
    if (passes(recent, skill.targetMs)) {
      state = since !== undefined && all.filter((a) => a.at >= since + REVIEW_DAYS.solid * DAY).length >= 5 ? 'automatic' : 'solid';
    }
    const due = (state === 'solid' || state === 'automatic') && now - lastAt >= REVIEW_DAYS[state] * DAY;

    const wrong = recent.filter((a) => a.result === 'wrong');
    const tally = new Map<string, number>();
    for (const a of wrong) if (a.performedActionId) tally.set(a.performedActionId, (tally.get(a.performedActionId) ?? 0) + 1);
    const top = [...tally].sort((a, b) => b[1] - a[1])[0];
    const slips = new Map<NearMissReason, number[]>();
    for (const a of recent) if (a.nearMiss) slips.set(a.nearMiss.reason, [...(slips.get(a.nearMiss.reason) ?? []), a.nearMiss.ms]);
    const slip = [...slips].sort((a, b) => b[1].length - a[1].length)[0];
    return [id, {
      skill, state, tries: all.length, due,
      accuracy: recent.length ? recent.filter(isCorrect).length / recent.length : null,
      medianMs: median(times(recent)),
      paceMs: pace(all, skill.targetMs),
      mixUp: top ? { actionId: top[0], count: top[1], of: recent.length } : null,
      slip: slip ? { reason: slip[0], count: slip[1].length, medianMs: Math.round(median(slip[1]) ?? 0) } : null,
    }];
  }));
}

/** How much each skill wants practice right now. Zero means leave it out. */
export function weights(reports: Map<string, Report>, context: Context): Map<string, number> {
  const mine = [...reports.values()].filter((r) => r.skill.action.context === context);
  // A few new things at a time, finishing what was started before opening more.
  const learning = mine.filter((r) => r.state === 'learning').sort((a, b) => Number(b.tries > 0) - Number(a.tries > 0) || rank(a.skill.action.id) - rank(b.skill.action.id));
  const focus = new Set(learning.slice(0, MAX_LEARNING).map((r) => r.skill.action.id));
  const out = new Map<string, number>();
  for (const r of mine) {
    const id = r.skill.action.id;
    if (r.state === 'locked' || (r.state === 'learning' && !focus.has(id))) { out.set(id, 0); continue; }
    if (r.state !== 'learning') { out.set(id, r.due ? 4 : r.state === 'solid' ? 0.4 : 0.15); continue; }
    const slow = r.medianMs === null ? 0 : Math.min(2, Math.max(0, r.medianMs / r.paceMs - 1));
    out.set(id, 2 + (r.accuracy === null ? 0 : (1 - r.accuracy) * 6) + slow * 2);
  }
  // Two things you mix up need to be practised against each other.
  for (const r of mine) {
    if (!r.mixUp || r.mixUp.count < 2) continue;
    const other = out.get(r.mixUp.actionId);
    if (other !== undefined && reports.get(r.mixUp.actionId)?.state !== 'locked') out.set(r.mixUp.actionId, other + Math.min(2, r.mixUp.count * 0.5));
  }
  return out;
}

export function pickSkill(w: Map<string, number>, last: string | null, random: () => number): string | null {
  const live = [...w].filter(([, v]) => v > 0);
  const pool = live.length > 1 ? live.filter(([id]) => id !== last) : live;
  let r = random() * pool.reduce((s, [, v]) => s + v, 0);
  for (const [id, v] of pool) { r -= v; if (r <= 0) return id; }
  return pool.at(-1)?.[0] ?? null;
}

/** Full hint for a new skill, a late one once you are getting it, none when you clearly know it. */
export function hintDelay(attempts: readonly Attempt[], actionId: string): number | null {
  const l: Attempt[] = [];
  for (let i = attempts.length - 1; i >= 0 && l.length < 8; i--) { const a = attempts[i]; if (a?.drillId === FORGE && a.requestedActionId === actionId && a.result !== 'cancelled') l.push(a); }
  if (l.length < 3) return 0;
  const good = l.filter(isCorrect).length / l.length;
  if (l.length >= 5 && good >= 0.8) return null;
  return good >= 0.5 ? 1500 : 0;
}

export interface Note { actionId: string; text: string }

/** Rule-based coaching. Every sentence quotes logged numbers; with too little data it says nothing. */
export function notes(reports: Map<string, Report>, nameOf: (id: string) => string): Note[] {
  const out: { score: number; note: Note }[] = [];
  for (const r of reports.values()) {
    const id = r.skill.action.id;
    const name = nameOf(id);
    const n = Math.min(r.tries, WINDOW);
    if (n < 5 || r.accuracy === null) continue;
    const wrong = Math.round((1 - r.accuracy) * n);
    if (r.accuracy < 0.9) {
      let text = `${name}: ${wrong} of your last ${n} went wrong.`;
      if (r.mixUp && r.mixUp.count >= 2) text += ` ${r.mixUp.count} came out as ${nameOf(r.mixUp.actionId)}.`;
      if (r.slip && r.slip.count >= 2) text += ` ${FIX[r.slip.reason](r.slip.medianMs, r.slip.count)}`;
      out.push({ score: 2 + (1 - r.accuracy) * 3, note: { actionId: id, text } });
    } else if (r.medianMs !== null && r.medianMs > r.skill.targetMs) {
      out.push({ score: 1 + r.medianMs / r.skill.targetMs, note: { actionId: id, text: `${name}: you know it, but it takes ${Math.round(r.medianMs)} ms. Target is ${r.skill.targetMs}.` } });
    } else if (r.due) out.push({ score: 1.5, note: { actionId: id, text: `${name}: due a check. You have not done it for a while.` } });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.note);
}
const FIX: Record<NearMissReason, (ms: number, n: number) => string> = {
  'late-modifier': (ms, n) => `The modifier was late ${n} times, by about ${ms} ms. Hold it first, then press.`,
  'early-release': (_, n) => `You let the modifier go before the button ${n} times. Keep it down.`,
  'slow-sequence': (ms, n) => `The second press was too slow ${n} times, by about ${ms} ms.`,
  'no-direction': (_, n) => `You forgot the left stick ${n} times.`,
};
