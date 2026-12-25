import { z } from 'zod';
import { skillAreaSchema } from './drill';

export const attemptSchema = z.object({
  v: z.literal(1),
  id: z.string().min(1),
  sessionId: z.string().min(1),
  /** Wall clock, ms since epoch. */
  at: z.number().int().positive(),
  drillId: z.string().min(1),
  area: skillAreaSchema,
  requestedActionId: z.string().nullable(),
  performedActionId: z.string().nullable(),
  result: z.enum(['hit', 'wrong', 'slow', 'missed', 'cancelled']),
  responseMs: z.number().min(0).nullable(),
  power: z.number().min(0).max(1).nullable(),
  targetPower: z.number().min(0).max(1).nullable(),
  /** The time you were being pushed to beat. Older reps did not record it. */
  targetMs: z.number().min(0).nullable().default(null),
  /** Difficulty 1 to 10 for drills that move with you. */
  level: z.number().min(1).max(10).nullable().optional(),
  /** Why a rep failed, in a few words. */
  note: z.string().max(120).nullable().optional(),
  /** The answer was on screen, so this does not count towards mastery. */
  hinted: z.boolean(),
  /** What the recogniser said went wrong, when it knew. */
  nearMiss: z.object({ reason: z.enum(['late-modifier', 'early-release', 'slow-sequence', 'no-direction']), ms: z.number() }).nullable(),
  /** Button and stick events relative to the prompt, for replays and confusion analysis. */
  inputs: z.array(z.object({ dt: z.number(), kind: z.string(), detail: z.string() })).max(200),
});
export type Attempt = z.infer<typeof attemptSchema>;
