/** The address people use to reach the app: APP_URL when set, otherwise where this request came in. */
export const appOrigin = (request: Request) => (process.env.APP_URL || '').trim().replace(/\/+$/, '') || new URL(request.url).origin;
/** Back to one job, with a message to show. */
export const jobPage = (origin: string, matchId: string, error: string) => Response.redirect(`${origin}/dashboard/jobs${matchId ? `/${encodeURIComponent(matchId)}` : ''}?${new URLSearchParams({ error })}`);
