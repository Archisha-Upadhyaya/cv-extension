// WhatsApp messaging via Twilio WhatsApp API.
// Setup:
//   1. Create a Twilio account at https://www.twilio.com/
//   2. Enable the WhatsApp sandbox (or buy a WhatsApp-enabled number in production)
//   3. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM in env vars
//      TWILIO_WHATSAPP_FROM format: "whatsapp:+14155238886"

export async function sendWhatsAppMessage(to: string, body: string): Promise<void> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;

  if (!accountSid || !authToken || !from) {
    console.warn('Twilio env vars not configured — skipping WhatsApp message');
    return;
  }

  const toWhatsApp = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`;

  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
      },
      body: new URLSearchParams({ From: from, To: toWhatsApp, Body: body }).toString(),
    }
  );

  if (!res.ok) {
    const err = await res.json();
    throw new Error(`Twilio error: ${err.message || res.status}`);
  }
}
