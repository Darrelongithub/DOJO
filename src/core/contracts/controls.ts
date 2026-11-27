/**
 * Controls contract. FROZEN — manager-owned.
 * A preset is data. Every action the trainer can ask for is one entry here, referenced by id.
 * The FC 27 Classic preset is populated in src/data/controls/fc27Classic.ts.
 */

import type { BtnId, StickDir } from './input.ts';

/** A clickable combination of buttons, held together. */
export interface ChordSpec {
  buttons: BtnId[];
  /** Minimum analog value for triggers/buttons (L2/R2 half-pull matters in FC). */
  minValue?: Partial<Record<BtnId, number>>;
}

/** Right-stick or left-stick motion the recogniser must see. */
export type GestureSpec =
  | { kind: 'flick'; dir: StickDir; stick?: 'left' | 'right'; count?: number }
  | { kind: 'hold'; dir: StickDir; stick?: 'left' | 'right'; ms?: number }
  | { kind: 'rotate'; from: StickDir; to: StickDir; through?: StickDir; clockwise?: boolean; stick?: 'left' | 'right' }
  | { kind: 'flickThenHold'; dir: StickDir; holdDir: StickDir; stick?: 'left' | 'right' };

/**
 * One recognised input. `steps` are strictly ordered; chords inside a step must be held at once.
 * An action is performed when its steps complete inside their windows.
 */
export interface ActionStep {
  chord: ChordSpec;
  /** Max ms allowed between the previous step and this one. Ignored for step 0. */
  withinMs?: number;
}

export interface ControlAction {
  id: string;
  /** Human name, from the preset source. */
  name: string;
  /** Which situation: shown grouped in Combo Forge and the controls sheet. */
  situation: 'movement' | 'attacking' | 'advanced' | 'defending' | 'tactics' | 'keeper' | 'setpiece' | 'skill';
  area: number;
  steps: ActionStep[];
  gesture?: GestureSpec;
  /**
   * Extra buttons that turn this action into a more specific variant but are not required, so a
   * plain stick hold is Ball roll and L1 + stick hold is Lane change. Currently only used to mark
   * a skill as "chord required"; empty array means the gesture alone is the action.
   */
  optionalButtons?: BtnId[];
  /** True for skills whose difficulty is timing rather than stick motion. */
  timed?: boolean;
  /** 1..5 for skill moves, 0 when not a skill. */
  stars?: number;
  /** Where the input was read from, and any doubt about it. */
  source: string;
  contested?: string;
  /** Plain-language purpose for the coach and hints. */
  purpose: string;
}

export interface ControlPreset {
  id: string;
  name: string;
  /** Human description of provenance, shown in settings. */
  provenance: string;
  actions: ControlAction[];
}

/** A readable string for logs and coach evidence, e.g. "L1+R1+Circle". */
export function describeAction(a: ControlAction): string {
  const label = (b: BtnId): string =>
    ({
      cross: 'Cross',
      circle: 'Circle',
      square: 'Square',
      triangle: 'Triangle',
      l1: 'L1',
      r1: 'R1',
      l2: 'L2',
      r2: 'R2',
      share: 'Share',
      options: 'Options',
      l3: 'L3',
      r3: 'R3',
      dpadUp: 'D-Up',
      dpadDown: 'D-Down',
      dpadLeft: 'D-Left',
      dpadRight: 'D-Right',
      touchpad: 'Touchpad',
    })[b];
  const parts = a.steps.map((s) => s.chord.buttons.map(label).join('+'));
  if (a.gesture) {
    const g = a.gesture;
    const stick = (g.stick ?? 'right') === 'right' ? 'RS' : 'LS';
    if (g.kind === 'flick') parts.push(`${stick} ${g.dir}${(g.count ?? 1) > 1 ? ` x${g.count}` : ''} flick`);
    if (g.kind === 'hold') parts.push(`${stick} hold ${g.dir}`);
    if (g.kind === 'rotate') parts.push(`${stick} rotate ${g.from}→${g.through ?? ''}→${g.to}`);
    if (g.kind === 'flickThenHold') parts.push(`${stick} ${g.dir} then hold ${g.holdDir}`);
  }
  return parts.filter(Boolean).join(', ');
}
