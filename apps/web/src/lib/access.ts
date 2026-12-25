// Who may use the app. Decisions live in the login's app_metadata, which only the server's service key can change.
type Login = { email?: string; email_confirmed_at?: string; app_metadata?: Record<string, unknown> };
export type AccessStatus = 'pending' | 'approved' | 'blocked';
export type Access = { status: AccessStatus; requestedAt?: string; tokenLimit?: number };
export type Usage = { date: string; tokens: number };

export const DEFAULT_TOKEN_LIMIT = 150_000;
export const PENDING_MESSAGE = 'Your account is waiting for approval. You can sign in once the owner has approved it.';
export const BLOCKED_MESSAGE = 'The owner has turned off access for this account.';

/** Admins are listed in ADMIN_EMAILS on the server. Without it nobody is an admin, so nobody can be approved either. */
export function isAdmin(user: Login): boolean {
  const admins = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
  return !!user.email && !!user.email_confirmed_at && admins.includes(user.email.toLowerCase());
}

export function accessOf(user: Login): Access {
  const raw = (user.app_metadata?.access ?? {}) as Partial<Access>;
  const limit = raw.tokenLimit;
  return {
    status: raw.status === 'approved' || raw.status === 'blocked' ? raw.status : 'pending',
    requestedAt: typeof raw.requestedAt === 'string' ? raw.requestedAt : undefined,
    tokenLimit: typeof limit === 'number' && Number.isInteger(limit) && limit >= 0 ? limit : DEFAULT_TOKEN_LIMIT,
  };
}

export const isApproved = (user: Login) => isAdmin(user) || accessOf(user).status === 'approved';
export const deniedMessage = (user: Login) => (accessOf(user).status === 'blocked' ? BLOCKED_MESSAGE : PENDING_MESSAGE);

export const today = () => new Date().toISOString().slice(0, 10);
/** Gemini tokens used since midnight UTC. */
export function tokensToday(user: Login): number {
  const usage = user.app_metadata?.usage as Partial<Usage> | undefined;
  return usage?.date === today() && typeof usage.tokens === 'number' ? usage.tokens : 0;
}
