-- AOB Edit Lab: upload a clip straight from the app. Additive: two functions and one storage policy.
-- The clip lands exactly where the Drop Box puts it (reels/incoming/<id>/source.<ext>), so the Editor needs no change.
create or replace function public.lab_new_upload(p_title text, p_ext text, p_note text)
returns table (id uuid, path text)
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_ext text := lower(regexp_replace(coalesce(p_ext, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if not public.is_lab_admin() then raise exception 'not allowed'; end if;
  if v_ext not in ('mp4', 'mov', 'm4v') then raise exception 'Only .mp4 and .mov clips can be uploaded.'; end if;
  insert into public.content_videos (id, kind, origin, source_type, source_path, title, note, status)
  values (v_id, 'reel', 'dropbox', 'raw', 'incoming/' || v_id || '/source.' || v_ext, left(coalesce(p_title, ''), 200), left(coalesce(p_note, ''), 300), 'uploading');
  return query select v_id, 'incoming/' || v_id || '/source.' || v_ext;
end $$;

create or replace function public.lab_finish_upload(p_id uuid)
returns bigint
language plpgsql security definer set search_path = public, storage as $$
declare v_path text; v_size bigint;
begin
  if not public.is_lab_admin() then raise exception 'not allowed'; end if;
  select source_path into v_path from public.content_videos where id = p_id and status = 'uploading';
  if v_path is null then raise exception 'That upload was not found or is already finished.'; end if;
  select coalesce((o.metadata ->> 'size')::bigint, 0) into v_size from storage.objects o where o.bucket_id = 'reels' and o.name = v_path;
  if v_size is null or v_size <= 0 then raise exception 'The clip did not arrive in storage. Upload it again.'; end if;
  update public.content_videos set status = 'incoming', updated_at = now() where id = p_id;
  return v_size;
end $$;

revoke all on function public.lab_new_upload(text, text, text) from public, anon;
revoke all on function public.lab_finish_upload(uuid) from public, anon;
grant execute on function public.lab_new_upload(text, text, text) to authenticated;
grant execute on function public.lab_finish_upload(uuid) to authenticated;

drop policy if exists lab_owner_upload_incoming on storage.objects;
create policy lab_owner_upload_incoming on storage.objects for insert to authenticated
  with check (bucket_id = 'reels' and name like 'incoming/%' and public.is_lab_admin());
drop policy if exists lab_owner_read_incoming on storage.objects;
create policy lab_owner_read_incoming on storage.objects for select to authenticated
  using (bucket_id = 'reels' and name like 'incoming/%' and public.is_lab_admin());
