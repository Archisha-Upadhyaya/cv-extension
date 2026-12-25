import { kitOf } from '@/lib/applications';
import { consentUrl, googleDraftsReady, makeState } from '@/lib/googleDraft';
import { withJob } from '@/lib/jobRequest';
import { hasPlaceholder, applicationBody, mailComposeUrl } from '@/lib/kit';
import { appOrigin, jobPage } from '@/lib/origin';
import { resumeLink } from '@/lib/resumeLink';

/**
 * Opens the finished email in the user's own mailbox. With Google set up it is a draft with the resume attached;
 * otherwise, or with `?plain=1`, it is a filled-in new message without the file.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = appOrigin(request);
  const { id } = await params;
  const response = await withJob(params, async ({ user, match }) => {
    const current = kitOf(match);
    const plain = current && mailComposeUrl(current.kit, user.email || '', resumeLink(current.app.id));
    if (!current || !plain) return jobPage(origin, match.id, 'This job has no finished email yet.');
    if (hasPlaceholder(applicationBody(current.kit))) return jobPage(origin, match.id, 'Fill in the [blanks] in your texts first.');
    const draft = googleDraftsReady() && !new URL(request.url).searchParams.has('plain');
    return new Response(null, { status: 302, headers: { Location: draft ? consentUrl(origin, user.email!, makeState(user.id, match.id)) : plain } });
  });
  // This page is opened by a click, so show sign-in and other problems on a page rather than as JSON.
  if (response.status === 401) return Response.redirect(`${origin}/login?message=${encodeURIComponent('Sign in, then open the email again.')}`);
  return response.ok || response.status === 302 ? response : jobPage(origin, id, ((await response.json().catch(() => ({}))) as { error?: string }).error || 'The email could not be opened.');
}
