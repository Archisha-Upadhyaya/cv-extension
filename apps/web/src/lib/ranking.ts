import type { SourcePost } from './sources.ts';

/** Whole-word match, so "go" does not match "google" while "c++" and ".net" still work. */
export function mentions(text: string, term: string): boolean {
  const escaped = term.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return !!escaped && new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`).test(text.toLowerCase());
}

/**
 * Chooses which posts are worth a model call: a keyword hit is required when keywords are set, the most resume
 * overlap comes first, and channels take turns so that a busy one cannot crowd out the rest.
 */
export function pickCandidates(posts: SourcePost[], keywords: string[], skills: string[], limit: number): SourcePost[] {
  const channels = new Map<string, Array<{ post: SourcePost; score: number }>>();
  for (const post of new Map(posts.map(p => [p.url, p])).values()) {
    const text = `${post.title} ${post.body}`;
    const hits = keywords.filter(k => mentions(text, k)).length;
    if (keywords.length && !hits) continue;
    const score = hits * 3 + Math.min(10, skills.filter(s => mentions(text, s)).length);
    channels.set(post.channel, [...(channels.get(post.channel) || []), { post, score }]);
  }
  const queues = [...channels.values()].map(q => q.sort((a, b) => b.score - a.score || b.post.createdAt - a.post.createdAt));
  const picked: SourcePost[] = [];
  while (picked.length < limit && queues.some(q => q.length)) {
    for (const queue of queues) { const next = queue.shift(); if (next && picked.length < limit) picked.push(next.post); }
  }
  return picked;
}

/** A cheap guess, made before the model reads the post, at whether it takes applications by email or message. */
export function looksDirect(post: SourcePost): boolean {
  const text = `${post.title} ${post.body}`;
  return /[\w.+-]+@[\w-]+\.\w+/.test(text) || /\w\s*[[({<]\s*(at|@)\s*[\])}>]\s*\w/i.test(text) || /\w+ at [\w-]+ dot \w+/i.test(text)
    || (post.source === 'reddit' && /\b(dms?|pms?|inbox|message me|chat me|send (me )?a message|comment below)\b/i.test(text));
}

export type KnownJob = { title: string; company: string; email: string; author: string };
const companyKey = (value: string) => value.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\b(inc|llc|ltd|limited|gmbh|corp|corporation|co|pvt|k\.k|the)\b\.?/g, ' ').replace(/[^\p{L}\p{N}]+/gu, '');
const LEVELS = new Set(['senior', 'sr', 'junior', 'jr', 'lead', 'staff', 'principal', 'mid', 'level', 'the', 'a', 'of', 'and', 'for', 'remote', 'part', 'full', 'time', 'software', 'i', 'ii', 'iii']);
const titleWords = (value: string) => {
  const words = value.toLowerCase().replace(/full[\s-]*stack/g, 'fullstack').replace(/front[\s-]*end/g, 'frontend').replace(/back[\s-]*end/g, 'backend').split(/[^\p{L}\p{N}+#]+/u).filter(Boolean).map(w => (w === 'developer' ? 'engineer' : w));
  const telling = words.filter(w => !LEVELS.has(w));
  return new Set(telling.length ? telling : words);
};

/** Whether a post offers a job that is already known, for example because it was posted again under a new link. */
export function sameJob(a: KnownJob, b: KnownJob): boolean {
  const [companyA, companyB] = [companyKey(a.company), companyKey(b.company)];
  const known = (company: string) => !!company && company !== 'unknown';
  const sameEmployer = known(companyA) && known(companyB) ? companyA === companyB
    : (!!a.email && a.email === b.email) || (!!a.author && a.author.toLowerCase() === b.author.toLowerCase());
  if (!sameEmployer) return false;
  const [x, y] = [titleWords(a.title), titleWords(b.title)];
  const shared = [...x].filter(w => y.has(w)).length;
  return shared / (x.size + y.size - shared) >= 0.6;
}
