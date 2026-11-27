import { z } from 'zod';

/** Shape of a save file. Versioned so an old export can be upgraded, never silently mangled. */
export const SAVE_VERSION = 1;

export const zSave = z.object({
  version: z.number().int().min(1),
  exportedAt: z.number(),
  tuning: z.record(z.string(), z.number()),
  settings: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
  attempts: z
    .array(
      z.object({
        id: z.string(),
        drillId: z.string(),
        at: z.number(),
        session: z.string(),
        requested: z.string(),
        recognised: z.string(),
        responseMs: z.number().nullable(),
        score: z.number(),
        success: z.boolean(),
        metrics: z.record(z.string(), z.number()),
        inputs: z.array(z.string()),
        kick: z.string().optional(),
        notes: z.string().optional(),
      }),
    )
    .max(50000),
  profile: z.record(z.string(), z.unknown()).nullable(),
  journal: z
    .array(
      z.object({
        id: z.string(),
        at: z.number(),
        opponent: z.string(),
        difficulty: z.string(),
        goalsFor: z.number(),
        goalsAgainst: z.number(),
        shots: z.number().optional(),
        possession: z.number().optional(),
        tackles: z.number().optional(),
        concededHow: z.string().optional(),
        notes: z.string().optional(),
      }),
    )
    .max(5000),
});
export type SaveFile = z.infer<typeof zSave>;

export const zSettings = z.object({
  preset: z.string().default('fc27-classic'),
  difficulty: z.string().default('adaptive'),
  reduceMotion: z.boolean().default(false),
  camera: z.enum(['broadcast', 'side', 'topDown']).default('broadcast'),
  hints: z.number().min(0).max(100).default(100),
  sessionMinutes: z.number().min(5).max(120).default(25),
  whitelistKeys: z.boolean().default(true),
});
export type Settings = z.infer<typeof zSettings>;

export const DEFAULT_SETTINGS: Settings = zSettings.parse({});
