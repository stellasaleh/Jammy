-- ============================================================
--  JAMMY — 44_feed_ranked.sql
--
--  The feed, ranked for where you are, and paid promotions
--  actually served.
--
--  Stella, 28 Dec: "does the feed bias toward displaying events
--  near you?" It did not: feed_page() is newest-first for
--  everybody, a gig round the corner and one across the country
--  treated alike. Then: "do those adjustments to the feed, also
--  adding in paid promotion advertisements which will take some
--  form of priority without ruining or dominating the feed".
--
--  Run after 41_jam_map.sql and 40_ad_desk.sql.
--  Safe to run more than once. Changes no existing data, and
--  leaves feed_page() in place, so an app that has not updated
--  yet keeps working exactly as before.
-- ============================================================

begin;
set local search_path = public, extensions;

-- ------------------------------------------------------------
--  1. Small helpers
--
--  Distance is plain trigonometry on latitude and longitude, the
--  same maths jams_nearby() uses, rather than PostGIS calls in
--  the ranking itself. At town-to-town distances the difference
--  is a few feet, and it keeps the ranking testable on an
--  ordinary Postgres.
-- ------------------------------------------------------------
create or replace function jammy_lat(g geography) returns double precision
  language sql immutable as $$ select st_y(g::geometry) $$;

create or replace function jammy_lng(g geography) returns double precision
  language sql immutable as $$ select st_x(g::geometry) $$;

create or replace function jammy_miles(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
) returns numeric language sql immutable as $$
  select case
    when lat1 is null or lng1 is null or lat2 is null or lng2 is null then null
    else round((3958.8 * acos(least(1, greatest(-1,
           sin(radians(lat1)) * sin(radians(lat2)) +
           cos(radians(lat1)) * cos(radians(lat2)) *
           cos(radians(lng2) - radians(lng1))
         ))))::numeric, 1)
  end
$$;

--  When a gig is, from what the composer stores: fields.when is
--  a calendar date (YYYY-MM-DD) and fields.time a start time
--  (HH:MM), 8pm if none was given. A date that does not parse is
--  not an error - the post simply has no date.
create or replace function jammy_event_at(p_tag text, f jsonb)
returns timestamptz language plpgsql immutable as $$
begin
  if p_tag is distinct from 'show' then return null; end if;
  if coalesce(f->>'when', '') !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return ((f->>'when') || ' ' ||
          case when coalesce(f->>'time', '') ~ '^\d{2}:\d{2}$'
               then f->>'time' else '20:00' end)::timestamp
         at time zone 'UTC';
exception when others then
  return null;
end $$;

-- ------------------------------------------------------------
--  2. THE RANKED FEED
--
--  Every post gets a score that reads as a time: "this counts as
--  if it were posted at ...". Newest still wins overall; nearby
--  things are moved later, so they sit higher:
--
--    anything posted near you ............ +4 hours
--    a gig near you that hasn't happened . +12 hours more
--    the day before a gig within your
--    distance, it comes back up as if it
--    had just been posted - so it is near
--    the top the day before and on the day
--    a gig that is over .................. -24 hours (it sinks)
--
--  "Near" is full strength within your distance setting (25 miles
--  if you have none, or chose "anywhere"), fading to nothing at
--  three times that. Far posts are untouched, so they still
--  appear - just lower. A person with no location set gets the
--  plain newest-first feed.
--
--  Where a post is: its own pin if it has one (a gig with a
--  venue), otherwise its author's neighbourhood.
--
--  PAGING. The score depends on "now", so the first page fixes
--  now as p_as_of and every later page passes the same value
--  back; posts made after that wait for the next refresh. The
--  cursor is the last row's score and id, the same tie-breaking
--  feed_page() learned the hard way.
--
--  Everything is worked out here, never on the phone. Changing
--  your own location only changes your own feed.
-- ------------------------------------------------------------
drop function if exists feed_ranked(timestamptz, double precision, uuid, int, numeric);

