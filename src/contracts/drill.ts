import { z } from 'zod';

export const SKILL_AREAS = [
  'pad-fluency', 'first-touch', 'passing', 'dribbling', 'finishing', 'crossing', 'defending',
  'keeper-penalties', 'set-pieces', 'decisions', 'tactics', 'composure',
] as const;
export const skillAreaSchema = z.enum(SKILL_AREAS);

const pos = z.object({ x: z.number().min(-52.5).max(52.5), y: z.number().min(-34).max(34) });

/** Drill data only, never code: the AI coach may compose these, so every field is bounded. */
export const drillSchema = z.object({
  v: z.literal(1),
  id: z.string().regex(/^[a-z0-9-]{1,60}$/),
  title: z.string().min(1).max(80),
  area: skillAreaSchema,
  mode: z.enum(['combo-forge', 'power-lab', 'pitch', 'decision']),
  prerequisites: z.array(z.string()).max(10),
  /** Actions being trained, by id from the active control preset. */
  actionIds: z.array(z.string()).min(1).max(20),
  difficulty: z.number().int().min(1).max(10),
  reps: z.number().int().min(1).max(100),
  targetMs: z.number().min(100).max(10_000),
  timeLimitS: z.number().min(1).max(600).nullable(),
  scenario: z.object({
    ball: pos,
    players: z.array(z.object({
      team: z.enum(['home', 'away']), pos, behaviour: z.enum(['static', 'run', 'press', 'mark', 'keeper', 'user']),
    })).min(1).max(22),
  }).nullable(),
});
export type Drill = z.infer<typeof drillSchema>;
