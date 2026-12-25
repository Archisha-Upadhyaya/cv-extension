'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Account } from './data';
import { applicationBody, isOpen, needsLink, pasteText, redditComposeUrl, resumeText, type Kit, type Requirement } from '@/lib/kit';

export type JobStatus = 'new' | 'reviewed' | 'rejected' | 'applied';
export type Job = {
  id: string; title: string; company: string; url: string; ai_analysis: string | null; status: JobStatus; created_at: string; salary_range: string | null;
  job_postings: { source: string; raw: { title?: string; channel?: string } | null; posted_at: string; location: string | null; remote_type: string | null; employment_type: string | null; description: string | null } | null;
  kit: Kit | null;
};

const button = 'border border-[#cfdacd] bg-white rounded-md px-3 py-1.5 text-sm hover:bg-[#f1f6ee] disabled:opacity-50';
const primary = 'bg-[#214e3f] text-white rounded-md px-3 py-1.5 text-sm font-semibold hover:bg-[#173d34] disabled:opacity-50';

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [state, setState] = useState('');
  return <button type="button" className={button} disabled={!text} onClick={async () => {
    try { await navigator.clipboard.writeText(text); setState('Copied'); } catch { setState('Copy failed'); }
    setTimeout(() => setState(''), 1500);
  }}>{state || label}</button>;
}

