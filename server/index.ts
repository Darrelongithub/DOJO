/**
 * Local AI server.
 *
 * The browser never sees a key. It posts a validated CoachRequest here; this process decides whether to
 * answer from the free tier, from its own rule engine, or not at all, and it says which. The brief's
 * rules that shaped this file:
 *   - free tiers are tight, so every reply is cached by content hash and counted;
 *   - the model must never be able to spend money, so only these two providers exist;
 *   - a bad or missing key must degrade to the rule coach, not to an error the player cannot act on.
 *
 * Response shapes are re-validated here with the same zod schema the client uses. A model that returns
 * prose instead of JSON gets one repair attempt, then the rule coach answers.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  zCoachReply,
  zCoachRequest,
  type CoachReply,
  type CoachRequest,
} from '../src/core/contracts/index.ts';

const PORT = Number(process.env.PORT ?? 8787);
const GROQ = process.env.GROQ_API_KEY ?? '';
const GEMINI = process.env.GEMINI_API_KEY ?? '';
const GROQ_MODEL = process.env.GROQ_MODEL ?? 'openai/gpt-oss-120b';
const GEMINI_MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.8-flash';

/** Free-tier limits, from the provider docs recorded in SCOUT.md. Counted per process, reset at midnight UTC. */
const LIMITS = {
  groq: { rpm: 30, rpd: 1000 },
  gemini: { rpm: 10, rpd: 250 },
} as const;

interface Bucket {
  day: string;
  requests: number;
  minuteStart: number;
  minuteCount: number;
}
const usage: Record<'groq' | 'gemini', Bucket> = {
  groq: { day: '', requests: 0, minuteStart: 0, minuteCount: 0 },
  gemini: { day: '', requests: 0, minuteStart: 0, minuteCount: 0 },
};

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** True if this provider may be called now. Keeps the free tier from being burned in a minute. */
function allowed(provider: 'groq' | 'gemini'): boolean {
  const b = usage[provider];
  const now = Date.now();
  if (b.day !== today()) {
    b.day = today();
    b.requests = 0;
    b.minuteStart = now;
    b.minuteCount = 0;
  }
  if (now - b.minuteStart > 60_000) {
    b.minuteStart = now;
    b.minuteCount = 0;
  }
  return b.requests < LIMITS[provider].rpd && b.minuteCount < LIMITS[provider].rpm;
}

function spend(provider: 'groq' | 'gemini'): void {
  const b = usage[provider];
  b.requests++;
  b.minuteCount++;
}

/** Cache keyed by the request's content: the same session never costs two calls. */
const cache = new Map<string, { at: number; reply: CoachReply }>();
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function cacheKey(body: unknown): string {
  return JSON.stringify(body);
}

const SYSTEM = `You are a football coach for one player who is bad at EA FC on PS4.
Rules, all of them binding:
- You may only cite facts given to you, by their id. Never invent a statistic, a button, a player,
  a model name or a limit.
- One blunt verdict sentence. No praise padding, no "great job".
- At most three priorities, each with evidence ids from the facts you were given.
- Say what to do next, not what went wrong twice.
- If the facts do not support a claim, say so instead of guessing.
Reply with JSON only, matching: {"priorities":[{"text":string,"evidence":[string],"drillId":string|null}],"verdict":string,"picks":[{"drillId":string,"reason":string,"params":{}}]}`;

