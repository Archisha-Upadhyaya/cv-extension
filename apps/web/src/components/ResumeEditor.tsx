'use client';

import { useEffect, useRef, useState } from 'react';
import type { ParsedResume, Project } from '@career-autopilot/shared';
import { resumeFileName } from '@/lib/fileName';

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const toHtml = (value: string) => value.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? `<b>${escapeHtml(part)}</b>` : escapeHtml(part))).join('');
function toMarkup(node: Node, bold = false): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent || '').replace(/\*\*/g, '').replace(/\u00a0/g, ' ');
    return bold && text.trim() ? text.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1**$2**$3') : text;
  }
  const element = node instanceof HTMLElement ? node : null;
  if (element?.tagName === 'BR') return ' ';
  const heavy = bold || !!element && (/^(B|STRONG)$/.test(element.tagName) || Number(element.style.fontWeight) >= 600 || element.style.fontWeight === 'bold');
  return [...node.childNodes].map(child => toMarkup(child, heavy)).join('');
}

/** Text that is edited in place, on the page. `late` reports the change when the user leaves the field. */
function Text({ value, onChange, label, className = '', late = false, bold = false }: { value: string | null | undefined; onChange: (value: string) => void; label: string; className?: string; late?: boolean; bold?: boolean }) {
  const element = useRef<HTMLSpanElement>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!element.current || shown.current === (value ?? '')) return;
    shown.current = value ?? '';
    element.current.innerHTML = toHtml(shown.current);
  }, [value]);
  function report() {
    if (!element.current) return;
    const markup = toMarkup(element.current).replace(/\*\*\*\*/g, '');
    const next = (bold ? markup : markup.replace(/\*\*/g, '')).replace(/\s+/g, ' ').trim();
    if (next === shown.current) return;
    shown.current = next;
    onChange(next);
  }
  return <span ref={element} contentEditable suppressContentEditableWarning role="textbox" tabIndex={0} aria-label={label} data-placeholder={label} spellCheck
    className={`resume-text ${className}`} onInput={late ? undefined : report} onBlur={report}
    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); if (!bold && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') e.preventDefault(); }}
    onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' ')); }} />;
}

function Controls({ index, count, what, move, remove }: { index: number; count: number; what: string; move: (to: number) => void; remove: () => void }) {
  return <span className="resume-controls">
    <button type="button" aria-label={`Move ${what} up`} disabled={index === 0} onClick={() => move(index - 1)}>↑</button>
    <button type="button" aria-label={`Move ${what} down`} disabled={index === count - 1} onClick={() => move(index + 1)}>↓</button>
    <button type="button" aria-label={`Remove ${what}`} onClick={remove}>✕</button>
  </span>;
}

const words = (value: string) => value.split(/,(?![^(]*\))/).map(v => v.trim()).filter(Boolean);

