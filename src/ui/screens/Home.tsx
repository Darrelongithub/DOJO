import { AREAS, TUNING_SPECS } from '../../core/contracts/index.ts';
import { ACTIONS } from '../../data/controls/fc27Classic.ts';

export interface HomeProps {
  go: (id: string) => void;
}

/**
 * Home also doubles as the honest state of the build. No fake screens: what is not built says so,
 * and it says what is coming rather than showing a dead button.
 */
const BUILT: Record<string, string> = {
  padlab: 'Phase 1 — the full input layer, live.',
  controls: 'All 100+ FC 27 Classic actions, sourced and searchable.',
  tuning: 'Every number the sim uses, ready to feel.',
};

export function Home({ go }: HomeProps): React.JSX.Element {
  const skillCount = ACTIONS.filter((a) => a.situation === 'skill').length;
  return (
    <div>
      <h1 className="h1">Make the real game easier</h1>
      <p className="lede">
        A training ground for your hands, not another football game. Everything here is built to transfer: the same
        button chords, the same timing windows, the same decisions you face in FC. Start in Pad Lab — if the input
        layer cannot see your pad, nothing else works.
      </p>

      <div className="row">
        <button className="card" onClick={() => go('padlab')} style={{ textAlign: 'left', cursor: 'pointer', flex: '1 1 260px' }}>
          <h2>Start here</h2>
          <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Pad Lab</div>
          <div className="hint" style={{ marginTop: 6 }}>{BUILT.padlab}</div>
        </button>
        <div className="card" style={{ flex: '1 1 200px' }}>
          <h2>Loaded</h2>
          <div className="big-val">{ACTIONS.length} actions</div>
          <div className="hint">{skillCount} skill moves, 12 curriculum areas, {TUNING_SPECS.length} tunable numbers.</div>
        </div>
        <div className="card" style={{ flex: '1 1 260px' }}>
          <h2>State of the build</h2>
          <table className="grid">
            <tbody>
              <tr>
                <td>Input layer</td>
                <td className="hint">built, test-covered</td>
              </tr>
              <tr>
                <td>Pitch, ball, feel</td>
                <td className="hint">next</td>
              </tr>
              <tr>
                <td>Drills &amp; coach</td>
                <td className="hint">after the pitch is fun</td>
              </tr>
              <tr>
                <td>Film Room</td>
                <td className="hint">needs the AI server</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="section-gap" />

      <div className="card">
        <h2>The twelve areas</h2>
        <div className="gates">
          {AREAS.map((a) => (
            <div key={a.id} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
              <span className="mono" style={{ color: 'var(--accent-dim)', width: 22 }}>{String(a.no).padStart(2, '0')}</span>
              <span>
                <strong style={{ textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 14 }}>{a.name}</strong>
                <div className="hint">{a.blurb}</div>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
