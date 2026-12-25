import type { Vec } from './input';

/** Units are metres, seconds and radians. x runs goal to goal, y across the pitch, z is height. */
export interface BallState { pos: Vec; z: number; vel: Vec; vz: number; spin: Vec; ownerId: string | null; lastTouchId: string | null }
export interface PlayerState {
  id: string; team: 'home' | 'away'; role: string; pos: Vec; vel: Vec; facing: number; stamina: number;
  action: { actionId: string; startedTick: number } | null;
}
export interface GameState {
  tick: number;
  phase: 'live' | 'paused' | 'dead-ball' | 'finished';
  score: { home: number; away: number };
  controlledId: string | null;
  ball: BallState;
  players: PlayerState[];
}
export const TICK_HZ = 120;
