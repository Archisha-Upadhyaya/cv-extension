import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/utils/supabase/server';
import { generateCoverLetter } from '@/services/coverLetter';
import { submitApplication } from '@/services/apply';
import { sendWhatsAppMessage } from '@/services/whatsapp';

// Twilio sends a POST to this URL when the user replies to a WhatsApp message.
// Register this webhook URL in your Twilio console:
//   Messaging → Senders → Your WhatsApp sender → Webhook: POST https://yourdomain.com/api/webhooks/whatsapp

export async function POST(request: NextRequest) {
  const formData = await request.formData();
  const from = formData.get('From') as string; // e.g. "whatsapp:+14155238886"
  const body = (formData.get('Body') as string || '').trim().toLowerCase();

  if (!from || !body) {
    return new NextResponse('OK', { status: 200 });
  }

  const phone = from.replace('whatsapp:', '');
  const supabase = createAdminClient();

  // Look up the user by phone number
  const { data: prefs } = await supabase
    .from('user_preferences')
    .select('user_id')
    .eq('whatsapp_phone', phone)
    .single();

  if (!prefs) {
    return new NextResponse('OK', { status: 200 });
  }

  const { user_id } = prefs;

  // Find pending (new) job matches for this user
  const { data: pendingMatches } = await supabase
    .from('job_matches')
    .select('*')
    .eq('user_id', user_id)
    .eq('status', 'new')
    .order('created_at', { ascending: false })
    .limit(10);

  if (!pendingMatches?.length) {
    await sendWhatsAppMessage(phone, 'No pending job matches to apply to right now.');
    return new NextResponse('OK', { status: 200 });
  }

  // Parse reply: "all", "1 3 5", or "1,3,5"
  let selectedIndexes: number[] = [];

  if (body === 'all' || body === 'yes') {
    selectedIndexes = pendingMatches.map((_: unknown, i: number) => i);
  } else {
    const nums = body.split(/[\s,]+/).map(Number).filter((n) => !isNaN(n) && n >= 1 && n <= pendingMatches.length);
    selectedIndexes = nums.map((n) => n - 1);
  }

  if (selectedIndexes.length === 0) {
    await sendWhatsAppMessage(
      phone,
      'Reply with job numbers (e.g. "1 3"), "all" to apply to all, or "no" to skip.'
    );
    return new NextResponse('OK', { status: 200 });
  }

  if (body === 'no' || body === 'skip') {
    await sendWhatsAppMessage(phone, 'Skipped. I\'ll find more matches next time.');
    return new NextResponse('OK', { status: 200 });
  }

  // Load the user's profile
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('user_id', user_id)
    .single();

  // Apply to selected jobs
  const selected = selectedIndexes.map((i) => pendingMatches[i]);
  let applied = 0;

  for (const match of selected) {
    try {
      const coverLetter = await generateCoverLetter(profile, match);
      await submitApplication(supabase, user_id, match, coverLetter);
      applied++;
    } catch (err) {
      console.error(`Failed to apply to match ${match.id}:`, err);
    }
  }

  await sendWhatsAppMessage(
    phone,
    `Applied to ${applied} of ${selected.length} selected job${selected.length > 1 ? 's' : ''}. Check your dashboard for details.`
  );

  return new NextResponse('OK', { status: 200 });
}
