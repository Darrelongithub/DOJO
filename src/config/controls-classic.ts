import type { ActionDef, Binding, Button, Context, ControlPreset, Mod } from '../contracts/input';

/** L1 and R1 are modifiers as well as actions: let go sooner than this and it was a tap, later and it was a hold. */
export const TAP_MAX_MS = 200;

const press = (button: Button, ...mods: Mod[]): Binding => ({ type: 'press', mods, button });
const seq = (first: Button, then: Button, needsDirection = false): Binding => ({ type: 'sequence', first, then, needsDirection });
const state = (hold: Button[], stick: 'any' | 'moved' | 'neutral' = 'any', minHoldMs = 0): Binding => ({ type: 'state', hold, stick, minHoldMs });
const def = (context: Context, power: boolean) => (id: string, name: string, binding: Binding): ActionDef => ({ id, name, context, binding, power });
const kick = def('attack', true);
const atk = def('attack', false);
const dfn = def('defend', false);

export const CLASSIC: ControlPreset = {
  v: 1,
  id: 'fc27-classic',
  name: 'FC 27 Classic',
  source: 'fifplay.com/fc-27-controls and the EA FC 27 gameplay pitch notes',
  actions: [
    atk('sprint', 'Sprint', state(['r2'], 'moved')),
    atk('controlled-sprint', 'Controlled sprint', state(['r1'], 'moved', TAP_MAX_MS)),
    atk('shield', 'Shield', state(['l2'])),
    atk('strafe-dribble', 'Strafe dribble', state(['l1'], 'moved', TAP_MAX_MS)),
    atk('stop-ball', 'Stop ball', state(['r2'], 'neutral', 120)),
    atk('skill-stick', 'Skill move stick', { type: 'rightStick' }),
    kick('ground-pass', 'Ground pass', press('cross')),
    kick('driven-ground-pass', 'Driven ground pass', press('cross', 'r1')),
    kick('pass-and-go', 'Pass and go', press('cross', 'l1')),
    kick('pass-and-follow', 'Pass and follow', press('cross', 'l1', 'r1')),
    kick('lob-pass', 'Lob pass / cross', press('square')),
    kick('high-lob', 'High lob / cross', press('square', 'l1')),
    kick('driven-lob', 'Driven lob / cross', press('square', 'l1', 'r1')),
    kick('ground-cross', 'Ground cross', seq('square', 'square')),
    kick('through-pass', 'Through pass', press('triangle')),
    kick('dinked-through', 'Dinked through pass', seq('triangle', 'triangle')),
    kick('lobbed-through', 'Lobbed through pass', press('triangle', 'l1')),
    kick('driven-through', 'Driven through pass', press('triangle', 'l1', 'r1')),
    kick('precision-pass', 'Precision ground pass', press('triangle', 'r1')),
    kick('shot', 'Shoot', press('circle')),
    kick('finesse-shot', 'Finesse shot', press('circle', 'r1')),
    kick('chip-shot', 'Chip shot', press('circle', 'l1')),
    kick('low-driven-shot', 'Low driven shot', seq('circle', 'circle')),
    kick('power-shot', 'Power shot', press('circle', 'l1', 'r1')),
    atk('fake-shot', 'Fake shot', seq('circle', 'cross', true)),
    atk('fake-pass', 'Fake pass', seq('square', 'cross', true)),
    atk('trigger-run', 'Trigger run', { type: 'tap', button: 'l1' }),
    atk('curved-run', 'Curved run', { type: 'tap', button: 'l1', and: 'r1' }),
    atk('call-support', 'Call for support', { type: 'tap', button: 'r1' }),

    dfn('switch-player', 'Switch player', press('l1')),
    dfn('manual-switch', 'Manual switch', { type: 'rightStick' }),
    dfn('icon-switch', 'Icon switch', press('r3')),
    dfn('jockey', 'Jockey', state(['l2'])),
    dfn('sprint-jockey', 'Sprint jockey', state(['l2', 'r2'])),
    dfn('teammate-contain', 'Teammate contain', state(['r1'], 'any', TAP_MAX_MS)),
    dfn('standing-tackle', 'Standing tackle', press('circle')),
    dfn('hard-tackle', 'Hard tackle', press('circle', 'r1')),
    dfn('slide-tackle', 'Slide tackle', press('square')),
    dfn('hard-slide', 'Hard slide', press('square', 'r1')),
    dfn('contain', 'Contain', state(['cross'], 'any', 120)),
    dfn('keeper-rush', 'Keeper rush', state(['triangle'], 'any', 120)),
  ],
};
