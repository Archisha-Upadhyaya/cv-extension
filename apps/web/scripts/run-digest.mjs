// Starts the built app on this machine only, runs the daily job once, and stops: pnpm run digest
// Prints counts and nothing personal, because GitHub shows the logs of a public repository to everyone.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const port = process.env.DIGEST_PORT || '3947';
const secret = randomBytes(32).toString('hex');
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', port, '-H', '127.0.0.1'], {
  stdio: process.env.DIGEST_VERBOSE ? 'inherit' : 'ignore', env: { ...process.env, CRON_SECRET: secret, APP_URL: process.env.APP_URL || 'http://localhost:3001' },
});
let exited = false;
app.on('exit', () => { exited = true; });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const base = `http://127.0.0.1:${port}`;

async function main() {
  for (let i = 0; ; i++) {
    if (exited) throw new Error('The app stopped while starting. Run "pnpm build" first, and check the settings.');
    if (await fetch(`${base}/api/cron/run`).then(r => r.status === 401, () => false)) break;
    if (i > 120) throw new Error('The app did not start.');
    await wait(500);
  }
  // One call handles as many accounts as fit; go again while some were postponed.
  for (let round = 0; round < 10; round++) {
    const response = await fetch(`${base}/api/cron/run`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(240_000) });
    const { results } = await response.json();
    if (!Array.isArray(results)) throw new Error(`The daily job answered with HTTP ${response.status}. Check the settings.`);
    const counts = {};
    for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
    console.log('Accounts by result:', JSON.stringify(counts));
    if (counts.failed) throw new Error('At least one digest failed. Run it on your computer with DIGEST_VERBOSE=1 to see why.');
    if (!counts.postponed) return;
  }
}
main().then(() => 0, error => { console.error(error.message); return 1; }).then(code => { app.kill(); process.exit(code); });
