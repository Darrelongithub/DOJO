/**
 * The empty pitch (phase 2). Not a drill: the place where moving, passing and shooting have to be fun
 * for five minutes with nothing else going on. That is the brief's own bar for phase 2, so it gets a
 * screen rather than being buried in a drill.
 *
 * Everything is real: you move, you pass, you shoot, the ball curves, the keeper in the drill version
 * is the AI. The overlay readouts exist so tuning has feedback, not to decorate.
 */

import { useCallback, useState } from 'react';
import type { HumanIntent, WorldState } from '../../core/contracts/index.ts';
import { createWorld } from '../../core/sim/world.ts';
import { tuningRef, useTuning } from '../store.ts';
import { usePitch, intentFromInput } from '../usePitch.ts';
import { useKicking } from '../useKicking.ts';
import { ButtonGlyph } from '../components/ButtonGlyph.tsx';
import { FlashBanner } from '../components/FlashBanner.tsx';

export function FreePitch(): React.JSX.Element {
  const [tuning] = useTuning();
  const [goals, setGoals] = useState<[number, number]>([0, 0]);
  const kicking = useKicking();

  const init = useCallback(
    (): WorldState =>
      createWorld({
        humans: 1,
        perSide: 6,
        style: 'balanced',
        playerAt: { x: 40, y: 34 },
        facing: 0,
      }),
    [],
  );

  const pitch = usePitch({
    init,
    intent: (w, engine): HumanIntent => {
      const base = intentFromInput(w, engine, tuningRef.current);
      // Power comes from the release, not the press, so the kick request is built here, once.
      return { ...base, kick: kicking.resolve(w, engine, tuningRef.current) };
    },
    onStep: (w, r) => {
      if (r.goal !== null) setGoals([w.score[0], w.score[1]]);
    },
  });

  const cam = { x: 52.5, y: 34, span: 78, tilt: 0.55 };

  return (
    <div className="screen screen-pad" style={{ gap: 16 }}>
      <div className="spread">
        <div style={{ font: '700 32px/1 var(--font-head)' }}>
          Empty pitch <span className="muted">· feel test, no drill, no score</span>
        </div>
        <div className="row" style={{ gap: 14 }}>
          <span className="num-sm" style={{ fontSize: 30 }}>
            {goals[0]}–{goals[1]}
          </span>
          <span className="mono tiny">
            {pitch.fps} fps · {pitch.ticks} ticks · {pitch.dropped} dropped
          </span>
        </div>
      </div>

      <div className="pitch-frame" style={{ flexGrow: 1, minHeight: 0 }}>
        <canvas ref={pitch.canvasRef} aria-label="Live pitch" />
        <span className="pitch-tag">Move with the left stick · R2 sprint · Cross pass · Circle shoot</span>
        <FlashBanner flash={pitch.flashText} />
      </div>

      <div className="row" style={{ gap: 22, flexWrap: 'wrap', flex: '0 0 auto' }}>
        <div className="row" style={{ gap: 12 }}>
          <ButtonGlyph btn="cross" down={pitch.frame?.buttons.cross.down ?? false} size={52} />
          <span className="tiny">pass</span>
          <ButtonGlyph btn="circle" down={pitch.frame?.buttons.circle.down ?? false} size={52} />
          <span className="tiny">shoot</span>
          <ButtonGlyph btn="triangle" down={pitch.frame?.buttons.triangle.down ?? false} size={52} />
          <span className="tiny">through</span>
          <ButtonGlyph btn="square" down={pitch.frame?.buttons.square.down ?? false} size={52} />
          <span className="tiny">lob</span>
        </div>
        <div className="col" style={{ gap: 4, minWidth: 220 }}>
          <span className="tiny">Power while held · full at {tuning['kick.holdFull']} s</span>
          <div className="gauge">
            <div className="gauge-fill" style={{ width: `${Math.round(kicking.preview * 100)}%` }} />
          </div>
        </div>
        <span className="tiny" style={{ minWidth: 260 }}>
          {kicking.lastKick
            ? `${kicking.lastKick.kind} · ${Math.round(kicking.lastKick.power * 100)}% power`
            : 'Nothing struck yet. Hold Circle for a second to see the power go up.'}
        </span>
        <span className="tiny" style={{ marginLeft: 'auto' }}>
          Pass assist {tuning['assist.pass']}% · shot assist {tuning['assist.shot']}% — change it in Tuning
        </span>
      </div>

      <div className="row" style={{ gap: 10, flex: '0 0 auto' }}>
        <button className="badge" onClick={() => pitch.flash('Camera is fixed at broadcast width; the tuning panel has the feel numbers', 'info')}>
          Why can I not zoom?
        </button>
        <span className="tiny">
          Camera {cam.span} m wide at {Math.round(cam.tilt * 100)}% tilt. Feel numbers live in Tuning.
        </span>
      </div>
    </div>
  );
}

