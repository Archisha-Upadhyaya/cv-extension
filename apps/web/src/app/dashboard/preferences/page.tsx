'use client';

import { useState, useEffect } from 'react';
import { createClient } from '@/utils/supabase/client';

export default function PreferencesPage() {
  const supabase = createClient();
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Preference States
  const [keywords, setKeywords] = useState('');
  const [locations, setLocations] = useState('');
  const [minSalary, setMinSalary] = useState('');
  const [cronTime, setCronTime] = useState('12:00:00');
  const [isActive, setIsActive] = useState(true);

  useEffect(() => {
    const fetchPreferences = async () => {
      setIsFetching(true);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return; // Will redirect to login in actual full implementation

        const { data, error } = await supabase
          .from('user_preferences')
          .select('*')
          .eq('user_id', user.id)
          .single();

        if (error && error.code !== 'PGRST116') throw error; // Ignore Row-not-found initially

        if (data) {
          setKeywords((data.search_keywords || []).join(', '));
          setLocations((data.target_locations || []).join(', '));
          setMinSalary(data.minimum_salary?.toString() || '');
          setCronTime(data.cron_time_utc || '12:00:00');
          setIsActive(data.is_cron_active ?? true);
        }
      } catch (err: any) {
        console.error('Error fetching preferences:', err);
      } finally {
        setIsFetching(false);
      }
    };

    fetchPreferences();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');
    setSuccess('');

    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error('Not authenticated');

      const keywordArray = keywords.split(',').map((k) => k.trim()).filter(Boolean);
      const locationArray = locations.split(',').map((l) => l.trim()).filter(Boolean);

      // We use .update() instead of .upsert() because the Row Level Security (RLS) policies 
      // only allow 'update', and the row is guaranteed to exist because our Supabase trigger 
      // automatically created it during sign-up!
      const { error: dbError } = await supabase.from('user_preferences').update({
        search_keywords: keywordArray,
        target_locations: locationArray,
        minimum_salary: minSalary ? parseInt(minSalary, 10) : null,
        cron_time_utc: cronTime,
        is_cron_active: isActive,
        updated_at: new Date().toISOString(),
      }).eq('user_id', user.id);

      if (dbError) throw dbError;
      setSuccess('Preferences saved successfully!');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  if (isFetching) {
    return <div className="p-6 text-gray-500">Loading your preferences...</div>;
  }

  return (
    <div className="max-w-2xl mx-auto p-6 bg-white dark:bg-zinc-900 rounded-xl shadow mt-10">
      <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-6">Autopilot Preferences</h1>
      <p className="text-gray-600 dark:text-gray-400 mb-6">
        Configure what the career agent looks for each day when it runs the cron job to find job matches.
      </p>

      <form onSubmit={handleSave} className="space-y-5">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Keywords (Comma separated)</label>
          <input
            type="text"
            className="w-full px-4 py-2 border rounded-md dark:bg-zinc-800 dark:border-zinc-700 dark:text-white"
            placeholder="e.g. Next.js, Frontend, PostgreSQL, Senior"
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Target Locations (Comma separated)</label>
          <input
            type="text"
            className="w-full px-4 py-2 border rounded-md dark:bg-zinc-800 dark:border-zinc-700 dark:text-white"
            placeholder="e.g. Remote, New York, London"
            value={locations}
            onChange={(e) => setLocations(e.target.value)}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Minimum Salary ($ USD)</label>
          <input
            type="number"
            className="w-full px-4 py-2 border rounded-md dark:bg-zinc-800 dark:border-zinc-700 dark:text-white"
            placeholder="e.g. 100000"
            value={minSalary}
            onChange={(e) => setMinSalary(e.target.value)}
          />
        </div>

        <div className="flex gap-4 items-center">
          <div className="flex-1">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Target Search Time (UTC)</label>
            <input
              type="time"
              className="w-full px-4 py-2 border rounded-md dark:bg-zinc-800 dark:border-zinc-700 dark:text-white"
              value={cronTime}
              onChange={(e) => setCronTime(e.target.value)}
            />
          </div>
          
          <div className="flex items-center space-x-2 mt-6">
            <input
              type="checkbox"
              id="isActive"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-5 h-5 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
            />
            <label htmlFor="isActive" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Agent Active
            </label>
          </div>
        </div>

        {error && <div className="text-red-500 text-sm mt-2">{error}</div>}
        {success && <div className="text-green-500 text-sm mt-2">{success}</div>}

        <button
          type="submit"
          disabled={isLoading}
          className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-6 rounded mt-4"
        >
          {isLoading ? 'Saving...' : 'Save Agent Preferences'}
        </button>
      </form>
    </div>
  );
}
