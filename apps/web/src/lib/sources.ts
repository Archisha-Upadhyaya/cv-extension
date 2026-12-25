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
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(9000), headers: { 'User-Agent': 'career-autopilot/1.0' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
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

async function redditRows(path: string): Promise<RedditRow[]> {
  const result = await getJson(`https://arctic-shift.photon-reddit.com/api/posts/${path}`) as { data?: unknown };
  if (!Array.isArray(result.data)) throw new Error('unexpected response');
  return result.data as RedditRow[];
}

/** Which of these saved posts have been taken down, as far as the archive knows. */
export async function findRemovedReddit(ids: string[], subreddits: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  // Lookup by id covers every post but is often down; the newest posts of each subreddit are the fallback.
  const rows = await redditRows(`ids?ids=${ids.map(encodeURIComponent).join(',')}`).catch(async () => {
    const lists = await Promise.allSettled([...new Set(subreddits)].slice(0, 5).map(s => redditRows(`search?${new URLSearchParams({ subreddit: s, limit: '25', sort: 'desc' })}`)));
    return lists.flatMap(l => (l.status === 'fulfilled' ? l.value : []));
  });
  return new Set(rows.filter(r => r.id && ids.includes(r.id) && isRemoved(r)).map(r => r.id!));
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
