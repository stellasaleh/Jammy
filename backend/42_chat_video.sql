-- ============================================================
--  42_chat_video.sql — A VIDEO SENT IN A MESSAGE STAYS A VIDEO
--
--  Stella: "Videos that are sent over chat, or anything like that,
--  work well." And separately: "uploading videos to the feed, to
--  the clips. This is extremely important."
--
--  WHAT ACTUALLY HAPPENED WHEN YOU SENT ONE
--
--  You picked a video. Jammy said "Taking the sound out of that
--  video…", stripped the picture off it, and sent the soundtrack.
--  The other person got an audio clip. Nobody was told the video
--  had been thrown away — the toast said what it was doing, which
--  is not the same as asking.
--
--  That behaviour was right once and in one place. The RADIO is
--  audio: Stella asked for that specifically, because a chart of
--  phone videos is not a radio station. But a message is where you
--  send somebody thirty seconds of you playing the riff you cannot
--  describe, and the picture is most of the point.
--
--  The jam-clips bucket refused video outright, so this was not
--  only an app decision — the storage would have rejected it.
--
--  messages already has clip_mime, so the row needs nothing new:
--  the bubble reads the mime and draws a <video> or a waveform.
--  Only the bucket has to change.
-- ============================================================

--  50 MB rather than 25. A minute of phone video at 1080p is around
--  60–100 MB, and the app shrinks what it can, but 25 was refusing
--  clips of a few seconds. 50 is also the ceiling the Supabase free
--  plan applies project-wide, so asking for more here would be a
--  number that lies: the smaller of the two always wins.
update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array[
         --  audio, as before
         'audio/webm','audio/mp4','audio/x-m4a','audio/mpeg','audio/mp3',
         'audio/ogg','audio/opus','audio/wav','audio/x-wav','audio/aac',
         --  and video, which this bucket refused until now
         'video/mp4','video/webm','video/quicktime','video/x-m4v'
       ]
 where id = 'jam-clips';

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare types text[]; lim bigint;
begin
  select allowed_mime_types, file_size_limit into types, lim
    from storage.buckets where id = 'jam-clips';
  if types is null then
    raise exception 'the jam-clips bucket is missing';
  end if;
  if not ('video/mp4' = any(types)) then
    raise exception 'jam-clips still refuses video — a video message cannot be sent';
  end if;
  if not ('video/quicktime' = any(types)) then
    raise exception 'jam-clips refuses what an iPhone exports';
  end if;
  --  the recording feature still has to work
  if not ('audio/webm' = any(types)) then
    raise exception 'jam-clips no longer accepts a recorded jam clip';
  end if;
  if lim < 52428800 then
    raise exception 'jam-clips is still capped below 50 MB';
  end if;

  raise notice 'OK — a video sent in a message arrives as a video.';
end $$;
