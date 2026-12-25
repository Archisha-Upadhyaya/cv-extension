'use client';

import { useState } from 'react';
import type { ParsedResume } from '@career-autopilot/shared';
import { mergeProjects, type Suggestion } from '@/lib/github';

type Result = { login: string; checked: number; unread: number; privateIncluded: boolean; suggestions: Suggestion[] };

export default function GitHubImport({ resume, onSave }: { resume: ParsedResume; onSave: (resume: ParsedResume) => Promise<boolean> }) {
  const [username, setUsername] = useState(() => resume.links.find(l => /github\.com/i.test(l.url))?.url ?? '');
  const [token, setToken] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function check() {
    setBusy(true);
    setResult(null);
    setMessage('Reading your repositories. This can take a minute…');
    try {
      const response = await fetch('/api/github/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, token }) });
      const data = await response.json().catch(() => ({ error: 'The server took too long. Try again.' }));
      if (!response.ok) throw new Error(data.error);
      setResult(data);
      setChosen((data as Result).suggestions.filter(s => !s.shared).map(s => s.repo));
      setToken('');
      setMessage(`Read ${data.checked} repositories${data.privateIncluded ? ', including private ones' : ' (public only)'}.${data.unread ? ` ${data.unread} could not be covered this time.` : ''}`);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'GitHub could not be read'); }
    setBusy(false);
  }
  async function add() {
    if (!result) return;
    setBusy(true);
    const picked = result.suggestions.filter(s => chosen.includes(s.repo));
    if (await onSave(mergeProjects(resume, picked, result.login))) {
      setMessage(`Saved. ${picked.filter(s => s.sameAs === null).length} projects added, ${picked.filter(s => s.sameAs !== null).length} updated.`);
      setResult(null);
    } else setMessage('Your profile was not saved. Try again.');
    setBusy(false);
  }

  const input = 'w-full border border-[#dfe6dd] rounded-md p-2 mt-1 bg-white text-[#1b3028]';
  return <div className="profile-upload-card">
    <div className="card-kicker">YOUR GITHUB</div>
    <h2>Add your projects.</h2>
    <p>Reads your repositories and suggests projects for your profile. You choose what is added.</p>
    <div className="space-y-3 mb-4">
      <label className="block text-sm">GitHub username or profile link<input className={input} value={username} onChange={e => setUsername(e.target.value)} placeholder="https://github.com/your-name" /></label>
      <label className="block text-sm">Token, only needed for private repositories<input className={input} type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} placeholder="github_pat_…" /></label>
      <p className="text-xs text-[#5d7466]"><a className="underline" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Create a token</a> with access to all repositories and read-only permission for Contents. It is used for this check and not stored. Descriptions and READMEs, including private ones, are sent to Google Gemini to be summarised.</p>
      <button type="button" onClick={check} disabled={busy || !username.trim()} className="bg-[#214e3f] text-white font-bold py-2 px-6 rounded disabled:opacity-50">{busy && !result ? 'Checking…' : 'Check my projects'}</button>
    </div>
    {message && <p role="status" className="text-sm my-3">{message}</p>}
    {result && !result.suggestions.length && <p className="text-sm">Nothing found that says enough about itself to list. A README helps.</p>}
    {result && !!result.suggestions.length && <>
      <ul className="space-y-2">{result.suggestions.map(s => <li key={s.repo} className="border border-[#e0e7de] rounded-lg p-3 bg-white">
        <label className="flex gap-3 items-start"><input type="checkbox" className="mt-1" checked={chosen.includes(s.repo)} onChange={e => setChosen(e.target.checked ? [...chosen, s.repo] : chosen.filter(r => r !== s.repo))} />
          <span className="text-sm min-w-0"><strong>{s.project.name}</strong>
            {s.private && <span className="ml-2 text-xs font-bold text-[#8a6410]">PRIVATE, added without a link</span>}
            {s.shared && <span className="ml-2 text-xs font-bold text-[#8a6410]">NOT YOUR REPOSITORY, tick if you worked on it</span>}
            <span className="block text-[#5d7466] break-words">{s.repo}</span>
            {s.sameAs !== null ? <span className="block mt-1">Already on your profile as “{resume.resume.projects[s.sameAs]?.name}”. Adds the link and missing technologies.</span> : <>
              <span className="block mt-1">{s.project.description}</span>
              {!!s.project.tech?.length && <span className="block mt-1 text-[#5d7466]">{s.project.tech.join(', ')}</span>}
              {(s.project.bullets || []).map(b => <span key={b} className="block mt-1">• {b}</span>)}
            </>}
          </span></label>
      </li>)}</ul>
      <button type="button" onClick={add} disabled={busy || !chosen.length} className="mt-4 bg-[#214e3f] text-white font-bold py-2 px-6 rounded disabled:opacity-50">{busy ? 'Saving…' : `Add ${chosen.length} to my profile`}</button>
    </>}
  </div>;
}
