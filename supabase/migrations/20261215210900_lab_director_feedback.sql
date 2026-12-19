-- Private preference history for the AOB Edit Lab AI Director.
-- All reads/writes go through the authenticated aob-ai-director Edge Function.
create table if not exists public.lab_director_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  event text not null check (event in ('user_edit','accepted_version','rejected_version','liked_style','disliked_style')),
  field text not null,
  before_value jsonb,
  after_value jsonb,
  source text not null default 'lab-ui',
  context jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists lab_director_feedback_user_recent_idx
  on public.lab_director_feedback (user_id, created_at desc);
create index if not exists lab_director_feedback_video_recent_idx
  on public.lab_director_feedback (video_id, created_at desc);
alter table public.lab_director_feedback enable row level security;
comment on table public.lab_director_feedback is
  'Private AI Director learning events. Read/write through the authenticated AOB AI Director Edge Function only; no client policies.';
