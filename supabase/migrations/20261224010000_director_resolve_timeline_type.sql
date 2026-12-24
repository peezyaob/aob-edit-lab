-- The DaVinci Resolve timeline (resolve.fcpxml) is saved beside the finished videos. The bucket only took
-- video/mp4, so storage refused every timeline with a 400 and the button never had a file (found 2026-12-24).
-- Additive: video/mp4 stays allowed, the bucket stays private, and no storage policy changes.
update storage.buckets
set allowed_mime_types = array(select distinct unnest(coalesce(allowed_mime_types, '{}'::text[]) || array['video/mp4', 'application/xml']))
where id = 'director-renders';
