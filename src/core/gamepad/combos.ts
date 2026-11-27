/**
 * Action recogniser. Takes the control preset (data) + live frames + the buffer, and reports the
 * actions the player actually performed.
 *
 * Rules that make it feel right on a pad:
 *  1. A chord is "held together", not "pressed in this order". L1+Circle and Circle+L1 are one input.
 *  2. Context decides context-free collisions: holding Cross is Contain when defending and Ground
 *     pass when attacking. The caller passes the situations that are live.
 *  3. Longest chord wins. R1+Circle is a Finesse shot and never also a Shot.
 *  4. A chord fires once when pressed, not on every frame it stays held.
 *  5. Consecutive identical steps need a release. Circle, Circle is a double tap; a held Circle is
 *     not.
 *  6. A skill move needs its chord AND its gesture. A pure-gesture move needs only the gesture.
 *
 * Pure logic; the UI supplies frames.
 */

import type {
  ActionStep,
  BtnId,
  ControlAction,
  ControlPreset,
  InputFrame,
  PerformedAction,
  StickDir,
} from '../contracts/index.ts';
import { chordKey, heldButtons, type BufferedEdge, type InputBuffer } from './buffer.ts';
import type { GestureEvent } from './gestures.ts';
import { dirAngle, wrapAngle } from '../math.ts';

export interface RecogniserConfig {
  /** Max gap between ordered steps of a sequence. */
  stepWindowMs: number;
  /** How long a completed gesture stays available to an action. */
  chainTtlMs: number;
  bufferMs: number;
  /** Window for a double tap on the same button. */
  doubleTapMs: number;
  /** Minimum analog value for a trigger inside a chord. */
  triggerMin: Record<string, number>;
  /** A press edge newer than this counts as "just pressed". */
  freshPressMs: number;
  /** A multi-tap chord (Circle, Circle) must have a real gap between the presses. */
  retapWindowMs: number;
}

export const DEFAULT_RECOGNISER_CONFIG: RecogniserConfig = {
  stepWindowMs: 320,
  chainTtlMs: 260,
  bufferMs: 150,
  doubleTapMs: 220,
  triggerMin: {},
  freshPressMs: 40,
  retapWindowMs: 400,
};

interface PendingChain {
  action: ControlAction;
  stepIndex: number;
  startedAt: number;
  lastAt: number;
  lastKey: string;
  path: string[];
}

interface FireRecord {
  t: number;
  key: string;
}

export class ActionRecogniser {
  private chains: PendingChain[] = [];
  private lastFire = new Map<string, FireRecord>();
  private cfg: RecogniserConfig;
  private gestures: GestureEvent[] = [];
  /** Situations currently allowed to fire. Set by the shell each tick. */
  private context: Set<string> = new Set([
    'movement',
    'attacking',
    'advanced',
    'skill',
    'defending',
    'tactics',
    'keeper',
    'setpiece',
  ]);

  constructor(
    private preset: ControlPreset,
    cfg: Partial<RecogniserConfig> = {},
  ) {
    this.cfg = { ...DEFAULT_RECOGNISER_CONFIG, ...cfg };
  }

  setPreset(preset: ControlPreset): void {
    this.preset = preset;
    this.reset();
  }

  setConfig(cfg: Partial<RecogniserConfig>): void {
    this.cfg = { ...this.cfg, ...cfg };
  }

  /**
   * Restrict which situations may fire. Drills call this so a defending drill cannot score a
   * cross, and Pad Lab passes everything.
   */
  setContext(situations: ControlAction['situation'][] | null): void {
    this.context = new Set(situations ?? ['movement', 'attacking', 'advanced', 'skill', 'defending', 'tactics', 'keeper', 'setpiece']);
  }

  reset(): void {
    this.chains = [];
    this.lastFire.clear();
    this.gestures = [];
  }

  /** Gestures seen since the last update; drained by `consumeGestures`. */
  consumeGestures(): GestureEvent[] {
    const g = this.gestures;
    this.gestures = [];
    return g;
  }

