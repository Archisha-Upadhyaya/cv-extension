'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { ParsedResume } from '@career-autopilot/shared';
import { loadProfile, saveProfile } from '@/lib/profileClient';
import GitHubImport from './GitHubImport';
import ResumeView from './ResumeView';

export default function ProfilePage() {
  const [file, setFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<ParsedResume | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    async function load() {
      const resume = await loadProfile();
      if (resume) { setParsedData(resume); setSaved(true); }
    }
    load().catch(e => setError(e instanceof Error ? e.message : 'Your profile could not be loaded'));
  }, []);

  const handleUpload = async () => {
    if (!file) return;
    setIsLoading(true);
    setError('');
    setSaved(false);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/resume/parse', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to parse');

      setParsedData(data.parsedData as ParsedResume);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsLoading(false);
    }
  };

  const save = async (resume: ParsedResume): Promise<boolean> => {
    setIsSaving(true);
    setError('');
    try {
      await saveProfile(resume);
      setParsedData(resume);
      setSaved(true);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An error occurred');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="profile-page">
      <div className="section-kicker"><span /> YOUR CAREER PROFILE</div>
      <h1>Your story starts here.</h1>
      <p className="profile-intro">Add your resume to build a profile you can use throughout your job search.</p>
      <div className="profile-upload-card">
      <div className="card-kicker">YOUR RESUME</div>
      <h2>Bring your experience together.</h2>
      <p>Upload your resume and review the details before saving them to your profile.</p>

      <div className="mb-6 flex flex-wrap gap-4 items-center">
        <input
          aria-label="Choose a resume file"
          type="file"
          accept=".pdf,.docx,.txt,.tex"
          onChange={(e) => {
            setFile(e.target.files?.[0] || null);
            setSaved(false);
          }}
          className="file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 text-gray-700 dark:text-gray-300"
        />
        <button
          onClick={handleUpload}
          disabled={!file || isLoading}
          className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-6 rounded disabled:opacity-50"
        >
          {isLoading ? 'Analyzing…' : 'Analyze resume'}
        </button>
      </div>
      <div className="profile-hint">Supported formats: PDF, DOCX, TXT, or TEX (Overleaf)</div>
      </div>

      {error && <div className="text-red-500 mb-4 font-semibold">{error}</div>}

      {parsedData && <GitHubImport resume={parsedData} onSave={save} />}

      {parsedData && (
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-6 bg-gray-50 dark:bg-zinc-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Extracted Profile</h2>
            {saved ? <Link href="/dashboard/resume" className="bg-[#214e3f] text-white rounded-md px-4 py-2 text-sm font-semibold">Edit my resume</Link> : <span className="text-xs text-gray-500 dark:text-gray-400">Review before saving</span>}
          </div>

          <ResumeView data={parsedData} />

          <button
            onClick={() => save(parsedData)}
            disabled={isSaving}
            className="mt-6 w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 px-6 rounded disabled:opacity-50"
          >
            {isSaving ? 'Saving…' : saved ? '✓ Saved' : 'Save to Master Profile'}
          </button>
          {saved && (
            <p className="text-green-600 dark:text-green-400 text-sm text-center mt-2">
              Profile saved successfully.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
