import { NextResponse, type NextRequest } from 'next/server';
import { deniedMessage, isApproved } from '@/lib/access';
import { requestAccess } from '@/lib/session';
import { ensureUserRows } from '@/lib/userRows';
import { createClient } from '@/utils/supabase/server';

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  let message = searchParams.get('error_description') || 'This link has expired or was already used. Request a new one.';
  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const recovery = searchParams.get('next') === '/reset-password' || (data as { redirectType?: string | null }).redirectType === 'recovery';
      // Resetting a password is always allowed; everything else needs approval.
      if (!recovery && !isApproved(data.user)) {
        await requestAccess(data.user, request.nextUrl.origin).catch(e => console.error('Access request was not recorded:', e));
        await supabase.auth.signOut({ scope: 'local' });
        return NextResponse.redirect(new URL(`/login?message=${encodeURIComponent(deniedMessage(data.user))}`, request.url));
      }
      await ensureUserRows(data.user).catch(e => console.error('Could not restore account rows:', e));
      return NextResponse.redirect(new URL(recovery ? '/reset-password' : '/dashboard', request.url));
    }
    // The sign-in secret stays in the browser that asked for the link, so other browsers cannot finish the flow.
    if (error.code === 'pkce_code_verifier_not_found') message = 'This link was opened in a different browser. If you were confirming your email, it is confirmed and you can sign in. If you were resetting your password, request a new link and open it in the same browser.';
  }
  return NextResponse.redirect(new URL(`/login?message=${encodeURIComponent(message)}`, request.url));
}
