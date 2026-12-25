import { BUTTONS, CORE_BUTTONS } from '../contracts/input';
import type { ControlPreset, InputEvent, PadFrame } from '../contracts/input';
import { direction8 } from '../input/sticks';
import { BUTTON_NAMES } from './glyphs';

export interface CheckItem { id: string; name: string; group: string }

/** Everything Phase 1 promises, as things to tick off on the real pad. */
export function checkItems(preset: ControlPreset): CheckItem[] {
  const item = (group: string) => (id: string, name: string): CheckItem => ({ id, name, group });
  const g = item('Sticks, triggers, gestures');
  return [
    ...CORE_BUTTONS.map((b) => item('Buttons')(`button:${b}`, BUTTON_NAMES[b])),
    g('analog:l2', 'L2 half, then full'), g('analog:r2', 'R2 half, then full'),
    g('ring:left', 'Left stick, all 8 directions'), g('ring:right', 'Right stick, all 8 directions'),
    g('gesture:flick', 'Right stick flick'), g('gesture:stickHold', 'Right stick hold'), g('gesture:rotate', 'Right stick rotate'),
    g('gesture:doubleTap', 'Double tap any button'),
    ...preset.actions.map((a) => item(a.context === 'attack' ? 'Attacking' : 'Defending')(`action:${a.id}`, a.name)),
  ];
}

export class Checklist {
  readonly done: Set<string>;
  private dirs = { left: new Set<string>(), right: new Set<string>() };
  private half = new Set<string>();

  constructor(done: Iterable<string>, private readonly changed: () => void) { this.done = new Set(done); }

  reset(): void { this.done.clear(); this.dirs.left.clear(); this.dirs.right.clear(); this.half.clear(); this.changed(); }

  onEvent(e: InputEvent): void {
    if (e.type === 'press') this.tick(`button:${e.button}`);
    else if (e.type === 'actionStart') this.tick(`action:${e.actionId}`);
    else if (e.type === 'flick' || e.type === 'stickHold' || e.type === 'rotate' || e.type === 'doubleTap') this.tick(`gesture:${e.type}`);
  }

  onFrame(f: PadFrame): void {
    for (const b of ['l2', 'r2'] as const) {
      const v = f.buttons[BUTTONS.indexOf(b)] ?? 0;
      // A half reading first proves the trigger is really analog, not an on/off switch.
      if (v > 0.3 && v < 0.7) this.half.add(b);
      if (v > 0.95 && this.half.has(b)) this.tick(`analog:${b}`);
    }
    for (const k of ['left', 'right'] as const) {
      if (Math.hypot(f[k].x, f[k].y) < 0.8) continue;
      this.dirs[k].add(direction8(f[k]));
      if (this.dirs[k].size === 8) this.tick(`ring:${k}`);
    }
  }

  private tick(id: string): void { if (!this.done.has(id)) { this.done.add(id); this.changed(); } }
}
