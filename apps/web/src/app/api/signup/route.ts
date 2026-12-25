import { NextRequest, NextResponse } from 'next/server';
import { deniedMessage, isApproved } from '@/lib/access';
import { requestAccess } from '@/lib/session';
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

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: new URL('/auth/callback', request.url).toString() },
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    // A session means Supabase did not ask for email confirmation; the owner still has to approve the account.
    if (data.session && data.user && !isApproved(data.user)) {
      await requestAccess(data.user, request.nextUrl.origin).catch(e => console.error('Access request was not recorded:', e));
      await supabase.auth.signOut({ scope: 'local' });
      return NextResponse.json({ error: `Account created. ${deniedMessage(data.user)}` }, { status: 403 });
    }

    return NextResponse.json({
      success: true,
      user: data.user,
      session: data.session,
      message: 'Signup successful'
    });
  } catch (err: unknown) {
    console.error('Signup error:', err);
    return NextResponse.json(
      { error: (err instanceof Error ? err.message : '') || 'Internal server error' },
      { status: 500 }
    );
  }
}
