/**
 * Mounts a live pitch: canvas sizing, the fixed 120 Hz loop, the input engine and the world.
 *
 * The contract with the screen: the screen supplies a per-tick callback that returns the human
 * intent, and receives observation callbacks (goal, kick, bounce, action). Everything else is here,
 * so Pad Lab, the free pitch and Combo Forge all behave identically.
 */

import { useEffect, useRef, useState } from 'react';
import type {
  HumanIntent,
  InputFrame,
  InputSourceDriver,
  PerformedAction,
  TuningValues,
  WorldState,
} from '../core/contracts/index.ts';
import { InputEngine } from '../core/gamepad/engine.ts';
import { KeyboardSource, PadSource } from '../core/gamepad/sources.ts';
import { FC27_CLASSIC } from '../data/controls/fc27Classic.ts';
import { FixedLoop } from '../core/sim/loop.ts';
import { followCamera, renderFrame, type Camera } from '../core/sim/render.ts';
import { stepWorld, type StepResult } from '../core/sim/world.ts';
import { tuningRef } from './store.ts';
import { aimFromStick, kickKindFor, powerFromHold } from '../core/sim/kick.ts';

export interface PitchApi {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  worldRef: React.RefObject<WorldState | null>;
  frame: InputFrame | null;
  ready: boolean;
  fps: number;
  ticks: number;
  dropped: number;
  /** Push a transient overlay (goal flash, correction line). */
  flash: (text: string, kind?: 'good' | 'bad' | 'info') => void;
  flashText: { text: string; kind: 'good' | 'bad' | 'info' } | null;
}

export interface UsePitchOptions {
  /** Called once with the world when it is created. */
  init: () => WorldState;
  /** Per tick: return the human intent for this tick. */
  intent: (w: WorldState, input: InputEngine) => HumanIntent;
  /** Called after each tick with the step result. */
  onStep?: (w: WorldState, r: StepResult, input: InputEngine) => void;
  onAction?: (a: PerformedAction) => void;
  /**
   * Camera. A plain value is fixed; a function is called every frame, which is how a drill follows the
   * ball without pushing state through React sixty times a second.
   */
  camera?: Camera | ((w: WorldState) => Camera);
  /** Extra drawing on top of the pitch, called every render. */
  overlay?: (ctx: CanvasRenderingContext2D, w: WorldState, vp: { width: number; height: number; dpr: number }) => void;
  /** Pause the loop without unmounting (used when a stage is not the 'live' one). */
  paused?: boolean;
  /** Force a source instead of auto-detecting a pad. */
  source?: 'pad' | 'keyboard';
}

export function usePitch(opts: UsePitchOptions): PitchApi {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<WorldState | null>(null);
  const [frame, setFrame] = useState<InputFrame | null>(null);
  const [ready, setReady] = useState(false);
  const [fps, setFps] = useState(60);
  const [ticks, setTicks] = useState(0);
  const [dropped, setDropped] = useState(0);
  const [flashState, setFlashState] = useState<{ text: string; kind: 'good' | 'bad' | 'info'; at: number } | null>(null);

  const optsRef = useRef(opts);
  optsRef.current = opts;

  const enterRef = useRef<() => void>(() => undefined);
  const leaveRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const world = optsRef.current.init();
    worldRef.current = world;

    const source: InputSourceDriver =
      optsRef.current.source === 'keyboard'
        ? new KeyboardSource(() => tuningRef.current['input.deadzone'], true)
        : new PadSource({ deadzone: () => tuningRef.current['input.deadzone'] });

    const engine = new InputEngine(source, FC27_CLASSIC, () => tuningRef.current, {
      onAction: (a) => optsRef.current.onAction?.(a),
    });

    let raf = 0;

    const resize = (): void => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(320, Math.round(rect.width * dpr));
      canvas.height = Math.max(240, Math.round(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const loop = new FixedLoop({
      hz: 120,
      maxCatchUp: 12,
      onTick: (dt) => {
        const w = worldRef.current;
        if (!w) return;
        // The input engine ticks at the simulation rate so an edge is never missed between frames.
        const f = engine.tick(performance.now());
        const intent = optsRef.current.intent(w, engine);
        const r = stepWorld(w, intent, dt, tuningRef.current, { style: 'balanced', aiEnabled: true });
        optsRef.current.onStep?.(w, r, engine);
        void f;
        void 0;
      },
      onRender: (alpha) => {
        const w = worldRef.current;
        if (!w) return;
        const rect = canvas.getBoundingClientRect();
        const vp = { width: rect.width, height: rect.height, dpr: 1 };
        // Default: follow the ball down the pitch, fixed width, no vertical pan. A screen that wants
        // something else passes its own camera; nothing silently zooms.
        const c = optsRef.current.camera;
        const cam = typeof c === 'function' ? c(w) : (c ?? followCamera({ x: w.ball.pos.x, y: 34 }, 62));
        renderFrame(ctx, w, vp, { cam, alpha, showLabels: true, humanId: w.players.find((p) => p.human)?.id });
        optsRef.current.overlay?.(ctx, w, vp);
      },
    });

    // Drive frame stats without re-rendering React every frame.
    const statsTick = (): void => {
      const s = loop.stats;
      setFps(Math.round(s.fps));
      setTicks(s.ticks);
      setDropped(s.dropped);
      setFrame((prev) => {
        const f = engine.current();
        if (!f) return prev;
        return f;
      });
      raf = requestAnimationFrame(statsTick);
    };

    loop.start();
    raf = requestAnimationFrame(statsTick);
    setReady(source.ready());

    const un = engine.onLifecycle((s) => setReady(s.ready));
    enterRef.current = () => loop.start();
    leaveRef.current = () => loop.stop();

    return () => {
      loop.stop();
      cancelAnimationFrame(raf);
      ro.disconnect();
      un();
      if (source instanceof KeyboardSource) source.dispose();
      worldRef.current = null;
    };
    // The world and engine are rebuilt only when the scene identity changes, which the screen signals
    // by remounting with a `key`. Intent and callbacks are read through refs, so they never re-mount it.
  }, [opts.init]);

  useEffect(() => {
    if (opts.paused) leaveRef.current();
    else enterRef.current();
  }, [opts.paused]);

  const flash = (text: string, kind: 'good' | 'bad' | 'info' = 'info'): void => {
    setFlashState({ text, kind, at: Date.now() });
    window.setTimeout(() => {
      setFlashState((f) => (f && Date.now() - f.at >= 2400 ? null : f));
    }, 2500);
  };

  return {
    canvasRef,
    worldRef,
    frame,
    ready,
    fps,
    ticks,
    dropped,
    flash,
    flashText: flashState ? { text: flashState.text, kind: flashState.kind } : null,
  };
}

