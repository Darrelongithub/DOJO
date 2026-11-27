import { describe, expect, it } from 'vitest';
import { coachLines, planSession } from '../src/core/coach/rules.ts';
import type { StageResult } from '../src/core/contracts/index.ts';

const row = (over: Partial<StageResult>): StageResult => ({
  skill: 'finesseShot',
  stage: 'do',
  day: '2026-11-27',
  at: 1,
  choiceCorrect: null,
  execCorrect: true,
  score: 80,
  responseMs: null,
  ...over,
});

/**
 * The coach must be useful with no model, no key and no network, and it must never claim evidence it
 * does not have. These tests pin the honesty as much as the advice.
 */
describe('the rule coach', () => {
  it('refuses to invent a weakness when there are no reps', () => {
    const [line] = coachLines({ skillName: 'Finesse shot', stage: 'do', results: [] });
    expect(line?.title).toBe('No reps yet');
    expect(line?.body).toContain('not going to invent');
    expect(line?.evidence).toHaveLength(0);
  });

  it('gives one actionable correction when a rep keeps failing', () => {
    const results = [row({ score: 20, execCorrect: false, feedback: 'the ball never came back in' })];
    const lines = coachLines({ skillName: 'Finesse shot', stage: 'do', results });
    expect(lines[0]?.next.length).toBeGreaterThan(10);
    expect(lines[0]?.next).not.toMatch(/try again/i);
    expect(lines[0]?.evidence.length).toBeGreaterThan(0);
  });

  it('separates "safe answer" from "wrong answer" in the read stage', () => {
    const results: StageResult[] = [
      row({ stage: 'read', choiceCorrect: false, execCorrect: true, chose: 'strafe', ideal: 'ballRollRight', responseMs: 2000 }),
      row({ stage: 'read', choiceCorrect: false, execCorrect: false, chose: 'shoot', ideal: 'ballRollRight', responseMs: 1800 }),
    ];
    const lines = coachLines({ skillName: 'Ball roll', stage: 'read', results });
    expect(lines.some((l) => l.title === 'Safe, not best')).toBe(true);
    expect(lines[0]?.severity).toBe('fix');
  });

  it('says the day rule out loud rather than looking arbitrary', () => {
    const results = [row({ stage: 'read', choiceCorrect: true, execCorrect: true, responseMs: 1200 })];
    const lines = coachLines({ skillName: 'Ground pass', stage: 'read', results });
    const dayLine = lines.find((l) => l.title === 'Not in one sitting');
    expect(dayLine?.body).toContain('1 day');
    expect(dayLine?.body).toContain('separate days');
  });

  it('plans a session that fits the minutes and skips finished skills', () => {
    const entries = [
      { id: 'a', name: 'A', progress: 0, state: 'locked', nextStage: 'watch', days: 0 },
      { id: 'b', name: 'B', progress: 40, state: 'solid', nextStage: 'read', days: 1 },
      { id: 'c', name: 'C', progress: 100, state: 'automatic', nextStage: 'realGame', days: 2 },
      { id: 'd', name: 'D', progress: 20, state: 'learning', nextStage: 'do', days: 0 },
    ];
    const short = planSession(entries, 10);
    expect(short).toHaveLength(1);
    expect(short[0]?.skill).toBe('a');
    const long = planSession(entries, 60);
    expect(long).toHaveLength(3);
    expect(long.some((p) => p.skill === 'c')).toBe(false);
  });

  it('never returns more than three priorities', () => {
    const results = Array.from({ length: 20 }, (_, i) =>
      row({ stage: 'pressure', choiceCorrect: false, execCorrect: i % 2 === 0, chose: 'strafe', ideal: 'finesseShot', responseMs: 4000 }),
    );
    expect(coachLines({ skillName: 'X', stage: 'pressure', results }).length).toBeLessThanOrEqual(3);
  });
});
