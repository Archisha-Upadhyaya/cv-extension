import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchRepos, githubName, mergeProjects, parseProjects } from '../src/lib/github.ts';

const repo = (extra = {}) => ({ name: 'shop', fullName: 'me/shop', url: 'https://github.com/me/shop', description: 'A shop', language: 'TypeScript', topics: [], private: false, shared: false, branch: 'main', text: 'Built with Next.js and Supabase for 3 cafes', ...extra });
const entry = (extra = {}) => ({ index: 0, worth_listing: true, name: 'Shop', description: 'A shop', tech: ['Next.js', 'TypeScript', 'Kubernetes'], bullets: ['Built it for 3 cafes', 'Served 5000 users'], same_as: -1, ...extra });

test('username comes from a link or a name', () => {
  for (const v of ['https://github.com/Some-One', 'github.com/Some-One/', '@Some-One', 'Some-One']) assert.equal(githubName(v), 'Some-One');
  for (const v of ['', 'a b', '../x', 'https://evil.co/x', 'a--b']) assert.equal(githubName(v), '');
});
test('only supported facts are kept, and private projects have no link', () => {
  const [s] = parseProjects({ projects: [entry()] }, [repo()], []);
  assert.deepEqual(s.project.tech, ['Next.js', 'TypeScript']);
  assert.deepEqual(s.project.bullets, ['Built it for 3 cafes']);
  assert.equal(parseProjects({ projects: [entry()] }, [repo({ private: true })], [])[0].project.repo, '');
  assert.equal(parseProjects({ projects: [entry({ worth_listing: false })] }, [repo()], []).length, 0);
});
test('merging adds new projects and never rewrites known ones', () => {
  const resume = { links: [], resume: { projects: [{ name: 'My Shop', description: 'mine', tech: ['next.js'], bullets: ['x'] }] } };
  const s = parseProjects({ projects: [entry({ same_as: 0 }), entry({ index: 1, name: 'New' })] }, [repo(), repo({ fullName: 'me/new', url: 'https://github.com/me/new' })], resume.resume.projects);
  const out = mergeProjects(resume, s, 'me');
  assert.deepEqual(out.resume.projects.map(p => p.name), ['My Shop', 'New']);
  assert.deepEqual(out.resume.projects[0], { name: 'My Shop', description: 'mine', bullets: ['x'], repo: 'https://github.com/me/shop', url: '', tech: ['next.js', 'TypeScript'] });
  assert.equal(out.links[0].url, 'https://github.com/me');
  assert.equal(resume.resume.projects.length, 1);
});
test('private repositories are read with the token, and only through the API', async () => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push([url, init.headers.Authorization]);
    if (url.endsWith('/user')) return Response.json({ login: 'Me' });
    if (url.includes('/user/repos')) return Response.json([{ name: 'secret', full_name: 'Me/secret', html_url: 'u', private: true, fork: false, size: 1, default_branch: 'main', owner: { login: 'Me' } }, { name: 'f', full_name: 'Me/f', fork: true, size: 1, owner: { login: 'Me' } }, { name: 'team', full_name: 'org/team', html_url: 'v', private: true, fork: false, size: 1, default_branch: 'main', owner: { login: 'org' } }]);
    return new Response('readme');
  };
  const { repos } = await fetchRepos('me', 'tok');
  assert.deepEqual(repos.map(r => [r.name, r.private, r.shared]), [['secret', true, false], ['team', true, true]]);
  assert.ok(seen.every(([url, auth]) => url.startsWith('https://api.github.com/') && auth === 'Bearer tok'));
  await assert.rejects(fetchRepos('other', 'tok'), /belongs to Me/);
});
