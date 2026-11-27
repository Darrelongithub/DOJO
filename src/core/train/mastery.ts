/**
 * The only place mastery is decided. Pure functions over recorded results, so the rule can be tested
 * without a screen, a pad or a database.
 *
 * The rules, straight from DOJO.md, implemented literally:
 *  - Clear a stage in order. A locked stage cannot be passed early.
 *  - `do` clears on accuracy over the last N reps.
 *  - `read` clears only with BOTH a correct choice and a correct execution, at least twice.
 *  - `pressure` has the same bar, with a shorter clock.
 *  - `automatic` needs `read` and `pressure` each passed on two SEPARATE days. One heroic evening
 *    gets you to `solid`, never to `automatic`, because the brief wants internalised, not memorised.
 *  - A failure in `realGame` drops the skill back to `read`. Real evidence outranks practice.
 *  - `realGame` needs an actual check. Until the journal exists, a self tick-off is accepted and
 *    labelled as self-reported rather than pretending it was verified.
 */

import type { StageId, StageResult, SkillLoop, StageProgress, LoopVerdict } from '../contracts/index.ts';
import { STAGES } from '../contracts/index.ts';
import { MASTERY } from '../contracts/curriculum.ts';
import { median } from '../math.ts';

export const LOOP_RULES = {
  /** How many recent `do` reps the accuracy is measured over. */
  doWindow: 8,
  /** Accuracy needed to clear `do`. */
  doAccuracy: 0.75,
  /** `read` needs two correct reps, on two different days. */
  readCorrectNeeded: 2,
  readDaysNeeded: 2,
  /** `read` must also be fast enough, or the choice was not really known. */
  readResponseMs: 6000,
  /** `pressure` needs a tighter clock and a higher bar, because it is the stage that predicts real play. */
  pressureCorrectNeeded: 2,
  pressureDaysNeeded: 2,
  pressureResponseMs: 3000,
  /** `pressure` accuracy over the last few reps. */
  pressureAccuracy: 0.7,
  pressureWindow: 6,
  /** `automatic` also needs the body to be quick. */
  automaticResponseMs: MASTERY.automaticResponseMs,
} as const;

export function emptyStage(stage: StageId): StageProgress {
  return { stage, results: [], passedDays: [], passed: false };
}

