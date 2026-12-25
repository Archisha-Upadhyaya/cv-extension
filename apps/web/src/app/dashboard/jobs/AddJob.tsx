'use client';

import { useState } from 'react';

/** For posts the user finds themselves, for example on Reddit. */
export default function AddJob({ onAdded }: { onAdded: () => Promise<void> }) {
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [added, setAdded] = useState('');
  const [busy, setBusy] = useState(false);

  async function add() {
    setBusy(true);
    setAdded('');
    setStatus('Reading the post…');
    try {
      const response = await fetch('/api/jobs/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, text }) });
      const result = await response.json().catch(() => ({ error: 'The server took too long. Try again.' }));
      if (!response.ok) throw new Error(result.error);
      if (!result.existing) {
        setStatus('Writing your email and resume. This can take a minute…');
        await fetch(`/api/jobs/${result.id}/kit`, { method: 'POST' }).catch(() => null); // the job page offers this again if it fails
      }
      setAdded(result.id);
      setStatus(result.existing ? 'You already added this post.' : 'Ready.');
      setUrl('');
      setText('');
      await onAdded();
    } catch (e) { setStatus(e instanceof Error ? e.message : 'The job could not be added'); }
    setBusy(false);
  }
  const input = 'w-full border border-[#dfe6dd] rounded-md p-2 mt-1 bg-white text-sm';
  return <details className="bg-white border border-[#e0e7de] rounded-xl p-4 my-4">
    <summary className="cursor-pointer font-semibold text-sm">Found a post yourself? Add it</summary>
    <p className="text-sm text-[#5d7466] mt-2">Works for Reddit and any other site. Copy the title and text of the post, and include “u/name” of the author so that a Reddit message can be addressed.</p>
    <label className="block text-sm mt-3">Link<input className={input} type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.reddit.com/r/forhire/comments/…" /></label>
    <label className="block text-sm mt-3">Text of the post<textarea className={input} rows={6} value={text} onChange={e => setText(e.target.value)} /></label>
    <button type="button" className="mt-3 bg-[#214e3f] text-white rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-50" disabled={busy || !url.trim() || text.trim().length < 40} onClick={add}>{busy ? 'Working…' : 'Prepare my application'}</button>
    {status && <p role="status" className="text-sm mt-3">{status} {added && <a className="underline font-semibold" href={`/dashboard/jobs/${added}`} target="_blank" rel="noopener noreferrer">Open the job</a>}</p>}
  </details>;
}
