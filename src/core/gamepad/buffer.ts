/**
 * Timestamped input buffer. Holds a rolling window of edges (presses and releases) so an action
 * pressed slightly early still lands on the next opportunity — the "buffer" of about 150 ms the
 * brief asks for. This module is pure: no DOM, no clock of its own.
 */

import type { BtnId, InputEvent, InputFrame } from '../contracts/index.ts';

export interface BufferedEdge extends InputEvent {
  /** Consumed by a recognised action; a consumed edge is not reused. */
  consumedBy: string | null;
}

export class InputBuffer {
  private edges: BufferedEdge[] = [];

  constructor(private readonly windowMs: number) {}

  get size(): number {
    return this.edges.length;
  }

  /**
   * Record edges implied by a frame transition. Call once per tick with the previous frame.
   * Returns the edges added, so callers can react without re-scanning.
   */
  push(prev: InputFrame | null, cur: InputFrame): BufferedEdge[] {
    const added: BufferedEdge[] = [];
    for (const id of Object.keys(cur.buttons) as BtnId[]) {
      const was = prev?.buttons[id]?.down ?? false;
      const now = cur.buttons[id].down;
      if (was === now) continue;
      const heldFor = now ? 0 : (prev?.buttons[id]?.down ? cur.t - (prev?.t ?? cur.t) : 0);
      const edge: BufferedEdge = {
        t: cur.t,
        kind: now ? 'down' : 'up',
        btn: id,
        heldFor,
        consumedBy: null,
      };
      this.edges.push(edge);
      added.push(edge);
    }
    this.prune(cur.t);
    return added;
  }

  /** Track hold lengths on release edges so gesture/multi-tap code can read them. */
  noteHeld(btn: BtnId, t: number, heldFor: number): void {
    for (let i = this.edges.length - 1; i >= 0; i--) {
      const e = this.edges[i];
      if (!e) continue;
      if (e.btn === btn && e.kind === 'up' && e.t === t) {
        e.heldFor = heldFor;
        return;
      }
    }
  }

  prune(now: number): void {
    const cutoff = now - this.windowMs;
    let drop = 0;
    while (drop < this.edges.length && (this.edges[drop]?.t ?? Infinity) < cutoff) drop++;
    if (drop > 0) this.edges.splice(0, drop);
  }

  /** Edges still inside the window, oldest first. */
  all(): readonly BufferedEdge[] {
    return this.edges;
  }

  since(t: number): BufferedEdge[] {
    return this.edges.filter((e) => e.t >= t);
  }

  /** Did this button go down at or after t? A press still countable for an action now. */
  pressedSince(btn: BtnId, t: number): BufferedEdge | null {
    for (let i = this.edges.length - 1; i >= 0; i--) {
      const e = this.edges[i];
      if (e && e.btn === btn && e.kind === 'down' && e.t >= t) return e;
    }
    return null;
  }

  /** Count presses with no intervening release longer than `gapMs` (double tap detector). */
  tapCount(btn: BtnId, now: number, gapMs: number): number {
    let count = 0;
    let lastDown = -Infinity;
    for (const e of this.edges) {
      if (e.btn !== btn || e.kind !== 'down') continue;
      if (e.t <= now && e.t - lastDown <= gapMs) count++;
      else count = 1;
      lastDown = e.t;
    }
    return count;
  }

  markConsumed(edges: BufferedEdge[], by: string): void {
    for (const e of edges) e.consumedBy = by;
  }

  clear(): void {
    this.edges = [];
  }
}

/** Buttons currently held, as a set, from a frame. */
export function heldButtons(f: InputFrame): Set<BtnId> {
  const s = new Set<BtnId>();
  for (const id of Object.keys(f.buttons) as BtnId[]) if (f.buttons[id].down) s.add(id);
  return s;
}

/** A stable string key for a held set, order-independent, e.g. "circle+l1". */
export function chordKey(buttons: Iterable<BtnId>): string {
  return [...buttons].sort().join('+');
}
