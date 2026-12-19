-- Render progress (owner, 2026-12-19): which step a Director render is on, so the Lab can show
-- "Cutting pauses…" instead of a bare "rendering". Additive; existing rows keep NULL.
alter table public.director_render_jobs
  add column if not exists stage text,
  add column if not exists stage_at timestamptz;

alter table public.director_render_jobs
  drop constraint if exists director_render_jobs_stage_check;
alter table public.director_render_jobs
  add constraint director_render_jobs_stage_check
  check (stage is null or stage in ('waiting','analyzing','transcribing','directing','effects','cutting','rendering','uploading'));
