import { createHash } from 'node:crypto';
import { drillById } from '../src/config/drills';
import { composeDrill } from '../src/coach/compose';
import { acceptReply, aiRequestSchema } from '../src/contracts/ai';
import type { AiReply, AiRequest } from '../src/contracts/ai';
import { clipRequestSchema, statsReplySchema, statsRequestSchema, tweakSchema } from '../src/contracts/api';
import type { AiFailure, AiStatus, ClipReply, ClipRequest, StatsReply } from '../src/contracts/api';
import { SKILL_AREAS } from '../src/contracts/drill';
import { z } from 'zod';
import { DAILY, MODELS } from './models';

export interface AiDeps {
  key: (name: 'GROQ_API_KEY' | 'GEMINI_API_KEY') => string;
  fetch: typeof fetch;
  now: () => number;
  load: () => unknown;
  save: (data: unknown) => void;
}
const GROQ = 'https://api.groq.com/openai/v1';
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const KEEP = 60;
const CACHE_MS = 86_400_000;

const savedSchema = z.object({
  day: z.string().catch(''), used: z.record(z.string(), z.number()).catch(() => ({})),
  cache: z.record(z.string(), z.object({ at: z.number(), value: z.unknown() })).catch(() => ({})),
}).catch(() => ({ day: '', used: {}, cache: {} }));

export class Failure extends Error {
  constructor(readonly why: AiFailure['error'], message: string, readonly waitS?: number) { super(message); }
}

/** Numbers come from the app, never from the model: it writes {key}, we put the logged value in. Returns null if it wrote a number of its own. */
export function fillNumbers(text: string, stats: Record<string, number>): string | null {
  let bad = false;
  const bare = text.replace(/\{[^}]*\}/g, '');
  // L1, R2, 1v1 and 4-4-2 are names, not statistics.
  if (/(?<![\w.-])\d+(?:[.,]\d+)?%?(?![\w-])/.test(bare)) return null;
  const out = text.replace(/\{([^}]*)\}/g, (_, key: string) => { const v = stats[key.trim()]; if (v === undefined || !Object.hasOwn(stats, key.trim())) { bad = true; return ''; } return String(v); });
  return bad ? null : out;
}
/** Video shows the pitch, not the pad. */
export const PAD_TALK = /\b(press(?:ed|es|ing)?\s+(?:the\s+)?(?:x|cross|circle|square|triangle|button|[lr][123])|button|buttons|controller|joystick|d-?pad|(?:left|right)\s+stick|[lr][123]|held\s+(?:down|sprint))\b/i;

const coachOut = z.object({
  notEnoughData: z.boolean(), message: z.string(),
  priorities: z.array(z.object({ claim: z.string(), statKeys: z.array(z.string()), drillId: z.string().nullable(), newDrill: tweakSchema.nullable() })),
});
const str = { type: 'string' }; const num = { type: 'number' };
const obj = (properties: Record<string, unknown>): object => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const COACH_SCHEMA = obj({
  notEnoughData: { type: 'boolean' }, message: str,
  priorities: { type: 'array', items: obj({
    claim: str, statKeys: { type: 'array', items: str }, drillId: { type: ['string', 'null'] },
    newDrill: { anyOf: [obj({ basedOn: str, title: str, reps: num, timeLimitS: num, extraDefenders: { type: 'array', items: obj({ x: num, y: num }) } }), { type: 'null' }] },
  }) },
});
const VOICE = [
  'You coach one person at EA FC on a PS4 pad. They play a friend away from home and want to stop losing.',
  'Be blunt and specific, like an honest friend. No praise unless a number earned it. Short sentences. At most three priorities, most important first.',
  'You get statistics as key: value. They are all you know. Never guess at anything else.',
  'Never write a number yourself. To mention one, write its key in braces, like {defending.level}. The app fills it in.',
  'Every priority lists the statKeys it rests on. If the statistics do not cover the question, set notEnoughData to true, say what to train or log first, and leave priorities empty.',
  'drillId must be one of the given drill ids, or null. newDrill is only for a change to an existing drill (basedOn is its id; the pitch runs x -52 to 52, y -34 to 34, they attack towards +x); otherwise null.',
  'Levels run from 0 to 10. Rates are percent. Names ending in Ms are milliseconds.',
].join('\n');
const JOBS: Record<AiRequest['job'], string> = {
  debrief: 'They just finished training. In two or three sentences: what the numbers say went wrong, why that usually happens, what to do next.',
  chat: 'Answer their question.',
  'weekly-plan': 'Write the plan for next week: what carried over to real matches, what did not, and what to change.',
};

