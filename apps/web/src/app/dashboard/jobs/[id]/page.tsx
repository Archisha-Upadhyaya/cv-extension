'use client';

import Link from 'next/link';
import { use, useEffect, useRef, useState } from 'react';
import { coerceParsedResume, type ParsedResume, type Project } from '@career-autopilot/shared';
import ResumeEditor from '@/components/ResumeEditor';
import { loadProfile } from '@/lib/profileClient';
import { createClient } from '@/utils/supabase/client';
import { fetchAccount, fetchJobs, type Account } from '../data';
import JobCard, { type Job, type JobStatus } from '../JobCard';

/** A text that is the same for equal resumes. The database returns fields in another order than they were sent. */
const fingerprint = (value: unknown) => JSON.stringify(value ?? null, (_key, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v));

/** Everything about one job: the details, the email, what is required, and the resume that is sent with it. */
export default function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [job, setJob] = useState<Job | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [library, setLibrary] = useState<Project[]>([]);
  const [message, setMessage] = useState('Loading…');
  const [unsaved, setUnsaved] = useState(false);
  const [version, setVersion] = useState(0); // a new number opens the editor afresh
  const shown = useRef('');

  useEffect(() => {
    async function load() {
      const [me, [found], own] = await Promise.all([fetchAccount(), fetchJobs(id), loadProfile().catch(() => null)]);
      if (!found) throw new Error('This job was not found.');
      shown.current = fingerprint(found.kit?.resume);
      setAccount(me);
      setLibrary(own?.resume.projects ?? []);
      setJob(found);
      document.title = `${found.title} · ${found.company}`;
      setMessage(new URLSearchParams(window.location.search).get('error') ?? '');
    }
    load().catch(e => setMessage(e instanceof Error ? e.message : 'The job could not be loaded'));
  }, [id]);

  async function reload() {
    try {
      const [found] = await fetchJobs(id);
      if (!found) return;
      const resume = fingerprint(found.kit?.resume);
      // Only a newly written resume replaces the one in the editor; saving a text must not undo typing there.
      if (resume !== shown.current) { shown.current = resume; setVersion(v => v + 1); setUnsaved(false); }
      setJob(found);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'The job could not be loaded'); }
  }
  async function saveResume(resume: ParsedResume) {
    const response = await fetch(`/api/jobs/${id}/kit`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resume }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Your changes were not saved');
    shown.current = fingerprint(result.kit.resume);
    setJob(current => current && { ...current, kit: result.kit });
  }
  async function setStatus(_id: string, status: JobStatus) {
    const { data, error } = await createClient().from('job_matches').update({ status }).eq('id', id).select('id');
    if (error || !data?.length) setMessage(error?.message || 'The change was not saved'); else await reload();
  }

  const resume = coerceParsedResume(job?.kit?.resume);
  return <div className="max-w-4xl mx-auto p-6">
    <Link className="text-sm underline" href="/dashboard/jobs">← All jobs</Link>
    {message && <p role="status" className="my-4 text-sm">{message}</p>}
    {job && account && <div className="mt-4"><JobCard job={job} full resumeUnsaved={unsaved} account={account} onChange={reload} onStatus={setStatus} /></div>}
    {job && resume && <section id="resume" className="mt-8 scroll-mt-6">
      <h2 className="text-2xl font-bold">Resume for this job</h2>
      {job.status === 'applied'
        ? <p className="text-sm text-[#5d7466] mt-1">You have already applied, so this resume can no longer be changed. You can still download it above.</p>
        : <>
          <p className="text-sm text-[#5d7466] mt-1">This is what goes with your application. Change anything you like and save it; without changes, it is sent as written here.</p>
          <ResumeEditor key={version} initial={resume} fileSuffix={job.company === 'Unknown' ? '' : job.company} saveLabel="Save resume for this job" library={library} onSave={saveResume} onDirty={setUnsaved} />
        </>}
    </section>}
  </div>;
}
