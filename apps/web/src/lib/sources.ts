// Job post sources. Each returns plain-text posts; no source needs credentials.

export type SourcePost = {
  source: 'reddit' | 'hackernews';
  channel: string; // "r/forhire" or "Hacker News: Who is hiring? (December 2026)"
  id: string;
  url: string;
  title: string;
  body: string;
  author: string;
  createdAt: number; // epoch seconds
};
export type SourceResult = { posts: SourcePost[]; notice?: string };

const DAY = 86400;
const MAX_ARCHIVE_LAG_DAYS = 14;

async function getJson(url: string): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12_000), headers: { 'User-Agent': 'career-autopilot/1.0' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) { if (attempt === 2) throw error; }
  }
}

export function htmlToText(html: string): string {
  return html
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>[\s\S]*?<\/a>/gi, '$1') // HN shortens link text; keep the real URL
    .replace(/<p>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .trim();
}

type RedditRow = { id?: string; title?: string; selftext?: string; permalink?: string; created_utc?: number; author?: string; removed_by_category?: string | null; _meta?: { removal_type?: string; was_deleted_later?: boolean } | null };

/** Taken down by moderators, Reddit or the author. The archive can still hold the original text of such a post. */
export const isRemoved = (r: RedditRow) => !!r.removed_by_category || !!r._meta?.removal_type || !!r._meta?.was_deleted_later || /^\[\s*(removed|deleted)/i.test((r.selftext || '').trim()) || /^\[\s*(removed|deleted) by/i.test(r.title || '');

/**
 * Newest posts of one subreddit from the Arctic Shift archive. The archive can lag behind Reddit, so when its
 * newest post is older than the window (up to 14 days), the window is measured back from that post instead.
 */
export function selectRedditPosts(rows: RedditRow[], subreddit: string, days: number, now: number): SourceResult {
  const usable = rows.filter(r => r.id && r.title && r.created_utc && r.permalink && /^\/r\/[A-Za-z0-9_]+\/comments\/[A-Za-z0-9]+\//.test(r.permalink));
  if (!usable.length) return { posts: [], notice: `r/${subreddit}: no posts available` };
  const newest = Math.max(...usable.map(r => r.created_utc!));
  const lagDays = Math.floor((now - newest) / DAY);
  let anchor = now;
  let notice: string | undefined;
  if (lagDays >= days) {
    if (lagDays > MAX_ARCHIVE_LAG_DAYS) return { posts: [], notice: `r/${subreddit}: the Reddit archive is ${lagDays} days behind, so it was skipped` };
    anchor = newest;
    notice = `r/${subreddit}: the Reddit archive is ${lagDays} days behind, so these posts are older than your limit`;
  }
  const posts = usable
    .filter(r => r.created_utc! >= anchor - days * DAY)
    .filter(r => !isRemoved(r))
    .filter(r => !/^\W*for\s*hire\b/i.test(r.title!) && /\bhiring\b|\blooking for\b|\bseeking\b|\bopportunity\b/i.test(`${r.title} ${r.selftext || ''}`))
    .map(r => ({
      source: 'reddit' as const, channel: `r/${subreddit}`, id: r.id!, url: `https://www.reddit.com${r.permalink}`,
      title: r.title!, body: r.selftext || '', author: r.author || '', createdAt: r.created_utc!,
    }));
  return { posts, notice };
}

export async function fetchReddit(subreddit: string, days: number): Promise<SourceResult> {
  // No `after` parameter: the archive currently answers it with HTTP 500, and the window is applied here anyway.
  const query = new URLSearchParams({ subreddit, limit: '25', sort: 'desc' });
  return selectRedditPosts(await redditRows(`search?${query}`), subreddit, days, Date.now() / 1000);
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** The archive turned the request away: it redirects to itself or says so when it has had enough. */
class RefusedError extends Error {}

async function redditRows(path: string, attempts = 2): Promise<RedditRow[]> {
  let problem = '';
  for (let i = 0; i < attempts; i++) {
    if (i) await pause(1500);
    let response: Response;
    try { response = await fetch(`https://arctic-shift.photon-reddit.com/api/posts/${path}`, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'career-autopilot/1.0' } }); }
    catch (error) { problem = error instanceof Error ? error.message : 'request failed'; continue; }
    if (response.status === 429 || (response.status >= 300 && response.status < 400)) throw new RefusedError(`HTTP ${response.status}`);
    const result = await response.json().catch(() => ({})) as { data?: unknown };
    if (response.ok && Array.isArray(result.data)) return result.data as RedditRow[];
    problem = `HTTP ${response.status}`;
  }
  throw new Error(problem);
}

/** Which of these saved posts have been taken down, as far as the archive knows. */
export async function findRemovedReddit(ids: string[], subreddits: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  // Lookup by id covers every post but is often down; the newest posts of each subreddit are the fallback.
  const rows = await redditRows(`ids?ids=${ids.map(encodeURIComponent).join(',')}`, 1).catch(async () => {
    const rows: RedditRow[] = [];
    for (const s of [...new Set(subreddits)].slice(0, 3)) {
      try { rows.push(...await redditRows(`search?${new URLSearchParams({ subreddit: s, limit: '25', sort: 'desc' })}`, 1)); } catch (error) { if (error instanceof RefusedError) break; }
    }
    return rows;
  });
  return new Set(rows.filter(r => r.id && ids.includes(r.id) && isRemoved(r)).map(r => r.id!));
}

/**
 * Reads several subreddits one after another, in a different order each time, and stops when the archive refuses:
 * it turns away clients that ask for much at once.
 */
export async function fetchSubreddits(subreddits: string[], days: number, until: number): Promise<SourceResult & { notices: string[] }> {
  const posts: SourcePost[] = [];
  const notices: string[] = [];
  const order = subreddits.map(name => ({ name, at: Math.random() })).sort((a, b) => a.at - b.at);
  let read = 0;
  for (const { name } of order) {
    if (read && Date.now() > until) { notices.push(`${order.length - read} subreddits are left for the next run`); break; }
    if (read) await pause(1000);
    read++;
    try {
      const result = await fetchReddit(name, days);
      posts.push(...result.posts);
      if (result.notice) notices.push(result.notice);
    } catch (error) {
      if (error instanceof RefusedError) { notices.push(`The Reddit archive is refusing requests at the moment, so ${posts.length ? 'some subreddits were' : 'Reddit was'} skipped. You can add Reddit posts yourself on the Job matches page`); break; }
      notices.push(`r/${name}: the Reddit archive did not answer (${error instanceof Error ? error.message : 'unknown error'})`);
    }
  }
  return { posts, notices };
}

type HnHit = { objectID: string; title?: string; comment_text?: string; parent_id?: number; author?: string; created_at_i: number };

/** Top-level posts in the current monthly "Ask HN: Who is hiring?" thread. The whole month counts as current. */
export async function fetchHackerNews(): Promise<SourceResult> {
  const api = 'https://hn.algolia.com/api/v1/search_by_date';
  const threads = await getJson(`${api}?tags=story,author_whoishiring&hitsPerPage=6`) as { hits?: HnHit[] };
  const thread = threads.hits?.find(h => /who is hiring/i.test(h.title || ''));
  if (!thread) return { posts: [], notice: 'Hacker News: no current hiring thread found' };
  const comments = await getJson(`${api}?tags=comment,story_${thread.objectID}&hitsPerPage=1000`) as { hits?: HnHit[] };
  const posts = (comments.hits || [])
    .filter(h => String(h.parent_id) === thread.objectID && h.comment_text)
    .map(h => {
      const body = htmlToText(h.comment_text!);
      return {
        source: 'hackernews' as const, channel: `Hacker News: ${thread.title!.replace(/^Ask HN:\s*/i, '')}`, id: h.objectID, url: `https://news.ycombinator.com/item?id=${h.objectID}`,
        title: body.split('\n')[0].slice(0, 200), body, author: h.author || '', createdAt: h.created_at_i,
      };
    });
  return { posts };
}
