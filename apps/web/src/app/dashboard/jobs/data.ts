import { isDirect, isKit } from '@/lib/kit';
import { createClient } from '@/utils/supabase/client';
import type { Job } from './JobCard';

export type Account = { applyBlocker: string | null; applyFrom: string; googleDrafts: boolean };

export async function fetchAccount(): Promise<Account> {
  const response = await fetch('/api/me');
  const me = await response.json();
  if (!response.ok) throw new Error(me.error);
  return { applyBlocker: me.applyBlocker ?? null, applyFrom: me.applyFrom ?? '', googleDrafts: me.googleDrafts === true };
}

/** The user's jobs, or just one of them. Email and Reddit jobs come first, each kind ordered by fit. */
export async function fetchJobs(id?: string): Promise<Job[]> {
  const all = createClient().from('job_matches')
    .select('id,title,company,url,ai_analysis,status,created_at,salary_range,job_postings(source,raw,posted_at,location,remote_type,employment_type,description),applications(resume_used)');
  const { data, error } = await (id ? all.eq('id', id) : all).order('match_score', { ascending: false }).order('created_at', { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  const direct = (job: Job) => (job.kit && isDirect(job.kit) ? 1 : 0);
  return (data as unknown as Array<Omit<Job, 'kit'> & { applications: Array<{ resume_used: unknown }> }>)
    .map(({ applications, ...job }) => ({ ...job, kit: applications.map(a => a.resume_used).find(isKit) ?? null }))
    .sort((a, b) => direct(b) - direct(a));
}
