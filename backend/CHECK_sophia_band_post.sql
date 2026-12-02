-- ============================================================
--  CHECK_sophia_band_post.sql — what actually happened
--
--  Not a migration. Nothing is changed. Paste the whole thing
--  into the Supabase SQL editor and send me what comes back.
--
--  I have checked every step of this on my side: the composer
--  keeps the photo when you choose a band, the server accepts a
--  band post with a picture, the feed returns it with both, and
--  the card draws it. All of that passes. So the thing that is
--  different is on your database, and this asks it rather than me
--  guessing a fourth time.
--
--  Every section prints a row even when the answer is "nothing",
--  so a blank result can never be mistaken for a clean one.
-- ============================================================

-- 1 — IS SOPHIA ACTUALLY IN THE FLAMINGOS?
--     add_post() refuses a band you are not in. If this says no,
--     that is the whole answer.
select '1. membership' as section,
       coalesce(string_agg(
         p.handle||' · admin='||bm.is_admin::text, ', '), 'NOBODY IS IN IT') as answer
  from bands b
  left join band_members bm on bm.band_id = b.id
  left join profiles p      on p.id = bm.user_id
 where b.name ilike '%flamingo%';

-- 2 — HOW MANY BANDS BY THAT NAME?
--     Two bands called The Flamingos would explain a post going to
--     one and her looking at the other.
select '2. bands named flamingos' as section,
       count(*)::text ||
       case when count(*) = 0 then ' — NO BAND BY THAT NAME' else '' end as answer
  from bands where name ilike '%flamingo%';

-- 3 — HER LAST TEN POSTS, AND WHETHER EACH CARRIES A PICTURE
select '3. recent posts' as section,
       coalesce(string_agg(
         to_char(x.created_at,'Mon DD HH24:MI')||
         ' · '||case when x.band_id is null then 'as herself' else 'as '||coalesce(x.band_name,'A BAND WITH NO NAME') end||
         ' · '||case when x.media_path is null then 'NO PICTURE' else 'has a picture' end||
         ' · "'||left(x.body,24)||'"',
         E'\n'), 'SHE HAS POSTED NOTHING') as answer
  from (
    select p.created_at, p.band_id, b.name as band_name, p.media_path, p.body
      from posts p
      left join bands b on b.id = p.band_id
      join profiles pr on pr.id = p.author_id
     where pr.handle ilike '%sophia%'
     order by p.created_at desc
     limit 10
  ) x;

-- 4 — ARE HER PICTURES ACTUALLY IN STORAGE?
--     A post can hold a path to a file that was never uploaded.
select '4. her files in storage' as section,
       coalesce(string_agg(o.name||' ('||
         coalesce((o.metadata->>'size')::text,'?')||' bytes)', E'\n'),
         'NO FILES AT ALL IN HER FOLDER') as answer
  from storage.objects o
  join profiles pr on o.name like pr.id::text || '/%'
 where o.bucket_id = 'jammy-media'
   and pr.handle ilike '%sophia%';

-- 5 — DOES EVERY POSTED PICTURE EXIST?
--     Any row here is a post pointing at a file that is not there.
select '5. posts whose picture is missing' as section,
       coalesce(string_agg(x.media_path, E'\n'), 'NONE — every picture is really there') as answer
  from (
    select p.media_path from posts p
     where p.media_path is not null
       and not exists (select 1 from storage.objects o
                        where o.bucket_id = 'jammy-media' and o.name = p.media_path)
  ) x;

-- 6 — WHAT THE BUCKET WILL ACCEPT
--     If image/jpeg is missing from this list, every photo upload
--     is refused by the bucket before it is written.
select '6. bucket' as section,
       'limit '||coalesce((file_size_limit/1048576)::text,'none')||'MB · types: '||
       coalesce(array_to_string(allowed_mime_types, ', '), 'ANYTHING') as answer
  from storage.buckets where id = 'jammy-media';

-- 7 — AND THE SAME QUESTION ASKED THE OTHER WAY
--     If the app and the database disagree about who is in the
--     band, my_bands() is what the Post-as picker uses.
select '7. what the picker would show her' as section,
       coalesce(string_agg(b.name, ', '), 'NO BANDS — the picker would be empty') as answer
  from bands b
  join band_members bm on bm.band_id = b.id
  join profiles p on p.id = bm.user_id
 where p.handle ilike '%sophia%';