  update(frame: InputFrame, buffer: InputBuffer, gestures: readonly GestureEvent[] = []): PerformedAction[] {
    this.gestures.push(...gestures);
    const now = frame.t;
    const held = heldButtons(frame);
    const key = chordKey(held);
    buffer.prune(now);
    const gesturesThisFrame = gestures.length > 0;

    const gestureFresh = gestures.length > 0;
    const fresh = (buttons: BtnId[]): boolean =>
      buttons.length === 0
        ? gesturesThisFrame
        : buttons.some((b) => buffer.all().some((e) => e.btn === b && e.kind === 'down' && now - e.t <= this.cfg.freshPressMs));

    const performed: PerformedAction[] = [];

    /* 1. advance sequences already in flight */
    const advances: string[] = [];
    for (const chain of this.chains) {
      const step = chain.action.steps[chain.stepIndex];
      if (!step) continue;
      const stepKey = chordKey(step.chord.buttons);
      const satisfied = this.stepSatisfied(step, frame);
      // A repeated step needs a real release and re-press, not a held chord.
      const ready = stepKey !== chain.lastKey || fresh(step.chord.buttons);
      if (satisfied && ready) {
        chain.stepIndex++;
        chain.lastAt = now;
        chain.lastKey = stepKey;
        chain.path.push(stepKey);
        if (chain.stepIndex >= chain.action.steps.length) {
          const g = this.matchGesture(chain.action, now);
          if (!chain.action.gesture || g) {
            if (g) this.consumeGesture(g.gesture);
            performed.push({
              t: chain.startedAt,
              action: chain.action.id,
              confidence: Math.min(0.95, g ? g.confidence : 0.9),
            });
            this.lastFire.set(chain.action.id, { t: now, key: `seq:${chain.action.id}` });
            advances.push(chain.action.id);
            chain.stepIndex = -1;
          }
        }
      } else if (now - chain.lastAt > this.cfg.stepWindowMs) {
        chain.stepIndex = -1;
      }
    }
    this.chains = this.chains.filter((c) => c.stepIndex >= 0 && c.stepIndex < c.action.steps.length);

    /* 2. collect everything satisfied right now */
    interface Cand {
      action: ControlAction;
      gesture: GestureEvent | null;
      buttons: Set<BtnId>;
    }
    const cands: Cand[] = [];
    for (const action of this.preset.actions) {
      if (!this.context.has(action.situation)) continue;
      if (action.steps.length !== 1) continue;
      if (advances.includes(action.id)) continue;
      const step = action.steps[0]!;
      const buttons = new Set(step.chord.buttons);
      if (buttons.size === 0 && !action.gesture) continue;
      if (buttons.size > 0 && !this.stepSatisfied(step, frame)) continue;
      const g = this.matchGesture(action, now);
      if (action.gesture && !g) continue;

      // Multi-taps: a repeat of the same chord only fires with a release in between, and only
      // while a repeat is still on the table. A third press is not a triple shot.
      if (buttons.size > 0) {
        const prior = this.lastFire.get(action.id);
        if (prior) {
          const taps = this.countTaps([...buttons], now, buffer);
          if (prior.key === key && prior.t === now) continue; // already fired this frame
          if (taps >= 1 && taps < action.steps.length) {
            // waiting for the next tap
            continue;
          }
          if (prior.key === key && !fresh([...buttons])) continue;
        }
        // A skill that needs a chord and a stick motion may hold the chord first, then move the
        // stick. Requiring the chord press to be fresh at the moment the gesture lands would make
        // every "hold L1, then flick" move impossible.
        const chordStillFresh = fresh([...buttons]);
        if (!chordStillFresh && !(g && gestureFresh)) continue;
      }
      cands.push({ action, gesture: g ? g.gesture : null, buttons });
    }

    /* 3. a repeat-tap action beats the single-tap action sharing its chord */
    const tapCounts = new Map<string, number>();
    for (const c of cands) {
      if (c.buttons.size === 0) continue;
      const k = chordKey([...c.buttons]);
      tapCounts.set(k, Math.max(tapCounts.get(k) ?? 0, this.countTaps([...c.buttons], now, buffer)));
    }
    const repeatMatch = (c: Cand): number => {
      if (c.buttons.size === 0) return 0;
      const taps = tapCounts.get(chordKey([...c.buttons])) ?? 1;
      return c.action.steps.length === taps ? c.action.steps.length : 0;
    };
    const afterTaps = cands.filter((c) => !cands.some((o) => o !== c && repeatMatch(o) > repeatMatch(c) && chordKey([...o.buttons]) === chordKey([...c.buttons])));

    /* 4. longest chord wins */
    const winners = afterTaps.filter(
      (c) => !cands.some((o) => o !== c && o.buttons.size > c.buttons.size && [...c.buttons].every((b) => o.buttons.has(b))),
    );
    winners.sort(
      (a, b) =>
        b.buttons.size - a.buttons.size ||
        Number(Boolean(b.action.gesture)) - Number(Boolean(a.action.gesture)),
    );

    /* 5. one action per chord key and per action */
    const usedKeys = new Set<string>();
    const usedActions = new Set<string>(performed.map((p) => p.action));
    for (const c of winners) {
      const k = c.buttons.size === 0 ? `gesture:${c.action.id}` : chordKey(c.buttons);
      if (usedKeys.has(k) || usedActions.has(c.action.id)) continue;
      usedKeys.add(k);
      usedActions.add(c.action.id);
      if (c.gesture) this.consumeGesture(c.gesture);
      performed.push({ t: now, action: c.action.id, confidence: c.gesture ? c.gesture.confidence : 1 });
      this.lastFire.set(c.action.id, { t: now, key });

      // Start a chain for every multi-step action whose first chord is this chord.
      for (const action of this.preset.actions) {
        if (!this.context.has(action.situation)) continue;
        if (action.steps.length < 2) continue;
        const first = action.steps[0];
        if (!first) continue;
        if (chordKey(first.chord.buttons) !== chordKey(c.buttons)) continue;
        if (this.chains.some((ch) => ch.action.id === action.id)) continue;
        this.chains.push({
          action,
          stepIndex: 1,
          startedAt: now,
          lastAt: now,
          lastKey: chordKey(first.chord.buttons),
          path: [chordKey(first.chord.buttons)],
        });
      }
    }

    // Keep gestures addressable for a short window, then drop them.
    const cutoff = now - this.cfg.chainTtlMs;
    this.gestures = this.gestures.filter((g) => g.t >= cutoff);
    // Prune fire records so the map cannot grow without bound in a long session.
    if (this.lastFire.size > 64) {
      for (const [id, rec] of this.lastFire) if (now - rec.t > 5000) this.lastFire.delete(id);
    }

    return performed;
  }

