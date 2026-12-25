import { accessOf, isAdmin, tokensToday } from '@/lib/access';
import { applicationEmailBlocker, emailTransport } from '@/lib/email';
import { googleDraftsReady } from '@/lib/googleDraft';
import { readAutopilot } from '@/lib/kit';
import { ensureUserRows } from '@/lib/userRows';
import { requireUser } from '@/lib/session';

/** Account and delivery status for the dashboard. Also restores missing account rows for sessions that skipped the login form. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    await ensureUserRows(user);
    const kind = emailTransport()?.kind;
    return Response.json({
      admin: isAdmin(user), tokensToday: tokensToday(user), tokenLimit: isAdmin(user) ? null : accessOf(user).tokenLimit,
      googleDrafts: googleDraftsReady(),
      email: user.email, emailReady: !!kind && kind !== 'preview', applyBlocker: applicationEmailBlocker(user.email || ''),
      applyFrom: emailTransport()?.from ?? null,
      telegramAvailable: !!process.env.TELEGRAM_BOT_TOKEN && !!process.env.TELEGRAM_BOT_USERNAME, autopilot: readAutopilot(user.user_metadata),
    });
  } catch (error) {
    console.error('Account check failed', error);
    return Response.json({ error: error instanceof Error ? error.message : 'Could not load your account' }, { status: 500 });
  }
}
