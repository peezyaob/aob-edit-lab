-- Dedicated, service-only render queue for the three AI Director treatments.
-- Kept separate from community_replay_clips and content_queue (publishing).
create table if not exists public.director_render_jobs (
  id uuid primary key default gen_random_uuid(),
  content_video_id uuid not null references public.content_videos(id) on delete cascade,
  version_index smallint not null check (version_index between 0 and 2),
  version_name text not null,
  plan_snapshot jsonb not null,
  status text not null default 'queued'
    check (status in ('queued','rendering','completed','failed')),
  output_path text,
  output_url text,
  error text,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (content_video_id, version_index)
);

create index if not exists director_render_jobs_status_created_idx
  on public.director_render_jobs(status, created_at);

alter table public.director_render_jobs enable row level security;

comment on table public.director_render_jobs is
  'Private render work queue for AI Director versions. Service-role worker only; never used by community replay renderer or content publishing queue.';
