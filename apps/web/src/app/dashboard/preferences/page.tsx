'use client';

import { useState, useEffect } from 'react';
import { createClient } from '@/utils/supabase/client';

export default function PreferencesPage() {
  const supabase = createClient();
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [keywords, setKeywords] = useState('');
  const [locations, setLocations] = useState('');
  const [minSalary, setMinSalary] = useState('');
  const [cronTime, setCronTime] = useState('12:00');
  const [isActive, setIsActive] = useState(true);
  const [applyMode, setApplyMode] = useState<'auto' | 'ask'>('ask');
  const [whatsappPhone, setWhatsappPhone] = useState('');

  useEffect(() => {
    const fetchPreferences = async () => {
      setIsFetching(true);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const { data, error } = await supabase
          .from('user_preferences')
          .select('*')
          .eq('user_id', user.id)
          .single();

        if (error && error.code !== 'PGRST116') throw error;

        if (data) {
          setKeywords((data.search_keywords || []).join(', '));
          setLocations((data.target_locations || []).join(', '));
          setMinSalary(data.minimum_salary?.toString() || '');
          // cron_time_utc is stored as HH:MM:SS, <input type="time"> needs HH:MM
          setCronTime((data.cron_time_utc || '12:00:00').slice(0, 5));
          setIsActive(data.is_cron_active ?? true);
          setApplyMode(data.apply_mode ?? 'ask');
          setWhatsappPhone(data.whatsapp_phone || '');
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

      if (applyMode === 'auto' && !whatsappPhone) {
        throw new Error('A WhatsApp phone number is required even in auto mode (used for notifications).');
      }

      const keywordArray = keywords.split(',').map((k) => k.trim()).filter(Boolean);
      const locationArray = locations.split(',').map((l) => l.trim()).filter(Boolean);

      const { error: dbError } = await supabase.from('user_preferences').update({
        search_keywords: keywordArray,
        target_locations: locationArray,
        minimum_salary: minSalary ? parseInt(minSalary, 10) : null,
        cron_time_utc: cronTime + ':00',
        is_cron_active: isActive,
        apply_mode: applyMode,
        whatsapp_phone: whatsappPhone.trim() || null,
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
      <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">Autopilot Preferences</h1>
      <p className="text-gray-600 dark:text-gray-400 mb-6">
        Configure what the agent looks for daily and how it should apply.
      </p>

      <form onSubmit={handleSave} className="space-y-5">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Keywords (comma separated)</label>
          <input
            type="text"
            className="w-full px-4 py-2 border rounded-md dark:bg-zinc-800 dark:border-zinc-700 dark:text-white"
            placeholder="e.g. Next.js, Frontend, PostgreSQL, Senior"
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Target Locations (comma separated)</label>
          <input
            type="text"
            className="w-full px-4 py-2 border rounded-md dark:bg-zinc-800 dark:border-zinc-700 dark:text-white"
            placeholder="e.g. Remote, New York, London"
            value={locations}
            onChange={(e) => setLocations(e.target.value)}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Minimum Salary (USD)</label>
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
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Daily Search Time (UTC)</label>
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

        <hr className="border-gray-200 dark:border-zinc-700" />

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Apply Mode</label>
          <div className="space-y-2">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="radio"
                name="applyMode"
                value="ask"
                checked={applyMode === 'ask'}
                onChange={() => setApplyMode('ask')}
                className="mt-0.5"
              />
              <div>
                <span className="text-sm font-medium text-gray-800 dark:text-gray-200">Ask before applying</span>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Agent finds matching jobs and sends them to your WhatsApp. Reply "yes" to approve each application.
                </p>
              </div>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="radio"
                name="applyMode"
                value="auto"
                checked={applyMode === 'auto'}
                onChange={() => setApplyMode('auto')}
                className="mt-0.5"
              />
              <div>
                <span className="text-sm font-medium text-gray-800 dark:text-gray-200">Auto apply</span>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Agent applies automatically to all matched jobs and notifies you on WhatsApp after.
                </p>
              </div>
            </label>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            WhatsApp Phone Number
            <span className="text-red-500 ml-1">*</span>
          </label>
          <input
            type="tel"
            className="w-full px-4 py-2 border rounded-md dark:bg-zinc-800 dark:border-zinc-700 dark:text-white"
            placeholder="+14155238886 (E.164 format with country code)"
            value={whatsappPhone}
            onChange={(e) => setWhatsappPhone(e.target.value)}
          />
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            Used for job approval requests (ask mode) and application notifications.
          </p>
        </div>

        {error && <div className="text-red-500 text-sm mt-2">{error}</div>}
        {success && <div className="text-green-500 text-sm mt-2">{success}</div>}

        <button
          type="submit"
          disabled={isLoading}
          className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-6 rounded mt-4 disabled:opacity-50"
        >
          {isLoading ? 'Saving...' : 'Save Preferences'}
        </button>
      </form>
    </div>
  );
}
