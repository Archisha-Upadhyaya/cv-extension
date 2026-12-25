import assert from 'node:assert/strict';
import test from 'node:test';
import { applicationEmailBlocker, emailTransport } from '../src/lib/email.ts';

const set = (values) => {
  for (const k of ['GMAIL_USER', 'GMAIL_APP_PASSWORD', 'SMTP_URL', 'RESEND_API_KEY', 'APPLICATION_SENDERS']) delete process.env[k];
  Object.assign(process.env, values);
};
const throwaway = { GMAIL_USER: 'throwaway@gmail.com', GMAIL_APP_PASSWORD: 'x' };

test('the server never applies from an account that is not the login', () => {
  set(throwaway);
  assert.equal(emailTransport().from, 'throwaway@gmail.com');
  assert.match(applicationEmailBlocker('official@gmail.com'), /throwaway@gmail\.com, which is not your login/);
  assert.equal(applicationEmailBlocker('throwaway@gmail.com'), null);
});
