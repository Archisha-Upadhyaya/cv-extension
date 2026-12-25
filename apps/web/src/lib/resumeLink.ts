import { createHmac, timingSafeEqual } from 'node:crypto';

const sign = (applicationId: string) => createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`resume:${applicationId}`).digest('base64url').slice(0, 32);

export function validResumeLink(applicationId: string, signature: string): boolean {
  const expected = Buffer.from(sign(applicationId));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** An unlisted link an employer can open, or empty while the app is only reachable on this computer. */
export function resumeLink(applicationId: string): string {
  const origin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//.test(origin) || /^https:\/\/(localhost|127\.|\[::1\])/.test(origin)) return '';
  return `${origin}/r/${applicationId}/${sign(applicationId)}`;
}
