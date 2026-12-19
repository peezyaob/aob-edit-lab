-- AI Director style rotation memory (already applied to production on 2026-12-16; written idempotently).
create table if not exists public.lab_style_history (
  id bigint generated always as identity primary key,
  video_ref text not null,
  style_id text not null,
  version_name text,
  source text not null default 'ai-director',
  created_at timestamptz not null default now()
);
create index if not exists lab_style_history_created_at_idx on public.lab_style_history (created_at desc);
alter table public.lab_style_history enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'lab_style_history' and policyname = 'lab admins read style history') then
    create policy "lab admins read style history" on public.lab_style_history for select to authenticated using (public.is_lab_admin());
  end if;
end $$;
