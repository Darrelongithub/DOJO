/**
 * Skill map: every authored skill, its five stages, and the exact reason it is where it is.
 * This is the screen that answers "why can I not move on?" without a coach call.
 */

import { useSkillLoop } from '../useSkillLoop.ts';
import { SKILL_CATALOGUE } from '../../data/skills.ts';
import { STAGES, STAGE_LABEL } from '../../core/contracts/index.ts';
import { stageWords } from '../../core/train/mastery.ts';

export function SkillMap({ go }: { go: (id: string) => void }): React.JSX.Element {
  const api = useSkillLoop();
  const rows = Object.values(SKILL_CATALOGUE);

  return (
    <div className="screen screen-pad" style={{ gap: 18 }}>
      <div className="spread">
        <div>
          <h1 className="h-screen">Skill map</h1>
          <p className="body muted" style={{ maxWidth: 720 }}>
            Mastery is earned in five stages, and automatic needs correct choices on separate days. Anything you
            fail in a real match drops back to Read: the map is meant to be honest, not flattering.
          </p>
        </div>
        <button className="badge" onClick={() => api.resetAll()}>
          Reset progress
        </button>
      </div>

      <div className="scroll-y" style={{ flexGrow: 1 }}>
        <table className="grid-table">
          <thead>
            <tr>
              <th style={{ width: 220 }}>Skill</th>
              {STAGES.map((s) => (
                <th key={s}>{STAGE_LABEL[s]}</th>
              ))}
              <th style={{ width: 260 }}>Next step, and why</th>
              <th style={{ width: 90 }} />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const loop = api.loops[s.id];
              const v = api.verdictFor(s.id);
              return (
                <tr key={s.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{s.name}</div>
                    <div className="tiny">
                      Area {s.area}
                      {s.stars ? ` · ${s.stars}★` : ''}
                    </div>
                  </td>
                  {STAGES.map((st) => {
                    const p = loop?.stages[st];
                    const passed = p?.passed ?? false;
                    const isNext = v.next === st;
                    return (
                      <td key={st}>
                        <span
                          className={`badge ${passed ? 'good' : isNext ? 'flare' : ''}`}
                          style={{ textTransform: 'none', letterSpacing: 0 }}
                          title={p ? stageWords(p) : ''}
                        >
                          {passed ? '✓ ' : ''}
                          {p ? stageWords(p) : 'not started'}
                        </span>
                      </td>
                    );
                  })}
                  <td>
                    <div style={{ fontWeight: 600, color: v.state === 'automatic' ? 'var(--good)' : 'var(--flare)' }}>
                      {STAGE_LABEL[v.next]} · {v.state}
                    </div>
                    <div className="tiny">{v.reason}</div>
                  </td>
                  <td>
                    <button className="badge" onClick={() => go(`forge:${s.id}`)}>
                      Open
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
