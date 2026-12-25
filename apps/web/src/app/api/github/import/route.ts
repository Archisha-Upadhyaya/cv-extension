import { loadResume } from '@/lib/applications';
import { fetchRepos, githubName, GitHubError, parseProjects, projectsPrompt, projectsSchema, type Repo, type Suggestion } from '@/lib/github';
import { runPool } from '@/lib/pool';
import { requireUser } from '@/lib/session';
import { meteredJson } from '@/lib/usage';
import { createAdminClient } from '@/utils/supabase/server';

export const maxDuration = 60;

/** Suggests projects from GitHub. Nothing is saved here, and the token is dropped when the request ends. */
export async function POST(request: Request) {
  const started = Date.now();
  const user = await requireUser();
  if (user instanceof Response) return user;
  const body = await request.json().catch(() => ({})) as { username?: unknown; token?: unknown };
  const username = typeof body.username === 'string' ? githubName(body.username) : '';
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (!username) return Response.json({ error: 'Enter your GitHub username or profile link.' }, { status: 400 });
  if (token && !/^[A-Za-z0-9_]{20,255}$/.test(token)) return Response.json({ error: 'That does not look like a GitHub token.' }, { status: 400 });
  try {
    const { login, repos, skipped } = await fetchRepos(username, token);
    if (!repos.length) return Response.json({ error: token ? 'No repositories with code were found.' : 'No public repositories with code were found. Add a token to include private ones.' }, { status: 404 });
    const existing = (await loadResume(createAdminClient(), user.id)).parsed?.resume.projects ?? [];
    const batches: Repo[][] = [];
    for (let i = 0; i < repos.length; i += 8) batches.push(repos.slice(i, i + 8));
    const suggestions: Suggestion[] = [];
    let failed = 0;
    let reason = '';
    const late = await runPool(batches, 3, started + 35_000, async batch => {
      try { suggestions.push(...parseProjects(await meteredJson(user.id, [projectsPrompt(batch, existing)], projectsSchema, 30_000), batch, existing)); }
      catch (error) { failed += batch.length; reason = error instanceof Error ? error.message : 'Unknown error'; }
    });
    if (failed === repos.length) return Response.json({ error: reason }, { status: 502 });
    const order = new Map(repos.map((r, i) => [r.fullName, i]));
    suggestions.sort((a, b) => order.get(a.repo)! - order.get(b.repo)!);
    const unread = failed + batches.slice(batches.length - late).flat().length + skipped;
    return Response.json({ login, checked: repos.length, unread, privateIncluded: !!token, suggestions });
  } catch (error) {
    if (error instanceof GitHubError) return Response.json({ error: error.message }, { status: 422 });
    console.error('GitHub import failed', error instanceof Error ? error.message : error);
    return Response.json({ error: 'GitHub could not be read. Try again.' }, { status: 500 });
  }
}
