import { redirect } from 'next/navigation';

type Search = Promise<Record<string, string | string[] | undefined>>;

/** Signed-in visitors are sent to the dashboard by proxy.ts. Email links that fell back to the site root are forwarded. */
export default async function Home({ searchParams }: { searchParams: Search }) {
  const { code, error_description } = await searchParams;
  if (typeof code === 'string') redirect(`/auth/callback?code=${encodeURIComponent(code)}`);
  if (typeof error_description === 'string') redirect(`/login?message=${encodeURIComponent(error_description)}`);
  redirect('/login');
}
