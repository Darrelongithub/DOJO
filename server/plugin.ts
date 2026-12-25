import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { loadEnv } from 'vite';
import type { Connect, Plugin } from 'vite';
import { Ai, Failure } from './ai';

const MAX_BODY = 30_000_000;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Only this page, on this machine. Stops other websites from spending your free requests through your browser. */
export function allowed(req: Pick<IncomingMessage, 'headers'>): boolean {
  const { host, origin } = req.headers;
  if (!host || !LOCAL.test(host)) return false;
  if (req.headers['sec-fetch-site'] !== undefined && req.headers['sec-fetch-site'] !== 'same-origin') return false;
  return origin === undefined || origin === `http://${host}`;
}
function body(req: IncomingMessage): Promise<Buffer> {
  return new Promise((ok, no) => {
    const parts: Buffer[] = []; let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size > MAX_BODY) { no(new Failure('bad-request', 'Too big.')); req.destroy(); } else parts.push(c); });
    req.on('end', () => { ok(Buffer.concat(parts)); }); req.on('error', no);
  });
}

export function handler(ai: Ai): Connect.NextHandleFunction {
  return (req: IncomingMessage, res: ServerResponse, next) => {
    const path = (req.url ?? '').split('?')[0];
    if (!path?.startsWith('/api/')) { next(); return; }
    const send = (code: number, data: unknown): void => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(data)); };
    if (!allowed(req)) { send(403, { error: 'rejected', message: 'DOJO only answers its own page.' }); return; }
    const json = async (): Promise<unknown> => { try { return JSON.parse((await body(req)).toString('utf8')); } catch (e) { throw e instanceof Failure ? e : new Failure('bad-request', 'Not JSON.'); } };
    const work = async (): Promise<unknown> => {
      if (path === '/api/status' && req.method === 'GET') return ai.status();
      if (req.method !== 'POST') throw new Failure('bad-request', 'Unknown request.');
      switch (path) {
        case '/api/coach': return ai.coach(await json());
        case '/api/voice': return ai.voice(await body(req), req.headers['content-type'] ?? '');
        case '/api/clip': return ai.clip(await json());
        case '/api/stats': return ai.stats(await json());
        default: throw new Failure('bad-request', 'Unknown request.');
      }
    };
    work().then((v) => { send(200, v); }, (e: unknown) => {
      if (e instanceof Failure) send(e.why === 'wait' ? 429 : e.why === 'bad-request' ? 400 : 503, { error: e.why, message: e.message, ...(e.waitS === undefined ? {} : { waitS: e.waitS }) });
      else { console.error('AI server error:', e instanceof Error ? e.name : 'unknown'); send(500, { error: 'offline', message: 'The local server had a problem.' }); }
    });
  };
}

export function aiServer(root = process.cwd()): Plugin {
  const file = resolve(root, '.dojo-ai.json');
  // Read on every use, so a key added to .env works without a restart. Nothing here is ever sent to the browser.
  const key = (name: string): string => (process.env[name] ?? loadEnv('', root, 'G')[name] ?? '').trim();
  const make = (): Connect.NextHandleFunction => handler(new Ai({
    key, fetch, now: Date.now,
    load: () => { try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as unknown : null; } catch { return null; } },
    save: (d) => { try { writeFileSync(file, JSON.stringify(d)); } catch { /* read-only folder: count in memory */ } },
  }));
  return { name: 'dojo-ai', configureServer: (s) => { s.middlewares.use(make()); }, configurePreviewServer: (s) => { s.middlewares.use(make()); } };
}
