import { createHash } from 'node:crypto';
import { analysisEntries, analysisPrompt, analysisSchema, isDirect, jobQuota, parseAnalysis } from '@/lib/kit';
import { loadResume } from '@/lib/applications';
import { meteredJson } from '@/lib/usage';
import { runPool } from '@/lib/pool';
import { fetchHackerNews, fetchReddit, type SourcePost, type SourceResult } from '@/lib/sources';
import { looksDirect, pickCandidates } from '@/lib/ranking';
import { createAdminClient } from '@/utils/supabase/server';

type Preferences = { search_keywords: string[] | null; target_locations: string[] | null; posted_within_days: number; remote_preference: string; employment_types: string[] | null; subreddits: string[] | null };
export type DiscoveryResult = { fetched: number; candidates: number; processed: number; direct: number; website: number; failed: number; notices: string[] };

/** How many new jobs to look for: some of each kind, and at least `total` altogether. */
export type Need = { direct: number; website: number; total: number };

const MAX_POSTS = 40; // read per run
const BATCH = 5; // posts per model request
const MIN_FIT = 25; // below this the post is for a different profession

/** Finds new matches for one user. Posts that were checked and rejected are remembered until the resume or preferences change. */
export async function discoverForUser(userId: string, deadline = Date.now() + 40_000, need: Need = { ...jobQuota(10), total: 10 }): Promise<DiscoveryResult> {
  const db = createAdminClient();
  const [resume, prefResult] = await Promise.all([loadResume(db, userId), db.from('user_preferences').select('*').eq('user_id', userId).maybeSingle()]);
  if (prefResult.error) throw new Error(prefResult.error.message);
  if (!resume.text) throw new Error('Upload and save your resume first');
  if (!prefResult.data) throw new Error('Save your preferences first');
  const pref = prefResult.data as Preferences;
  const keywords = (pref.search_keywords || []).filter(Boolean);
  const locations = pref.target_locations || [];

  const subreddits = [...new Map((pref.subreddits || []).filter(s => /^[A-Za-z0-9_]{2,21}$/.test(s)).map(s => [s.toLowerCase(), s])).values()].slice(0, 5);
  const jobs: Array<[string, Promise<SourceResult>]> = [
    ...subreddits.map((s): [string, Promise<SourceResult>] => [`r/${s}`, fetchReddit(s, pref.posted_within_days)]),
    ['Hacker News', fetchHackerNews()],
  ];
  const settled = await Promise.allSettled(jobs.map(([, job]) => job));
  const notices: string[] = [];
  const posts: SourcePost[] = [];
  settled.forEach((outcome, i) => {
    if (outcome.status === 'fulfilled') { posts.push(...outcome.value.posts); if (outcome.value.notice) notices.push(outcome.value.notice); }
    else notices.push(`${jobs[i][0]}: ${outcome.reason instanceof Error ? outcome.reason.message : 'request failed'}`);
  });
  if (settled.every(o => o.status === 'rejected')) throw new Error(`All job sources failed: ${notices.join('; ')}`);

  // The key covers everything the verdict depends on, so editing the resume or preferences re-checks old posts.
  const profileKey = createHash('sha256').update(JSON.stringify([process.env.SUPABASE_SERVICE_ROLE_KEY, userId, resume.text, keywords, locations, pref.remote_preference, pref.employment_types])).digest('hex').slice(0, 24);
  const seenKey = (post: SourcePost) => `${post.url}#${profileKey}`;
  const known = new Set<string>();
  for (let i = 0; i < posts.length; i += 40) {
    const chunk = posts.slice(i, i + 40);
    const [matches, seen] = await Promise.all([
      db.from('job_matches').select('url').eq('user_id', userId).in('url', chunk.map(p => p.url)),
      db.from('seen_jobs').select('url').in('url', chunk.map(seenKey)),
    ]);
    if (matches.error || seen.error) throw new Error((matches.error || seen.error)!.message);
    for (const row of [...matches.data!, ...seen.data!]) known.add(row.url);
  }
  const fresh = posts.filter(p => !known.has(p.url) && !known.has(seenKey(p)));
  const skills = (resume.parsed?.resume.skills || []).flatMap(s => s.items);
  const direct = pickCandidates(fresh.filter(looksDirect), keywords, skills, MAX_POSTS);
  const website = pickCandidates(fresh.filter(p => !looksDirect(p)), keywords, skills, MAX_POSTS);

  const wants = JSON.stringify({ keywords, locations, work_arrangement: pref.remote_preference, employment_types: pref.employment_types || [], lives_in: resume.parsed?.location || 'unknown' });
  const found = { direct: 0, website: 0 };
  let checked = 0;
  let failed = 0;
  let lastError = '';
  const store = async (post: SourcePost, entry: Record<string, unknown> | undefined) => {
    try {
      if (!entry) throw new Error('The model skipped this post');
      const { hiring, kit, ...job } = parseAnalysis(entry, post);
      const wrongPlace = locations.length > 0 && !!job.location && job.remoteType !== 'remote' && !locations.some(l => job.location!.toLowerCase().includes(l.toLowerCase()));
      const rejected = !hiring || kit.fitScore < MIN_FIT || wrongPlace
        || (pref.remote_preference !== 'any' && !!job.remoteType && job.remoteType !== pref.remote_preference)
        || (!!pref.employment_types?.length && !!job.employmentType && !pref.employment_types.includes(job.employmentType));
      if (rejected) {
        const { error } = await db.from('seen_jobs').upsert({ url: seenKey(post) }, { onConflict: 'url', ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        return;
      }
      const { data: posting, error: postingError } = await db.from('job_postings').upsert({
        source: post.source, source_id: post.id, url: post.url, title: job.title, company: job.company, description: post.body, location: job.location,
        remote_type: job.remoteType, employment_type: job.employmentType, posted_at: new Date(post.createdAt * 1000).toISOString(),
        raw: { title: post.title, author: post.author, channel: post.channel },
      }, { onConflict: 'source,source_id' }).select('id').single();
      if (postingError) throw new Error(postingError.message);
      const { data: match, error } = await db.from('job_matches').upsert({
        user_id: userId, job_id: posting.id, title: job.title, company: job.company || 'Unknown', url: post.url, description: post.body,
        salary_range: job.salary, match_score: kit.fitScore / 100, ai_analysis: kit.fit || null,
      }, { onConflict: 'user_id,job_id', ignoreDuplicates: true }).select('id');
      if (error) throw new Error(error.message);
      if (!match.length) return; // another run stored it first
      const { error: applicationError } = await db.from('applications').insert({ job_match_id: match[0].id, user_id: userId, status: 'draft', resume_used: kit });
      if (applicationError) {
        await db.from('job_matches').delete().eq('id', match[0].id); // let the next run try again
        throw new Error(applicationError.message);
      }
      found[isDirect(kit) ? 'direct' : 'website']++;
    } catch (error) { failed++; lastError = error instanceof Error ? error.message : String(error); console.error('Failed to process post', post.url, lastError); }
  };
  const read = (posts: SourcePost[]) => runPool(Array.from({ length: Math.ceil(posts.length / BATCH) }, (_, i) => posts.slice(i * BATCH, (i + 1) * BATCH)), 3, deadline, async batch => {
    try {
      const entries = analysisEntries(await meteredJson(userId, [analysisPrompt(batch, resume.text, wants)], analysisSchema, 30_000), batch.length);
      await Promise.all(batch.map((post, i) => store(post, entries[i])));
    } catch (error) { failed += batch.length; lastError = error instanceof Error ? error.message : String(error); console.error('Failed to read posts', lastError); }
  });
  // Read in rounds until both kinds are found; when one kind runs out, the other makes up the total.
  while (checked < MAX_POSTS && Date.now() < deadline) {
    const round = [...(found.direct < need.direct ? direct.splice(0, 10) : []), ...(found.website < need.website ? website.splice(0, 5) : [])];
    if (!round.length && found.direct + found.website < need.total) round.push(...(direct.length ? direct : website).splice(0, 10));
    if (!round.length) break;
    const failedBefore = failed;
    await read(round);
    checked += round.length;
    if (failed - failedBefore === round.length) break; // Gemini is unavailable
  }
  const processed = found.direct + found.website;
  if (checked && failed === checked) throw new Error(`Could not process any posts: ${lastError.slice(0, 200)}`);
  if (processed < need.total) notices.push(`Found ${processed} of the ${need.total} jobs aimed for`);
  return { fetched: posts.length, candidates: checked, processed, direct: found.direct, website: found.website, failed, notices };
}
