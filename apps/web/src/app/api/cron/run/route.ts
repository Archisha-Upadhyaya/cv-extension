import { createAdminClient } from '@/utils/supabase/server';
import { discoverForUser } from '@/lib/discovery';
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (!process.env.TELEGRAM_BOT_TOKEN) return Response.json({ error: 'Telegram is not configured' }, { status: 503 });
  const db = createAdminClient();
  const { data: prefs, error } = await db.from('user_preferences').select('*').eq('is_cron_active', true).not('telegram_chat_id', 'is', null);
  if (error) return Response.json({ error: 'Could not load preferences' }, { status: 500 });
  const results = [];
  for (const pref of prefs || []) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: pref.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
      const part = (type: string) => parts.find(p => p.type === type)?.value || '';
      const date = `${part('year')}-${part('month')}-${part('day')}`;
      if (`${part('hour')}:${part('minute')}` < pref.digest_time.slice(0, 5)) continue;
      const { error: claimError } = await db.from('digest_runs').insert({ user_id: pref.user_id, local_date: date });
      if (claimError?.code === '23505') continue;
      if (claimError) throw claimError;
      try {
        const discovery = await discoverForUser(pref.user_id);
        if (discovery.sourceErrors.length) console.warn('Some Reddit sources failed', discovery.sourceErrors);
        const { data: matches, error: matchError } = await db.from('job_matches').select('id,title,company,url,ai_analysis').eq('user_id', pref.user_id).eq('status', 'new').is('notified_at', null).order('created_at', { ascending: false }).limit(pref.max_jobs_per_digest || 10);
        if (matchError) throw matchError;
        if (matches?.length) {
          const text = `Your new job matches\n\n${matches.map((m: { title: string; company: string; url: string; ai_analysis: string | null }, i: number) => `${i + 1}. ${m.title.slice(0, 90)} · ${m.company.slice(0, 50)}\n${(m.ai_analysis || 'Review the original post for details.').slice(0, 140)}\n${m.url.slice(0, 200)}`).join('\n\n')}`;
          const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: pref.telegram_chat_id, text, disable_web_page_preview: true }) });
          if (!res.ok) throw new Error(`Telegram delivery failed (${res.status})`);
          const { error: updateError } = await db.from('job_matches').update({ notified_at: new Date().toISOString() }).in('id', matches.map((m: { id: string }) => m.id));
          if (updateError) throw updateError;
        }
        await db.from('digest_runs').update({ sent_at: new Date().toISOString() }).eq('user_id', pref.user_id).eq('local_date', date);
        results.push({ user: pref.user_id, status: 'completed' });
      } catch (e) { await db.from('digest_runs').delete().eq('user_id', pref.user_id).eq('local_date', date); throw e; }
    } catch (e) { console.error('Digest failed', e); results.push({ user: pref.user_id, status: 'failed' }); }
  }
  return Response.json({ results }, { status: results.some(result => result.status === 'failed') ? 500 : 200 });
}
