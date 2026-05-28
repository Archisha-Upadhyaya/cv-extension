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
  search_keywords?: string[] | null;
  target_locations?: string[] | null;
  minimum_salary?: number | null;
  updated_at: string;
}

export interface Profile {
  id: string;
  user_id: string;
  resume_text?: string | null;
  parsed_data?: Record<string, any> | null;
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
