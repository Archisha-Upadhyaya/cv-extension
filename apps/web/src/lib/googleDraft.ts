// Creates a finished Gmail draft, with the resume attached, in the user's own mailbox. Google's access token is used
// for that one draft and never stored, so nothing here can act on the mailbox later.
import { createHmac, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';

const SCOPE = 'https://www.googleapis.com/auth/gmail.compose';
const client = () => ({ id: (process.env.GOOGLE_CLIENT_ID || '').trim(), secret: (process.env.GOOGLE_CLIENT_SECRET || '').trim() });
export const googleDraftsReady = () => !!client().id && !!client().secret;
export const callbackUrl = (origin: string) => `${origin}/api/google/callback`;

const sign = (value: string) => createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`google:${value}`).digest('base64url');

/** Ties Google's answer to the user and job that asked for it, for ten minutes. */
export function makeState(userId: string, matchId: string, now = Date.now()): string {
  const value = `${userId}.${matchId}.${now + 10 * 60_000}`;
  return `${value}.${sign(value)}`;
}
export function readState(state: string, userId: string, now = Date.now()): string | null {
  const [user, match, expires, signature] = state.split('.');
  const expected = Buffer.from(sign(`${user}.${match}.${expires}`));
  const given = Buffer.from(signature || '');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return user === userId && Number(expires) > now ? match : null;
}

export function consentUrl(origin: string, email: string, state: string): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: client().id, redirect_uri: callbackUrl(origin), response_type: 'code', scope: SCOPE, login_hint: email, state })}`;
}

export class GoogleDraftError extends Error {}
type Draft = { to: string; subject: string; text: string; filename: string; pdf: Uint8Array };

async function google(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (response.ok) return body;
  const error = body.error as { message?: string } | string | undefined;
  throw new GoogleDraftError(`Google refused: ${(typeof error === 'object' ? error?.message : String(body.error_description || error || '')) || `HTTP ${response.status}`}`);
}

/** Exchanges Google's one-time code, saves the draft, and returns the address that opens it. */
export async function createDraft(origin: string, code: string, email: string, draft: Draft): Promise<string> {
  const { id, secret } = client();
  const token = await google('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: callbackUrl(origin), grant_type: 'authorization_code' }),
  });
  const headers = { Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json' };
  const profile = await google('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers });
  if (String(profile.emailAddress).toLowerCase() !== email.toLowerCase()) throw new GoogleDraftError(`You chose ${profile.emailAddress}. Choose ${email}, the address you sign in with.`);
  const message = await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail({
    from: email, to: draft.to, subject: draft.subject, text: draft.text,
    attachments: [{ filename: draft.filename, content: Buffer.from(draft.pdf), contentType: 'application/pdf' }],
  });
  const saved = await google('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
    method: 'POST', headers, body: JSON.stringify({ message: { raw: (message.message as Buffer).toString('base64url') } }),
  });
  const messageId = (saved.message as { id?: string } | undefined)?.id || '';
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(email)}#drafts?compose=${encodeURIComponent(messageId)}`;
}