  /** Presses of `buttons` (as a chord) inside the repeat window, since the last release. */
  private countTaps(buttons: BtnId[], now: number, buffer: InputBuffer): number {
    const primary = buttons[0];
    if (!primary) return 0;
    let taps = 0;
    let last = -Infinity;
    for (const e of buffer.all()) {
      if (e.kind !== 'down' || e.t > now) continue;
      if (!buttons.includes(e.btn)) continue;
      if (e.t - last <= this.cfg.retapWindowMs) taps++;
      else taps = 1;
      last = e.t;
    }
    return taps;
  }

  private stepSatisfied(step: ActionStep, frame: InputFrame): boolean {
    for (const btn of step.chord.buttons) {
      const st = frame.buttons[btn];
      if (!st?.down) return false;
      const min = step.chord.minValue?.[btn] ?? this.cfg.triggerMin[btn];
      if (min !== undefined && st.value < min) return false;
    }
    return step.chord.buttons.length > 0;
  }

  private matchGesture(action: ControlAction, now: number): { gesture: GestureEvent; confidence: number } | null {
    if (!action.gesture) return null;
    const spec = action.gesture;
    const stick = spec.stick ?? 'right';
    const within = (a: StickDir, b: StickDir, tol: number): boolean =>
      Math.abs(wrapAngle(dirAngle(a) - dirAngle(b))) <= tol;
    for (const g of this.gestures) {
      if (g.stick !== stick) continue;
      if (now - g.t > this.cfg.chainTtlMs) continue;
      if (spec.kind === 'flick' && g.kind === 'flick') {
        if (!within(g.dir, spec.dir, Math.PI / 4)) continue;
        if ((spec.count ?? 1) > 1) {
          const near = this.gestures.filter(
            (o) =>
              o.kind === 'flick' &&
              o.stick === stick &&
              now - o.t <= this.cfg.doubleTapMs + 120 &&
              within(o.dir, spec.dir, Math.PI / 4),
          );
          if (near.length < (spec.count ?? 1)) continue;
          return { gesture: g, confidence: Math.min(...near.map((o) => o.confidence)) };
        }
        return { gesture: g, confidence: g.confidence };
      }
      if (spec.kind === 'hold' && g.kind === 'hold') {
        if (!within(g.dir, spec.dir, Math.PI / 4)) continue;
        if ((spec.ms ?? 0) > 0 && g.durationMs < (spec.ms ?? 0)) continue;
        return { gesture: g, confidence: g.confidence };
      }
      if (spec.kind === 'rotate' && g.kind === 'rotate') {
        if (spec.clockwise !== undefined && g.clockwise !== spec.clockwise) continue;
        if (!within(g.dir, spec.from, Math.PI / 3)) continue;
        // Exit direction is advisory: a skill is named by where the arc starts and which way it
        // turns. Demanding the exact exit makes roulettes feel broken on a real stick.
        return { gesture: g, confidence: g.confidence };
      }
      if (spec.kind === 'flickThenHold' && g.kind === 'flick') {
        if (!within(g.dir, spec.dir, Math.PI / 4)) continue;
        return { gesture: g, confidence: g.confidence };
      }
    }
    return null;
  }

