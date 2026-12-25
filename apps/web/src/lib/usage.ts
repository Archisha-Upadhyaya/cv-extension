import type { Part, Schema } from '@google/generative-ai';
import { accessOf, isAdmin, today, tokensToday } from '@/lib/access';
import { generateJson } from '@/lib/gemini';
import { createAdminClient } from '@/utils/supabase/server';

export class TokenLimitError extends Error {}

const reserved = new Map<string, number>(); // tokens of calls in flight, per user
const queues = new Map<string, Promise<unknown>>();

/** Runs one task at a time per user, so that parallel calls cannot overwrite each other's count. */
function inTurn<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(userId) ?? Promise.resolve()).then(task, task);
  queues.set(userId, run.catch(() => undefined));
  return run;
}

async function loadLogin(userId: string) {
  const db = createAdminClient();
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error) throw new Error(error.message);
  return { db, user: data.user };
}

/** Rough size of a call: four characters per token, a flat amount per file, and room for the answer. */
const estimate = (parts: Array<string | Part>) => parts.reduce((sum, part) => {
  const text = typeof part === 'string' ? part : part.text;
  return sum + (text === undefined ? 5000 : Math.ceil(text.length / 4));
}, 2500);

/** A Gemini call charged to one user. It is refused when it, together with calls in flight, would pass their daily limit. */
export async function meteredJson(userId: string, parts: Array<string | Part>, schema: Schema, timeout?: number): Promise<Record<string, unknown>> {
  const size = estimate(parts);
  await inTurn(userId, async () => {
    const { user } = await loadLogin(userId);
    const limit = isAdmin(user) ? Infinity : accessOf(user).tokenLimit!;
    if (tokensToday(user) + (reserved.get(userId) ?? 0) + size > limit) throw new TokenLimitError(`You have reached your daily limit of ${limit.toLocaleString('en')} AI tokens. It resets at midnight UTC.`);
    reserved.set(userId, (reserved.get(userId) ?? 0) + size);
  });
  let used = 0;
  try { return await generateJson(parts, schema, timeout, tokens => { used = tokens; }); }
  finally {
    await inTurn(userId, async () => {
      reserved.set(userId, Math.max(0, (reserved.get(userId) ?? 0) - size));
      if (!used) return;
      const { db, user } = await loadLogin(userId);
      const { error } = await db.auth.admin.updateUserById(userId, { app_metadata: { usage: { date: today(), tokens: tokensToday(user) + used } } });
      if (error) throw new Error(error.message);
    }).catch(e => console.error('Token use was not recorded', userId, e instanceof Error ? e.message : e));
  }
}
