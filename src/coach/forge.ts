import type { Attempt } from '../contracts/attempt';
import type { Facing } from '../config/moves';
import type { ActionDef, InputEvent } from '../contracts/input';
import type { Skill } from './mastery';
import { FORGE } from './mastery';

/** Long enough for a late-modifier report to arrive before the verdict. */
const VERDICT_MS = 140;
/** After the first half of a two-step move is let go, how long the second half may take. */
const SECOND_MS = 700;

export interface Question { steps: Skill[]; hintDelay: number | null; targetMs: number; limitMs: number; facing?: Facing }
export type ForgeState =
  | { kind: 'idle' }
  | { kind: 'gap'; until: number }
  | { kind: 'ask'; q: Question; step: number; shownAt: number | null }
  | { kind: 'verdict'; q: Question; step: number; attempt: Attempt; until: number }
  | { kind: 'finished' };

export interface SetOptions {
  drill: string;
  /** Reps in the set, or Infinity to go until the lives run out. */
  total: number;
  lives: number;
  /** How long the pad must be let go before the next question. */
  neutralMs: number;
  goodMs: number;
  badMs: number;
  area?: Attempt['area'];
}
export const CALM: SetOptions = { drill: FORGE, total: 20, lives: Infinity, neutralMs: 250, goodMs: 550, badMs: 1900 };

interface Hooks {
  next: (last: string | null) => Question | null;
  record: (a: Attempt) => void;
  id: () => string;
  wallClock: () => number;
}

/** One set of "perform the named moves". Single moves, chains and pressure rounds are the same thing with different options. */
export class Forge {
  state: ForgeState = { kind: 'idle' };
  done: Attempt[] = [];
  opts: SetOptions = CALM;
  lives = Infinity;
  sessionId = '';
  private actions = new Map<string, ActionDef>();
  private active = new Map<number, string>();
  private neutralSince: number | null = null;
  private wrong: { at: number; actionId: string } | null = null;
  private miss: Attempt['nearMiss'] = null;
  private inputs: Attempt['inputs'] = [];

  constructor(private readonly hooks: Hooks) {}

  start(t: number, actions: ActionDef[], opts: SetOptions = CALM): void {
    this.actions = new Map(actions.map((a) => [a.id, a]));
    this.done = []; this.opts = opts; this.lives = opts.lives; this.sessionId = this.hooks.id();
    this.neutralSince = null; this.active.clear();
    this.state = { kind: 'gap', until: t + 900 };
  }
  stop(): void { this.state = { kind: 'idle' }; }
  get survived(): number { return this.done.filter((a) => a.result === 'hit').length; }

  hintVisible(t: number): boolean {
    const s = this.state;
    return s.kind === 'verdict' || (s.kind === 'ask' && s.q.hintDelay !== null && s.shownAt !== null && t - s.shownAt >= s.q.hintDelay);
  }

  /** Once per drawn frame. `neutral` means nothing is held, so the last answer cannot leak into the next question. */
  frame(t: number, neutral: boolean): void {
    if (!neutral) this.neutralSince = null; else this.neutralSince ??= t;
    const s = this.state;
    if (s.kind === 'ask') {
      // The clock starts the frame after drawing, when the words are really on screen.
      if (s.shownAt === null) { s.shownAt = t; return; }
      if (this.wrong && t >= this.wrong.at) this.finish(t, 'wrong', this.wrong.actionId, null);
      else if (t - s.shownAt >= s.q.limitMs && (!this.wrong || this.wrong.at === Infinity)) this.finish(t, 'missed', null, null);
      return;
    }
    if ((s.kind !== 'gap' && s.kind !== 'verdict') || t < s.until) return;
    if (this.done.length >= this.opts.total || this.lives <= 0) { this.state = { kind: 'finished' }; return; }
    if (this.neutralSince === null || t - this.neutralSince < this.opts.neutralMs) return;
    const q = this.hooks.next(this.done.at(-1)?.requestedActionId ?? null);
    if (!q?.steps.length) { this.state = { kind: 'finished' }; return; }
    this.wrong = null; this.miss = null; this.inputs = [];
    this.state = { kind: 'ask', q, step: 0, shownAt: null };
  }

