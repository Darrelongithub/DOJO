import type { Button } from '../contracts/input';
import type { Match } from '../sim/match';

export type Dir = 'up' | 'down' | 'left' | 'right';
type Plan = Match['plan'];
export interface Tactic { id: string; name: string; keys: [Dir, Dir]; what: string; apply: (p: Plan, now: number) => Plan }

/** D-pad quick tactics from the FC 27 Classic list on fifplay.com. How strongly DOJO's team reacts is our own guess. */
export const TACTICS: readonly Tactic[] = [
  { id: 'offside-trap', name: 'Offside trap', keys: ['up', 'up'], what: 'Your back line steps up together.', apply: (p) => ({ ...p, trap: !p.trap }) },
  { id: 'team-press', name: 'Team press', keys: ['up', 'left'], what: 'Everyone hunts the ball for a few seconds.', apply: (p, now) => ({ ...p, pressUntil: now + 10_000 }) },
  { id: 'extra-striker', name: 'Extra striker', keys: ['up', 'right'], what: 'One more man stays up front.', apply: (p) => ({ ...p, extra: !p.extra }) },
  { id: 'get-in-box', name: 'Get in the box', keys: ['up', 'down'], what: 'Runners attack crosses.', apply: (p) => ({ ...p, box: !p.box }) },
  { id: 'default', name: 'Balanced', keys: ['right', 'up'], what: 'Back to normal.', apply: (p) => ({ ...p, mentality: 0 }) },
  { id: 'defending', name: 'Defending', keys: ['right', 'left'], what: 'Sits deeper, fewer men forward.', apply: (p) => ({ ...p, mentality: -1 }) },
  { id: 'attacking', name: 'Attacking', keys: ['right', 'right'], what: 'Pushes up, more men forward.', apply: (p) => ({ ...p, mentality: 1 }) },
];
const WINDOW_MS = 2000;

/** Two D-pad presses: the first opens the menu, the second picks. */
export class TacticPad {
  /** Which menu is open, for the screen to draw. */
  open: Dir | null = null;
  /** Last pick, shown for a moment. */
  last: { tactic: Tactic; t: number } | null = null;
  private at = 0;
  constructor(private readonly windowMs = WINDOW_MS) {}

  reset(): void { this.open = null; this.last = null; }
  tick(t: number): void { if (this.open && t - this.at > this.windowMs) this.open = null; }
  press(b: Button, t: number): Tactic | null {
    if (b !== 'up' && b !== 'down' && b !== 'left' && b !== 'right') return null;
    this.tick(t);
    if (!this.open) { if (TACTICS.some((x) => x.keys[0] === b)) { this.open = b; this.at = t; } return null; }
    const hit = TACTICS.find((x) => x.keys[0] === this.open && x.keys[1] === b) ?? null;
    this.open = null;
    if (hit) this.last = { tactic: hit, t };
    return hit;
  }
  get choices(): readonly Tactic[] { return TACTICS.filter((t) => t.keys[0] === this.open); }
}
