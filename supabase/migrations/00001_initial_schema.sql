-- Enable pgvector to support Gemini/OpenAI embeddings for semantic match targeting
create extension if not exists vector with schema public;

-- 1. Create a users table mirroring Supabase auth.users for easier joins and profile logic
create table public.users (
  id uuid references auth.users on delete cascade primary key,
  email text not null,
  full_name text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 2. Master Profiles table: storing structured resume components and the matching embedding
create table public.profiles (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users on delete cascade not null,
  resume_text text, -- Raw parsed resume text
  parsed_data jsonb, -- Clean key-value pairs (skills, experience, etc.) extracted by Gemini 
  embedding vector(768), -- Embedding for semantic search (Gemini standard sizes are 768)
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique(user_id)
);

-- 2.5 User Settings/Preferences: Define job hunting criteria and CRON schedules
create table public.user_preferences (
  user_id uuid references public.users on delete cascade primary key,
  cron_time_utc time without time zone default '12:00:00', -- E.g. run at 12 PM UTC 
  is_cron_active boolean default true,
  search_keywords text[], -- e.g. ['Next.js', 'PostgreSQL']
  target_locations text[], -- e.g. ['United States', 'Remote']
  minimum_salary integer,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 3. Seen Jobs: A tiny table just for URLs to prevent deduplication/wasting API credits
create table public.seen_jobs (
  url text primary key, -- The URL is the unique identifier
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 4. Job Matches: Only stores jobs that passed the score threshold in memory!
create table public.job_matches (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.users on delete cascade not null,
  
  -- Job Details merged in (only saved if it's a match)
  title text not null,
  company text not null,
  url text not null,
  description text,
  salary_range text,
  
  -- Match details
  match_score float not null, -- 0.0 to 1.0 based on vector cosine similarity
  ai_analysis text, -- "Why this is a good match"
  status text default 'new' check (status in ('new', 'reviewed', 'rejected', 'applied')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 5. Applications: State tracking tracking the cover letter + application lifecycle 
create table public.applications (
  id uuid default gen_random_uuid() primary key,
  job_match_id uuid references public.job_matches on delete cascade not null,
  user_id uuid references public.users on delete cascade not null,
  cover_letter_draft text,
  resume_used jsonb,
  status text default 'draft' check (status in ('draft', 'submitted', 'interviewing', 'rejected', 'offer')),
  applied_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- ==========================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ==========================================

alter table public.users enable row level security;
alter table public.user_preferences enable row level security;
alter table public.profiles enable row level security;
alter table public.seen_jobs enable row level security;
alter table public.job_matches enable row level security;
alter table public.applications enable row level security;

-- Users
create policy "Users can view own record" on public.users for select using (auth.uid() = id);
create policy "Users can update own record" on public.users for update using (auth.uid() = id);

-- Preferences
create policy "Users can view own preferences" on public.user_preferences for select using (auth.uid() = user_id);
create policy "Users can update own preferences" on public.user_preferences for update using (auth.uid() = user_id);
create policy "Admin/Cron can read preferences" on public.user_preferences for select using (auth.role() = 'service_role');

-- Profiles
create policy "Users can view own profile" on public.profiles for select using (auth.uid() = user_id);
create policy "Users can insert own profile" on public.profiles for insert with check (auth.uid() = user_id);
create policy "Users can update own profile" on public.profiles for update using (auth.uid() = user_id);

-- Seen Jobs (CRON only needs to read/write, but allowing users to read is fine)
create policy "Anyone can view seen jobs" on public.seen_jobs for select using (true);
create policy "Authenticated can insert seen jobs" on public.seen_jobs for insert with check (auth.role() = 'authenticated' OR auth.role() = 'service_role');

-- Job Matches
create policy "Users can view own matches" on public.job_matches for select using (auth.uid() = user_id);
create policy "Users can insert own matches" on public.job_matches for insert with check (auth.uid() = user_id);
create policy "Users can update own matches" on public.job_matches for update using (auth.uid() = user_id);

-- Applications
create policy "Users can view own applications" on public.applications for select using (auth.uid() = user_id);
create policy "Users can insert own applications" on public.applications for insert with check (auth.uid() = user_id);
create policy "Users can update own applications" on public.applications for update using (auth.uid() = user_id);

-- ==========================================
-- AUTHENTICATION TRIGGERS
-- ==========================================

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.users (id, email, full_name)
  values (new.id, new.email, new.raw_user_meta_data->>'full_name');
  
  -- Create base preference row
  insert into public.user_preferences (user_id)
  values (new.id);
  
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
