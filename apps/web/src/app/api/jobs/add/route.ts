import { createHash } from 'node:crypto';
import { loadResume } from '@/lib/applications';
import { analysisEntries, analysisPrompt, analysisSchema, httpUrl, parseAnalysis } from '@/lib/kit';
import { saveMatch } from '@/lib/matches';
import { requireUser } from '@/lib/session';
import { meteredJson } from '@/lib/usage';
import { createAdminClient } from '@/utils/supabase/server';

export const maxDuration = 60;

/** Adds a post that the user found themselves. They paste its text, so this works for any website. */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const input = await request.json().catch(() => ({})) as { url?: unknown; text?: unknown };
  const url = typeof input.url === 'string' ? httpUrl(input.url.trim()) : '';
  const text = typeof input.text === 'string' ? input.text.trim().slice(0, 12_000) : '';
  if (!url) return Response.json({ error: 'Enter the link of the post, starting with https://' }, { status: 400 });
  if (text.length < 40) return Response.json({ error: 'Paste the text of the post as well.' }, { status: 400 });
  try {
    const db = createAdminClient();
    const resume = await loadResume(db, user.id);
    if (!resume.text) return Response.json({ error: 'Upload and save your resume first' }, { status: 409 });
    const { hostname, pathname } = new URL(url);
    const reddit = /(^|\.)reddit\.com$/i.test(hostname);
    const id = createHash('sha256').update(`${user.id} ${url.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase()}`).digest('hex').slice(0, 32);
    const existing = await db.from('job_matches').select('id,job_postings!inner(source,source_id)').eq('user_id', user.id).eq('job_postings.source', 'added').eq('job_postings.source_id', id).maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    if (existing.data) return Response.json({ id: existing.data.id, existing: true });
    const post = {
      // A private copy: pasted text must never replace a post that other users see.
      source: 'added', id, url: `${url.split('#')[0]}#added-${id.slice(0, 8)}`,
      title: text.split('\n')[0].slice(0, 300), body: text, createdAt: Date.now() / 1000,
      author: reddit ? /(?:^|[\s(])\/?u\/([A-Za-z0-9_-]{3,20})/.exec(text)?.[1] ?? '' : '',
      channel: reddit ? /^\/(r\/[A-Za-z0-9_]+)/i.exec(pathname)?.[1] ?? 'Reddit' : hostname.replace(/^www\./, ''),
    };
    const about = { ...post, source: reddit ? 'reddit' : 'added' };
    const [entry] = analysisEntries(await meteredJson(user.id, [analysisPrompt([about], resume.text, '{}')], analysisSchema, 40_000), 1);
    if (!entry) throw new Error('The post could not be read. Try again.');
    // The user chose this post, so it is kept whatever the model thinks of it, and it is not news for the digest.
    return Response.json({ id: await saveMatch(db, user.id, post, parseAnalysis(entry, about), true) });
  } catch (error) {
    console.error('Adding a job failed', error instanceof Error ? error.message : error);
    return Response.json({ error: error instanceof Error ? error.message : 'The job could not be added' }, { status: 500 });
  }
}
