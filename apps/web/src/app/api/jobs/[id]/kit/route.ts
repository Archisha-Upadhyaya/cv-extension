import { buildKit, kitOf, loadResume, updateKit } from '@/lib/applications';
import { cleanSubject, hasPlaceholder, httpUrl, needsLink, type Kit } from '@/lib/kit';
import { coerceParsedResume } from '@career-autopilot/shared';
import { withJob } from '@/lib/jobRequest';

export const maxDuration = 60;
type Context = { params: Promise<{ id: string }> };

/** The application, for the resume editor. */
export function GET(_request: Request, { params }: Context) {
  return withJob(params, async ({ match }) => {
    const current = kitOf(match);
    if (!current) return Response.json({ error: 'This job has no application yet' }, { status: 404 });
    return Response.json({ kit: current.kit, title: match.title, company: match.company, editable: current.app.status === 'draft' });
  });
}

/** Writes (or rewrites) the intro, tailored resume and answers. */
export function POST(_request: Request, { params }: Context) {
  return withJob(params, async ({ user, db, match }) => {
    const current = kitOf(match);
    if (current && current.app.status !== 'draft') return Response.json({ error: 'You have already applied to this job' }, { status: 409 });
    const resume = (await loadResume(db, user.id)).parsed;
    if (!resume) return Response.json({ error: 'Upload and save your resume first' }, { status: 409 });
    return Response.json({ kit: await buildKit(db, match, resume, 50_000) });
  });
}

/** Saves the user's edits: subject, message, one requirement's text or link, whether it is done, or a send to be retried. */
export function PATCH(request: Request, { params }: Context) {
  return withJob(params, async ({ db, match }) => {
    const current = kitOf(match);
    if (!current) return Response.json({ error: 'This job has no application yet' }, { status: 404 });
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const index = typeof body.requirement === 'number' ? body.requirement : null;
    if (index !== null && !current.kit.requirements[index]) return Response.json({ error: 'Unknown requirement' }, { status: 400 });
    const link = typeof body.link === 'string' ? httpUrl(body.link.trim().slice(0, 1000)) : null;
    if (link === '' && String(body.link).trim()) return Response.json({ error: 'Enter a full link, starting with https://' }, { status: 400 });

    if (body.resume !== undefined) {
      const resume = coerceParsedResume(body.resume);
      if (!resume || JSON.stringify(resume).length > 200_000) return Response.json({ error: 'This is not a valid resume.' }, { status: 400 });
      if (current.app.status !== 'draft') return Response.json({ error: 'You have already applied to this job, so its resume can no longer be changed.' }, { status: 409 });
      return Response.json({ kit: await updateKit(db, current.app.id, (kit, status) => (status === 'draft' ? { ...kit, resume } : null)) });
    }
    if (body.retrySend === true) {
      const { send } = current.kit;
      if (send.state !== 'sending' || Date.now() - Date.parse(send.at || '') < 2 * 60_000) return Response.json({ error: 'This application is still being sent. Wait two minutes.' }, { status: 409 });
      const { error } = await db.from('applications').update({ status: 'draft', applied_at: null }).eq('id', current.app.id).eq('status', 'submitted');
      if (error) throw new Error(error.message);
      // Kept as failed, so only the user can send it again.
      return Response.json({ kit: await updateKit(db, current.app.id, kit => ({ ...kit, send: { ...kit.send, state: 'failed', note: 'You reported that it was not sent.' } })) });
    }
    const kit = await updateKit(db, current.app.id, latest => {
      const next: Kit = { ...latest, requirements: latest.requirements.map(r => ({ ...r })) };
      if (typeof body.subject === 'string') next.subject = cleanSubject(body.subject);
      if (typeof body.message === 'string') {
        next.message = body.message.trim().slice(0, 6000);
        next.review = ''; // the user has read and corrected it
        for (const r of next.requirements) if (r.type === 'intro') r.needsUser = hasPlaceholder(next.message);
      }
      const item = index === null ? null : next.requirements[index];
      if (item) {
        if (typeof body.content === 'string') {
          item.content = body.content.trim().slice(0, 6000);
          if (!needsLink(item.type)) item.needsUser = !item.content || hasPlaceholder(item.content);
        }
        if (link !== null) { item.link = link; item.done = !!link; }
        if (typeof body.done === 'boolean') item.done = body.done;
      }
      if (body.reviewed === true) next.review = '';
      return next;
    });
    return Response.json({ kit });
  });
}
