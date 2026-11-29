import { createClient } from '@/utils/supabase/server';
import { discoverForUser } from '@/lib/discovery';

export const maxDuration = 60;
export async function POST() {
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return Response.json({ error: 'Please sign in' }, { status: 401 });
  try { return Response.json(await discoverForUser(user.id)); }
  catch (error) { console.error('Discovery failed', error); return Response.json({ error: error instanceof Error ? error.message : 'Search failed' }, { status: 500 }); }
}
