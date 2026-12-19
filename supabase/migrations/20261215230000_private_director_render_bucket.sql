-- Keep AI Director render outputs private. The original incoming-media bucket
-- has legacy public URL behavior; derived client videos should not inherit it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('director-renders', 'director-renders', false, null, array['video/mp4'])
on conflict (id) do update
set public = false,
    allowed_mime_types = array['video/mp4'];

-- No storage.objects client policies are created. Only service-role Edge Functions
-- can upload, list, and mint short-lived signed playback URLs for the Editor.
