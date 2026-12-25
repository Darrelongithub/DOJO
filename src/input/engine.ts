import { BUTTONS } from '../contracts/input';
import type { ActionDef, Button, Context, ControlPreset, InputEvent, Mod, PadFrame, Vec } from '../contracts/input';
import { TAP_MAX_MS } from '../config/controls-classic';
import { applyDeadzone, GestureReader } from './sticks';

/** Separate on and off points stop a resting finger from chattering. */
const PRESS_AT = 0.25;
const RELEASE_AT = 0.15;
const DOUBLE_TAP_MS = 300;
export const SEQUENCE_WINDOW_MS = 400;
const NEAR_MISS_MS = 120;
/** Left stick travel, after the deadzone, that counts as giving a direction. */
const DIRECTION_AT = 0.3;
const FULL_POWER_MS = 1000;
const MODS: readonly Mod[] = ['l1', 'r1'];
const FACE: readonly Button[] = ['cross', 'circle', 'square', 'triangle'];

interface Held { since: number; used: boolean; baseline: boolean }
interface LastPress { button: Button; t: number; releasedAt: number | null; mods: Mod[]; seq: number | null; consumed: boolean }
interface Running { seq: number; action: ActionDef; since: number }

export interface EngineOptions { preset: ControlPreset; context: Context; deadzone: number }

/** Turns pad samples into events. Pure: time comes from the frames, so tests and replays are exact. */
export class InputEngine {
  left: Vec = { x: 0, y: 0 };
  right: Vec = { x: 0, y: 0 };
  readonly values: number[] = BUTTONS.map(() => 0);

  private held = new Map<Button, Held>();
  private lastTap = new Map<Button, number>();
  private modReleased = new Map<Mod, number>();
  private last: LastPress | null = null;
  private byButton = new Map<Button, Running>();
  private states = new Map<string, Running>();
  private stateSince = new Map<string, number>();
  private gestures = new GestureReader();
  private seq = 0;
  /** L1 and R1 were down together: neither is a tap of its own any more. */
  private pair: 'down' | 'fired' | null = null;
  private primed = false;
  private actions: ActionDef[] = [];

  constructor(private opts: EngineOptions) { this.pickActions(); }

  get context(): Context { return this.opts.context; }

  /** Ends anything in progress, then applies the change. */
  configure(t: number, change: Partial<EngineOptions>): InputEvent[] {
    const events = this.reset(t);
    this.opts = { ...this.opts, ...change };
    this.pickActions();
    return events;
  }

  /** For disconnects, pauses and focus loss: releases everything as cancelled so nothing sticks. */
  reset(t: number): InputEvent[] {
    const events: InputEvent[] = [];
    for (const r of [...this.byButton.values(), ...this.states.values()]) events.push(this.end(t, r, true));
    for (const [button, h] of this.held) if (!h.baseline) events.push({ type: 'release', t, button, holdMs: t - h.since, cancelled: true });
    this.held.clear(); this.lastTap.clear(); this.modReleased.clear(); this.byButton.clear();
    this.states.clear(); this.stateSince.clear(); this.gestures.reset();
    this.last = null; this.primed = false;
    this.left = { x: 0, y: 0 }; this.right = { x: 0, y: 0 }; this.values.fill(0);
    return events;
  }

  step(frame: PadFrame): InputEvent[] {
    const { t } = frame;
    const events: InputEvent[] = [];
    this.left = applyDeadzone(frame.left, this.opts.deadzone);
    this.right = applyDeadzone(frame.right, this.opts.deadzone);

    const pressed: Button[] = [];
    const released: { button: Button; h: Held }[] = [];
    BUTTONS.forEach((button, i) => {
      const v = frame.buttons[i] ?? 0;
      this.values[i] = v;
      const h = this.held.get(button);
      if (!h && v >= PRESS_AT) {
        // Already down when we started looking (the press that woke the pad): wait for it to be let go.
        this.held.set(button, { since: t, used: false, baseline: !this.primed });
        if (this.primed) pressed.push(button);
      } else if (h && v <= RELEASE_AT) {
        this.held.delete(button);
        if (!h.baseline) released.push({ button, h });
      }
    });
    this.primed = true;

    for (const { button, h } of released) this.onRelease(t, button, h, events);
    // Modifiers first, so L1 and Cross landing in the same sample count as L1 + Cross.
    pressed.sort((a, b) => Number(isMod(b)) - Number(isMod(a)));
    for (const button of pressed) this.onPress(t, button, events);
    this.updateStates(t, events);

    const stick = this.gestures.step(t, this.right);
    for (const e of stick) {
      events.push(e);
      if (e.type === 'stickPush') {
        const a = this.actions.find((x) => x.binding.type === 'rightStick');
        if (a) this.start(t, a, events);
      }
    }
    return events;
  }

