import { NextRequest, NextResponse } from 'next/server';
import { SchemaType, type Schema } from '@google/generative-ai';
import { emptyParsedResume, type ParsedResume } from '@career-autopilot/shared';
import { createClient } from '@/utils/supabase/server';
import { geminiModel, withGemini } from '@/lib/gemini';

// Structured-output schema handed to Gemini. Forcing application/json + a schema
// is far more reliable than asking for JSON in the prompt and regex-matching it.
const resumeSchema: Schema = {
  type: SchemaType.OBJECT,
  properties: {
    full_name: { type: SchemaType.STRING },
    email: { type: SchemaType.STRING },
    phone: { type: SchemaType.STRING },
    location: { type: SchemaType.STRING, description: 'City, Country if present' },
    headline: { type: SchemaType.STRING, description: 'Current title / professional headline' },
    links: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          label: { type: SchemaType.STRING, description: 'e.g. GitHub, LinkedIn, Portfolio' },
          url: { type: SchemaType.STRING },
        },
        required: ['url'],
      },
    },
    resume: {
      type: SchemaType.OBJECT,
      properties: {
        summary: { type: SchemaType.STRING, description: 'Professional summary / objective' },
        work: {
          type: SchemaType.ARRAY,
          items: {
            type: SchemaType.OBJECT,
            properties: {
              company: { type: SchemaType.STRING },
              title: { type: SchemaType.STRING },
              location: { type: SchemaType.STRING },
              start_date: { type: SchemaType.STRING, description: 'e.g. "Jan 2022"' },
              end_date: { type: SchemaType.STRING, description: 'e.g. "Present"' },
              bullets: {
                type: SchemaType.ARRAY,
                items: { type: SchemaType.STRING },
                description: 'Responsibilities/achievements, kept as separate bullet points',
              },
            },
            required: ['company', 'title'],
          },
        },
        education: {
          type: SchemaType.ARRAY,
          items: {
            type: SchemaType.OBJECT,
            properties: {
              institution: { type: SchemaType.STRING },
              degree: { type: SchemaType.STRING },
              field: { type: SchemaType.STRING },
              start_date: { type: SchemaType.STRING },
              end_date: { type: SchemaType.STRING },
              gpa: { type: SchemaType.STRING },
              details: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
            },
            required: ['institution'],
          },
        },
        skills: {
          type: SchemaType.ARRAY,
          description: 'Skills grouped by category, e.g. Languages, Frameworks, Tools',
          items: {
            type: SchemaType.OBJECT,
            properties: {
              category: { type: SchemaType.STRING },
              items: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
            },
            required: ['category', 'items'],
          },
        },
        projects: {
          type: SchemaType.ARRAY,
          items: {
            type: SchemaType.OBJECT,
            properties: {
              name: { type: SchemaType.STRING },
              description: { type: SchemaType.STRING },
              url: { type: SchemaType.STRING },
              tech: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
              bullets: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
            },
            required: ['name'],
          },
        },
        certifications: {
          type: SchemaType.ARRAY,
          items: {
            type: SchemaType.OBJECT,
            properties: {
              name: { type: SchemaType.STRING },
              issuer: { type: SchemaType.STRING },
              date: { type: SchemaType.STRING },
            },
            required: ['name'],
          },
        },
        achievements: {
          type: SchemaType.ARRAY,
          items: { type: SchemaType.STRING },
          description: 'Awards, honors, or standalone accomplishments',
        },
        languages: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
      },
    },
  },
  required: ['full_name', 'email', 'resume'],
};

// Merge Gemini output onto a fully-populated default so every array/field the UI
// expects always exists, even when the model omits an empty section.
function normalize(raw: Partial<ParsedResume>): ParsedResume {
  const base = emptyParsedResume();
  const r = (raw.resume ?? {}) as Partial<ParsedResume['resume']>;
  return {
    full_name: raw.full_name ?? '',
    email: raw.email ?? '',
    phone: raw.phone ?? '',
    location: raw.location ?? '',
    headline: raw.headline ?? '',
    links: Array.isArray(raw.links) ? raw.links.filter((l) => l && l.url) : [],
    resume: {
      summary: r.summary ?? '',
      work: r.work ?? base.resume.work,
      education: r.education ?? base.resume.education,
      skills: r.skills ?? base.resume.skills,
      projects: r.projects ?? base.resume.projects,
      certifications: r.certifications ?? base.resume.certifications,
      achievements: r.achievements ?? base.resume.achievements,
      languages: r.languages ?? base.resume.languages,
    },
  };
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Please sign in' }, { status: 401 });
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({ error: 'Gemini API key is not configured on the server' }, { status: 500 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }
    if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: 'File must be 5 MB or smaller' }, { status: 400 });

    const bytes = await file.arrayBuffer();
    const base64Data = Buffer.from(bytes).toString('base64');

    const systemPrompt = `You are a professional resume parser. Extract structured information from the uploaded resume.

Rules:
- Preserve detail. Keep each role's responsibilities/achievements as SEPARATE bullet points — do not collapse them into a single summary.
- Group skills into sensible categories (e.g. "Languages", "Frameworks", "Tools", "Soft Skills").
- Capture every distinct job, education entry, project, and certification you find — there is no fixed limit.
- Leave a field as an empty string or empty array if the information is genuinely absent. Do not invent data.`;

    const result = await withGemini(client => client.getGenerativeModel({
      model: geminiModel, generationConfig: { responseMimeType: 'application/json', responseSchema: resumeSchema },
    }).generateContent([
      { text: systemPrompt },
      { inlineData: { mimeType: file.type, data: base64Data } },
    ]));

    const responseText = result.response.text();

    let raw: Partial<ParsedResume>;
    try {
      raw = JSON.parse(responseText);
    } catch {
      // Fallback: pull the first JSON object out of the response if extra text leaked in.
      const match = responseText.match(/\{[\s\S]*\}/);
      if (!match) throw new Error('Model did not return JSON');
      raw = JSON.parse(match[0]);
    }

    const parsedData = normalize(raw);

    if (!parsedData.full_name && !parsedData.email) {
      return NextResponse.json(
        { error: 'Could not extract a name or email from this file — is it a resume?' },
        { status: 422 },
      );
    }

    return NextResponse.json({ success: true, parsedData });
  } catch (error: unknown) {
    console.error('Error parsing resume:', error);
    return NextResponse.json({ error: (error instanceof Error ? error.message : '') || 'Failed to parse resume' }, { status: 500 });
  }
}
