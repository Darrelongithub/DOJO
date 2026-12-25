/**
 * Checked on 25 Dec 2026 against console.groq.com/docs/rate-limits, /docs/deprecations and ai.google.dev/gemini-api/docs/models.
 * DOJO.md names gemini-3.5-flash; Google has retired it, so this uses the current free Flash model.
 */
export const MODELS = { quick: 'openai/gpt-oss-20b', weekly: 'openai/gpt-oss-120b', voice: 'whisper-large-v3-turbo', film: 'gemini-3.8-flash' } as const;
/** Groq free plan, per model. Gemini shows its free limits only inside your own AI Studio, so DOJO counts but cannot show a maximum. */
export const DAILY: Record<string, number | null> = { [MODELS.quick]: 100, [MODELS.weekly]: 100, [MODELS.voice]: 100, [MODELS.film]: null };
