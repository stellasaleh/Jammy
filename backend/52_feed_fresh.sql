-- ============================================================
--  JAMMY — 52_feed_fresh.sql
--
--  Newer posts first, the way Facebook and Instagram feel.
--
--  Stella, 30 Dec: "I just uploaded and posted something to the
--  feed, and my post was put underneath the Flamingos post of
--  earlier. Is this supposed to happen? I thought that newer posts
--  were supposed to take precedence over older posts in the feed.
--  Use Instagram or Facebook as a model."
--
--  What 44 did: anything near you counted as 4 hours newer than it
--  was, and a gig near you 16 hours newer. So a nearby gig posted
--  this morning outranked everything posted since, including your
--  own post from a minute ago.
--
--  What this changes, and nothing else:
--   1. YOUR OWN NEW POST IS FIRST IN YOUR FEED for its first hour,
--      as on Facebook and Instagram, where what you just shared
--      greets you at the top.
--   2. THE NEARBY LIFT IS SMALL. Near you: 1 hour. A gig near you
--      that hasn't happened: 1 hour more. Nothing older than about
--      two hours can jump above something newer, so the feed reads
--      newest first, with nearby things nudged up, not hoisted.
--   3. THE GIG REMINDER WORKS AS DESCRIBED. 44 meant "the day before
--      a gig near you, it comes back up", but the sum it used made
--      every upcoming nearby gig count as posted right now, every
--      time the feed opened, until the gig was over. So an upcoming
--      gig stayed pinned at the top for days. Now it comes back up
--      once, the day before, as Facebook does with events.
--   4. Kept as it was: a gig that is over sinks; far posts still
--      appear; blocked and banned people never do.
--
--  Same function, same inputs and outputs, so the app needs no
--  change. Run after 44_feed_ranked.sql. Safe to run more than once.
-- ============================================================

begin;
set local search_path = public, extensions;

create or replace function feed_ranked(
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
           case
             --  Your own post, for its first hour, is first in your
             --  own feed: you posted it, you look for it, it is there.
             --  Newest of yours on top. Higher than anything else can
             --  score (which is at most now + 2 hours).
             when w.author_id = (select auth.uid())
              and w.created_at > w.t - interval '1 hour'
             then extract(epoch from w.t) + 3 * 3600
                  - extract(epoch from (w.t - w.created_at))
             else
           ( extract(epoch from
               --  The reminder starts the day before, and not sooner.
               --  44 wrote least(now, gig - 1 day), which is "now" for
               --  every gig more than a day away: any upcoming gig
               --  near you counted as posted this very second, all the
               --  time, until it happened. That is what kept the
               --  Flamingos' post above newer ones.
               case when w.gig_ahead and w.miles is not null and w.miles <= w.r
                     and w.event_at - interval '1 day' <= w.t
                    then greatest(w.created_at, w.event_at - interval '1 day')
                    else w.created_at end)
             + w.near * 1 * 3600
             + case when w.gig_ahead then w.near * 1 * 3600 else 0 end
             - case when w.gig_over  then 24 * 3600 else 0 end
           ) end::double precision as s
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

commit;
