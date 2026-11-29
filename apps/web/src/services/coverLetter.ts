import { geminiModel, withGemini } from '@/lib/gemini';
import type { Profile } from '@career-autopilot/shared';

export async function generateCoverLetter(
  profile: Profile,
  job: { title: string; company: string; description?: string }
): Promise<string> {
  const prompt = `Write a concise, tailored cover letter for the following job application.

APPLICANT PROFILE:
${profile.resume_text || [profile.full_name, profile.headline].filter(Boolean).join('\n')}

JOB:
Title: ${job.title}
Company: ${job.company}
${job.description ? `Description:\n${job.description.slice(0, 2000)}` : ''}

Rules:
- 3 short paragraphs max
- First paragraph: why this role, mention company by name
- Second paragraph: 2–3 specific achievements from the resume that match the role
- Third paragraph: brief closing and call to action
- No fluff, no "I am excited to", no generic filler
- Output only the letter text, no subject line`;

  const result = await withGemini(client => client.getGenerativeModel({ model: geminiModel }).generateContent(prompt));
  return result.response.text().trim();
}