/**
 * Turn an input frame into a human intent, shared by every screen so they cannot disagree.
 *
 * Kicks resolve on the *release* edge, because power is only known then (see core/sim/kick.ts). The
 * caller passes the set of kick actions currently held; the last one released wins, so a chord like
 * R1 + Circle reads as a finesse the moment R1 comes up.
 */
export function intentFromInput(
  w: WorldState,
  engine: InputEngine,
  tuning: TuningValues,
  heldKicks: { action: string; pressedAt: number }[] = [],
  releasedKick?: { action: string; holdMs: number } | null,
): HumanIntent {
  const f = engine.current();
  const human = w.players.find((p) => p.human);
  const idle: HumanIntent = {
    move: { x: 0, y: 0 },
    moveMag: 0,
    sprint: false,
    controlledSprint: false,
    shield: false,
    strafe: false,
    kick: null,
    tackle: 'none',
  };
  if (!f || !human) return idle;

  const moveMag = Math.hypot(f.left.x, f.left.y);
  const dir = moveMag > 0.001 ? { x: f.left.x / moveMag, y: f.left.y / moveMag } : { x: 0, y: 0 };

  let kick: HumanIntent['kick'] = null;
  if (releasedKick) {
    const kind = kickKindFor(releasedKick.action);
    if (kind) {
      // The stick at release decides direction; no stick means straight at the goal you attack, which is
      // what a player means when they hammer a shot without aiming.
      const aim = moveMag > 0.18 ? aimFromStick(human, f.left, moveMag) : goalAim(human);
      kick = {
        kind,
        power: powerFromHold(releasedKick.holdMs, tuning),
        aim,
        assist: kickIsShot(kind) ? tuning['assist.shot'] : tuning['assist.pass'],
      };
    }
  }
  void heldKicks;

  return {
    move: dir,
    moveMag,
    sprint: engine.isDown('r2'),
    controlledSprint: engine.isDown('r1'),
    shield: engine.isDown('l2'),
    strafe: engine.isDown('l1'),
    kick,
    // A tackle is a separate action the game recognises; the engine will not emit it for a pass press,
    // so this stays out of the loop and screens ask for it explicitly.
    tackle: 'none',
  };
}

function goalAim(p: { team: 0 | 1; pos: { x: number; y: number } }): number {
  const goalX = p.team === 0 ? 105 : 0;
  return Math.atan2(34 - p.pos.y, goalX - p.pos.x);
}

/** Shots use the shot assist slider; passes use the pass one. */
export function kickIsShot(kind: string): boolean {
  return kind === 'shot' || kind === 'finesse' || kind === 'chip' || kind === 'power' || kind === 'lowDriven';
}
