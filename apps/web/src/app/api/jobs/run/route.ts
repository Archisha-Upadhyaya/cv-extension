import { autoApply, dropRemovedPosts, prepareKits } from '@/lib/applications';
import { discoverForUser } from '@/lib/discovery';
import { requireUser } from '@/lib/session';
import { createAdminClient } from '@/utils/supabase/server';

export const maxDuration = 60;
export async function POST() {
  const started = Date.now();
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    const db = createAdminClient();
    await dropRemovedPosts(db, user.id).catch(e => console.warn('Could not check for removed posts', e instanceof Error ? e.message : e));
    const found = await discoverForUser(user.id, started + 25_000);
    const kits = await prepareKits(db, user.id, 5, started + 38_000);
    const applied = await autoApply(db, user, started + 48_000);
    return Response.json({ ...found, prepared: kits.prepared, applied: applied.sent });
  } catch (error) {
    console.error('Discovery failed', error);
    return Response.json({ error: error instanceof Error ? error.message : 'Search failed' }, { status: 500 });
  }
}
