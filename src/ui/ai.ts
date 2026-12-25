import { aiReplySchema } from '../contracts/ai';
import type { AiReply, AiRequest } from '../contracts/ai';
import { clipReplySchema, failureSchema, statsReplySchema, statusSchema } from '../contracts/api';
import type { AiFailure, AiStatus, ClipReply, ClipRequest, StatsReply } from '../contracts/api';
import { z } from 'zod';

export type Result<T> = { ok: true; value: T } | { ok: false; error: AiFailure };
const DOWN: AiFailure = { error: 'offline', message: 'The AI part is not running. Everything else works.' };

async function ask<T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<Result<T>> {
  try {
    const r = await fetch(`/api/${path}`, init);
    const raw: unknown = await r.json();
    if (!r.ok) { const f = failureSchema.safeParse(raw); return { ok: false, error: f.success ? f.data : DOWN }; }
    const p = schema.safeParse(raw);
    return p.success ? { ok: true, value: p.data } : { ok: false, error: DOWN };
  } catch { return { ok: false, error: DOWN }; }
}
const voiceSchema = z.object({ text: z.string() });
const post = (data: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });

/** Talks to the local server only. No key ever gets this far. */
export const ai = {
  status: (): Promise<Result<AiStatus>> => ask('status', statusSchema),
  coach: (r: AiRequest): Promise<Result<AiReply>> => ask('coach', aiReplySchema, post(r)),
  voice: (b: Blob): Promise<Result<{ text: string }>> => ask('voice', voiceSchema, { method: 'POST', headers: { 'content-type': b.type || 'audio/webm' }, body: b }),
  clip: (r: ClipRequest): Promise<Result<ClipReply>> => ask('clip', clipReplySchema, post(r)),
  stats: (mime: string, data: string): Promise<Result<StatsReply>> => ask('stats', statsReplySchema, post({ mime, data })),
};

export async function base64(b: Blob): Promise<string> {
  const url = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => { ok(r.result as string); }; r.onerror = () => { no(new Error('unreadable')); }; r.readAsDataURL(b); });
  return url.slice(url.indexOf(',') + 1);
}
