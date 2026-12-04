-- ============================================================
--  CHECK_whats_installed.sql — WHICH MIGRATIONS ARE ACTUALLY ON
--
--  Not a migration. Nothing is changed. Paste the whole thing into
--  the Supabase SQL editor and send me what it prints.
--
--  Why this exists:
--
--  I have now proved Sophia's band post works at every level I can
--  reach. 12 checks against a real Postgres with all 37 migrations
--  applied: a band member posts with a picture through the very
--  RPC the composer calls, and a DIFFERENT person reads it back
--  through feed_page() with the picture on it. 52 browser checks
--  walk the composer itself: attach a photo, choose the band, press
--  Post, and the card comes back with the image loading.
--
--  All of it passes. So the thing that is different is not the code
--  — it is which version of the database the code is talking to.
--
--  The most likely answer, and the one I cannot see from here: a
--  migration that was never run. The app sends p_band_id to
--  add_post() ONLY when a band is chosen. A database still on the
--  five-argument add_post() from before 30_post_as_band.sql will
--  reject that call outright — and it will reject it for exactly
--  one case: posting as a band. Which is the case that broke.
--
--  Each row below is one migration and what it should have left
--  behind. Anything that says MISSING is a file to run.
-- ============================================================

with expected(ord, file, thing, present) as (values
  (16, '16_bands.sql',          'create_band()',
       to_regprocedure('public.create_band(text,text,text[],text,text[],text)') is not null),
  (17, '17_gigs.sql',           'band_events table',
       to_regclass('public.band_events') is not null),
  (19, '19_feed.sql',           'feed_page()',
       to_regprocedure('public.feed_page(timestamptz,integer,uuid)') is not null),
  (20, '20_account.sql',        'export_my_data()',
       to_regprocedure('public.export_my_data()') is not null),
  (23, '23_columns.sql',        'profiles.has_location hidden behind discover()',
       exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='discover' and p.prosecdef)),
  (24, '24_uploads.sql',        'tracks table',
       to_regclass('public.tracks') is not null),
  (27, '27_my_blocks.sql',      'my_blocks()',
       to_regprocedure('public.my_blocks()') is not null),
  (28, '28_band_voice.sql',     'posts.band_id',
       exists (select 1 from information_schema.columns
                where table_name='posts' and column_name='band_id')),
  (29, '29_band_invites.sql',   'invite_to_band()  <- bands are exclusive',
       to_regprocedure('public.invite_to_band(uuid,uuid,text[],text,text)') is not null),
  (30, '30_post_as_band.sql',   'add_post() TAKING A BAND  <- Sophia''s post',
       to_regprocedure('public.add_post(text,text,jsonb,text,uuid,uuid)') is not null),
  (31, '31_search.sql',         'search_people() and search_bands()',
       to_regprocedure('public.search_people(text,integer)') is not null
       and to_regprocedure('public.search_bands(text,integer)') is not null),
  (32, '32_radio_new_tracks.sql','weekly_chart_v counts new tracks',
       to_regclass('public.weekly_chart_v') is not null),
  (34, '34_bigger_uploads.sql', 'jammy-media accepts audio and HEIC',
       exists (select 1 from storage.buckets
                where id='jammy-media' and 'audio/mpeg' = any(allowed_mime_types))),
  (35, '35_ghost_band_chats.sql','conversations.band_id has a foreign key',
       exists (select 1 from pg_constraint where conname='conversations_band_fk')),
  (36, '36_edit_post.sql',      'edit_post()  <- editing a post',
       to_regprocedure('public.edit_post(uuid,text,jsonb,uuid)') is not null),
  (37, '37_listeners.sql',      'discover() hides listen-only people',
       exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='discover'
                  and pg_get_functiondef(p.oid) ilike '%Just here to listen%'))
)
select '  ' || lpad(ord::text,2) || '  ' ||
       case when present then 'ok       ' else 'MISSING  ' end ||
       rpad(file, 26) || thing  as "migration"
  from expected order by ord;

--  And the two numbers that decide whether a photo can be uploaded
--  at all. The bucket limit is set by migration 34; the PROJECT has
--  its own ceiling in Settings -> Storage, and the smaller wins.
select 'bucket ' || id || ': limit ' ||
       coalesce((file_size_limit/1048576)::text,'none') || 'MB, ' ||
       coalesce(array_length(allowed_mime_types,1)::text,'all') || ' types, ' ||
       case
         when id <> 'jammy-media' then 'audio only, which is correct for clips'
         when allowed_mime_types is null then 'pictures ok (anything allowed)'
         when 'image/jpeg' = any(allowed_mime_types) then 'pictures ok'
         else 'JPEG REFUSED BY THE BUCKET — THAT WOULD BE THE BUG'
       end  as "storage"
  from storage.buckets where id in ('jammy-media','jam-clips') order by id;

--  How many add_post functions exist. There should be exactly one.
--  Two means an old signature is still around and PostgREST may be
--  choosing the wrong one.
select 'add_post versions: ' || count(*)::text ||
       case when count(*) = 1 then ' (correct)'
            when count(*) = 0 then ' — NOT INSTALLED AT ALL'
            else ' — TWO EXIST, which is a problem' end  as "functions"
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'add_post';
