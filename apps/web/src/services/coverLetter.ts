import { GoogleGenerativeAI } from '@google/generative-ai';
import type { Profile } from '@career-autopilot/shared';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

export async function generateCoverLetter(
  profile: Profile,
  job: { title: string; company: string; description?: string }
): Promise<string> {
  const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });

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

  const result = await model.generateContent(prompt);
  return result.response.text().trim();
}
