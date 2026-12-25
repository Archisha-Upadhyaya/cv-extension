import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { ParsedResume } from '@career-autopilot/shared';

const PAGE = { width: 595.28, height: 841.89, margin: 48 }; // A4
const INK = rgb(0.1, 0.13, 0.12);
const MUTED = rgb(0.36, 0.41, 0.39);
const ACCENT = rgb(0.13, 0.31, 0.25);

const LETTERS: Record<string, string> = { Ł: 'L', ł: 'l', Đ: 'D', đ: 'd', ı: 'i', Ħ: 'H', ħ: 'h', Ŧ: 'T', ŧ: 't', ẞ: 'SS', ə: 'e' };

/** The built-in PDF fonts cover Western European text only; anything else is transliterated or dropped. */
function encodable(text: string, font: PDFFont): string {
  const ok = (value: string) => { try { font.encodeText(value); return true; } catch { return false; } };
  const clean = text.replace(/[\t\r\n]+/g, ' ').replace(/₹\s*/g, 'INR ').replace(/[\u2010\u2011\u2212]/g, '-').replace(/→/g, '->').replace(/\u202f|\u2009/g, ' ');
  if (ok(clean)) return clean;
  return [...clean].map(ch => (ok(ch) ? ch : LETTERS[ch] ?? [...ch.normalize('NFKD')].filter(ok).join(''))).join('');
}

export class UnsupportedTextError extends Error {}

/** A one-column, selectable-text resume, which applicant tracking systems can read. */
export async function resumePdf(data: ParsedResume): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  // Refuse rather than hand an employer a resume with a missing name or missing words.
  const lost = [...JSON.stringify(data)].find(ch => /\p{L}/u.test(ch) && !encodable(ch, regular));
  if (lost) throw new UnsupportedTextError(`The PDF cannot show the letter "${lost}" in your resume. Save a version of your resume in Latin letters, or copy the resume as text.`);
  pdf.setTitle(`${data.full_name || 'Resume'} - Resume`);
  if (data.full_name) pdf.setAuthor(data.full_name);
  const width = PAGE.width - PAGE.margin * 2;
  let page: PDFPage = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - PAGE.margin;

  const room = (height: number) => {
    if (y - height >= PAGE.margin) return;
    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - PAGE.margin;
  };
  const wrap = (text: string, font: PDFFont, size: number, max: number): string[] => {
    const lines: string[] = [];
    let line = '';
    for (let word of encodable(text, font).split(/\s+/).filter(Boolean)) {
      while (font.widthOfTextAtSize(word, size) > max) { // a long URL
        let cut = word.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > max) cut--;
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= max) line = next;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    return lines;
  };
  const write = (text: string, { font = regular, size = 10, color = INK, indent = 0, gap = 0, bullet = false } = {}) => {
    wrap(text, font, size, width - indent).forEach((line, i) => {
      room(size * 1.4);
      y -= size * 1.4;
      if (bullet && i === 0) page.drawText('•', { x: PAGE.margin + indent - 10, y, size, font: regular, color });
      page.drawText(line, { x: PAGE.margin + indent, y, size, font, color });
    });
    y -= gap;
  };
  const heading = (text: string) => {
    room(48); // keep a heading together with what follows
    y -= 12;
    write(text.toUpperCase(), { font: bold, size: 9.5, color: ACCENT });
    y -= 4;
    page.drawLine({ start: { x: PAGE.margin, y }, end: { x: PAGE.width - PAGE.margin, y }, thickness: 0.6, color: ACCENT });
    y -= 2;
  };
  const range = (a?: string | null, b?: string | null) => [a, b].filter(Boolean).join(' - ');
  const joined = (parts: Array<string | null | undefined>, separator = ' | ') => parts.filter(Boolean).join(separator);

  const r = data.resume;
  if (data.full_name) write(data.full_name, { font: bold, size: 20 });
  if (data.headline) write(data.headline, { size: 11, color: ACCENT, gap: 2 });
  write(joined([data.email, data.phone, data.location, ...data.links.map(l => l.url)]), { size: 9, color: MUTED });
  if (r.summary) { heading('Summary'); write(r.summary); }
  if (r.skills.length) { heading('Skills'); for (const s of r.skills) write(`${s.category}: ${s.items.join(', ')}`, { gap: 1 }); }
  if (r.work.length) {
    heading('Experience');
    for (const w of r.work) {
      room(44);
      write(joined([w.title, w.company], ' - '), { font: bold, size: 10.5 });
      const meta = joined([range(w.start_date, w.end_date), w.location]);
      if (meta) write(meta, { size: 9, color: MUTED });
      for (const b of w.bullets) write(b, { indent: 12, bullet: true });
      y -= 6;
    }
  }
  if (r.projects.length) {
    heading('Projects');
    for (const p of r.projects) {
      room(32);
      write(joined([p.name, p.url]), { font: bold });
      if (p.tech?.length) write(p.tech.join(', '), { size: 9, color: MUTED });
      if (p.description) write(p.description);
      for (const b of p.bullets || []) write(b, { indent: 12, bullet: true });
      y -= 5;
    }
  }
  if (r.education.length) {
    heading('Education');
    for (const e of r.education) {
      write(joined([joined([e.degree, e.field], ', '), e.institution], ' - '), { font: bold });
      const meta = joined([range(e.start_date, e.end_date), e.gpa ? `GPA ${e.gpa}` : '']);
      if (meta) write(meta, { size: 9, color: MUTED });
      for (const d of e.details || []) write(d, { indent: 12, bullet: true });
      y -= 3;
    }
  }
  if (r.certifications.length) { heading('Certifications'); for (const c of r.certifications) write(joined([c.name, c.issuer, c.date])); }
  if (r.achievements.length) { heading('Achievements'); for (const a of r.achievements) write(a, { indent: 12, bullet: true }); }
  if (r.languages?.length) { heading('Languages'); write(r.languages.join(', ')); }
  return pdf.save();
}

export function resumeFileName(data: ParsedResume, company?: string | null): string {
  const part = (value: string) => value.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return `${[part(data.full_name), 'Resume', part(company || '')].filter(Boolean).join('_')}.pdf`;
}
