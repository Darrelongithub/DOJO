/**
 * Input sources. One interface (InputSourceDriver), three implementations:
 *  - PadSource: the real thing, navigator.getGamepads() polled once per tick.
 *  - KeyboardSource: a fallback that maps keys onto the same button ids.
 *  - FakePadSource: scripted input for tests and `?fake=1` for a demo without hardware.
 * All three produce identical InputFrames, so nothing downstream knows the difference.
 */

import { BUTTON_IDS, type BtnId, type InputFrame, type InputSource, type InputSourceDriver, type StickDir } from '../contracts/index.ts';
import { dirFromVector, radialDeadzone, rotationSense, vectorFromDir, wrapAngle } from '../math.ts';
import { STANDARD_INDEX, normalisePad, type RawPad } from './standardMapping.ts';

const emptyButtons = (): Record<BtnId, { down: boolean; value: number }> => {
  const b = {} as Record<BtnId, { down: boolean; value: number }>;
  for (const id of BUTTON_IDS) b[id] = { down: false, value: 0 };
  return b;
};

function makeFrame(
  t: number,
  buttons: Record<BtnId, { down: boolean; value: number }>,
  axes: [number, number, number, number],
  source: InputSource,
  deadzone: number,
): InputFrame {
  const dl = radialDeadzone(axes[0], axes[1], deadzone);
  const dr = radialDeadzone(axes[2], axes[3], deadzone);
  return {
    t,
    buttons,
    left: { x: dl.x, y: dl.y, dir: dirFromVector(dl.x, dl.y) },
    right: { x: dr.x, y: dr.y, dir: dirFromVector(dr.x, dr.y) },
    source,
  };
}

/* ------------------------------------------------------------------ real pad */

export interface PadSourceOptions {
  deadzone: () => number;
  /** Called when a pad appears/dies so the shell can pause the game. */
  onPause?: (paused: boolean, reason: string) => void;
}

export class PadSource implements InputSourceDriver {
  readonly kind: InputSource = 'pad';
  private index: number | null = null;
  private lastId = '';
  private listeners = new Set<(s: { kind: InputSource; ready: boolean; id: string }) => void>();
  private lastDeadzone = 0.12;
  private startedAt = performance.now();

  constructor(private readonly opts: PadSourceOptions) {
    window.addEventListener('gamepadconnected', this.onConnect as EventListener);
    window.addEventListener('gamepaddisconnected', this.onDisconnect as EventListener);
  }

  private onConnect = (e: GamepadEvent): void => {
    this.index = e.gamepad.index;
    this.lastId = `${e.gamepad.id} · ${e.gamepad.mapping}`;
    this.startedAt = performance.now();
    this.emit();
    this.opts.onPause?.(false, 'pad connected');
  };

  private onDisconnect = (e: GamepadEvent): void => {
    if (this.index === e.gamepad.index) {
      this.index = null;
      this.lastId = '';
      this.emit();
      this.opts.onPause?.(true, 'pad disconnected');
    }
  };

  private emit(): void {
    const s = { kind: this.kind, ready: this.ready(), id: this.lastId };
    for (const l of this.listeners) l(s);
  }

  ready(): boolean {
    if (this.index === null) return false;
    const pads = navigator.getGamepads?.() ?? [];
    return Boolean(pads[this.index]);
  }

  onLifecycle(cb: (s: { kind: InputSource; ready: boolean; id: string }) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  poll(_nowMs: number): InputFrame {
    const pads = navigator.getGamepads?.() ?? [];
    const pad = this.index !== null ? pads[this.index] : null;
    const t = performance.now() - this.startedAt;
    const dz = this.opts.deadzone();
    this.lastDeadzone = dz;
    if (!pad) return makeFrame(t, emptyButtons(), [0, 0, 0, 0], 'pad', dz);
    const n = normalisePad(pad as unknown as RawPad, STANDARD_INDEX);
    return makeFrame(t, n.buttons, n.axes, 'pad', dz);
  }

  rumble(intensity: number, durationMs: number): void {
    const pads = navigator.getGamepads?.() ?? [];
    const pad = this.index !== null ? pads[this.index] : null;
    const actuator = (pad as unknown as { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } })
      ?.vibrationActuator;
    if (!actuator?.playEffect) return;
    void actuator
      .playEffect('dual-rumble', {
        duration: durationMs,
        strongMagnitude: Math.min(1, intensity),
        weakMagnitude: Math.min(1, intensity * 0.6),
      })
      .catch(() => undefined);
  }

  get deadzoneUsed(): number {
    return this.lastDeadzone;
  }
}

/* ------------------------------------------------------------------ keyboard */

export const KEY_MAP: Record<string, BtnId> = {
  KeyK: 'cross',
  KeyL: 'circle',
  KeyJ: 'square',
  KeyI: 'triangle',
  KeyQ: 'l1',
  KeyE: 'r1',
  KeyA: 'l2',
  KeyD: 'r2',
  ArrowUp: 'dpadUp',
  ArrowDown: 'dpadDown',
  ArrowLeft: 'dpadLeft',
  ArrowRight: 'dpadRight',
  ShiftLeft: 'l3',
  ShiftRight: 'r3',
  Escape: 'options',
  Tab: 'share',
};

