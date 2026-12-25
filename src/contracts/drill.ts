import { z } from 'zod';

export const SKILL_AREAS = [
  'pad-fluency', 'first-touch', 'passing', 'dribbling', 'finishing', 'crossing', 'defending',
  'keeper-penalties', 'set-pieces', 'decisions', 'tactics', 'composure',
] as const;
export const skillAreaSchema = z.enum(SKILL_AREAS);

const pos = z.object({ x: z.number().min(-52.5).max(52.5), y: z.number().min(-34).max(34) });

/** What each player does when nobody is controlling them. */
export const BEHAVIOURS = ['static', 'run', 'press', 'mark', 'keeper', 'user', 'attack', 'team'] as const;
/** How a rep is won. The referee for each lives in src/coach/drill-run.ts. */
export const WINS = ['goal', 'first-time', 'header', 'passes', 'keep', 'beat', 'win-ball', 'stop', 'save', 'reach'] as const;
export const STARTS = ['open', 'corner', 'free-kick', 'throw-in', 'penalty'] as const;

/** Drill data only, never code: the AI coach may compose these, so every field is bounded. */
export const drillSchema = z.object({
  v: z.literal(1),
  id: z.string().regex(/^[a-z0-9-]{1,60}$/),
  title: z.string().min(1).max(80),
  area: skillAreaSchema,
  /** One line on what to do, shown before you start. */
  brief: z.string().min(1).max(200),
  prerequisites: z.array(z.string()).max(10),
  /** Actions being trained, by id from the active control preset. */
  actionIds: z.array(z.string()).min(1).max(20),
  /** Only those actions count for the win. */
  strict: z.boolean(),
  /** Easiest level, 1 to 10. DOJO moves it with your results. */
  difficulty: z.number().int().min(1).max(10),
  reps: z.number().int().min(1).max(30),
  timeLimitS: z.number().min(2).max(120),
  win: z.enum(WINS),
  /** Passes to complete, for `passes`. */
  count: z.number().int().min(1).max(12),
  start: z.enum(STARTS),
  /** Which side takes the restart, or has the ball. */
  side: z.enum(['home', 'away']),
  scenario: z.object({
    ball: pos,
    players: z.array(z.object({ team: z.enum(['home', 'away']), pos, behaviour: z.enum(BEHAVIOURS),
      /** Joins in from this level up. */
      from: z.number().int().min(1).max(10).default(1) })).min(1).max(22),
    /** Places to take the ball to, in order, for `reach`. */
    gates: z.array(pos).max(8).default([]),
  }),
}).refine((d) => d.scenario.players.filter((p) => p.behaviour === 'user').length === 1 && d.scenario.players.find((p) => p.behaviour === 'user')?.team === 'home', 'Exactly one home player must be the user');
export type Drill = z.infer<typeof drillSchema>;
export type DrillInput = z.input<typeof drillSchema>;
