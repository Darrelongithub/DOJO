import type { Vec } from './input';

/** Units are metres, seconds and radians. x runs goal to goal, y across the pitch, z is height. */
/** `side` bends the ball to the kicker's left when positive; `top` dips it when positive, holds it up when negative. */
export interface Spin { side: number; top: number }
export interface BallState { pos: Vec; z: number; vel: Vec; vz: number; spin: Spin }
export interface PlayerState { pos: Vec; vel: Vec; facing: number }
export const TICK_HZ = 120;
