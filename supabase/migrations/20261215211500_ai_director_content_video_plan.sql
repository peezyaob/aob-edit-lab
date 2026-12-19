-- AI Director handoff: keep the creative plan on the same incoming-video row
-- that the scheduled Editor API already reads. The table remains service-only.
alter table public.content_videos
  add column if not exists director_plan jsonb,
  add column if not exists director_status text,
  add column if not exists director_updated_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.content_videos'::regclass
      and conname = 'content_videos_director_status_check'
  ) then
    alter table public.content_videos
      add constraint content_videos_director_status_check
      check (director_status is null or director_status in ('pending', 'ready', 'failed'));
  end if;
end $$;

comment on column public.content_videos.director_plan is
  'AOB AI Director three-treatment creative brief for the scheduled Editor run. Written by the authenticated AI Director Edge Function.';
comment on column public.content_videos.director_status is
  'AI Director handoff status: pending, ready or failed.';
comment on column public.content_videos.director_updated_at is
  'Timestamp when the AI Director last wrote the creative brief.';
