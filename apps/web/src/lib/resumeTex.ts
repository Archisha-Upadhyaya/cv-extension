// Turns a resume into LaTeX in the format of latex/resume.tex, and reads such a file back.
// Everything a person typed is escaped, so no text can act as a LaTeX command.
import { withoutBold, type ParsedResume } from '@career-autopilot/shared';

const SPECIAL: Record<string, string> = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', _: '\\_', '%': '\\%', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
const escape = (value: string) => value.replace(/[\\{}$&#_%~^]/g, c => SPECIAL[c]);
const line = (value: unknown) => (typeof value === 'string' ? value : '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim();
const plain = (value: unknown) => escape(withoutBold(line(value)));
/** Text in which **parts** are bold. */
const rich = (value: unknown) => line(value).split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? `\\textbf{${escape(part)}}` : escape(part.replace(/\*\*/g, '')))).join('');

function link(url: unknown, label = line(url), bold = true): string {
  const target = line(url);
  const text = bold ? `\\textbf{${escape(label)}}` : escape(label);
  if (!/^(https?:\/\/|mailto:|tel:)[^\s\\{}]+$/i.test(target)) return text;
  return `\\href{${target.replace(/[%#&_~^$]/g, c => (c === '~' || c === '^' || c === '$' ? encodeURIComponent(c) || c : `\\${c}`))}}{${text}}`;
}
const range = (a: unknown, b: unknown) => [line(a), line(b)].filter(Boolean).map(escape).join(' -- ');
const list = <T>(value: T[] | null | undefined): T[] => (Array.isArray(value) ? value.filter(v => v !== null && v !== undefined) : []);
const joined = (value: string[] | null | undefined) => list(value).map(plain).filter(Boolean).join(', ');

function section(title: string, body: string[]): string {
  return body.length ? `\\section{${title}}\n${body.join('\n')}\n` : '';
}
const entries = (items: string[]) => (items.length ? ['  \\resumeSubHeadingListStart', ...items, '  \\resumeSubHeadingListEnd'] : []);

/** `template` is the text of latex/resume.tex. */
export function resumeToTex(template: string, data: ParsedResume): string {
  const r = data.resume;
  const email = line(data.email);
  const phone = line(data.phone);
  const left = [
    `\\textbf{{\\LARGE ${plain(data.full_name)}}}`,
    ...(line(data.headline) ? [`{{\\Large ${plain(data.headline)}}}`] : []),
    ...list(data.links).filter(l => line(l.url)).map(l => {
      const site = /linkedin\.com/i.test(l.url) ? 'Linkedin' : /github\.com/i.test(l.url) ? 'Github' : line(l.label) || 'Portfolio';
      return link(l.url, `${site}: ${line(l.url)}`, false);
    }),
  ];
  const right = [
    ...(email ? [`Email : ${link(`mailto:${email}`, email, false)}`] : []),
    ...(phone ? [`Mobile : ${link(`tel:${phone.replace(/[^\d+]/g, '')}`, phone, false)}`] : []),
  ];
  const heading = left.map((l, i) => `  ${l}${right[i] ? ` & ${right[i]}` : ' &'}\\vspace{${i === 1 ? 4 : 2}pt} \\\\`).join('\n');

  // Resume readers sometimes list programming languages here; those are already among the skills.
  const skills = new Set(list(r.skills).flatMap(k => list(k.items)).map(k => line(k).toLowerCase()));
  const spoken = joined(list(r.languages).filter(l => !skills.has(line(l).toLowerCase())));

  const sections = [
    section('Education', entries(list(r.education).map(e => {
      const degree = [line(e.degree), line(e.field) && !line(e.degree).toLowerCase().includes(line(e.field).toLowerCase()) ? `(${line(e.field)})` : ''].filter(Boolean).join(' ');
      const extra = [line(e.gpa) && `GPA ${line(e.gpa)}`, ...list(e.details)].filter(Boolean).map(d => `      \\resumeItemWithoutTitle: ${rich(d)}`);
      return `    \\resumeSubheading\n      {${plain(e.institution)}}{${plain(e.location)}}\n      {${escape(degree)}}{${range(e.start_date, e.end_date)}}${extra.length ? `\n    \\resumeItemListStart\n${extra.join('\n')}\n    \\resumeItemListEnd` : ''}`;
    }))),
    section('Skills Summary', entries([
      ...list(r.skills).filter(s => joined(s.items)).map(s => `    \\resumeSubItem{${plain(s.category) || 'Skills'}}{${joined(s.items)}}`),
      ...(spoken ? [`    \\resumeSubItem{Spoken Languages}{${spoken}}`] : []),
    ])),
    section('Experience', list(r.work).map(w => {
      const items = [
        ...list(w.bullets).filter(line).map(b => `      \\resumeItemWithoutTitle: ${rich(b)}`),
        ...(joined(w.tech) ? [`      \\resumeItem{Tech Stack}{${joined(w.tech)}}`] : []),
      ];
      return `  \\resumeExperienceHeading\n    {${plain(w.company)}}{${plain(w.location)}}\n    {${plain(w.title)}}{${range(w.start_date, w.end_date)}}${items.length ? `\n    \\resumeItemListStart\n${items.join('\n')}\n    \\resumeItemListEnd` : ''}`;
    })),
    section('Projects', entries(list(r.projects).map(p => {
      const text = [line(p.description), ...list(p.bullets).map(line)].filter(Boolean).map(t => (/[.!?]$/.test(withoutBold(t)) ? t : `${t}.`)).join(' ');
      const where = [
        line(p.repo) ? `Github Repository: ${link(p.repo)}` : '',
        line(p.period) ? `(${plain(p.period)})` : '',
        line(p.url) ? `Link: ${link(p.url)}` : '',
      ].filter(Boolean).join(' ');
      const parts = [
        line(p.tagline) ? `\\textbf{${plain(p.tagline).replace(/\.$/, '')}}.` : '', rich(text),
        joined(p.tech) ? `\\emph{Tech Stack}: \\textbf{${joined(p.tech)}}.` : '', where,
      ].filter(Boolean);
      return `    \\resumeSubItem{${plain(p.name)}}{${parts.join('\\newline\n      ')}}`;
    }))),
    section('Certifications', entries(list(r.certifications).map(c => `    \\resumeSubheading\n      {${plain(c.name)}}{${plain(c.kind)}}\n      {${plain(c.issuer)}}{${plain(c.date)}}`))),
    section('Honors / Awards / Achievements', list(r.achievements).filter(line).length ? ['\\resumeItemListStart', ...list(r.achievements).filter(line).map(a => {
      const titled = /^\*\*(.+?)\*\*\s*:?\s*(.*)$/.exec(line(a));
      return titled ? `  \\resumeSubItem{${escape(titled[1])}}{${rich(titled[2])}}` : `  \\resumeItemWithoutTitle: ${rich(a)}`;
    }), '\\resumeItemListEnd'] : []),
  ].filter(Boolean).join('\n');
  return template.replace(/^%%HEADING%%$/m, () => heading).replace(/^%%SECTIONS%%$/m, () => sections);
}

// ---------- Reading a file in this format ----------

/** The text of the {group} that starts at `at` (after white space), and where it ends. */
function group(tex: string, at: number): { text: string; end: number } | null {
  let i = at;
  while (/\s/.test(tex[i] ?? '')) i++;
  if (tex[i] !== '{') return null;
  for (let j = i, depth = 0; j < tex.length; j++) {
    if (tex[j] === '\\') { j++; continue; }
    if (tex[j] === '{') depth++;
    else if (tex[j] === '}' && --depth === 0) return { text: tex.slice(i + 1, j), end: j + 1 };
  }
  return null;
}

type Command = { name: string; args: string[]; start: number; end: number };
function commands(tex: string, wanted: Record<string, number>): Command[] {
  const found: Command[] = [];
  for (const match of tex.matchAll(/\\([A-Za-z]+)/g)) {
    const count = wanted[match[1]];
    if (count === undefined || match.index < (found.at(-1)?.end ?? 0)) continue;
    const args: string[] = [];
    let end = match.index + match[0].length;
    for (let n = 0; n < count; n++) { const g = group(tex, end); if (!g) break; args.push(g.text); end = g.end; }
    if (args.length === count) found.push({ name: match[1], args, start: match.index, end });
  }
  return found;
}

/** LaTeX to text, with \textbf as **bold**. */
function untex(tex: string, bold = true): string {
  let text = tex.replace(/\\href\s*\{[^{}]*\}/g, '').replace(/\\(vspace|hspace)\*?\s*\{[^{}]*\}/g, '');
  for (let i = 0; i < 5; i++) {
    text = text.replace(/\\textbf\s*\{((?:[^{}\\]|\\.)*)\}/g, bold ? '**$1**' : '$1').replace(/\\(?:emph|textit|small|underline|texttt)\s*\{((?:[^{}\\]|\\.)*)\}/g, '$1');
  }
  return text.replace(/\\(LARGE|Large|large|small|normalsize|newline|noindent|par)\b/g, ' ').replace(/\\\\/g, ' ')
    .replace(/\\textbackslash(\{\})?/g, '\u0001').replace(/\\textasciitilde(\{\})?/g, '~').replace(/\\textasciicircum(\{\})?/g, '^')
    .replace(/\\([{}$&#_%])/g, (_, c: string) => ({ '{': '\u0002', '}': '\u0003' })[c] ?? c).replace(/[{}]/g, '')
    .replace(/---/g, '—').replace(/--/g, '–').replace(/\u0001/g, '\\').replace(/\u0002/g, '{').replace(/\u0003/g, '}')
    .replace(/\*\*\s*\*\*/g, '').replace(/\s+/g, ' ').trim();
}
const splitList = (text: string) => text.split(/,(?![^(]*\))/).map(t => t.trim().replace(/\.$/, '')).filter(Boolean);
const dates = (text: string) => { const [a = '', b = ''] = text.split(/\s+(?:-|–|—)\s+/); return { start_date: a, end_date: b }; };

/** Reads a resume written with this template's commands. Returns null for any other LaTeX file. */
export function texToResume(source: string): ParsedResume | null {
  if (!source.includes('\\resumeSubheading') || !source.includes('\\begin{document}')) return null;
  const tex = source.replace(/\r\n?/g, '\n').split('\\begin{document}')[1].replace(/(^|[^\\])%.*$/gm, '$1');
  const parts = tex.split(/\\section\s*\{/);
  const head = parts[0];
  const hrefs = [...head.matchAll(/\\href\s*\{([^{}]*)\}/g)].map(m => m[1].replace(/\\([%#&_])/g, '$1'));
  const sized = (size: string) => { const m = new RegExp(`\\\\${size}\\b([^{}]*)`).exec(head); return m ? untex(m[1], false) : ''; };
  const mail = hrefs.find(h => h.startsWith('mailto:'))?.slice(7) ?? '';
  const phoneAt = head.search(/\\href\s*\{tel:/);
  const phone = phoneAt < 0 ? '' : group(head, group(head, head.indexOf('{', phoneAt))!.end)?.text ?? '';
  const data: ParsedResume = {
    full_name: sized('LARGE'), headline: sized('Large'), email: mail, phone: untex(phone, false), location: '',
    links: hrefs.filter(h => /^https?:/i.test(h)).map(url => ({ url, label: /linkedin/i.test(url) ? 'LinkedIn' : /github/i.test(url) ? 'GitHub' : 'Portfolio' })),
    resume: { summary: '', work: [], education: [], skills: [], projects: [], certifications: [], achievements: [], languages: [] },
  };
  const r = data.resume;
  for (const part of parts.slice(1)) {
    const title = part.slice(0, part.indexOf('}')).toLowerCase();
    const body = part.slice(part.indexOf('}') + 1);
    const heads = commands(body, { resumeSubheading: 4, resumeExperienceHeading: 4 });
    const items = commands(body, { resumeSubItem: 2, resumeItem: 2 });
    if (/education/.test(title)) for (const { args } of heads) r.education.push({ institution: untex(args[0], false), location: untex(args[1], false), degree: untex(args[2], false), field: '', ...dates(untex(args[3], false)), details: [] });
    else if (/skill/.test(title)) for (const { args } of items) r.skills.push({ category: untex(args[0], false), items: splitList(untex(args[1], false)) });
    else if (/experience|work/.test(title)) heads.forEach(({ args, end }, i) => {
      const own = body.slice(end, heads[i + 1]?.start ?? body.length);
      const stack = commands(own, { resumeItem: 2 });
      r.work.push({
        company: untex(args[0], false), location: untex(args[1], false), title: untex(args[2], false), ...dates(untex(args[3], false)),
        bullets: own.split(/\\resumeItemWithoutTitle\s*:?/).slice(1).map(t => untex(t.split(/\\resumeItem\s*\{|\\resumeItemListEnd|\\end\s*\{/)[0])).filter(Boolean),
        tech: splitList(untex(stack.find(c => /tech|stack|skills/i.test(c.args[0]))?.args[1] ?? '', false)),
      });
    });
    else if (/project/.test(title)) items.forEach(({ args, end }, i) => {
      // A link written after the closing bracket still belongs to this project.
      const full = `${args[1]} ${body.slice(end, items[i + 1]?.start ?? body.indexOf('\\resumeSubHeadingListEnd', end))}`;
      const pieces = full.split(/\\newline\b/).map(t => t.trim());
      const stack = pieces.findIndex(t => /Tech Stack/i.test(t));
      const tagged = /^\\textbf\s*\{/.test(pieces[0]) && pieces.length > 1;
      const links = [...full.matchAll(/\\href\s*\{([^{}]*)\}/g)].map(m => m[1].replace(/\\([%#&_])/g, '$1'));
      const repo = links.find(l => /github\.com/i.test(l)) ?? '';
      r.projects.push({
        name: untex(args[0], false), tagline: tagged ? untex(pieces[0], false).replace(/\.$/, '') : '',
        description: untex(pieces.slice(tagged ? 1 : 0, stack < 0 ? pieces.length : stack).join(' ')),
        tech: stack < 0 ? [] : splitList(untex(pieces[stack], false).replace(/^Tech Stack\s*:?\s*/i, '')),
        repo, url: links.find(l => l !== repo) ?? '', period: /\((\d{4}[^)]*)\)/.exec(pieces.at(-1) ?? '')?.[1] ?? '', bullets: [],
      });
    });
    else if (/certif/.test(title)) for (const { args } of heads) r.certifications.push({ name: untex(args[0], false), kind: untex(args[1], false), issuer: untex(args[2], false), date: untex(args[3], false) });
    else if (/award|honor|achievement/.test(title)) for (const { args } of items) r.achievements.push(`**${untex(args[0], false)}**: ${untex(args[1])}`);
  }
  return data.full_name ? data : null;
}
