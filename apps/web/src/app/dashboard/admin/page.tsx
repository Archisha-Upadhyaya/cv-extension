'use client';

import { useEffect, useState } from 'react';

type Account = { id: string; email: string; confirmed: boolean; admin: boolean; createdAt: string; lastSignIn: string | null; status: 'pending' | 'approved' | 'blocked'; requestedAt: string | null; tokenLimit: number; tokensToday: number };
const LABEL = { pending: 'Waiting for approval', approved: 'Approved', blocked: 'Blocked' };
const order = (a: Account) => (a.admin ? 3 : a.status === 'pending' ? (a.requestedAt ? 0 : 1) : 2);
const button = 'border border-[#cfdacd] bg-white rounded-md px-3 py-1.5 text-sm hover:bg-[#f1f6ee] disabled:opacity-50';

export default function AdminPage() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    async function load() {
      const response = await fetch('/api/admin/users');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setAccounts((result.users as Account[]).sort((a, b) => order(a) - order(b)));
    }
    load().catch(e => setMessage(e instanceof Error ? e.message : 'Could not load the accounts'));
  }, []);

  async function change(account: Account, values: { status?: 'approved' | 'blocked'; tokenLimit?: number }) {
    setBusy(account.id);
    setMessage('');
    try {
      const response = await fetch('/api/admin/users', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: account.id, ...values }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setAccounts(list => (list || []).map(a => (a.id === account.id ? result.user : a)));
      setLimits(old => Object.fromEntries(Object.entries(old).filter(([id]) => id !== account.id)));
      setMessage(`Saved ${account.email}.`);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'The change was not saved'); }
    setBusy('');
  }

  return <div className="max-w-4xl mx-auto p-6">
    <h1 className="text-3xl font-bold">Accounts</h1>
    <p className="text-sm text-[#5d7466] mt-2">Nobody can use the app until you approve them. The limit is the number of AI tokens an account may use per day; it resets at midnight UTC. A daily run of ten jobs used about 47,000 when measured.</p>
    {message && <p role="status" className="text-sm my-4">{message}</p>}
    {!accounts && !message && <p className="my-4">Loading…</p>}
    <ul className="space-y-3 mt-5">{(accounts || []).map(a => <li key={a.id} className="bg-white border border-[#e0e7de] rounded-xl p-4">
      <div className="flex flex-wrap justify-between gap-2">
        <strong className="break-all">{a.email}</strong>
        <span className={`text-sm font-bold ${a.admin || a.status === 'approved' ? 'text-[#37694c]' : a.status === 'blocked' ? 'text-[#9a3412]' : 'text-[#8a6410]'}`}>{a.admin ? 'Admin (you)' : LABEL[a.status]}</span>
      </div>
      <p className="text-sm text-[#5d7466] mt-1">Joined {new Date(a.createdAt).toLocaleDateString()} · {a.lastSignIn ? `Last sign-in ${new Date(a.lastSignIn).toLocaleString()}` : 'Never signed in'}{!a.confirmed && ' · Email not confirmed'}</p>
      <p className="text-sm mt-1">{a.tokensToday.toLocaleString()} {a.admin ? 'tokens used today, no limit' : `of ${a.tokenLimit.toLocaleString()} tokens used today`}</p>
      {!a.admin && <div className="flex flex-wrap gap-2 mt-3 items-center">
        {a.status !== 'approved' && <button type="button" className="bg-[#214e3f] text-white rounded-md px-3 py-1.5 text-sm font-semibold disabled:opacity-50" disabled={!!busy} onClick={() => change(a, { status: 'approved' })}>Approve</button>}
        {a.status !== 'blocked' && <button type="button" className={button} disabled={!!busy} onClick={() => change(a, { status: 'blocked' })}>Block</button>}
        <label className="text-sm flex items-center gap-2 ml-auto">Daily limit<input type="number" min="0" step="10000" className="w-32 border border-[#dfe6dd] rounded-md px-2 py-1.5" value={limits[a.id] ?? a.tokenLimit} onChange={e => setLimits({ ...limits, [a.id]: e.target.value })} /></label>
        <button type="button" className={button} disabled={!!busy || !limits[a.id] || Number(limits[a.id]) === a.tokenLimit} onClick={() => change(a, { tokenLimit: Number(limits[a.id]) })}>Save limit</button>
      </div>}
    </li>)}</ul>
  </div>;
}
