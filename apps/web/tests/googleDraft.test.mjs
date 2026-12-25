import assert from 'node:assert/strict';
import test from 'node:test';
import { createDraft, makeState, readState } from '../src/lib/googleDraft.ts';

process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'; process.env.GOOGLE_CLIENT_ID = 'id'; process.env.GOOGLE_CLIENT_SECRET = 's';
const draft = { to: 'jobs@x.co', subject: 'React dev', text: 'Hi team,', filename: 'Jane.pdf', pdf: new Uint8Array([37, 80, 68, 70]) };
const fakeGoogle = (email, calls) => async (url, init) => {
  calls.push([url, init]);
  return Response.json(url.includes('token') ? { access_token: 't' } : url.includes('profile') ? { emailAddress: email } : { id: 'd1', message: { id: 'm1' } });
};

test('state only works for the same user, unchanged and in time', () => {
  const state = makeState('u1', 'm1', 1000);
  assert.equal(readState(state, 'u1', 2000), 'm1');
  assert.equal(readState(state, 'u2', 2000), null);
  assert.equal(readState(state.replace('m1', 'm2'), 'u1', 2000), null);
  assert.equal(readState(state, 'u1', 1000 + 11 * 60_000), null);
  assert.equal(readState('', 'u1'), null);
});
test('the draft has the text and the resume attached, and is never sent', async () => {
  const calls = [];
  globalThis.fetch = fakeGoogle('me@gmail.com', calls);
  assert.equal(await createDraft('http://localhost:3001', 'code', 'me@gmail.com', draft), 'https://mail.google.com/mail/?authuser=me%40gmail.com#drafts?compose=m1');
  const mime = Buffer.from(JSON.parse(calls.at(-1)[1].body).message.raw, 'base64url').toString();
  assert.match(mime, /To: jobs@x\.co/); assert.match(mime, /Subject: React dev/); assert.match(mime, /filename=Jane\.pdf/); assert.match(mime, /JVBERg==/);
  assert.ok(!calls.some(([url]) => /send/.test(url)));
});
test('a draft is not created in a different account', async () => {
  const calls = [];
  globalThis.fetch = fakeGoogle('throwaway@gmail.com', calls);
  await assert.rejects(createDraft('http://localhost:3001', 'code', 'me@gmail.com', draft), /Choose me@gmail\.com/);
  assert.equal(calls.length, 2);
});
