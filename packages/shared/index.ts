export interface User {
  id: string;
  email: string;
  full_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserPreference {
  user_id: string;
  cron_time_utc: string; // e.g., '12:00:00'
  is_cron_active: boolean;
  apply_mode: 'auto' | 'ask'; // 'auto' = apply immediately; 'ask' = send WhatsApp for approval
  whatsapp_phone?: string | null; // E.164 format e.g. +14155238886
  search_keywords?: string[] | null;
  target_locations?: string[] | null;
  minimum_salary?: number | null;
  updated_at: string;
}

// ============================================================
// Structured resume model
// ------------------------------------------------------------
// Repeatable, variable-length sections are arrays of objects so we never hit
// the "limited fields" problem of flat columns (job1, job2, ...). This shape is
// stored verbatim in profiles.resume (jsonb).
// ============================================================

export interface ResumeLink {
  label?: string | null; // e.g. "GitHub", "LinkedIn", "Portfolio"
  url: string;
}

export interface WorkExperience {
  company: string;
  title: string;
  location?: string | null;
  start_date?: string | null; // free-form, e.g. "Jan 2022"
  end_date?: string | null; // free-form, e.g. "Present"
  bullets: string[]; // achievement/responsibility bullet points
  tech?: string[]; // technologies used
}

export interface Education {
  institution: string;
  location?: string | null;
  degree?: string | null; // e.g. "B.Tech"
  field?: string | null; // e.g. "Computer Science"
  start_date?: string | null;
  end_date?: string | null;
  gpa?: string | null;
  details?: string[];
}

export interface Project {
  name: string;
  tagline?: string | null; // e.g. "Full-Stack AI Chrome Extension"
  description?: string | null;
  url?: string | null; // where it runs
  repo?: string | null; // source code
  period?: string | null; // e.g. "2025" or "2026-Present"
  tech?: string[]; // technologies used
  bullets?: string[];
}

export interface Certification {
  name: string;
  issuer?: string | null;
  date?: string | null;
  kind?: string | null; // e.g. "Online Certification Course"
}

export interface SkillGroup {
  category: string; // e.g. "Languages", "Frameworks", "Tools"
  items: string[];
}

// The nested sections stored in profiles.resume (jsonb).
export interface StructuredResume {
  summary?: string | null; // professional summary / objective
  work: WorkExperience[];
  education: Education[];
  skills: SkillGroup[];
  projects: Project[];
  certifications: Certification[];
  achievements: string[]; // awards, honors, standalone accomplishments
  languages?: string[]; // spoken languages
}

// The full payload returned by the resume parser and saved to a profile:
// scalar header fields + the nested StructuredResume.
export interface ParsedResume {
  full_name: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  links: ResumeLink[];
  resume: StructuredResume;
}

export function emptyStructuredResume(): StructuredResume {
  return {
    summary: '',
    work: [],
    education: [],
    skills: [],
    projects: [],
    certifications: [],
    achievements: [],
    languages: [],
  };
}

export function emptyParsedResume(): ParsedResume {
  return {
    full_name: '',
    email: '',
    phone: '',
    location: '',
    headline: '',
    links: [],
    resume: emptyStructuredResume(),
  };
}

/** Resume texts may mark bold parts as **bold**. */
export const withoutBold = (text: string) => text.replace(/\*\*/g, '');

// Flatten a parsed resume into plain text — the source for the match embedding
// and a handy fallback for any "copy as text" feature.
export function flattenResumeText(p: ParsedResume): string {
  const r = p.resume;
  const lines: string[] = [];

  if (p.full_name) lines.push(p.full_name);
  if (p.headline) lines.push(p.headline);
  const contact = [p.email, p.phone, p.location].filter(Boolean).join(' | ');
  if (contact) lines.push(contact);
  if (p.links?.length) lines.push(p.links.map((l) => l.url).join(' | '));

  if (r.summary) lines.push('\nSUMMARY\n' + r.summary);

  if (r.work?.length) {
    lines.push('\nEXPERIENCE');
    for (const w of r.work) {
      const when = [w.start_date, w.end_date].filter(Boolean).join(' - ');
      lines.push(`${w.title} @ ${w.company}${when ? ` (${when})` : ''}`);
      for (const b of w.bullets || []) lines.push(`- ${b}`);
      if (w.tech?.length) lines.push(`Tech: ${w.tech.join(', ')}`);
    }
  }

  if (r.projects?.length) {
    lines.push('\nPROJECTS');
    for (const pr of r.projects) {
      lines.push(`${pr.name}${pr.tagline ? `: ${pr.tagline}` : ''}${pr.tech?.length ? ` [${pr.tech.join(', ')}]` : ''}`);
      if (pr.description) lines.push(pr.description);
      for (const b of pr.bullets || []) lines.push(`- ${b}`);
    }
  }

  if (r.skills?.length) {
    lines.push('\nSKILLS');
    for (const s of r.skills) lines.push(`${s.category}: ${s.items.join(', ')}`);
  }

  if (r.education?.length) {
    lines.push('\nEDUCATION');
    for (const e of r.education) {
      const deg = [e.degree, e.field].filter(Boolean).join(', ');
      const when = [e.start_date, e.end_date].filter(Boolean).join(' - ');
      lines.push(`${deg ? deg + ' — ' : ''}${e.institution}${when ? ` (${when})` : ''}`);
    }
  }

  if (r.certifications?.length) {
    lines.push('\nCERTIFICATIONS');
    for (const c of r.certifications) lines.push([c.name, c.issuer, c.date].filter(Boolean).join(' — '));
  }

  if (r.achievements?.length) {
    lines.push('\nACHIEVEMENTS');
    for (const a of r.achievements) lines.push(`- ${a}`);
  }

  if (r.languages?.length) lines.push('\nLANGUAGES\n' + r.languages.join(', '));

  return withoutBold(lines.join('\n')).trim();
}

export interface Profile {
  id: string;
  user_id: string;
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  headline?: string | null;
  links?: ResumeLink[] | null;
  resume?: StructuredResume | null;
  resume_text?: string | null;
  embedding?: number[] | null; // length 768
  created_at: string;
  updated_at: string;
}

export interface SeenJob {
  url: string;
  created_at: string;
}

export interface JobMatch {
  id: string;
  user_id: string;
  title: string;
  company: string;
  url: string;
  description?: string | null;
  salary_range?: string | null;
  match_score: number;
  ai_analysis?: string | null;
  status: 'new' | 'reviewed' | 'rejected' | 'applied';
  created_at: string;
}

export interface Application {
  id: string;
  job_match_id: string;
  user_id: string;
  cover_letter_draft?: string | null;
  resume_used?: Record<string, any> | null;
  status: 'draft' | 'submitted' | 'interviewing' | 'rejected' | 'offer';
  applied_at?: string | null;
  created_at: string;
}

const asArray = <T,>(value: unknown): T[] => (Array.isArray(value) ? value.filter((v) => v !== null && v !== undefined) : []);

// Stored or model-generated resumes may miss sections. Returns null when the value is not a resume at all.
export function coerceParsedResume(value: unknown): ParsedResume | null {
  const p = value as Partial<ParsedResume> | null;
  if (!p || typeof p !== 'object' || !p.resume || typeof p.resume !== 'object') return null;
  const r = p.resume as Partial<StructuredResume>;
  return {
    full_name: p.full_name ?? '',
    email: p.email ?? '',
    phone: p.phone ?? '',
    location: p.location ?? '',
    headline: p.headline ?? '',
    links: asArray<ResumeLink>(p.links).filter((l) => l.url),
    resume: {
      summary: r.summary ?? '',
      work: asArray<WorkExperience>(r.work).map((w) => ({ ...w, bullets: asArray<string>(w.bullets), ...(w.tech ? { tech: asArray<string>(w.tech) } : {}) })),
      education: asArray<Education>(r.education),
      skills: asArray<SkillGroup>(r.skills).map((s) => ({ ...s, items: asArray<string>(s.items) })),
      projects: asArray<Project>(r.projects).map((x) => ({ ...x, tech: asArray<string>(x.tech), bullets: asArray<string>(x.bullets) })),
      certifications: asArray<Certification>(r.certifications),
      achievements: asArray<string>(r.achievements),
      languages: asArray<string>(r.languages),
    },
  };
}
