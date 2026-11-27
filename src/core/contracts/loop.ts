/**
 * The learning loop. FROZEN — manager-owned.
 *
 * DOJO.md: "Every action goes through five stages. It is not learned until it passes all five."
 * This file is that sentence expressed as data, and `core/train/mastery.ts` is the only place that
 * decides what a stage result means. Nothing else may invent a mastery rule.
 */

import type { SkillId } from './drill.ts';

export const STAGES = ['watch', 'do', 'read', 'pressure', 'realGame'] as const;
export type StageId = (typeof STAGES)[number];

export const STAGE_LABEL: Record<StageId, string> = {
  watch: 'Watch',
  do: 'Do',
  read: 'Read',
  pressure: 'Pressure',
  realGame: 'Real game',
};

/** What the player had to do to pass a stage, in one line, shown in the UI. */
export const STAGE_BRIEF: Record<StageId, string> = {
  watch: 'Watch it once. Slow, then full speed. No buttons.',
  do: 'Perform it with hints. One correction per rep.',
  read: 'Name hidden. Pick the right action for the moment, or explain a better one.',
  pressure: 'Mixed situations, defenders closing, clock shorter, score at stake.',
  realGame: 'Do the task in real FC and log it.',
};

/**
 * One result in one stage. Deliberately small: a number and a boolean, so the coach can cite it and
 * the log can store a million of them.
 */
export interface StageResult {
  skill: SkillId;
  stage: StageId;
  /** Local day key `YYYY-MM-DD`. Day separation is a mastery rule, so it is recorded on every row. */
  day: string;
  at: number;
  /** Correct choice. Null when the stage has no choice (watch, do). */
  choiceCorrect: boolean | null;
  /** Correct execution. Null when the stage does not judge the body (watch, read-only questions). */
  execCorrect: boolean | null;
  /** 0..100 for the drill's own score, for trends. */
  score: number;
  /** ms from stimulus to action, when the stage has a clock. */
  responseMs: number | null;
  /** The answer the player actually gave, and what was ideal. */
  chose?: string;
  ideal?: string;
  /** One line of feedback that was shown, so the log can be re-read later. */
  feedback?: string;
}

export interface StageProgress {
  stage: StageId;
  /** Every recorded result, newest last. */
  results: StageResult[];
  /** Distinct local days on which the stage was passed. Day separation reads this. */
  passedDays: string[];
  /** True once the stage's own bar is met. */
  passed: boolean;
  /**
   * Results before this timestamp do not count. Set when a real-match failure demotes the skill,
   * because "you did it last week" is not evidence for today.
   */
  resetAt?: number;
}

export interface SkillLoop {
  skill: SkillId;
  /** Display name, so a save file is readable by a human. */
  name: string;
  area: number;
  stages: Record<StageId, StageProgress>;
  /** The highest stage currently reachable. Computed, never stored stale. */
  stage: StageId;
  /** Notes the brief requires every action to carry. */
  useWhen: string;
  leaveWhen: string;
  /** For `read` and `pressure`: the situations this skill is the right answer to. */
  scenarios: Scenario[];
}

/**
 * A frozen moment used by `read` and `pressure`. The scene is data so drills, tests and the coach all
 * agree on it, and so a new scenario can be added without touching the screen.
 */
export interface Scenario {
  id: string;
  /** What the player sees, rendered by the pitch view. */
  scene: SceneSpec;
  /** Which action is the best answer, by control-action id. */
  best: string;
  /**
   * Answers that are defensible. Choosing one of these is NOT a failure: the brief says accept every
   * sensible answer and explain the trade-off. It does not pass the stage, but it is not scored wrong.
   */
  defensible: { action: string; tradeoff: string }[];
  /** Answers that are clearly wrong here, with the reason, so a wrong choice teaches something. */
  wrong: { action: string; why: string }[];
  /** Where this situation sits in a match: used in the prompt line. */
  prompt: string;
  /** Pressure version: tighter clock and closing defenders. */
  pressure?: { clockMs: number; closing: boolean };
}

export interface SceneSpec {
  /** Where the player is, and which way they face (radians, +x = toward the goal they attack). */
  player: { x: number; y: number; facing: number };
  ball: { x: number; y: number };
  defenders: { x: number; y: number; closing?: boolean }[];
  teammates: { x: number; y: number }[];
  keeper?: { x: number; y: number };
  /** Extra geometry the renderer may use, e.g. the lane the coach expects a pass to take. */
  lanes?: { from: { x: number; y: number }; to: { x: number; y: number }; note: string }[];
}

/** The five-stage state machine, as an ordered list of what must be true to advance. */
export interface LoopVerdict {
  /** Current mastery state, in the brief's four words. */
  state: 'locked' | 'learning' | 'solid' | 'automatic';
  /** The stage the player should be offered now. */
  next: StageId;
  /** Why, in one blunt line the UI shows and the coach may cite. */
  reason: string;
  /** Which day-separation requirement is outstanding, if any. */
  daysNeeded: number;
}

/** Every skill's loop, keyed by skill id. What the app stores and what the coach reads. */
export type SkillsLoopMap = Record<string, SkillLoop>;

/** A homework task: the `realGame` stage, checked by the journal or Film Room. */
export interface Homework {
  id: string;
  skill: SkillId;
  text: string;
  createdAt: number;
  done: boolean;
  doneAt: number | null;
  /** How it was checked: the journal (phase 5) or a local tick-off until then, stated honestly. */
  checkedBy: 'journal' | 'filmRoom' | 'self';
  note: string;
}
