/**
 * Pad Lab (phase 1). The point of this screen is proof: every button, trigger, stick, combo and
 * gesture must visibly register here before anything else is trusted.
 *
 * It has three jobs:
 *  1. Show the pad, live, with no interpretation.
 *  2. Show what the RECOGNISER thinks you did (the action list), which is what drills will score.
 *  3. Measure two numbers that matter: trigger depth curve and response time.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { InputEngine } from '../../core/gamepad/engine.ts';
import { KeyboardSource, PadSource, FakePadSource } from '../../core/gamepad/sources.ts';
import { BUTTON_IDS, type BtnId, type InputFrame, type InputSourceDriver, type PerformedAction } from '../../core/contracts/index.ts';
import { FC27_CLASSIC, ACTIONS } from '../../data/controls/fc27Classic.ts';
import { tuningRef, useTuning, ReactionClock } from '../store.ts';
import { PadDiagram } from '../components/PadDiagram.tsx';
import type { GestureEvent } from '../../core/gamepad/gestures.ts';

type SourceKind = 'auto' | 'keyboard' | 'fake';

const ACTION_NAME = new Map(ACTIONS.map((a) => [a.id, a.name]));

/** A guided check: do these, in order, and the layer is proven end to end. */
const GATES: { id: BtnId; label: string }[] = [
  { id: 'cross', label: 'Cross' },
  { id: 'circle', label: 'Circle' },
  { id: 'square', label: 'Square' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'l1', label: 'L1' },
  { id: 'r1', label: 'R1' },
  { id: 'l2', label: 'L2 past half' },
  { id: 'r2', label: 'R2 past half' },
  { id: 'l3', label: 'L3 click' },
  { id: 'r3', label: 'R3 click' },
  { id: 'dpadUp', label: 'D-pad up' },
  { id: 'dpadDown', label: 'D-pad down' },
  { id: 'dpadLeft', label: 'D-pad left' },
  { id: 'dpadRight', label: 'D-pad right' },
  { id: 'share', label: 'Share' },
  { id: 'options', label: 'Options' },
];

