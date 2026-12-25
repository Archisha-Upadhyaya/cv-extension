import assert from 'node:assert/strict';
import test from 'node:test';
import { looksDirect, mentions, pickCandidates } from '../src/lib/ranking.ts';
import { htmlToText, selectRedditPosts } from '../src/lib/sources.ts';

const DAY = 86400, now = 1000 * DAY;
const row = (id, title, ageDays, selftext = 'details') => ({ id, title, selftext, permalink: `/r/x/comments/${id}/t/`, created_utc: now - ageDays * DAY, author: 'u' });

test('reddit posts: seekers, removed and old posts are dropped', () => {
  const { posts, notice } = selectRedditPosts([row('a', '[Hiring] Dev', 0.5), row('b', '[For Hire] Dev, looking for work', 0.5), row('c', '[Hiring] Gone', 0.5, '[removed]'), row('d', '[Hiring] Old', 5)], 'x', 3, now);
  assert.deepEqual(posts.map(p => p.id), ['a']);
  assert.equal(notice, undefined);
});
test('posts taken down are dropped even when the archive kept their text', () => {
  const rows = [{ ...row('a', '[Hiring] A', 0.5), removed_by_category: 'moderator' }, { ...row('b', '[Hiring] B', 0.5), _meta: { removal_type: 'moderator', was_deleted_later: true } }, row('c', '[Hiring] C', 0.5)];
  assert.deepEqual(selectRedditPosts(rows, 'x', 3, now).posts.map(p => p.id), ['c']);
});
test('a lagging archive is used with a notice, a dead one is skipped', () => {
  const late = selectRedditPosts([row('a', '[Hiring] Dev', 6), row('d', '[Hiring] Old', 12)], 'x', 3, now);
  assert.deepEqual(late.posts.map(p => p.id), ['a']);
  assert.match(late.notice, /6 days behind/);
  assert.equal(selectRedditPosts([row('a', '[Hiring] Dev', 30)], 'x', 3, now).posts.length, 0);
});
test('keywords match whole words', () => {
  assert.ok(!mentions('we use Google', 'go') && mentions('Go, Rust', 'go') && mentions('C++ dev', 'c++') && mentions('.NET shop', '.net'));
});
test('channels take turns and keywords are required', () => {
  const p = (id, channel, title) => ({ source: 'reddit', channel, id, url: id, title, body: '', author: '', createdAt: 0 });
  const posts = [p('1', 'a', 'react'), p('2', 'a', 'react node'), p('3', 'a', 'react'), p('4', 'b', 'react'), p('5', 'b', 'cook')];
  assert.deepEqual(pickCandidates(posts, ['react'], ['node'], 3).map(x => x.id), ['2', '4', '1']);
});
test('html becomes text with full links', () => {
  assert.equal(htmlToText('A &amp; B<p>Apply: <a href="https:&#x2F;&#x2F;x.co&#x2F;long" rel="nofollow">https:&#x2F;&#x2F;x.co...</a>'), 'A & B\nApply: https://x.co/long');
});

test('direct posts are recognised before the model reads them', () => {
  const p = (body, source = 'reddit') => looksDirect({ title: '', body, source });
  assert.ok(p('mail jo@x.co') && p('jo [at] x [dot] com', 'hackernews') && p('jo at x dot com') && p('DM me your portfolio'));
  assert.ok(!p('Apply at https://x.co/jobs') && !p('We work at acme.com', 'hackernews') && !p('dm me', 'hackernews'));
});
