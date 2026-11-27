/**
 * The coach, without a model.
 *
 * This runs in the browser and needs no key, no network and no money. It is the *first* coach, not a
 * fallback: the brief wants a coach that explains itself between reps, and a rule that cites the rep it
 * came from is more honest than a language model's guess. When a key is present the server can add to
 * this; when it is not, this is the whole coach and the screen says so.
 *
 * The rules read the same `StageResult` rows that mastery reads. One source of evidence, one verdict.
 */

import type { StageId, StageResult } from '../contracts/index.ts';
import { LOOP_RULES, resultPassed } from '../train/mastery.ts';
import { median } from '../math.ts';

export interface CoachLine {
  /** Short heading. Not a sentence of praise. */
  title: string;
  /** What the evidence shows, in plain words. */
  body: string;
  /** The next thing to do, specific enough to act on. */
  next: string;
  /** Which results this rests on, so the player can check it. */
  evidence: { at: number; text: string }[];
  severity: 'fix' | 'keep' | 'info';
}

export interface CoachInput {
  skillName: string;
  stage: StageId;
  results: StageResult[];
  /** How long the player has been on this stage, for the "you are stuck" line. */
  attemptsThisSession?: number;
}

const pct = (n: number): string => `${Math.round(n * 100)}%`;

/**
 * The one correction the brief asks for after each rep, derived from what the results actually say.
 * Every branch names a single thing to change: "try again" is not coaching.
 */
