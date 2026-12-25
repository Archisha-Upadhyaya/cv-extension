import { kitOf } from '@/lib/applications';
import { withJob } from '@/lib/jobRequest';
import { coerceParsedResume } from '@career-autopilot/shared';
import { resumeFileName, resumePdf, UnsupportedTextError } from '@/lib/pdf';

export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withJob(params, async ({ match }) => {
    const resume = coerceParsedResume(kitOf(match)?.kit.resume);
    if (!resume) return Response.json({ error: 'Prepare the application first' }, { status: 409 });
    const name = resumeFileName(resume, match.company === 'Unknown' ? '' : match.company);
    let pdf: Uint8Array;
    try { pdf = await resumePdf(resume); }
    catch (error) {
      if (error instanceof UnsupportedTextError) return new Response(error.message, { status: 422, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      throw error;
    }
    return new Response(Buffer.from(pdf), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store' },
    });
  });
}
