import { deniedMessage, isAdmin, isApproved } from '@/lib/access';
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookies) {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await supabase.auth.getUser();
  const { pathname } = request.nextUrl;
  const isDashboard = pathname.startsWith('/dashboard');
  const allowed = !!user && isApproved(user);
  const target = isDashboard
    ? !user ? '/login' : !allowed ? `/login?message=${encodeURIComponent(deniedMessage(user))}` : pathname.startsWith('/dashboard/admin') && !isAdmin(user) ? '/dashboard' : null
    : allowed && !request.nextUrl.search ? '/dashboard' : null;
  if (!target) return response;
  const redirect = NextResponse.redirect(new URL(target, request.url));
  response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie)); // keep refreshed session cookies
  return redirect;
}
export const config = { matcher: ['/', '/login', '/dashboard/:path*'] };
