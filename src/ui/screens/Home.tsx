/**
 * Home, laid out as design/dojo-home.html: top nav, a hero line that names tonight's weakness, four session
 * blocks with the next one in flare, and the skill list as bars.
 *
 * The hero line is computed, not written: it names the weakest skill that has real evidence behind it, and
 * says the number. If there is no evidence yet it says so instead of inventing a headline.
 */

import { useMemo } from 'react';
import { AREAS } from '../../core/contracts/index.ts';
import { SKILL_CATALOGUE } from '../../data/skills.ts';
import { useSkillLoop } from '../useSkillLoop.ts';
import { loopProgress } from '../../core/train/mastery.ts';

export interface HomeProps {
  go: (id: string) => void;
}

export function Home({ go }: HomeProps): React.JSX.Element {
  const api = useSkillLoop();

  const rows = useMemo(
    () =>
      Object.values(SKILL_CATALOGUE)
        .map((s) => {
          const loop = api.loops[s.id];
          const progress = loop ? loopProgress(loop) : 0;
          const v = api.verdictFor(s.id);
          return { entry: s, progress, verdict: v };
        })
        .sort((a, b) => a.progress - b.progress),
    [api.loops],
  );

  const weakest = rows[0];
  const hasEvidence = rows.some((r) => (api.loops[r.entry.id]?.stages.do.results.length ?? 0) > 0);
  const headline = !hasEvidence ? 'Nothing measured yet.' : `Tonight: ${weakest?.entry.name.toLowerCase()}`;
  const sub = !hasEvidence
    ? 'Start with the watch stage on any skill. The first session is calibration: you cannot fix what has not been measured.'
    : `${weakest?.entry.name} is the lowest at ${weakest?.progress}%. ${weakest?.verdict.reason}`;

  // Session blocks are the four things worth doing tonight, each pointing at a real screen.
  const blocks = [
    { name: 'Empty pitch', detail: 'feel first · no score', next: true, to: 'drill' },
    {
      name: weakest?.entry.name ?? 'Jockey',
      detail: `${weakest?.progress ?? 0}% · weakest`,
      next: false,
      to: `forge:${weakest?.entry.id ?? 'jockey'}`,
    },
    { name: 'Finesse shot', detail: '5 stages · start here', next: false, to: 'forge:finesseShot' },
    { name: 'Skill map', detail: 'every stage, every skill', next: false, to: 'train' },
  ];

  return (
    <div className="screen" style={{ position: 'relative' }}>
      <Floodlights />
      <div className="screen" style={{ padding: 'var(--page-pad)', gap: 30, background: 'transparent', position: 'relative' }}>
        <div className="top-nav">
          <div className="logo">
            DOJO<span>.</span>
          </div>
          <div className="nav-items">
            <button className="nav-item" aria-current="page" onClick={() => go('home')}>
              Train
            </button>
            <button className="nav-item" onClick={() => go('train')}>
              Skill map
            </button>
            <button className="nav-item" onClick={() => go('film')}>
              Film Room
            </button>
            <button className="nav-item" onClick={() => go('ledger')}>
              Gap ledger
            </button>
          </div>
          <div className="pad-state">
            <span className="dot wait" />
            Press any button
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 1fr)', gap: 72, flexGrow: 1, minHeight: 0 }}>
          <div className="col" style={{ gap: 28 }}>
            <div className="col" style={{ gap: 8 }}>
              <h1 className="h-hero">{headline}</h1>
              <p className="body muted" style={{ maxWidth: 560 }}>
                {sub}
              </p>
            </div>

            <div className="blocks">
              {blocks.map((b) => (
                <button key={b.name} className={`block ${b.next ? 'next' : ''}`} onClick={() => go(b.to)}>
                  <strong>{b.name}</strong>
                  <span>{b.detail}</span>
                </button>
              ))}
            </div>

            <div className="row" style={{ gap: 14 }}>
              <button className="action" onClick={() => go(`forge:${weakest?.entry.id ?? 'finesseShot'}`)}>
                <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden>
                  <circle cx="24" cy="24" r="23" fill="var(--ink)" />
                  <path d="M15 15L33 33M33 15L15 33" stroke="var(--info)" strokeWidth="4" fill="none" />
                </svg>
                Start session
              </button>
              <button className="badge" onClick={() => go('padlab')}>
                Pad Lab
              </button>
            </div>

            <div className="col" style={{ gap: 8 }}>
              <span className="tiny">
                {AREAS.length} areas · {Object.keys(SKILL_CATALOGUE).length} skills authored · keyboard fallback if no
                pad
              </span>
              <div className="status-strip">
                {AREAS.map((a) => {
                  const authored = Object.values(SKILL_CATALOGUE).filter((sk) => sk.area === a.no).length;
                  return (
                    <span key={a.id} className={`badge ${authored > 0 ? 'good' : ''}`} title={a.blurb}>
                      {a.name}
                      {authored > 0 ? ` ${authored}` : ''}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="col scroll-y" style={{ gap: 14 }}>
            <div className="spread">
              <h2 className="h-section">Twelve skills</h2>
              <span className="tiny">{hasEvidence ? 'Measured' : 'Sample data: nothing measured yet'}</span>
            </div>
            {rows.map((r) => (
              <button key={r.entry.id} className="skill-row" onClick={() => go(`forge:${r.entry.id}`)}>
                <span style={{ fontSize: 17, fontWeight: 500 }}>{r.entry.name}</span>
                <span className="skill-track">
                  <span
                    className="skill-fill"
                    style={{
                      width: `${Math.max(3, r.progress)}%`,
                      background: r.verdict.state === 'automatic' ? 'var(--good)' : r.verdict.state === 'locked' ? 'var(--line)' : 'var(--flare)',
                    }}
                  />
                </span>
                <span className="num-sm" style={{ fontSize: 20, color: r.verdict.state === 'automatic' ? 'var(--good)' : 'var(--chalk)' }}>
                  {r.progress}%
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The two lamps and the centre-circle arcs from the design, drawn once, behind everything. */
export function Floodlights(): React.JSX.Element {
  return (
    <svg aria-hidden className="floodlights" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="lamp">
          <stop offset="0" stopColor="var(--lamp)" stopOpacity="0.16" />
          <stop offset="1" stopColor="var(--lamp)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="80" cy="0" r="520" fill="url(#lamp)" />
      <circle cx="1360" cy="0" r="520" fill="url(#lamp)" />
      <g fill="none" stroke="var(--chalk)" strokeOpacity="0.07" strokeWidth="3">
        <circle cx="520" cy="900" r="330" />
        <circle cx="520" cy="900" r="470" />
        <path d="M0 760H1440" />
      </g>
    </svg>
  );
}
