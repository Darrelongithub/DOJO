/**
 * The input engine the app uses. One object owns: the source, the buffer, the gesture tracker and
 * the recogniser. Screens talk to this, never to the DOM.
 *
 * It also owns the "hold" model the sim needs: a press that is still down keeps reporting
 * `holdMs`, which is how power bars and jockey/contain behave in the real game.
 */

import type {
  ActionId,
  BtnId,
  ControlPreset,
  InputFrame,
  InputSourceDriver,
  PerformedAction,
  StickDir,
  TuningValues,
} from '../contracts/index.ts';
import { InputBuffer, type BufferedEdge } from './buffer.ts';
import { ActionRecogniser, DEFAULT_RECOGNISER_CONFIG } from './combos.ts';
import { DEFAULT_GESTURE_CONFIG, GestureTracker, type GestureEvent } from './gestures.ts';

export interface InputEngineEvents {
  onAction?: (a: PerformedAction) => void;
  onGesture?: (g: GestureEvent) => void;
}

export class InputEngine {
  readonly buffer: InputBuffer;
  readonly tracker: GestureTracker;
  readonly recogniser: ActionRecogniser;
  private prev: InputFrame | null = null;
  private frame: InputFrame | null = null;
  private downSince: Partial<Record<BtnId, number>> = {};
  private lastGestures: GestureEvent[] = [];
  private lastActions: PerformedAction[] = [];
  private heldCache = new Set<BtnId>();

  constructor(
    private source: InputSourceDriver,
    preset: ControlPreset,
    private readonly tuning: () => TuningValues,
    private readonly events: InputEngineEvents = {},
  ) {
    this.buffer = new InputBuffer(tuning()['input.bufferMs']);
    this.tracker = new GestureTracker({ ...DEFAULT_GESTURE_CONFIG });
    this.recogniser = new ActionRecogniser(preset, {
      ...DEFAULT_RECOGNISER_CONFIG,
      bufferMs: tuning()['input.bufferMs'],
      doubleTapMs: tuning()['input.doubleTapMs'],
    });
  }

  setSource(source: InputSourceDriver): void {
    this.source = source;
    this.prev = null;
    this.buffer.clear();
    this.tracker.reset();
    this.recogniser.reset();
  }

  setPreset(preset: ControlPreset): void {
    this.recogniser.setPreset(preset);
  }

  /** Called by the loop exactly once per simulation tick. */
  tick(nowMs: number): InputFrame {
    const t = this.tuning();
    const frame = this.source.poll(nowMs);

    this.applyDeadzoneAwareness(frame);

    // Hold bookkeeping for power bars.
    const held = this.heldCache;
    held.clear();
    for (const id of Object.keys(frame.buttons) as BtnId[]) {
      if (frame.buttons[id].down) {
        held.add(id);
        if (this.downSince[id] === undefined) this.downSince[id] = frame.t;
      } else {
        delete this.downSince[id];
      }
    }

    this.buffer.push(this.prev, frame);
    const gestures = this.tracker.update(frame);
    this.lastGestures = gestures;
    for (const g of gestures) this.events.onGesture?.(g);

    this.tracker.setConfig({
      flickMaxMs: Math.round(190 * (1 / Math.max(0.55, Math.min(1.6, t['input.flickMinSpeed'] / 0.9)))),
      holdEmitMs: Math.round(t['input.holdThresholdMs']),
    });

    const actions = this.recogniser.update(frame, this.buffer, gestures);
    this.lastActions = actions;
    for (const a of actions) this.events.onAction?.(a);

    this.prev = frame;
    this.frame = frame;
    return frame;
  }

  /** The keyboard source reports raw axes; deadzone is applied by the source already. */
  private applyDeadzoneAwareness(_frame: InputFrame): void {
    // Kept as an explicit seam: sources own deadzone, this method exists so a future axis-level
    // filter (e.g. smoothing a drift pad) has one obvious home.
  }

  current(): InputFrame | null {
    return this.frame;
  }

  actions(): readonly PerformedAction[] {
    return this.lastActions;
  }

  gestures(): readonly GestureEvent[] {
    return this.lastGestures;
  }

  held(): ReadonlySet<BtnId> {
    return this.heldCache;
  }

  isDown(btn: BtnId): boolean {
    return this.heldCache.has(btn);
  }

  /** ms the button has been continuously down, 0 if up. */
  holdMs(btn: BtnId): number {
    const since = this.downSince[btn];
    return since === undefined || !this.frame ? 0 : Math.max(0, this.frame.t - since);
  }

  /** Latest press of `btn` still inside the buffer, if any. */
  bufferedPress(btn: BtnId): BufferedEdge | null {
    if (!this.frame) return null;
    return this.buffer.pressedSince(btn, this.frame.t - this.tuning()['input.bufferMs']);
  }

  stickDir(side: 'left' | 'right'): StickDir | null {
    return side === 'left' ? (this.frame?.left.dir ?? null) : (this.frame?.right.dir ?? null);
  }

  /** Recognised action ids currently satisfiable with what is held — for Pad Lab display. */
  liveActions(): ActionId[] {
    return this.frame ? this.recogniser.possibilities(this.frame).map((a) => a.id) : [];
  }

  rumble(intensity: number, ms: number): void {
    this.source.rumble(intensity, ms);
  }

  onLifecycle(cb: Parameters<InputSourceDriver['onLifecycle']>[0]): () => void {
    return this.source.onLifecycle(cb);
  }
}