export function coachLines(input: CoachInput): CoachLine[] {
  const { skillName, stage, results } = input;
  const lines: CoachLine[] = [];
  const recent = results.slice(-LOOP_RULES.doWindow);
  const timed = results.filter((r) => r.responseMs !== null);

  if (results.length === 0) {
    return [
      {
        title: 'No reps yet',
        body: `Nothing has been recorded for ${skillName} on this stage, so there is nothing to correct. I am not going to invent a weakness.`,
        next: stage === 'watch' ? 'Watch it once, then press "I have watched it".' : 'Take one rep so there is something to measure.',
        evidence: [],
        severity: 'info',
      },
    ];
  }

  // --- execution: the most common failure in the do stage is contact timing, then power.
  if (stage === 'do' || stage === 'pressure') {
    const scored = results.map((r) => r.score);
    const clean = recent.filter(resultPassed).length;
    const rate = recent.length ? clean / recent.length : 0;
    const best = Math.max(...scored);
    const last = results[results.length - 1]!;
    const spread = best - Math.min(...scored);

    if (rate >= 0.75) {
      lines.push({
        title: 'Solid',
        body: `${clean} of your last ${recent.length} reps were clean (${pct(rate)}). That is over the ${pct(LOOP_RULES.doAccuracy)} bar.`,
        next: stage === 'do' ? 'You can do it. Move to Read and prove you know when.' : 'Now do it in a real match and log it.',
        evidence: recent.slice(-3).map((r) => ({ at: r.at, text: r.feedback ?? `score ${r.score}` })),
        severity: 'keep',
      });
    } else if (spread > 55) {
      // Wildly inconsistent scores mean the same mistake is being repeated, not that the player is bad.
      lines.push({
        title: 'Two different shots',
        body: `Your best rep scored ${best} and your worst ${Math.min(...scored)}. That gap is not luck: it is two different contacts.`,
        next: 'Slow down instead of trying harder. Same power, same aim, ten reps.',
        evidence: recent.map((r) => ({ at: r.at, text: `${r.score}${r.feedback ? `: ${r.feedback}` : ''}` })),
        severity: 'fix',
      });
    } else {
      lines.push({
        title: 'Not clean yet',
        body: `${clean} clean out of the last ${recent.length}. You need ${pct(LOOP_RULES.doAccuracy)} to move on, so the hint stays on for now.`,
        next: last.feedback ?? 'Watch where the ball ends up, not where you aimed.',
        evidence: recent.slice(-3).map((r) => ({ at: r.at, text: r.feedback ?? `score ${r.score}` })),
        severity: 'fix',
      });
    }
  }

  // --- choices: read and pressure are about the decision, and the trade-off is the lesson.
  if (stage === 'read' || stage === 'pressure') {
    const chosen = results.filter((r) => r.chose !== undefined);
    const missed = chosen.filter((r) => r.choiceCorrect === false);
    const defensible = missed.filter((r) => r.execCorrect === true);
    const med = timed.length ? median(timed.map((r) => r.responseMs ?? 0)) : null;
    const clock = stage === 'pressure' ? "the 3-second clock" : 'the 6-second clock';

    if (defensible.length > 0) {
      lines.push({
        title: 'Safe, not best',
        body: `${defensible.length} of your answers kept the ball but did not take the chance. That is not a failure; it is a habit, and it is the habit that keeps your score flat.`,
        next: `In the same moment, ask what the best answer gains that yours does not. Then answer it inside ${clock}.`,
        evidence: defensible.slice(-3).map((r) => ({
          at: r.at,
          text: `you chose ${r.chose ?? '?'}, the better answer was ${r.ideal ?? '?'}`,
        })),
        severity: 'fix',
      });
    }
    if (missed.length > defensible.length) {
      lines.push({
        title: 'Reading the wrong cue',
        body: `${missed.length} answers did not solve the moment at all. The situations all name the thing to look at; that is the part being tested.`,
        next: 'Before choosing, name the cue out loud: where is the defender, where is the keeper.',
        evidence: missed.slice(-3).map((r) => ({ at: r.at, text: `${r.chose ?? '?'} instead of ${r.ideal ?? '?'}` })),
        severity: 'fix',
      });
    }
    if (med !== null) {
      const target = stage === 'pressure' ? LOOP_RULES.pressureResponseMs : LOOP_RULES.readResponseMs;
      lines.push({
        title: med > target ? 'Right idea, too slow' : 'Fast enough',
        body: `Your median answer takes ${(med / 1000).toFixed(2)} s. ${stage === 'pressure' ? 'Pressure' : 'Read'} needs it under ${(target / 1000).toFixed(1)} s.`,
        next: med > target ? 'Decide before you look: the first option you read is usually the one you should take.' : 'Keep that speed as the situations get harder.',
        evidence: timed.slice(-2).map((r) => ({ at: r.at, text: `${r.responseMs} ms` })),
        severity: med > target ? 'fix' : 'keep',
      });
    }
  }

  // --- days: the rule that surprises people, so it gets said out loud.
  const days = new Set(results.filter(resultPassed).map((r) => r.day)).size;
  if ((stage === 'read' || stage === 'pressure') && days < LOOP_RULES.readDaysNeeded) {
    lines.push({
      title: 'Not in one sitting',
      body: `You have passed this on ${days} day${days === 1 ? '' : 's'}. It takes ${LOOP_RULES.readDaysNeeded} separate days, because remembering a button is not the same as being able to use it.`,
      next: 'Come back tomorrow and do it again. That is the whole task.',
      evidence: [...new Set(results.filter(resultPassed).map((r) => r.day))].map((d) => ({ at: 0, text: `passed on ${d}` })),
      severity: 'info',
    });
  }

  return lines.slice(0, 3);
}

/**
 * The session plan: three things worth doing next, each with the evidence behind it. This is the
 * "manager" voice the brief asks for at the start of a session.
 */
export interface SessionPick {
  skill: string;
  name: string;
  progress: number;
  why: string;
}

export function planSession(
  entries: { id: string; name: string; progress: number; state: string; nextStage: string; days: number }[],
  minutes: number,
): SessionPick[] {
  const sorted = [...entries].sort((a, b) => a.progress - b.progress);
  const picks: SessionPick[] = [];

  for (const e of sorted) {
    if (picks.length >= 3) break;
    if (e.state === 'automatic') continue;
    const why =
      e.progress === 0
        ? 'Never measured. This is the cheapest place to gain.'
        : e.nextStage === 'Read'
          ? 'You can do it; you have not proved you know when.'
          : e.nextStage === 'Pressure'
            ? `Correct choices on ${e.days} day(s). Needs two.`
            : `Lowest at ${e.progress}%. One correction away from the next stage.`;
    picks.push({ skill: e.id, name: e.name, progress: e.progress, why });
  }

  // Fit the session: ~6 minutes a skill, three at most, and never pad a short session with filler.
  const fit = Math.max(1, Math.min(3, Math.floor(minutes / 8)));
  return picks.slice(0, fit);
}
