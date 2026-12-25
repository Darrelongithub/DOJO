import type { Button, InputEvent } from '../contracts/input';

export const REACTION_BUTTONS: readonly Button[] = ['cross', 'circle', 'square', 'triangle', 'l1', 'r1', 'l2', 'r2'];
export interface Rep { asked: Button; pressed: Button; ms: number }
export type ReactionState = { kind: 'idle' } | { kind: 'wait'; until: number } | { kind: 'show'; button: Button; shownAt: number | null } | { kind: 'finished' };

/** Random button after a random delay. Early presses restart the wait and are counted. */
export class ReactionTest {
  state: ReactionState = { kind: 'idle' };
  reps: Rep[] = [];
  early = 0;
  constructor(readonly total = 12, private readonly random: () => number = Math.random) {}

  start(t: number): void { this.reps = []; this.early = 0; this.wait(t); }
  stop(): void { this.state = { kind: 'idle' }; }

  /** Call once per drawn frame. The clock starts on the frame after the prompt is drawn, when it is really on screen. */
  frame(t: number): void {
    const s = this.state;
    if (s.kind === 'wait' && t >= s.until) this.state = { kind: 'show', button: this.pick(), shownAt: null };
    else if (s.kind === 'show' && s.shownAt === null) s.shownAt = t;
  }

  onEvent(e: InputEvent): void {
    if (e.type !== 'press') return;
    const s = this.state;
    if (s.kind !== 'wait' && s.kind !== 'show') return;
    if (!REACTION_BUTTONS.includes(e.button)) return;
    // Under 100 ms is a guess, not a reaction.
    if (s.kind === 'wait' || s.shownAt === null || e.t - s.shownAt < 100) { this.early++; this.wait(e.t); return; }
    this.reps.push({ asked: s.button, pressed: e.button, ms: e.t - s.shownAt });
    if (this.reps.length >= this.total) this.state = { kind: 'finished' };
    else this.wait(e.t);
  }

  summary(): { median: number | null; best: number | null; correct: number; slowest: { button: Button; ms: number } | null } {
    const hits = this.reps.filter((r) => r.asked === r.pressed);
    const ms = hits.map((r) => r.ms).sort((a, b) => a - b);
    const mid = ms.length >> 1;
    const median = ms.length ? (ms.length % 2 ? (ms[mid] ?? 0) : ((ms[mid - 1] ?? 0) + (ms[mid] ?? 0)) / 2) : null;
    const worst = hits.reduce<Rep | null>((w, r) => (!w || r.ms > w.ms ? r : w), null);
    return { median, best: ms[0] ?? null, correct: hits.length, slowest: worst && { button: worst.asked, ms: worst.ms } };
  }

  private wait(t: number): void { this.state = { kind: 'wait', until: t + 900 + this.random() * 1800 }; }
  private pick(): Button {
    const last = this.reps.at(-1)?.asked;
    const pool = REACTION_BUTTONS.filter((b) => b !== last);
    return pool[Math.floor(this.random() * pool.length)] ?? 'cross';
  }
}
