/**
 * Tuning contract. FROZEN — manager-owned.
 * Every number the sim uses comes from here. No magic numbers in sim code: if it can be felt, it is
 * tunable, and it is in this registry so the Tuning panel can render itself from the registry.
 */

export type TuningGroup = 'Movement' | 'Ball' | 'Kicking' | 'Assist' | 'Input' | 'Feel';

export interface TuningSpec {
  key: TuningKey;
  label: string;
  group: TuningGroup;
  min: number;
  max: number;
  step: number;
  default: number;
  unit?: string;
  /** One line of plain English: what moving this right does. */
  hint: string;
}

const RAW_SPECS = [
  // Movement
  { key: 'move.runSpeed', label: 'Jog speed', group: 'Movement', min: 3, max: 10, step: 0.1, default: 6.4, unit: 'm/s', hint: 'Top speed without sprinting.' },
  { key: 'move.sprintSpeed', label: 'Sprint speed', group: 'Movement', min: 4, max: 12, step: 0.1, default: 8.7, unit: 'm/s', hint: 'Top speed holding R2.' },
  { key: 'move.controlledSprintSpeed', label: 'Controlled sprint', group: 'Movement', min: 4, max: 11, step: 0.1, default: 7.4, unit: 'm/s', hint: 'R1 sprint: slower, ball stays closer.' },
  { key: 'move.accel', label: 'Acceleration', group: 'Movement', min: 4, max: 30, step: 0.5, default: 14, unit: 'm/s²', hint: 'How fast you reach top speed from standing.' },
  { key: 'move.decel', label: 'Deceleration', group: 'Movement', min: 6, max: 40, step: 0.5, default: 19, unit: 'm/s²', hint: 'How fast you stop when the stick returns to centre.' },
  { key: 'move.turnRate', label: 'Turn rate at jog', group: 'Movement', min: 2, max: 16, step: 0.2, default: 8, unit: 'rad/s', hint: 'How sharply facing changes. Lower = heavier.' },
  { key: 'move.turnRateSprint', label: 'Turn rate sprinting', group: 'Movement', min: 0.5, max: 10, step: 0.1, default: 2.6, unit: 'rad/s', hint: 'Sprinting turns noticeably wider than this number suggests.' },
  { key: 'move.shieldSpeedFactor', label: 'Shield speed', group: 'Movement', min: 0.2, max: 1, step: 0.01, default: 0.45, hint: 'Fraction of jog speed while holding L2.' },
  { key: 'move.strafeSpeedFactor', label: 'Strafe speed', group: 'Movement', min: 0.2, max: 1, step: 0.01, default: 0.7, hint: 'Fraction of jog speed while strafing (L1).' },
  { key: 'move.sprintEnergyDrain', label: 'Sprint drain', group: 'Movement', min: 0, max: 0.2, step: 0.005, default: 0.055, unit: '/s', hint: 'Energy lost per second sprinting; low energy caps speed.' },
  { key: 'move.energyRecover', label: 'Energy recovery', group: 'Movement', min: 0, max: 0.3, step: 0.005, default: 0.08, unit: '/s', hint: 'Energy regained per second not sprinting.' },

  // Ball
  { key: 'ball.rollFriction', label: 'Roll friction', group: 'Ball', min: 0.1, max: 3, step: 0.02, default: 0.62, unit: '/s', hint: 'How quickly a rolling ball slows on grass.' },
  { key: 'ball.airDrag', label: 'Air drag', group: 'Ball', min: 0, max: 0.5, step: 0.005, default: 0.055, unit: '/s', hint: 'Horizontal slow-down while the ball is airborne.' },
  { key: 'ball.gravity', label: 'Gravity', group: 'Ball', min: 5, max: 25, step: 0.2, default: 9.81, unit: 'm/s²', hint: 'Vertical pull. Lower = floatier crosses.' },
  { key: 'ball.bounce', label: 'Bounce', group: 'Ball', min: 0.2, max: 0.95, step: 0.01, default: 0.62, hint: 'Restitution on the turf.' },
  { key: 'ball.rollBounce', label: 'Roll bounce', group: 'Ball', min: 0, max: 0.5, step: 0.01, default: 0.18, hint: 'Bounce retained when the ball was rolling.' },
  { key: 'ball.magnus', label: 'Curve', group: 'Ball', min: 0, max: 1.2, step: 0.01, default: 0.42, hint: 'How hard spin bends a ball in the air.' },
  { key: 'ball.spinDecay', label: 'Spin decay', group: 'Ball', min: 0.1, max: 4, step: 0.02, default: 1.1, unit: '/s', hint: 'Spin lost per second. High = curve late only.' },
  { key: 'ball.maxHeight', label: 'Max height', group: 'Ball', min: 4, max: 60, step: 0.5, default: 22, unit: 'm', hint: 'Ceiling on z so a wild chip cannot leave the stadium.' },
  { key: 'ball.radius', label: 'Ball radius', group: 'Ball', min: 0.06, max: 0.3, step: 0.005, default: 0.11, unit: 'm', hint: 'Real football is 0.11. Only matters for the shadow size.' },

  // Kicking
  { key: 'kick.holdFull', label: 'Full power at', group: 'Kicking', min: 0.2, max: 2.5, step: 0.05, default: 1, unit: 's', hint: 'Hold length that reaches full power.' },
  { key: 'kick.minSpeed', label: 'Minimum kick speed', group: 'Kicking', min: 2, max: 20, step: 0.5, default: 6, unit: 'm/s', hint: 'Speed of a tap. Below this, passes are useless.' },
  { key: 'kick.maxSpeed', label: 'Maximum kick speed', group: 'Kicking', min: 12, max: 45, step: 0.5, default: 29, unit: 'm/s', hint: 'Speed at full power.' },
  { key: 'kick.powerCurve', label: 'Power curve', group: 'Kicking', min: 0.4, max: 3, step: 0.05, default: 1.35, hint: 'Above 1 the bar stays gentle then bites near the top.' },
  { key: 'kick.liftAngle', label: 'Shot lift', group: 'Kicking', min: 0, max: 0.5, step: 0.01, default: 0.16, unit: 'rad', hint: 'Upward angle on a normal shot.' },
  { key: 'kick.loftAngle', label: 'Loft angle', group: 'Kicking', min: 0.1, max: 1.1, step: 0.01, default: 0.5, unit: 'rad', hint: 'Upward angle on chips, lobs and crosses.' },
  { key: 'kick.sideSpin', label: 'Spin from aim', group: 'Kicking', min: 0, max: 30, step: 0.5, default: 11, unit: 'rad/s', hint: 'How much off-centre aim puts bend on the ball.' },
  { key: 'kick.finesseSpin', label: 'Finesse spin', group: 'Kicking', min: 0, max: 60, step: 0.5, default: 26, unit: 'rad/s', hint: 'Extra bend on R1 + Circle.' },
  { key: 'kick.touchDistance', label: 'Dribble touch gap', group: 'Kicking', min: 0.3, max: 4, step: 0.05, default: 1.1, unit: 'm', hint: 'Distance ahead the ball is pushed while running with it.' },
  { key: 'kick.firstTouchAbsorb', label: 'First-touch absorb', group: 'Kicking', min: 0, max: 1, step: 0.01, default: 0.55, hint: 'How much velocity a good first touch kills.' },
  { key: 'kick.trapWindow', label: 'Control window', group: 'Kicking', min: 0.05, max: 0.5, step: 0.01, default: 0.18, unit: 's', hint: 'Time after contact the ball counts as controlled.' },

  // Assist
  { key: 'assist.pass', label: 'Pass assist', group: 'Assist', min: 0, max: 100, step: 1, default: 55, unit: '%', hint: 'Pulls a pass toward the nearest teammate in the cone. 0 is fully manual.' },
  { key: 'assist.shot', label: 'Shot assist', group: 'Assist', min: 0, max: 100, step: 1, default: 40, unit: '%', hint: 'Pulls a shot toward the goal mouth.' },
  { key: 'assist.cone', label: 'Assist cone', group: 'Assist', min: 10, max: 90, step: 1, default: 38, unit: '°', hint: 'Half-angle of the cone an assisted pass may bend within.' },
  { key: 'assist.zones', label: 'Power zone width', group: 'Assist', min: 0.02, max: 0.4, step: 0.01, default: 0.12, hint: 'Half-width of a Power Lab target zone, in hold fraction.' },

  // Input
  { key: 'input.deadzone', label: 'Stick deadzone', group: 'Input', min: 0, max: 0.4, step: 0.01, default: 0.12, hint: 'Radial deadzone before rescaling to a smooth 0-1.' },
  { key: 'input.bufferMs', label: 'Input buffer', group: 'Input', min: 0, max: 400, step: 10, default: 150, unit: 'ms', hint: 'How long an early press stays available for the next action.' },
  { key: 'input.doubleTapMs', label: 'Double tap window', group: 'Input', min: 60, max: 400, step: 10, default: 220, unit: 'ms', hint: 'Two presses inside this count as a double tap.' },
  { key: 'input.flickMinSpeed', label: 'Flick threshold', group: 'Input', min: 0.2, max: 3, step: 0.05, default: 0.9, hint: 'Right-stick deflection speed that counts as a flick.' },
  { key: 'input.holdThresholdMs', label: 'Hold threshold', group: 'Input', min: 80, max: 600, step: 10, default: 240, unit: 'ms', hint: 'A press longer than this is a hold, not a tap.' },
  { key: 'input.gestureTimeoutMs', label: 'Gesture timeout', group: 'Input', min: 150, max: 1200, step: 10, default: 520, unit: 'ms', hint: 'Gap that abandons an unfinished stick gesture.' },

  // Feel
  { key: 'feel.hitStopMs', label: 'Hit-stop', group: 'Feel', min: 0, max: 160, step: 5, default: 45, unit: 'ms', hint: 'Freeze on a hard strike. 0 disables it.' },
  { key: 'feel.shake', label: 'Camera shake', group: 'Feel', min: 0, max: 1, step: 0.05, default: 0.35, hint: 'Shake on strikes and tackles.' },
  { key: 'feel.rumble', label: 'Rumble', group: 'Feel', min: 0, max: 1, step: 0.05, default: 0.6, hint: 'Pad vibration strength where the browser supports it.' },
  { key: 'feel.volume', label: 'Volume', group: 'Feel', min: 0, max: 1, step: 0.05, default: 0.5, hint: 'Synthesised sound level.' },
] as const;