create function feed_ranked(
  p_as_of       timestamptz      default null,
  p_after_score double precision default null,
  p_after_id    uuid             default null,
  page_size     int              default 20,
  near_miles    numeric          default 25
) returns table (
  id uuid, author_id uuid, body text, tag text, track_id uuid, media_path text,
  fields jsonb, created_at timestamptz, like_count int, comment_count int,
  author_name text, author_handle text, author_city text, author_photo text,
  liked_by_me boolean, mine boolean,
  band_id uuid, band_name text, band_avatar text,
  edited_at timestamptz,
  poster_path text,
  lat double precision, lng double precision, place text,
  miles numeric, score double precision, as_of timestamptz
)
language sql stable security definer set search_path = public, extensions as $$
  with knobs as (
    select coalesce(p_as_of, now()) as t,
           greatest(coalesce(nullif(near_miles, 0), 25), 1)::numeric as r
  ),
  me as (
    select jammy_lat(pr.location) as lat, jammy_lng(pr.location) as lng
      from profiles pr
     where pr.id = (select auth.uid())
  ),
  base as (
    select p.id, p.author_id, p.body, p.tag, p.track_id, p.media_path,
           p.fields, p.created_at, p.like_count, p.comment_count,
           pr.display_name, pr.handle, pr.city, pr.photo_path,
           p.band_id, b.name as band_name, b.avatar_path as band_avatar,
           p.edited_at, p.poster_path, p.lat, p.lng, p.place,
           jammy_miles((select me.lat from me), (select me.lng from me),
                       coalesce(p.lat, jammy_lat(pr.location)),
                       coalesce(p.lng, jammy_lng(pr.location))) as miles,
           jammy_event_at(p.tag, p.fields) as event_at
      from posts p
      join profiles pr on pr.id = p.author_id
      left join bands b on b.id = p.band_id
     where p.created_at <= (select knobs.t from knobs)
       and not pr.is_banned
       and not blocked_between(p.author_id, (select auth.uid()))
  ),
  weighed as (
    select base.*, k.t, k.r,
           case when base.miles is null      then 0::numeric
                when base.miles <= k.r       then 1::numeric
                when base.miles >= 3 * k.r   then 0::numeric
                else (3 * k.r - base.miles) / (2 * k.r) end as near,
           (base.event_at is not null and base.event_at >  k.t - interval '6 hours') as gig_ahead,
           (base.event_at is not null and base.event_at <= k.t - interval '6 hours') as gig_over
      from base cross join knobs k
  ),
  scored as (
    select w.*,
           ( extract(epoch from
               case when w.gig_ahead and w.miles is not null and w.miles <= w.r
                    then greatest(w.created_at, least(w.t, w.event_at - interval '1 day'))
                    else w.created_at end)
             + w.near * 4 * 3600
             + case when w.gig_ahead then w.near * 12 * 3600 else 0 end
             - case when w.gig_over  then 24 * 3600 else 0 end
           )::double precision as s
      from weighed w
  )
  select sc.id, sc.author_id, sc.body, sc.tag, sc.track_id, sc.media_path,
         sc.fields, sc.created_at, sc.like_count, sc.comment_count,
         sc.display_name, sc.handle, sc.city, sc.photo_path,
         exists (select 1 from post_likes l
                  where l.post_id = sc.id and l.user_id = (select auth.uid())),
         (sc.author_id = (select auth.uid())),
         sc.band_id, sc.band_name, sc.band_avatar,
         sc.edited_at, sc.poster_path,
         sc.lat, sc.lng, sc.place,
         sc.miles, sc.s, sc.t
    from scored sc
   where p_after_score is null
      or sc.s < p_after_score
      or (sc.s = p_after_score and p_after_id is not null and sc.id < p_after_id)
   order by sc.s desc, sc.id desc
   limit least(greatest(page_size, 1), 50);
$$;

