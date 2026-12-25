'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { emptyParsedResume, type ParsedResume } from '@career-autopilot/shared';
import ResumeEditor from '@/components/ResumeEditor';
import { loadProfile, saveProfile } from '@/lib/profileClient';

/** The user's own resume, which every tailored one starts from. */
export default function MasterResumePage() {
  const [resume, setResume] = useState<ParsedResume | null>(null);
  const [message, setMessage] = useState('Loading…');
  useEffect(() => {
    async function load() { setResume(await loadProfile() ?? emptyParsedResume()); setMessage(''); }
    load().catch(e => setMessage(e instanceof Error ? e.message : 'Your resume could not be loaded'));
  }, []);
  return <div className="p-6">
    <h1 className="text-3xl font-bold">My resume</h1>
    <p className="text-sm text-[#5d7466] mt-1 mb-4">Every tailored resume starts from this one. <Link className="underline" href="/dashboard/profile">Upload a file or import GitHub projects</Link></p>
    {message && <p role="status">{message}</p>}
    {resume && <ResumeEditor initial={resume} fileSuffix="" saveLabel="Save my resume" onSave={saveProfile} />}
  </div>;
}
