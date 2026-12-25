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
  /** Button and stick events relative to the prompt, for replays and confusion analysis. */
  inputs: z.array(z.object({ dt: z.number(), kind: z.string(), detail: z.string() })).max(200),
});
export type Attempt = z.infer<typeof attemptSchema>;
