-- Paid cinematic effects (Runway, Higgsfield) for the Edit Lab (owner, 2026-12-18).
-- Tap-only: a row starts as a price quote; the worker only runs rows he confirmed.
-- Service-only table (like director_render_jobs): the Lab reaches it through aob-ai-director.
create table if not exists public.director_fx_jobs (
  id uuid primary key default gen_random_uuid(),
  content_video_id uuid not null references public.content_videos(id) on delete cascade,
  provider text not null check (provider in ('runway','higgsfield')),
  model text not null,
  start_seconds numeric not null default 0 check (start_seconds >= 0),
  seconds integer not null check (seconds between 1 and 30),
  prompt text not null check (char_length(prompt) between 3 and 1000),
  quote_usd numeric(8,2) not null check (quote_usd > 0),
  status text not null default 'quoted'
    check (status in ('quoted','confirmed','running','completed','failed','cancelled')),
  charged boolean not null default false,
  provider_task text,
  output_path text,
  error text,
  created_by uuid,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists director_fx_jobs_status_idx on public.director_fx_jobs(status, confirmed_at);
create index if not exists director_fx_jobs_video_idx on public.director_fx_jobs(content_video_id, created_at desc);

alter table public.director_fx_jobs enable row level security;
-- No policies: only the service role (Edge Functions) reads or writes this table.

comment on table public.director_fx_jobs is
  'Paid AI video effects. Quoted price shown to the owner first; runs only after he confirms; monthly cap enforced in aob-ai-director.';
