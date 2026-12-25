import type { SupabaseClient, User } from '@supabase/supabase-js';
import { coerceParsedResume, type ParsedResume } from '@career-autopilot/shared';
import { applicationEmailBlocker, emailTransport, EmailUncertainError, sendEmail } from '@/lib/email';
import { meteredJson } from '@/lib/usage';
import { applicationBody, autoApplyBlocker, completeKit, emailInPost, hasPlaceholder, isKit, kitPrompt, missingProjects, kitSchema, readAutopilot, repeatedSentence, openingLine, screeningText, type Kit, type PostInput } from '@/lib/kit';
import { fitTwoPages, resumeFileName, resumePdf, UnsupportedTextError } from '@/lib/pdf';
import { runPool } from '@/lib/pool';
import { findRemovedReddit } from '@/lib/sources';

export type MatchRow = {
  id: string; user_id: string; title: string; company: string; url: string; description: string | null; status: string; match_score: number;
  job_postings: { source: string; description: string | null; raw: { title?: string; author?: string; channel?: string } | null } | null;
  applications: Array<{ id: string; status: string; resume_used: unknown; applied_at: string | null }>;
};
export const MATCH_COLUMNS = 'id,user_id,title,company,url,description,status,match_score,job_postings(source,description,raw),applications(id,status,resume_used,applied_at)';

export async function loadMatch(db: SupabaseClient, userId: string, matchId: string): Promise<MatchRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(matchId)) return null;
  const { data, error } = await db.from('job_matches').select(MATCH_COLUMNS).eq('id', matchId).eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as unknown as MatchRow | null;
}

export async function loadResume(db: SupabaseClient, userId: string): Promise<{ parsed: ParsedResume | null; text: string }> {
  const { data, error } = await db.from('profiles').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  const parsed = coerceParsedResume(data?.parsed_data ?? data);
  return { parsed, text: parsed ? screeningText(parsed) : data?.resume_text || '' };
}

export const kitOf = (match: MatchRow) => { const app = match.applications.find(a => isKit(a.resume_used)); return app ? { app, kit: app.resume_used as Kit } : null; };

const postOf = (match: MatchRow): PostInput => ({
  title: match.job_postings?.raw?.title || match.title,
  body: match.job_postings?.description || match.description || '',
  url: match.url, author: match.job_postings?.raw?.author || '', source: match.job_postings?.source || '',
});

export class ConflictError extends Error {}

/**
 * Changes a kit without losing anyone else's change: the edit is applied to the latest version and saved only if that
 * version is still current. `edit` returns null to leave the kit alone.
 */
export async function updateKit(db: SupabaseClient, applicationId: string, edit: (kit: Kit, status: string) => Kit | null): Promise<Kit> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await db.from('applications').select('status,resume_used').eq('id', applicationId).single();
    if (error) throw new Error(error.message);
    if (!isKit(data.resume_used)) throw new Error('The saved application is damaged');
    const current = data.resume_used;
    const next = edit(current, data.status);
    if (!next) return current;
    const kit = { ...next, rev: current.rev + 1 };
    const saved = await db.from('applications').update({ resume_used: kit, cover_letter_draft: kit.message || null })
      .eq('id', applicationId).eq('status', data.status).eq('resume_used->>rev', String(current.rev)).select('id');
    if (saved.error) throw new Error(saved.error.message);
    if (saved.data.length) return kit;
  }
  throw new ConflictError('This application is being changed elsewhere. Try again.');
}

const jobOf = (match: MatchRow, kit: Kit) => ({
  title: match.title, company: match.company, channel: match.job_postings?.raw?.channel || (match.job_postings?.source === 'hackernews' ? 'Hacker News' : ''),
  direct: kit.apply.method === 'reddit_dm' || kit.apply.method === 'comment',
});

