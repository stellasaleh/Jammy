-- ============================================================
--  34_bigger_uploads.sql — room for a three minute video,
--                          and audio files at all
--
--  Stella: "get rid of the 40 mb limitation for uploads. you
--  should be able to upload a 3 minute video."
--
--  The 40 MB she saw is the app's own message. The real wall was
--  lower and there were two of them.
--
--  ONE — THE BUCKET WAS 25 MB
--
--  jammy-media was created with file_size_limit 26214400. So the
--  app happily accepted anything up to 40 MB and the server threw
--  out everything over 25, with a storage error rather than the
--  app's polite sentence. Three minutes of video from an iPhone is
--  somewhere between 60 MB and 300 MB depending on the camera
--  setting, so every one of them failed.
--
--  200 MB here. See the note at the bottom: the project has its own
--  ceiling and this cannot lift it.
--
--  TWO — A BUCKET FOR MUSIC THAT REFUSED MUSIC
--
--  allowed_mime_types listed images and video and NOT ONE audio
--  type. Meanwhile upload() sends audio/mpeg for an mp3. So:
--
--      upload a video  -> video/mp4, allowed, works
--      upload an mp3   -> audio/mpeg, refused by the bucket
--
--  Which is why the only track that ever made it onto the radio was
--  a video. Anybody uploading an actual recording — the ordinary
--  case, the whole point — was turned away by a rule nobody could
--  see. Audio is added here, including the shapes a phone produces:
--  m4a (audio/mp4, audio/x-m4a), aac, wav, aiff, caf, flac, ogg,
--  opus, and audio/webm from a browser recording.
--
--  WHAT THIS DOES NOT FIX
--
--  Supabase also has a project-wide upload ceiling, set in the
--  dashboard under Settings -> Storage. A bucket cannot exceed it,
--  so if that is still at its default this limit is capped by it
--  and a large file will still be refused. On the free plan that
--  ceiling is 50 MB and cannot be raised without a paid plan.
--
--  And storage itself is finite: the free plan holds 1 GB in total,
--  which is about ten three-minute videos for everybody combined.
--  That is a real constraint on testing with twenty people, and it
--  is better known now than discovered at upload eleven.
-- ============================================================

update storage.buckets
   set file_size_limit = 209715200,            -- 200 MB a file
       allowed_mime_types = array[
         --  pictures
         'image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif',
         --  video, including what an iPhone exports
         'video/mp4','video/webm','video/quicktime',
         --  AUDIO, which this bucket refused outright until now
         'audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/aac',
         'audio/wav','audio/x-wav','audio/aiff','audio/x-aiff','audio/x-caf',
         'audio/flac','audio/x-flac','audio/ogg','audio/opus','audio/webm'
       ]
 where id = 'jammy-media';

--  Jam clips are a held-button recording in a message, seconds long.
--  10 MB was tight for a minute of wav, so it goes to 25.
update storage.buckets
   set file_size_limit = 26214400,
       allowed_mime_types = array[
         'audio/webm','audio/mp4','audio/x-m4a','audio/mpeg','audio/mp3',
         'audio/ogg','audio/opus','audio/wav','audio/x-wav','audio/aac'
       ]
 where id = 'jam-clips';

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare lim bigint; types text[];
begin
  select file_size_limit, allowed_mime_types into lim, types
    from storage.buckets where id = 'jammy-media';

  if lim is null or lim < 104857600 then
    raise exception 'jammy-media is still capped at % bytes — a three minute video will not fit', lim;
  end if;

  if not ('audio/mpeg' = any(types)) then
    raise exception 'jammy-media still refuses mp3 — the bucket for music does not accept music';
  end if;
  if not ('audio/mp4' = any(types)) then
    raise exception 'jammy-media still refuses m4a, which is what an iPhone records';
  end if;
  if not ('video/quicktime' = any(types)) then
    raise exception 'jammy-media stopped accepting .mov, which is what an iPhone films';
  end if;

  raise notice 'OK — jammy-media holds % MB and accepts audio.', lim / 1048576;
  raise notice 'NOTE: Supabase Settings -> Storage has its own project-wide ceiling.';
  raise notice '      If uploads still fail above ~50 MB, that is the one to raise.';
end $$;