/** Holds the keys, talks to the providers, counts what was used. Knows nothing about HTTP servers, so tests can drive it directly. */
export class Ai {
  private readonly saved: z.infer<typeof savedSchema>;
  private readonly waitUntil = new Map<string, number>();
  private readonly tokensLeft = new Map<string, number>();
  constructor(private readonly deps: AiDeps) { this.saved = savedSchema.parse(deps.load() ?? {}); }

  status(): AiStatus {
    this.newDay();
    return {
      groq: this.deps.key('GROQ_API_KEY') !== '', gemini: this.deps.key('GEMINI_API_KEY') !== '',
      usage: Object.values(MODELS).map((model) => ({ model, used: this.saved.used[model] ?? 0, limit: DAILY[model] ?? null, tokensLeft: this.tokensLeft.get(model) ?? null, waitS: this.wait(model) })),
    };
  }

  async coach(raw: unknown): Promise<AiReply> {
    const p = aiRequestSchema.safeParse(raw);
    if (!p.success) throw new Failure('bad-request', 'That question could not be read.');
    const req = p.data;
    const model = req.job === 'weekly-plan' ? MODELS.weekly : MODELS.quick;
    return this.cached({ model, req }, async () => {
      const messages = [
        { role: 'system', content: VOICE },
        { role: 'user', content: [JOBS[req.job], `Statistics:\n${Object.entries(req.stats).map(([k, v]) => `${k}: ${v}`).join('\n') || 'none yet'}`, `Their own notes:\n${req.profile || 'none'}`, `Drill ids: ${req.drillIds.join(', ')}`, ...(req.question ? [`Question: ${req.question}`] : [])].join('\n\n') },
      ];
      // One more try when the answer breaks a rule. After that the rule-based coach is the better coach.
      for (let i = 0; i < 2; i++) {
        const text = await this.groq(model, messages);
        const reply = this.check(text, req);
        if (reply) return reply;
        messages.push({ role: 'assistant', content: text.slice(0, 1500) }, { role: 'user', content: 'Rejected. You wrote a number yourself, cited a key that is not in the list, or used an unknown drill id. Fix that and answer again.' });
      }
      throw new Failure('invalid', 'The AI kept making claims your numbers do not back up, so its answer was thrown away.');
    });
  }

