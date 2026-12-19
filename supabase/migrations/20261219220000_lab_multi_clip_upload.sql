-- AOB Edit Lab: several clips in one upload (owner, 2026-12-19). Additive.
-- The clips land as reels/incoming/<id>/part-01.<ext>, part-02.<ext>, ... in the order he picked them.
-- source_path still names ONE file (incoming/<id>/source.mp4). The render worker joins the parts into it
-- the first time a treatment for this video is rendered; after that everything reads it as a normal upload.
alter table public.content_videos add column if not exists source_parts text[];

create or replace function public.lab_new_upload_parts(p_title text, p_exts text[], p_note text)
returns table (id uuid, path text, parts text[])
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_parts text[] := '{}'; v_ext text; i int := 0;
begin
  if not public.is_lab_admin() then raise exception 'not allowed'; end if;
  if p_exts is null or array_length(p_exts, 1) is null or array_length(p_exts, 1) < 2 then raise exception 'Pick at least two clips to join.'; end if;
  if array_length(p_exts, 1) > 10 then raise exception 'Pick 10 clips or fewer.'; end if;
  foreach v_ext in array p_exts loop
    i := i + 1;
    v_ext := lower(regexp_replace(coalesce(v_ext, ''), '[^A-Za-z0-9]', '', 'g'));
    if v_ext not in ('mp4', 'mov', 'm4v') then raise exception 'Only .mp4 and .mov clips can be uploaded.'; end if;
    v_parts := v_parts || ('incoming/' || v_id || '/part-' || lpad(i::text, 2, '0') || '.' || v_ext);
  end loop;
  insert into public.content_videos (id, kind, origin, source_type, source_path, source_parts, title, note, status)
  values (v_id, 'reel', 'dropbox', 'raw', 'incoming/' || v_id || '/source.mp4', v_parts, left(coalesce(p_title, ''), 200), left(coalesce(p_note, ''), 300), 'uploading');
  return query select v_id, 'incoming/' || v_id || '/source.mp4', v_parts;
end $$;

-- Finish step for a multi-clip upload: checks that every part arrived and returns their total size.
-- The single-clip lab_new_upload / lab_finish_upload are left exactly as they are.
create or replace function public.lab_finish_upload_parts(p_id uuid)
returns bigint
language plpgsql security definer set search_path = public, storage as $$
declare v_parts text[]; v_size bigint := 0; v_one bigint; v_part text;
begin
  if not public.is_lab_admin() then raise exception 'not allowed'; end if;
  select source_parts into v_parts from public.content_videos where id = p_id and status = 'uploading';
  if v_parts is null or array_length(v_parts, 1) is null then raise exception 'That upload was not found or is already finished.'; end if;
  foreach v_part in array v_parts loop
    select coalesce((o.metadata ->> 'size')::bigint, 0) into v_one from storage.objects o where o.bucket_id = 'reels' and o.name = v_part;
    if v_one is null or v_one <= 0 then raise exception 'One of the clips did not arrive in storage. Upload them again.'; end if;
    v_size := v_size + v_one;
  end loop;
  update public.content_videos set status = 'incoming', updated_at = now() where id = p_id;
  return v_size;
end $$;

revoke all on function public.lab_new_upload_parts(text, text[], text) from public, anon;
grant execute on function public.lab_new_upload_parts(text, text[], text) to authenticated;
revoke all on function public.lab_finish_upload_parts(uuid) from public, anon;
grant execute on function public.lab_finish_upload_parts(uuid) to authenticated;
