'use client';

import { useEffect, useState } from 'react';
import { runPool } from '@/lib/pool';
import { createClient } from '@/utils/supabase/client';
import AddJob from './AddJob';
import { fetchAccount, fetchJobs, type Account } from './data';
import JobCard, { type Job, type JobStatus } from './JobCard';

const TABS = { open: 'Open', applied: 'Applied', rejected: 'Not interested' } as const;
type Tab = keyof typeof TABS;
const tabOf = (status: JobStatus): Tab => (status === 'applied' || status === 'rejected' ? status : 'open');

export default function JobsPage() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [message, setMessage] = useState('');
  const [running, setRunning] = useState(false);
  const [tab, setTab] = useState<Tab>('open');
  const [account, setAccount] = useState<Account>({ applyBlocker: null, applyFrom: '', googleDrafts: false });

  useEffect(() => {
    async function load() {
      const query = new URLSearchParams(window.location.search);
      const job = query.get('job');
      if (job) { window.location.replace(`/dashboard/jobs/${encodeURIComponent(job)}`); return; } // links in older digests
      setMessage(query.get('error') ?? '');
      setAccount(await fetchAccount());
      setJobs(await fetchJobs());
    }
    load().catch(e => { setJobs([]); setMessage(e instanceof Error ? e.message : 'Could not load your jobs'); });
    // Jobs open in their own tab; coming back shows what changed there.
    const refresh = () => { if (document.visibilityState === 'visible') fetchJobs().then(setJobs, () => undefined); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  async function reload() {
    try { setJobs(await fetchJobs()); } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not load your jobs'); }
  }
  async function run() {
    setRunning(true);
    setMessage('Searching, then preparing your applications. This can take a minute…');
    try {
      const response = await fetch('/api/jobs/run', { method: 'POST' });
      const result = await response.json().catch(() => ({ error: 'The search took too long. Anything already found is listed below.' }));
      if (!response.ok) throw new Error(result.error);
      setMessage([
        `Checked ${result.candidates} of ${result.fetched} posts and found ${result.processed} new matches: ${result.direct} by email or Reddit message, ${result.website} through a website.`,
        result.applied ? `Applied to ${result.applied} for you.` : '',
        result.failed ? `${result.failed} posts could not be read and will be tried again.` : '',
        ...(result.notices || []).map((n: string) => `${n}.`),
      ].filter(Boolean).join(' '));
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Search failed'); }
    await reload();
    setRunning(false);
    await prepareRest();
  }
  /** The search has a time limit, so the browser asks for the applications it did not get to. */
  async function prepareRest() {
    const waiting = (await fetchJobs().catch(() => [])).filter(j => j.kit && !j.kit.built && tabOf(j.status) === 'open').slice(0, 3); // each one uses a Gemini request; the rest have a Prepare button
    await runPool(waiting, 3, Infinity, async job => { await fetch(`/api/jobs/${job.id}/kit`, { method: 'POST' }).catch(() => null); await reload(); });
  }
  async function setStatus(id: string, status: JobStatus) {
    const { data, error } = await createClient().from('job_matches').update({ status }).eq('id', id).select('id');
    if (error || !data?.length) setMessage(error?.message || 'The change was not saved'); else await reload();
  }

  const shown = (jobs || []).filter(j => tabOf(j.status) === tab);
  return <div className="max-w-4xl mx-auto p-6">
    <div className="flex justify-between items-center gap-3">
      <h1 className="text-3xl font-bold">Job matches</h1>
      <button onClick={run} disabled={running} className="bg-[#214e3f] text-white rounded-md px-4 py-2 disabled:opacity-50">{running ? 'Searching…' : 'Find jobs now'}</button>
    </div>
    {message && <p className="my-4 text-sm" role="status">{message}</p>}
    <AddJob onAdded={reload} />
    <div className="flex gap-2 my-5" role="group" aria-label="Filter jobs">{(Object.keys(TABS) as Tab[]).map(t => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={`rounded-full px-4 py-1.5 text-sm border ${tab === t ? 'bg-[#e4f0dc] border-[#b9d3ad] font-semibold' : 'border-[#dfe6dd]'}`}>{TABS[t]} ({(jobs || []).filter(j => tabOf(j.status) === t).length})</button>)}</div>
    {!jobs && <p>Loading…</p>}
    {jobs && !shown.length && <p className="text-sm">{tab === 'open' ? 'No open matches. Save your resume and preferences, then search.' : 'Nothing here yet.'}</p>}
    <div className="space-y-4">{shown.map(job => <JobCard key={job.id} job={job} account={account} onChange={reload} onStatus={setStatus} />)}</div>
  </div>;
}
