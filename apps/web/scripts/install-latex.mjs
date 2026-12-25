// Downloads the LaTeX engine (Tectonic, one file, about 10 MB) into .latex/ and checks it: pnpm latex:install
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '0.17.0';
const BUILDS = {
  'linux-x64': ['x86_64-unknown-linux-musl.tar.gz', '8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7'],
  'linux-arm64': ['aarch64-unknown-linux-musl.tar.gz', 'b10954a95404f3ab2328d2fa59a5ebab8e657f893fab096f98be8db7c0c979b8'],
  'darwin-x64': ['x86_64-apple-darwin.tar.gz', '7c90ef5b6ddb1eb1937e4337add5237b79338e4b9676459fa91187d24d6cdf80'],
  'darwin-arm64': ['aarch64-apple-darwin.tar.gz', 'a3f1cac7c5678f01661a92212f58480ae3b0634115d880dbc59e2953ded45667'],
  'win32-x64': ['x86_64-pc-windows-msvc.zip', 'f61ce51f0b0ade1015b7de7ef368541c5424e9756ecbd0d7af97d6d48030845f'],
};
const folder = fileURLToPath(new URL('../.latex/', import.meta.url));
const binary = path.join(folder, process.platform === 'win32' ? 'tectonic.exe' : 'tectonic');
const version = () => { try { return execFileSync(binary, ['--version'], { encoding: 'utf8' }).trim(); } catch { return ''; } };

/** Typesets a sample, which downloads the fonts and packages that the resume format needs (once per computer). */
function warmUp() {
  const work = mkdtempSync(path.join(tmpdir(), 'latex-'));
  const template = readFileSync(new URL('../latex/resume.tex', import.meta.url), 'utf8');
  const body = '\\section{Sample}\n\\resumeSubHeadingListStart\n\\resumeSubheading{A}{B}{C}{D}\n\\resumeSubItem{E}{\\textbf{F}. \\emph{G} \\href{https://example.com}{H}}\n\\resumeSubHeadingListEnd\n\\resumeExperienceHeading{A}{B}{C}{D}\n\\resumeItemListStart\n\\resumeItemWithoutTitle: Text \\textbf{bold}\n\\resumeItem{E}{F}\n\\resumeItemListEnd';
  writeFileSync(path.join(work, 'sample.tex'), template.replace(/^%%HEADING%%$/m, () => '  \\textbf{{\\LARGE Name}} & {\\Large Title} \\\\').replace(/^%%SECTIONS%%$/m, () => body));
  const compile = (...extra) => { try { execFileSync(binary, ['-X', 'compile', '--untrusted', ...extra, 'sample.tex'], { cwd: work, stdio: 'ignore', timeout: 600_000 }); return true; } catch { return false; } };
  // The files come one by one from a slow server; what arrived is kept, so trying again continues the download.
  let ready = compile('--only-cached');
  if (!ready) console.log('Downloading the LaTeX fonts and packages. This takes a few minutes, once.');
  for (let i = 0; i < 4 && !ready; i++) ready = compile();
  rmSync(work, { recursive: true, force: true });
  if (!ready) { console.error('The LaTeX fonts and packages could not be downloaded. Run this again.'); process.exit(1); }
  console.log(`LaTeX is ready (${version()}).`);
}

if (existsSync(binary) && version().includes(VERSION)) { warmUp(); process.exit(0); }
const build = BUILDS[`${process.platform}-${process.arch}`];
if (!build) { console.error(`There is no ready-made LaTeX engine for ${process.platform}-${process.arch}. Install Tectonic yourself and set TECTONIC_PATH.`); process.exit(1); }
const [name, checksum] = build;
const response = await fetch(`https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${VERSION}/tectonic-${VERSION}-${name}`);
if (!response.ok) { console.error(`The download failed (HTTP ${response.status}).`); process.exit(1); }
const data = Buffer.from(await response.arrayBuffer());
if (createHash('sha256').update(data).digest('hex') !== checksum) { console.error('The download does not match its checksum, so it was not installed.'); process.exit(1); }
mkdirSync(folder, { recursive: true });
const archive = path.join(folder, name);
writeFileSync(archive, data);
execFileSync('tar', ['-xf', archive, '-C', folder]); // Windows includes a tar that reads zip files
rmSync(archive);
if (process.platform !== 'win32') chmodSync(binary, 0o755);
if (!version()) { console.error('The LaTeX engine was downloaded but does not start.'); process.exit(1); }
warmUp();
