/**
 * The coach screen: what to do next, and why, with the evidence named.
 *
 * The design brief calls for the coach to speak between reps, so this screen reads like a briefing
 * rather than a chat window: three priorities at most, each pointing at a rep it came from, then the
 * session plan. The model, when there is a key, only ever adds to the rule coach's view; the rule
 * coach is what is on screen with no key, no network and no money spent.
 */

import { useEffect, useMemo } from 'react';
import { AREAS } from '../../core/contracts/index.ts';
import { SKILL_CATALOGUE } from '../../data/skills.ts';
import { useSkillLoop } from '../useSkillLoop.ts';
import { useCoach } from '../useCoach.ts';
import { coachLines, planSession } from '../../core/coach/rules.ts';
import { useSettings } from '../store.ts';

export function Coach({ go }: { go: (id: string) => void }): React.JSX.Element {
  const api = useSkillLoop();
  const [settings] = useSettings();
  const coach = useCoach();

  const rows = useMemo(
    () =>
      Object.values(SKILL_CATALOGUE).map((s) => {
        const loop = api.loops[s.id];
        const v = api.verdictFor(s.id);
        return {
          id: s.id,
          name: s.name,
          progress: api.progressFor(s.id),
          state: v.state,
          nextStage: v.next,
          days: loop ? Math.max(loop.stages.read.passedDays.length, loop.stages.pressure.passedDays.length) : 0,
        };
      }),
    [api],
  );

  const plan = useMemo(() => planSession(rows, settings.sessionMinutes), [rows, settings.sessionMinutes]);
  const focus = plan[0]?.skill ?? rows[0]?.id ?? 'finesseShot';
  const loop = api.loops[focus];
  const stage = api.verdictFor(focus).next;
  const lines = useMemo(
    () => coachLines({ skillName: SKILL_CATALOGUE[focus]?.name ?? focus, stage, results: loop?.stages[stage]?.results ?? [] }),
    [focus, stage, loop],
  );

  // Ask the server once per focus change; it may add to the rule coach, it cannot replace the facts.
  useEffect(() => {
    const req = {
      job: 'debrief' as const,
      facts: [
        { id: 'progress', label: `${SKILL_CATALOGUE[focus]?.name ?? focus} progress`, value: api.progressFor(focus), unit: '%' },
        { id: 'reps', label: `${stage} reps recorded`, value: loop?.stages[stage]?.results.length ?? 0, unit: '' },
        { id: 'stage', label: 'Current stage', value: ['watch', 'do', 'read', 'pressure', 'realGame'].indexOf(stage) + 1, unit: '/5' },
      ],
      attempts: (loop?.stages[stage]?.results ?? []).slice(-12).map((r) => ({
        drillId: focus,
        requested: r.stage,
        recognised: r.chose ?? r.stage,
        score: r.score,
        success: r.choiceCorrect !== false,
        responseMs: r.responseMs,
      })),
      catalogue: Object.values(SKILL_CATALOGUE).map((s) => ({ id: s.id, name: s.name, area: s.area })),
      question: `What should I do next on ${SKILL_CATALOGUE[focus]?.name ?? focus}?`,
    };
    void coach.ask(req);
    // The coach is asked per focus, not per render: the free tier is the constraint.
  }, [focus, stage]);

  return (
    <div className="screen screen-pad" style={{ gap: 20 }}>
      <div className="spread">
        <div className="col" style={{ gap: 4 }}>
          <h1 className="h-screen">Coach</h1>
          <span className="tiny">
            {settings.sessionMinutes}-minute session · {coach.source === 'rule' ? 'rules only' : coach.source === 'offline' ? 'server off' : coach.source}
            {coach.loading ? ' · thinking' : ''}
          </span>
        </div>
        <button className="badge" onClick={() => go('home')}>
          Back to training
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(320px, 0.9fr)', gap: 44, flexGrow: 1, minHeight: 0 }}>
        <div className="col scroll-y" style={{ gap: 18 }}>
          {coach.reply && (
            <div className="note" style={{ borderTopColor: 'var(--flare)' }}>
              <strong className="note-strong flare">Verdict</strong>
              <span className="body" style={{ fontSize: 21 }}>
                {coach.reply.verdict}
              </span>
              {coach.reply.priorities.map((p, i) => (
                <div key={i} className="body" style={{ color: 'var(--chalk)' }}>
                  <span className="mono tiny" style={{ color: 'var(--muted)' }}>
                    {i + 1}.{' '}
                  </span>
                  {p.text}{' '}
                  <span className="tiny">
                    (from {p.evidence.join(', ')})
                  </span>
                </div>
              ))}
            </div>
          )}

          {lines.map((l, i) => (
            <div key={i} className="note" style={{ borderTopColor: l.severity === 'fix' ? 'var(--flare)' : l.severity === 'keep' ? 'var(--good)' : 'var(--line)' }}>
              <strong className={`note-strong ${l.severity === 'fix' ? 'flare' : l.severity === 'keep' ? 'good' : ''}`}>{l.title}</strong>
              <span className="body">{l.body}</span>
              <span className="body" style={{ color: 'var(--chalk)' }}>
                {l.next}
              </span>
              {l.evidence.length > 0 && (
                <span className="tiny">Evidence: {l.evidence.map((e) => e.text).join(' · ')}</span>
              )}
            </div>
          ))}

          {coach.note && <div className="tiny">{coach.note}</div>}
        </div>

        <div className="col" style={{ gap: 14, minHeight: 0 }}>
          <h2 className="h-section">Tonight</h2>
          {plan.map((p, i) => (
            <button key={p.skill} className="block" style={{ textAlign: 'left' }} onClick={() => go(`forge:${p.skill}`)}>
              <strong>
                {i + 1}. {p.name}
              </strong>
              <span>{p.why}</span>
              <span className="tiny">{p.progress}% · about 8 minutes</span>
            </button>
          ))}
          {plan.length === 0 && (
            <span className="body muted">
              Everything authored is automatic. Either you are done with what exists, or the catalogue needs more
              skills: {Object.keys(SKILL_CATALOGUE).length} of the {AREAS.length} areas have drills.
            </span>
          )}
          <div className="note" style={{ borderTopColor: 'var(--line)' }}>
            <strong className="note-strong">How this is chosen</strong>
            <span className="tiny">
              Lowest progress first, skipping anything already automatic, fitted to your {settings.sessionMinutes}-minute
              setting. Change the session length in Tuning or the settings row; the plan follows it.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
