'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/utils/supabase/client';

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
  useEffect(() => { async function load() { const db = createClient(); const { data: { user } } = await db.auth.getUser(); if (!user) return; const { data, error } = await db.from('user_preferences').select('*').eq('user_id', user.id).single(); if (error) { setMessage(error.message); return; } if (data) { setKeywords((data.search_keywords || []).join(', ')); setLocations((data.target_locations || []).join(', ')); setSubreddits((data.subreddits || []).join(', ')); setDays(data.posted_within_days); setRemote(data.remote_preference); setTypes(data.employment_types || []); setTimezone(data.timezone); setTime(data.digest_time.slice(0, 5)); setActive(data.is_cron_active); setConnected(!!data.telegram_chat_id); } } void load(); }, []);
  const split = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);
  async function save(e: React.FormEvent) { e.preventDefault(); setMessage(''); try { new Intl.DateTimeFormat('en', { timeZone: timezone }); const db = createClient(); const { data: { user } } = await db.auth.getUser(); if (!user) throw new Error('Please sign in'); const { error } = await db.from('user_preferences').update({ search_keywords: split(keywords), target_locations: split(locations), subreddits: split(subreddits).map(s => s.replace(/^r\//i, '')), posted_within_days: days, remote_preference: remote, employment_types: types, timezone, digest_time: time, is_cron_active: active }).eq('user_id', user.id); if (error) throw error; setMessage('Preferences saved.'); } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not save preferences'); } }
  async function connect() { setMessage(''); const res = await fetch('/api/telegram/connect', { method: 'POST' }); const data = await res.json(); if (!res.ok) { setMessage(data.error); return; } window.open(data.url, '_blank', 'noopener,noreferrer'); setMessage('Press Start in Telegram, then refresh this page.'); }
  const input = 'w-full border rounded p-2 dark:bg-zinc-800';
  return <div className="max-w-2xl mx-auto p-6"><h1 className="text-3xl font-bold mb-4">Job preferences</h1><form onSubmit={save} className="space-y-4">
    <label className="block">Keywords, comma separated<input className={input} value={keywords} onChange={e => setKeywords(e.target.value)} /><span className="text-sm text-gray-500">A post must contain at least one keyword. Leave empty to see all hiring posts.</span></label>
    <label className="block">Locations, comma separated<input className={input} value={locations} onChange={e => setLocations(e.target.value)} /></label>
    <label className="block">Subreddits, comma separated (up to five)<input className={input} value={subreddits} onChange={e => setSubreddits(e.target.value)} /></label>
    <label className="block">Posted within days<input className={input} type="number" min="1" max="30" value={days} onChange={e => setDays(Number(e.target.value))} /></label>
    <label className="block">Work arrangement<select className={input} value={remote} onChange={e => setRemote(e.target.value)}><option value="any">Any</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">Onsite</option></select></label>
    <fieldset><legend>Employment type (none means any)</legend>{[['full_time','Full-time'],['internship','Internship'],['contract','Contract'],['freelance','Freelance']].map(([value,label]) => <label key={value} className="inline-flex mr-4 gap-1"><input type="checkbox" checked={types.includes(value)} onChange={e => setTypes(e.target.checked ? [...types,value] : types.filter(t => t !== value))} />{label}</label>)}</fieldset>
    <p className="text-sm text-gray-500">Posts with unknown location, work arrangement, or employment type remain visible for review.</p>
    <label className="block">Timezone (IANA)<input className={input} value={timezone} onChange={e => setTimezone(e.target.value)} /></label>
    <label className="block">Daily digest time<input className={input} type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
    <label className="block"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Enable daily digest</label>
    <button className="bg-blue-600 text-white rounded px-4 py-2">Save preferences</button>
  </form><div className="mt-6"><p>Telegram: {connected ? 'Connected' : 'Not connected'}</p><button type="button" onClick={connect} className="mt-2 border rounded px-4 py-2">{connected ? 'Reconnect Telegram' : 'Connect Telegram'}</button></div>{message && <p className="mt-4" role="status">{message}</p>}</div>;
}
