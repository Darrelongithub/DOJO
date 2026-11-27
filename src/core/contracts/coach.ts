/**
 * Coach contract. FROZEN — manager-owned.
 * The browser builds a CoachRequest and posts it to the local server. The server never trusts it:
 * it re-validates with these zod schemas. The reply is validated again in the browser.
 */

import { z } from 'zod';
import type { DrillDef } from './drill.ts';

export const zCoachJob = z.enum(['debrief', 'chat', 'plan', 'vision']);
export type CoachJob = z.infer<typeof zCoachJob>;

/** Compact, cited evidence. Never raw logs — free tiers are tight. */
export const zCoachFact = z.object({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(120),
  value: z.number(),
  unit: z.string().max(12).default(''),
});
export type CoachFact = z.infer<typeof zCoachFact>;

export const zDrillPick = z.object({
  drillId: z.string().min(1).max(80),
  reason: z.string().min(1).max(240),
  /** Overrides for the drill's declared params only. */
  params: z.record(z.string(), z.number()).default({}),
});
export type DrillPick = z.infer<typeof zDrillPick>;

export const zCoachRequest = z.object({
  job: zCoachJob,
  /** Facts the coach is allowed to cite by id. */
  facts: z.array(zCoachFact).max(40),
  /** Recent attempts, already trimmed by the client. */
  attempts: z
    .array(
      z.object({
        drillId: z.string().max(80),
        requested: z.string().max(80),
        recognised: z.string().max(80),
        score: z.number(),
        success: z.boolean(),
        responseMs: z.number().nullable(),
      }),
    )
    .max(30),
  /** Drill catalogue ids the coach may pick from. */
  catalogue: z
    .array(z.object({ id: z.string().max(80), name: z.string().max(120), area: z.number() }))
    .max(200),
  /** Player's question for `chat`, or the drill id for `debrief`. */
  question: z.string().max(600).optional(),
  /** Free-text profile, trimmed. */
  profileSummary: z.string().max(1200).optional(),
});
export type CoachRequest = z.infer<typeof zCoachRequest>;

export const zPriority = z.object({
  text: z.string().min(1).max(200),
  /** Ids from CoachRequest.facts this priority rests on. Must be non-empty. */
  evidence: z.array(z.string().min(1)).min(1).max(4),
  drillId: z.string().max(80).nullable().default(null),
});

export const zCoachReply = z.object({
  /** Three at most. */
  priorities: z.array(zPriority).max(3),
  /** One blunt sentence, no praise padding. */
  verdict: z.string().min(1).max(400),
  picks: z.array(zDrillPick).max(4).default([]),
  /** Set by the server, not the model. */
  meta: z
    .object({
      provider: z.enum(['groq', 'gemini', 'rule']),
      model: z.string().max(80),
      cached: z.boolean(),
      latencyMs: z.number(),
    })
    .optional(),
});
export type CoachReply = z.infer<typeof zCoachReply>;

/** Vision: one timestamped observation from a real-match clip. */
export const zObservation = z.object({
  /** Second in the clip where the moment starts. */
  tSec: z.number().min(0),
  mistake: z.string().min(1).max(300),
  better: z.string().min(1).max(300),
  /** Catalogue drill id, or null when nothing fits. */
  drillId: z.string().max(80).nullable().default(null),
  /** 0..1, model's own certainty. Shown to the player, who can mark it wrong. */
  confidence: z.number().min(0).max(1).default(0.5),
});
export type Observation = z.infer<typeof zObservation>;

export const zVisionReply = z.object({
  observations: z.array(zObservation).max(12),
  /** Anything the coach could not assess, stated plainly. */
  notAssessable: z.array(z.string().max(200)).max(6).default([]),
  meta: z
    .object({ provider: z.enum(['gemini', 'rule']), model: z.string(), cached: z.boolean(), latencyMs: z.number() })
    .optional(),
});
export type VisionReply = z.infer<typeof zVisionReply>;

export interface PlanDay {
  day: number;
  focus: string;
  drills: DrillPick[];
  homework: string;
  minutes: number;
}

export interface PlayerProfile {
  version: number;
  createdAt: number;
  updatedAt: number;
  strengths: { skill: string; note: string; evidence: string[] }[];
  habits: { text: string; evidence: string[]; firstSeen: number; count: number }[];
  /** Current weekly plan, editable by the player. */
  plan: PlanDay[];
  /** Editable free text the player controls. Always wins over derived notes. */
  selfNotes: string;
  /** Cached coach lines, keyed by hash, to protect the free tier. */
  cache: Record<string, { at: number; reply: unknown }>;
}

/** What the client sends for a catalogue entry when asking the coach to compose. */
export type CatalogueEntry = Pick<DrillDef, 'id' | 'name' | 'area'>;

export interface UsageSnapshot {
  groq: { requestsToday: number; tokensToday: number; limitRpd: number; limitTpd: number };
  gemini: { requestsToday: number; limitRpd: number };
  resetsAt: number;
}
