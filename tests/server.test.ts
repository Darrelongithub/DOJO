import { describe, expect, it, vi } from 'vitest';
import { Ai, Failure, fillNumbers, PAD_TALK } from '../server/ai';
import type { AiDeps } from '../server/ai';
import { MODELS } from '../server/models';
import { allowed, handler } from '../server/plugin';
import type { AiRequest } from '../src/contracts/ai';
import { composeDrill } from '../src/coach/compose';
import { DrillRun } from '../src/coach/drill-run';
import { drillById } from '../src/config/drills';
import { cleanTuning } from '../src/sim/tuning';

const req: AiRequest = { v: 1, job: 'debrief', question: null, stats: { 'defending.level': 2.4, 'def-tackle.rate': 40 }, profile: '', drillIds: ['def-tackle', 'pass-rondo'] };
const answer = (over: object = {}): object => ({ notEnoughData: false, message: 'Your tackling is at {def-tackle.rate}%.', priorities: [{ claim: 'You dive in: {def-tackle.rate}% won.', statKeys: ['def-tackle.rate'], drillId: 'def-tackle', newDrill: null }], ...over });
const groq = (content: unknown, init: ResponseInit = {}): Response => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200, headers: { 'x-ratelimit-remaining-tokens': '7000' }, ...init });
const gemini = (value: unknown): Response => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: JSON.stringify(value) }] } }] }));
// Obviously fake, and only ever handed to the mock below.
const KEYS = { GROQ_API_KEY: 'test-groq', GEMINI_API_KEY: 'test-gemini' };

function rig(replies: (Response | Error)[], keys: Partial<typeof KEYS> = KEYS) {
  let now = 1_800_000_000_000; let saved: unknown = null;
  const calls: { url: string; init: RequestInit }[] = [];
  const deps: AiDeps = {
    key: (n) => keys[n] ?? '', now: () => now, load: () => saved, save: (d) => { saved = JSON.parse(JSON.stringify(d)); },
    fetch: vi.fn((url: string, init: RequestInit) => { calls.push({ url, init }); const r = replies.shift(); return r instanceof Error || !r ? Promise.reject(r ?? new Error('no reply left')) : Promise.resolve(r); }) as unknown as typeof fetch,
  };
  return { ai: new Ai(deps), deps, calls, tick: (ms: number) => { now += ms; }, saved: () => saved };
}
const why = async (p: Promise<unknown>): Promise<string> => { try { await p; return 'ok'; } catch (e) { return e instanceof Failure ? e.why : String(e); } };

