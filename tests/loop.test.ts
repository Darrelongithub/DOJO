import { describe, expect, it } from 'vitest';
import type { SkillLoop, StageResult, StageId } from '../src/core/contracts/index.ts';
import { STAGES } from '../src/core/contracts/index.ts';
import {
  LOOP_RULES,
  dayKey,
  demote,
  emptyStage,
  loopProgress,
  medianResponse,
  record,
  resultPassed,
  verdict,
} from '../src/core/train/mastery.ts';

function makeLoop(): SkillLoop {
  return {
    skill: 'finesseShot',
    name: 'Finesse shot',
    area: 5,
    stages: Object.fromEntries(STAGES.map((s) => [s, emptyStage(s)])) as SkillLoop['stages'],
    stage: 'watch',
    useWhen: 'Angled near the edge of the box, far corner open.',
    leaveWhen: 'A defender is tight on your shooting side.',
    scenarios: [],
  };
}

const DAY1 = new Date('2026-11-27T18:00:00').getTime();
const DAY2 = new Date('2026-11-28T18:00:00').getTime();

function res(stage: StageId, at: number, o: Partial<StageResult> = {}): StageResult {
  return {
    skill: 'finesseShot',
    stage,
    day: dayKey(at),
    at,
    choiceCorrect: stage === 'watch' || stage === 'do' ? null : true,
    execCorrect: stage === 'watch' ? null : true,
    score: 85,
    responseMs: stage === 'read' || stage === 'pressure' ? 1200 : null,
    ...o,
  };
}

function passWatchAndDo(loop: SkillLoop, at = DAY1): SkillLoop {
  let l = record(loop, res('watch', at));
  for (let i = 0; i < LOOP_RULES.doWindow; i++) l = record(l, res('do', at + i * 1000));
  return l;
}

