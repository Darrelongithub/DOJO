import type { Attempt } from '../contracts/attempt';
import type { ActionDef, InputEvent } from '../contracts/input';
import type { Skill } from './mastery';
import { FORGE } from './mastery';

/** Long enough for a late-modifier report to arrive before the verdict. */
const VERDICT_MS = 140;
/** After the first half of a two-step move is let go, how long the second half may take. */
const SECOND_MS = 700;
const NEUTRAL_MS = 250;
const LIMIT_MS = 4000;

export type ForgeState =
  | { kind: 'idle' }
  | { kind: 'gap'; until: number }
  | { kind: 'ask'; skill: Skill; shownAt: number | null; hintDelay: number | null }
  | { kind: 'verdict'; skill: Skill; attempt: Attempt; until: number }
  | { kind: 'finished' };

interface Hooks {
  next: (last: string | null) => { skill: Skill; hintDelay: number | null } | null;
  record: (a: Attempt) => void;
  id: () => string;
  wallClock: () => number;
}

/** One set of "perform the named action". Pure apart from the hooks. */
export class Forge {
  state: ForgeState = { kind: 'idle' };
  done: Attempt[] = [];
  total = 20;
  private sessionId = '';
  private actions = new Map<string, ActionDef>();
  private neutralSince: number | null = null;
  private wrong: { at: number; actionId: string } | null = null;
  private miss: Attempt['nearMiss'] = null;
  private inputs: Attempt['inputs'] = [];

  constructor(private readonly hooks: Hooks) {}

  start(t: number, actions: ActionDef[], total = 20): void {
    this.actions = new Map(actions.map((a) => [a.id, a]));
    this.done = []; this.total = total; this.sessionId = this.hooks.id();
    this.neutralSince = null;
    this.state = { kind: 'gap', until: t + 600 };
  }
  stop(): void { this.state = { kind: 'idle' }; }

  get hintVisible(): (t: number) => boolean {
    const s = this.state;
    return (t) => s.kind === 'verdict' || (s.kind === 'ask' && s.hintDelay !== null && s.shownAt !== null && t - s.shownAt >= s.hintDelay);
  }

  /** Once per drawn frame. `neutral` means nothing is held, so the last answer cannot leak into the next question. */
  frame(t: number, neutral: boolean): void {
    if (!neutral) this.neutralSince = null; else this.neutralSince ??= t;
    const s = this.state;
    if (s.kind === 'ask') {
      // The clock starts the frame after drawing, when the words are really on screen.
      if (s.shownAt === null) { s.shownAt = t; return; }
      if (this.wrong && t >= this.wrong.at) this.finish(t, 'wrong', this.wrong.actionId, null);
      else if (!this.wrong && t - s.shownAt >= LIMIT_MS) this.finish(t, 'missed', null, null);
      return;
    }
    if ((s.kind !== 'gap' && s.kind !== 'verdict') || t < s.until || this.neutralSince === null || t - this.neutralSince < NEUTRAL_MS) return;
    if (this.done.length >= this.total) { this.state = { kind: 'finished' }; return; }
    const n = this.hooks.next(this.done.at(-1)?.requestedActionId ?? null);
    if (!n) { this.state = { kind: 'finished' }; return; }
    this.wrong = null; this.miss = null; this.inputs = [];
    this.state = { kind: 'ask', skill: n.skill, shownAt: null, hintDelay: n.hintDelay };
  }

  onEvent(e: InputEvent): void {
    const s = this.state;
    if (s.kind !== 'ask' || s.shownAt === null) return;
    if (this.inputs.length < 200 && (e.type === 'press' || e.type === 'release' || e.type === 'stickPush')) {
      this.inputs.push({ dt: Math.round(e.t - s.shownAt), kind: e.type, detail: e.type === 'stickPush' ? e.dir : e.button });
    }
    const want = s.skill.action;
    if (e.type === 'nearMiss') { if (e.wanted === want.id) this.miss = { reason: e.reason, ms: Math.round(e.ms) }; return; }
    if (e.type === 'actionEnd') {
      // Letting go of the first half starts the clock for the second.
      if (this.wrong && e.actionId === this.wrong.actionId && this.isFirstHalf(want, e.actionId)) this.wrong.at = e.t + SECOND_MS;
      return;
    }
    if (e.type !== 'actionStart') return;
    if (e.actionId === want.id) { this.finish(e.t, e.t - s.shownAt > s.skill.targetMs * 2 ? 'slow' : 'hit', want.id, e.t - s.shownAt); return; }
    if (this.wrong && !this.isFirstHalf(want, this.wrong.actionId)) return;
    if (this.isFirstHalf(want, e.actionId) && !this.wrong) { this.wrong = { at: Infinity, actionId: e.actionId }; return; }
    if (this.ignorable(want, e.actionId)) return;
    this.wrong = { at: e.t + (this.onTheWay(want, e.actionId) ? 600 : VERDICT_MS), actionId: e.actionId };
  }

  private isFirstHalf(want: ActionDef, id: string): boolean {
    const b = this.actions.get(id)?.binding;
    return want.binding.type === 'sequence' && b?.type === 'press' && b.button === want.binding.first && !b.mods.length;
  }

  /** Sprinting or jockeying while you answer is fine, unless the question was about holding something. */
  private ignorable(want: ActionDef, id: string): boolean {
    const b = this.actions.get(id)?.binding;
    if (b?.type !== 'state') return false;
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
      v: 1, id: this.hooks.id(), sessionId: this.sessionId, at: Math.round(this.hooks.wallClock()), drillId: FORGE, area: s.skill.action.context === 'defend' ? 'defending' : 'pad-fluency',
      requestedActionId: s.skill.action.id, performedActionId: performed, result, responseMs: responseMs === null ? null : Math.round(responseMs),
      power: null, targetPower: null, hinted: this.hintVisible(t), nearMiss: result === 'wrong' || result === 'missed' ? this.miss : null, inputs: this.inputs,
    };
    this.wrong = null;
    this.done.push(attempt);
    this.hooks.record(attempt);
    // Longer on a mistake, so there is time to read what it should have been.
    this.state = { kind: 'verdict', skill: s.skill, attempt, until: t + (result === 'hit' || result === 'slow' ? 550 : 1900) };
  }
}
