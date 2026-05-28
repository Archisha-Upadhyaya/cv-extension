'use client';

import { useState } from 'react';
import { createClient } from '@/utils/supabase/client';

export default function ProfilePage() {
  const supabase = createClient();
  const [file, setFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<Record<string, any> | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleUpload = async () => {
    if (!file) return;
    setIsLoading(true);
    setError('');

    try {
      const formData = new FormData();
      formData.append('file', file);

      // Parse resume using Gemini API Route
      const res = await fetch('/api/resume/parse', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to parse');
      
      setParsedData(data.parsedData);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveToDatabase = async () => {
    if (!parsedData) return;
    setIsLoading(true);
    try {
      const { data: userData, error: authError } = await supabase.auth.getUser();
      if (authError || !userData?.user) throw new Error('Not authenticated');

      // Update or Insert to Supabase profiles
      const { error: dbError } = await supabase.from('profiles').upsert({
        user_id: userData.user.id,
        parsed_data: parsedData,
        // (Vector embedding generation omitted here, typically would trigger an Edge function on insert or do it immediately via another API)
      }, { onConflict: 'user_id' });

      if (dbError) throw dbError;
      alert('Profile saved successfully!');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto p-6 bg-white dark:bg-zinc-900 rounded-xl shadow mt-10">
      <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-6">Resume Parsing</h1>
      
      <div className="mb-6 flex space-x-4 items-center">
        <input 
          type="file" 
          accept=".pdf,.docx,.txt" 
          onChange={(e) => setFile(e.target.files?.[0] || null)}
          className="file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 text-gray-700 dark:text-gray-300"
        />
        <button 
          onClick={handleUpload}
          disabled={!file || isLoading}
          className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-6 rounded disabled:opacity-50"
        >
          {isLoading ? 'Parsing...' : 'Analyze with Gemini'}
        </button>
      </div>

      {error && <div className="text-red-500 mb-4 font-semibold">{error}</div>}

      {parsedData && (
        <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-zinc-800">
          <h2 className="text-xl font-semibold mb-4 text-gray-900 dark:text-white">Extracted Profile</h2>
          
          <pre className="text-sm overflow-auto text-gray-800 dark:text-gray-200 mb-6 bg-white dark:bg-zinc-900 p-4 border border-gray-200 dark:border-gray-700 rounded">
            {JSON.stringify(parsedData, null, 2)}
          </pre>

          <button 
            onClick={handleSaveToDatabase}
            disabled={isLoading}
            className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3 px-6 rounded"
          >
            Save to Master Profile
          </button>
        </div>
      )}
    </div>
  );
}
