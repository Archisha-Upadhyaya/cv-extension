import { coerceParsedResume } from '@career-autopilot/shared';
import { resumePages, resumePdf, resumeTex, UnsupportedTextError } from '@/lib/pdf';
import { requireUser } from '@/lib/session';

export const maxDuration = 60;

/** Typesets the resume in the request without saving it. `?format=tex` returns the LaTeX file instead. */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const text = await request.text();
  if (text.length > 200_000) return Response.json({ error: 'This resume is too long.' }, { status: 413 });
  let resume;
  try { resume = coerceParsedResume(JSON.parse(text)); } catch { resume = null; }
  if (!resume) return Response.json({ error: 'This is not a resume.' }, { status: 400 });
  try {
    if (new URL(request.url).searchParams.get('format') === 'tex') return new Response(await resumeTex(resume), { headers: { 'Content-Type': 'application/x-tex; charset=utf-8' } });
    const pdf = await resumePdf(resume);
    return new Response(Buffer.from(pdf), { headers: { 'Content-Type': 'application/pdf', 'X-Resume-Pages': String(await resumePages(resume)), 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Resume preview failed', error instanceof Error ? error.message : error);
    return Response.json({ error: error instanceof Error ? error.message : 'The resume could not be typeset.' }, { status: error instanceof UnsupportedTextError ? 422 : 500 });
  }
}
