import { z } from 'zod';

/** Order matches the W3C "standard" gamepad layout; 16 and 17 are extras Chrome adds for a DualShock 4. */
export const BUTTONS = [
  'cross', 'circle', 'square', 'triangle', 'l1', 'r1', 'l2', 'r2', 'share', 'options',
  'l3', 'r3', 'up', 'down', 'left', 'right', 'ps', 'touch',
] as const;
export const buttonSchema = z.enum(BUTTONS);
export type Button = z.infer<typeof buttonSchema>;
/** The 16 every supported pad must have. */
export const CORE_BUTTONS = BUTTONS.slice(0, 16) as readonly Button[];

export interface Vec { x: number; y: number }

/** One normalised sample of the pad. y is negative when the stick is pushed up, as in the Gamepad API. */
export interface PadFrame {
  t: number;
  /** 0..1 per button, indexed like BUTTONS. */
  buttons: number[];
  left: Vec;
  right: Vec;
}

export type Context = 'attack' | 'defend';
const modSchema = z.enum(['l1', 'r1']);
export type Mod = z.infer<typeof modSchema>;

export const bindingSchema = z.discriminatedUnion('type', [
  /** Press a button while holding zero or more modifiers. */
  z.object({ type: z.literal('press'), mods: z.array(modSchema).max(2), button: buttonSchema }),
  /** Two presses in order, no modifiers. */
  z.object({ type: z.literal('sequence'), first: buttonSchema, then: buttonSchema, needsDirection: z.boolean() }),
  /** Press and quickly let go of a modifier without using it. */
  z.object({ type: z.literal('tap'), button: modSchema, /** Both at once. */ and: modSchema.optional() }),
  /** True for as long as the buttons are held and the left stick condition is met. */
  z.object({
    type: z.literal('state'), hold: z.array(buttonSchema).min(1).max(3),
    stick: z.enum(['any', 'moved', 'neutral']), minHoldMs: z.number().min(0).max(1000),
  }),
  /** Push the right stick away from centre. */
  z.object({ type: z.literal('rightStick') }),
]);
export type Binding = z.infer<typeof bindingSchema>;

export const actionSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/), name: z.string().min(1).max(60),
  context: z.enum(['attack', 'defend']), binding: bindingSchema,
  /** Hold length sets the power. */
  power: z.boolean(),
});
export type ActionDef = z.infer<typeof actionSchema>;

export const presetSchema = z.object({
  v: z.literal(1), id: z.string().min(1).max(60), name: z.string().min(1).max(60), source: z.string().max(300),
  actions: z.array(actionSchema).min(1).max(200),
}).refine((p) => new Set(p.actions.map((a) => a.id)).size === p.actions.length, 'Action ids must be unique');
export type ControlPreset = z.infer<typeof presetSchema>;

export type Direction8 = 'up' | 'up-right' | 'right' | 'down-right' | 'down' | 'down-left' | 'left' | 'up-left';
export type NearMissReason = 'late-modifier' | 'early-release' | 'slow-sequence' | 'no-direction';

export type InputEvent =
  | { type: 'press'; t: number; button: Button }
  | { type: 'release'; t: number; button: Button; holdMs: number; cancelled: boolean }
  | { type: 'doubleTap'; t: number; button: Button; gapMs: number }
  /** `supersedes` names the earlier `seq` this action replaces (e.g. a shot upgraded to a low driven shot). */
  | { type: 'actionStart'; t: number; seq: number; actionId: string; supersedes?: number }
  | { type: 'actionEnd'; t: number; seq: number; actionId: string; holdMs: number; power: number; cancelled: boolean }
  | { type: 'nearMiss'; t: number; wanted: string; got: string | null; reason: NearMissReason; ms: number }
  | { type: 'stickPush'; t: number; dir: Direction8 }
  | { type: 'flick'; t: number; dir: Direction8; ms: number }
  | { type: 'stickHold'; t: number; dir: Direction8 }
  | { type: 'rotate'; t: number; degrees: number; clockwise: boolean; ms: number };