describe('coach answers', () => {
  it('gets its numbers from the log, not from the model', async () => {
    const { ai, calls } = rig([groq(answer())]);
    const r = await ai.coach(req);
    expect(r.message).toBe('Your tackling is at 40%.');
    expect(r.priorities[0]?.evidence[0]).toEqual({ type: 'stat', key: 'def-tackle.rate', value: 40 });
    const sent = JSON.parse(calls[0]?.init.body as string) as { model: string; response_format: { json_schema: { strict: boolean } } };
    expect(sent.model).toBe(MODELS.quick); expect(sent.response_format.json_schema.strict).toBe(true);
  });
  it('rejects invented numbers, keys and drills, retries once, then gives up', async () => {
    const bad = [answer({ message: 'You lose 73% of tackles.' }), answer({ message: 'See {made.up}.' }), answer({ priorities: [{ claim: 'x', statKeys: ['nope'], drillId: null, newDrill: null }] }), answer({ priorities: [{ claim: 'x', statKeys: ['defending.level'], drillId: 'ghost-drill', newDrill: null }] }), answer({ priorities: [{ claim: 'x', statKeys: [], drillId: null, newDrill: null }] })];
    for (const b of bad) { const { ai } = rig([groq(b), groq(answer())]); expect((await ai.coach(req)).message).toContain('40%'); }
    const { ai, calls } = rig([groq(bad[0]), groq('not even an object')]);
    expect(await why(ai.coach(req))).toBe('invalid'); expect(calls).toHaveLength(2);
  });
  it('lets football names with digits through', () => {
    expect(fillNumbers('Hold L2 in a 1v1 against a 4-4-2.', {})).toBe('Hold L2 in a 1v1 against a 4-4-2.');
    expect(fillNumbers('Do it 5 times', {})).toBeNull(); expect(fillNumbers('{constructor}', {})).toBeNull();
  });
  it('uses the big model only for the weekly plan', async () => { const { ai, calls } = rig([groq(answer())]); await ai.coach({ ...req, job: 'weekly-plan' }); expect(calls[0]?.init.body).toContain(MODELS.weekly); });
  it('turns a suggested change into a playable drill and drops nonsense', () => {
    const d = composeDrill({ basedOn: 'fin-box', title: 'Crowded box', reps: 400, timeLimitS: 0.01, extraDefenders: [{ x: 44, y: 5 }, { x: 35, y: 4 }, { x: 900, y: 0 }] }, drillById);
    if (!d) throw new Error('should build');
    expect(d.reps).toBe(15); expect(d.timeLimitS).toBeGreaterThanOrEqual(3); expect(d.scenario.players).toHaveLength((drillById.get('fin-box')?.scenario.players.length ?? 0) + 2);
    let n = 0; const run = new DrillRun(d, { level: 2, tuning: cleanTuning({}) }, { record: () => undefined, id: () => String(++n), wallClock: () => 1 });
    for (let i = 0; i < 9000 && run.state.kind !== 'finished'; i++) run.step({ x: 0, y: 0 }, false);
    expect(run.state.kind).toBe('finished');
    expect(composeDrill({ basedOn: 'nope', title: '', reps: 5, timeLimitS: 5, extraDefenders: [] }, drillById)).toBeNull();
  });
});

describe('free limits', () => {
  it('caches the same question for a day', async () => { const { ai, calls, tick } = rig([groq(answer()), groq(answer())]); await ai.coach(req); await ai.coach(req); expect(calls).toHaveLength(1); tick(90_000_000); await ai.coach(req); expect(calls).toHaveLength(2); });
  it('waits as long as a 429 says before asking again', async () => {
    const { ai, calls, tick } = rig([new Response('{}', { status: 429, headers: { 'retry-after': '30' } }), groq(answer())]);
    expect(await why(ai.coach(req))).toBe('wait'); expect(await why(ai.coach(req))).toBe('wait'); expect(calls).toHaveLength(1);
    expect(ai.status().usage.find((u) => u.model === MODELS.quick)?.waitS).toBe(30);
    tick(31_000); expect(await why(ai.coach(req))).toBe('ok');
  });
  it('counts use across restarts, stops at the daily limit and starts again tomorrow', async () => {
    const r = rig(Array.from({ length: 101 }, () => groq(answer())));
    for (let i = 0; i < 100; i++) await r.ai.coach({ ...req, question: `q${i}` });
    const again = new Ai(r.deps);
    expect(again.status().usage[0]).toMatchObject({ used: 100, limit: 100 });
    expect(await why(again.coach({ ...req, question: 'more' }))).toBe('wait'); expect(r.calls).toHaveLength(100);
    r.tick(86_400_000); expect(await why(again.coach({ ...req, question: 'more' }))).toBe('ok');
  });
});

describe('when things go wrong', () => {
  it('works without keys, offline, and on nonsense', async () => {
    expect(await why(rig([], {}).ai.coach(req))).toBe('no-key'); expect(rig([], {}).ai.status()).toMatchObject({ groq: false, gemini: false });
    expect(await why(rig([new Error('offline')]).ai.coach(req))).toBe('offline');
    expect(await why(rig([new Response('<html>', { status: 502 })]).ai.coach(req))).toBe('offline');
    expect(await why(rig([new Response('<html>')]).ai.coach(req))).toBe('invalid');
    expect(await why(rig([]).ai.coach({ v: 1 }))).toBe('bad-request');
  });
  it('never repeats a key or the provider’s own error text', async () => {
    const { ai, saved } = rig([new Response('{"error":"bad key test-groq"}', { status: 401 })]);
    try { await ai.coach(req); } catch (e) { expect(String(e)).not.toContain('test-groq'); }
    expect(JSON.stringify(saved())).not.toContain('test-groq'); expect(JSON.stringify(ai.status())).not.toContain('test-');
  });
});

