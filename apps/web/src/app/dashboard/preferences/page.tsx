'use client';
import { useEffect, useState } from 'react';
import type { AutopilotSettings } from '@/lib/kit';
import { createClient } from '@/utils/supabase/client';

type Me = { email: string; emailReady: boolean; applyBlocker: string | null; applyFrom: string | null; telegramAvailable: boolean; autopilot: AutopilotSettings };

export default function PreferencesPage() {
  const [keywords, setKeywords] = useState('');
  const [locations, setLocations] = useState('');
  const [subreddits, setSubreddits] = useState('forhire, jobbit, developersIndia');
  const [days, setDays] = useState(3);
  const [remote, setRemote] = useState('any');
  const [types, setTypes] = useState<string[]>([]);
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [time, setTime] = useState('08:00');
  const [active, setActive] = useState(true);
  const [message, setMessage] = useState('');
  const [connected, setConnected] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [autopilot, setAutopilot] = useState<AutopilotSettings>({ enabled: false, minFit: 75, dailyCap: 3 });

  useEffect(() => {
    async function load() {
      const response = await fetch('/api/me'); // also creates a missing preferences row
      const account = await response.json();
      if (!response.ok) { setMessage(account.error); return; }
      setMe(account);
      setAutopilot(account.autopilot);
      const { data, error } = await createClient().from('user_preferences').select('*').maybeSingle();
      if (error) { setMessage(error.message); return; }
      if (!data) return;
      setKeywords((data.search_keywords || []).join(', ')); setLocations((data.target_locations || []).join(', ')); setSubreddits((data.subreddits || []).join(', '));
      setDays(data.posted_within_days); setRemote(data.remote_preference); setTypes(data.employment_types || []); setTimezone(data.timezone);
      setTime(data.digest_time.slice(0, 5)); setActive(data.is_cron_active); setConnected(!!data.telegram_chat_id);
    }
    load().catch(e => setMessage(e instanceof Error ? e.message : 'Could not load your preferences'));
  }, []);

  const split = (s: string) => [...new Set(s.split(',').map(x => x.trim()).filter(Boolean))];
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    try {
      try { new Intl.DateTimeFormat('en', { timeZone: timezone.trim() }); } catch { throw new Error(`"${timezone}" is not a known timezone. Example: Asia/Kolkata`); }
      if (!time) throw new Error('Choose a digest time');
      const db = createClient();
      const { data: { user } } = await db.auth.getUser();
      if (!user) throw new Error('Please sign in');
      const { data, error } = await db.from('user_preferences').update({
        search_keywords: split(keywords), target_locations: split(locations), subreddits: split(subreddits).map(s => s.replace(/^\/?r\//i, '')), posted_within_days: days,
        remote_preference: remote, employment_types: types, timezone: timezone.trim(), digest_time: time, is_cron_active: active, updated_at: new Date().toISOString(),
      }).eq('user_id', user.id).select('user_id');
      if (error) throw new Error(error.message);
      if (!data.length) throw new Error('Your preferences were not saved. Sign out, sign in again, and retry.');
      const settings = await db.auth.updateUser({ data: { autopilot } });
      if (settings.error) throw new Error(`Auto-apply settings were not saved: ${settings.error.message}`);
      setMessage('Preferences saved.');
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Could not save preferences'); }
  }
  async function connect() {
    setMessage('');
    const res = await fetch('/api/telegram/connect', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) { setMessage(data.error); return; }
    window.open(data.url, '_blank', 'noopener,noreferrer');
    setMessage('Press Start in Telegram, then refresh this page.');
  }

  const input = 'w-full border border-[#dfe6dd] rounded p-2 bg-white mt-1';
  const hint = 'text-sm text-[#5d7466]';
  return <div className="max-w-2xl mx-auto p-6"><h1 className="text-3xl font-bold mb-4">Job preferences</h1><form onSubmit={save} className="space-y-4">
    <label className="block">Keywords, comma separated<input className={input} value={keywords} onChange={e => setKeywords(e.target.value)} /><span className={hint}>A post must contain at least one keyword. Leave empty to match on your resume alone.</span></label>
    <label className="block">Locations, comma separated<input className={input} value={locations} onChange={e => setLocations(e.target.value)} /></label>
    <label className="block">Subreddits, comma separated (up to eight)<input className={input} value={subreddits} onChange={e => setSubreddits(e.target.value)} /><span className={hint}>The current Hacker News “Who is hiring?” thread is always searched too.</span></label>
    <label className="block">Reddit posts from the last (days)<input className={input} type="number" min="1" max="30" value={days} onChange={e => setDays(Number(e.target.value))} /></label>
    <label className="block">Work arrangement<select className={input} value={remote} onChange={e => setRemote(e.target.value)}><option value="any">Any</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">Onsite</option></select></label>
    <fieldset><legend>Employment type (none means any)</legend>{[['full_time', 'Full-time'], ['internship', 'Internship'], ['contract', 'Contract'], ['freelance', 'Freelance']].map(([value, label]) => <label key={value} className="inline-flex mr-4 gap-1"><input type="checkbox" checked={types.includes(value)} onChange={e => setTypes(e.target.checked ? [...types, value] : types.filter(t => t !== value))} />{label}</label>)}</fieldset>
    <p className={hint}>Posts with an unknown location, work arrangement or employment type stay visible for review.</p>

    {me && !me.applyBlocker && <fieldset className="border border-[#dfe6dd] rounded-lg p-4 space-y-3 bg-white"><legend className="font-semibold px-1">Auto-apply</legend>
      <label className="flex gap-2 items-start"><input type="checkbox" className="mt-1" checked={autopilot.enabled} onChange={e => setAutopilot({ ...autopilot, enabled: e.target.checked })} /><span>Email applications for me, without asking first</span></label>
      <p className={hint}>Sends your intro and tailored resume when a post asks for applications by email. It never sends when something needs you first (a video, a rate, a blank to fill in) or when the post looks like a scam. Reddit messages are filled in for you, but you press Send. For web forms you get the texts and the resume to paste and upload.</p>
      <div className="flex flex-wrap gap-4">
        <label>Minimum fit (%)<input className={input} type="number" min="50" max="100" value={autopilot.minFit} onChange={e => setAutopilot({ ...autopilot, minFit: Number(e.target.value) })} /></label>
        <label>Most per day<input className={input} type="number" min="1" max="10" value={autopilot.dailyCap} onChange={e => setAutopilot({ ...autopilot, dailyCap: Number(e.target.value) })} /></label>
      </div>
      <p className={hint}>Applications are sent from <strong>{me.applyFrom}</strong>.</p>
    </fieldset>}
    {me?.applyBlocker && <p className={hint}>Emails to employers open in your own mailbox, filled in, and you press Send. The server never sends them from another account.</p>}

    <fieldset className="border border-[#dfe6dd] rounded-lg p-4 space-y-3 bg-white"><legend className="font-semibold px-1">Daily digest and reminders</legend>
      <label className="flex gap-2"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Send me new matches and unfinished TODOs every day</label>
      <label className="block">Time<input className={input} type="time" value={time} onChange={e => setTime(e.target.value)} required /><span className={hint}>Sent at the first hourly check after this time.</span></label>
      <label className="block">Timezone<input className={input} value={timezone} onChange={e => setTimezone(e.target.value)} /></label>
      {me && <p className={hint}>{connected && me.telegramAvailable ? 'Delivered to Telegram.' : me.emailReady ? `Delivered to ${me.email}.` : 'Email sending is not set up on the server yet, so nothing is delivered.'}</p>}
      {me?.telegramAvailable && <button type="button" onClick={connect} className="border rounded px-4 py-2">{connected ? 'Reconnect Telegram' : 'Connect Telegram'}</button>}
    </fieldset>
    <button className="bg-[#214e3f] text-white rounded px-4 py-2">Save preferences</button>
  </form>{message && <p className="mt-4" role="status">{message}</p>}</div>;
}
