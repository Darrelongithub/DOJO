import { BUTTONS } from '../contracts/input';
import type { Button, PadFrame } from '../contracts/input';
import { snapshot, STANDARD, toFrame } from './mapping';
import type { PadMapping, Snapshot } from './mapping';
import { frameAt } from './script';
import type { Segment } from './script';

/** A DualShock 4's motion sensors can show up as their own "gamepad" on Linux; those have no real buttons. */
export function isUsable(p: Gamepad | null): p is Gamepad { return p !== null && p.connected && p.buttons.length >= 10 && p.axes.length >= 2; }

export class GamepadSource {
  private index: number | null = null;
  constructor(private readonly mappingFor: (id: string) => PadMapping | undefined) {}

  /** Stays on the current pad unless it goes away or a button is pressed on another one. */
  current(): Gamepad | null {
    const pads = navigator.getGamepads().filter(isUsable);
    const active = pads.find((p) => p.index === this.index);
    const pressed = pads.find((p) => p.buttons.some((b) => b.pressed));
    const busy = active?.buttons.some((b) => b.pressed);
    const pick = busy ? active : (pressed ?? active ?? pads.find((p) => p.mapping === 'standard') ?? pads[0]);
    this.index = pick?.index ?? null;
    return pick ?? null;
  }

  needsRemap(p: Gamepad): boolean { return p.mapping !== 'standard' && !this.mappingFor(p.id); }
  raw(p: Gamepad): Snapshot { return snapshot(p); }
  frame(t: number, p: Gamepad): PadFrame { return toFrame(t, snapshot(p), this.mappingFor(p.id) ?? STANDARD); }
}

export const KEYS: Record<string, Button> = {
  KeyK: 'cross', KeyL: 'circle', KeyJ: 'square', KeyI: 'triangle', KeyQ: 'l1', KeyE: 'r1', Space: 'l2', ShiftLeft: 'r2',
  Backspace: 'share', Enter: 'options', KeyZ: 'l3', KeyX: 'r3', KeyT: 'up', KeyG: 'down', KeyF: 'left', KeyH: 'right',
};
const STICK_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class KeyboardSource {
  private down = new Set<string>();

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !(e.code in KEYS || STICK_KEYS.has(e.code))) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, select, textarea')) return;
      // Enter keeps its normal job so a focused on-screen button still works without a pad.
      if (e.code !== 'Enter') e.preventDefault();
      this.down.add(e.code);
    });
    target.addEventListener('keyup', (e) => {
      if (e.code === 'Space' && this.down.has('Space')) e.preventDefault();
      this.down.delete(e.code);
    });
    target.addEventListener('blur', () => this.down.clear());
  }

  get active(): boolean { return this.down.size > 0; }

  frame(t: number): PadFrame {
    const on = (c: string): number => Number(this.down.has(c));
    const stick = (r: string, l: string, d: string, u: string): { x: number; y: number } => {
      const x = on(r) - on(l); const y = on(d) - on(u); const m = Math.hypot(x, y) || 1;
      return { x: x / m, y: y / m };
    };
    const down = new Set([...this.down].map((c) => KEYS[c]));
    return {
      t, buttons: BUTTONS.map((b) => Number(down.has(b))),
      left: stick('KeyD', 'KeyA', 'KeyS', 'KeyW'), right: stick('ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'),
    };
  }
}

/** Plays scripted input in place of a pad, enabled with ?pad=fake. */
export class FakeSource {
  private queue: Segment[] = [];
  private since: number | null = null;
  play(segments: Segment[]): void { this.queue.push(...segments); }
  get idle(): boolean { return this.queue.length === 0; }
  frame(t: number): PadFrame {
    this.since ??= t;
    let head = this.queue[0];
    // At most one step per sample, so a stalled tab delays the script instead of skipping presses.
    if (head && t - this.since >= head.ms) { this.queue.shift(); this.since = t; head = this.queue[0]; }
    if (!head) this.since = null;
    return frameAt(t, head);
  }
}
