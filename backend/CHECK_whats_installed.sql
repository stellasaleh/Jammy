-- ============================================================
--  CHECK_whats_installed.sql — WHICH DATABASE UPDATES ARE ON
--
--  Not a migration. Nothing is changed: every line only reads.
--  Paste it into the Supabase SQL editor and press Run.
--
--  One row per update file, 01 to 58, with something that file
--  leaves behind. "ok" means it is in place; "MISSING" means that
--  file still needs to be run. The first row adds them up.
--
--  Updated 2 Jan 2027 to cover everything up to 58_sent_requests.
-- ============================================================

with fn(name) as (
  select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
),
col(tbl, name) as (
  select table_name, column_name from information_schema.columns where table_schema = 'public'
),
expected(ord, file, thing, present) as (values
  ( 1, '01_schema.sql',             'profiles, tracks, posts, bands, messages',
       to_regclass('public.profiles') is not null and to_regclass('public.messages') is not null),
  ( 2, '02_security_and_functions', 'is_band_member(), in_conversation()',
       exists (select 1 from fn where name = 'in_conversation')),
  ( 3, '03_scale.sql',              'play_daily, weekly_chart_v',
       to_regclass('public.play_daily') is not null),
  ( 4, '04_likes_comments.sql',     'comments_page()',
       exists (select 1 from fn where name = 'comments_page')),
  ( 5, '05_ads.sql',                'staff, ad_requests',
       to_regclass('public.staff') is not null and to_regclass('public.ad_requests') is not null),
  ( 6, '06_lockdown.sql',           'ads_for_me()',
       exists (select 1 from fn where name = 'ads_for_me')),
  ( 7, '07_storage.sql',            'jammy-media bucket',
       exists (select 1 from storage.buckets where id = 'jammy-media')),
  ( 8, '08_chat.sql',               'my_conversations(), dm_with()',
       exists (select 1 from fn where name = 'dm_with')),
  ( 9, '09_swipe.sql',              'swipe_and_check()',
       exists (select 1 from fn where name = 'swipe_and_check')),
  (10, '10_grants.sql',             'signed-in members can use the tables',
       has_table_privilege('authenticated', 'public.posts', 'select')),
  (11, '11_discover_fallback.sql',  'discover()',
       exists (select 1 from fn where name = 'discover')),
  (12, '12_matching_fix.sql',       'reset_my_swipes()',
       exists (select 1 from fn where name = 'reset_my_swipes')),
  (13, '13_match_repair.sql',       'ensure_connection()',
       exists (select 1 from fn where name = 'ensure_connection')),
  (14, '14_blocking_fix.sql',       'blocked_between()',
       exists (select 1 from fn where name = 'blocked_between')),
  (15, '15_requests.sql',           'incoming_requests()',
       exists (select 1 from fn where name = 'incoming_requests')),
  (16, '16_bands.sql',              'create_band(), band_schedule()',
       exists (select 1 from fn where name = 'create_band')),
  (17, '17_gigs.sql',               'gigs_near_me(), bands.location',
       exists (select 1 from fn where name = 'gigs_near_me') and exists (select 1 from col where tbl = 'bands' and name = 'location')),
  (18, '18_roster.sql',             'remove_band_member()',
       exists (select 1 from fn where name = 'remove_band_member')),
  (19, '19_feed.sql',               'feed_page(), posts.fields',
       exists (select 1 from fn where name = 'feed_page') and exists (select 1 from col where tbl = 'posts' and name = 'fields')),
  (20, '20_account.sql',            'export_my_data(), delete_my_account()',
       exists (select 1 from fn where name = 'delete_my_account')),
  (21, '21_chart.sql',              'listening_now(), chart_resets_at()',
       exists (select 1 from fn where name = 'listening_now')),
  (22, '22_radio.sql',              'rising_track()',
       exists (select 1 from fn where name = 'rising_track')),
  (23, '23_columns.sql',            'profiles.has_location; columns locked down',
       exists (select 1 from col where tbl = 'profiles' and name = 'has_location')),
  (24, '24_uploads.sql',            'buckets cannot run code',
       exists (select 1 from fn where name = 'assert_buckets_cannot_run_code')),
  (25, '25_live_and_leaving.sql',   'disconnect_from()',
       exists (select 1 from fn where name = 'disconnect_from')),
  (26, '26_feed_live.sql',          'live updates published',
       exists (select 1 from fn where name = 'assert_live_tables_are_published')),
  (27, '27_my_blocks.sql',          'my_blocks()',
       exists (select 1 from fn where name = 'my_blocks')),
  (28, '28_band_voice.sql',         'posts.band_id',
       exists (select 1 from col where tbl = 'posts' and name = 'band_id')),
  (29, '29_band_invites.sql',       'band_invites, invite_to_band()',
       to_regclass('public.band_invites') is not null),
  (30, '30_post_as_band.sql',       'add_post() can post as a band',
       exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'add_post' and pg_get_function_arguments(p.oid) ilike '%p_band_id%')),
  (31, '31_search.sql',             'search_people(), search_bands()',
       exists (select 1 from fn where name = 'search_bands')),
  (32, '32_radio_new_tracks.sql',   'a new upload is on the radio at once',
       coalesce(pg_get_viewdef(to_regclass('public.weekly_chart_v'), true) ilike '%left join%', false)),
  (33, '33_short_tracks_count.sql', 'roll_up_play() counts short tracks',
       exists (select 1 from fn where name = 'roll_up_play')),
  (34, '34_bigger_uploads.sql',     'jammy-media takes audio',
       exists (select 1 from storage.buckets where id = 'jammy-media' and 'audio/mpeg' = any(allowed_mime_types))),
  (35, '35_ghost_band_chats.sql',   'band chats need a real band',
       exists (select 1 from pg_constraint where conname = 'conversations_band_fk')),
  (36, '36_edit_post.sql',          'edit_post(), posts.edited_at',
       exists (select 1 from fn where name = 'edit_post')),
  (37, '37_listeners.sql',          'discover() leaves out listen-only people',
       exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'discover'
                  and pg_get_functiondef(p.oid) ilike '%Just here to listen%')),
  (38, '38_video_posters.sql',      'posts.poster_path (video thumbnails)',
       exists (select 1 from col where tbl = 'posts' and name = 'poster_path')),
  (39, '39_free_to_jam.sql',        'free_nearby(), profiles.free_until',
       exists (select 1 from fn where name = 'free_nearby')),
  (40, '40_ad_desk.sql',            'submit_ad_request(), ad_requests.paid_at',
       exists (select 1 from fn where name = 'submit_ad_request') and exists (select 1 from col where tbl = 'ad_requests' and name = 'paid_at')),
  (41, '41_jam_map.sql',            'posts.lat / lng / place (map pins)',
       exists (select 1 from col where tbl = 'posts' and name = 'lat')),
  (42, '42_chat_video.sql',         'chat clips can be video',
       exists (select 1 from storage.buckets where id = 'jam-clips' and 'video/mp4' = any(allowed_mime_types))),
  (43, '43_jam_cards.sql',          'jam_cards',
       to_regclass('public.jam_cards') is not null),
  (44, '44_feed_ranked.sql',        'feed_ranked(), feed_ads()',
       exists (select 1 from fn where name = 'feed_ranked') and exists (select 1 from fn where name = 'feed_ads')),
  (45, '45_band_events_edit.sql',   'edit_band_event(), venue pins on band dates',
       exists (select 1 from fn where name = 'edit_band_event') and exists (select 1 from col where tbl = 'band_events' and name = 'lat')),
  (46, '46_new_account_limits.sql', 'limits on new accounts, no throwaway email',
       exists (select 1 from pg_trigger where tgname = 'swipes_new_account_limit')
       and exists (select 1 from pg_trigger where tgname = 'messages_new_account_limit')
       and exists (select 1 from pg_trigger where tgname = 'profiles_no_throwaway_email')),
  (47, '47_track_covers.sql',       'radio and profiles hand back track covers',
       exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = 'weekly_chart'
                  and pg_get_function_result(p.oid) ilike '%cover_path%')),
  (48, '48_delete_messages.sql',    'you can delete messages you sent',
       exists (select 1 from pg_proc where proname = 'delete_my_message')),
  (49, '49_plays_count.sql',        'a play counts from 14 seconds; old listens recounted',
       exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'plays_recounted')),
  (50, '50_setlists.sql',           'setlists on band dates, band members only',
       exists (select 1 from fn where name = 'save_event_setlist')
       and exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'band_schedule'
                      and pg_get_function_result(p.oid) ilike '%setlist%')),
  (51, '51_moderation.sql',         'report anything; review queue, decisions, notices, appeals',
       exists (select 1 from fn where name = 'mod_decide') and exists (select 1 from fn where name = 'file_appeal')
       and exists (select 1 from pg_trigger where tgname = 'reports_prepare')),
  (52, '52_feed_fresh.sql',         'newest first; your new post on top; gig reminder only the day before',
       exists (select 1 from pg_proc where proname = 'feed_ranked'
                 and pg_get_functiondef(oid) ilike '%reminder starts the day before%')),
  (53, '53_prelaunch.sql',          'claim your @handle, founding members, invite links',
       exists (select 1 from fn where name = 'claim_handle') and exists (select 1 from pg_trigger where tgname = 'profiles_handle_guard')),
  (54, '54_total_count.sql',        'join page counts all musicians, not one city',
       exists (select 1 from pg_proc where proname = 'prelaunch_stats'
                 and pg_get_functiondef(oid) not ilike '%in_city%')),
  (55, '55_founding_100.sql',       'founding member star for the first 100 sign-ups only',
       exists (select 1 from jammy_settings where key = 'founding_given')),
  (56, '56_gig_posts.sql',          'gigs announced in the feed show in Discover > Gigs, pinned or not',
       exists (select 1 from fn where name = 'gig_posts_near')),
  (57, '57_gig_times.sql',          'gig times read in the gig''s own time zone, not UTC',
       exists (select 1 from fn where name = 'jammy_tz_guess')),
  (58, '58_sent_requests.sql',      '"Request sent" shown on every device, and requests can be taken back',
       exists (select 1 from fn where name = 'my_sent_requests'))
)
select lpad(ord::text, 2) || '  ' ||
       case when present then 'ok       ' else 'MISSING  ' end ||
       rpad(file, 28) || thing as "update"
  from expected
union all
select '    ' || (select count(*) from expected where present)::text || ' of ' ||
       (select count(*) from expected)::text || ' installed' ||
       case when (select count(*) from expected where not present) = 0 then ' — everything is in place' else '' end
order by 1;