  private check(text: string, req: AiRequest): AiReply | null {
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return null; }
    const p = coachOut.safeParse(raw);
    if (!p.success) return null;
    const message = fillNumbers(p.data.message, req.stats);
    if (message === null) return null;
    const priorities: unknown[] = [];
    for (const x of p.data.priorities.slice(0, 3)) {
      const claim = fillNumbers(x.claim, req.stats);
      if (claim === null || !x.statKeys.length) return null;
      const composed = x.newDrill ? composeDrill(x.newDrill, drillById) : null;
      priorities.push({
        claim, evidence: x.statKeys.slice(0, 5).map((key) => ({ type: 'stat', key, value: Object.hasOwn(req.stats, key) ? req.stats[key] : null })),
        drill: composed ? { type: 'composed', drill: composed } : x.drillId ? { type: 'catalogue', id: x.drillId } : null,
      });
    }
    return acceptReply({ v: 1, notEnoughData: p.data.notEnoughData, message, priorities }, req);
  }

  async voice(audio: Uint8Array, mime: string): Promise<{ text: string }> {
    if (!/^audio\/[\w.+-]+(;.*)?$/.test(mime) || audio.length < 200 || audio.length > 5_000_000) throw new Failure('bad-request', 'That recording could not be used. Keep it under a minute.');
    const form = new FormData();
    const type = mime.split(';')[0] ?? 'audio/webm';
    form.set('file', new Blob([new Uint8Array(audio)], { type }), `question.${type.split('/')[1] ?? 'webm'}`);
    form.set('model', MODELS.voice); form.set('response_format', 'json'); form.set('temperature', '0');
    form.set('prompt', 'EA FC, jockey, through ball, finesse shot, tackle, corner, penalty');
    const key = this.need('GROQ_API_KEY');
    const r = await this.call(MODELS.voice, `${GROQ}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form }, 30_000);
    const p = z.object({ text: z.string() }).safeParse(r);
    if (!p.success) throw new Failure('invalid', 'The recording came back empty.');
    return { text: p.data.text.trim().slice(0, 1000) };
  }

  async clip(raw: unknown): Promise<ClipReply> {
    const p = clipRequestSchema.safeParse(raw);
    if (!p.success) throw new Failure('bad-request', 'That clip could not be used. Keep it to 20 seconds.');
    const req = p.data;
    return this.cached({ model: MODELS.film, req }, async () => {
      const text = await this.gemini([
        { text: [
          `These are ${req.frames.length} frames, ${req.fps} a second, from ${req.lengthS} seconds of an EA FC match, filmed from the screen. Each frame is preceded by its time.`,
          'Find up to five moments where the player being reviewed made a mistake with a clearly better option. Decide who that is from the player indicator, or the focus below.',
          'For each: atS (the time of a frame that shows it), mistake (what happened on the pitch), better (what was on instead), area, drillId (one of the ids below that trains it, or null).',
          'You cannot see the pad. Never mention buttons, sticks or presses. Only describe what the frames show. If the frames are too unclear to judge, set unclear to true and return no moments.',
          `Focus: ${req.focus || 'whatever costs the most'}`, `Drill ids: ${req.drills.map((d) => `${d.id} (${d.title})`).join(', ')}`,
        ].join('\n') },
        ...req.frames.flatMap((f) => [{ text: `${f.atS.toFixed(1)} s` }, { inlineData: { mimeType: 'image/jpeg', data: f.jpeg } }]),
      ], {
        type: 'OBJECT', required: ['unclear', 'moments'], properties: { unclear: { type: 'BOOLEAN' }, moments: { type: 'ARRAY', items: { type: 'OBJECT', required: ['atS', 'mistake', 'better'], properties: {
          atS: { type: 'NUMBER' }, mistake: { type: 'STRING' }, better: { type: 'STRING' }, area: { type: 'STRING', nullable: true, enum: [...SKILL_AREAS] }, drillId: { type: 'STRING', nullable: true } } } } },
      }, 90_000);
      return checkClip(text, req);
    });
  }

  async stats(raw: unknown): Promise<StatsReply> {
    const p = statsRequestSchema.safeParse(raw);
    if (!p.success) throw new Failure('bad-request', 'That picture could not be used. Use a PNG or JPEG under 8 MB.');
    return this.cached({ model: MODELS.film, stats: p.data.data }, async () => {
      const field = { type: 'NUMBER', nullable: true };
      const text = await this.gemini([
        { text: 'This is the match facts screen of an EA FC match. Read the numbers for the team on the left as "us": goals (us, them), shots, possession in percent, tackles. Use null for anything you cannot read clearly. Do not guess.' },
        { inlineData: { mimeType: p.data.mime, data: p.data.data } },
      ], { type: 'OBJECT', properties: { us: field, them: field, shots: field, possession: field, tackles: field } }, 45_000);
      let raw2: unknown = null;
      try { raw2 = JSON.parse(text); } catch { /* rejected below */ }
      const out = statsReplySchema.safeParse(raw2);
      if (!out.success) throw new Failure('invalid', 'The numbers could not be read. Type them in.');
      return out.data;
    });
  }

  // ---------- providers ----------
  private need(name: 'GROQ_API_KEY' | 'GEMINI_API_KEY'): string {
    const k = this.deps.key(name);
    if (!k) throw new Failure('no-key', `No ${name === 'GROQ_API_KEY' ? 'Groq' : 'Gemini'} key in .env.`);
    return k;
  }
  private async groq(model: string, messages: object[]): Promise<string> {
    const key = this.need('GROQ_API_KEY');
    const r = await this.call(model, `${GROQ}/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages, temperature: 0.3, max_completion_tokens: 1800, reasoning_effort: 'low', response_format: { type: 'json_schema', json_schema: { name: 'coach', strict: true, schema: COACH_SCHEMA } } }),
    }, 40_000);
    const p = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1) }).safeParse(r);
    return p.success ? p.data.choices[0]?.message.content ?? '' : '';
  }
  private async gemini(parts: object[], responseSchema: object, timeoutMs: number): Promise<string> {
    const key = this.need('GEMINI_API_KEY');
    const r = await this.call(MODELS.film, `${GEMINI}/models/${MODELS.film}:generateContent`, {
      method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', responseSchema } }),
    }, timeoutMs);
    const p = z.object({ candidates: z.array(z.object({ content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })) }) })).min(1) }).safeParse(r);
    return p.success ? (p.data.candidates[0]?.content.parts ?? []).filter((x) => !x.thought).map((x) => x.text ?? '').join('') : '';
  }

  private async call(model: string, url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
    this.newDay();
    const wait = this.wait(model);
    if (wait > 0) throw new Failure('wait', `Free limit reached. Try again in ${wait} seconds.`, wait);
    const limit = DAILY[model];
    if (limit && (this.saved.used[model] ?? 0) >= limit) throw new Failure('wait', `All ${limit} free requests for today are used. They come back tomorrow.`, 3600);
    this.saved.used[model] = (this.saved.used[model] ?? 0) + 1;
    this.deps.save(this.saved);
    let r: Response;
    try { r = await this.deps.fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }); } catch { throw new Failure('offline', 'No answer from the AI. Check the internet connection.'); }
    const left = Number(r.headers.get('x-ratelimit-remaining-tokens') ?? NaN);
    if (Number.isFinite(left)) this.tokensLeft.set(model, left);
    if (r.status === 429) {
      const s = Math.min(3600, Math.max(5, Math.ceil(Number(r.headers.get('retry-after') ?? NaN) || 60)));
      this.waitUntil.set(model, this.deps.now() + s * 1000);
      throw new Failure('wait', `Free limit reached. Try again in ${s} seconds.`, s);
    }
    // Never pass on the provider's own text: it can quote the request, key included.
    if (r.status === 401 || r.status === 403) throw new Failure('rejected', 'The key in .env was refused. Make a new one.');
    if (!r.ok) throw new Failure('offline', `The AI service answered with an error (${r.status}).`);
    try { return await r.json(); } catch { throw new Failure('invalid', 'The AI answered with something unreadable.'); }
  }
  private wait(model: string): number { return Math.max(0, Math.ceil(((this.waitUntil.get(model) ?? 0) - this.deps.now()) / 1000)); }
  private newDay(): void {
    const day = new Date(this.deps.now()).toISOString().slice(0, 10);
    if (this.saved.day !== day) { this.saved.day = day; this.saved.used = {}; }
  }
  private async cached<T>(input: unknown, make: () => Promise<T>): Promise<T> {
    const id = createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 32);
    const hit = this.saved.cache[id];
    if (hit && this.deps.now() - hit.at < CACHE_MS) return hit.value as T;
    const value = await make();
    this.saved.cache[id] = { at: this.deps.now(), value };
    this.saved.cache = Object.fromEntries(Object.entries(this.saved.cache).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP));
    this.deps.save(this.saved);
    return value;
  }
}

export function checkClip(text: string, req: ClipRequest): ClipReply {
  let raw: unknown = null;
  try { raw = JSON.parse(text); } catch { /* rejected below */ }
  const p = z.object({ unclear: z.boolean(), moments: z.array(z.object({ atS: z.number(), mistake: z.string().min(1), better: z.string().min(1), area: z.string().nullish(), drillId: z.string().nullish() })) }).safeParse(raw);
  if (!p.success) throw new Failure('invalid', 'The review came back unreadable. Try again.');
  const ids = new Set(req.drills.map((d) => d.id));
  const area = z.enum(SKILL_AREAS).nullable().catch(null);
  const good = p.data.moments.filter((m) => m.atS >= 0 && m.atS <= req.lengthS && !PAD_TALK.test(m.mistake) && !PAD_TALK.test(m.better));
  return {
    unclear: p.data.unclear, dropped: p.data.moments.length - good.length,
    notes: good.slice(0, 5).map((m) => ({ atS: Math.round(m.atS * 10) / 10, mistake: m.mistake.slice(0, 300), better: m.better.slice(0, 300), drillId: m.drillId && ids.has(m.drillId) ? m.drillId : null, area: area.parse(m.area ?? null) })).sort((a, b) => a.atS - b.atS),
  };
}
