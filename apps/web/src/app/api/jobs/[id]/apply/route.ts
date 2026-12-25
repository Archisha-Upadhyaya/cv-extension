import { ApplyError, kitOf, sendApplication } from '@/lib/applications';
import { withJob } from '@/lib/jobRequest';

export const maxDuration = 60;

/** `{ "manual": true }` records an application the user made elsewhere; otherwise the application is emailed. */
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withJob(params, async ({ user, db, match }) => {
    // The user already knows about a job they apply to here, so the digest must not present it as new.
    const known = () => db.from('job_matches').update({ notified_at: new Date().toISOString() }).eq('id', match.id).is('notified_at', null);
    const body = await request.json().catch(() => ({})) as { manual?: boolean };
    if (body.manual) {
      const app = kitOf(match)?.app ?? match.applications[0];
      const values = { status: 'submitted', applied_at: new Date().toISOString() };
      const { error } = !app
        ? await db.from('applications').insert({ ...values, job_match_id: match.id, user_id: user.id })
        : app.status === 'draft' ? await db.from('applications').update(values).eq('id', app.id) : { error: null };
      if (error) throw new Error(error.message);
      const marked = await db.from('job_matches').update({ status: 'applied' }).eq('id', match.id);
      if (marked.error) throw new Error(marked.error.message);
      await known();
      return Response.json({ ok: true });
    }
    try {
      const kit = await sendApplication(db, user, match, 'user');
      await known();
      return Response.json({ kit });
    }
    catch (error) {
      if (error instanceof ApplyError) return Response.json({ error: error.message }, { status: 409 });
      throw error;
    }
  });
}
