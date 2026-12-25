import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ParsedResume } from '@career-autopilot/shared';
export { resumeFileName } from './fileName.ts';
import { resumeToTex } from './resumeTex.ts';

/** The resume contains something that cannot be typeset. The message is meant for the user. */
export class UnsupportedTextError extends Error {}

type Typeset = { pdf: Uint8Array; pages: number };
const finished = new Map<string, Typeset>(); // recently made PDFs, kept in memory only
let running = 0;
const queue: Array<() => void> = [];

export async function resumeTex(data: ParsedResume): Promise<string> {
  return resumeToTex(await readFile(path.join(process.cwd(), 'latex', 'resume.tex'), 'utf8'), data);
}

function engine(): string {
  if (process.env.TECTONIC_PATH) return process.env.TECTONIC_PATH;
  const local = path.join(process.cwd(), '.latex', process.platform === 'win32' ? 'tectonic.exe' : 'tectonic');
  return existsSync(/* turbopackIgnore: true */ local) ? local : 'tectonic';
}

function run(folder: string, onlyCached: boolean): Promise<number> {
  return new Promise((resolve, reject) => {
    const args = ['-X', 'compile', '--untrusted', '--keep-logs', ...(onlyCached ? ['--only-cached'] : []), 'resume.tex'];
    // The engine gets no secrets from this process.
    const { PATH, HOME, USERPROFILE, LOCALAPPDATA, XDG_CACHE_HOME, TECTONIC_CACHE_DIR, SystemRoot } = process.env;
    const env = Object.fromEntries(Object.entries({ PATH, HOME, USERPROFILE, LOCALAPPDATA, XDG_CACHE_HOME, TECTONIC_CACHE_DIR, SystemRoot }).filter(([, v]) => v)) as NodeJS.ProcessEnv;
    const child = spawn(engine(), args, { cwd: folder, stdio: 'ignore', env, timeout: onlyCached ? 40_000 : 240_000 });
    child.on('error', e => reject((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('The LaTeX engine is not installed. Run "pnpm latex:install" in apps/web.') : e));
    child.on('close', code => resolve(code ?? 1));
  });
}

/** Typesets a resume with LaTeX in the format of latex/resume.tex. */
export async function resumePdf(data: ParsedResume): Promise<Uint8Array> {
  return (await typeset(data)).pdf;
}
export const resumePages = async (data: ParsedResume) => (await typeset(data)).pages;

/** Leaves out the last projects, which are the least relevant ones, until a tailored resume fits on two pages. */
export async function fitTwoPages(data: ParsedResume): Promise<ParsedResume> {
  let resume = data;
  while (resume.resume.projects.length > 2 && (await typeset(resume)).pages > 2) {
    resume = { ...resume, resume: { ...resume.resume, projects: resume.resume.projects.slice(0, -1) } };
  }
  return resume;
}

async function typeset(data: ParsedResume): Promise<Typeset> {
  const tex = await resumeTex(data);
  const key = createHash('sha256').update(tex).digest('hex');
  const known = finished.get(key);
  if (known) return known;
  if (running >= 3) await new Promise<void>(resolve => queue.push(resolve)); else running++;
  const folder = await mkdtemp(path.join(tmpdir(), 'resume-'));
  try {
    await writeFile(path.join(folder, 'resume.tex'), tex);
    // The first run on a computer has to download LaTeX's own files; after that everything is local.
    if (await run(folder, true) !== 0 && await run(folder, false) !== 0) {
      const log = await readFile(path.join(folder, 'resume.log'), 'utf8').catch(() => '');
      throw new Error(`The resume could not be typeset${/^! .*/m.exec(log) ? `: ${/^! (.*)/m.exec(log)![1]}` : ''}`);
    }
    const log = await readFile(path.join(folder, 'resume.log'), 'utf8').catch(() => '');
    const missing = /Missing character: There is no (\S+)/.exec(log)?.[1];
    if (missing) throw new UnsupportedTextError(`The resume font has no "${missing}". Replace it in the resume editor.`);
    const result: Typeset = { pdf: new Uint8Array(await readFile(path.join(folder, 'resume.pdf'))), pages: Number(/Output written on \S+ \((\d+) pages?/.exec(log)?.[1] ?? 1) };
    finished.set(key, result);
    if (finished.size > 40) finished.delete(finished.keys().next().value!);
    return result;
  } finally {
    await rm(folder, { recursive: true, force: true });
    const next = queue.shift();
    if (next) next(); else running--;
  }
}