export default function ResumeEditor({ initial, fileSuffix, saveLabel, library = [], onSave, onDirty }: { initial: ParsedResume; fileSuffix: string; saveLabel: string; library?: Project[]; onSave: (resume: ParsedResume) => Promise<void>; onDirty?: (dirty: boolean) => void }) {
  const [resume, setResume] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = resume !== saved;

  /** Changes a copy, so that every edit is a new version. */
  function edit(change: (draft: ParsedResume) => void) {
    setMessage('');
    setResume(current => { const draft = structuredClone(current); change(draft); return draft; });
  }

  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function save() {
    setBusy(true);
    try { await onSave(resume); setSaved(resume); setMessage('Saved.'); }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Your changes were not saved'); }
    setBusy(false);
  }
  /** Typesets what is on the screen, saved or not. */
  async function download() {
    setBusy(true);
    setMessage('Making the PDF…');
    try {
      const response = await fetch('/api/resume/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(resume) });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'The PDF could not be made');
      const pages = Number(response.headers.get('x-resume-pages'));
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = resumeFileName(resume, fileSuffix);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      setMessage(pages > 2 ? `Downloaded. It has ${pages} pages; remove something to get back to two.` : 'Downloaded.');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'The PDF could not be made'); }
    setBusy(false);
  }

  const r = resume.resume;
  type Lists = 'education' | 'skills' | 'work' | 'projects' | 'certifications' | 'achievements';
  const controls = (key: Lists, index: number, what: string) => <Controls index={index} count={r[key].length} what={what}
    move={to => edit(d => { const list = d.resume[key] as unknown[]; list.splice(to, 0, ...list.splice(index, 1)); })} remove={() => edit(d => { (d.resume[key] as unknown[]).splice(index, 1); })} />;
  const add = (key: Lists, item: unknown, label: string) => <button type="button" className="resume-add" onClick={() => edit(d => { (d.resume[key] as unknown[]).push(item); })}>+ {label}</button>;
  const dates = (value: string) => { const [start_date = '', end_date = ''] = value.split(/\s+(?:-|–|—)\s+/); return { start_date, end_date }; };
  const range = (item: { start_date?: string | null; end_date?: string | null }) => [item.start_date, item.end_date].filter(Boolean).join(' – ');

  return <div className="resume-editor">
    <div className="resume-bar">
      <button type="button" className="resume-save" disabled={busy || !dirty} onClick={save}>{dirty ? saveLabel : 'Saved'}</button>
      <button type="button" disabled={busy || !dirty} onClick={() => { if (window.confirm('Undo every change since the last save?')) setResume(saved); }}>Undo changes</button>
      <button type="button" disabled={busy} onClick={download}>Download PDF</button>
      <span>Click any text to change it. Ctrl+B makes the selected part of a description bold.</span>
      {message && <strong role="status">{message}</strong>}
    </div>
      <div className="resume-paper">
        <div className="resume-head">
          <div>
            <h1><Text label="Your name" value={resume.full_name} onChange={v => edit(d => { d.full_name = v; })} /></h1>
            <p className="resume-headline"><Text label="Headline" value={resume.headline} onChange={v => edit(d => { d.headline = v; })} /></p>
            {resume.links.map((l, i) => <p key={i} className="resume-line"><Text label="Link, starting with https://" value={l.url} onChange={v => edit(d => { d.links[i].url = v; })} />
              <Controls index={i} count={resume.links.length} what="link" move={to => edit(d => { d.links.splice(to, 0, ...d.links.splice(i, 1)); })} remove={() => edit(d => { d.links.splice(i, 1); })} /></p>)}
            <button type="button" className="resume-add" onClick={() => edit(d => { d.links.push({ label: '', url: '' }); })}>+ Link</button>
          </div>
          <div className="resume-right">
            <p>Email : <Text label="Email" value={resume.email} onChange={v => edit(d => { d.email = v; })} /></p>
            <p>Mobile : <Text label="Mobile" value={resume.phone} onChange={v => edit(d => { d.phone = v; })} /></p>
          </div>
        </div>

        <h2>Education</h2>
        {r.education.map((e, i) => <div key={i} className="resume-entry">{controls('education', i, 'education')}
          <div className="resume-row"><b><Text label="School" value={e.institution} onChange={v => edit(d => { d.resume.education[i].institution = v; })} /></b><Text label="Place" value={e.location} onChange={v => edit(d => { d.resume.education[i].location = v; })} /></div>
          <div className="resume-row"><i><Text label="Degree" value={[e.degree, e.field && !(e.degree || '').includes(e.field) ? `(${e.field})` : ''].filter(Boolean).join(' ')} onChange={v => edit(d => { Object.assign(d.resume.education[i], { degree: v, field: '' }); })} /></i><i><Text late label="Start – End" value={range(e)} onChange={v => edit(d => { Object.assign(d.resume.education[i], dates(v)); })} /></i></div>
        </div>)}
        {add('education', { institution: '', location: '', degree: '', field: '', start_date: '', end_date: '', details: [] }, 'Education')}

        <h2>Skills Summary</h2>
        {r.skills.map((s, i) => <div key={i} className="resume-entry">{controls('skills', i, 'skill group')}
          <b><Text label="Group" value={s.category} onChange={v => edit(d => { d.resume.skills[i].category = v; })} /></b>: <Text late label="Skills, separated by commas" value={s.items.join(', ')} onChange={v => edit(d => { d.resume.skills[i].items = words(v); })} />
        </div>)}
        {add('skills', { category: '', items: [] }, 'Skill group')}

        <h2>Experience</h2>
        {r.work.map((w, i) => <div key={i} className="resume-entry">{controls('work', i, 'job')}
          <div className="resume-row"><b><Text label="Company" value={w.company} onChange={v => edit(d => { d.resume.work[i].company = v; })} /></b><Text label="Place" value={w.location} onChange={v => edit(d => { d.resume.work[i].location = v; })} /></div>
          <div className="resume-row"><i><Text label="Job title" value={w.title} onChange={v => edit(d => { d.resume.work[i].title = v; })} /></i><i><Text late label="Start – End" value={range(w)} onChange={v => edit(d => { Object.assign(d.resume.work[i], dates(v)); })} /></i></div>
          <ul>{w.bullets.map((b, j) => <li key={j}><Text bold label="What you did" value={b} onChange={v => edit(d => { d.resume.work[i].bullets[j] = v; })} />
            <Controls index={j} count={w.bullets.length} what="point" move={to => edit(d => { const l = d.resume.work[i].bullets; l.splice(to, 0, ...l.splice(j, 1)); })} remove={() => edit(d => { d.resume.work[i].bullets.splice(j, 1); })} /></li>)}
            <li><b>Tech Stack</b>: <Text late label="Technologies, separated by commas" value={(w.tech || []).join(', ')} onChange={v => edit(d => { d.resume.work[i].tech = words(v); })} /></li></ul>
          <button type="button" className="resume-add" onClick={() => edit(d => { d.resume.work[i].bullets.push(''); })}>+ Point</button>
        </div>)}
        {add('work', { company: '', location: '', title: '', start_date: '', end_date: '', bullets: [''], tech: [] }, 'Job')}

        <h2>Projects</h2>
        {r.projects.map((p, i) => <div key={i} className="resume-entry">{controls('projects', i, 'project')}
          <p><b><Text label="Project" value={p.name} onChange={v => edit(d => { d.resume.projects[i].name = v; })} />: <Text label="Kind, e.g. Full-Stack" value={p.tagline} onChange={v => edit(d => { d.resume.projects[i].tagline = v; })} /></b></p>
          <p><Text bold label="Description" value={p.description} onChange={v => edit(d => { d.resume.projects[i].description = v; })} />{(p.bullets || []).map((b, j) => <span key={j}> <Text bold label="Point" value={b} onChange={v => edit(d => { d.resume.projects[i].bullets = (d.resume.projects[i].bullets || []).flatMap((old, k) => (k === j ? (v ? [v] : []) : [old])); })} /></span>)}</p>
          <p><i>Tech Stack</i>: <b><Text late label="Technologies, separated by commas" value={(p.tech || []).join(', ')} onChange={v => edit(d => { d.resume.projects[i].tech = words(v); })} /></b></p>
          <p>Github Repository: <b><Text label="https://github.com/…" value={p.repo} onChange={v => edit(d => { d.resume.projects[i].repo = v; })} /></b> (<Text label="Year" value={p.period} onChange={v => edit(d => { d.resume.projects[i].period = v; })} />) Link: <b><Text label="https://…" value={p.url} onChange={v => edit(d => { d.resume.projects[i].url = v; })} /></b></p>
        </div>)}
        {add('projects', { name: '', tagline: '', description: '', tech: [], bullets: [], repo: '', url: '', period: '' }, 'Project')}
        {library.filter(p => !r.projects.some(have => have.name === p.name)).map(p => <button key={p.name} type="button" className="resume-add" style={{ marginLeft: 14 }} onClick={() => edit(d => { d.resume.projects.push(structuredClone(p)); })}>+ {p.name}</button>)}

        <h2>Certifications</h2>
        {r.certifications.map((c, i) => <div key={i} className="resume-entry">{controls('certifications', i, 'certification')}
          <div className="resume-row"><b><Text label="Certification" value={c.name} onChange={v => edit(d => { d.resume.certifications[i].name = v; })} /></b><Text label="Kind" value={c.kind} onChange={v => edit(d => { d.resume.certifications[i].kind = v; })} /></div>
          <div className="resume-row"><i><Text label="Issued by" value={c.issuer} onChange={v => edit(d => { d.resume.certifications[i].issuer = v; })} /></i><i><Text label="Date" value={c.date} onChange={v => edit(d => { d.resume.certifications[i].date = v; })} /></i></div>
        </div>)}
        {add('certifications', { name: '', kind: 'Online Certification Course', issuer: '', date: '' }, 'Certification')}

        <h2>Honors / Awards / Achievements</h2>
        <ul>{r.achievements.map((a, i) => <li key={i} className="resume-entry">{controls('achievements', i, 'achievement')}<Text bold label="Achievement. Make the title bold with Ctrl+B" value={a} onChange={v => edit(d => { d.resume.achievements[i] = v; })} /></li>)}</ul>
        {add('achievements', '**Title**: what you achieved', 'Achievement')}
      </div>
  </div>;
}