describe('the five stages', () => {
  it('starts locked on watch and cannot skip ahead', () => {
    const l = makeLoop();
    expect(verdict(l).state).toBe('locked');
    expect(verdict(l).next).toBe('watch');
  });

  it('watch is never a test: one viewing clears it', () => {
    const l = record(makeLoop(), res('watch', DAY1));
    expect(l.stages.watch.passed).toBe(true);
    expect(verdict(l).next).toBe('do');
  });

  it('do needs a run of clean reps, not one lucky one', () => {
    let l = record(makeLoop(), res('watch', DAY1));
    for (let i = 0; i < 5; i++) l = record(l, res('do', DAY1 + i, { execCorrect: false, score: 20 }));
    expect(l.stages.do.passed).toBe(false);
    expect(verdict(l).next).toBe('do');
    for (let i = 0; i < LOOP_RULES.doWindow; i++) l = record(l, res('do', DAY1 + 5000 + i, {}));
    expect(l.stages.do.passed).toBe(true);
    expect(verdict(l).next).toBe('read');
  });

  it('read needs correct choice AND correct execution, not just a guess', () => {
    let l = passWatchAndDo(makeLoop());
    l = record(l, res('read', DAY1, { choiceCorrect: true, execCorrect: false }));
    l = record(l, res('read', DAY1, { choiceCorrect: false, execCorrect: true }));
    expect(l.stages.read.passed).toBe(false);
    l = record(l, res('read', DAY1, { choiceCorrect: true, execCorrect: true }));
    l = record(l, res('read', DAY1, { choiceCorrect: true, execCorrect: true }));
    // Two correct, but both on one day: not enough for read either.
    expect(l.stages.read.passed).toBe(false);
    l = record(l, res('read', DAY2, { choiceCorrect: true, execCorrect: true }));
    expect(l.stages.read.passed).toBe(true);
  });

  it('read is failed by a slow choice even when it is the right one', () => {
    let l = passWatchAndDo(makeLoop());
    for (let i = 0; i < 4; i++) {
      l = record(l, res('read', i % 2 === 0 ? DAY1 : DAY2, { responseMs: LOOP_RULES.readResponseMs + 500 }));
    }
    expect(l.stages.read.passed).toBe(false);
  });

  it('pressure needs a tighter clock than read', () => {
    let l = passWatchAndDo(makeLoop());
    l = record(l, res('read', DAY1));
    l = record(l, res('read', DAY1));
    l = record(l, res('read', DAY2));
    expect(l.stages.read.passed).toBe(true);
    const justSlowEnoughForRead = LOOP_RULES.pressureResponseMs + 1000;
    for (const at of [DAY1, DAY1, DAY2, DAY2]) {
      l = record(l, res('pressure', at, { responseMs: justSlowEnoughForRead }));
    }
    expect(l.stages.pressure.passed).toBe(false);
  });

  it('needs two separate days for pressure, like read', () => {
    let l = passWatchAndDo(makeLoop());
    for (const at of [DAY1, DAY1, DAY2]) l = record(l, res('read', at));
    for (let i = 0; i < 6; i++) l = record(l, res('pressure', DAY1 + i * 100, { responseMs: 900 }));
    expect(l.stages.pressure.passed).toBe(false);
    for (let i = 0; i < 3; i++) l = record(l, res('pressure', DAY2 + i * 100, { responseMs: 900 }));
    expect(l.stages.pressure.passed).toBe(true);
  });

  it('cannot reach automatic in one evening, however good the reps', () => {
    let l = passWatchAndDo(makeLoop(), DAY1);
    for (let i = 0; i < 20; i++) {
      l = record(l, res('read', DAY1 + i, { responseMs: 500 }));
      l = record(l, res('pressure', DAY1 + i, { responseMs: 400 }));
    }
    l = record(l, res('realGame', DAY1, { score: 100 }));
    expect(verdict(l).state).not.toBe('automatic');
    expect(l.stages.read.passed).toBe(false);
    expect(l.stages.pressure.passed).toBe(false);
  });

  it('reaches automatic across days, and reports it as automatic', () => {
    let l = passWatchAndDo(makeLoop(), DAY1);
    for (const at of [DAY1, DAY1, DAY2, DAY2]) l = record(l, res('read', at, { responseMs: 600 }));
    for (const at of [DAY1, DAY1, DAY2, DAY2]) l = record(l, res('pressure', at, { responseMs: 500 }));
    l = record(l, res('realGame', DAY2, { score: 100 }));
    expect(verdict(l).state).toBe('automatic');
    expect(verdict(l).next).toBe('realGame');
  });

  it('a failure in a real match demotes the skill to read', () => {
    let l = passWatchAndDo(makeLoop(), DAY1);
    for (const at of [DAY1, DAY1, DAY2, DAY2]) l = record(l, res('read', at, { responseMs: 600 }));
    for (const at of [DAY1, DAY1, DAY2, DAY2]) l = record(l, res('pressure', at, { responseMs: 500 }));
    l = record(l, res('realGame', DAY2, { score: 100 }));
    expect(verdict(l).state).toBe('automatic');
    const demoted = demote(l, 'Lost the ball twice trying this under a press', DAY2 + 1000);
    expect(verdict(demoted).state).not.toBe('automatic');
    expect(demoted.stages.read.passed).toBe(false);
    expect(verdict(demoted).next === 'read' || verdict(demoted).next === 'pressure').toBe(true);
  });

  it('progress is monotonic while a stage is being worked on', () => {
    let l = record(makeLoop(), res('watch', DAY1));
    const a = loopProgress(l);
    for (let i = 0; i < LOOP_RULES.doWindow; i++) l = record(l, res('do', DAY1 + i));
    expect(loopProgress(l)).toBeGreaterThan(a);
  });

  it('records a defensible alternative without pretending it passed', () => {
    const r: StageResult = res('read', DAY1, {
      choiceCorrect: false,
      execCorrect: true,
      chose: 'chipShot',
      ideal: 'finesseShot',
      feedback: 'Sensible: the keeper was off his line. It costs you the safe corner.',
    });
    expect(resultPassed(r)).toBe(false);
  });

  it('guard: the rules match the brief that was agreed', () => {
    expect(LOOP_RULES.readDaysNeeded).toBe(2);
    expect(LOOP_RULES.pressureDaysNeeded).toBe(2);
    expect(LOOP_RULES.automaticResponseMs).toBe(520);
  });

  it('reports a median of the last twenty timed reps only', () => {
    let l = makeLoop();
    for (let i = 0; i < 25; i++) l = record(l, res('read', DAY1 + i, { responseMs: i < 5 ? 5000 : 800 }));
    expect(medianResponse(l)).toBe(800);
  });

  it('dayKey is local, not UTC, so an evening session does not count as tomorrow', () => {
    const evening = new Date(2026, 10, 27, 23, 30).getTime();
    expect(dayKey(evening)).toBe('2026-11-27');
  });
});