  private pickActions(): void { this.actions = this.opts.preset.actions.filter((a) => a.context === this.opts.context); }
  private modsHeld(): Mod[] { return MODS.filter((m) => this.held.has(m)); }
  private hasDirection(): boolean { return Math.hypot(this.left.x, this.left.y) >= DIRECTION_AT; }

  private start(t: number, action: ActionDef, events: InputEvent[], supersedes?: number): Running {
    const r = { seq: ++this.seq, action, since: t };
    events.push({ type: 'actionStart', t, seq: r.seq, actionId: action.id, ...(supersedes === undefined ? {} : { supersedes }) });
    return r;
  }

  private end(t: number, r: Running, cancelled: boolean): InputEvent {
    const holdMs = t - r.since;
    return { type: 'actionEnd', t, seq: r.seq, actionId: r.action.id, holdMs, power: r.action.power ? Math.min(1, holdMs / FULL_POWER_MS) : 0, cancelled };
  }

  private onPress(t: number, button: Button, events: InputEvent[]): void {
    events.push({ type: 'press', t, button });
    const prevTap = this.lastTap.get(button);
    if (prevTap !== undefined && t - prevTap <= DOUBLE_TAP_MS) {
      events.push({ type: 'doubleTap', t, button, gapMs: t - prevTap });
      this.lastTap.delete(button);
    } else this.lastTap.set(button, t);

    const mods = this.modsHeld().filter((m) => m !== button);
    if (FACE.includes(button)) for (const m of mods) { const h = this.held.get(m); if (h) h.used = true; }

    if (isMod(button)) this.pair = mods.length ? 'down' : null;

    const { sequence, miss } = this.matchSequence(t, button, mods);
    const action = sequence ?? this.matchPress(button, mods);
    const supersedes = sequence ? (this.last?.seq ?? undefined) : undefined;
    const run = action ? this.start(t, action, events, supersedes) : null;
    if (run) this.byButton.set(button, run);

    if (!sequence) {
      if (miss) events.push({ type: 'nearMiss', t, wanted: miss.wanted, got: action?.id ?? null, reason: miss.reason, ms: miss.ms });
      this.checkEarlyRelease(t, button, mods, action, events);
    }
    if (isMod(button)) this.checkLateModifier(t, button, events);
    else this.last = { button, t, releasedAt: null, mods, seq: run?.seq ?? null, consumed: sequence !== null };
  }

  private onRelease(t: number, button: Button, h: Held, events: InputEvent[]): void {
    const holdMs = t - h.since;
    events.push({ type: 'release', t, button, holdMs, cancelled: false });
    const run = this.byButton.get(button);
    if (run) { this.byButton.delete(button); events.push(this.end(t, run, false)); }
    if (this.last?.button === button && this.last.releasedAt === null) this.last.releasedAt = t;
    if (isMod(button)) {
      this.modReleased.set(button, t);
      if (!h.used && holdMs < TAP_MAX_MS) {
        const both = this.pair ? this.actions.find((a) => a.binding.type === 'tap' && a.binding.and !== undefined) : undefined;
        const alone = both ? undefined : this.actions.find((a) => a.binding.type === 'tap' && a.binding.button === button && a.binding.and === undefined);
        // The first finger up fires the pair; the second must not count as a tap of its own.
        const tap = both && this.pair === 'down' ? both : alone;
        if (both) this.pair = 'fired';
        if (tap) events.push(this.end(t, this.start(t, tap, events), false));
      }
    }
  }

  /** Most modifiers wins; on a tie the modifier pressed last wins. */
  private matchPress(button: Button, held: Mod[]): ActionDef | null {
    let best: ActionDef | null = null;
    let bestScore = -1;
    for (const a of this.actions) {
      const b = a.binding;
      if (b.type !== 'press' || b.button !== button || !b.mods.every((m) => held.includes(m))) continue;
      const newest = Math.max(0, ...b.mods.map((m) => this.held.get(m)?.since ?? 0));
      const score = b.mods.length * 1e12 + newest;
      if (score > bestScore) { best = a; bestScore = score; }
    }
    return best;
  }

