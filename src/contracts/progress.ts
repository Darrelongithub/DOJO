import { z } from 'zod';
import { skillAreaSchema } from './drill';

const side = z.object({ left: z.number().min(0).catch(0), right: z.number().min(0).catch(0) });
export const habitsSchema = z.object({
  skills: z.record(z.string(), z.number()).catch({}),
  shots: side.catch({ left: 0, right: 0 }), turns: side.catch({ left: 0, right: 0 }),
  tackles: z.object({ won: z.number(), lost: z.number() }).catch({ won: 0, lost: 0 }),
});

/** How you let goals in, in real matches. Each one points at an area to train. */
export const CONCEDED = {
  'through-ball': ['Through ball', 'defending'], cross: ['Cross or header', 'defending'], counter: ['Counter attack', 'tactics'], dribble: ['He dribbled past me', 'defending'],
  'long-shot': ['Long shot', 'defending'], 'set-piece': ['Set piece', 'set-pieces'], penalty: ['Penalty', 'keeper-penalties'], 'lost-ball': ['I lost it in my own half', 'passing'],
} as const;
export type Conceded = keyof typeof CONCEDED;
export const LADDER = ['Beginner', 'Amateur', 'Semi-Pro', 'Professional', 'World Class', 'Legendary', 'Ultimate'] as const;

const count = z.number().int().min(0).max(99);
const maybe = z.number().min(0).max(100).nullable().catch(null);
export const journalSchema = z.object({
  id: z.string().min(1), at: z.number().int().positive(),
  opponent: z.string().max(60), kind: z.enum(['friend', 'online', 'ai']),
  /** Only for matches against the game. */
  difficulty: z.enum(LADDER).nullable(),
  us: count, them: count,
  shots: maybe, possession: maybe, tackles: maybe,
  conceded: z.array(z.enum(Object.keys(CONCEDED) as [Conceded, ...Conceded[]])).max(20).catch([]),
  note: z.string().max(500).catch(''),
});
export type JournalEntry = z.infer<typeof journalSchema>;

export const homeworkSchema = z.object({ at: z.number(), tasks: z.array(z.object({ id: z.string(), text: z.string().max(200), area: skillAreaSchema, done: z.boolean().nullable() })).max(3) });
export const filmNoteSchema = z.object({
  atS: z.number().min(0), mistake: z.string().max(300), better: z.string().max(300), drillId: z.string().nullable(), area: skillAreaSchema.nullable(), wrong: z.boolean().default(false),
});
export const filmSchema = z.object({ id: z.string(), at: z.number(), name: z.string().max(120), lengthS: z.number(), notes: z.array(filmNoteSchema).max(12) });
export type Film = z.infer<typeof filmSchema>;
export const ghostSchema = z.object({ ms: z.number(), /** me.x, me.y, ball.x, ball.y in decimetres, 30 a second. */ path: z.array(z.number()).max(6000) });
export type Ghost = z.infer<typeof ghostSchema>;

const list = <T extends z.ZodType>(item: T, max: number) => z.array(z.unknown()).catch([]).transform((rows) => rows.flatMap((r) => { const p = item.safeParse(r); return p.success ? [p.data] : []; }).slice(-max));
const text = z.string().max(1200).catch('');

/** Everything DOJO knows about you besides single reps. Every field survives another one being broken. */
export const progressSchema = z.object({
  habits: habitsSchema.catch(() => habitsSchema.parse({})),
  /** Yours to edit. The AI coach reads it, and only you or an accepted suggestion change it. */
  profile: z.object({ strengths: text, habits: text, plan: text }).catch({ strengths: '', habits: '', plan: '' }),
  journal: list(journalSchema, 500), homework: homeworkSchema.nullable().catch(null),
  films: list(filmSchema, 60), ghosts: z.record(z.string(), ghostSchema).catch({}),
  /** Opponent difficulty in the real game you are working at. */
  ladder: z.enum(LADDER).catch('Beginner'),
  minutes: z.number().min(10).max(60).catch(20), placed: z.boolean().catch(false), filmNotice: z.boolean().catch(false),
  /** Areas swapped to another drill because the first one was not showing up in real matches. */
  benched: z.record(z.string(), z.number()).catch({}),
});
export type ProgressData = z.infer<typeof progressSchema>;
export const emptyProgress = (): ProgressData => progressSchema.parse({});
