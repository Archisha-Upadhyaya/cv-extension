// Digest content. Pure functions with no framework imports, so they can be tested directly.
import { isOpen, openTodos, type Kit } from './kit.ts';

export type DigestJob = { id: string; title: string; company: string; url: string; status: string; kit: Kit | null; analysis: string | null; found: string; compose: string; plain?: string };
export type Digest = { subject: string; text: string; html: string };

const cut = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const safeUrl = (value: string) => (/^https?:\/\//i.test(value) ? value : '#');

function nextStep(job: DigestJob): string {
  const kit = job.kit;
  if (!kit) return 'Open the original post to apply.';
  if (kit.send.state === 'sent') return `Applied for you by email to ${kit.send.to}.`;
  if (kit.send.state === 'sending') return `An application to ${kit.send.to} was started. Check your Sent folder before applying again.`;
  if (kit.send.state === 'failed') return `Sending failed: ${cut(kit.send.note || 'unknown error', 120)} Send it from the job page.`;
  const how = { email: job.plain ? `Open the finished email to ${kit.apply.email} and press Send` : `Open the email to ${kit.apply.email}, attach the resume and press Send`, reddit_dm: 'Send it as a Reddit message (filled in for you)', comment: 'Reply to the post', link: 'Apply through their form', unknown: 'Check the post for how to apply' }[kit.apply.method];
  return kit.send.state === 'held' && kit.send.note ? `${how}. Not sent automatically: ${kit.send.note}.` : `${how}.`;
}

function jobParts(job: DigestJob) {
  return {
    name: `${cut(job.title, 100)} · ${cut(job.company, 60)}`,
    found: cut(job.found, 200),
    fitLabel: job.kit ? ` (${job.kit.fitScore}% fit)` : '',
    tldr: cut(job.kit?.tldr || 'See the original post.', 300),
    fit: cut(job.kit?.fit || job.analysis || 'No explanation available.', 350),
    required: (job.kit?.requirements || []).map(r => cut(r.label, 60) + (isOpen(r) ? ' (needs you)' : '')).join(', ') || 'Not stated',
    flags: (job.kit?.redFlags || []).slice(0, 2).map(f => cut(f, 150)).join('; '),
    next: nextStep(job),
    materials: job.kit?.built ? 'Your intro and tailored resume' : 'Prepare your intro and tailored resume',
  };
}

/** Builds the digest, or returns null when there is nothing to say. `todoJobs` are repeated until the user marks them done. */
export function buildDigest(jobs: DigestJob[], todoJobs: DigestJob[], origin: string, dateLabel: string): Digest | null {
  const todos = todoJobs.flatMap(job => (job.kit ? openTodos(job.kit).map(todo => ({ job, todo })) : []));
  if (!jobs.length && !todos.length) return null;
  const page = (job: DigestJob) => `${origin}/dashboard/jobs?job=${job.id}`;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const headline = [jobs.length ? count(jobs.length, 'new match').replace('matchs', 'matches') : '', todos.length ? count(todos.length, 'TODO') : ''].filter(Boolean).join(' and ');

  const text: string[] = [`Career Autopilot: ${headline}`];
  if (todos.length) {
    text.push('TODO (repeated daily until you mark it done)');
    for (const { job, todo } of todos) { const p = jobParts(job); text.push([`[ ] ${cut(todo.label, 100)} for ${p.name}`, ...(todo.detail ? [`Asked for: ${cut(todo.detail, 200)}`] : []), `Post: ${job.url}`, `TL;DR: ${p.tldr}`, `Why it fits you: ${p.fit}`, `Script and mark as done: ${page(job)}`].join('\n')); }
  }
  if (jobs.length) text.push('NEW MATCHES');
  jobs.forEach((job, i) => {
    const p = jobParts(job);
    text.push([`${i + 1}. ${p.name}${p.fitLabel}`, `Found in: ${p.found}`, `Post: ${job.url}`, `TL;DR: ${p.tldr}`, `Why it fits you: ${p.fit}`, `Required: ${p.required}`, ...(p.flags ? [`Be careful: ${p.flags}`] : []), `Next: ${p.next}`, `${p.materials}: ${page(job)}`].join('\n'));
  });
  text.push(`Change or stop these emails: ${origin}/dashboard/preferences`);

  const link = (href: string, label: string) => `<a href="${esc(safeUrl(href))}" style="color:#214e3f;font-weight:bold">${esc(label)}</a>`;
  const row = (label: string, value: string) => `<p style="margin:6px 0 0;font-size:14px;line-height:1.5"><b>${label}</b> ${esc(value)}</p>`;
  const card = (inner: string, background = '#ffffff') => `<tr><td style="padding:16px 18px;background:${background};border:1px solid #dfe6dd;border-radius:8px">${inner}</td></tr><tr><td style="height:12px;line-height:12px;font-size:1px">&nbsp;</td></tr>`;
  const section = (label: string) => `<tr><td style="padding:10px 0 8px;font-size:12px;font-weight:bold;letter-spacing:1px;color:#5d7466">${esc(label)}</td></tr>`;
  const rows = [
    ...(todos.length ? [section('TODO, REPEATED DAILY UNTIL DONE')] : []),
    ...todos.map(({ job, todo }) => card(`<p style="margin:0;font-size:15px"><b>${esc(cut(todo.label, 100))}</b> for ${esc(jobParts(job).name)}</p>${todo.detail ? row('Asked for:', cut(todo.detail, 200)) : ''}${row('TL;DR:', jobParts(job).tldr)}${row('Why it fits you:', jobParts(job).fit)}<p style="margin:10px 0 0;font-size:14px">${link(page(job), 'Open script and mark as done')} &nbsp; ${link(job.url, 'Original post')}</p>`, '#fdf6e3')),
    ...(jobs.length ? [section('NEW MATCHES')] : []),
    ...jobs.map(job => {
      const p = jobParts(job);
      return card(`<p style="margin:0;font-size:16px;font-weight:bold">${esc(p.name)}<span style="font-weight:normal;color:#5d7466">${p.fitLabel}</span></p>${row('Found in:', p.found)}${row('TL;DR:', p.tldr)}${row('Why it fits you:', p.fit)}${row('Required:', p.required)}${p.flags ? row('Be careful:', p.flags) : ''}${row('Next:', p.next)}${job.compose ? `<p style="margin:12px 0 0"><a href="${esc(job.compose)}" style="display:inline-block;background:#214e3f;color:#ffffff;font-size:14px;font-weight:bold;text-decoration:none;padding:10px 16px;border-radius:6px">${job.kit?.apply.method === 'email' ? 'Open the finished email' : 'Open the finished Reddit message'}</a>${job.plain ? ` &nbsp; <a href="${esc(job.plain)}" style="color:#214e3f;font-size:13px">Open without the file</a>` : ''}</p>` : ''}<p style="margin:10px 0 0;font-size:14px">${link(job.url, 'Original post')} &nbsp; ${link(page(job), p.materials)}</p>`);
    }),
  ];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;background:#f6f7f3;color:#1b3028;font-family:Arial,Helvetica,sans-serif"><div style="display:none;max-height:0;overflow:hidden">${esc(cut(jobs.map(j => j.title).join(', ') || todos.map(t => t.todo.label).join(', '), 110))}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;text-align:left"><tr><td style="font-size:22px;font-weight:bold;padding-bottom:6px">${esc(headline)}</td></tr>${rows.join('')}<tr><td style="font-size:12px;color:#5d7466;padding-top:8px">${link(`${origin}/dashboard/preferences`, 'Change or stop these emails')}</td></tr></table></td></tr></table></body></html>`;
  return { subject: `${headline} (${dateLabel})`, text: text.join('\n\n'), html };
}

/** Telegram rejects messages over 4096 characters, so split between blocks. */
export function telegramChunks(text: string, max = 4000): string[] {
  const chunks: string[] = [];
  for (const block of text.split('\n\n')) {
    const last = chunks[chunks.length - 1];
    if (last !== undefined && last.length + block.length + 2 <= max) chunks[chunks.length - 1] = `${last}\n\n${block}`;
    else for (let i = 0; i < block.length; i += max) chunks.push(block.slice(i, i + max));
  }
  return chunks;
}

/** The user's local date, and whether today's digest is due. Late times are capped so an hourly run still reaches them. */
export function digestClock(timezone: string | null, digestTime: string | null, now = new Date()): { date: string; due: boolean; minutesUntil: number } {
  const options = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
  let format: Intl.DateTimeFormat;
  try { format = new Intl.DateTimeFormat('en-CA', { ...options, timeZone: (timezone || '').trim() || 'Asia/Kolkata' }); }
  catch { format = new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'Asia/Kolkata' }); }
  const part = Object.fromEntries(format.formatToParts(now).map(p => [p.type, p.value]));
  const wanted = (digestTime || '08:00').slice(0, 5);
  const at = wanted > '22:00' ? '22:00' : wanted;
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const clock = `${part.hour}:${part.minute}`;
  return { date: `${part.year}-${part.month}-${part.day}`, due: clock >= at, minutesUntil: (minutes(at) - minutes(clock) + 1440) % 1440 };
}
