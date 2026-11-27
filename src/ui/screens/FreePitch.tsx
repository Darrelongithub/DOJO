/**
 * The empty pitch: the phase-2 feel test.
 *
 * Laid out like design/pitch-drill.html: the pitch is the whole frame, the title sits over it top
 * left, the state numbers top right, the power bar centred at the bottom, and the last verdict in a
 * chalk card. Nothing is a panel beside a pitch — the pitch is the screen.
 *
 * Every number here is live. There is no drill, no clock and no target score, because the question
 * this screen exists to answer is "is moving, passing and shooting fun for five minutes", and a
 * target would let you answer a different question.
 */

import { useCallback, useState } from 'react';
import type { HumanIntent, WorldState } from '../../core/contracts/index.ts';
import { createWorld } from '../../core/sim/world.ts';
import { tuningRef, useTuning } from '../store.ts';
import { usePitch, intentFromInput } from '../usePitch.ts';
import { useKicking } from '../useKicking.ts';
import { PowerBar } from '../components/PowerBar.tsx';
import { PromptChips } from '../components/PromptChips.tsx';
import { FlashBanner } from '../components/FlashBanner.tsx';

export function FreePitch(): React.JSX.Element {
  const [tuning] = useTuning();
  const [goals, setGoals] = useState<[number, number]>([0, 0]);
  const [touches, setTouches] = useState(0);
  const [lastKick, setLastKick] = useState<{ kind: string; power: number; speed: number; onTarget: boolean } | null>(null);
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
      if (r.kicked) {
        setTouches((n) => n + 1);
        // Where the ball ended up, so the card can say whether it beat the keeper.
        const onTarget = Math.abs(w.ball.pos.y - 34) < 3.66 && w.ball.pos.x > 90;
        setLastKick({ kind: r.kicked.kind, power: r.kicked.power, speed: r.kicked.speed, onTarget });
      }
    },
  });

  const powerPct = Math.round(kicking.preview * 100);
  // The target plate the design shows: 45–60% is where a controlled pass or a placed shot lives.
  const inTarget = powerPct >= 45 && powerPct <= 60;

  return (
    <div className="pitch-screen">
      <canvas ref={pitch.canvasRef} aria-label="Live pitch, full screen" />
      <FlashBanner flash={pitch.flashText} />

      <div className="pitch-title">
        <span className="h-screen" style={{ fontSize: 52 }}>
          Empty pitch
        </span>
        <span className="tiny">No drill, no clock, no score. Move, pass, shoot until it feels right.</span>
      </div>

      <div className="pitch-stats">
        <div>
          <div className="num-lg">{goals[0]}–{goals[1]}</div>
          <div className="tiny">goals</div>
        </div>
        <div>
          <div className="num-lg">{touches}</div>
          <div className="tiny">strikes</div>
        </div>
        <div>
          <div className="num-lg">{pitch.fps}</div>
          <div className="tiny">fps · {pitch.dropped} dropped</div>
        </div>
      </div>

      {lastKick && (
        <div className="verdict-card">
          <strong>{lastKick.onTarget ? 'On target' : 'Off target'}</strong>
          <span>
            {Math.round(lastKick.power * 100)}% power · {lastKick.speed.toFixed(1)} m/s · {lastKick.kind}
          </span>
        </div>
      )}

      <div className="pitch-footer">
        <div className="row" style={{ gap: 10 }}>
          <PromptChips buttons={['cross', 'circle', 'triangle', 'square']} held={pitch.frame?.buttons ?? null} size="small" />
        </div>
        <div className="power-block">
          <div className="spread tiny">
            <span>Power while held · full at {tuning['kick.holdFull']} s</span>
            <span>{inTarget ? 'In the calm band' : '45 to 60% is the controlled band'}</span>
          </div>
          <PowerBar value={kicking.preview} target={[0.45, 0.6]} />
        </div>
        <div className="tiny" style={{ maxWidth: 300 }}>
          Pass assist {tuning['assist.pass']}% · shot assist {tuning['assist.shot']}%
          <br />
          Kicks fire on release. Tap is a pass; hold Circle is a shot.
        </div>
      </div>
    </div>
  );
}
