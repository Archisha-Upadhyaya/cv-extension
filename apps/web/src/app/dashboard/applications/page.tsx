'use client';

import { useState, useEffect } from 'react';
import { createClient } from '@/utils/supabase/client';

type ApplicationRow = {
  id: string;
  status: string;
  applied_at: string | null;
  created_at: string;
  cover_letter_draft: string | null;
  job_matches: {
    title: string;
    company: string;
    url: string;
  } | null;
};

const STATUS_COLORS: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-gray-300',
  submitted: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  interviewing: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  rejected: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  offer: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
};

export default function ApplicationsPage() {
  const [error, setError] = useState('');
  const [apps, setApps] = useState<ApplicationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from('applications')
        .select('*, job_matches(title, company, url)')
        .eq('user_id', user.id)
        .neq('status', 'draft') // drafts are prepared applications, shown on the Job matches page
        .order('created_at', { ascending: false });

      if (error) setError(error.message);
      setApps((data as ApplicationRow[]) || []);
      setLoading(false);
    };
    load();
  }, []);

  const updateStatus = async (id: string, status: string) => {
    const { data, error } = await createClient().from('applications').update({ status }).eq('id', id).select('id');
    if (error || !data?.length) { setError(error?.message || 'The change was not saved'); return; }
    setError('');
    setApps((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
  };

  return (
    <div className="max-w-4xl mx-auto p-6 mt-6">
      <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-6">Applications</h1>

      {error && <p role="alert" className="text-red-600 mb-4">{error}</p>}
      {loading && <p className="text-gray-500">Loading applications...</p>}

      {!loading && apps.length === 0 && (
        <div className="text-center py-20 text-gray-400 dark:text-gray-500">
          <p className="text-lg font-medium">No applications yet</p>
          <p className="text-sm mt-1">Jobs appear here once you, or auto-apply, have applied.</p>
        </div>
      )}

      <div className="space-y-3">
        {apps.map((app) => (
          <div key={app.id} className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-5 shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-semibold text-gray-900 dark:text-white">
                    {app.job_matches?.title ?? 'Unknown Role'}
                  </h2>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[app.status] ?? ''}`}>
                    {app.status}
                  </span>
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-400 mt-0.5">
                  {app.job_matches?.company ?? '—'}
                </p>
                {app.applied_at && (
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                    Applied {new Date(app.applied_at).toLocaleDateString()}
                  </p>
                )}
              </div>
              <div className="flex gap-2 shrink-0">
                {app.job_matches?.url && (
                  <a
                    href={app.job_matches.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Job Post
                  </a>
                )}
                {app.cover_letter_draft && (
                  <button
                    onClick={() => setExpanded(expanded === app.id ? null : app.id)}
                    className="text-xs text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-white"
                  >
                    {expanded === app.id ? 'Hide Cover Letter' : 'Cover Letter'}
                  </button>
                )}
              </div>
            </div>

            {expanded === app.id && app.cover_letter_draft && (
              <pre className="mt-4 p-4 bg-gray-50 dark:bg-zinc-800 rounded text-xs whitespace-pre-wrap text-gray-700 dark:text-gray-300">
                {app.cover_letter_draft}
              </pre>
            )}

            <div className="flex gap-2 mt-4 flex-wrap">
              {(['submitted', 'interviewing', 'rejected', 'offer'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => updateStatus(app.id, s)}
                  disabled={app.status === s}
                  className={`text-xs px-3 py-1 rounded border capitalize transition-colors disabled:opacity-40 ${
                    app.status === s
                      ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                      : 'border-gray-300 dark:border-zinc-700 hover:bg-gray-50 dark:hover:bg-zinc-800'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
