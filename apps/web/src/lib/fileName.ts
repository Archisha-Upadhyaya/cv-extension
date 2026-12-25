import type { ParsedResume } from '@career-autopilot/shared';

export function resumeFileName(data: Pick<ParsedResume, 'full_name'>, company?: string | null): string {
  const part = (value: string) => value.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return `${[part(data.full_name), 'Resume', part(company || '')].filter(Boolean).join('_')}.pdf`;
}
