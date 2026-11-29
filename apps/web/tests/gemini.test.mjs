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
