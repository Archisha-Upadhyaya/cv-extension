import { createHash, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { autoApply, dropRemovedPosts, kitOf, MATCH_COLUMNS, prepareKits, type MatchRow } from '@/lib/applications';
import { googleDraftsReady } from '@/lib/googleDraft';
import { isApproved } from '@/lib/access';
import { buildDigest, digestClock, telegramChunks, type Digest, type DigestJob } from '@/lib/digest';
import { discoverForUser } from '@/lib/discovery';
import { emailTransport, sendEmail } from '@/lib/email';
import { isDirect, jobQuota, mailComposeUrl, openTodos, pickByQuota, redditComposeUrl, redditFirst, type Kit } from '@/lib/kit';
import { coerceParsedResume } from '@career-autopilot/shared';
import { resumeFileName, resumePdf } from '@/lib/pdf';
import { resumeLink } from '@/lib/resumeLink';
import { sameJob, type KnownJob } from '@/lib/ranking';
import { createAdminClient } from '@/utils/supabase/server';

export const maxDuration = 60;

type Pref = { user_id: string; timezone: string | null; digest_time: string | null; telegram_chat_id: string | null; max_jobs_per_digest: number | null };
type Result = { user: string; status: string; detail?: string; discovery?: string; applied?: number };

const secretMatches = (given: string, expected: string) => {
  const hash = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(given), hash(expected));
};

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !secretMatches(request.headers.get('authorization') || '', `Bearer ${secret}`)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (!emailTransport() && !process.env.TELEGRAM_BOT_TOKEN) return Response.json({ error: 'Neither email nor Telegram is set up' }, { status: 503 });
  const started = Date.now();
  const origin = (process.env.APP_URL || new URL(request.url).origin).replace(/\/+$/, '');
  const db = createAdminClient();
  // `?user=<id>` runs a single account, for testing.
  const only = new URL(request.url).searchParams.get('user');
  const active = db.from('user_preferences').select('*').eq('is_cron_active', true);
  const { data: prefs, error } = await (only ? active.eq('user_id', only) : active);
  if (error) return Response.json({ error: 'Could not load preferences' }, { status: 500 });
  const results: Result[] = [];
  // Users who do not fit in this run are picked up by a later one. The order is random so nobody is always last.
  const queue = ((prefs || []) as Pref[]).map(pref => ({ pref, order: Math.random() })).sort((a, b) => a.order - b.order);
  for (const { pref } of queue) {
    if (Date.now() - started > 15_000) { results.push({ user: pref.user_id, status: 'postponed' }); continue; }
    try { results.push(await runForUser(db, pref, origin, started)); }
    catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      console.error('Digest failed', pref.user_id, detail);
      results.push({ user: pref.user_id, status: 'failed', detail });
    }
  }
  return Response.json({ results }, { status: results.some(r => r.status === 'failed') ? 500 : 200 });
}

const COLLECT_MINUTES = 240;
const isDirectMatch = (m: MatchRow) => { const kit = kitOf(m)?.kit; return !!kit && isDirect(kit); };

