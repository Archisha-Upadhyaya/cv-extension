import { coerceParsedResume } from '@career-autopilot/shared';
import { kitOf, loadMatch } from '@/lib/applications';
import { createDraft, GoogleDraftError, readState } from '@/lib/googleDraft';
import { applicationBody } from '@/lib/kit';
import { appOrigin, jobPage } from '@/lib/origin';
import { resumeFileName, resumePdf, UnsupportedTextError } from '@/lib/pdf';
import { requireUser } from '@/lib/session';
import { createAdminClient } from '@/utils/supabase/server';

/** Google sends the user back here after they allow the draft to be created. */
export async function GET(request: Request) {
  const origin = appOrigin(request);
  const query = new URL(request.url).searchParams;
  const user = await requireUser();
  if (user instanceof Response) return Response.redirect(`${origin}/login?message=${encodeURIComponent('Sign in, then open the email again.')}`);
  const matchId = readState(query.get('state') || '', user.id);
  if (!matchId) return jobPage(origin, '', 'That Google link has expired. Open the email again.');
  const code = query.get('code');
  if (!code) return jobPage(origin, matchId, 'Google did not allow the draft. Use "Open without the file" instead.');
  try {
    const match = await loadMatch(createAdminClient(), user.id, matchId);
    const kit = match && kitOf(match)?.kit;
    const resume = coerceParsedResume(kit?.resume);
    if (!match || !kit?.built || !resume || !kit.apply.email) return jobPage(origin, matchId, 'This job has no finished email yet.');
    const url = await createDraft(origin, code, user.email!, {
      to: kit.apply.email, subject: kit.subject, text: applicationBody(kit),
      filename: resumeFileName(resume, match.company === 'Unknown' ? '' : match.company), pdf: await resumePdf(resume),
    });
    return new Response(null, { status: 302, headers: { Location: url } });
  } catch (error) {
    console.error('Gmail draft failed', matchId, error instanceof Error ? error.message : error);
    return jobPage(origin, matchId, error instanceof GoogleDraftError || error instanceof UnsupportedTextError ? error.message : 'The Gmail draft could not be created. Use "Open without the file" instead.');
  }
}
