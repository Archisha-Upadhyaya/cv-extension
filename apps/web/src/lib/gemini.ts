import { GoogleGenerativeAI } from '@google/generative-ai';

export const geminiModel = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
type KeyState = { lastUsed: number; retryAfter: number };
const state = new Map<string, KeyState>();
let sequence = 0;

/** Least-recently-used selection and cooldown are local to this server process. */
export async function withGemini<T>(operation: (client: GoogleGenerativeAI) => Promise<T>): Promise<T> {
  const keys = [...new Set((process.env.GEMINI_API_KEY || '').split(',').map(key => key.trim()).filter(Boolean))];
  if (!keys.length) throw new Error('GEMINI_API_KEY is not configured');
  for (const key of state.keys()) if (!keys.includes(key)) state.delete(key);
  for (const key of keys) if (!state.has(key)) state.set(key, { lastUsed: 0, retryAfter: 0 });
  const attempted = new Set<string>();
  let lastError: unknown;
  while (true) {
    const now = Date.now();
    const key = keys.filter(k => !attempted.has(k) && state.get(k)!.retryAfter <= now)
      .sort((a, b) => state.get(a)!.lastUsed - state.get(b)!.lastUsed)[0];
    if (!key) {
      if (lastError) throw lastError;
      throw new Error('All Gemini keys are temporarily unavailable. Please try again later.');
    }
    attempted.add(key);
    const current = state.get(key)!;
    current.lastUsed = ++sequence;
    try { return await operation(new GoogleGenerativeAI(key)); }
    catch (error) {
      lastError = error;
      const status = typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : 0;
      const message = error instanceof Error ? error.message : '';
      if (status === 429) current.retryAfter = Date.now() + 60_000;
      else if (status === 503) current.retryAfter = Date.now() + 10_000;
      else if (status === 403 || (status === 400 && /API.key.not.valid|API_KEY_INVALID/i.test(message))) current.retryAfter = Date.now() + 60 * 60_000;
      else throw error;
    }
  }
}
