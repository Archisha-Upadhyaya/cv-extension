import assert from 'node:assert/strict';
import test from 'node:test';
import { accessOf, isAdmin, isApproved, today, tokensToday } from '../src/lib/access.ts';

const user = (email, access, confirmed = 'x') => ({ email, email_confirmed_at: confirmed, app_metadata: { access } });
test('only confirmed admins and approved accounts get in', () => {
  process.env.ADMIN_EMAILS = 'Me@x.co, other@x.co';
  assert.ok(isAdmin(user('me@X.co')) && isApproved(user('me@x.co', { status: 'blocked' })));
  assert.ok(!isAdmin({ email: 'me@x.co' })); // not confirmed
  assert.ok(!isApproved(user('a@x.co')) && !isApproved(user('a@x.co', { status: 'nonsense' })) && !isApproved(user('a@x.co', { status: 'blocked' })));
  assert.ok(isApproved(user('a@x.co', { status: 'approved' })) && !isAdmin(user('a@x.co', { status: 'approved' })));
  assert.ok(!isApproved({ ...user('a@x.co'), user_metadata: { access: { status: 'approved' } } })); // users can edit user_metadata
  process.env.ADMIN_EMAILS = '';
  assert.ok(!isAdmin(user('')) && !isApproved(user('me@x.co')));
});
test('limits fall back to the default and usage resets daily', () => {
  assert.equal(accessOf(user('a', { tokenLimit: 0 })).tokenLimit, 0);
  assert.equal(accessOf(user('a', { tokenLimit: -5 })).tokenLimit, 150000);
  assert.equal(tokensToday({ app_metadata: { usage: { date: today(), tokens: 9 } } }), 9);
  assert.equal(tokensToday({ app_metadata: { usage: { date: '2020-01-01', tokens: 9 } } }), 0);
});