export function dayKey(at: number): string {
  const d = new Date(at);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Was this result good enough to count as "passed" for its stage? */
export function resultPassed(r: StageResult): boolean {
  switch (r.stage) {
    case 'watch':
      return true; // watching is not a test
    case 'do':
      return r.execCorrect === true && r.score >= 60;
    case 'read':
      return r.choiceCorrect === true && r.execCorrect === true && (r.responseMs ?? 0) <= LOOP_RULES.readResponseMs;
    case 'pressure':
      return r.choiceCorrect === true && r.execCorrect === true && (r.responseMs ?? 0) <= LOOP_RULES.pressureResponseMs;
    case 'realGame':
      return r.score > 0;
  }
}

/** Recompute a stage's passed flag and its set of passed days from its results. */
export function recomputeStage(input: StageProgress): StageProgress {
  // A reset makes everything before it inadmissible: a real-match failure means re-earning the stage.
  const p: StageProgress = input.resetAt
    ? { ...input, results: input.results.filter((r) => r.at >= (input.resetAt ?? 0)) }
    : input;
  const passedDays = [...new Set(p.results.filter(resultPassed).map((r) => r.day))].sort();
  let passed = false;
  switch (p.stage) {
    case 'watch':
      passed = p.results.length >= 1;
      break;
    case 'do': {
      const window = p.results.slice(-LOOP_RULES.doWindow);
      const ok = window.filter(resultPassed).length;
      passed = window.length >= Math.min(4, LOOP_RULES.doWindow) && ok / window.length >= LOOP_RULES.doAccuracy;
      break;
    }
    case 'read': {
      const good = p.results.filter(resultPassed);
      passed = good.length >= LOOP_RULES.readCorrectNeeded && passedDays.length >= LOOP_RULES.readDaysNeeded;
      break;
    }
    case 'pressure': {
      const window = p.results.slice(-LOOP_RULES.pressureWindow);
      const good = window.filter(resultPassed).length;
      passed =
        good >= LOOP_RULES.pressureCorrectNeeded &&
        passedDays.length >= LOOP_RULES.pressureDaysNeeded &&
        good / Math.max(1, window.length) >= LOOP_RULES.pressureAccuracy;
      break;
    }
    case 'realGame':
      passed = p.results.some((r) => r.score > 0);
      break;
  }
  return { ...input, passed, passedDays };
}

/** The stage the player should be offered: the first one that is not passed. */
export function currentStage(loop: SkillLoop): StageId {
  for (const s of STAGES) {
    const p = loop.stages[s];
    if (!recomputeStage(p).passed) return s;
  }
  return 'realGame';
}

/**
 * The verdict: state, next stage, and the reason. This is what the home screen, Combo Forge and the
 * coach all read, so they cannot disagree with each other.
 */
export function verdict(loop: SkillLoop): LoopVerdict {
  const stages: Record<StageId, StageProgress> = {
    watch: recomputeStage(loop.stages.watch),
    do: recomputeStage(loop.stages.do),
    read: recomputeStage(loop.stages.read),
    pressure: recomputeStage(loop.stages.pressure),
    realGame: recomputeStage(loop.stages.realGame),
  };

  const next = STAGES.find((s) => !stages[s].passed) ?? 'realGame';

  const readDays = stages.read.passedDays.length;
  const pressureDays = stages.pressure.passedDays.length;
  const daysNeeded = Math.max(0, Math.min(
    LOOP_RULES.readDaysNeeded - readDays,
    LOOP_RULES.pressureDaysNeeded - pressureDays,
  ));

  let state: LoopVerdict['state'];
  if (!stages.watch.passed) state = 'locked';
  else if (next === 'watch') state = 'learning';
  else if (next === 'realGame' && stages.pressure.passed) state = 'automatic';
  else if (stages.do.passed) state = 'solid';
  else state = 'learning';

  // Automatic is earned by the harder pair, not by finishing the list.
  const automatic =
    stages.read.passed && stages.pressure.passed && readDays >= LOOP_RULES.readDaysNeeded && pressureDays >= LOOP_RULES.pressureDaysNeeded;
  state = automatic ? 'automatic' : state === 'automatic' ? 'solid' : state;

  let reason: string;
  if (!stages.watch.passed) reason = 'Watch it once, then we start.';
  else if (next === 'do') reason = 'Not enough clean reps yet. Hints stay on.';
  else if (next === 'read') reason = 'You can do it. Now prove you know when.';
  else if (next === 'pressure') reason = 'Correct choices. Same again, faster, with a defender closing.';
  else if (next === 'realGame') reason = 'Earned here. Take it into a real match.';
  else
    reason = automatic
      ? `Automatic: correct under pressure on ${Math.max(readDays, pressureDays)} separate days.`
      : `Not automatic yet. ${daysNeeded} more day(s) of correct choices under pressure.`;

  return { state, next, reason, daysNeeded };
}

/** The quickest honest summary for a list or a bar: 0..100 across the five stages. */
export function loopProgress(loop: SkillLoop): number {
  let total = 0;
  for (const s of STAGES) {
    const p = recomputeStage(loop.stages[s]);
    if (p.passed) total += 100 / STAGES.length;
    else if (s === 'read' || s === 'pressure') {
      const good = p.results.filter(resultPassed).length;
      const need = s === 'read' ? LOOP_RULES.readCorrectNeeded : LOOP_RULES.pressureCorrectNeeded;
      const dayPart = Math.min(1, p.passedDays.length / (s === 'read' ? LOOP_RULES.readDaysNeeded : LOOP_RULES.pressureDaysNeeded));
      total += (100 / STAGES.length) * Math.min(1, (good / need) * 0.6 + dayPart * 0.4);
    } else if (s === 'do') {
      const window = p.results.slice(-LOOP_RULES.doWindow);
      const ok = window.filter(resultPassed).length;
      total += (100 / STAGES.length) * (window.length ? Math.min(1, ok / LOOP_RULES.doAccuracy / window.length) : 0);
    }
  }
  return Math.round(total);
}

/**
 * Record a result. Returns a NEW loop: nothing here mutates, because the UI holds the old one while
 * rendering and a mid-render mutation is how state bugs get in.
 */
export function record(loop: SkillLoop, result: StageResult): SkillLoop {
  const p = loop.stages[result.stage];
  const next = recomputeStage({ ...p, results: [...p.results, result] });
  const stages = { ...loop.stages, [result.stage]: next };
  const updated: SkillLoop = { ...loop, stages };
  return { ...updated, stage: currentStage(updated) };
}

/**
 * A failure in the real game demotes to `read`. This is the brief's rule that a skill which fails in
 * actual matches was not learned, however good the practice numbers were.
 */
export function demote(loop: SkillLoop, reason: string, at = Date.now()): SkillLoop {
  const readStage = recomputeStage({
    ...loop.stages.read,
    passed: false,
    resetAt: at,
    results: [
      ...loop.stages.read.results,
      {
        skill: loop.skill,
        stage: 'read',
        day: dayKey(at),
        at,
        choiceCorrect: false,
        execCorrect: false,
        score: 0,
        responseMs: null,
        feedback: reason,
      },
    ],
  });
  // Pressure goes back with it: the day credit for a harder stage cannot survive a failure one step
  // below it, or the demotion would be cosmetic.
  const pressureStage = recomputeStage({ ...loop.stages.pressure, passed: false, resetAt: at });
  const realStage = recomputeStage({ ...loop.stages.realGame, passed: false });
  const stages = { ...loop.stages, read: readStage, pressure: pressureStage, realGame: realStage };
  const updated = { ...loop, stages };
  return { ...updated, stage: currentStage(updated) };
}

/** Median response time over the last 20 timed results, for the coach's "slow action" mining. */
export function medianResponse(loop: SkillLoop): number | null {
  const all = STAGES.flatMap((s) => loop.stages[s].results).filter((r) => r.responseMs !== null);
  return median(all.slice(-20).map((r) => r.responseMs ?? 0));
}

/** The score of one stage in plain words, for a list row. */
export function stageWords(p: StageProgress): string {
  const st = recomputeStage(p);
  if (st.passed) return 'passed';
  if (st.results.length === 0) return 'not started';
  switch (st.stage) {
    case 'read':
      return `${st.results.filter(resultPassed).length}/${LOOP_RULES.readCorrectNeeded} correct · ${st.passedDays.length}/${LOOP_RULES.readDaysNeeded} days`;
    case 'pressure':
      return `${st.results.filter(resultPassed).length}/${LOOP_RULES.pressureCorrectNeeded} under clock`;
    case 'do':
      return `${st.results.filter(resultPassed).length}/${st.results.length} clean`;
    default:
      return `${st.results.length} logged`;
  }
}
