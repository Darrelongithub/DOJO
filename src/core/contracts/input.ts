/**
 * Input contract. FROZEN — manager-owned.
 * Everything that reads the pad speaks these types. Nothing else may define a button list.
 */

export const BUTTON_IDS = [
  'cross',
  'circle',
  'square',
  'triangle',
  'l1',
  'r1',
  'l2',
  'r2',
  'share',
  'options',
  'l3',
  'r3',
  'dpadUp',
  'dpadDown',
  'dpadLeft',
  'dpadRight',
  'touchpad',
] as const;

export type BtnId = (typeof BUTTON_IDS)[number];

/** Analog magnitude: 1 for digital buttons, 0..1 for triggers. */
export interface ButtonState {
  down: boolean;
  /** 0..1, smoothed by the source. */
  value: number;
}

export interface StickState {
  /** Deadzoned, rescaled. Magnitude 0..1. */
  x: number;
  y: number;
  /** Intent quantised to 8 directions, null inside the deadzone. */
  dir: StickDir | null;
}

export type StickDir = 'up' | 'upRight' | 'right' | 'downRight' | 'down' | 'downLeft' | 'left' | 'upLeft';

export type Edge = 'down' | 'up';

/** One immutable sample of the source. 120 Hz (or whatever the source runs at). */
export interface InputFrame {
  /** Monotonic ms since session start. */
  t: number;
  buttons: Record<BtnId, ButtonState>;
  left: StickState;
  right: StickState;
  /** Set when the frame came from keyboard/fake rather than a pad. */
  source: InputSource;
}

export type InputSource = 'pad' | 'keyboard' | 'fake';

/** A discrete change worth logging/buffering. */
export interface InputEvent {
  t: number;
  kind: 'down' | 'up';
  btn: BtnId;
  /** How long the button had been held before this event (for `up`), ms. */
  heldFor: number;
}

/** A named thing the player can perform, from controls.ts presets. */
export type ActionId = string;

/** Recognised input: what the buffer decided the player just asked for. */
export interface PerformedAction {
  /** t of the initiating edge. */
  t: number;
  action: ActionId;
  /** 0..1 confidence — e.g. a flick that curved 70° to the intended 90°. */
  confidence: number;
}

/** Anything that produces frames. Pad, keyboard, fake, replay. */
export interface InputSourceDriver {
  readonly kind: InputSource;
  /** False until a real pad appears (keyboard/fake are always ready). */
  ready(): boolean;
  /** Advance and return the current frame. Called once per simulation tick. */
  poll(nowMs: number): InputFrame;
  /** Subscribe to the rare lifecycle changes (connect/disconnect). Returns unsubscribe. */
  onLifecycle(cb: (s: { kind: InputSource; ready: boolean; id: string }) => void): () => void;
  rumble(intensity: number, durationMs: number): void;
}
