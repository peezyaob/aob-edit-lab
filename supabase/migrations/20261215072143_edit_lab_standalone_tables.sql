-- AOB Edit Lab, standalone app. Additive only: two new tables, nothing existing is changed.
create table if not exists public.lab_admins (
  email text primary key,
  added_at timestamptz not null default now()
);
create table if not exists public.lab_docs (
  collection text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);
create index if not exists lab_docs_updated_idx on public.lab_docs (updated_at);

create or replace function public.lab_docs_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.version := old.version + 1; end if;
  return new;
end $$;
drop trigger if exists lab_docs_touch on public.lab_docs;
create trigger lab_docs_touch before insert or update on public.lab_docs
for each row execute function public.lab_docs_touch();

create or replace function public.is_lab_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.lab_admins a where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function public.is_lab_admin() from public, anon;
grant execute on function public.is_lab_admin() to authenticated;

alter table public.lab_admins enable row level security;
alter table public.lab_docs enable row level security;
revoke all on public.lab_admins from anon, authenticated;
revoke all on public.lab_docs from anon;
grant select, insert, update, delete on public.lab_docs to authenticated;

drop policy if exists lab_docs_owner_all on public.lab_docs;
create policy lab_docs_owner_all on public.lab_docs for all to authenticated
  using (public.is_lab_admin()) with check (public.is_lab_admin());

insert into public.lab_admins (email) values ('wsfphury@gmail.com') on conflict do nothing;
