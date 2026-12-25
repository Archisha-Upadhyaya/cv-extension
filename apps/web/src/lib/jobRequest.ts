import type { SupabaseClient, User } from '@supabase/supabase-js';
import { loadMatch, type MatchRow } from '@/lib/applications';
import { requireUser } from '@/lib/session';
import { createAdminClient } from '@/utils/supabase/server';

type Found = { user: User; db: SupabaseClient; match: MatchRow };

/** Signs the caller in and loads one of their own jobs; anything else becomes an error response. */
export async function withJob(params: Promise<{ id: string }>, handler: (found: Found) => Promise<Response>): Promise<Response> {
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    const db = createAdminClient();
    const match = await loadMatch(db, user.id, (await params).id);
    if (!match) return Response.json({ error: 'Job not found' }, { status: 404 });
    return await handler({ user, db, match });
  } catch (error) {
    console.error('Job request failed', error);
    return Response.json({ error: error instanceof Error ? error.message : 'Something went wrong' }, { status: 500 });
  }
}
