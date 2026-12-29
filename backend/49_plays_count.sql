-- ============================================================
--  JAMMY — 49_plays_count.sql
--
--  A fifteen-second listen counts as a play - really, this time.
--
--  Stella, 28 Dec: "plays is not counting or updating correctly.
--  ragtime kid listened to christmastime is here up to 20 seconds".
--
--  What happened: the app counted fifteen ticks of its own clock and
--  then sent how far into the song the player actually was. The
--  player starts a moment after you press play (it has to fetch the
--  song first), so at the fifteenth tick it was at 14 seconds - and
--  this function threw away anything under 15. Ragtime Kid's
--  20-second listen and Sophia's both arrived as "14" and were
--  dropped.
--
--  The app now counts the seconds the song itself has played and
--  sends at least 15 once you have heard 15. This allows one second
--  of slack as well, for copies of the app still open on people's
--  phones from before.
--
--  And the listens that were wrongly dropped (14 seconds of a song
--  longer than 15, in the last 30 days) are counted now, once.
--  plays_recounted remembers which, so running this again counts
--  nothing twice.
--
--  Everything else is as 33_short_tracks_count.sql left it: all of a
--  song shorter than 15 seconds counts, and each person adds at most
--  one listener per track per day.
--
--  Safe to run more than once.
-- ============================================================

begin;

create or replace function roll_up_play() returns trigger
  language plpgsql security definer set search_path = public, extensions as $$
declare
  d date := (new.created_at at time zone 'utc')::date;
  fresh boolean;
  dur_s numeric := (select t.duration_ms::numeric / 1000.0
                      from tracks t where t.id = new.track_id);
begin
  --  Fifteen seconds (one second of slack for the moment the player
  --  takes to start), OR all of something shorter than that.
  if new.seconds < 14
     and not (dur_s is not null and dur_s > 0 and dur_s < 15
              and new.seconds >= dur_s * 0.9)
  then return null; end if;
  -- and only once per person per track per day, however often it is played
  if new.user_id is null then return null; end if;

  insert into play_dedupe (track_id, user_id, day)
  values (new.track_id, new.user_id, d)
  on conflict do nothing;
  fresh := found;

  insert into play_daily (track_id, day, plays, listeners)
  values (new.track_id, d, 1, case when fresh then 1 else 0 end)
  on conflict (track_id, day) do update
    set plays     = play_daily.plays + 1,
        listeners = play_daily.listeners + case when fresh then 1 else 0 end;

  update tracks set play_count = play_count + 1 where id = new.track_id;
  return null;
end $$;

-- ------------------------------------------------------------
--  The listens that were dropped
-- ------------------------------------------------------------
create table if not exists plays_recounted (play_id bigint primary key);
alter table plays_recounted enable row level security;   -- nobody reads it but this file

do $$
declare
  r record;
  d date;
  fresh boolean;
  n int := 0;
begin
  for r in
    select p.id, p.track_id, p.user_id, p.created_at
      from plays p
      join tracks t on t.id = p.track_id
     where p.seconds = 14
       and p.user_id is not null
       and coalesce(t.duration_ms, 0) >= 15000
       and p.created_at > now() - interval '30 days'
       and not exists (select 1 from plays_recounted c where c.play_id = p.id)
     order by p.created_at
  loop
    d := (r.created_at at time zone 'utc')::date;
    insert into play_dedupe (track_id, user_id, day)
    values (r.track_id, r.user_id, d) on conflict do nothing;
    fresh := found;
    insert into play_daily (track_id, day, plays, listeners)
    values (r.track_id, d, 1, case when fresh then 1 else 0 end)
    on conflict (track_id, day) do update
      set plays     = play_daily.plays + 1,
          listeners = play_daily.listeners + case when fresh then 1 else 0 end;
    update tracks set play_count = play_count + 1 where id = r.track_id;
    insert into plays_recounted values (r.id);
    n := n + 1;
  end loop;
  raise notice 'counted % listen(s) that had been dropped', n;
end $$;

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare def text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'roll_up_play';
  if def !~ 'new.seconds < 14' then
    raise exception 'roll_up_play() still drops a listen that arrives as 14 seconds';
  end if;
  if def !~ 'duration_ms' or def !~ 'play_dedupe' then
    raise exception 'roll_up_play() lost the short-track or once-per-day rule';
  end if;
end $$;

commit;

select 'Done. Fifteen-second listens count, and the dropped ones are counted.' as result;
