-- His B-roll library (2027-01-02). Private: no storage.objects policies are made on purpose, so a browser can't list,
-- read or write it. Only lab-broll (service role) can, and it hands out short-lived signed links to the signed-in owner.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('broll', 'broll', false, 1073741824, array['video/mp4','video/quicktime','video/x-m4v','image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
