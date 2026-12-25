'use client';

import { withoutBold, type ParsedResume } from '@career-autopilot/shared';

// A clean, read-only resume layout — replaces the old raw key/value (JSON-ish) dump.
// Empty sections are simply skipped so sparse resumes still look intentional.

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h3 className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 border-b border-gray-200 dark:border-gray-700 pb-1 mb-3">
        {title}
      </h3>
      {children}
    </section>
  );
}

function dateRange(start?: string | null, end?: string | null) {
  const range = [start, end].filter(Boolean).join(' – ');
  return range || null;
}

export default function ResumeView({ data }: { data: ParsedResume }) {
  const r = data.resume;
  const hasContact = data.email || data.phone || data.location || data.links?.length;

  return (
    <div className="text-gray-800 dark:text-gray-200">
      {/* Header */}
      <header className="mb-6">
        {data.full_name && (
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{data.full_name}</h2>
        )}
        {data.headline && (
          <p className="text-blue-600 dark:text-blue-400 font-medium">{data.headline}</p>
        )}
        {hasContact && (
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-gray-600 dark:text-gray-400">
            {data.email && <span>{data.email}</span>}
            {data.phone && <span>· {data.phone}</span>}
            {data.location && <span>· {data.location}</span>}
            {data.links?.map((l, i) => (
              <a
                key={i}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 dark:text-blue-400 hover:underline"
              >
                · {l.label || l.url}
              </a>
            ))}
          </div>
        )}
      </header>

      {r.summary && (
        <Section title="Summary">
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{r.summary}</p>
        </Section>
      )}

      {r.work?.length > 0 && (
        <Section title="Experience">
          <div className="space-y-4">
            {r.work.map((w, i) => (
              <div key={i}>
                <div className="flex flex-wrap justify-between gap-x-2">
                  <span className="font-semibold">
                    {w.title}
                    {w.company && <span className="font-normal text-gray-600 dark:text-gray-400"> · {w.company}</span>}
                  </span>
                  {dateRange(w.start_date, w.end_date) && (
                    <span className="text-sm text-gray-500 dark:text-gray-400">{dateRange(w.start_date, w.end_date)}</span>
                  )}
                </div>
                {w.location && <p className="text-sm text-gray-500 dark:text-gray-400">{w.location}</p>}
                {w.bullets?.length > 0 && (
                  <ul className="mt-1 list-disc list-outside ml-5 space-y-1 text-sm">
                    {w.bullets.map((b, j) => (
                      <li key={j}>{withoutBold(b)}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      {r.projects?.length > 0 && (
        <Section title="Projects">
          <div className="space-y-4">
            {r.projects.map((p, i) => (
              <div key={i}>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-semibold">{p.name}</span>
                  {p.url && (
                    <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
                      link
                    </a>
                  )}
                </div>
                {p.description && <p className="text-sm">{withoutBold(p.description)}</p>}
                {p.tech && p.tech.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {p.tech.map((t, j) => (
                      <span key={j} className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-zinc-700 text-gray-700 dark:text-gray-300">
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                {p.bullets && p.bullets.length > 0 && (
                  <ul className="mt-1 list-disc list-outside ml-5 space-y-1 text-sm">
                    {p.bullets.map((b, j) => (
                      <li key={j}>{withoutBold(b)}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      {r.skills?.length > 0 && (
        <Section title="Skills">
          <div className="space-y-2">
            {r.skills.map((s, i) => (
              <div key={i} className="flex flex-wrap items-baseline gap-2 text-sm">
                <span className="font-semibold min-w-28">{s.category}:</span>
                <span className="text-gray-600 dark:text-gray-400">{s.items.join(', ')}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {r.education?.length > 0 && (
        <Section title="Education">
          <div className="space-y-3">
            {r.education.map((e, i) => (
              <div key={i}>
                <div className="flex flex-wrap justify-between gap-x-2">
                  <span className="font-semibold">
                    {[e.degree, e.field].filter(Boolean).join(', ') || e.institution}
                  </span>
                  {dateRange(e.start_date, e.end_date) && (
                    <span className="text-sm text-gray-500 dark:text-gray-400">{dateRange(e.start_date, e.end_date)}</span>
                  )}
                </div>
                {(e.degree || e.field) && (
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {e.institution}
                    {e.gpa && ` · GPA: ${e.gpa}`}
                  </p>
                )}
                {e.details && e.details.length > 0 && (
                  <ul className="mt-1 list-disc list-outside ml-5 space-y-1 text-sm">
                    {e.details.map((d, j) => (
                      <li key={j}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      {r.certifications?.length > 0 && (
        <Section title="Certifications">
          <ul className="space-y-1 text-sm">
            {r.certifications.map((c, i) => (
              <li key={i}>
                <span className="font-medium">{c.name}</span>
                {(c.issuer || c.date) && (
                  <span className="text-gray-500 dark:text-gray-400">
                    {' '}
                    — {[c.issuer, c.date].filter(Boolean).join(', ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {r.achievements?.length > 0 && (
        <Section title="Achievements">
          <ul className="list-disc list-outside ml-5 space-y-1 text-sm">
            {r.achievements.map((a, i) => (
              <li key={i}>{withoutBold(a)}</li>
            ))}
          </ul>
        </Section>
      )}

      {r.languages && r.languages.length > 0 && (
        <Section title="Languages">
          <p className="text-sm text-gray-600 dark:text-gray-400">{r.languages.join(', ')}</p>
        </Section>
      )}
    </div>
  );
}
