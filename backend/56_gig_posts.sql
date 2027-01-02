-- ============================================================
--  JAMMY — 56_gig_posts.sql
--
--  Every gig announced in the feed shows in Discover → Gigs, pinned
--  to the map or not.
--
--  Stella, 2 Jan 2027: "discover gigs doesn't seem to be displaying
--  gigs in the area like the flamingos gig happening today. what's
--  going on?"
--
--  Discover → Gigs was two lists put together:
--    * gigs on a band's schedule (gigs_near_me), and
--    * gig posts from the feed - but only ones with a map pin,
--      because it borrowed the map's query (jams_nearby), and the
--      map can only show what has a point.
--  The Flamingos announced tonight's gig in the feed and typed the
--  venue ("Brigid's Loft, Port Townsend") without picking it from
--  the map, so it had no pin and was left out. A person announcing
--  a gig should not have to know that.
--
--  gig_posts_near() is the Gigs list's own query for gig posts:
--    * pinned: measured from the pin, exactly as before;
--    * not pinned: measured from the band's home, or if it has none,
--      from the person who posted it; failing that, matched by town;
--    * upcoming ones only: a date from yesterday onwards (the app
--      hides one that finished hours ago), or no date yet and posted
--      in the last two weeks;
--    * never from a banned account or anyone you've blocked, or
--      who has blocked you.
--  Directions for an unpinned gig go by the venue's name, which
--  is how the list already handles typed venues.
--
--  Run AFTER 55_founding_100.sql. Safe to run more than once.
-- ============================================================

begin;
set local search_path = public, extensions;

create or replace function gig_posts_near(radius_miles numeric default 25, days int default 60)
returns table (
  id uuid, author_id uuid, author_name text, band_id uuid, band_name text,
  body text, tag text, fields jsonb, created_at timestamptz,
  lat double precision, lng double precision, place text, miles numeric, pinned boolean
)
language sql stable security definer set search_path = public, extensions as $$
  with me as (
    select jammy_lat(pr.location) as lat, jammy_lng(pr.location) as lng, pr.city
      from profiles pr where pr.id = (select auth.uid())
  ),
  g as (
    select p.*, pr.display_name as author_name, b.name as band_name,
           coalesce(p.lat, jammy_lat(b.location), jammy_lat(pr.location)) as glat,
           coalesce(p.lng, jammy_lng(b.location), jammy_lng(pr.location)) as glng,
           coalesce(nullif(btrim(b.city), ''), nullif(btrim(pr.city), '')) as gcity
      from posts p
      join profiles pr on pr.id = p.author_id
      left join bands b on b.id = p.band_id
     where p.tag = 'show'
       and not pr.is_banned
       and not blocked_between(p.author_id, (select auth.uid()))
       and p.created_at > now() - interval '180 days'
       and (
         case when coalesce(p.fields->>'when', '') ~ '^\d{4}-\d{2}-\d{2}$'
              then (p.fields->>'when')::date between current_date - 1
                                                 and current_date + greatest(days, 1)
              else p.created_at > now() - interval '14 days' end)
  ),
  measured as (
    select g.*,
           jammy_miles((select me.lat from me), (select me.lng from me), g.glat, g.glng) as m
      from g
  )
  select x.id, x.author_id, x.author_name, x.band_id, x.band_name,
         x.body, x.tag, x.fields, x.created_at,
         x.lat, x.lng, coalesce(nullif(btrim(x.place), ''), x.fields->>'venue'),
         round(x.m::numeric, 1), x.lat is not null
    from measured x
   where radius_miles <= 0
      or (x.m is not null and x.m <= radius_miles)
      or (x.m is null and x.gcity is not null
          and lower(x.gcity) = lower(btrim(coalesce((select me.city from me), ''))))
   order by x.created_at desc
   limit 200;
$$;

revoke all on function gig_posts_near(numeric, int) from public, anon;
grant execute on function gig_posts_near(numeric, int) to authenticated;

commit;
