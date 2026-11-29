import { randomBytes, createHash } from 'node:crypto';
import { createAdminClient, createClient } from '@/utils/supabase/server';
export async function POST() {
  const client = await createClient(); const { data: { user } } = await client.auth.getUser();
  if (!user) return Response.json({ error: 'Please sign in' }, { status: 401 });
  const username = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '');
  if (!username || !/^[A-Za-z0-9_]{5,32}$/.test(username)) return Response.json({ error: 'Telegram bot is not configured' }, { status: 503 });
  const token = randomBytes(24).toString('base64url');
  const db = createAdminClient();
  const { error } = await db.from('telegram_connections').insert({ token_hash: createHash('sha256').update(token).digest('hex'), user_id: user.id, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
  if (error) return Response.json({ error: 'Could not create connection' }, { status: 500 });
  return Response.json({ url: `https://t.me/${username}?start=${token}` });
}
