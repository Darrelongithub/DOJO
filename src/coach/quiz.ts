import { SCENES, TACTIC_QUESTIONS } from '../config/questions';
import type { Scene, TacticQuestion } from '../config/questions';
import type { Attempt } from '../contracts/attempt';
import type { Button } from '../contracts/input';
import { DECIDE, TACTICS_QUIZ } from './areas';
import { TACTICS } from './tactics';

export const KEYS = ['triangle', 'circle', 'cross', 'square'] as const;
export type Key = (typeof KEYS)[number];
export interface Question { id: string; ask: string; why: string; scene: Scene | null; /** Answers in button order, or null when you answer on the D-pad. */ options: readonly string[] | null; right: string }
export type QuizState = { kind: 'ask'; q: Question; since: number } | { kind: 'verdict'; q: Question; good: boolean; picked: string | null; at: number } | { kind: 'finished' };

/** Ones you got wrong come back first, then the ones you have seen least. */
export function order<T extends { id: string }>(all: readonly T[], attempts: readonly Attempt[], drillId: string, random: () => number): T[] {
  const score = new Map(all.map((q) => [q.id, 0]));
  for (const a of attempts) if (a.drillId === drillId && a.requestedActionId && score.has(a.requestedActionId)) score.set(a.requestedActionId, a.result === 'hit' ? (score.get(a.requestedActionId) ?? 0) + 1 : -1);
  return [...all].map((q) => ({ q, v: (score.get(q.id) ?? 0) + random() * 0.9 })).sort((a, b) => a.v - b.v).map((x) => x.q);
}

interface Hooks { record: (a: Attempt) => void; id: () => string; wallClock: () => number; random: () => number }

/** Asks, times, marks. The screen decides when to move on. */
export class Quiz {
  state: QuizState = { kind: 'finished' };
  done: Attempt[] = [];
  readonly drillId: string;
  readonly total: number;
  private readonly list: (Scene | TacticQuestion)[];
  private readonly sessionId: string;
  constructor(readonly kind: 'decide' | 'tactics', readonly level: number, total: number, history: readonly Attempt[], private readonly hooks: Hooks) {
    this.drillId = kind === 'decide' ? DECIDE : TACTICS_QUIZ;
    this.sessionId = hooks.id();
    this.list = kind === 'decide' ? order(SCENES.map((s) => ({ ...s, id: s.drill.id })), history, DECIDE, hooks.random) : order(TACTIC_QUESTIONS, history, TACTICS_QUIZ, hooks.random);
    this.total = Math.min(total, this.list.length);
  }
  /** Reading time at level 1, a glance at level 10. */
  get limitMs(): number { return Math.round((this.kind === 'decide' ? 9000 : 10_000) * (1 - (this.level - 1) * 0.075)); }

  next(t: number): void {
    const item = this.list[this.done.length];
    if (!item || this.done.length >= this.total) { this.state = { kind: 'finished' }; return; }
    this.state = { kind: 'ask', since: t, q: this.build(item) };
  }
  private build(item: Scene | TacticQuestion): Question {
    const scene = 'drill' in item ? item : null;
    const base = { id: scene ? scene.drill.id : (item as TacticQuestion).id, ask: item.ask, why: item.why, scene };
    if ('tactic' in item) return { ...base, options: null, right: item.tactic };
    const options = [...item.options].map((o) => ({ o, v: this.hooks.random() })).sort((a, b) => a.v - b.v).map((x) => x.o);
    return { ...base, options, right: item.options[0] };
  }

  tick(t: number): void { if (this.state.kind === 'ask' && t - this.state.since > this.limitMs) this.mark(t, null); }
  press(t: number, b: Button): void {
    const s = this.state;
    if (s.kind !== 'ask' || !s.q.options) return;
    const i = (KEYS as readonly string[]).indexOf(b);
    const o = s.q.options[i];
    if (i >= 0 && o !== undefined) this.mark(t, o);
  }
  /** From the D-pad reader. */
  tactic(t: number, id: string): void { if (this.state.kind === 'ask' && !this.state.q.options) this.mark(t, id); }

  private mark(t: number, picked: string | null): void {
    const s = this.state;
    if (s.kind !== 'ask') return;
    const good = picked === s.q.right;
    const a: Attempt = {
      v: 1, id: this.hooks.id(), sessionId: this.sessionId, at: Math.round(this.hooks.wallClock()), drillId: this.drillId, area: this.kind === 'decide' ? 'decisions' : 'tactics', requestedActionId: s.q.id, performedActionId: picked,
      result: good ? 'hit' : picked === null ? 'missed' : 'wrong', responseMs: Math.round(t - s.since), power: null, targetPower: null, targetMs: this.limitMs, level: this.level, note: good ? null : `${picked === null ? 'Too slow' : 'Wrong'}: ${s.q.ask}`.slice(0, 120), hinted: false, nearMiss: null, inputs: [],
    };
    this.done.push(a); this.hooks.record(a);
    this.state = { kind: 'verdict', q: s.q, good, picked, at: t };
  }
}
export const tacticName = (id: string | null): string => TACTICS.find((t) => t.id === id)?.name ?? id ?? 'nothing';
