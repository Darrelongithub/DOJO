import type { Attempt } from '../contracts/attempt';
import type { ActionDef, InputEvent } from '../contracts/input';

export const POWER = 'power-lab';
/** The bar goes away in steps: full bar, bar that vanishes halfway, no bar. */
export type BarMode = 'shown' | 'half' | 'hidden';
export interface PowerLevel { bar: BarMode; tolerance: number }

export function powerLevel(attempts: readonly Attempt[]): PowerLevel {
  // Replays your history: 8 of 10 moves up a level, 3 of 10 moves down, then the count starts again.
  const levels: PowerLevel[] = [
    { bar: 'shown', tolerance: 0.12 }, { bar: 'shown', tolerance: 0.08 }, { bar: 'half', tolerance: 0.1 }, { bar: 'hidden', tolerance: 0.12 }, { bar: 'hidden', tolerance: 0.08 }, { bar: 'hidden', tolerance: 0.05 },
  ];
  let level = 0;
  let run: boolean[] = [];
  for (const a of attempts) {
    if (a.drillId !== POWER || a.result === 'cancelled') continue;
    run.push(a.result === 'hit');
    if (run.length < 10) continue;
    const last = run.slice(-10).filter(Boolean).length;
    if (last >= 8 && level < levels.length - 1) { level++; run = []; } else if (last <= 3 && level > 0) { level--; run = []; }
  }
  return levels[level] ?? { bar: 'shown', tolerance: 0.12 };
}

export type PowerState =
  | { kind: 'idle' }
  | { kind: 'ask'; action: ActionDef; target: number; level: PowerLevel; heldSince: number | null; shownAt: number }
  | { kind: 'verdict'; action: ActionDef; target: number; level: PowerLevel; attempt: Attempt; until: number }
  | { kind: 'finished' };

interface Hooks { record: (a: Attempt) => void; history: () => readonly Attempt[]; id: () => string; wallClock: () => number; random: () => number }

/** Hit a power level by feel. */
export class PowerLab {
  state: PowerState = { kind: 'idle' };
  done: Attempt[] = [];
  total = 15;
  private sessionId = '';
  private actions: ActionDef[] = [];
  private fullMs = 1000;
  private seq: number | null = null;

  constructor(private readonly hooks: Hooks) {}

  start(t: number, actions: ActionDef[], fullMs: number, total = 15): void {
    // Plain one-button kicks: this trains the hold, not the combo.
    this.actions = actions.filter((a) => a.power && a.binding.type === 'press' && !a.binding.mods.length);
    this.fullMs = fullMs; this.total = total; this.done = []; this.sessionId = this.hooks.id();
    this.ask(t);
  }
  stop(): void { this.state = { kind: 'idle' }; }

  /** 0..1 while charging, null otherwise. */
  charge(t: number): number | null { const s = this.state; return s.kind === 'ask' && s.heldSince !== null ? Math.min(1, (t - s.heldSince) / this.fullMs) : null; }

  frame(t: number, neutral: boolean): void {
    const s = this.state;
    if (s.kind === 'verdict' && t >= s.until && neutral) { if (this.done.length >= this.total) this.state = { kind: 'finished' }; else this.ask(t); }
  }

  onEvent(e: InputEvent): void {
    const s = this.state;
    if (s.kind !== 'ask') return;
    if (e.type === 'actionStart' && this.seq === null) {
      const a = this.actions.find((x) => x.id === e.actionId);
      if (!a) return;
      if (a.id !== s.action.id) { this.finish(e.t, 'wrong', a.id, null); return; }
      s.heldSince = e.t; this.seq = e.seq;
    } else if (e.type === 'actionEnd' && e.seq === this.seq) {
      this.seq = null;
      if (e.cancelled) { s.heldSince = null; return; }
      const power = Math.min(1, e.holdMs / this.fullMs);
      this.finish(e.t, Math.abs(power - s.target) <= s.level.tolerance ? 'hit' : 'missed', s.action.id, power);
    }
  }

  private ask(t: number): void {
    const last = this.done.at(-1);
    const pool = this.actions.filter((a) => a.id !== last?.requestedActionId);
    const list = pool.length ? pool : this.actions;
    const action = list[Math.floor(this.hooks.random() * list.length)];
    if (!action) { this.state = { kind: 'finished' }; return; }
    const target = Math.round((0.2 + this.hooks.random() * 0.65) * 20) / 20;
    this.seq = null;
    this.state = { kind: 'ask', action, target, level: powerLevel(this.hooks.history()), heldSince: null, shownAt: t };
  }

  private finish(t: number, result: 'hit' | 'missed' | 'wrong', performed: string, power: number | null): void {
    const s = this.state;
    if (s.kind !== 'ask') return;
    const attempt: Attempt = {
      v: 1, id: this.hooks.id(), sessionId: this.sessionId, at: Math.round(this.hooks.wallClock()), drillId: POWER, area: 'pad-fluency',
      requestedActionId: s.action.id, performedActionId: performed, result, responseMs: Math.max(0, Math.round((s.heldSince ?? t) - s.shownAt)),
      power, targetPower: s.target, targetMs: null, hinted: s.level.bar === 'shown', nearMiss: null, inputs: [],
    };
    this.done.push(attempt);
    this.hooks.record(attempt);
    this.state = { kind: 'verdict', action: s.action, target: s.target, level: s.level, attempt, until: t + 1100 };
  }
}

/** "Too hard" and "too soft" are different problems, so say which. */
export function powerBias(attempts: readonly Attempt[]): { n: number; bias: number; error: number } | null {
  const l = attempts.filter((a) => a.drillId === POWER && a.power !== null && a.targetPower !== null).slice(-30);
  if (l.length < 10) return null;
  const d = l.map((a) => (a.power ?? 0) - (a.targetPower ?? 0));
  return { n: l.length, bias: d.reduce((x, y) => x + y, 0) / l.length, error: d.reduce((x, y) => x + Math.abs(y), 0) / l.length };
}
