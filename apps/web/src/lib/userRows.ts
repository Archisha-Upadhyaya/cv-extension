import type { User } from '@supabase/supabase-js';
import { createAdminClient } from '@/utils/supabase/server';

/** Creates the public.users and user_preferences rows if they are missing. Existing rows are left alone. */
export async function ensureUserRows(user: User): Promise<void> {
  const admin = createAdminClient();
  const { error: userError } = await admin.from('users').upsert({ id: user.id, email: user.email! }, { onConflict: 'id', ignoreDuplicates: true });
  if (userError) throw new Error(`Could not restore your profile: ${userError.message}`);
  const { error } = await admin.from('user_preferences').upsert({ user_id: user.id }, { onConflict: 'user_id', ignoreDuplicates: true });
  if (error) throw new Error(`Could not restore your preferences: ${error.message}`);
}
