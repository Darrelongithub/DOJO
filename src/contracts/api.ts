import { z } from 'zod';
import { drillSchema, SKILL_AREAS } from './drill';

/** What the browser and the local server say to each other. */
export const usageSchema = z.object({ model: z.string(), used: z.number(), limit: z.number().nullable(), /** As last reported by the provider. */ tokensLeft: z.number().nullable(), waitS: z.number() });
export const statusSchema = z.object({ groq: z.boolean(), gemini: z.boolean(), usage: z.array(usageSchema) });
export type AiStatus = z.infer<typeof statusSchema>;

export const clipRequestSchema = z.object({
  lengthS: z.number().min(1).max(20), fps: z.number().min(1).max(10), focus: z.string().max(300),
  drills: z.array(z.object({ id: z.string().max(60), title: z.string().max(80) })).max(60),
  /** JPEG frames cut in the browser, so sound never leaves it. Seconds from the start of the clip. */
  frames: z.array(z.object({ atS: z.number().min(0).max(20), jpeg: z.string().regex(/^[A-Za-z0-9+/=]+$/).max(600_000) })).min(1).max(200),
});
export type ClipRequest = z.infer<typeof clipRequestSchema>;
export const clipReplySchema = z.object({ notes: z.array(z.object({ atS: z.number(), mistake: z.string().max(300), better: z.string().max(300), drillId: z.string().nullable(), area: z.enum(SKILL_AREAS).nullable() })).max(8), dropped: z.number(), unclear: z.boolean() });
export type ClipReply = z.infer<typeof clipReplySchema>;

export const statsRequestSchema = z.object({ mime: z.enum(['image/png', 'image/jpeg', 'image/webp']), data: z.string().max(12_000_000) });
const n = (max: number) => z.number().min(0).max(max).nullable().catch(null);
export const statsReplySchema = z.object({ us: n(99), them: n(99), shots: n(100), possession: n(100), tackles: n(100) });
export type StatsReply = z.infer<typeof statsReplySchema>;

/** Small changes to one of our own drills. The code builds the drill, so the AI cannot make an unplayable one. */
export const tweakSchema = z.object({ basedOn: z.string(), title: z.string().max(80), reps: z.number(), timeLimitS: z.number(), extraDefenders: z.array(z.object({ x: z.number(), y: z.number() })).max(3) });
export type Tweak = z.infer<typeof tweakSchema>;
export { drillSchema };
export const failureSchema = z.object({ error: z.enum(['no-key', 'wait', 'offline', 'invalid', 'rejected', 'bad-request']), message: z.string(), waitS: z.number().optional() });
export type AiFailure = z.infer<typeof failureSchema>;
