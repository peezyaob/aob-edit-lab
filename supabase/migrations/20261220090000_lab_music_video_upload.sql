-- AOB Edit Lab: music videos with the song (owner, 2026-12-19). Additive.
-- He uploads the song plus 1 to 10 clips. The clips land as reels/incoming/<id>/part-01.<ext>, ...
-- and the song as reels/incoming/<id>/song.<ext>. source_path still names ONE file
-- (incoming/<id>/source.mp4): the render worker lines every clip up with the song by its sound,
-- cuts between the takes on the beat, fills gaps with B-roll, puts the song under it and saves the
-- result there the first time a version renders. After that it is read like any other upload.
-- lab_new_upload, lab_finish_upload, lab_new_upload_parts and lab_finish_upload_parts are unchanged.
alter table public.content_videos add column if not exists song_path text;

create or replace function public.lab_new_music_upload(p_title text, p_exts text[], p_song_ext text, p_note text)
returns table (id uuid, path text, parts text[], song text)
language plpgsql security definer set search_path = public as $$
declare v_id uuid := gen_random_uuid(); v_parts text[] := '{}'; v_ext text; i int := 0;
  v_song text := lower(regexp_replace(coalesce(p_song_ext, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if not public.is_lab_admin() then raise exception 'not allowed'; end if;
  if p_exts is null or array_length(p_exts, 1) is null then raise exception 'Pick at least one clip.'; end if;
  if array_length(p_exts, 1) > 10 then raise exception 'Pick 10 clips or fewer.'; end if;
  if v_song not in ('mp3', 'm4a', 'wav', 'aac') then raise exception 'The song must be an .mp3, .m4a, .wav or .aac file.'; end if;
  foreach v_ext in array p_exts loop
    i := i + 1;
    v_ext := lower(regexp_replace(coalesce(v_ext, ''), '[^A-Za-z0-9]', '', 'g'));
    if v_ext not in ('mp4', 'mov', 'm4v') then raise exception 'Only .mp4 and .mov clips can be uploaded.'; end if;
    v_parts := v_parts || ('incoming/' || v_id || '/part-' || lpad(i::text, 2, '0') || '.' || v_ext);
  end loop;
  insert into public.content_videos (id, kind, origin, source_type, source_path, source_parts, song_path, title, note, status)
  values (v_id, 'reel', 'dropbox', 'raw', 'incoming/' || v_id || '/source.mp4', v_parts, 'incoming/' || v_id || '/song.' || v_song,
          left(coalesce(p_title, ''), 200), left(coalesce(p_note, ''), 300), 'uploading');
  return query select v_id, 'incoming/' || v_id || '/source.mp4', v_parts, 'incoming/' || v_id || '/song.' || v_song;
end $$;

-- Finish step: checks that every clip and the song arrived and returns their total size.
create or replace function public.lab_finish_music_upload(p_id uuid)
returns bigint
language plpgsql security definer set search_path = public, storage as $$
declare v_parts text[]; v_song text; v_size bigint := 0; v_one bigint; v_part text;
begin
  if not public.is_lab_admin() then raise exception 'not allowed'; end if;
  select source_parts, song_path into v_parts, v_song from public.content_videos where id = p_id and status = 'uploading';
  if v_parts is null or array_length(v_parts, 1) is null or v_song is null then raise exception 'That upload was not found or is already finished.'; end if;
  foreach v_part in array v_parts || v_song loop
    select coalesce((o.metadata ->> 'size')::bigint, 0) into v_one from storage.objects o where o.bucket_id = 'reels' and o.name = v_part;
    if v_one is null or v_one <= 0 then raise exception 'One of the files did not arrive in storage. Upload them again.'; end if;
    v_size := v_size + v_one;
  end loop;
  update public.content_videos set status = 'incoming', updated_at = now() where id = p_id;
  return v_size;
end $$;

revoke all on function public.lab_new_music_upload(text, text[], text, text) from public, anon;
grant execute on function public.lab_new_music_upload(text, text[], text, text) to authenticated;
revoke all on function public.lab_finish_music_upload(uuid) from public, anon;
grant execute on function public.lab_finish_music_upload(uuid) to authenticated;
