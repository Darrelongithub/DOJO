import { z } from 'zod';
import { drillSchema } from './drill';

export const aiRequestSchema = z.object({
  v: z.literal(1),
  job: z.enum(['debrief', 'chat', 'weekly-plan']),
  question: z.string().max(1000).nullable(),
  /** Compact statistics, never raw logs. Keys are what evidence must cite. */
  stats: z.record(z.string(), z.number()),
  profile: z.string().max(4000),
  drillIds: z.array(z.string()).max(200),
});
export type AiRequest = z.infer<typeof aiRequestSchema>;

const evidenceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('stat'), key: z.string(), value: z.number() }),
  z.object({ type: z.literal('video'), clipId: z.string(), atS: z.number().min(0) }),
]);

export const aiReplySchema = z.object({
  v: z.literal(1),
  notEnoughData: z.boolean(),
  message: z.string().max(1500),
  priorities: z.array(z.object({
    claim: z.string().min(1).max(300),
    evidence: z.array(evidenceSchema).min(1).max(5),
    drill: z.discriminatedUnion('type', [
      z.object({ type: z.literal('catalogue'), id: z.string() }),
      z.object({ type: z.literal('composed'), drill: drillSchema }),
    ]).nullable(),
  })).max(3),
});
export type AiReply = z.infer<typeof aiReplySchema>;

/** Shape-valid is not enough: reject replies citing numbers or drills we never sent. Returns null when rejected. */
export function acceptReply(raw: unknown, req: AiRequest, clipLengthsS: Record<string, number> = {}): AiReply | null {
  const parsed = aiReplySchema.safeParse(raw);
  if (!parsed.success) return null;
  for (const p of parsed.data.priorities) {
    for (const e of p.evidence) {
      if (e.type === 'stat') {
        if (!Object.hasOwn(req.stats, e.key) || Math.abs((req.stats[e.key] ?? NaN) - e.value) > 0.01) return null;
      } else if (!Object.hasOwn(clipLengthsS, e.clipId) || e.atS > (clipLengthsS[e.clipId] ?? 0)) return null;
    }
    if (p.drill?.type === 'catalogue' && !req.drillIds.includes(p.drill.id)) return null;
  }
  return parsed.data;
}
