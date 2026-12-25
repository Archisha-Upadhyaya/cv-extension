import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';

export type Email = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  fromName?: string;
  replyTo?: string;
  attachments?: Array<{ filename: string; content: Uint8Array; contentType: string }>;
  idempotencyKey?: string;
};
export type EmailTransport = { kind: 'gmail' | 'smtp' | 'resend' | 'preview'; from: string; password?: string };

/** The message may or may not have been delivered: the connection broke after it was handed over. */
export class EmailUncertainError extends Error {}

/** The mail service rejected the settings themselves, so every other message would fail too. */
export class EmailConfigError extends Error {}

const env = (name: string) => (process.env[name] || '').trim();
const address = (value: string) => (/<([^<>]+)>\s*$/.exec(value)?.[1] ?? value).trim();

/** The first configured service wins. Without one, development writes previews to .outbox and production has no transport. */
export function emailTransport(): EmailTransport | null {
  if (env('GMAIL_USER').includes('@') && env('GMAIL_APP_PASSWORD')) return { kind: 'gmail', from: env('GMAIL_USER'), password: env('GMAIL_APP_PASSWORD').replace(/\s+/g, '') };
  if (/^smtps?:\/\//.test(env('SMTP_URL')) && env('SMTP_FROM').includes('@')) return { kind: 'smtp', from: address(env('SMTP_FROM')) };
  if (env('RESEND_API_KEY').startsWith('re_')) return { kind: 'resend', from: address(env('RESEND_FROM_EMAIL') || 'onboarding@resend.dev') };
  return process.env.NODE_ENV === 'production' ? null : { kind: 'preview', from: 'preview@localhost' };
}

/** Sends one email. Returns false when it was only written to the local preview folder. */
export async function sendEmail(message: Email): Promise<boolean> {
  const oneLine = (value: unknown) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  const email = { ...message, subject: oneLine(message.subject), fromName: oneLine(message.fromName) };
  const transport = emailTransport();
  if (!transport) throw new EmailConfigError('Email is not set up. Add GMAIL_USER and GMAIL_APP_PASSWORD, or RESEND_API_KEY.');
  const from = { name: email.fromName || 'Career Autopilot', address: transport.from };
  if (transport.kind === 'preview') {
    const folder = path.join(process.cwd(), '.outbox');
    await mkdir(folder, { recursive: true });
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${email.subject.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 50)}`;
    await writeFile(path.join(folder, `${name}.txt`), `To: ${email.to}\nSubject: ${email.subject}\n\n${email.text}`);
    if (email.html) await writeFile(path.join(folder, `${name}.html`), email.html);
    for (const file of email.attachments || []) await writeFile(path.join(folder, `${name}-${path.basename(file.filename)}`), file.content);
    console.warn(`Email is not set up. Preview saved to ${folder}/${name}.txt`);
    return false;
  }
  if (transport.kind === 'resend') { await sendWithResend(email, `${from.name.replace(/["<>\r\n]/g, '')} <${from.address}>`); return true; }
  const timeouts = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };
  const mailer = transport.kind === 'gmail'
    ? nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: transport.from, pass: transport.password }, ...timeouts })
    : nodemailer.createTransport({ url: env('SMTP_URL'), ...timeouts });
  try {
    await mailer.sendMail({
      from, to: email.to, replyTo: email.replyTo, subject: email.subject, text: email.text, html: email.html,
      attachments: email.attachments?.map(a => ({ filename: a.filename, content: Buffer.from(a.content), contentType: a.contentType })),
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'EAUTH') throw new EmailConfigError(`The mail server rejected the login for ${transport.from}. Check the app password.`);
    const { responseCode, code, command } = error as { responseCode?: number; code?: string; command?: string };
    if (responseCode || command === 'CONN' || code === 'EDNS' || code === 'EENVELOPE') throw error; // clearly refused
    throw new EmailUncertainError(error instanceof Error ? error.message : 'The connection broke');
  } finally { mailer.close(); }
  return true;
}

async function sendWithResend(email: Email, from: string): Promise<void> {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(20_000),
    headers: {
      Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json', 'User-Agent': 'career-autopilot/1.0',
      ...(email.idempotencyKey ? { 'Idempotency-Key': email.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from, to: [email.to], subject: email.subject, text: email.text, html: email.html, reply_to: email.replyTo,
      attachments: email.attachments?.map(a => ({ filename: a.filename, content: Buffer.from(a.content).toString('base64'), content_type: a.contentType })),
    }),
  });
  if (response.ok) return;
  const error = await response.json().catch(() => ({})) as { name?: string; message?: string };
  if (error.name === 'invalid_idempotent_request') return; // this message was already sent, with an earlier body
  const message = `Resend: ${error.message || `HTTP ${response.status}`}`;
  if (response.status === 401) throw new EmailConfigError(message);
  throw new Error(message);
}

const mailbox = (value: string) => {
  const [name, host] = value.trim().toLowerCase().split('@');
  return host === 'gmail.com' || host === 'googlemail.com' ? `${name.replace(/\.|\+.*$/g, '')}@gmail.com` : `${name}@${host}`;
};

/** Why job applications cannot be emailed for this user, or null when they can. */
export function applicationEmailBlocker(userEmail: string): string | null {
  const transport = emailTransport();
  if (!transport || transport.kind === 'preview') return 'Email sending for applications is not set up on the server yet';
  if (mailbox(transport.from) === mailbox(userEmail)) return null;
  if (transport.kind === 'resend' && transport.from.endsWith('@resend.dev')) return 'Resend needs a verified domain before it can email employers';
  // Any other mailbox must name who may use it; otherwise every account could send mail from it.
  const allowed = env('APPLICATION_SENDERS').split(',').filter(Boolean).map(mailbox);
  return allowed.includes(mailbox(userEmail)) ? null : `Applications would come from ${transport.from}, which is not your login. To allow that, add your login to APPLICATION_SENDERS on the server`;
}
