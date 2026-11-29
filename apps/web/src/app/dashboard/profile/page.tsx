'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { flattenResumeText, type ParsedResume } from '@career-autopilot/shared';
import ResumeView from './ResumeView';

export default function ProfilePage() {
  const supabase = createClient();
  const [file, setFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<ParsedResume | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    async function load() {
      const db = createClient();
      const { data: { user } } = await db.auth.getUser();
      if (!user) return;
      const { data, error } = await db.from('profiles').select('full_name,email,phone,location,headline,links,resume').eq('user_id', user.id).maybeSingle();
      if (error) { setError(error.message); return; }
      if (data) { setParsedData(data as ParsedResume); setSaved(true); }
    }
    void load();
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

  const handleSaveToDatabase = async () => {
    if (!parsedData) return;
    setIsSaving(true);
    setError('');
    try {
      const { data: userData, error: authError } = await supabase.auth.getUser();
      if (authError || !userData?.user) throw new Error('Not authenticated');

      const { error: dbError } = await supabase.from('profiles').upsert(
        {
          user_id: userData.user.id,
          full_name: parsedData.full_name,
          email: parsedData.email,
          phone: parsedData.phone,
          location: parsedData.location,
          headline: parsedData.headline,
          links: parsedData.links,
          resume: parsedData.resume,
          resume_text: flattenResumeText(parsedData),
          updated_at: new Date().toISOString(),
          // Vector embedding generation is handled separately (Edge function on the
          // saved resume_text) so the match pipeline can run server-side.
        },
        { onConflict: 'user_id' },
      );

      if (dbError) throw dbError;
      setSaved(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto p-6 bg-white dark:bg-zinc-900 rounded-xl shadow mt-10">
      <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-6">Resume Parsing</h1>

      <div className="mb-6 flex flex-wrap gap-4 items-center">
        <input
          type="file"
          accept=".pdf,.docx,.txt"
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
          {isLoading ? 'Parsing…' : 'Analyze with Gemini'}
        </button>
      </div>

      {error && <div className="text-red-500 mb-4 font-semibold">{error}</div>}

      {parsedData && (
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-6 bg-gray-50 dark:bg-zinc-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Extracted Profile</h2>
            <span className="text-xs text-gray-500 dark:text-gray-400">Review before saving</span>
          </div>

          <ResumeView data={parsedData} />

          <button
            onClick={handleSaveToDatabase}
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
