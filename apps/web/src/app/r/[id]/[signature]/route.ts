import { coerceParsedResume } from '@career-autopilot/shared';
import { isKit } from '@/lib/kit';
import { resumeFileName, resumePdf } from '@/lib/pdf';
import { validResumeLink } from '@/lib/resumeLink';
import { createAdminClient } from '@/utils/supabase/server';

/** The tailored resume behind the unlisted link in an application email. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; signature: string }> }) {
  const { id, signature } = await params;
  const missing = () => new Response('Resume not found', { status: 404 });
  if (!/^[0-9a-f-]{36}$/.test(id) || !validResumeLink(id, signature)) return missing();
  const { data } = await createAdminClient().from('applications').select('resume_used').eq('id', id).maybeSingle();
  const resume = isKit(data?.resume_used) ? coerceParsedResume(data.resume_used.resume) : null;
  if (!resume) return missing();
  try {
    return new Response(Buffer.from(await resumePdf(resume)), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${resumeFileName(resume)}"`, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
    });
  } catch (error) { console.error('Resume link failed', id, error); return missing(); }
}
