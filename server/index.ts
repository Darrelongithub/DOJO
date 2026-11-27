/**
 * Local AI server. Phase 4 fills this in; phase 1 only needs it to answer /api/health so the web
 * dev server's proxy has something to talk to and the shell can say whether AI features are on.
 *
 * Keys are read here and nowhere else. The browser never sees them.
 */
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 8787);

const server = createServer((req, res) => {
  const url = req.url ?? '/';
  res.setHeader('content-type', 'application/json');
  if (url === '/api/health') {
    res.end(
      JSON.stringify({
        ok: true,
        groq: Boolean(process.env.GROQ_API_KEY),
        gemini: Boolean(process.env.GEMINI_API_KEY),
        phase: 1,
      }),
    );
    return;
  }
  res.statusCode = 404;
  res.end(JSON.stringify({ error: 'not found' }));
});

server.listen(PORT, '0.0.0.0', () => {
  console.warn(`DOJO server on http://0.0.0.0:${PORT} (groq=${Boolean(process.env.GROQ_API_KEY)}, gemini=${Boolean(process.env.GEMINI_API_KEY)})`);
});