describe('film', () => {
  const clip = { lengthS: 10, fps: 5, focus: '', drills: [{ id: 'def-tackle', title: 'Win it' }], frames: [{ atS: 0, jpeg: 'AAAA' }, { atS: 0.2, jpeg: 'AAAA' }] };
  it('keeps timestamped notes and throws out claims about buttons or outside the clip', async () => {
    const { ai, calls } = rig([gemini({ unclear: false, moments: [
      { atS: 4.24, mistake: 'The centre back left the line.', better: 'Hold the line.', area: 'defending', drillId: 'def-tackle' },
      { atS: 99, mistake: 'Late', better: 'Early' }, { atS: 3, mistake: 'You pressed circle too early.', better: 'Wait.' }, { atS: 2, mistake: 'Lost it', better: 'Pass', area: 'cooking', drillId: 'made-up' }] })]);
    const r = await ai.clip(clip);
    expect(r.dropped).toBe(2); expect(r.notes.map((n) => [n.atS, n.drillId, n.area])).toEqual([[2, null, null], [4.2, 'def-tackle', 'defending']]);
    expect(calls[0]?.url).toContain(MODELS.film); expect(calls[0]?.url).not.toContain('test-gemini');
  });
  it('knows pad talk from football talk', () => {
    for (const t of ['held L2 too long', 'moved the right stick', 'pressed the button']) expect(PAD_TALK.test(t), t).toBe(true);
    for (const t of ['pressed high up the pitch', 'the cross was late', 'stick to your man', 'he was under pressure']) expect(PAD_TALK.test(t), t).toBe(false);
  });
  it('reads a stats screen and leaves unclear numbers empty', async () => { const { ai } = rig([gemini({ us: 2, them: 1, shots: null, possession: 480, tackles: 7 })]); expect(await ai.stats({ mime: 'image/png', data: 'AAAA' })).toEqual({ us: 2, them: 1, shots: null, possession: null, tackles: 7 }); });
  it('sends a recording and returns the words', async () => {
    const { ai, calls } = rig([new Response(JSON.stringify({ text: ' why do I lose ' }))]);
    expect(await ai.voice(new Uint8Array(500), 'audio/webm;codecs=opus')).toEqual({ text: 'why do I lose' }); expect((calls[0]?.init.body as FormData).get('model')).toBe(MODELS.voice);
    expect(await why(ai.voice(new Uint8Array(500), 'text/html'))).toBe('bad-request');
  });
});

describe('who may ask', () => {
  it('only this page on this machine', () => {
    expect(allowed({ headers: { host: 'localhost:5173', origin: 'http://localhost:5173' } })).toBe(true); expect(allowed({ headers: { host: '127.0.0.1:5173' } })).toBe(true);
    expect(allowed({ headers: { host: 'localhost:5173', origin: 'https://evil.example' } })).toBe(false); expect(allowed({ headers: { host: 'evil.example' } })).toBe(false);
    expect(allowed({ headers: { host: 'localhost:5173', 'sec-fetch-site': 'cross-site' } })).toBe(false);
  });
  it('answers status over HTTP and passes everything else on', async () => {
    const run = (url: string, host = 'localhost:1'): Promise<{ code: number; text: string }> => new Promise((ok) => {
      const res = { statusCode: 0, setHeader: () => undefined, end: (text: string) => { ok({ code: res.statusCode, text }); } };
      handler(rig([]).ai)({ url, method: 'GET', headers: { host } } as never, res as never, () => { ok({ code: 0, text: 'next' }); });
    });
    expect((await run('/api/status')).code).toBe(200); expect((await run('/api/status', 'x.y')).code).toBe(403); expect((await run('/')).text).toBe('next'); expect((await run('/api/coach')).code).toBe(400);
  });
});
