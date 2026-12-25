import { NextRequest, NextResponse } from 'next/server';
import { deniedMessage, isApproved } from '@/lib/access';
import { requestAccess } from '@/lib/session';
import { ensureUserRows } from '@/lib/userRows';
import { createClient } from '@/utils/supabase/server';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, password } = body;

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required' },
        { status: 400 }
      );
    }

    const supabase = await createClient();

    // signInWithPassword triggers the 'setAll' cookie method in supabase/server.ts
    // mapping the auth session directly into secure HTTP-only cookies
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }

    if (!isApproved(data.user)) {
      await requestAccess(data.user, request.nextUrl.origin).catch(e => console.error('Access request was not recorded:', e));
      await supabase.auth.signOut({ scope: 'local' });
      return NextResponse.json({ error: deniedMessage(data.user) }, { status: 403 });
    }

    // A profile may have been deleted independently of the auth account.
    // Recreate only missing rows after the password has been verified.
    try { await ensureUserRows(data.user); }
    catch (rowError) {
      console.error('Could not restore account rows:', rowError);
      return NextResponse.json({ error: 'Signed in, but could not restore your account. Please try again.' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      user: data.user,
      session: data.session
    });
  } catch (err: unknown) {
    console.error('Login error:', err);
    return NextResponse.json(
      { error: (err instanceof Error ? err.message : '') || 'Internal server error' },
      { status: 500 }
    );
  }
}
