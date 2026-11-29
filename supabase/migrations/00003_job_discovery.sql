-- Run after 00001 and 00002. Existing matches and applications are preserved.
create table public.job_postings (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  source_id text not null,
  url text not null unique,
  title text not null,
  company text,
  description text,
  location text,
  remote_type text check (remote_type in ('remote', 'hybrid', 'onsite')),
  employment_type text check (employment_type in ('full_time', 'internship', 'contract', 'freelance')),
  posted_at timestamptz not null,
  fetched_at timestamptz not null default now(),
  raw jsonb,
  unique(source, source_id)
);
alter table public.job_postings enable row level security;
alter table public.job_matches add column job_id uuid references public.job_postings(id) on delete cascade;
alter table public.job_matches add column notified_at timestamptz;
alter table public.job_matches add constraint job_matches_user_job_unique unique(user_id, job_id);
create policy "Users can view matched postings" on public.job_postings for select to authenticated
  using (exists (select 1 from public.job_matches m where m.job_id = job_postings.id and m.user_id = auth.uid()));

alter table public.user_preferences
  add column timezone text not null default 'Asia/Kolkata',
  add column digest_time time not null default '08:00',
  add column posted_within_days integer not null default 3 check (posted_within_days between 1 and 30),
  add column remote_preference text not null default 'any' check (remote_preference in ('any', 'remote', 'hybrid', 'onsite')),
  add column employment_types text[] not null default '{}',
  add column subreddits text[] not null default array['forhire', 'jobbit', 'developersIndia'],
  add column telegram_chat_id text,
  add column max_jobs_per_digest integer not null default 10 check (max_jobs_per_digest between 1 and 10);

-- One-time tokens are readable and writable only by the service role.
create table public.telegram_connections (
  token_hash text primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.telegram_connections enable row level security;

create function public.consume_telegram_connection(p_hash text, p_chat_id text)
returns boolean language plpgsql security definer set search_path = public as $$
declare connected_user uuid;
begin
  delete from public.telegram_connections where token_hash = p_hash and expires_at > now() returning user_id into connected_user;
  if connected_user is null then return false; end if;
  update public.user_preferences set telegram_chat_id = p_chat_id where user_id = connected_user;
  return true;
end;
$$;
revoke all on function public.consume_telegram_connection(text, text) from public, anon, authenticated;
grant execute on function public.consume_telegram_connection(text, text) to service_role;

create table public.digest_runs (
  user_id uuid not null references public.users(id) on delete cascade,
  local_date date not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (user_id, local_date)
);
alter table public.digest_runs enable row level security;
