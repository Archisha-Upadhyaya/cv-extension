import type { User } from '@supabase/supabase-js';
import { accessOf, deniedMessage, isAdmin, isApproved } from '@/lib/access';
import { sendEmail } from '@/lib/email';
import { createAdminClient, createClient } from '@/utils/supabase/server';

/** The signed-in, approved user, or the error response to return. Every API route has to start with this. */
export async function requireUser(): Promise<User | Response> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return Response.json({ error: 'Please sign in' }, { status: 401 });
  if (!isApproved(user)) return Response.json({ error: deniedMessage(user) }, { status: 403 });
  return user;
}

export async function requireAdmin(): Promise<User | Response> {
  const user = await requireUser();
  if (user instanceof Response) return user;
  return isAdmin(user) ? user : Response.json({ error: 'Not found' }, { status: 404 });
}

/** Records the first sign-in of an account that is not approved yet, and tells the admins once. */
export async function requestAccess(user: User, origin: string): Promise<void> {
  const access = accessOf(user);
  if (access.status !== 'pending' || access.requestedAt) return;
  const { error } = await createAdminClient().auth.admin.updateUserById(user.id, { app_metadata: { access: { ...access, requestedAt: new Date().toISOString() } } });
  if (error) throw new Error(error.message);
  const page = `${(process.env.APP_URL || origin).replace(/\/+$/, '')}/dashboard/admin`;
  for (const to of (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim()).filter(Boolean)) {
    await sendEmail({ to, subject: `${user.email} is asking for access`, text: `${user.email} signed in to Career Autopilot and is waiting for your approval.\n\nApprove or block: ${page}`, idempotencyKey: `access/${user.id}` })
      .catch(e => console.error('Could not tell the admin about an access request', e instanceof Error ? e.message : e));
  }
}
