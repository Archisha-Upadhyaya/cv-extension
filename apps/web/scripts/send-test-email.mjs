// Sends a sample digest with made-up jobs: pnpm email:test you@example.com
import { buildDigest } from '../src/lib/digest.ts';
import { mailComposeUrl } from '../src/lib/kit.ts';
import { emailTransport, sendEmail } from '../src/lib/email.ts';

const to = process.argv[2];
if (!/^\S+@\S+\.\S+$/.test(to || '')) { console.error('Usage: pnpm email:test you@example.com'); process.exit(1); }
const requirement = (type, label, todo = false, detail = '') => ({ type, label, detail, content: '', needsUser: todo, todo, done: false });
const kit = (values) => ({
  v: 1, rev: 0, review: '', built: true, tldr: '', fit: '', fitScore: 0, gaps: [], redFlags: [], subject: '', message: '', resume: null, send: { state: 'none' },
  apply: { method: 'email', email: 'jobs@example.com', url: '', instructions: '', author: '', source: 'reddit' }, requirements: [], ...values,
});
const jobs = [
  { id: 'sample-1', title: 'SAMPLE: React developer', company: 'Example Studio', url: 'https://example.com/post-1', status: 'new', analysis: null,
    kit: kit({ fitScore: 86, tldr: 'Three-month remote contract to rebuild a booking dashboard in Next.js.', fit: 'You have built Next.js dashboards backed by Supabase, which is the stack they use.', requirements: [requirement('intro', 'Short intro'), requirement('resume', 'Resume')] }) },
  { id: 'sample-2', title: 'SAMPLE: Full-stack intern', company: 'Example Labs', url: 'https://example.com/post-2', status: 'new', analysis: null,
    kit: kit({ fitScore: 78, tldr: 'Paid six-month internship on an AI writing tool.', fit: 'Your Gemini API project is close to their product.', requirements: [requirement('intro', 'Intro'), requirement('resume', 'Resume'), requirement('video_intro', '60-second video intro', true, 'Say who you are and what you built last')] }) },
];
for (const job of jobs) {
  Object.assign(job.kit, { subject: `SAMPLE: ${job.title}`, message: 'Hello,\n\nThis is a sample application. The real one is written for each job.\n\nYour name' });
  Object.assign(job, { found: 'r/forhire, "[Hiring] Sample post"', compose: mailComposeUrl(job.kit, to, '') });
}
const digest = buildDigest(jobs, jobs, (process.env.APP_URL || 'http://localhost:3001').replace(/\/+$/, ''), 'sample');
try {
  const sent = await sendEmail({ to, ...digest, subject: `[Test] ${digest.subject}` });
  console.log(sent ? `Sent to ${to} using ${emailTransport().kind}.` : 'NOT SENT. Set GMAIL_USER and GMAIL_APP_PASSWORD (or RESEND_API_KEY) in apps/web/.env.local, then run this again.');
  if (!sent) process.exitCode = 2;
} catch (error) { console.error(`NOT SENT. ${error.message}`); process.exitCode = 1; }