export function PadLab(): React.JSX.Element {
  const [tuning, setTuning] = useTuning();
  const [sourceKind, setSourceKind] = useState<SourceKind>('auto');
  const engineRef = useRef<InputEngine | null>(null);
  const [frame, setFrame] = useState<InputFrame | null>(null);
  const [status, setStatus] = useState<'waiting' | 'ready'>('waiting');
  const [padId, setPadId] = useState('');
  const [actions, setActions] = useState<{ name: string; confidence: number; at: number }[]>([]);
  const [gestures, setGestures] = useState<string[]>([]);
  const [gates, setGates] = useState<Set<BtnId>>(new Set());
  const [triggerDepth, setTriggerDepth] = useState<{ l2: number; r2: number; l2Max: number; r2Max: number }>({ l2: 0, r2: 0, l2Max: 0, r2Max: 0 });
  const clock = useMemo(() => new ReactionClock(), []);
  const [reaction, setReaction] = useState<{ last: number | null; median: number | null; n: number }>({ last: null, median: null, n: 0 });
  const [awaitingReaction, setAwaitingReaction] = useState(false);

  // Build the source and engine once per source choice, and drive it from rAF.
  useEffect(() => {
    const mkSource = (): InputSourceDriver => {
      if (sourceKind === 'keyboard') return new KeyboardSource(() => tuningRef.current['input.deadzone'], true);
      if (sourceKind === 'fake') {
        return new FakePadSource(
          {
            loopMs: 6000,
            keyframes: [
              { t: 0, buttons: {}, left: [0, 0], right: [0, 0] },
              { t: 600, buttons: { cross: 1 } },
              { t: 900, buttons: {} },
              { t: 1200, buttons: { r1: 1, circle: 1 } },
              { t: 1600, buttons: {} },
              { t: 2000, buttons: { l1: 1 }, right: [0.95, 0] },
              { t: 2700, buttons: {} },
              { t: 3200, buttons: { l2: 0.8, r2: 0.5 } },
              { t: 4200, buttons: {} },
              { t: 4400, buttons: { square: 1 } },
              { t: 4520, buttons: {} },
              { t: 4620, buttons: { cross: 1 } },
              { t: 4800, buttons: {} },
            ],
          },
          () => tuningRef.current['input.deadzone'],
        );
      }
      return new PadSource({
        deadzone: () => tuningRef.current['input.deadzone'],
        onPause: (_p, reason) => setActions((a) => [{ name: `— ${reason} —`, confidence: 1, at: performance.now() }, ...a].slice(0, 8)),
      });
    };

    const source = mkSource();
    const engine = new InputEngine(source, FC27_CLASSIC, () => tuningRef.current, {
      onAction: (a: PerformedAction) => {
        setActions((prev) => [{ name: ACTION_NAME.get(a.action) ?? a.action, confidence: a.confidence, at: performance.now() }, ...prev].slice(0, 8));
        const ms = clock.hit(performance.now());
        if (ms !== null) {
          setReaction({ last: Math.round(ms), median: clock.median ? Math.round(clock.median) : null, n: clock.count });
          setAwaitingReaction(false);
        }
      },
      onGesture: (g: GestureEvent) => {
        setGestures((prev) => [`${g.kind} ${g.dir}${g.to ? `→${g.to}` : ''}${g.kind === 'rotate' ? (g.clockwise ? ' ↻' : ' ↺') : ''} (${Math.round(g.durationMs)}ms)`, ...prev].slice(0, 6));
      },
    });
    engineRef.current = engine;

    const un = engine.onLifecycle((s) => {
      setStatus(s.ready ? 'ready' : 'waiting');
      setPadId(s.id);
    });

    let raf = 0;
    const t0 = performance.now();
    const loop = (now: number): void => {
      const f = engine.tick(now - t0);
      setFrame({ ...f });
      setGates((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const g of GATES) {
          const st = f.buttons[g.id];
          if (!st) continue;
          const pass = g.id === 'l2' || g.id === 'r2' ? st.value > 0.5 : st.down;
          if (pass && !next.has(g.id)) {
            next.add(g.id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setTriggerDepth((prev) => ({
        l2: f.buttons.l2.value,
        r2: f.buttons.r2.value,
        l2Max: Math.max(prev.l2Max, f.buttons.l2.value),
        r2Max: Math.max(prev.r2Max, f.buttons.r2.value),
      }));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      un();
      if (source instanceof KeyboardSource) source.dispose();
      engineRef.current = null;
    };
  }, [sourceKind, clock]);

  const startReactionTest = (): void => {
    clock.arm(performance.now());
    setAwaitingReaction(true);
  };

  const gateProgress = `${gates.size}/${GATES.length}`;
  const allGates = gates.size === GATES.length;

  return (
    <div>
      <h1 className="h1">Pad Lab</h1>
      <p className="lede">
        Nothing here is inferred. If a light does not come on when you press, the input layer does not see it and no
        drill can. Work down the checklist, then try the combos: the second panel is exactly what the drills will
        score, so a wrong reading here is a bug worth telling me about.
      </p>

      <div className="row" style={{ marginBottom: 16 }}>
        <span className={status === 'ready' ? 'pill on' : 'pill warn'}>
          <span className="dot" />
          {status === 'ready' ? (frame?.source === 'pad' ? 'Pad connected' : `${frame?.source ?? 'source'} active`) : 'Press any button'}
        </span>
        {padId && <span className="pill mono">{padId}</span>}
        <span className="pill">
          Checklist {gateProgress} {allGates ? '· complete' : ''}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {(['auto', 'keyboard', 'fake'] as SourceKind[]).map((k) => (
            <button key={k} className={sourceKind === k ? 'btn' : 'btn ghost'} onClick={() => setSourceKind(k)}>
              {k === 'auto' ? 'Gamepad' : k}
            </button>
          ))}
        </span>
      </div>

      <div className="row">
        <div className="card pad-wrap" style={{ flex: '1 1 620px' }}>
          <PadDiagram frame={frame} deadzone={tuning['input.deadzone']} />
          <div className="hint" style={{ marginTop: 6 }}>
            Dotted ring = radial deadzone ({tuning['input.deadzone'].toFixed(2)}). Triggers fill as you pull them: a
            half pull is a real input in FC, not a click.
          </div>
        </div>

        <div style={{ flex: '1 1 300px', display: 'grid', gap: 14 }}>
          <div className="card">
            <h2>What the game sees</h2>
            <div className="live-list">
              {actions.length === 0 && <div className="hint">Nothing recognised yet. Press Cross.</div>}
              {actions.map((a, i) => (
                <div className="live-item" key={`${a.name}-${a.at}-${i}`}>
                  <span>{a.name}</span>
                  <span className="mono">{Math.round(a.confidence * 100)}%</span>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <h2>Stick gestures</h2>
            <div className="live-list">
              {gestures.length === 0 && <div className="hint">Flick or rotate the right stick.</div>}
              {gestures.map((g, i) => (
                <div className="live-item" key={`${g}-${i}`}>
                  <span className="mono">{g}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="section-gap" />

      <div className="row">
        <div className="card" style={{ flex: '1 1 420px' }}>
          <h2>Checklist</h2>
          <div className="gates">
            {GATES.map((g) => (
              <button
                key={g.id}
                className={gates.has(g.id) ? 'btn' : 'btn ghost'}
                onClick={() => setGates((p) => new Set(p).add(g.id))}
                title="Click to tick by hand if you know the input works"
              >
                {gates.has(g.id) ? '✓ ' : ''}
                {g.label}
              </button>
            ))}
          </div>
          <div className="hint" style={{ marginTop: 10 }}>
            L3/R3 are stick clicks. If they never light, your pad is not reporting the standard mapping: run the remap
            wizard in settings.
          </div>
        </div>

        <div className="card" style={{ flex: '1 1 320px' }}>
          <h2>Trigger depth</h2>
          {(['l2', 'r2'] as const).map((t) => (
            <div key={t} style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="mono">{t.toUpperCase()}</span>
                <span className="mono">{(triggerDepth[t] * 100).toFixed(0)}% (peak {(triggerDepth[t === 'l2' ? 'l2Max' : 'r2Max'] * 100).toFixed(0)}%)</span>
              </div>
              <div className="bar trig">
                <i style={{ width: `${triggerDepth[t] * 100}%` }} />
              </div>
            </div>
          ))}
          <h2 style={{ marginTop: 18 }}>Response time</h2>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
            <button className="btn ghost" onClick={startReactionTest} disabled={awaitingReaction}>
              {awaitingReaction ? 'Press anything…' : 'Start test'}
            </button>
            <div>
              <div className="big-val">{reaction.last !== null ? `${reaction.last} ms` : '—'}</div>
              <div className="hint">
                median {reaction.median !== null ? `${reaction.median} ms` : '—'} over {reaction.n}
              </div>
            </div>
          </div>
          <div className="hint" style={{ marginTop: 8 }}>
            This is your raw button reaction, not a game number. Under 250 ms is normal; under 200 ms is quick. Mastery
            targets in drills use it as the floor.
          </div>
        </div>
      </div>

      <div className="section-gap" />

      <div className="card">
        <h2>All sixteen buttons, one row each</h2>
        <table className="grid">
          <thead>
            <tr>
              <th>Button</th>
              <th>Down</th>
              <th>Value</th>
              <th>Held</th>
            </tr>
          </thead>
          <tbody>
            {BUTTON_IDS.map((id) => {
              const st = frame?.buttons[id];
              const held = engineRef.current?.holdMs(id) ?? 0;
              return (
                <tr key={id}>
                  <td className="mono">{id}</td>
                  <td>{st?.down ? <span className="pill on">down</span> : <span className="pill">up</span>}</td>
                  <td className="mono">{st ? st.value.toFixed(2) : '—'}</td>
                  <td className="mono">{held > 0 ? `${Math.round(held)} ms` : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="section-gap" />

      <div className="card">
        <h2>Input settings</h2>
        <div className="row">
          {(['input.deadzone', 'input.bufferMs', 'input.doubleTapMs', 'input.holdThresholdMs', 'input.flickMinSpeed'] as const).map((k) => (
            <label key={k} style={{ flex: '1 1 200px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="hint">{k.split('.')[1]}</span>
                <span className="mono">{tuning[k]}</span>
              </div>
              <input
                type="range"
                style={{ width: '100%' }}
                min={0}
                max={k === 'input.deadzone' ? 0.4 : k === 'input.bufferMs' ? 400 : k === 'input.doubleTapMs' ? 400 : k === 'input.holdThresholdMs' ? 600 : 3}
                step={k === 'input.deadzone' ? 0.01 : 1}
                value={tuning[k]}
                onChange={(e) => setTuning(k, Number(e.target.value))}
              />
            </label>
          ))}
        </div>
        <div className="hint" style={{ marginTop: 8 }}>
          The buffer and deadzone apply to new sessions and to this screen's recogniser immediately. Everything else is
          in <strong>Tuning</strong>.
        </div>
      </div>
    </div>
  );
}
