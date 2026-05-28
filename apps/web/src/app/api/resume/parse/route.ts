import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';

// Initialize Gemini with the server environment variable
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

export async function POST(request: NextRequest) {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json({ error: 'Gemini API key is not configured on the server' }, { status: 500 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }

    // Prepare file data
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const base64Data = buffer.toString('base64');
    
    // Choose model
    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

    const systemPrompt = `You are a professional resume parser. Your task is to extract structured information from the uploaded resume file and return it as a valid JSON object.

IMPORTANT INSTRUCTIONS:
1. Extract information accurately from the resume
2. Return ONLY a valid JSON object with the exact structure shown below
3. Do not include any markdown formatting, explanations, or additional text
4. If a field is not found, use an empty string ""
5. For experience and skills, provide meaningful summaries, not just raw text

Required JSON structure:
{
  "name": "Full name of the person",
  "email": "Email address", 
  "phone": "Phone number (formatted nicely)",
  "experience": "Professional experience summary (2-3 sentences highlighting key roles and achievements)",
  "skills": "Key technical and professional skills (comma-separated list)",
  "achievements": "Notable achievements, awards, or accomplishments",
  "education": "Educational background (degrees, institutions, dates)",
  "summary": "Professional summary or objective statement"
}`;

    // Pass file base64 directly to Gemini
    const result = await model.generateContent([
      { text: systemPrompt },
      {
        inlineData: {
          mimeType: file.type,
          data: base64Data
        }
      }
    ]);

    const responseText = result.response.text();

    // Clean markdown
    let cleanedResponse = responseText.trim();
    cleanedResponse = cleanedResponse.replace(/```json\n?|\n?```/g, '');
    cleanedResponse = cleanedResponse.replace(/```\n?|\n?```/g, '');

    const jsonMatch = cleanedResponse.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('No JSON object found in response');
    }

    const parsedData = JSON.parse(jsonMatch[0]);

    return NextResponse.json({ success: true, parsedData });
  } catch (error: any) {
    console.error('Error parsing resume:', error);
    return NextResponse.json({ error: error.message || 'Failed to parse resume' }, { status: 500 });
  }
}
