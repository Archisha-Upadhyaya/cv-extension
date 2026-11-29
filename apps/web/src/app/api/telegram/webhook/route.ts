import { createHash, timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/utils/supabase/server';
export async function POST(request: Request) {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET; const actual = request.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!expected || Buffer.byteLength(actual) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) return new Response('Unauthorized', { status: 401 });
  const update = await request.json(); const message = update.message;
  if (message?.chat?.type !== 'private' || typeof message.text !== 'string') return new Response('OK');
  const match = /^\/start\s+([A-Za-z0-9_-]{32})$/.exec(message.text.trim());
  if (!match) return new Response('OK');
  const db = createAdminClient();
  const { data, error } = await db.rpc('consume_telegram_connection', { p_hash: createHash('sha256').update(match[1]).digest('hex'), p_chat_id: String(message.chat.id) });
  if (error) { console.error('Telegram connection failed', error); return new Response('Error', { status: 500 }); }
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (token) await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: message.chat.id, text: data ? 'Connected! Your job digests will arrive here.' : 'This connection link expired or was already used. Create a new one on the website.' }) });
  return new Response('OK');
}
