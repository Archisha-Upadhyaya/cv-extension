import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/utils/supabase/server';
import { findJobs } from '@/services/jobSearch';
import { sendWhatsAppMessage } from '@/services/whatsapp';
import { generateCoverLetter } from '@/services/coverLetter';
import { submitApplication } from '@/services/apply';
import type { UserPreference, Profile } from '@career-autopilot/shared';

// Vercel invokes this route hourly (see vercel.json crons).
// It reads all active users whose scheduled time falls in the current UTC hour,
// finds jobs, scores them, and either applies automatically or sends WhatsApp for approval.

export const maxDuration = 300; // 5-minute timeout (Vercel Pro/Team plan)

export async function GET(request: NextRequest) {
  // Vercel Cron sets this header — reject all other callers.
  const authHeader = request.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = createAdminClient();
  const currentHour = new Date().getUTCHours();
  const currentMinute = new Date().getUTCMinutes();

  // Fetch users whose cron_time_utc hour matches the current hour
  const { data: prefs, error: prefErr } = await supabase
    .from('user_preferences')
    .select('*')
    .eq('is_cron_active', true)
    .not('whatsapp_phone', 'is', null);

  if (prefErr) {
    console.error('Cron: failed to fetch preferences', prefErr);
    return NextResponse.json({ error: prefErr.message }, { status: 500 });
  }

  const usersToProcess = (prefs as UserPreference[]).filter((p) => {
    const [h, m] = (p.cron_time_utc || '12:00:00').split(':').map(Number);
    return h === currentHour && m <= currentMinute && currentMinute < m + 5;
  });

  console.log(`Cron: processing ${usersToProcess.length} user(s) this hour`);

  const results = await Promise.allSettled(usersToProcess.map((pref) => processUser(supabase, pref)));

  const summary = results.map((r, i) => ({
    user: usersToProcess[i].user_id,
    status: r.status,
    reason: r.status === 'rejected' ? (r.reason as Error)?.message : undefined,
  }));

  return NextResponse.json({ processed: summary });
}

async function processUser(supabase: ReturnType<typeof createAdminClient>, pref: UserPreference) {
  // Load the user's profile (resume text + parsed resume)
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('user_id', pref.user_id)
    .single();

  if (!profile) {
    console.warn(`Cron: no profile for user ${pref.user_id}, skipping`);
    return;
  }

  // Search for jobs matching the user's keywords and locations
  const jobs = await findJobs({
    keywords: pref.search_keywords || [],
    locations: pref.target_locations || [],
    minSalary: pref.minimum_salary ?? undefined,
  });

  if (jobs.length === 0) {
    console.log(`Cron: no new jobs found for user ${pref.user_id}`);
    return;
  }

  // Deduplicate against seen_jobs
  const { data: seen } = await supabase.from('seen_jobs').select('url').in('url', jobs.map((j) => j.url));
  const seenUrls = new Set((seen || []).map((s: { url: string }) => s.url));
  const newJobs = jobs.filter((j) => !seenUrls.has(j.url));

  if (newJobs.length === 0) return;

  // Mark new jobs as seen
  await supabase.from('seen_jobs').insert(newJobs.map((j) => ({ url: j.url })));

  // Score and filter — keep jobs above 0.5 match score
  // (Real scoring uses vector cosine similarity against profile.embedding.
  //  Until embeddings are generated, we use a simple keyword overlap heuristic.)
  const matches = newJobs
    .map((job) => ({
      ...job,
      match_score: scoreJob(job, profile as Profile, pref.search_keywords || []),
    }))
    .filter((j) => j.match_score >= 0.5)
    .sort((a, b) => b.match_score - a.match_score)
    .slice(0, 10); // cap at 10 per run

  if (matches.length === 0) return;

  // Save matches to DB
  const { data: savedMatches } = await supabase
    .from('job_matches')
    .insert(
      matches.map((m) => ({
        user_id: pref.user_id,
        title: m.title,
        company: m.company,
        url: m.url,
        description: m.description,
        salary_range: m.salary_range,
        match_score: m.match_score,
        ai_analysis: m.ai_analysis,
        status: 'new',
      }))
    )
    .select();

  if (!savedMatches?.length) return;

  if (pref.apply_mode === 'auto') {
    // Auto-apply: submit immediately, notify on WhatsApp after
    for (const match of savedMatches) {
      try {
        const coverLetter = await generateCoverLetter(profile as Profile, match);
        await submitApplication(supabase, pref.user_id, match, coverLetter);
        await sendWhatsAppMessage(
          pref.whatsapp_phone!,
          `Applied to *${match.title}* at *${match.company}*\nMatch score: ${Math.round(match.match_score * 100)}%\n${match.url}`
        );
      } catch (err) {
        console.error(`Auto-apply failed for match ${match.id}:`, err);
      }
    }
  } else {
    // Ask mode: send job list to WhatsApp, ask for approval
    const jobList = savedMatches
      .map((m: { title: string; company: string; match_score: number; url: string; id: string }, i: number) =>
        `${i + 1}. *${m.title}* at ${m.company} (${Math.round(m.match_score * 100)}% match)\n${m.url}`
      )
      .join('\n\n');

    await sendWhatsAppMessage(
      pref.whatsapp_phone!,
      `Career Autopilot found *${savedMatches.length}* new job match${savedMatches.length > 1 ? 'es' : ''}:\n\n${jobList}\n\nReply with job numbers to apply (e.g. "1 3") or "all" to apply to all.`
    );

    // TODO: handle incoming WhatsApp replies via a webhook at /api/webhooks/whatsapp
    // When the user replies, look up pending job_matches and call submitApplication for each approved one.
  }
}

function scoreJob(
  job: { title: string; description?: string },
  profile: Profile,
  keywords: string[]
): number {
  const text = `${job.title} ${job.description || ''}`.toLowerCase();
  const resumeText = (profile.resume_text || '').toLowerCase();

  const keywordHits = keywords.filter((k) => text.includes(k.toLowerCase())).length;
  const keywordScore = keywords.length > 0 ? keywordHits / keywords.length : 0;

  // Crude skill overlap until vector embeddings are in place
  const resumeWords = new Set(resumeText.split(/\W+/).filter((w) => w.length > 3));
  const jobWords = text.split(/\W+/).filter((w) => w.length > 3);
  const overlap = jobWords.filter((w) => resumeWords.has(w)).length;
  const overlapScore = jobWords.length > 0 ? Math.min(overlap / jobWords.length, 1) : 0;

  return keywordScore * 0.6 + overlapScore * 0.4;
}