/** Union of every registry key, derived from the literal table. */
type RawKey = (typeof RAW_SPECS)[number]['key'];
export type TuningKey = RawKey;

/** The registry, typed against TuningSpec so optional fields like `unit` stay visible and key
 *  remains the literal union rather than widening to string. */
export const TUNING_SPECS: readonly TuningSpec[] = RAW_SPECS;

export const TUNING_LIST: readonly TuningSpec[] = TUNING_SPECS;

export type TuningValues = Record<TuningKey, number>;

export const DEFAULT_TUNING: TuningValues = Object.fromEntries(
  RAW_SPECS.map((s) => [s.key, s.default]),
) as TuningValues;

export function clampToSpec(spec: TuningSpec, v: number): number {
  const snapped = Math.round(v / spec.step) * spec.step;
  const bounded = Math.min(spec.max, Math.max(spec.min, snapped));
  // Kill float dust introduced by snapping.
  return Number(bounded.toFixed(6));
}

/** Merge a partial/unknown bag of saved values onto defaults, dropping anything invalid. */
export function sanitiseTuning(raw: unknown): TuningValues {
  const out = { ...DEFAULT_TUNING };
  if (!raw || typeof raw !== 'object') return out;
  for (const spec of RAW_SPECS) {
    const v = (raw as Record<string, unknown>)[spec.key];
    if (typeof v === 'number' && Number.isFinite(v)) out[spec.key] = clampToSpec(spec, v);
  }
  return out;
}

export const TUNING_BY_KEY = Object.fromEntries(RAW_SPECS.map((s) => [s.key, s])) as Record<
  TuningKey,
  TuningSpec
>;