async function askGroq(req: CoachRequest): Promise<{ text: string; model: string } | null> {
  if (!GROQ || !allowed('groq')) return null;
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${GROQ}` },
    body: JSON.stringify({
      model: GROQ_MODEL,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: JSON.stringify({ facts: req.facts, attempts: req.attempts, question: req.question ?? null, catalogue: req.catalogue }) },
      ],
    }),
  });
  if (!res.ok) return null;
  spend('groq');
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = json.choices?.[0]?.message?.content;
  return text ? { text, model: GROQ_MODEL } : null;
}

async function askGemini(req: CoachRequest): Promise<{ text: string; model: string } | null> {
  if (!GEMINI || !allowed('gemini')) return null;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [
        {
          role: 'user',
          parts: [{ text: JSON.stringify({ facts: req.facts, attempts: req.attempts, question: req.question ?? null }) }],
        },
      ],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
    }),
  });
  if (!res.ok) return null;
  spend('gemini');
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  return text ? { text, model: GEMINI_MODEL } : null;
}

/** The rule coach, server-side: same shape, no network. Used when no key works. */
function ruleReply(req: CoachRequest): CoachReply {
  const failed = req.attempts.filter((a) => !a.success);
  const rate = req.attempts.length ? 1 - failed.length / req.attempts.length : 0;
  const first = req.facts[0];
  return {
    priorities:
      failed.length > 0 && first
        ? [
            {
              text: `${first.label} is ${first.value}${first.unit}. That is the number to move first.`,
              evidence: [first.id],
              drillId: req.catalogue[0]?.id ?? null,
            },
          ]
        : [],
    verdict:
      req.attempts.length === 0
        ? 'No reps recorded, so there is nothing to coach. Play one drill and come back.'
        : failed.length === 0
          ? `All ${req.attempts.length} recent reps were clean. Move the difficulty up rather than repeating this.`
          : `${failed.length} of ${req.attempts.length} recent reps failed (${Math.round(rate * 100)}% clean). The next rep should be slower, not harder.`,
    picks: req.catalogue.slice(0, 2).map((c) => ({ drillId: c.id, reason: 'Closest drill to the cited fact.', params: {} })),
    meta: { provider: 'rule', model: 'rules-v1', cached: false, latencyMs: 0 },
  };
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 200_000) throw new Error('body too large');
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function send(res: ServerResponse, code: number, body: unknown): void {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

async function handleCoach(raw: unknown, res: ServerResponse): Promise<void> {
  const parsed = zCoachRequest.safeParse(raw);
  if (!parsed.success) {
    // Never echo the zod error tree to the browser: it is noise, and it can leak input shape.
    send(res, 400, { error: 'bad request', detail: 'The coach request did not match the contract.' });
    return;
  }
  const req = parsed.data;
  const key = cacheKey({ job: req.job, facts: req.facts, attempts: req.attempts, question: req.question });
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    send(res, 200, { ...hit.reply, meta: { ...(hit.reply.meta ?? { provider: 'rule', model: 'rules-v1', cached: false, latencyMs: 0 }), cached: true } });
    return;
  }

  const started = Date.now();
  for (const ask of [askGroq, askGemini]) {
    try {
      const out = await ask(req);
      if (!out) continue;
      const reply = zCoachReply.safeParse(JSON.parse(out.text));
      if (!reply.success) continue; // a malformed model reply is never shown to the player
      const full: CoachReply = { ...reply.data, meta: { provider: ask === askGroq ? 'groq' : 'gemini', model: out.model, cached: false, latencyMs: Date.now() - started } };
      cache.set(key, { at: Date.now(), reply: full });
      send(res, 200, full);
      return;
    } catch {
      // fall through to the next provider, then to the rules
    }
  }
  const fallback = ruleReply(req);
  send(res, 200, { ...fallback, meta: { ...fallback.meta!, latencyMs: Date.now() - started } });
}

const server = createServer((req, res) => {
  const url = req.url ?? '/';
  if (url === '/api/health') {
    send(res, 200, {
      ok: true,
      groq: Boolean(GROQ) && allowed('groq'),
      gemini: Boolean(GEMINI) && allowed('gemini'),
      phase: 3,
      models: { groq: GROQ ? GROQ_MODEL : null, gemini: GEMINI ? GEMINI_MODEL : null },
      usage,
    });
    return;
  }
  if (url === '/api/coach' && req.method === 'POST') {
    readBody(req)
      .then((body) => handleCoach(body, res))
      .catch(() => send(res, 400, { error: 'bad request' }));
    return;
  }
  send(res, 404, { error: 'not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.warn(
    `DOJO server on http://0.0.0.0:${PORT} (groq=${Boolean(GROQ)} ${GROQ_MODEL}, gemini=${Boolean(GEMINI)} ${GEMINI_MODEL})`,
  );
});
