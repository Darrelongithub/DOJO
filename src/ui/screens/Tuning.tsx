/**
 * Tuning panel. Rendered from the registry, so a number cannot exist in the sim without appearing
 * here with its range and a plain-English hint. Every change persists.
 */

import { useMemo, useState } from 'react';
import { TUNING_LIST, type TuningGroup } from '../../core/contracts/index.ts';
import { useTuning } from '../store.ts';

const GROUPS: TuningGroup[] = ['Movement', 'Ball', 'Kicking', 'Assist', 'Input', 'Feel'];

export function Tuning(): React.JSX.Element {
  const [values, set, reset] = useTuning();
  const [group, setGroup] = useState<TuningGroup>('Movement');
  const specs = useMemo(() => TUNING_LIST.filter((s) => s.group === group), [group]);

  return (
    <div>
      <h1 className="h1">Tuning</h1>
      <p className="lede">
        These are starting values, not gospel. Change one, feel it, keep it if it makes the real game easier. Everything
        saves as you drag and survives a refresh. If you break something, reset the group.
      </p>

      <div className="row" style={{ marginBottom: 14 }}>
        {GROUPS.map((g) => (
          <button key={g} className={group === g ? 'btn' : 'btn ghost'} onClick={() => setGroup(g)}>
            {g}
          </button>
        ))}
        <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={reset}>
          Reset everything
        </button>
      </div>

      <div className="card">
        <table className="grid">
          <thead>
            <tr>
              <th style={{ width: 220 }}>Setting</th>
              <th style={{ width: 260 }}>Value</th>
              <th>What it changes</th>
            </tr>
          </thead>
          <tbody>
            {specs.map((s) => (
              <tr key={s.key}>
                <td>
                  <div style={{ fontWeight: 700 }}>{s.label}</div>
                  <div className="hint mono">{s.key}</div>
                </td>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <input
                      type="range"
                      min={s.min}
                      max={s.max}
                      step={s.step}
                      value={values[s.key]}
                      onChange={(e) => set(s.key, Number(e.target.value))}
                      style={{ flex: 1, accentColor: 'var(--accent)' }}
                      aria-label={s.label}
                    />
                    <span className="mono" style={{ width: 76, textAlign: 'right' }}>
                      {values[s.key]}
                      {s.unit ? ` ${s.unit}` : ''}
                    </span>
                  </div>
                </td>
                <td className="hint">{s.hint}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="section-gap" />
      <div className="card">
        <h2>Defaults for this group</h2>
        <div className="hint">
          {specs.map((s) => (
            <span key={s.key} style={{ marginRight: 14, display: 'inline-block' }}>
              {s.label}: <span className="mono">{s.default}{s.unit ? ` ${s.unit}` : ''}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