function EditableText({ value, rows, label, onSave, onDirty }: { value: string; rows: number; label: string; onSave: (value: string) => Promise<boolean>; onDirty: (label: string, dirty: boolean) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = draft !== null && draft !== value;
  return <div>
    <textarea aria-label={label} className="w-full border border-[#dfe6dd] rounded-md p-3 text-sm bg-white leading-relaxed" rows={rows} value={draft ?? value} onChange={e => { setDraft(e.target.value); onDirty(label, e.target.value !== value); }} />
    <div className="flex gap-2 mt-1">
      <CopyButton text={draft ?? value} />
      {changed && <button type="button" className={primary} disabled={saving} onClick={async () => { setSaving(true); if (await onSave(draft)) { setDraft(null); onDirty(label, false); } setSaving(false); }}>{saving ? 'Saving…' : 'Save changes'}</button>}
    </div>
  </div>;
}

function LinkField({ value, label, onSave }: { value: string; label: string; onSave: (value: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState(value);
  return <div className="flex gap-2 mt-3">
    <input type="url" aria-label={`Link to ${label}`} placeholder="Link to your finished version, e.g. an unlisted YouTube video" className="flex-1 border border-[#dfe6dd] rounded-md px-3 py-1.5 text-sm bg-white" value={draft} onChange={e => setDraft(e.target.value)} />
    <button type="button" className={button} disabled={draft === value} onClick={() => onSave(draft)}>Save link</button>
  </div>;
}

export default function JobCard({ job, full = false, resumeUnsaved = false, account: { applyBlocker, applyFrom, googleDrafts }, onChange, onStatus }: {
  job: Job; full?: boolean; resumeUnsaved?: boolean; account: Account; onChange: () => Promise<void>; onStatus: (id: string, status: JobStatus) => Promise<void>;
}) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [texts, setTexts] = useState<string[]>([]);
  const unsaved = resumeUnsaved ? [...texts, 'the resume'] : texts;
  const onDirty = (label: string, dirty: boolean) => setTexts(list => [...list.filter(l => l !== label), ...(dirty ? [label] : [])]);
  const { kit, job_postings: posting } = job;

  async function call(name: string, path: string, method: string, body?: unknown): Promise<boolean> {
    setBusy(name);
    setError('');
    try {
      const response = await fetch(`/api/jobs/${job.id}/${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const result = await response.json().catch(() => ({ error: `The server did not answer properly (HTTP ${response.status})` }));
      if (!response.ok) throw new Error(result.error);
      await onChange();
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); return false; }
    finally { setBusy(''); }
  }
  /** Opens the email in a new tab. The file is fetched here, because navigating to a download would cancel that tab. */
  function openEmail(withFile: boolean) {
    setError('');
    const tab = window.open(`/api/jobs/${job.id}/compose${withFile ? '' : '?plain=1'}`, '_blank');
    if (!tab) { setError('Your browser blocked the new tab. Allow pop-ups for this site and click again.'); return; }
    if (!withFile) void downloadResume();
  }
  async function downloadResume() {
    try {
      const response = await fetch(`/api/jobs/${job.id}/resume`);
      if (!response.ok) throw new Error(await response.text());
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') || '')?.[1] || 'Resume.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch (e) { setError(e instanceof Error ? e.message : 'The resume could not be downloaded'); }
  }
  const patch = (body: unknown) => call('save', 'kit', 'PATCH', body);
  const applied = job.status === 'applied';
  const redditUrl = kit?.built ? redditComposeUrl(kit) : '';
  const facts = [posting?.location, posting?.remote_type, posting?.employment_type?.replace('_', ' '), job.salary_range].filter(Boolean).join(' · ');

  function requirement(item: Requirement, index: number) {
    const isIntro = item.type === 'intro';
    const needs = isOpen(item);
    const external = needsLink(item.type);
    return <li key={index} className={`rounded-lg border p-4 ${needs ? 'border-[#ead9a8] bg-[#fdf9ec]' : 'border-[#e5ebe4] bg-[#fbfcfa]'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-sm">{item.label}</strong>
        {item.todo && <span className="text-xs font-bold text-[#8a6410]">{item.done ? 'DONE' : 'TODO, reminded daily until done'}</span>}
        {external && !item.todo && needs && <span className="text-xs font-bold text-[#8a6410]">YOU NEED TO MAKE THIS</span>}
        {!external && needs && kit?.built && <span className="text-xs font-bold text-[#8a6410]">FILL IN THE [BLANKS]</span>}
      </div>
      {item.detail && <p className="text-xs text-[#5d7466] mt-1">{item.detail}</p>}
      <div className="mt-3">
        {isIntro && kit && <>
          <EditableText key={`s${kit.subject}`} label="Subject" value={kit.subject} rows={1} onDirty={onDirty} onSave={subject => patch({ subject })} />
          <div className="mt-3"><EditableText key={kit.message} label="Intro message" value={kit.message} rows={10} onDirty={onDirty} onSave={message => patch({ message })} /></div>
        </>}
        {item.type === 'resume' && <button type="button" className={primary} onClick={downloadResume}>Download tailored resume (PDF)</button>}
        {item.type === 'resume' && kit?.built && !applied && <a className={`${button} inline-block ml-2`} href="#resume">Edit this resume</a>}
        {item.type === 'resume' && kit && <span className="ml-2"><CopyButton text={resumeText(kit)} label="Copy resume as text" /></span>}
        {!isIntro && item.type !== 'resume' && <>
          {item.type === 'video_intro' && <p className="text-xs text-[#5d7466] mb-1">Speech to read on camera:</p>}
          <EditableText key={item.content} label={item.label} value={item.content} rows={item.content.length > 300 ? 8 : 3} onDirty={onDirty} onSave={content => patch({ requirement: index, content })} />
        </>}
        {item.type === 'work_sample' && <p className="text-xs text-[#5d7466] mt-1">This is a suggested plan. Only your link is sent.</p>}
        {external && <LinkField key={item.link} value={item.link || ''} label={item.label} onSave={link => patch({ requirement: index, link })} />}
        {item.todo && <label className="flex items-center gap-2 text-sm mt-3"><input type="checkbox" checked={item.done} disabled={!!busy} onChange={e => patch({ requirement: index, done: e.target.checked })} /> Done, stop reminding me</label>}
      </div>
    </li>;
  }

  return <article id={`job-${job.id}`} className="bg-white border border-[#e0e7de] rounded-xl p-5 scroll-mt-6">
    <div className="flex justify-between gap-3">
      {full ? <h1 className="font-bold text-2xl">{job.title} · {job.company}</h1> : <h2 className="font-semibold text-lg"><Link href={`/dashboard/jobs/${job.id}`} target="_blank" className="hover:underline">{job.title} · {job.company}</Link></h2>}
      {kit && <span className="text-sm font-bold whitespace-nowrap text-[#37694c]">{kit.fitScore}% fit</span>}
    </div>
    <p className="text-sm text-[#5d7466]"><strong>{posting?.raw?.channel || posting?.source || 'Earlier match'}</strong>{posting?.raw?.title && ` · “${posting.raw.title.slice(0, 120)}”`} · Posted {posting?.posted_at ? new Date(posting.posted_at).toLocaleDateString() : 'date unknown'}{facts && ` · ${facts}`}</p>
    {kit?.tldr && <p className="mt-3 text-sm"><strong>TL;DR:</strong> {kit.tldr}</p>}
    {(kit?.fit || job.ai_analysis) && <p className="mt-2 text-sm"><strong>Why it fits you:</strong> {kit?.fit || job.ai_analysis}</p>}
    {!!kit?.gaps.length && <p className="mt-2 text-sm"><strong>Not on your resume:</strong> {kit.gaps.join('; ')}</p>}
    {!!kit?.redFlags.length && <p className="mt-2 text-sm text-[#9a3412]"><strong>Be careful:</strong> {kit.redFlags.join('; ')}</p>}
    <div className="flex flex-wrap gap-2 mt-4 items-center">
      {!full && <Link className={primary} href={`/dashboard/jobs/${job.id}`} target="_blank">Open job: email and resume</Link>}
      <a className={button} href={job.url} target="_blank" rel="noopener noreferrer">Original post</a>
      {!applied && kit?.built && kit.apply.method === 'email' && <button type="button" className={primary} disabled={!!unsaved.length} onClick={() => openEmail(googleDrafts)}>Open email to {kit.apply.email}</button>}
      {!applied && kit?.built && kit.apply.method === 'email' && googleDrafts && <button type="button" className={button} disabled={!!unsaved.length} onClick={() => openEmail(false)}>Open without the file</button>}
      {!applied && kit?.built && kit.apply.method === 'email' && !applyBlocker && <button type="button" className={button} disabled={!!busy || !!unsaved.length || kit.send.state === 'sending'} onClick={() => {
        const missing = kit.requirements.filter(isOpen).map(r => r.label).join(', ');
        if (window.confirm(`Send your intro and tailored resume to ${kit.apply.email}, from ${applyFrom}?${missing ? `\n\nStill missing: ${missing}` : ''}`)) void call('apply', 'apply', 'POST', {});
      }}>{busy === 'apply' ? 'Sending…' : 'Send it for me'}</button>}
      {!applied && redditUrl && kit?.apply.method !== 'email' && <a className={primary} href={redditUrl} target="_blank" rel="noopener noreferrer">Open Reddit message, filled in</a>}
      {!applied && kit?.apply.url && <a className={button} href={kit.apply.url} target="_blank" rel="noopener noreferrer">Application form</a>}
      {applied ? <span className="text-sm font-bold text-[#37694c]">Applied</span> : <button type="button" className={button} disabled={!!busy} onClick={() => call('manual', 'apply', 'POST', { manual: true })}>I applied myself</button>}
      {job.status !== 'rejected' && !applied && <button type="button" className={button} disabled={!!busy} onClick={() => onStatus(job.id, 'rejected')}>Not interested</button>}
      {job.status === 'rejected' && <button type="button" className={button} disabled={!!busy} onClick={() => onStatus(job.id, 'reviewed')}>Restore</button>}
    </div>
    {!applied && kit?.built && kit.apply.method === 'email' && <p className="text-xs text-[#5d7466] mt-2">{googleDrafts ? 'Opens a finished draft in your Gmail with the resume attached. Press Send, then click “I applied myself”.' : 'Opens a filled-in email in your own mailbox and downloads the resume: drag it into the email, press Send, then click “I applied myself”.'}</p>}
    {kit?.removed && <p className="text-sm mt-2 text-[#9a3412]"><strong>The post was removed</strong> by the moderators, Reddit or its author. It may be spam, so check before you contact them.</p>}
    {!!unsaved.length && <p className="text-xs text-[#8a6410] mt-2">Save your changes to {unsaved.join(', ')} before sending.</p>}
    {!!kit?.review && !applied && <p className="text-sm mt-2 text-[#8a6410]">Read the intro before sending: {kit.review}. <button type="button" className="underline" disabled={!!busy} onClick={() => patch({ reviewed: true })}>It is correct</button></p>}
    {kit?.send.state === 'sent' && <p className="text-sm mt-2">{kit.send.by === 'auto' ? 'Applied for you' : 'Sent'} to {kit.send.to} on {new Date(kit.send.at!).toLocaleString()}.</p>}
    {kit?.send.state === 'sending' && <p className="text-sm mt-2 text-[#9a3412]">An application to {kit.send.to} was started, but it was not confirmed. Check your Sent folder before contacting them again. {!applied && <button type="button" className="underline" disabled={!!busy} onClick={() => patch({ retrySend: true })}>It was not sent, let me try again</button>}</p>}
    {(kit?.send.state === 'failed' || kit?.send.state === 'held') && kit.send.note && !applied && <p className="text-sm mt-2 text-[#8a6410]">{kit.send.state === 'failed' ? 'Sending failed' : 'Not sent automatically'}: {kit.send.note}</p>}
    {error && <p role="alert" className="text-sm mt-2 text-[#b91c1c]">{error}</p>}

    {kit && !full && <p className="text-sm mt-3"><strong>Required:</strong> {kit.requirements.map(r => `${r.label}${isOpen(r) ? ' (needs you)' : ''}`).join(', ')}</p>}
    {kit && full && <div className="mt-5">
      <h3 className="font-semibold">Required: {kit.requirements.map(r => r.label).join(', ')}</h3>
      {kit.apply.instructions && <p className="text-sm mt-3"><strong>How to apply:</strong> {kit.apply.instructions}</p>}
      {kit.built ? <>
        <ul className="space-y-3 mt-3">{kit.requirements.map(requirement)}</ul>
        <div className="flex flex-wrap gap-2 mt-3">
          <CopyButton text={applicationBody(kit)} label="Copy intro and answers" />
          <CopyButton text={pasteText(kit)} label="Copy everything with resume (for Reddit)" />
          {!applied && <button type="button" className={button} disabled={!!busy} onClick={() => { if (window.confirm('Write this application again? Your edits to the texts and the resume will be replaced.')) void call('build', 'kit', 'POST'); }}>{busy === 'build' ? 'Writing…' : 'Write again'}</button>}
        </div>
      </> : <button type="button" className={`${primary} mt-3`} disabled={!!busy} onClick={() => call('build', 'kit', 'POST')}>{busy === 'build' ? 'Preparing, about 15 seconds…' : 'Prepare intro and tailored resume'}</button>}
    </div>}
    {full && <details className="mt-4"><summary className="cursor-pointer text-sm">Full post</summary><p className="whitespace-pre-wrap text-sm mt-2 break-words">{posting?.description || 'The post has no text. Open the original.'}</p></details>}
  </article>;
}
