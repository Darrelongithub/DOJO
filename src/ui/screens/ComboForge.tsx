/**
 * Combo Forge: the five-stage learning loop on a live pitch.
 *
 * Layout follows design/combo-forge-do-it.html and design/combo-forge-read-it.html: a stage strip at the
 * top, the pitch as the largest thing on screen, prompts and notes beside it. The brief is explicit
 * that this is never prompts alone, so the pitch stays mounted for every stage except the two
 * question stages, which use a frozen frame on purpose.
 *
 * Every control on this screen does something real:
 *   Watch    — plays the ideal line on the live pitch, slow then at speed, then "I have watched it".
 *   Do       — you perform it. Hold length is read from the pad, the kick resolves on release, and
 *              "Score this rep" judges what actually happened to the ball.
 *   Read     — a frozen moment, the name hidden, a clock, and a choice.
 *   Pressure — the same, mixed, with a shorter clock and closing defenders drawn as such.
 *   Real game— one homework line, logged as self-reported until the journal exists.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { STAGES, STAGE_BRIEF, STAGE_LABEL, type Scenario, type StageId } from '../../core/contracts/index.ts';
import type { HumanIntent, WorldState } from '../../core/contracts/index.ts';
import { createWorld, resetScene } from '../../core/sim/world.ts';
import { createPlayer } from '../../core/sim/player.ts';
import { stepBall } from '../../core/sim/ball.ts';
import { tuningRef } from '../store.ts';
import { usePitch, intentFromInput } from '../usePitch.ts';
import { GhostLine } from '../components/GhostLine.tsx';
import { ScenarioPitch } from '../components/ScenarioPitch.tsx';
import { PromptChips } from '../components/PromptChips.tsx';
import { PowerBar } from '../components/PowerBar.tsx';
import { FlashBanner } from '../components/FlashBanner.tsx';
import { useKicking } from '../useKicking.ts';
import { followCamera } from '../../core/sim/render.ts';
import { useSkillLoop } from '../useSkillLoop.ts';
import { SKILL_CATALOGUE, scenarioFor, type SkillEntry } from '../../data/skills.ts';

export interface ComboForgeProps {
  skillId: string;
  go: (id: string) => void;
}

export function ComboForge({ skillId, go }: ComboForgeProps): React.JSX.Element {
  const api = useSkillLoop();
  const entry: SkillEntry = SKILL_CATALOGUE[skillId] ?? SKILL_CATALOGUE.finesseShot!;
  const loop = api.loops[entry.id];
  const autoStage: StageId = loop?.stage ?? 'watch';

  const [stageOverride, setStageOverride] = useState<StageId | null>(null);
  const active: StageId = stageOverride ?? autoStage;
  const [rep, setRep] = useState(0);
  const [lastNote, setLastNote] = useState<string | null>(null);
  const [lastGood, setLastGood] = useState<boolean | null>(null);
  const [attemptPath, setAttemptPath] = useState<{ x: number; y: number }[]>([]);
  const [ghostPath, setGhostPath] = useState<{ x: number; y: number }[]>([]);
  const [watchClock, setWatchClock] = useState(0);

  const entryRef = useRef(entry);
  entryRef.current = entry;
  const activeRef = useRef(active);
  activeRef.current = active;

  /* ------------------------------------------------------------------ world */

  const initWorld = useCallback((): WorldState => {
    const e = entryRef.current;
    const w = createWorld({
      humans: 1,
      perSide: 0,
      style: 'balanced',
      ballAt: e.demo.ball,
      playerAt: e.demo.player,
      facing: e.demo.facing,
    });
    for (const d of e.demo.defenders ?? []) {
      w.players.push(createPlayer(100 + w.players.length, 1, d, false));
    }
    // A keeper is a keeper, not a defender: the AI plans his role from the roster, and a
    // keeper-role player stays on his line instead of pressing the ball out of his goal.
    w.players.push(createPlayer(150, 1, e.demo.keeper ?? { x: 101, y: 34 }, false, 'keeper'));
    const human = w.players[0]!;
    human.control = 1;
    w.ball.lastTouch = 0;
    w.ball.lastTouchPlayer = human.id;
    return w;
  }, []);

  const pathRef = useRef<{ x: number; y: number }[]>([]);
  const kicking = useKicking();
  const settledAt = useRef<number>(0);
  // The step callback runs 120 times a second and must not close over a stale scoreRep.
  const scoreRepRef = useRef<() => void>(() => undefined);
  const scoredThisRep = useRef<boolean>(true);

  /* ------------------------------------------------------------------ pitch */

  const pitch = usePitch({
    init: initWorld,
    // A drill wants to see the ball, not the whole stadium; the feel-test pitch keeps the wide view.
    // Follow the ball along the pitch, keep the width fixed: a drill that pans vertically is nauseating.
    camera: (w) => followCamera({ x: w.ball.pos.x, y: 34 }, 62),
    paused: active === 'read' || active === 'pressure' || active === 'realGame',
    intent: (w, engine): HumanIntent => {
      const base = intentFromInput(w, engine, tuningRef.current);
      if (activeRef.current !== 'do') return base;
      return { ...base, kick: kicking.resolve(w, engine, tuningRef.current) };
    },
    onStep: (w, r) => {
      if (activeRef.current !== 'do') return;
      if (r.kicked) scoredThisRep.current = false;
      pathRef.current.push({ ...w.ball.pos });
      if (pathRef.current.length > 240) pathRef.current.shift();
      if (r.goal !== null) {
        pitchRef.current.flash('That is the goal. The bend is in the line on the right.', 'good');
        pathRef.current = [];
        scoredThisRep.current = true;
        settledAt.current = 0;
        setRep((n) => n + 1);
        return;
      }
      // The rep ends by itself: ball at rest, or four seconds after the strike. Never a "score me" button.
      const speed = Math.hypot(w.ball.vel.x, w.ball.vel.y);
      const now = performance.now();
      if (speed < 0.35) {
        if (!settledAt.current) settledAt.current = now;
        if (now - settledAt.current > 450 && !scoredThisRep.current) {
          scoredThisRep.current = true;
          scoreRepRef.current();
        }
      } else {
        settledAt.current = 0;
      }
    },
  });

  const pitchRef = useRef(pitch);
  pitchRef.current = pitch;

  /* ------------------------------------------------------------------ watch stage: scripted ideal */

  const [watchPass, setWatchPass] = useState(0);
  const [watchDone, setWatchDone] = useState(false);

  useEffect(() => {
    if (active !== 'watch') return;
    setGhostPath([]);
    setWatchDone(false);
    setWatchClock(0);
    let raf = 0;
    let last = performance.now();
    let t = 0;
    let struck = false;
    const path: { x: number; y: number }[] = [];
    const SLOW_UNTIL = 4.2;

    const tick = (now: number): void => {
      const w = pitchRef.current.worldRef.current;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!w) {
        raf = requestAnimationFrame(tick);
        return;
      }
      // Slow first, then the same rep at full speed. Frames are scaled, not skipped, so the curve is
      // the same curve at both speeds.
      const speed = t < SLOW_UNTIL ? 0.4 : 1;
      t += dt * speed;
      const e = entryRef.current;
      const human = w.players.find((p) => p.human);
      if (human) {
        const cutEnd = { x: e.demo.player.x + 6.5, y: e.demo.player.y - 4.5 };
        const k = Math.min(1, t / 1.05);
        if (!struck) {
          human.pos = {
            x: e.demo.player.x + (cutEnd.x - e.demo.player.x) * k,
            y: e.demo.player.y + (cutEnd.y - e.demo.player.y) * k,
          };
          human.facing = Math.atan2(-0.4, 1);
          w.ball.pos = { x: human.pos.x + Math.cos(human.facing) * 1.1, y: human.pos.y + Math.sin(human.facing) * 1.1 };
          w.ball.vel = { x: 0, y: 0 };
          if (k >= 1) {
            struck = true;
            const goalY = 34 + 2.9;
            const aim = Math.atan2(goalY - w.ball.pos.y, 105 - w.ball.pos.x);
            w.ball.vel = { x: Math.cos(aim) * 25, y: Math.sin(aim) * 25 };
            w.ball.spin = 24;
            w.ball.z = 0.04;
            w.ball.vz = 1.3;
          }
        } else {
          // The demo runs the real ball physics, so what you watch is what will happen to your ball.
          stepBall(w.ball, dt * speed, { tuning: tuningRef.current });
        }
        path.push({ ...w.ball.pos });
        if (path.length > 300) path.shift();
        setGhostPath(path.slice());
      }
      setWatchClock(t);
      if (t < 9) raf = requestAnimationFrame(tick);
      else setWatchDone(true);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, watchPass]);

  /* ------------------------------------------------------------------ read / pressure clock */

  const [scenario, setScenario] = useState<Scenario>(() => scenarioFor(entry, 0));
  const [clockLeft, setClockLeft] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);
  const [choiceResult, setChoiceResult] = useState<{ ok: 'best' | 'defensible' | 'wrong' | 'timeout'; text: string } | null>(null);
  const startRef = useRef(0);

  useEffect(() => {
    if (active !== 'read' && active !== 'pressure') return;
    const s = scenarioFor(entry, rep + (active === 'pressure' ? 31 : 0));
    setScenario(s);
    setChoice(null);
    setChoiceResult(null);
    const total = active === 'pressure' ? (s.pressure?.clockMs ?? 2600) : 6000;
    startRef.current = performance.now();
    setClockLeft(total);
    let raf = 0;
    const tick = (): void => {
      const left = total - (performance.now() - startRef.current);
      setClockLeft(Math.max(0, left));
      if (left <= 0) {
        setChoiceResult((c) => c ?? { ok: 'timeout', text: `Out of time. The clock is part of the skill. ${labelOf(s.best)} was there.` });
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, rep, entry]);

  // Record a timeout once, when the clock first hits zero.
  const timeoutRecorded = useRef<number>(-1);
  useEffect(() => {
    if (choiceResult?.ok !== 'timeout') return;
    if (timeoutRecorded.current === rep) return;
    timeoutRecorded.current = rep;
    api.submit({
      skill: entry.id,
      stage: active === 'pressure' ? 'pressure' : 'read',
      choiceCorrect: false,
      execCorrect: false,
      score: 0,
      responseMs: active === 'pressure' ? 2600 : 6000,
      chose: 'none',
      ideal: scenario.best,
      feedback: 'No answer inside the clock.',
    });
  }, [choiceResult, rep, active, entry.id, scenario.best, api]);

  const answer = (action: string): void => {
    if (choiceResult) return;
    setChoice(action);
    const responseMs = performance.now() - startRef.current;
    const stage: StageId = active === 'pressure' ? 'pressure' : 'read';
    if (action === scenario.best) {
      setChoiceResult({ ok: 'best', text: `Correct. ${entry.whyItWorks}` });
      api.submit({
        skill: entry.id,
        stage,
        choiceCorrect: true,
        execCorrect: true,
        score: Math.round(100 - Math.min(45, responseMs / 70)),
        responseMs,
        chose: action,
        ideal: scenario.best,
        feedback: entry.whyItWorks,
      });
      return;
    }
    const defensible = scenario.defensible.find((d) => d.action === action);
    const wrong = scenario.wrong.find((d) => d.action === action);
    const text = defensible
      ? `Sensible, and it keeps the ball. ${defensible.tradeoff} The better answer was ${labelOf(scenario.best)}.`
      : wrong
        ? `No. ${wrong.why}`
        : 'That does not solve this moment.';
    setChoiceResult({ ok: defensible ? 'defensible' : 'wrong', text });
    api.submit({
      skill: entry.id,
      stage,
      choiceCorrect: false,
      execCorrect: Boolean(defensible),
      score: defensible ? 55 : 0,
      responseMs,
      chose: action,
      ideal: scenario.best,
      feedback: text,
    });
  };

  /* ------------------------------------------------------------------ do stage: judge a rep */

  const scoreRep = (): void => {
    const w = pitch.worldRef.current;
    if (!w) return;
    const path = pathRef.current;
    const last = path[path.length - 1] ?? w.ball.pos;
    const travelled = path.length;
    const distToGoal = Math.hypot(last.x - 105, last.y - 34);
    const curled = Math.abs(w.ball.spin) > 4 || path.some((p, i) => i > 0 && p.y !== path[i - 1]!.y);
    const onTarget = distToGoal < 10;
    const exec = onTarget && travelled > 10;
    const note = onTarget
      ? curled
        ? 'On target with bend. That is the shot. Next rep: try it from a stride earlier.'
        : 'On target, but it went straight. Aim further across the ball to get the bend.'
      : distToGoal < 24
        ? 'The ball never came back in. Your contact looks late: press as it arrives, not after.'
        : 'The aim was not carried through. Hold the stick into the far corner through the strike.';
    setLastGood(exec);
    setLastNote(note);
    setAttemptPath([...path]);
    pathRef.current = [];
    api.submit({
      skill: entry.id,
      stage: 'do',
      choiceCorrect: null,
      execCorrect: exec,
      score: onTarget ? Math.max(45, Math.round(95 - distToGoal * 2)) : Math.max(10, Math.round(55 - distToGoal)),
      responseMs: null,
      feedback: note,
    });
    setRep((r) => r + 1);
    // Arm the next rep: nothing scores until the ball is struck again.
    scoredThisRep.current = true;
    settledAt.current = 0;
  };

  scoreRepRef.current = scoreRep;

  const resetBall = (): void => {
    const w = pitch.worldRef.current;
    if (!w) return;
    resetScene(w, entry.demo.ball, entry.demo.player, entry.demo.facing);
    pathRef.current = [];
    scoredThisRep.current = true;
    settledAt.current = 0;
    kicking.clear();
    setAttemptPath([]);
    setLastNote(null);
    setLastGood(null);
  };

  const stageIdx = STAGES.indexOf(active);
  const isQuestion = active === 'read' || active === 'pressure';

  const answers = useMemo(() => {
    const label = (a: string): string =>
      a.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace('Shot', 'shot');
    const all = [scenario.best, ...scenario.defensible.map((d) => d.action), ...scenario.wrong.map((w) => w.action)];
    return [...new Set(all)].map((a) => ({
      action: a,
      label: label(a),
      role: a === scenario.best ? 'best' : scenario.defensible.some((d) => d.action === a) ? 'defensible' : 'wrong',
    }));
  }, [scenario]);

  return (
    <div className="screen screen-pad" style={{ gap: 16 }}>
      {/* ------------------------------------------------------------ header */}
      <div className="spread" style={{ flex: '0 0 auto' }}>
        <div className="row" style={{ gap: 10 }}>
          <button
            onClick={() => go('train')}
            aria-label="Back to training"
            style={{ color: 'var(--muted)', font: '700 26px var(--font-head)', padding: '0 8px' }}
          >
            ←
          </button>
          <div style={{ font: '700 30px/1 var(--font-head)' }}>
            Combo Forge <span className="muted">· Rep {rep + 1} of {entry.reps}</span>
          </div>
        </div>
        <div className="stages" role="tablist" aria-label="Learning stages">
          {STAGES.map((s, i) => {
            const passed = loop?.stages[s]?.passed ?? false;
            const isNow = s === active;
            const ahead = i > STAGES.indexOf(autoStage);
            const cls = `stage ${isNow ? 'now' : passed ? 'done' : ahead ? 'locked' : ''}`;
            return (
              <button
                key={s}
                className={cls}
                aria-current={isNow ? 'step' : undefined}
                aria-disabled={ahead}
                title={STAGE_BRIEF[s]}
                onClick={() => {
                  if (ahead) return;
                  setStageOverride(s);
                }}
              >
                {!isNow && passed ? '✓ ' : ''}
                {STAGE_LABEL[s]}
              </button>
            );
          })}
        </div>
      </div>

      {/* ------------------------------------------------------------ body */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isQuestion ? 'minmax(0,1fr)' : 'minmax(0, 1.55fr) minmax(320px, 1fr)',
          gap: 36,
          flexGrow: 1,
          minHeight: 0,
        }}
      >
        {/* the pitch, or the frozen moment in its place */}
        <div className="col" style={{ gap: 12, minHeight: 0 }}>
          {isQuestion ? (
            <div style={{ background: 'var(--turf)', flexGrow: 1, minHeight: 0 }}>
              <ScenarioPitch scenario={scenario} pressure={active === 'pressure'} />
            </div>
          ) : (
            <div className="pitch-frame" style={{ flexGrow: 1, minHeight: 0 }}>
              <canvas ref={pitch.canvasRef} aria-label="Live pitch" />
              <FlashBanner flash={pitch.flashText} />
              {lastNote && (
                <div className="verdict-card" style={{ bottom: 26, right: 26, minWidth: 260 }}>
                  <strong style={{ color: lastGood ? undefined : 'var(--ink)' }}>{lastGood ? 'Clean' : 'Fix this'}</strong>
                  <span style={{ fontWeight: 500 }}>{lastNote}</span>
                </div>
              )}
              <span className="pitch-tag">
                {active === 'watch'
                  ? watchDone
                    ? 'Watch · done · watch it again on the right'
                    : `Watch · ${watchClock < 4.2 ? 'slow motion' : 'full speed'} · ${watchClock.toFixed(1)} s`
                  : active === 'do'
                    ? 'Moves live as you press · your ball is the white one'
                    : 'Pitch'}
              </span>
            </div>
          )}

          {active === 'do' && (
            <div className="row" style={{ gap: 18, flex: '0 0 auto', alignItems: 'flex-end' }}>
              <div className="power-block" style={{ flexGrow: 1, maxWidth: 520 }}>
                <div className="spread tiny">
                  <span>Power</span>
                  <span>Target zone 45 to 60%</span>
                </div>
                <PowerBar value={kicking.preview} target={[0.45, 0.6]} height={28} />
              </div>
              <button className="badge" style={{ height: 40 }} onClick={resetBall}>
                Reset ball
              </button>
              <span className="tiny" style={{ minWidth: 220 }}>
                {kicking.heldAction ? 'Release to strike.' : 'The rep scores itself when the ball rests.'}
              </span>
            </div>
          )}
        </div>

        {/* right rail, or the question panel below the pitch */}
        {active !== 'watch' && active !== 'do' && isQuestion ? (
          <div className="col" style={{ gap: 14, minHeight: 0 }}>
            <div className="spread">
              <h1 className="h-screen" style={{ fontSize: 68 }}>
                {active === 'pressure' ? 'Nothing announced.' : 'Your call. Play it.'}
              </h1>
              <div className="num" style={{ fontSize: 68, color: clockLeft < 900 ? 'var(--bad)' : 'var(--flare)' }}>
                {(clockLeft / 1000).toFixed(1)} s
              </div>
            </div>
            <div className="body" style={{ color: 'var(--muted)' }}>{scenario.prompt}</div>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              {answers.map((a) => (
                <button
                  key={a.action}
                  className="block"
                  style={{
                    flex: '0 1 200px',
                    border: choice === a.action ? '2px solid var(--flare)' : '2px solid var(--line)',
                  }}
                  onClick={() => answer(a.action)}
                  disabled={Boolean(choiceResult)}
                >
                  <strong style={{ fontSize: 24 }}>{a.label}</strong>
                  <span>{a.role === 'best' ? 'Your instinct' : a.role === 'defensible' ? 'Safe alternative' : 'Other'}</span>
                </button>
              ))}
            </div>
            {choiceResult && (
              <div className="note" style={{ borderTopColor: choiceResult.ok === 'best' ? 'var(--good)' : 'var(--flare)' }}>
                <strong className={`note-strong ${choiceResult.ok === 'best' ? 'good' : 'flare'}`}>
                  {choiceResult.ok === 'best' ? 'Correct' : choiceResult.ok === 'defensible' ? 'Accepted, with a cost' : choiceResult.ok === 'timeout' ? 'Too slow' : 'No'}
                </strong>
                <span className="body">{choiceResult.text}</span>
                <button
                  className="action"
                  style={{ height: 50, font: '700 20px var(--font-head)', padding: '0 22px', marginTop: 6 }}
                  onClick={() => setRep((r) => r + 1)}
                >
                  Next situation →
                </button>
              </div>
            )}
            <div className="tiny">{STAGE_BRIEF[active]}</div>
          </div>
        ) : (
          <div className="col scroll-y" style={{ gap: 22, minHeight: 0 }}>
            <h1 className="h-screen" style={{ fontSize: active === 'watch' ? 70 : 84, lineHeight: 0.92 }}>
              {entry.nameLines.map((l) => (
                <span key={l} style={{ display: 'block' }}>
                  {l}
                </span>
              ))}
            </h1>

            {active === 'watch' && (
              <div className="col" style={{ gap: 12 }}>
                <div className="prompts">
                  <PromptChips buttons={entry.buttons} held={pitch.frame?.buttons ?? null} />
                </div>
                <div className="note">
                  <strong className="note-strong good">When to press</strong>
                  <span className="body">
                    Press {entry.buttons.length ? entry.buttons.map((b) => b.toUpperCase()).join(' + ') : 'the right stick'} as the ball
                    rolls across you. The line on the pitch is the ideal ball path, not your run.
                  </span>
                </div>
                <GhostLine path={ghostPath} label="Ideal ball path" />
                <div className="row" style={{ gap: 10 }}>
                  <button className="badge" onClick={() => setWatchPass((p) => p + 1)}>
                    Watch it again
                  </button>
                  <span className="tiny">{watchDone ? 'Once more, then do it yourself.' : 'Slow first, then full speed.'}</span>
                </div>
              </div>
            )}

            <div className="note">
              <strong className="note-strong good">Use it when</strong>
              <span className="body">{entry.useWhen}</span>
            </div>
            <div className="note">
              <strong className="note-strong flare">Leave it when</strong>
              <span className="body">{entry.leaveWhen}</span>
            </div>

            {active === 'watch' && (
              <button
                className="action"
                onClick={() => {
                  api.advanceStage(entry.id);
                  setStageOverride('do');
                }}
              >
                I have watched it →
              </button>
            )}

            {lastNote && (
              <div className="note" style={{ borderTopColor: lastGood ? 'var(--good)' : 'var(--flare)' }}>
                <strong className={`note-strong ${lastGood ? 'good' : 'flare'}`}>Last rep</strong>
                <span className="body">{lastNote}</span>
              </div>
            )}

            {attemptPath.length > 1 && <GhostLine path={attemptPath} label="Your ball path" />}
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------ real game */}
      {active === 'realGame' && (
        <div className="note" style={{ flex: '0 0 auto' }}>
          <strong className="note-strong">Real game homework</strong>
          <span className="body">{entry.homework}</span>
          <div className="row" style={{ gap: 12 }}>
            <button className="action" style={{ height: 54, font: '700 22px var(--font-head)', padding: '0 24px' }} onClick={() => api.homeworkDone(entry.id)}>
              Done in a real match
            </button>
            <span className="tiny">
              Self-reported until the match journal and Film Room exist. Labelled honestly rather than pretending it was
              checked.
            </span>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------ footer */}
      <div className="spread tiny" style={{ flex: '0 0 auto' }}>
        <span>
          Stage {stageIdx + 1} of 5 · {STAGE_BRIEF[active]}
        </span>
        <span className="mono">
          {pitch.fps} fps · {pitch.ticks} ticks · {pitch.dropped} dropped · {pitch.ready ? 'pad ready' : 'press any button'}
        </span>
      </div>
    </div>
  );
}

function labelOf(action: string): string {
  return action
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}