export async function buildKit(db: SupabaseClient, match: MatchRow, resume: ParsedResume, timeout = 30_000): Promise<Kit> {
  const start = kitOf(match);
  if (!start) throw new Error('This job was found by an earlier version of the app and cannot be prepared');
  const job = jobOf(match, start.kit);
  const prompt = kitPrompt(postOf(match), resume, start.kit, job);
  const ends = Date.now() + timeout;
  let raw = await meteredJson(match.user_id, [prompt], kitSchema, timeout);
  // The email has to use the experience that makes this job a match. Ask once more if it was left out.
  const missing = missingProjects(typeof raw.message === 'string' ? raw.message : '', start.kit, resume);
  if (missing.length && ends - Date.now() > 8000) {
    raw = await meteredJson(match.user_id, [`${prompt}\n\nYour last answer left out ${missing.join(' and ')}. Paragraph 2 must name and describe it.`], kitSchema, ends - Date.now()).catch(() => raw);
  }
  const others = await db.from('applications').select('cover_letter_draft').eq('user_id', match.user_id).neq('id', start.app.id).not('cover_letter_draft', 'is', null).order('created_at', { ascending: false }).limit(50);
  if (others.error) throw new Error(others.error.message);
  // The length does not depend on anything that can change below, so it is measured once, before saving.
  const fitted = await fitTwoPages(completeKit(raw, start.kit, resume, job).resume!).catch(e => { console.error('Resume length was not checked', e instanceof Error ? e.message : e); return null; });
  return updateKit(db, start.app.id, (kit, status) => {
    // Writing takes a while. Leave the kit alone if it was sent, or prepared by someone else, in the meantime.
    if (status !== 'draft' || (kit.built && !start.kit.built)) return null;
    const next = completeKit(raw, kit, resume, job);
    if (!next.review && repeatedSentence(next.message.replace(openingLine(job, resume.full_name), ''), others.data.map(o => o.cover_letter_draft))) next.review = 'it repeats a sentence from another of your applications';
    return { ...next, resume: fitted ?? next.resume, requirements: next.requirements.map((r, i) => ({ ...r, done: kit.requirements[i].done, link: kit.requirements[i].link })) };
  });
}

