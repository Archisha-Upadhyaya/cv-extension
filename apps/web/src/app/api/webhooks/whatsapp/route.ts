// WhatsApp application automation is disabled while the digest is Telegram-only.
export async function POST() { return new Response('WhatsApp integration is disabled', { status: 410 }); }
