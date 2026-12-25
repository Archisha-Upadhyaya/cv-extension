import { GoogleGenerativeAI, type Part, type Schema } from '@google/generative-ai';

const listOf = (value: string | undefined) => [...new Set((value || '').split(',').map(v => v.trim()).filter(Boolean))];
/** Tried in order. The free tier allows few requests per day (20 when last checked), counted per key and per model. */
const models = () => [process.env.GEMINI_MODEL || 'gemini-3-flash-preview', ...listOf(process.env.GEMINI_FALLBACK_MODELS || 'gemini-3.5-flash-lite,gemini-3.1-flash-lite')];

type KeyState = { lastUsed: number; retryAfter: number };
const state = new Map<string, KeyState>();
let sequence = 0;

/**
 * Runs an operation with the least recently used key of the first model that has one available.
 * Usage order and cooldowns are local to this server process.
 */
export async function withGemini<T>(operation: (client: GoogleGenerativeAI, model: string) => Promise<T>): Promise<T> {
  const keys = listOf(process.env.GEMINI_API_KEY);
  if (!keys.length) throw new Error('GEMINI_API_KEY is not configured');
  let lastError: unknown;
  for (const model of new Set(models())) {
    const attempted = new Set<string>();
    while (true) {
      const stateOf = (key: string) => state.get(`${model}|${key}`) ?? { lastUsed: 0, retryAfter: 0 };
      const now = Date.now();
      const key = keys.filter(k => !attempted.has(k) && stateOf(k).retryAfter <= now).sort((a, b) => stateOf(a).lastUsed - stateOf(b).lastUsed)[0];
      if (!key) break;
      attempted.add(key);
      const current: KeyState = { lastUsed: ++sequence, retryAfter: 0 };
      state.set(`${model}|${key}`, current);
      try { return await operation(new GoogleGenerativeAI(key), model); }
      catch (error) {
        lastError = error;
        const { status, errorDetails } = (error ?? {}) as { status?: number; errorDetails?: unknown };
        const message = error instanceof Error ? error.message : '';
        if (status === 429) current.retryAfter = Date.now() + (/PerDay/i.test(JSON.stringify(errorDetails ?? '')) ? 60 * 60_000 : 60_000);
        else if (status === 503) current.retryAfter = Date.now() + 10_000;
        else if (status === 403 || (status === 400 && /API.key.not.valid|API_KEY_INVALID/i.test(message))) current.retryAfter = Date.now() + 60 * 60_000;
        else if (status === 404) break; // this model was retired; try the next one
        // Transient server errors: try the next key without a cooldown. Timeouts are not retried,
        // because repeating a slow call on every key would multiply the time spent.
        else if (status !== 500 && status !== 504) throw error;
      }
    }
  }
  const status = (lastError as { status?: number } | undefined)?.status;
  if (lastError && status !== 429) throw lastError;
  throw new Error('The Gemini quota is used up for now. Try again later, or add another key.');
}

/** One structured-output call. The caller must still validate the returned shape. */
export async function generateJson(parts: Array<string | Part>, schema: Schema, timeout = 30_000, onTokens?: (tokens: number) => void): Promise<Record<string, unknown>> {
  const generationConfig = { responseMimeType: 'application/json', responseSchema: schema, thinkingConfig: { thinkingLevel: 'low' } };
  const result = await withGemini((client, model) => client.getGenerativeModel({ model, generationConfig }, { timeout }).generateContent(parts))
    .catch(error => { throw error?.name === 'AbortError' || /aborted/i.test(error?.message || '') ? new Error('Gemini took too long to answer. Try again.') : error; });
  onTokens?.(result.response.usageMetadata?.totalTokenCount ?? 0);
  let value: unknown = JSON.parse(result.response.text());
  if (Array.isArray(value) && value.length === 1) value = value[0];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('The model returned an unexpected response');
  return value as Record<string, unknown>;
}
