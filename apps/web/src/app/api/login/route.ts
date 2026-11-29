import { NextRequest, NextResponse } from 'next/server';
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