  onEvent(e: InputEvent): void {
    if (e.type === 'actionStart') this.active.set(e.seq, e.actionId);
    if (e.type === 'actionEnd') this.active.delete(e.seq);
    const s = this.state;
    if (s.kind !== 'ask' || s.shownAt === null) return;
    const want = s.q.steps[s.step]?.action;
    if (!want) return;
    if (this.inputs.length < 200 && (e.type === 'press' || e.type === 'release' || e.type === 'stickPush')) {
      this.inputs.push({ dt: Math.round(e.t - s.shownAt), kind: e.type, detail: e.type === 'stickPush' ? e.dir : e.button });
    }
    if (e.type === 'nearMiss') { if (e.wanted === want.id) this.miss = { reason: e.reason, ms: Math.round(e.ms) }; return; }
    if (e.type === 'actionEnd') {
      // Letting go of the first half starts the clock for the second.
      if (this.wrong && e.actionId === this.wrong.actionId && this.isFirstHalf(want, e.actionId)) this.wrong.at = e.t + SECOND_MS;
      return;
    }
    if (e.type !== 'actionStart') return;
    if (e.actionId === want.id) { this.advance(e.t); return; }
    if (this.wrong && !this.isFirstHalf(want, this.wrong.actionId)) return;
    if (this.isFirstHalf(want, e.actionId) && !this.wrong) { this.wrong = { at: Infinity, actionId: e.actionId }; return; }
    if (this.ignorable(want, e.actionId)) return;
    this.wrong = { at: e.t + (this.onTheWay(want, e.actionId) ? 600 : VERDICT_MS), actionId: e.actionId };
  }

  /** For drills judged by something other than the button recogniser, such as the skill move reader. */
  answer(t: number, ok: boolean, performed: string | null): void {
    if (this.state.kind !== 'ask' || this.state.shownAt === null) return;
    if (ok) this.advance(t); else this.finish(t, 'wrong', performed, null);
  }

  private advance(t: number): void {
    const s = this.state;
    if (s.kind !== 'ask' || s.shownAt === null) return;
    this.wrong = null; this.miss = null;
    s.step++;
    // Already holding what comes next (jockeying before the switch, say) counts as doing it.
    for (let next = s.q.steps[s.step]; next?.action.binding.type === 'state' && [...this.active.values()].includes(next.action.id); next = s.q.steps[s.step]) s.step++;
    const last = s.q.steps[s.q.steps.length - 1];
    if (s.step >= s.q.steps.length) this.finish(t, t - s.shownAt > s.q.targetMs ? 'slow' : 'hit', last?.action.id ?? null, t - s.shownAt);
  }

  private isFirstHalf(want: ActionDef, id: string): boolean {
    const b = this.actions.get(id)?.binding;
    return want.binding.type === 'sequence' && b?.type === 'press' && b.button === want.binding.first && !b.mods.length;
  }

  /** Sprinting or jockeying while you answer is fine, unless the question was about holding something. */
  private ignorable(want: ActionDef, id: string): boolean {
    const b = this.actions.get(id)?.binding;
    if (b?.type !== 'state') return false;
    // In a chain, holds left over from the previous move are part of playing it smoothly.
    if (this.state.kind === 'ask' && this.state.step > 0) return true;
    const w = want.binding;
    return !(w.type === 'state' || (w.type === 'tap' && b.hold.includes(w.button)));
  }

  /** L2 lands before R2 when going for L2 + R2; R2 lands before the stick when sprinting. Give it a moment. */
  private onTheWay(want: ActionDef, id: string): boolean {
    const b = this.actions.get(id)?.binding;
    return want.binding.type === 'state' && b?.type === 'state' && b.hold.every((x) => want.binding.type === 'state' && want.binding.hold.includes(x));
  }

  private finish(t: number, result: 'hit' | 'slow' | 'wrong' | 'missed', performed: string | null, responseMs: number | null): void {
    const s = this.state;
    if (s.kind !== 'ask') return;
    const attempt: Attempt = {
      v: 1, id: this.hooks.id(), sessionId: this.sessionId, at: Math.round(this.hooks.wallClock()), drillId: this.opts.drill,
      area: this.opts.area ?? (s.q.steps[0]?.action.context === 'defend' ? 'defending' : 'pad-fluency'),
      requestedActionId: s.q.steps.map((x) => x.action.id).join('>'), performedActionId: performed, result, responseMs: responseMs === null ? null : Math.round(responseMs),
      power: null, targetPower: null, targetMs: s.q.targetMs, hinted: this.hintVisible(t), nearMiss: result === 'wrong' || result === 'missed' ? this.miss : null, inputs: this.inputs,
    };
    this.wrong = null;
    const good = result === 'hit' || result === 'slow';
    if (!good) this.lives--;
    this.done.push(attempt);
    this.hooks.record(attempt);
    this.state = { kind: 'verdict', q: s.q, step: s.step, attempt, until: t + (good ? this.opts.goodMs : this.opts.badMs) };
  }
}
