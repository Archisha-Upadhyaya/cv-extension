// Job search using the Adzuna API (free tier: 250 req/day).
// Sign up at https://developer.adzuna.com/ — you get an app_id and app_key.
// Set ADZUNA_APP_ID and ADZUNA_APP_KEY in your .env.local / Vercel env vars.
//
// Swap this file for any other source (Remotive, LinkedIn Unofficial, etc.)
// as long as you return the same RawJob shape.

export interface RawJob {
  title: string;
  company: string;
  url: string;
  description?: string;
  salary_range?: string;
  ai_analysis?: string;
}

interface FindJobsOptions {
  keywords: string[];
  locations: string[];
  minSalary?: number;
}

export async function findJobs({ keywords, locations, minSalary }: FindJobsOptions): Promise<RawJob[]> {
  const appId = process.env.ADZUNA_APP_ID;
  const appKey = process.env.ADZUNA_APP_KEY;

  if (!appId || !appKey) {
    console.warn('ADZUNA_APP_ID or ADZUNA_APP_KEY not set — returning empty job list');
    return [];
  }

  const allJobs: RawJob[] = [];

  // Search per location (Adzuna requires a country code, default us)
  const country = 'us';
  const query = keywords.join(' ');
  const location = locations.find((l) => !l.toLowerCase().includes('remote')) || locations[0] || '';

  const params = new URLSearchParams({
    app_id: appId,
    app_key: appKey,
    results_per_page: '20',
    what: query,
    where: location,
    ...(minSalary ? { salary_min: String(minSalary) } : {}),
    content_type: 'application/json',
  });

  try {
    const res = await fetch(
      `https://api.adzuna.com/v1/api/jobs/${country}/search/1?${params.toString()}`
    );
    if (!res.ok) {
      console.error('Adzuna API error:', res.status, await res.text());
      return [];
    }
    const data = await res.json();
    const results = data.results || [];

    for (const r of results) {
      allJobs.push({
        title: r.title,
        company: r.company?.display_name || 'Unknown',
        url: r.redirect_url,
        description: r.description,
        salary_range: r.salary_min && r.salary_max
          ? `$${Math.round(r.salary_min / 1000)}k – $${Math.round(r.salary_max / 1000)}k`
          : undefined,
      });
    }
  } catch (err) {
    console.error('Error fetching from Adzuna:', err);
  }

  return allJobs;
}