/** WASD moves the left stick; IJKL-free keys are buttons; right stick is the numpad. */
export class KeyboardSource implements InputSourceDriver {
  readonly kind: InputSource = 'keyboard';
  private down = new Set<BtnId>();
  private listeners = new Set<(s: { kind: InputSource; ready: boolean; id: string }) => void>();
  private startedAt = performance.now();
  private move: Record<'x' | 'y', number> = { x: 0, y: 0 };
  private stick = { x: 0, y: 0 };
  private detach: () => void;

  constructor(
    private readonly deadzone: () => number,
    private readonly keyboardWASD: boolean,
    private readonly target: Window = window,
  ) {
    const onKey = (e: KeyboardEvent): void => {
      const mapped = KEY_MAP[e.code];
      let handled = false;
      if (mapped) {
        if (e.type === 'keydown') this.down.add(mapped);
        else this.down.delete(mapped);
        handled = true;
      }
      if (this.keyboardWASD) {
        const m: Record<string, 'x' | 'y' | undefined> = {
          KeyW: 'y',
          KeyS: 'y',
          KeyA: 'x',
          KeyD: 'x',
        };
        const axis = m[e.code];
        if (axis) {
          const sign = e.code === 'KeyW' || e.code === 'KeyA' ? -1 : 1;
          if (e.type === 'keydown') this.move[axis] = sign;
          else this.move[axis] = 0;
          handled = true;
        }
        // Numpad 8/2/4/6 drive the right stick for skill-move practice.
        const rm: Record<string, StickDir> = { Numpad8: 'up', Numpad2: 'down', Numpad4: 'left', Numpad6: 'right' };
        const d = rm[e.code];
        if (d) {
          const v = vectorFromDir(d);
          if (e.type === 'keydown') this.stick = { ...v };
          else this.stick = { x: 0, y: 0 };
          handled = true;
        }
      }
      if (handled) e.preventDefault();
    };
    this.target.addEventListener('keydown', onKey);
    this.target.addEventListener('keyup', onKey);
    this.detach = () => {
      this.target.removeEventListener('keydown', onKey);
      this.target.removeEventListener('keyup', onKey);
    };
  }

  ready(): boolean {
    return true;
  }

  onLifecycle(cb: (s: { kind: InputSource; ready: boolean; id: string }) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  poll(_nowMs: number): InputFrame {
    const buttons = emptyButtons();
    for (const id of this.down) buttons[id] = { down: true, value: 1 };
    const t = performance.now() - this.startedAt;
    return makeFrame(t, buttons, [this.move.x, this.move.y, this.stick.x, this.stick.y], 'keyboard', this.deadzone());
  }

  rumble(): void {
    // Nothing on a keyboard. Kept so the interface is honest.
  }

  dispose(): void {
    this.detach();
  }
}

/* ------------------------------------------------------------------ fake pad */

export interface FakeScript {
  /** Discrete keyframes: at t ms, set these buttons/axes. Between keys, last value holds. */
  keyframes: { t: number; buttons?: Partial<Record<BtnId, number>>; left?: [number, number]; right?: [number, number] }[];
  loopMs?: number;
}

/** Deterministic scripted pad. Used by tests and by `?fake=1`. */
export class FakePadSource implements InputSourceDriver {
  readonly kind: InputSource = 'fake';
  private t = 0;
  private listeners = new Set<(s: { kind: InputSource; ready: boolean; id: string }) => void>();

  constructor(
    private readonly script: FakeScript,
    private readonly deadzone: () => number,
  ) {}

  ready(): boolean {
    return true;
  }

  onLifecycle(cb: (s: { kind: InputSource; ready: boolean; id: string }) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  advance(ms: number): void {
    this.t += ms;
    const loop = this.script.loopMs;
    if (loop && this.t >= loop) this.t %= loop;
  }

  poll(nowMs: number): InputFrame {
    if (nowMs >= 0 && this.script.loopMs === undefined) this.t = nowMs;
    const buttons = emptyButtons();
    let left: [number, number] = [0, 0];
    let right: [number, number] = [0, 0];
    for (const k of this.script.keyframes) {
      if (k.t > this.t) break;
      if (k.buttons) {
        for (const id of BUTTON_IDS) buttons[id] = { down: false, value: 0 };
        for (const [id, v] of Object.entries(k.buttons) as [BtnId, number][]) {
          buttons[id] = { down: v >= 0.35, value: v };
        }
      }
      if (k.left) left = k.left;
      if (k.right) right = k.right;
    }
    return makeFrame(this.t, buttons, [left[0], left[1], right[0], right[1]], 'fake', this.deadzone());
  }

  rumble(): void {}
}

/* ------------------------------------------------------------------ gesture math helpers */

/** Angular sweep from a0 to a1 in radians, signed by the direction actually travelled. */
export function sweep(a0: number, a1: number): number {
  return wrapAngle(a1 - a0);
}

export { rotationSense };
