import type { SettingsStore } from '../config/settings';
import type { Context, InputEvent, PadFrame } from '../contracts/input';
import { InputEngine } from './engine';
import type { Snapshot } from './mapping';
import { FakeSource, GamepadSource, KeyboardSource } from './sources';

export type Status = 'waiting' | 'pad' | 'keyboard' | 'fake' | 'lost' | 'unmapped';
type Listener = (e: InputEvent) => void;

/** Chrome samples pads every 4 ms on its own thread, so reading only once per frame would blur timings by up to 16 ms. */
const POLL_MS = 4;

/** Owns the poll loop and decides which device is in charge. */
export class InputSession {
  readonly engine: InputEngine;
  readonly fake: FakeSource | null;
  status: Status = 'waiting';
  frame: PadFrame | null = null;
  pad: Gamepad | null = null;
  /** Polls per second, measured. */
  pollHz = 0;
  /** While set, samples go here instead of the engine (remap wizard). */
  rawTap: ((t: number, s: Snapshot) => void) | null = null;

  private readonly pads: GamepadSource;
  private readonly keyboard: KeyboardSource;
  private listeners = new Set<Listener>();
  private samplers = new Set<(t: number) => void>();
  private statusListeners = new Set<(s: Status) => void>();
  private polls = 0;
  private pollMark = performance.now();

  constructor(private readonly store: SettingsStore, useFake: boolean) {
    this.engine = new InputEngine({ preset: store.preset, context: 'attack', deadzone: store.value.deadzone });
    this.pads = new GamepadSource((id) => store.value.mappings[id]);
    this.keyboard = new KeyboardSource(window);
    this.fake = useFake ? new FakeSource() : null;
    document.addEventListener('visibilitychange', () => { this.release(); });
    window.addEventListener('blur', () => { this.release(); });
  }

  start(): void {
    setInterval(() => { this.poll(performance.now()); }, POLL_MS);
  }

  on(fn: Listener): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  /** Called after every pad sample, for readers that need the raw stick path. */
  onSample(fn: (t: number) => void): void { this.samplers.add(fn); }
  onStatus(fn: (s: Status) => void): void { this.statusListeners.add(fn); }

  /** Re-reads settings; ends whatever is being held. */
  refresh(): void { this.emit(this.engine.configure(performance.now(), { preset: this.store.preset, deadzone: this.store.value.deadzone })); }
  setContext(context: Context): void { this.emit(this.engine.configure(performance.now(), { context })); }
  release(): void { this.emit(this.engine.reset(performance.now())); }

  rumble(strong: number, weak: number, ms: number): boolean {
    const act = this.pad?.vibrationActuator;
    if (!act || !this.store.value.rumble) return false;
    act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => undefined);
    return true;
  }

  private poll(t: number): void {
    this.polls++;
    if (t - this.pollMark >= 1000) { this.pollHz = Math.round((this.polls * 1000) / (t - this.pollMark)); this.polls = 0; this.pollMark = t; }

    if (this.fake) { this.setStatus('fake'); this.feed(this.fake.frame(t)); return; }

    const previous = this.pad?.id;
    this.pad = this.pads.current();
    if (this.pad) {
      if (previous !== undefined && previous !== this.pad.id) this.release();
      if (this.rawTap) { this.rawTap(t, this.pads.raw(this.pad)); return; }
      if (this.pads.needsRemap(this.pad)) { this.setStatus('unmapped'); return; }
      this.setStatus('pad');
      this.feed(this.pads.frame(t, this.pad));
      return;
    }
    if (this.status === 'pad' || this.status === 'unmapped') { this.release(); this.setStatus('lost'); }
    if (this.status !== 'keyboard' && this.keyboard.active) this.setStatus('keyboard');
    if (this.status === 'keyboard') this.feed(this.keyboard.frame(t));
  }

  private feed(frame: PadFrame): void { this.frame = frame; this.emit(this.engine.step(frame)); for (const fn of this.samplers) fn(frame.t); }
  private emit(events: InputEvent[]): void { for (const e of events) for (const fn of this.listeners) fn(e); }
  private setStatus(s: Status): void {
    if (s === this.status) return;
    this.status = s;
    for (const fn of this.statusListeners) fn(s);
  }
}
