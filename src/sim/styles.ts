/** How an AI side plays. Everything is 0..1 unless noted, so styles can be mixed. */
export interface Style {
  id: string; name: string; plan: string;
  /** Where the back line sits: 0 on its own box, 1 near halfway. */
  line: number;
  /** How many chase the ball, and from how far out (metres). */
  pressers: number; pressFrom: number;
  /** Looks forward early instead of keeping the ball. */
  direct: number;
  /** Seconds on the ball before it wants to move it on. */
  tempo: number;
  /** Players who join an attack. */
  numbers: number;
}
export const STYLES = {
  balanced: { id: 'balanced', name: 'Balanced', plan: 'No tricks. Beat it with patience.', line: 0.5, pressers: 1, pressFrom: 22, direct: 0.5, tempo: 0.9, numbers: 0.6 },
  press: { id: 'press', name: 'High press', plan: 'Swarms you high up. One quick pass beats two players.', line: 0.9, pressers: 3, pressFrom: 60, direct: 0.6, tempo: 0.6, numbers: 0.8 },
  bus: { id: 'bus', name: 'Park the bus', plan: 'Everyone behind the ball. Move them side to side, or shoot from range.', line: 0.05, pressers: 1, pressFrom: 14, direct: 0.4, tempo: 1.2, numbers: 0.2 },
  counter: { id: 'counter', name: 'Counter attack', plan: 'Lets you have it, then breaks at speed. Do not send everyone forward.', line: 0.25, pressers: 1, pressFrom: 18, direct: 1, tempo: 0.45, numbers: 0.7 },
} as const satisfies Record<string, Style>;
export type StyleId = keyof typeof STYLES;

/** Formations by team size, keeper first. x: 0 own goal line, 1 opponent's; y: -1..1 across. */
export const SHAPES: Record<number, [number, number][]> = {
  5: [[0.03, 0], [0.3, 0], [0.5, -0.55], [0.5, 0.55], [0.72, 0]],
  7: [[0.03, 0], [0.25, -0.35], [0.25, 0.35], [0.48, -0.6], [0.45, 0], [0.48, 0.6], [0.72, 0]],
  11: [[0.03, 0], [0.26, -0.7], [0.2, -0.24], [0.2, 0.24], [0.26, 0.7], [0.47, -0.32], [0.42, 0], [0.47, 0.32], [0.7, -0.62], [0.74, 0], [0.7, 0.62]],
};
/** Half-lengths and half-widths in metres. */
export const SIZES: Record<number, { x: number; y: number }> = { 5: { x: 27, y: 18 }, 7: { x: 36, y: 24 }, 11: { x: 52.5, y: 34 } };
