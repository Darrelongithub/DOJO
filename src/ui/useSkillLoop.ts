/**
 * The loop store. Owns every skill's five stages, persists them, and hands the screen a small, honest
 * API. All mastery decisions go through core/train/mastery.ts — this file only moves data in and out.
 */

import { useCallback, useEffect, useState } from 'react';
import type { LoopVerdict, SkillLoop, SkillsLoopMap, StageId } from '../core/contracts/index.ts';
import { STAGES } from '../core/contracts/index.ts';
import { currentStage, dayKey, demote, emptyStage, loopProgress, record, verdict } from '../core/train/mastery.ts';
import { SKILL_CATALOGUE } from '../data/skills.ts';
import { addAttempts } from '../core/storage/save.ts';

const KEY = 'dojo.loops.v1';

function storage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

export function blankLoop(skillId: string): SkillLoop {
  const e = SKILL_CATALOGUE[skillId];
  return {
    skill: skillId,
    name: e?.name ?? skillId,
    area: e?.area ?? 1,
    stages: Object.fromEntries(STAGES.map((s) => [s, emptyStage(s)])) as SkillLoop['stages'],
    stage: 'watch',
    useWhen: e?.useWhen ?? '',
    leaveWhen: e?.leaveWhen ?? '',
    scenarios: e?.scenarios ?? [],
  };
}

/** Seed one loop per catalogue skill so the home list is never empty of explanation. */
export function blankMap(): SkillsLoopMap {
  const map: SkillsLoopMap = {};
  for (const id of Object.keys(SKILL_CATALOGUE)) map[id] = blankLoop(id);
  return map;
}

export function loadLoops(): SkillsLoopMap {
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return blankMap();
    const parsed = JSON.parse(raw) as SkillsLoopMap;
    const base = blankMap();
    // Merge onto a blank map so a save from an older build cannot leave a skill undefined.
    for (const id of Object.keys(base)) {
      const saved = parsed[id];
      if (saved && saved.stages) base[id] = { ...base[id]!, ...saved };
    }
    return base;
  } catch {
    return blankMap();
  }
}

function persist(map: SkillsLoopMap): void {
  try {
    storage()?.setItem(KEY, JSON.stringify(map));
  } catch {
    // private mode or quota; the session still works, it just will not survive a refresh
  }
}

export interface LoopApi {
  loops: SkillsLoopMap;
  submit: (r: {
    skill: string;
    stage: StageId;
    choiceCorrect: boolean | null;
    execCorrect: boolean | null;
    score: number;
    responseMs: number | null;
    chose?: string;
    ideal?: string;
    feedback?: string;
  }) => void;
  advanceStage: (skill: string) => StageId;
  homeworkDone: (skill: string) => void;
  demoteSkill: (skill: string, reason: string) => void;
  verdictFor: (skill: string) => LoopVerdict;
  progressFor: (skill: string) => number;
  resetAll: () => void;
}

export function useSkillLoop(): LoopApi {
  const [loops, setLoops] = useState<SkillsLoopMap>(loadLoops);

  useEffect(() => {
    persist(loops);
  }, [loops]);

  const submit: LoopApi['submit'] = useCallback((r) => {
    // Durable log first: if the page closes mid-rep, the rep still counts. IndexedDB access is optional,
    // so a private window simply loses the log and keeps the session.
    void addAttempts([
      {
        id: `${r.skill}-${r.stage}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        drillId: r.skill,
        at: Date.now(),
        session: dayKey(Date.now()),
        requested: r.stage,
        recognised: r.chose ?? r.stage,
        responseMs: r.responseMs,
        score: r.score,
        success: r.choiceCorrect !== false && r.execCorrect !== false,
        metrics: { score: r.score },
        inputs: [],
        notes: r.feedback,
      },
    ]);
    setLoops((prev) => {
      const now = Date.now();
      const existing = prev[r.skill] ?? blankLoop(r.skill);
      const next = record(existing, {
        skill: r.skill,
        stage: r.stage,
        day: dayKey(now),
        at: now,
        choiceCorrect: r.choiceCorrect,
        execCorrect: r.execCorrect,
        score: r.score,
        responseMs: r.responseMs,
        chose: r.chose,
        ideal: r.ideal,
        feedback: r.feedback,
      });
      return { ...prev, [r.skill]: next };
    });
  }, []);

  const advanceStage = useCallback((skill: string): StageId => {
    let nextStage: StageId = 'do';
    setLoops((prev) => {
      const existing = prev[skill] ?? blankLoop(skill);
      // Watching is not a test, so "I have watched it" is the one thing the panel itself may assert.
      const next = record(existing, {
        skill,
        stage: 'watch',
        day: dayKey(Date.now()),
        at: Date.now(),
        choiceCorrect: null,
        execCorrect: null,
        score: 100,
        responseMs: null,
      });
      nextStage = currentStage(next);
      return { ...prev, [skill]: next };
    });
    return nextStage;
  }, []);

  const homeworkDone = useCallback((skill: string) => {
    setLoops((prev) => {
      const existing = prev[skill] ?? blankLoop(skill);
      return {
        ...prev,
        [skill]: record(existing, {
          skill,
          stage: 'realGame',
          day: dayKey(Date.now()),
          at: Date.now(),
          choiceCorrect: true,
          execCorrect: true,
          score: 100,
          responseMs: null,
          feedback: 'Self-reported from a real match. The journal will verify this from phase 5.',
        }),
      };
    });
  }, []);

  const demoteSkill = useCallback((skill: string, reason: string) => {
    setLoops((prev) => ({ ...prev, [skill]: demote(prev[skill] ?? blankLoop(skill), reason) }));
  }, []);

  const verdictFor = useCallback((skill: string): LoopVerdict => verdict(loops[skill] ?? blankLoop(skill)), [loops]);
  const progressFor = useCallback((skill: string): number => loopProgress(loops[skill] ?? blankLoop(skill)), [loops]);
  const resetAll = useCallback(() => {
    const fresh = blankMap();
    setLoops(fresh);
    persist(fresh);
  }, []);

  return { loops, submit, advanceStage, homeworkDone, demoteSkill, verdictFor, progressFor, resetAll };
}