  private exactPress(button: Button, mods: Mod[]): ActionDef | undefined {
    return this.actions.find((a) => a.binding.type === 'press' && a.binding.button === button
      && a.binding.mods.length === mods.length && a.binding.mods.every((m) => mods.includes(m)));
  }

  private matchSequence(t: number, button: Button, mods: Mod[]): { sequence: ActionDef | null; miss: { wanted: string; reason: 'slow-sequence' | 'no-direction'; ms: number } | null } {
    const none = { sequence: null, miss: null };
    const p = this.last;
    if (!p || p.consumed || p.mods.length || mods.length) return none;
    const a = this.actions.find((x) => x.binding.type === 'sequence' && x.binding.first === p.button && x.binding.then === button);
    if (a?.binding.type !== 'sequence') return none;
    // Timed from letting go, so charging a shot does not eat the window.
    const gap = p.releasedAt === null ? 0 : t - p.releasedAt;
    if (gap > SEQUENCE_WINDOW_MS * 2) return none;
    if (gap > SEQUENCE_WINDOW_MS) return { sequence: null, miss: { wanted: a.id, reason: 'slow-sequence', ms: gap - SEQUENCE_WINDOW_MS } };
    if (a.binding.needsDirection && !this.hasDirection()) return { sequence: null, miss: { wanted: a.id, reason: 'no-direction', ms: 0 } };
    return { sequence: a, miss: null };
  }

  private checkLateModifier(t: number, mod: Mod, events: InputEvent[]): void {
    const p = this.last;
    if (!p || p.consumed || t - p.t > NEAR_MISS_MS || p.mods.includes(mod)) return;
    const wanted = this.exactPress(p.button, [...p.mods, mod]);
    if (!wanted) return;
    const h = this.held.get(mod);
    if (h) h.used = true;
    events.push({ type: 'nearMiss', t, wanted: wanted.id, got: this.exactPress(p.button, p.mods)?.id ?? null, reason: 'late-modifier', ms: t - p.t });
  }

  private checkEarlyRelease(t: number, button: Button, held: Mod[], got: ActionDef | null, events: InputEvent[]): void {
    const dropped = MODS.filter((m) => !held.includes(m) && m !== button && t - (this.modReleased.get(m) ?? -Infinity) <= NEAR_MISS_MS);
    if (!dropped.length) return;
    const wanted = this.exactPress(button, [...held, ...dropped]);
    if (!wanted) return;
    const ms = t - Math.min(...dropped.map((m) => this.modReleased.get(m) ?? t));
    events.push({ type: 'nearMiss', t, wanted: wanted.id, got: got?.id ?? null, reason: 'early-release', ms });
  }

  private updateStates(t: number, events: InputEvent[]): void {
    const live = this.actions.filter((a) => {
      const b = a.binding;
      if (b.type !== 'state') return false;
      const holding = b.hold.every((x) => { const h = this.held.get(x); return h && !h.baseline; });
      const stickOk = b.stick === 'any' || (b.stick === 'moved') === this.hasDirection();
      // A modifier spent on a combo is not also a hold, unless the hold was already running.
      const spent = !this.states.has(a.id) && b.hold.every(isMod) && b.hold.some((x) => this.held.get(x)?.used);
      return holding && stickOk && !spent;
    });
    const winners = live.filter((a) => !live.some((o) => o !== a && outranks(o, a)));
    const ids = new Set(winners.map((a) => a.id));
    for (const id of [...this.stateSince.keys()]) if (!ids.has(id)) this.stateSince.delete(id);
    for (const [id, r] of this.states) if (!ids.has(id)) { this.states.delete(id); events.push(this.end(t, r, false)); }
    for (const a of winners) {
      const since = this.stateSince.get(a.id) ?? t;
      this.stateSince.set(a.id, since);
      if (!this.states.has(a.id) && a.binding.type === 'state' && t - since >= a.binding.minHoldMs) this.states.set(a.id, this.start(t, a, events));
    }
  }
}

function isMod(b: Button): b is Mod { return b === 'l1' || b === 'r1'; }

/** L2 + R2 beats L2 alone. */
function outranks(a: ActionDef, b: ActionDef): boolean {
  if (a.binding.type !== 'state' || b.binding.type !== 'state') return false;
  const big = a.binding.hold;
  return big.length > b.binding.hold.length && b.binding.hold.every((x) => big.includes(x));
}