/** Open matches whose application is still a draft, best fit first. */
async function openDrafts(db: SupabaseClient, userId: string, built: boolean, limit: number): Promise<MatchRow[]> {
  const { data, error } = await db.from('job_matches').select(MATCH_COLUMNS.replace('applications(', 'applications!inner(')).eq('user_id', userId).in('status', ['new', 'reviewed'])
    .eq('applications.status', 'draft').eq('applications.resume_used->>built', String(built))
    .order('match_score', { ascending: false }).order('created_at', { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return data as unknown as MatchRow[];
}

/** Moves open jobs whose Reddit post was taken down to "Not interested", which also ends their reminders. */
export async function dropRemovedPosts(db: SupabaseClient, userId: string): Promise<number> {
  const { data, error } = await db.from('job_matches').select('id,job_postings!inner(source,source_id,raw),applications(id,resume_used)').eq('user_id', userId)
    .in('status', ['new', 'reviewed']).eq('job_postings.source', 'reddit').order('created_at', { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  const rows = data as unknown as Array<{ id: string; job_postings: { source_id: string; raw: { channel?: string } | null }; applications: Array<{ id: string; resume_used: unknown }> }>;
  const removed = await findRemovedReddit(rows.map(r => r.job_postings.source_id), rows.flatMap(r => r.job_postings.raw?.channel?.replace(/^r\//, '') || []));
  let dropped = 0;
  for (const row of rows) {
    const app = row.applications.find(a => isKit(a.resume_used));
    // Already flagged means the user restored it on purpose.
    if (!removed.has(row.job_postings.source_id) || !app || (app.resume_used as Kit).removed) continue;
    await updateKit(db, app.id, kit => ({ ...kit, removed: true }));
    const saved = await db.from('job_matches').update({ status: 'rejected' }).eq('id', row.id).in('status', ['new', 'reviewed']);
    if (saved.error) throw new Error(saved.error.message);
    dropped++;
  }
  return dropped;
}

/** Prepares applications for the best open matches that do not have one yet. */
export async function prepareKits(db: SupabaseClient, userId: string, limit: number, deadline: number): Promise<{ prepared: number; failed: number }> {
  const resume = (await loadResume(db, userId)).parsed;
  let prepared = 0;
  let failed = 0;
  if (resume) await runPool(await openDrafts(db, userId, false, limit), 4, deadline, async match => {
    try { await buildKit(db, match, resume, Math.max(5000, Math.min(30_000, deadline + 10_000 - Date.now()))); prepared++; }
    catch (e) { failed++; console.error('Could not prepare application', match.id, e instanceof Error ? e.message : e); }
  });
  return { prepared, failed };
}

export class ApplyError extends Error {}

/** Emails one application to the address in the post. At most one attempt can succeed per job. */
export async function sendApplication(db: SupabaseClient, user: User, match: MatchRow, by: 'auto' | 'user'): Promise<Kit> {
  const current = kitOf(match);
  if (!current || !current.kit.built || !current.kit.resume) throw new ApplyError('Prepare the application first');
  if (current.app.status !== 'draft') throw new ApplyError('You have already applied to this job');
  if (!user.email || !user.email_confirmed_at) throw new ApplyError('Confirm your email address first');
  const blocker = applicationEmailBlocker(user.email);
  if (blocker) throw new ApplyError(blocker);
  const { kit } = current;
  // Users can edit their own kit row, so the recipient is checked against the stored post rather than trusted.
  const to = match.job_postings ? emailInPost(kit.apply.email, `${match.job_postings.raw?.title || ''}\n${match.job_postings.description || ''}`) : '';
  if (!to) throw new ApplyError('This post does not contain an email address to apply to');
  if (!kit.subject || !kit.message) throw new ApplyError('The subject or the intro is empty');
  if (hasPlaceholder(`${kit.subject}\n${applicationBody(kit)}`)) throw new ApplyError('Fill in the [blanks] in your texts first');

  const now = new Date().toISOString();
  const resume = coerceParsedResume(kit.resume);
  if (!resume) throw new ApplyError('The tailored resume is damaged. Write the application again.');
  const pdf = await resumePdf(resume).catch(e => { throw e instanceof UnsupportedTextError ? new ApplyError(e.message) : e; });
  // Claim before sending: a crash can then leave an unsent application, but never contact an employer twice.
  const sending: Kit = { ...kit, rev: kit.rev + 1, send: { state: 'sending', by, to, at: now } };
  const { data: claimed, error } = await db.from('applications').update({ status: 'submitted', applied_at: now, resume_used: sending }).eq('id', current.app.id).eq('status', 'draft').eq('resume_used->>rev', String(kit.rev)).select('id');
  if (error) throw new Error(error.message);
  if (!claimed.length) throw new ApplyError('This application was just changed or is already being sent. Reload the page and check it.');
  try {
    await sendEmail({
      to, subject: kit.subject, text: applicationBody(kit), fromName: resume.full_name || undefined,
      // A Gmail account receives its own replies; a shared address has to point employers to the user.
      replyTo: emailTransport()?.kind === 'gmail' ? undefined : user.email,
      attachments: [{ filename: resumeFileName(resume, match.company === 'Unknown' ? '' : match.company), content: pdf, contentType: 'application/pdf' }],
      idempotencyKey: `application/${current.app.id}`,
    });
  } catch (e) {
    const note = e instanceof Error ? e.message : 'Sending failed';
    // When delivery is uncertain, the application stays marked as sending so that nobody is contacted twice.
    if (e instanceof EmailUncertainError) throw new ApplyError(`The connection broke while sending (${note}). Check your Sent folder before trying again.`);
    await db.from('applications').update({ status: 'draft', applied_at: null }).eq('id', current.app.id).eq('status', 'submitted');
    await updateKit(db, current.app.id, k => ({ ...k, send: { state: 'failed', by, to, at: now, note } }));
    throw e;
  }
  const sent = await updateKit(db, current.app.id, k => ({ ...k, send: { state: 'sent', by, to, at: now } }))
    .catch(e => { console.error('Application was sent but not recorded as sent', current.app.id, e); return sending; });
  const status = await db.from('job_matches').update({ status: 'applied' }).eq('id', match.id);
  if (status.error) console.error('Could not mark the job as applied', match.id, status.error.message);
  return sent;
}

/** Sends every application that qualifies, up to the daily cap, and records why the others were held back. */
export async function autoApply(db: SupabaseClient, user: User, deadline: number): Promise<{ sent: number; failed: number }> {
  const settings = readAutopilot(user.user_metadata);
  const result = { sent: 0, failed: 0 };
  if (!settings.enabled || !user.email || applicationEmailBlocker(user.email)) return result;
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const recent = await db.from('applications').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('applied_at', since).contains('resume_used', { send: { by: 'auto' } });
  if (recent.error) throw new Error(recent.error.message);
  let left = settings.dailyCap - (recent.count ?? 0);
  const earlier = await db.from('applications').select('to:resume_used->send->>to').eq('user_id', user.id).neq('status', 'draft').limit(1000);
  if (earlier.error) throw new Error(earlier.error.message);
  const contacted = new Set((earlier.data as Array<{ to: string | null }>).map(a => a.to));

  for (const { id } of await openDrafts(db, user.id, true, 200)) {
    if (Date.now() > deadline) break;
    // Read again right before deciding: the user may have edited or rejected this job since the list was loaded.
    const match = await loadMatch(db, user.id, id);
    const current = match && kitOf(match);
    if (!current || !['new', 'reviewed'].includes(match.status) || current.app.status !== 'draft' || current.kit.send.state === 'failed') continue;
    const reason = autoApplyBlocker(current.kit, settings)
      ?? (contacted.has(current.kit.apply.email) ? `You already applied to ${current.kit.apply.email}` : null)
      ?? (left <= 0 ? 'Daily auto-apply limit reached; it will be tried again tomorrow' : null);
    if (reason) {
      if (current.kit.send.note !== reason) await updateKit(db, current.app.id, (kit, status) => (status === 'draft' ? { ...kit, send: { state: 'held', note: reason } } : null));
      continue;
    }
    contacted.add(current.kit.apply.email);
    try { await sendApplication(db, user, match, 'auto'); result.sent++; left--; }
    catch (e) { result.failed++; console.error('Auto-apply failed', match.id, e instanceof Error ? e.message : e); }
  }
  return result;
}
