import { CLASSIC } from '../src/config/controls-classic';
import type { Context, InputEvent } from '../src/contracts/input';
import { InputEngine } from '../src/input/engine';
import { frameAt } from '../src/input/script';
import type { Segment } from '../src/input/script';

export function run(context: Context, segments: Segment[], stepMs = 4, preset = CLASSIC): InputEvent[] {
  const engine = new InputEngine({ preset, context, deadzone: 0.12 });
  const out = [...engine.step(frameAt(0, undefined))];
  let t = 0;
  let end = 0;
  for (const s of segments) {
    end += s.ms;
    while (t + stepMs <= end) { t += stepMs; out.push(...engine.step(frameAt(t, s))); }
  }
  return out;
}
export const started = (ev: InputEvent[]): string[] => ev.flatMap((e) => (e.type === 'actionStart' ? [e.actionId] : []));
export const of = <T extends InputEvent['type']>(ev: InputEvent[], type: T): Extract<InputEvent, { type: T }>[] =>
  ev.filter((e): e is Extract<InputEvent, { type: T }> => e.type === type);
