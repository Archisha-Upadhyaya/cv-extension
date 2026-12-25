import assert from 'node:assert/strict';
import test from 'node:test';
import { withGemini } from '../src/lib/gemini.ts';

test('uses the least recently used available key and skips rate limited keys', async () => {
  process.env.GEMINI_API_KEY = 'key-a,key-b,key-c';
  const chosen = [];
  const use = async client => { chosen.push(client.apiKey); return client.apiKey; };
  await withGemini(use); await withGemini(use); await withGemini(use);
  assert.deepEqual(chosen, ['key-a', 'key-b', 'key-c']);
  const attempts = [];
  await withGemini(async client => { attempts.push(client.apiKey); if (client.apiKey === 'key-a') throw Object.assign(new Error('limited'), { status: 429 }); return 'ok'; });
  assert.deepEqual(attempts, ['key-a', 'key-b']);
  assert.equal(await withGemini(use), 'key-c');
  assert.equal(await withGemini(use), 'key-b');
});

test('does not retry errors unrelated to key availability', async () => {
  process.env.GEMINI_API_KEY = 'only-key,other-key';
  let calls = 0;
  await assert.rejects(withGemini(async () => { calls++; throw Object.assign(new Error('bad request'), { status: 400 }); }), /bad request/);
  assert.equal(calls, 1);
});

test('moves to the next model when the daily quota of the first is gone', async () => {
  process.env.GEMINI_API_KEY = 'day-a,day-b'; process.env.GEMINI_MODEL = 'main'; process.env.GEMINI_FALLBACK_MODELS = 'spare';
  const tried = [];
  const run = () => withGemini(async (client, model) => {
    tried.push(`${model}:${client.apiKey}`);
    if (model === 'main') throw Object.assign(new Error('quota'), { status: 429, errorDetails: [{ violations: [{ quotaId: 'RequestsPerDay' }] }] });
    return model;
  });
  assert.equal(await run(), 'spare');
  assert.equal(await run(), 'spare');
  assert.deepEqual(tried, ['main:day-a', 'main:day-b', 'spare:day-a', 'spare:day-b']);
  await assert.rejects(withGemini(async () => { throw Object.assign(new Error('x'), { status: 429 }); }), /quota is used up/);
});
