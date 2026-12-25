import { createHash } from 'node:crypto';
import { analysisEntries, analysisPrompt, analysisSchema, isDirect, jobQuota, parseAnalysis } from '@/lib/kit';
import { loadResume } from '@/lib/applications';
import { meteredJson } from '@/lib/usage';
import { runPool } from '@/lib/pool';
import { fetchHackerNews, fetchSubreddits, type SourcePost } from '@/lib/sources';
import { describeJob, knownJobs, saveMatch } from '@/lib/matches';
import { looksDirect, pickCandidates, sameJob } from '@/lib/ranking';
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

  const subreddits = [...new Map((pref.subreddits || []).filter(s => /^[A-Za-z0-9_]{2,21}$/.test(s)).map(s => [s.toLowerCase(), s])).values()].slice(0, 8);
  const [reddit, news] = await Promise.allSettled([fetchSubreddits(subreddits, pref.posted_within_days, Date.now() + 9000), fetchHackerNews()]);
  const notices: string[] = [];
  const posts: SourcePost[] = [];
  if (reddit.status === 'fulfilled') { posts.push(...reddit.value.posts); notices.push(...reddit.value.notices); }
  if (news.status === 'fulfilled') { posts.push(...news.value.posts); if (news.value.notice) notices.push(news.value.notice); }
  else notices.push(`Hacker News: ${news.reason instanceof Error ? news.reason.message : 'request failed'}`);
  if (!posts.length) throw new Error(`No job posts could be read. ${notices.join('; ')}`);

  // The key covers everything the verdict depends on, so editing the resume or preferences re-checks old posts.
  const profileKey = createHash('sha256').update(JSON.stringify([process.env.SUPABASE_SERVICE_ROLE_KEY, userId, resume.text, keywords, locations, pref.remote_preference, pref.employment_types])).digest('hex').slice(0, 24);
  const seenKey = (post: SourcePost) => `${post.url}#${profileKey}`;
  const seenUrls = new Set<string>();
  for (let i = 0; i < posts.length; i += 40) {
    const chunk = posts.slice(i, i + 40);
    const [matches, seen] = await Promise.all([
      db.from('job_matches').select('url').eq('user_id', userId).in('url', chunk.map(p => p.url)),
      db.from('seen_jobs').select('url').in('url', chunk.map(seenKey)),
    ]);
    if (matches.error || seen.error) throw new Error((matches.error || seen.error)!.message);
    for (const row of [...matches.data!, ...seen.data!]) seenUrls.add(row.url);
  }
  const fresh = posts.filter(p => !seenUrls.has(p.url) && !seenUrls.has(seenKey(p)));
  const skills = (resume.parsed?.resume.skills || []).flatMap(s => s.items);
  const direct = pickCandidates(fresh.filter(looksDirect), keywords, skills, MAX_POSTS);
  const website = pickCandidates(fresh.filter(p => !looksDirect(p)), keywords, skills, MAX_POSTS);

  const wants = JSON.stringify({ keywords, locations, work_arrangement: pref.remote_preference, employment_types: pref.employment_types || [], lives_in: resume.parsed?.location || 'unknown' });
  const found = { direct: 0, website: 0 };
  let checked = 0;
  let repeats = 0;
  const known = await knownJobs(db, userId);
  let failed = 0;
  let lastError = '';
  const store = async (post: SourcePost, entry: Record<string, unknown> | undefined) => {
    try {
      if (!entry) throw new Error('The model skipped this post');
      const analysis = parseAnalysis(entry, post);
      const { hiring, kit, ...job } = analysis;
      const wrongPlace = locations.length > 0 && !!job.location && job.remoteType !== 'remote' && !locations.some(l => job.location!.toLowerCase().includes(l.toLowerCase()));
      const rejected = !hiring || kit.fitScore < MIN_FIT || wrongPlace
        || (pref.remote_preference !== 'any' && !!job.remoteType && job.remoteType !== pref.remote_preference)
        || (!!pref.employment_types?.length && !!job.employmentType && !pref.employment_types.includes(job.employmentType));
      const own = describeJob(post, analysis);
      // Checked and noted without waiting in between, so two reposts read at the same time cannot both pass.
      const repeat = !rejected && known.some(k => sameJob(k, own));
      if (!rejected && !repeat) known.push(own);
      if (repeat) repeats++;
      if (rejected || repeat) {
        const { error } = await db.from('seen_jobs').upsert({ url: seenKey(post) }, { onConflict: 'url', ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        return;
      }
      if (!await saveMatch(db, userId, post, analysis)) return; // another run stored it first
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
  if (repeats) notices.push(`${repeats} posts were jobs you already got, so they were left out`);
  if (processed < need.total) notices.push(`Found ${processed} of the ${need.total} jobs aimed for`);
  return { fetched: posts.length, candidates: checked, processed, direct: found.direct, website: found.website, failed, notices };
}