/** Matches the user has not been told about, best fit first. */
async function unsentJobs(db: SupabaseClient, userId: string): Promise<MatchRow[]> {
  const { data, error } = await db.from('job_matches').select(MATCH_COLUMNS).eq('user_id', userId).in('status', ['new', 'applied']).is('notified_at', null)
    .order('match_score', { ascending: false }).order('created_at', { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  return data as unknown as MatchRow[];
}

const describeMatch = (m: MatchRow): KnownJob => ({ title: m.title, company: m.company, email: kitOf(m)?.kit.apply.email ?? '', author: m.job_postings?.raw?.author ?? '' });

/** Every job that was in an earlier digest. */
async function sentJobs(db: SupabaseClient, userId: string): Promise<KnownJob[]> {
  const jobs: KnownJob[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from('job_matches').select(MATCH_COLUMNS).eq('user_id', userId).not('notified_at', 'is', null).order('id').range(from, from + 499);
    if (error) throw new Error(error.message);
    jobs.push(...(data as unknown as MatchRow[]).map(describeMatch));
    if (data.length < 500) return jobs;
  }
}

/** The tailored resumes, attached to the digest because a link that opens Gmail cannot attach them. */
async function resumeFiles(jobs: DigestJob[]) {
  const files: Array<{ filename: string; content: Uint8Array; contentType: string }> = [];
  for (const job of jobs) {
    const resume = coerceParsedResume((job.kit as Kit | null)?.resume);
    if (!resume) continue;
    try { files.push({ filename: resumeFileName(resume, job.company === 'Unknown' ? job.title : job.company), content: await resumePdf(resume), contentType: 'application/pdf' }); }
    catch (e) { console.warn('Resume was not attached', job.id, e instanceof Error ? e.message : e); }
  }
  return files;
}

async function runForUser(db: SupabaseClient, pref: Pref, origin: string, started: number): Promise<Result> {
  const user_id = pref.user_id;
  const { date, due, minutesUntil } = digestClock(pref.timezone, pref.digest_time);
  const collecting = minutesUntil <= COLLECT_MINUTES;
  if (!due && !collecting) return { user: user_id, status: 'not_due' };
  const run = await db.from('digest_runs').select('sent_at').eq('user_id', user_id).eq('local_date', date).maybeSingle();
  if (run.error) throw new Error(run.error.message);
  // The address comes from the confirmed login, because users can edit the copy in public.users.
  const { data: { user }, error: userError } = await db.auth.admin.getUserById(user_id);
  if (userError) throw new Error(userError.message);
  if (!user?.email || !user.email_confirmed_at) return { user: user_id, status: 'skipped', detail: 'Email address is not confirmed' };
  const sendNow = due && !run.data?.sent_at;
  if (!sendNow && !collecting) {
    // Later runs finish the applications that did not fit into the digest run.
    await prepareKits(db, user_id, 5, started + 32_000);
    return { user: user_id, status: 'already_sent', applied: (await autoApply(db, user, started + 42_000)).sent };
  }

  if (!isApproved(user)) return { user: user_id, status: 'skipped', detail: 'Not approved' };

  // Finding and preparing jobs is best effort: a source outage must not hold back reminders or earlier matches.
  let discovery = 'ok';
  let applied = 0;
  await dropRemovedPosts(db, user_id).catch(e => console.warn('Could not check for removed posts', user_id, e instanceof Error ? e.message : e));
  const total = pref.max_jobs_per_digest || 10;
  try {
    const waiting = await unsentJobs(db, user_id);
    const quota = jobQuota(total);
    const direct = waiting.filter(isDirectMatch).length;
    const need = { direct: Math.max(0, quota.direct - direct), website: Math.max(0, quota.website - (waiting.length - direct)), total: Math.max(0, total - waiting.length) };
    const found = need.direct + need.website + need.total ? await discoverForUser(user_id, started + 24_000, need) : null;
    if (found?.notices.length) { discovery = found.notices.join('; '); console.warn('Job source notices:', discovery); }
  } catch (e) { discovery = e instanceof Error ? e.message : String(e); console.warn('Discovery failed', user_id, discovery); }
  try {
    await prepareKits(db, user_id, 10, started + 36_000);
    applied = (await autoApply(db, user, started + 42_000)).sent;
  } catch (e) { console.error('Preparing or sending applications failed', user_id, e instanceof Error ? e.message : e); }

  // Runs shortly before the digest only collect, so that enough jobs are ready in time.
  if (!sendNow) return { user: user_id, status: 'collected', discovery, applied };

  // Only jobs that were never sent before: not this post, and not the same job under another link.
  const sent = await sentJobs(db, user_id);
  const fresh: MatchRow[] = [];
  const repeats: string[] = [];
  for (const match of await unsentJobs(db, user_id)) {
    const job = describeMatch(match);
    if (sent.some(s => sameJob(s, job))) { repeats.push(match.id); continue; }
    sent.push(job);
    fresh.push(match);
  }
  const chosen = pickByQuota(redditFirst(fresh, m => m.job_postings?.source === 'reddit'), isDirectMatch, total);
  const active = await db.from('job_matches').select(MATCH_COLUMNS).eq('user_id', user_id).in('status', ['new', 'reviewed']).order('created_at', { ascending: false }).limit(200);
  if (active.error) throw new Error(active.error.message);
  const toJob = (m: MatchRow): DigestJob => {
    const current = kitOf(m);
    const raw = m.job_postings?.raw;
    return {
      id: m.id, title: m.title, company: m.company, url: m.url, status: m.status, kit: current?.kit ?? null, analysis: null,
      found: [raw?.channel || m.job_postings?.source || 'Earlier match', raw?.title && `"${raw.title}"`].filter(Boolean).join(', '),
      compose: current && current.kit.built && current.app.status === 'draft' ? mailComposeUrl(current.kit, user.email!, resumeLink(current.app.id)) || (isDirect(current.kit) ? redditComposeUrl(current.kit) : '') : '',
    };
  };
  const jobs = chosen.map(toJob).map(job => (googleDraftsReady() && job.compose && job.kit?.apply.method === 'email' ? { ...job, compose: `${origin}/api/jobs/${job.id}/compose`, plain: job.compose } : job));
  const todoJobs = (active.data as unknown as MatchRow[]).map(toJob).filter(j => j.kit && openTodos(j.kit).length);
  const digest = buildDigest(jobs, todoJobs, origin, date);
  // Without a claim, a later run today can still deliver matches that turn up.
  if (!digest) return { user: user_id, status: 'nothing_to_send', discovery, applied };

  const attachments = await resumeFiles(jobs);
  const telegram = !!process.env.TELEGRAM_BOT_TOKEN && !!pref.telegram_chat_id;
  if (!telegram && emailTransport()?.kind === 'preview') {
    await sendEmail({ to: user.email, ...digest, attachments });
    return { user: user_id, status: 'preview', detail: 'Email is not set up; the digest was saved to .outbox', discovery, applied };
  }
  if (!await claimRun(db, user_id, date)) return { user: user_id, status: 'already_running' };
  try {
    if (telegram) await sendTelegram(pref.telegram_chat_id!, digest);
    else await sendEmail({ to: user.email, ...digest, attachments, idempotencyKey: `digest/${user_id}/${date}` });
  } catch (e) {
    await db.from('digest_runs').delete().eq('user_id', user_id).eq('local_date', date);
    throw e;
  }
  // From here the digest is out. A failed update must not release the claim, or it would be sent again within the hour.
  const now = new Date().toISOString();
  // Being marked as sent is what keeps a job out of every later digest, so a failed update is tried again.
  const markSent = async () => {
    const ids = [...jobs.map(j => j.id), ...repeats];
    let result: { error: { message: string } | null } = { error: null };
    for (let i = 0; i < 4 && ids.length; i++) {
      result = await db.from('job_matches').update({ notified_at: now }).in('id', ids);
      if (!result.error) break;
      await new Promise(resolve => setTimeout(resolve, 500 * (i + 1)));
    }
    return result;
  };
  const done = await db.from('digest_runs').update({ sent_at: now }).eq('user_id', user_id).eq('local_date', date);
  const marked = await markSent();
  if (done.error || marked.error) return { user: user_id, status: 'sent', detail: `Sent, but not fully recorded: ${(done.error || marked.error)!.message}`, discovery, applied };
  return { user: user_id, status: 'sent', discovery, applied };
}

/** Only one run may send per user and day. A claim left behind by a crashed run can be taken over after 15 minutes. */
async function claimRun(db: SupabaseClient, userId: string, date: string): Promise<boolean> {
  const { error } = await db.from('digest_runs').insert({ user_id: userId, local_date: date });
  if (!error) return true;
  if (error.code !== '23505') throw new Error(error.message);
  const takeover = await db.from('digest_runs').update({ created_at: new Date().toISOString() }).eq('user_id', userId).eq('local_date', date)
    .is('sent_at', null).lt('created_at', new Date(Date.now() - 15 * 60_000).toISOString()).select('user_id');
  if (takeover.error) throw new Error(takeover.error.message);
  return takeover.data.length > 0;
}

async function sendTelegram(chatId: string, digest: Digest): Promise<void> {
  for (const text of telegramChunks(digest.text)) {
    const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    });
    if (!response.ok) throw new Error(`Telegram delivery failed (${response.status})`);
  }
}
