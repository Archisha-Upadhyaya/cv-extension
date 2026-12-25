import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDigest, digestClock, telegramChunks } from '../src/lib/digest.ts';

const kit = { v: 1, rev: 0, review: '', built: true, tldr: 'Build a <b>shop</b>', fit: 'You built one', fitScore: 80, gaps: [], redFlags: [], subject: '', message: '', resume: null, send: { state: 'none' }, apply: { method: 'email', email: 'a@b.co' },
  requirements: [{ type: 'video_intro', label: 'Video intro', detail: '', content: 'speech', needsUser: true, todo: true, done: false }] };
const job = { id: '1', title: 'Dev', company: 'Acme', url: 'https://example.com/p', status: 'new', analysis: null, kit, found: 'r/forhire, "[Hiring] Dev"', compose: 'https://mail.google.com/mail/?a=1&b=2' };

test('every job has its link, TL;DR and reason; model text is escaped', () => {
  const d = buildDigest([job], [], 'https://app.test', '2026-12-23');
  for (const part of ['Found in: r/forhire, "[Hiring] Dev"', 'https://example.com/p', 'TL;DR: Build a', 'Why it fits you: You built one', 'Required: Video intro (needs you)', 'https://app.test/dashboard/jobs?job=1']) assert.ok(d.text.includes(part), part);
  assert.ok(d.html.includes('&lt;b&gt;shop') && !d.html.includes('<b>shop'));
  assert.ok(d.html.includes('https://mail.google.com/mail/?a=1&amp;b=2'));
});
test('unfinished TODOs are sent even without new jobs, and stop when done', () => {
  assert.match(buildDigest([], [job], 'https://app.test', 'd').subject, /1 TODO/);
  assert.match(buildDigest([], [job], 'https://app.test', 'd').text, /TL;DR: Build a[\s\S]*Why it fits you: You built one/);
  const done = { ...job, kit: { ...kit, requirements: [{ ...kit.requirements[0], done: true }] } };
  assert.equal(buildDigest([], [done], 'https://app.test', 'd'), null);
});
test('digest clock handles zones, bad values and late times', () => {
  const now = new Date('2026-12-23T20:00:00Z'); // 01:30 on the 24th in India
  assert.deepEqual(digestClock('Asia/Kolkata', '08:00:00', now), { date: '2026-12-24', due: false, minutesUntil: 390 });
  assert.deepEqual(digestClock('nonsense', '01:00', now), { date: '2026-12-24', due: true, minutesUntil: 1410 });
  assert.equal(digestClock('UTC', '23:59', new Date('2026-12-23T22:17:00Z')).due, true);
});
test('telegram text is split below the limit without losing any', () => {
  const chunks = telegramChunks(['a'.repeat(60), 'b'.repeat(60), 'c'.repeat(250)].join('\n\n'), 100);
  assert.ok(chunks.every(c => c.length <= 100));
  assert.equal(chunks.join('').replace(/\s/g, '').length, 370);
});
