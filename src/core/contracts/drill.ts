/**
 * Drill contract. FROZEN — manager-owned.
 * A drill is data + a small pure scorer. The shell (PitchDrills screen) owns timing and rendering.
 */

import type { KickKind } from './state.ts';

export type DrillId = string;

export interface DrillParam {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit?: string;
}

/** What the drill asks for. Used to score and to brief the coach. */
export interface DrillObjective {
  kind: 'kick' | 'sequence' | 'gesture' | 'positioning' | 'power' | 'decision';
  /** Kick kind for `kick`, action id for `sequence`/`gesture`. */
  target: string;
  /** Free-text one-liner shown to the player. */
  brief: string;
  /** Zones / ranges the attempt is judged against. */
  tolerance: Record<string, number>;
}

export interface DrillDef {
  id: DrillId;
  name: string;
  /** Curriculum area 1..12. */
  area: number;
  skill: SkillId;
  /** Prerequisites must be at least `learning` before this unlocks. */
  requires: SkillId[];
  params: DrillParam[];
  objective: DrillObjective;
  /** Attempts that make one run. */
  reps: number;
  /** Score 0..100 below which the run is failed. */
  passScore: number;
}

export type SkillId = string;

export interface Attempt {
  id: string;
  drillId: DrillId;
  /** ms epoch. */
  at: number;
  /** Session id groups a run. */
  session: string;
  /** What the player asked for vs what we recognised. */
  requested: string;
  recognised: string;
  /** ms from stimulus to response, null when the drill has no stimulus clock. */
  responseMs: number | null;
  /** 0..100 quality. */
  score: number;
  success: boolean;
  /** Per-attempt numbers the coach is allowed to cite. */
  metrics: Record<string, number>;
  /** Inputs in short form, e.g. "l1+r1+circle". */
  inputs: string[];
  /** Optional kick the player chose, for pass/shot drills. */
  kick?: KickKind;
  notes?: string;
}

export interface Score {
  value: number;
  pass: boolean;
  /** Human-readable reason, one line, cites numbers. */
  detail: string;
}

export interface DrillRun {
  id: string;
  drillId: DrillId;
  startedAt: number;
  attempts: Attempt[];
  score: number;
  passed: boolean;
}

export type MasteryState = 'locked' | 'learning' | 'solid' | 'automatic';

export interface SkillStatus {
  skill: SkillId;
  state: MasteryState;
  /** Rolling 0..100. */
  mastery: number;
  attempts: number;
  /** Median response ms over the last 20, null if no timed attempts. */
  medianResponseMs: number | null;
  lastPractised: number | null;
}
