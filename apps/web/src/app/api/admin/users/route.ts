import type { User } from '@supabase/supabase-js';
import { accessOf, isAdmin, tokensToday, type Access } from '@/lib/access';
import { requireAdmin } from '@/lib/session';
import { createAdminClient } from '@/utils/supabase/server';

const MAX_LIMIT = 10_000_000;
const describe = (user: User) => ({
  id: user.id, email: user.email ?? '', confirmed: !!user.email_confirmed_at, admin: isAdmin(user), createdAt: user.created_at, lastSignIn: user.last_sign_in_at ?? null,
  status: accessOf(user).status, requestedAt: accessOf(user).requestedAt ?? null, tokenLimit: accessOf(user).tokenLimit!, tokensToday: tokensToday(user),
});

export async function GET() {
  const admin = await requireAdmin();
  if (admin instanceof Response) return admin;
  const db = createAdminClient();
  const users: User[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) return Response.json({ error: error.message }, { status: 500 });
    users.push(...data.users);
    if (data.users.length < 200) break;
  }
  return Response.json({ users: users.map(describe) });
}

/** Approves or blocks an account, or changes its daily token limit. */
export async function PATCH(request: Request) {
  const admin = await requireAdmin();
  if (admin instanceof Response) return admin;
  const body = await request.json().catch(() => ({})) as { id?: unknown; status?: unknown; tokenLimit?: unknown };
  if (typeof body.id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.id)) return Response.json({ error: 'Unknown account' }, { status: 400 });
  const db = createAdminClient();
  const { data, error } = await db.auth.admin.getUserById(body.id);
  if (error || !data.user) return Response.json({ error: 'Unknown account' }, { status: 404 });
  if (isAdmin(data.user)) return Response.json({ error: 'Admin accounts always have access' }, { status: 400 });
  const access: Access = accessOf(data.user);
  if (body.status !== undefined) {
    if (body.status !== 'approved' && body.status !== 'blocked') return Response.json({ error: 'Unknown status' }, { status: 400 });
    access.status = body.status;
  }
  if (body.tokenLimit !== undefined) {
    if (typeof body.tokenLimit !== 'number' || !Number.isInteger(body.tokenLimit) || body.tokenLimit < 0 || body.tokenLimit > MAX_LIMIT) return Response.json({ error: `Enter a whole number from 0 to ${MAX_LIMIT.toLocaleString('en')}` }, { status: 400 });
    access.tokenLimit = body.tokenLimit;
  }
  const saved = await db.auth.admin.updateUserById(body.id, { app_metadata: { access } });
  if (saved.error) return Response.json({ error: saved.error.message }, { status: 500 });
  return Response.json({ user: describe(saved.data.user) });
}
