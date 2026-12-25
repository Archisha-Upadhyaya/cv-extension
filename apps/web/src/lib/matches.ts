import type { SupabaseClient } from '@supabase/supabase-js';
import { isKit, type Analysis } from '@/lib/kit';
import type { KnownJob } from '@/lib/ranking';
import type { SourcePost } from '@/lib/sources';

/** Every job this user ever got, whatever became of it, for recognising repeats. */
export async function knownJobs(db: SupabaseClient, userId: string): Promise<KnownJob[]> {
  const known: KnownJob[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('job_matches').select('title,company,job_postings(raw),applications(resume_used)').eq('user_id', userId).order('created_at', { ascending: false }).order('id').range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const row of data as unknown as Array<{ title: string; company: string; job_postings: { raw: { author?: string } | null } | null; applications: Array<{ resume_used: unknown }> }>) {
      const kit = row.applications.map(a => a.resume_used).find(isKit);
      known.push({ title: row.title, company: row.company, email: kit?.apply.email ?? '', author: row.job_postings?.raw?.author ?? '' });
    }
    if (data.length < 1000) return known;
  }
}

export const describeJob = (post: SourcePost, { title, company, kit }: Analysis): KnownJob => ({ title, company: company || 'Unknown', email: kit.apply.email, author: post.author });

/** Stores a post as a match with its application draft. Returns the match id, or null when the user already has this post. */
export async function saveMatch(db: SupabaseClient, userId: string, post: Omit<SourcePost, 'source'> & { source: string }, { kit, ...job }: Analysis, notified = false): Promise<string | null> {
  const { data: posting, error: postingError } = await db.from('job_postings').upsert({
    source: post.source, source_id: post.id, url: post.url, title: job.title, company: job.company, description: post.body, location: job.location,
    remote_type: job.remoteType, employment_type: job.employmentType, posted_at: new Date(post.createdAt * 1000).toISOString(),
    raw: { title: post.title, author: post.author, channel: post.channel },
  }, { onConflict: 'source,source_id' }).select('id').single();
  if (postingError) throw new Error(postingError.message);
  const { data: match, error } = await db.from('job_matches').upsert({
    user_id: userId, job_id: posting.id, title: job.title, company: job.company || 'Unknown', url: post.url, description: post.body,
    salary_range: job.salary, match_score: kit.fitScore / 100, ai_analysis: kit.fit || null, ...(notified ? { notified_at: new Date().toISOString() } : {}),
  }, { onConflict: 'user_id,job_id', ignoreDuplicates: true }).select('id');
  if (error) throw new Error(error.message);
  if (!match.length) return null;
  const { error: applicationError } = await db.from('applications').insert({ job_match_id: match[0].id, user_id: userId, status: 'draft', resume_used: kit });
  if (applicationError) {
    await db.from('job_matches').delete().eq('id', match[0].id); // let the next run try again
    throw new Error(applicationError.message);
  }
  return match[0].id;
}
