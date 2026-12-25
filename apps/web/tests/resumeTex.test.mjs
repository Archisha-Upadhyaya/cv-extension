import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resumeToTex, texToResume } from '../src/lib/resumeTex.ts';

const template = readFileSync(new URL('../latex/resume.tex', import.meta.url), 'utf8');
const jane = {
  full_name: 'Jane Sample', headline: 'Web Developer', email: 'jane_s@example.com', phone: '+1-555-0100', location: '',
  links: [{ url: 'https://github.com/jane-sample', label: 'GitHub' }],
  resume: {
    summary: '', languages: [],
    education: [{ institution: 'Sample College', location: 'Pune, India', degree: 'B.Tech (CS & IT)', field: '', start_date: '2020', end_date: '2024', details: [] }],
    skills: [{ category: 'Tools & Languages', items: ['C++', 'C#', 'Supabase (PostgreSQL, Auth)'] }],
    work: [{ company: 'Acme_Labs', location: 'Remote', title: 'Engineer', start_date: 'Jan 2024', end_date: 'Present', bullets: ['Cut costs by **35%** for $5 {plan}', 'Second point'], tech: ['React'] }],
    projects: [{ name: 'Shop', tagline: 'Full-Stack', description: 'Sells **cakes**.', tech: ['Next.js'], repo: 'https://github.com/jane-sample/shop', url: 'https://shop.example/a_b', period: '2025', bullets: [] }],
    certifications: [{ name: 'Cert #1', kind: 'Online', issuer: 'Org', date: '2025-10-30' }],
    achievements: ['**First: Hackathon**: Won it'],
  },
};
test('a resume survives the trip to LaTeX and back', () => assert.deepEqual(texToResume(resumeToTex(template, jane)), jane));
test('typed text can never become a LaTeX command', () => {
  const tex = resumeToTex(template, { ...jane, full_name: '\\input{/etc/passwd} }{ %', links: [{ url: 'javascript:x' }, { url: 'https://x.co/}\\input{y}' }] });
  assert.ok(!/\\input/.test(tex.split('\\begin{document}')[1]));
  assert.ok(!tex.includes('\\href{javascript'));
});
test('empty parts leave no empty section behind', () => {
  const tex = resumeToTex(template, { ...jane, resume: { summary: '', work: [], education: [], skills: [], projects: [], certifications: [], achievements: [] } });
  assert.ok(!tex.split('\\begin{document}')[1].includes('\\section'));
  assert.ok(!tex.split('\n').some(l => /^%%[A-Z]+%%$/.test(l)));
});
test('comments are ignored and other LaTeX files are left alone', () => {
  assert.equal(texToResume(resumeToTex(template, jane).replace('\\section{Projects}', '%\\section{Hidden}\n\\section{Projects}')).resume.projects.length, 1);
  assert.equal(texToResume('\\documentclass{article}\\begin{document}Hi\\end{document}'), null);
});
