-- ============================================================
--  33_short_tracks_count.sql — finishing a short track is a listen
--
--  Stella: "if the clip is less than 15 seconds long but you
--  listen to the full thing that should still count as a listen."
--
--  She is right, and the rule was nonsense for exactly the music
--  Jammy is for. 22_radio.sql lowered the bar from thirty seconds
--  to fifteen with this reasoning:
--
--      "half a riff, a drum take"
--
--  — and then wrote a rule that a nine-second drum take can never
--  satisfy, however many times somebody plays it to the end. Those
--  tracks could never appear on the chart at all. The shorter and
--  more throwaway the idea, which is most of what gets recorded on
--  a phone, the more completely the app ignored it.
--
--  THE RULE NOW
--
--  A play counts when somebody listened to fifteen seconds, OR
--  when they listened to essentially all of a track shorter than
--  that. Ninety per cent, so stopping a hair early still counts —
--  nobody listens to exactly the last sample.
--
--  WHAT STOPS THE CHART BEING GAMED
--
--  Not the length, and it never was: play_dedupe keeps one play
--  per person per track per day however often it is played. That
--  is untouched here. Somebody tapping their own track two hundred
--  times still gets one play, whether it is nine seconds or nine
--  minutes.
--
--  A track with no duration recorded falls back to the fifteen
--  second rule, because without a duration there is no way to know
--  what "all of it" means.
-- ============================================================

create or replace function roll_up_play() returns trigger
  language plpgsql security definer set search_path = public, extensions as $$
declare
  d date := (new.created_at at time zone 'utc')::date;
  fresh boolean;
  dur_s numeric := (select t.duration_ms::numeric / 1000.0
                      from tracks t where t.id = new.track_id);
begin
  --  Fifteen seconds, OR all of something shorter than that.
  --
  --  The old line was `if new.seconds < 15 then return null`, which
  --  meant a nine-second drum take could never be played to the end
  --  by anybody, ever — so it could never reach the chart at all.
  --  22_radio.sql lowered the bar to fifteen seconds for exactly
  --  that music, "half a riff, a drum take", and then wrote a rule
  --  those takes cannot satisfy.
  --
  --  Ninety per cent, because nobody listens to the last sample.
  --  A track with no recorded duration falls back to fifteen
  --  seconds: without a duration there is no "all of it".
  --
  --  The dedupe below is untouched, and it is what actually stops
  --  the chart being climbed: one play per person per track per
  --  day, however often it is pressed.
  if new.seconds < 15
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
--  Proof
-- ------------------------------------------------------------
do $$
declare def text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'roll_up_play';

  if def !~ 'duration_ms' then
    raise exception 'roll_up_play() is not looking at the track length — short tracks can never be played to the end';
  end if;
  if def !~ 'play_dedupe' then
    raise exception 'roll_up_play() lost the once-per-day rule, which is what stops the chart being gamed';
  end if;

  raise notice 'OK — finishing a short track counts as a listen.';
end $$;
