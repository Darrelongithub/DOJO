/**
 * Screens that are not built yet, said plainly.
 *
 * The brief forbids fake or placeholder screens: every button works or is not there. So these are not
 * mock-ups of a Film Room with sample data. They state what is missing, what it needs, and what does
 * work today, and the only button is a real one that goes somewhere real.
 */

import { useEffect, useState } from 'react';
import { GAPS } from '../../data/gaps.ts';

export function MissingScreen({
  title,
  what,
  needs,
  works,
  go,
  home = 'home',
}: {
  title: string;
  what: string;
  needs: string[];
  works: string[];
  go: (id: string) => void;
  home?: string;
}): React.JSX.Element {
  return (
    <div className="screen screen-pad">
      <h1 className="h-screen">{title}</h1>
      <p className="body muted" style={{ maxWidth: 760 }}>
        {what}
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 48 }}>
        <div className="col" style={{ gap: 10 }}>
          <strong className="note-strong flare">What it needs first</strong>
          {needs.map((n) => (
            <div key={n} className="body">
              · {n}
            </div>
          ))}
        </div>
        <div className="col" style={{ gap: 10 }}>
          <strong className="note-strong good">What works today</strong>
          {works.map((n) => (
            <div key={n} className="body">
              · {n}
            </div>
          ))}
        </div>
      </div>
      <div className="row" style={{ gap: 12 }}>
        <button className="action" onClick={() => go(home)}>
          Back to training
        </button>
      </div>
      <span className="tiny">
        No sample data on this screen on purpose. What you see here is the real state of the build.
      </span>
    </div>
  );
}

/** The gap ledger from the brief, plus every gap the builder has found since. */
export function GapLedger(): React.JSX.Element {
  return (
    <div className="screen screen-pad" style={{ gap: 16 }}>
      <div>
        <h1 className="h-screen">Gap ledger</h1>
        <p className="body muted" style={{ maxWidth: 780 }}>
          Everything DOJO cannot do, stated where you can see it. The brief asks for honesty here, including gaps we
          cannot close at all. If you find one that is missing, tell me and it goes in.
        </p>
      </div>
      <div className="scroll-y" style={{ flexGrow: 1 }}>
        <table className="grid-table">
          <thead>
            <tr>
              <th style={{ width: '26%' }}>Gap</th>
              <th style={{ width: '42%' }}>Our response</th>
              <th style={{ width: 130 }}>Status</th>
              <th>Honest note</th>
            </tr>
          </thead>
          <tbody>
            {GAPS.map((g) => (
              <tr key={g.gap}>
                <td style={{ fontWeight: 600 }}>{g.gap}</td>
                <td className="body">{g.response}</td>
                <td>
                  <span className={`badge ${g.status === 'closed' ? 'good' : g.status === 'partial' ? 'flare' : ''}`}>{g.status}</span>
                </td>
                <td className="tiny">{g.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Health of the local AI server, so "no keys" is visible rather than mysterious. */
export function useServerHealth(): { groq: boolean; gemini: boolean; ok: boolean; checked: boolean } {
  const [state, setState] = useState({ groq: false, gemini: false, ok: false, checked: false });
  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { groq?: boolean; gemini?: boolean }) => setState({ groq: Boolean(j.groq), gemini: Boolean(j.gemini), ok: true, checked: true }))
      .catch(() => setState({ groq: false, gemini: false, ok: false, checked: true }));
  }, []);
  return state;
}