  private consumeGesture(g: GestureEvent): void {
    this.gestures = this.gestures.filter((x) => x !== g);
  }

  /** Debug view for Pad Lab. */
  debugState(): { chains: { action: string; step: number; total: number }[]; gestures: GestureEvent[] } {
    return {
      chains: this.chains.map((c) => ({ action: c.action.id, step: c.stepIndex, total: c.action.steps.length })),
      gestures: [...this.gestures],
    };
  }

  /** Actions satisfiable with the buttons held now, for Pad Lab display (not firing). */
  possibilities(frame: InputFrame): ControlAction[] {
    const held = heldButtons(frame);
    return this.preset.actions
      .filter((a) => a.steps.length === 1 && a.steps[0] && a.steps[0].chord.buttons.every((b) => held.has(b)))
      .sort((a, b) => specificity(b) - specificity(a));
  }
}

/** More buttons is more specific; more steps is more specific. Used to break ties. */
export function specificity(a: ControlAction): number {
  const first = a.steps[0];
  const buttons = first ? first.chord.buttons.length : 0;
  return buttons * 10 + a.steps.length + (a.gesture ? 2 : 0);
}

/** Turn edges into a human string for logs: "l1+circle@120ms". */
export function describeEdges(edges: readonly BufferedEdge[]): string[] {
  return edges.map((e) => `${e.btn}${e.kind === 'down' ? '+' : '-'}@${Math.round(e.t)}ms`);
}

/** A double tap on one button, for controls that use it (e.g. Square, Square). */
export function isDoubleTap(buffer: InputBuffer, btn: BtnId, now: number, gapMs: number): boolean {
  let downs = 0;
  let lastT = -Infinity;
  for (const e of buffer.all()) {
    if (e.btn !== btn || e.kind !== 'down') continue;
    if (e.t > now) continue;
    if (e.t - lastT <= gapMs) downs++;
    else downs = 1;
    lastT = e.t;
  }
  return downs >= 2 && now - lastT <= gapMs;
}
