/**
 * The one place a kick becomes a kick request.
 *
 * Power is only known at release (core/sim/kick.ts says so and the sim depends on it), so this hook
 * tracks which kick action is held and turns the release into a one-tick intent. Every screen that
 * lets you strike a ball uses it, so the free pitch and the drills cannot disagree about how hard a
 * half-second hold is.
 *
 * No React state is written on the input path: the held action lives in a ref and the returned
 * `preview` is sampled by the screen's own frame loop.
 */

import { useCallback, useRef, useState } from 'react';
import type { BtnId, HumanIntent, KickKind, TuningValues, WorldState } from '../core/contracts/index.ts';
import type { InputEngine } from '../core/gamepad/engine.ts';
import { aimFromStick, kickKindFor, powerFromHold } from '../core/sim/kick.ts';
import { kickIsShot } from './usePitch.ts';

export interface HeldKick {
  action: string;
  pressedAt: number;
  /** Accumulated from the engine, so the power bar matches what will be struck. */
  holdMs: number;
}

export interface KickingApi {
  /** Call inside the screen's rAF sampler: returns power 0..1 while a kick button is held. */
  preview: number;
  heldAction: string | null;
  lastKick: { kind: KickKind; power: number; speed: number; aimedAt: number } | null;
  /** The screen's `intent` callback should use this: it returns the release kick for exactly one tick. */
  resolve: (w: WorldState, engine: InputEngine, tuning: TuningValues) => HumanIntent['kick'];
  clear: () => void;
}

export function useKicking(actions: string[] | null = null): KickingApi {
  const held = useRef<HeldKick | null>(null);
  const released = useRef<{ action: string; holdMs: number } | null>(null);
  const [preview, setPreview] = useState(0);
  const [heldAction, setHeldAction] = useState<string | null>(null);
  const [lastKick, setLastKick] = useState<KickingApi['lastKick']>(null);
  const allow = useRef(actions);
  allow.current = actions;

  const watch = useCallback((engine: InputEngine, tuning: TuningValues) => {
    const candidates = allow.current ?? KICK_ACTIONS;
    let found: { action: string; holdMs: number } | null = null;
    for (const a of [...candidates].sort((x, y) => (PRIORITY[y] ?? 0) - (PRIORITY[x] ?? 0))) {
      // A kick's hold is its *charge* button. For the chorded shots that is Circle, whose hold the engine
      // reports against the button, so the two are read together and the chord decides the variant.
      const btn = CHARGE_BUTTON[a];
      const ms = btn ? engine.holdMs(btn) : 0;
      if (ms > 0 && (!found || ms > found.holdMs)) found = { action: a, holdMs: ms };
    }
    if (found) {
      if (!held.current || held.current.action !== found.action) {
        held.current = { action: found.action, pressedAt: performance.now() - found.holdMs, holdMs: found.holdMs };
        setHeldAction(found.action);
      } else {
        held.current.holdMs = found.holdMs;
      }
      const p = powerFromHold(held.current.holdMs, tuning);
      // Quantised to 2% so the bar moves visibly without re-rendering on every tick.
      setPreview((prev) => (Math.abs(prev - p) > 0.02 ? p : prev));
    } else if (held.current) {
      released.current = { action: held.current.action, holdMs: held.current.holdMs };
      held.current = null;
      setHeldAction(null);
      setPreview(0);
    }
  }, []);

  const resolve = useCallback(
    (w: WorldState, engine: InputEngine, tuning: TuningValues): HumanIntent['kick'] => {
      watch(engine, tuning);
      const r = released.current;
      if (!r) return null;
      released.current = null;
      const kind = kickKindFor(r.action);
      if (!kind) return null;
      const human = w.players.find((p) => p.human);
      if (!human) return null;
      const f = engine.current();
      const mag = f ? Math.hypot(f.left.x, f.left.y) : 0;
      const aim =
        f && mag > 0.18
          ? aimFromStick(human, f.left, mag)
          : Math.atan2(34 - human.pos.y, (human.team === 0 ? 105 : 0) - human.pos.x);
      const power = powerFromHold(r.holdMs, tuning);
      setLastKick({ kind, power, speed: 0, aimedAt: aim });
      return {
        kind,
        power,
        aim,
        assist: kickIsShot(kind) ? tuning['assist.shot'] : tuning['assist.pass'],
      };
    },
    [watch],
  );

  const clear = useCallback(() => {
    held.current = null;
    released.current = null;
    setPreview(0);
    setHeldAction(null);
  }, []);

  return { preview, heldAction, lastKick, resolve, clear };
}

/** Which button actually charges each kick. Circle is also the plain shot, so the shot entry is the fallback. */
const CHARGE_BUTTON: Record<string, BtnId> = {
  groundPass: 'cross',
  drivenGroundPass: 'cross',
  throughPass: 'triangle',
  lobPass: 'square',
  cross: 'square',
  groundCross: 'square',
  chipShot: 'l1',
  finesseShot: 'circle',
  shoot: 'circle',
  powerShot: 'circle',
  lowDrivenShot: 'circle',
};

/**
 * Resolution order when two actions share a charge button: the most specific chord first. R1 + Circle is
 * a finesse; Circle alone is a shot. Without this the plain shot would always win the release.
 */
const PRIORITY: Record<string, number> = { finesseShot: 3, powerShot: 3, chipShot: 3, lowDrivenShot: 2, shoot: 1 };

/** Everything the recogniser can turn into a strike. Kept next to the hook so the list cannot drift. */
export const KICK_ACTIONS = [
  'groundPass',
  'drivenGroundPass',
  'throughPass',
  'lobPass',
  'cross',
  'groundCross',
  'shoot',
  'finesseShot',
  'chipShot',
  'powerShot',
  'lowDrivenShot',
] as const;
