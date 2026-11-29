import { readFileSync } from 'node:fs';

const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)
  .filter(line => line && !line.trim().startsWith('#') && line.includes('='))
  .map(line => { const index = line.indexOf('='); return [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '')]; }));
const token = process.env.TELEGRAM_BOT_TOKEN || env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET || env.TELEGRAM_WEBHOOK_SECRET;
const origin = process.argv[2];
if (!token || !secret || !origin || !/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
  console.error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET in apps/web/.env.local, then provide the public HTTPS site origin.');
  process.exit(1);
}
let url;
try { url = new URL(origin); if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error(); }
catch { console.error('Pass a public HTTPS site origin, for example https://example.com'); process.exit(1); }
try {
  const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: new URL('/api/telegram/webhook', url).href, secret_token: secret, allowed_updates: ['message'] }),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) { console.error(`Telegram rejected webhook setup (HTTP ${response.status}). Check the bot token and public URL.`); process.exit(1); }
  console.log('Telegram webhook registered. Use Connect Telegram in the website preferences.');
} catch { console.error('Could not reach Telegram. Check your network connection.'); process.exit(1); }
