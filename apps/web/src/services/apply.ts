import type { SupabaseClient } from '@supabase/supabase-js';

// Application submission service.
// Currently supports: email-to-company (via Resend).
// Wellfound/LinkedIn form-fill requires a headless browser (Playwright) and
// is tracked as a TODO — see comments below.

// Setup for email apply:
//   1. Sign up at https://resend.com/ (free tier: 3000 emails/month)
//   2. Verify a sender domain
//   3. Set RESEND_API_KEY and RESEND_FROM_EMAIL in env vars

export async function submitApplication(
  supabase: SupabaseClient,
  userId: string,
  job: { id: string; title: string; company: string; url: string; description?: string },
  coverLetter: string
): Promise<void> {
  // 1. Save application record to DB
  const { data: app, error: dbErr } = await supabase
    .from('applications')
    .insert({
      job_match_id: job.id,
      user_id: userId,
      cover_letter_draft: coverLetter,
      status: 'draft',
    })
    .select()
    .single();

  if (dbErr) throw dbErr;

  // 2. Try to extract a contact email from the job URL/description
  const companyEmail = extractContactEmail(job.description || '');

  if (companyEmail && process.env.RESEND_API_KEY) {
    await sendApplicationEmail(companyEmail, job.title, job.company, coverLetter);
    await supabase
      .from('applications')
      .update({ status: 'submitted', applied_at: new Date().toISOString() })
      .eq('id', app.id);

    await supabase.from('job_matches').update({ status: 'applied' }).eq('id', job.id);
  } else {
    // No email found — mark as draft, user can apply manually via the dashboard
    console.log(`No contact email found for ${job.company} — saved as draft`);
  }

  // TODO: Wellfound apply
  // If job.url matches wellfound.com/jobs/:id, use Playwright to:
  //   1. Log in with stored Wellfound credentials (WELLFOUND_EMAIL, WELLFOUND_PASSWORD)
  //   2. Click "Apply", fill in the cover letter, upload resume PDF, submit
  // This requires @playwright/test as a dependency and a serverless function with
  // enough memory (512MB+). Vercel Fluid Compute or a separate worker service works well.
}

async function sendApplicationEmail(
  to: string,
  jobTitle: string,
  company: string,
  coverLetter: string
): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM_EMAIL || 'apply@yourdomain.com',
      to,
      subject: `Application for ${jobTitle} at ${company}`,
      text: coverLetter,
    }),
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(`Resend error: ${err.message || res.status}`);
  }
}

function extractContactEmail(text: string): string | null {
  const match = text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/);
  return match ? match[0] : null;
}
