'use client';

import { useState, useEffect } from 'react';
import { createClient } from '@/utils/supabase/client';
import type { JobMatch } from '@career-autopilot/shared';

const STATUS_COLORS: Record<JobMatch['status'], string> = {
  new: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  reviewed: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300',
  applied: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  rejected: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

export default function JobsPage() {
  const supabase = createClient();
  const [jobs, setJobs] = useState<JobMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<JobMatch['status'] | 'all'>('all');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const query = supabase
        .from('job_matches')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (filter !== 'all') query.eq('status', filter);

      const { data } = await query;
      setJobs((data as JobMatch[]) || []);
      setLoading(false);
    };
    load();
  }, [filter]);

  const updateStatus = async (id: string, status: JobMatch['status']) => {
    await supabase.from('job_matches').update({ status }).eq('id', id);
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, status } : j)));
  };

  return (
    <div className="max-w-4xl mx-auto p-6 mt-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">Job Matches</h1>
        <div className="flex gap-2 flex-wrap">
          {(['all', 'new', 'reviewed', 'applied', 'rejected'] as const).map((s) => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`px-3 py-1 rounded-full text-xs font-semibold capitalize transition-colors ${
                filter === s
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-zinc-700'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {loading && <p className="text-gray-500">Loading job matches...</p>}

      {!loading && jobs.length === 0 && (
        <div className="text-center py-20 text-gray-400 dark:text-gray-500">
          <p className="text-lg font-medium">No job matches yet</p>
          <p className="text-sm mt-1">
            Make sure your resume is uploaded and your preferences are set. The agent runs daily at the time you configured.
          </p>
        </div>
      )}

      <div className="space-y-4">
        {jobs.map((job) => (
          <div key={job.id} className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-200 dark:border-zinc-800 p-5 shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-semibold text-gray-900 dark:text-white truncate">{job.title}</h2>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[job.status]}`}>
                    {job.status}
                  </span>
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-400 mt-0.5">{job.company}</p>
                {job.salary_range && (
                  <p className="text-xs text-green-600 dark:text-green-400 mt-0.5">{job.salary_range}</p>
                )}
                {job.ai_analysis && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 line-clamp-2">{job.ai_analysis}</p>
                )}
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <span className="text-sm font-bold text-blue-600 dark:text-blue-400">
                  {Math.round(job.match_score * 100)}% match
                </span>
                <a
                  href={job.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  View Job
                </a>
              </div>
            </div>

            <div className="flex gap-2 mt-4 flex-wrap">
              {job.status === 'new' && (
                <>
                  <button
                    onClick={() => updateStatus(job.id, 'reviewed')}
                    className="text-xs px-3 py-1.5 rounded border border-gray-300 dark:border-zinc-700 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
                  >
                    Mark Reviewed
                  </button>
                  <button
                    onClick={() => updateStatus(job.id, 'rejected')}
                    className="text-xs px-3 py-1.5 rounded border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                  >
                    Reject
                  </button>
                </>
              )}
              {job.status === 'reviewed' && (
                <button
                  onClick={() => updateStatus(job.id, 'applied')}
                  className="text-xs px-3 py-1.5 rounded bg-green-600 text-white hover:bg-green-700 transition-colors"
                >
                  Mark Applied
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
