-- ============================================================
--  JAMMY — 47_track_covers.sql
--
--  A track can have a cover picture.
--
--  Stella, 28 Dec: "make it so people can upload an image, not a
--  video to go as a 'cover' for their track so it appears instead
--  of the generic color gradient icon thing on jammy radio and
--  their uploaded tracks page."
--
--  tracks.cover_path has been in the table since 01_schema.sql and
--  nothing ever filled it or read it. The app now uploads the
--  picture and saves its path there; this makes the two calls that
--  draw tracks - the radio chart and somebody's list of tracks -
--  hand it back.
--
--  Both functions keep every column they had, in the same order,
--  and gain cover_path at the end. Postgres cannot change what a
--  function returns in place, so each is dropped and made again in
--  one transaction: nobody sees a moment without it.
--
--  Safe to run more than once. Changes no data.
-- ============================================================

begin;

drop function if exists weekly_chart(int);
create function weekly_chart(limit_n int default 10)
returns table (
  track_id uuid, title text, key text, bpm int, audio_path text,
  owner_id uuid, artist_name text, artist_handle text, artist_photo text,
  plays bigint, listeners int,
  last_week_rank int, rank int, is_new boolean, move int, mine boolean,
  cover_path text
)
language sql stable security definer set search_path = public, extensions as $$
  with this_week as (
    select c.track_id, c.title, c.key, c.bpm, c.plays, c.listeners, c.owner_id,
           row_number() over (order by c.score desc)::int as rank
    from weekly_chart_v c
  ),
  last_week as (
    select h.track_id, min(h.position)::int as was
    from chart_history h
    where h.week_start = (
      select max(week_start) from chart_history
      where week_start < date_trunc('week', now())::date)
    group by h.track_id
  )
  select w.track_id, w.title, w.key, w.bpm, t.audio_path,
         w.owner_id, p.display_name, p.handle, p.photo_path,
         w.plays, w.listeners,
         l.was,
         w.rank,
         (l.was is null),
         case when l.was is null then 0 else (l.was - w.rank) end,
         (w.owner_id = (select auth.uid())),
         t.cover_path
  from this_week w
  join tracks t on t.id = w.track_id
  join profiles p on p.id = w.owner_id
  left join last_week l on l.track_id = w.track_id
  where not p.is_banned
    and not blocked_between(w.owner_id, (select auth.uid()))
  order by w.rank
  limit least(greatest(limit_n, 1), 50);
$$;

drop function if exists tracks_by(uuid);
create function tracks_by(who uuid)
returns table (
  id uuid, title text, key text, bpm int, audio_path text,
  is_public boolean, created_at timestamptz, plays bigint,
  cover_path text
)
language sql stable security definer set search_path = public, extensions as $$
  select t.id, t.title, t.key, t.bpm, t.audio_path, t.is_public, t.created_at,
         coalesce((select sum(d.plays) from play_daily d where d.track_id = t.id), 0)::bigint,
         t.cover_path
  from tracks t
  join profiles p on p.id = t.owner_id
  where t.owner_id = who
    and (t.is_public or t.owner_id = (select auth.uid()))
    and not p.is_banned
    and not blocked_between(who, (select auth.uid()))
  order by t.created_at desc;
$$;

grant execute on function weekly_chart(int) to anon, authenticated;
grant execute on function tracks_by(uuid) to anon, authenticated;

commit;
