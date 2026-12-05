-- ============================================================
--  CHECK_one.sql — EVERYTHING, IN ONE TABLE
--
--  Paste the whole thing in, press Run, send me what comes back.
--
--  The last file I sent had three separate queries in it, and the
--  Supabase editor only shows the result of the LAST one — so two
--  thirds of the answer disappeared before you ever saw it. This
--  is one query. Nothing can go missing.
--
--  Nothing is changed. It only looks.
--
--  Read the "status" column. Everything should say ok. Anything
--  that says MISSING or a WARNING is a thing to fix, and the line
--  tells you which file fixes it.
-- ============================================================

with checks(sort, item, ok, detail) as (values

  -- ---- the migrations, in order ----
  (16, '16_bands.sql',            to_regprocedure('public.create_band(text,text,text[],text,text[],text)') is not null, 'create_band()'),
  (17, '17_gigs.sql',             to_regclass('public.band_events') is not null, 'band_events table'),
  (19, '19_feed.sql',             to_regprocedure('public.feed_page(timestamptz,integer,uuid)') is not null, 'feed_page()'),
  (20, '20_account.sql',          to_regprocedure('public.export_my_data()') is not null, 'download your data'),
  (23, '23_columns.sql',          (select bool_or(prosecdef) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='discover'), 'discover() can read profiles'),
  (24, '24_uploads.sql',          to_regclass('public.tracks') is not null, 'tracks table'),
  (27, '27_my_blocks.sql',        to_regprocedure('public.my_blocks()') is not null, 'my_blocks()'),
  (28, '28_band_voice.sql',       exists (select 1 from information_schema.columns where table_name='posts' and column_name='band_id'), 'posts can belong to a band'),
  (29, '29_band_invites.sql',     to_regprocedure('public.invite_to_band(uuid,uuid,text[],text,text)') is not null, 'bands are exclusive'),
  (30, '30_post_as_band.sql',     exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='add_post' and p.pronargs >= 6), 'POSTING AS A BAND  <-- Sophia'),
  (31, '31_search.sql',           to_regprocedure('public.search_people(text,integer)') is not null, 'search'),
  (32, '32_radio_new_tracks.sql', to_regclass('public.weekly_chart_v') is not null, 'the radio chart'),
  (34, '34_bigger_uploads.sql',   exists (select 1 from storage.buckets where id='jammy-media' and 'audio/mpeg' = any(allowed_mime_types)), 'audio uploads'),
  (35, '35_ghost_band_chats.sql', exists (select 1 from pg_constraint where conname='conversations_band_fk'), 'no more ghost band chats'),
  (36, '36_edit_post.sql',        to_regprocedure('public.edit_post(uuid,text,jsonb,uuid)') is not null, 'editing a post'),
  (37, '37_listeners.sql',        (select coalesce(bool_or(pg_get_functiondef(p.oid) ilike '%Just here to listen%'), false) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='discover'), 'listeners hidden from Discover'),
  (38, '38_video_posters.sql',    exists (select 1 from information_schema.columns where table_name='posts' and column_name='poster_path'), 'VIDEO THUMBNAILS'),
  (39, '39_free_to_jam.sql',      exists (select 1 from information_schema.columns where table_name='profiles' and column_name='free_until'), 'THE FREE TO JAM STRIP'),
  (40, '40_ad_desk.sql',          to_regprocedure('public.submit_ad_request(text,text,text,text,text,text,int,text,text,text,text,text[],text[],text)') is not null, 'THE AD DESK'),
  (41, '41_jam_map.sql',          exists (select 1 from information_schema.columns where table_name='posts' and column_name='lat'), 'THE JAM MAP'),
  (42, '42_chat_video.sql',       exists (select 1 from storage.buckets where id='jam-clips' and 'video/mp4' = any(allowed_mime_types)), 'VIDEO IN CHAT'),

  -- ---- and the things that are not migrations ----
  (90, 'only one add_post',       (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='add_post'), 'two would make calls ambiguous'),
  (91, 'pictures can be uploaded', (select coalesce(allowed_mime_types is null or 'image/jpeg' = any(allowed_mime_types), false) from storage.buckets where id='jammy-media'), 'the jammy-media bucket accepts JPEG'),
  (92, 'you are staff',           exists (select 1 from staff s join profiles p on p.id = s.user_id where p.handle ilike '%stella%'), 'needed for the ad desk and reports')
)
select
  case when ok then 'ok      ' else 'MISSING ' end || item  as "status",
  detail                                                     as "what it is"
from checks

union all
select '— — — —', '— — — —'
union all
--  The two numbers that decide whether a photo can be uploaded at
--  all. The bucket is set by migration 34; the PROJECT has its own
--  ceiling in Settings -> Storage and the smaller of the two wins.
select 'bucket ' || id,
       coalesce((file_size_limit/1048576)::text,'no') || ' MB limit, ' ||
       coalesce(array_length(allowed_mime_types,1)::text,'all') || ' file types'
  from storage.buckets where id in ('jammy-media','jam-clips')

order by 1;