revoke all on function feed_ranked(timestamptz, double precision, uuid, int, numeric) from public;
grant execute on function feed_ranked(timestamptz, double precision, uuid, int, numeric) to authenticated;

-- ------------------------------------------------------------
--  3. WHICH PAID PROMOTIONS A PERSON CAN BE SHOWN
--
--  Only placements staff approved (rows in ads), running now.
--  Targeting is lenient where ads_for_me() was brittle:
--    - a city target matches when the person's city contains it,
--      so "Boston" and "Boston, MA" both reach someone in Boston
--    - an empty or missing genre / instrument target means
--      everyone (ads_for_me() compared to '{}', which a NULL
--      never equals, so those ads were silently never served)
--  The least-shown ad today comes first, so several advertisers
--  share the slots fairly. The app decides WHERE in the feed they
--  go; this decides only WHICH.
-- ------------------------------------------------------------
create or replace function feed_ads(max_ads int default 4)
returns table (
  id uuid, headline text, body text, cta_label text, cta_url text,
  image_path text, sponsor text, kind text, shown_today bigint
)
language sql stable security definer set search_path = public, extensions as $$
  with me as (
    select pr.city, pr.genres, pr.instruments
      from profiles pr where pr.id = (select auth.uid())
  )
  select a.id, a.headline, a.body, a.cta_label, a.cta_url, a.image_path,
         adv.name, adv.kind, coalesce(d.impressions, 0)
    from ads a
    join advertisers adv on adv.id = a.advertiser_id
    left join me on true
    left join ad_daily d
           on d.ad_id = a.id and d.day = (now() at time zone 'utc')::date
   where (select auth.uid()) is not null
     and a.active
     and (a.starts_at is null or a.starts_at <= now())
     and (a.ends_at   is null or a.ends_at   >  now())
     and (coalesce(cardinality(a.target_cities), 0) = 0
          or exists (
               select 1 from unnest(a.target_cities) tc
                where btrim(split_part(tc, ',', 1)) <> ''
                  and position(lower(btrim(split_part(tc, ',', 1)))
                               in lower(coalesce(me.city, ''))) > 0))
     and (coalesce(cardinality(a.target_genres), 0) = 0
          or a.target_genres && coalesce(me.genres, '{}'::text[]))
     and (coalesce(cardinality(a.target_instruments), 0) = 0
          or a.target_instruments && coalesce(me.instruments, '{}'::text[]))
   order by coalesce(d.impressions, 0) asc, random()
   limit least(greatest(max_ads, 1), 6);
$$;

revoke all on function feed_ads(int) from public;
grant execute on function feed_ads(int) to authenticated;

-- ------------------------------------------------------------
--  4. COUNTING VIEWS AND TAPS
--
--  What an advertiser is sent at the end of a run (ad_report)
--  is only as honest as this. The same person seeing the same ad
--  again within half an hour is one view, not several, and a
--  double tap is one click. Nobody can log events for an ad that
--  is not running, or as anyone but themselves.
-- ------------------------------------------------------------
create index if not exists ad_events_who_idx
  on ad_events (ad_id, user_id, created_at desc);

create or replace function log_ad_event(p_ad uuid, p_kind text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then return false; end if;
  if p_kind is null or p_kind not in ('impression', 'click') then return false; end if;
  if not exists (select 1 from ads a where a.id = p_ad and a.active) then return false; end if;
  if exists (
    select 1 from ad_events e
     where e.ad_id = p_ad and e.user_id = me and e.kind = p_kind
       and e.created_at > now() - case when p_kind = 'impression'
                                       then interval '30 minutes'
                                       else interval '10 seconds' end
  ) then
    return false;
  end if;
  insert into ad_events (ad_id, user_id, kind) values (p_ad, me, p_kind);
  return true;
end $$;

revoke all on function log_ad_event(uuid, text) from public;
grant execute on function log_ad_event(uuid, text) to authenticated;

commit;
