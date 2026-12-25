import { coerceParsedResume, flattenResumeText, type ParsedResume } from '@career-autopilot/shared';
import { createClient } from '@/utils/supabase/client';

/** The signed-in user's saved resume, or null when there is none yet. For use in the browser. */
export async function loadProfile(): Promise<ParsedResume | null> {
  const db = createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) throw new Error('Please sign in');
  await fetch('/api/me'); // restores the account rows that a profile needs
  const { data, error } = await db.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
  if (error) throw new Error(error.message);
  return coerceParsedResume(data?.parsed_data ?? data);
}

export async function saveProfile(resume: ParsedResume): Promise<void> {
  const db = createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) throw new Error('Please sign in');
  const common = { user_id: user.id, resume_text: flattenResumeText(resume), updated_at: new Date().toISOString() };
  const { full_name, email, phone, location, headline, links } = resume;
  let { error } = await db.from('profiles').upsert({ ...common, full_name, email, phone, location, headline, links, resume: resume.resume }, { onConflict: 'user_id' });
  // Older databases keep the whole resume in one column.
  if (error?.code === 'PGRST204' && /column/i.test(error.message)) ({ error } = await db.from('profiles').upsert({ ...common, parsed_data: resume }, { onConflict: 'user_id' }));
  if (error) throw new Error(error.message);
}
