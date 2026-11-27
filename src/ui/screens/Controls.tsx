/**
 * Controls sheet. Generated from the preset, so what you see is exactly what the recogniser knows.
 * Contested entries are marked: where sources disagree, you decide.
 */

import { useMemo, useState } from 'react';
import { ACTIONS } from '../../data/controls/fc27Classic.ts';
import { describeAction } from '../../core/contracts/index.ts';
import type { ControlAction } from '../../core/contracts/index.ts';
import { AREAS } from '../../core/contracts/index.ts';

const GROUPS: { key: ControlAction['situation']; label: string }[] = [
  { key: 'movement', label: 'Movement' },
  { key: 'attacking', label: 'Attacking — simple' },
  { key: 'advanced', label: 'Attacking — advanced' },
  { key: 'defending', label: 'Defending' },
  { key: 'keeper', label: 'Goalkeeper' },
  { key: 'setpiece', label: 'Set pieces' },
  { key: 'tactics', label: 'Tactics' },
  { key: 'skill', label: 'Skill moves' },
];

export function Controls(): React.JSX.Element {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<ControlAction['situation'] | 'all'>('all');
  const [onlyContested, setOnlyContested] = useState(false);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return ACTIONS.filter(
      (a) =>
        (group === 'all' || a.situation === group) &&
        (!onlyContested || a.contested) &&
        (needle === '' ||
          a.name.toLowerCase().includes(needle) ||
          describeAction(a).toLowerCase().includes(needle) ||
          a.purpose.toLowerCase().includes(needle)),
    );
  }, [q, group, onlyContested]);

  return (
    <div>
      <h1 className="h1">Controls</h1>
      <p className="lede">
        FC 27 Classic, read from fifplay on 2026-11-27 and cross-checked against three skill-move lists. If your game
        is a different version or preset, your in-game list wins: every action below can be rebound in settings, and
        anything the sources disagree on is marked <span className="tag contested">contested</span>.
      </p>

      <div className="row" style={{ marginBottom: 14 }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search an action or a button…"
          style={{ background: 'var(--surface-2)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 999, padding: '9px 16px', minWidth: 280 }}
        />
        <select
          value={group}
          onChange={(e) => setGroup(e.target.value as ControlAction['situation'] | 'all')}
          style={{ background: 'var(--surface-2)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, padding: '9px 12px' }}
        >
          <option value="all">All situations</option>
          {GROUPS.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </select>
        <button className={onlyContested ? 'btn' : 'btn ghost'} onClick={() => setOnlyContested((v) => !v)}>
          Contested only
        </button>
        <span className="pill">{filtered.length} actions</span>
      </div>

      <div className="card">
        <table className="grid">
          <thead>
            <tr>
              <th style={{ width: '32%' }}>Action</th>
              <th style={{ width: '30%' }}>Input</th>
              <th>Why it matters</th>
              <th style={{ width: 70 }}>Area</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((a) => (
              <tr key={a.id}>
                <td>
                  {a.name}
                  {a.stars ? <span className="tag">{a.stars}★</span> : null}
                  {a.contested && <span className="tag contested">contested</span>}
                </td>
                <td className="mono">{describeAction(a) || '—'}</td>
                <td className="hint">
                  {a.purpose}
                  {a.contested && (
                    <div style={{ marginTop: 4, color: 'var(--warn)' }}>{a.contested}</div>
                  )}
                </td>
                <td className="hint">{AREAS.find((x) => x.no === a.area)?.id}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && <div className="hint" style={{ padding: 12 }}>No action matches. Try a button name like “Circle”.</div>}
      </div>
    </div>
  );
}
