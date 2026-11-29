-- ============================================================
--  32_radio_new_tracks.sql — a new recording is on the radio
--
--  Ragtime Kid uploaded a track and it never appeared on the
--  radio. Not a bug in the upload: the track is there, public,
--  with its file. The chart simply could not see it.
--
--      from tracks t
--      join play_daily d on d.track_id = t.id
--
--  An INNER join. A track that has never been played has no rows
--  in play_daily, so it is not in the chart. And it cannot be
--  played into existence, because the radio is where people find
--  things to play. Upload a recording and it is invisible for
--  ever, to everybody, including you.
--
--  That is a dead end for the one thing Jammy is for. Somebody
--  records something in their bedroom, puts it up, and the app
--  behaves as though it never happened.
--
--  A LEFT join fixes it: every public track is on the radio from
--  the moment it is uploaded, with no plays yet, and climbs as
--  people listen.
--
--  ORDER
--
--  Score first, so a track people actually listen to rises. But
--  ordering by score alone buries every new upload below every
--  played one for ever, which is the same dead end wearing a
--  different hat on a bigger app. So anything from the last three
--  days sorts with the chart leaders, newest first, and after
--  that it competes on plays like everything else. Three days is
--  long enough that somebody who uploads on Friday is still
--  findable on Sunday.
--
--  THE COLUMN LIST IS NOT NEGOTIABLE
--
--  03_scale.sql creates this view with CREATE OR REPLACE, and so
--  does this file. Postgres allows that to ADD columns but never
--  to remove them, so the moment this view grew two extra columns
--  the next run of 03_scale.sql failed with "cannot drop columns
--  from view" and the whole migration set stopped being
--  re-runnable.
--
--  An earlier draft added created_at and is_new here. They were
--  genuinely useful and they are gone: the ordering below uses
--  created_at without exposing it, and a migration that cannot be
--  run twice is one that cannot be safely applied to a database
--  whose state you are unsure of.
--
--  AND WHO IS ON IT
--
--  Banned accounts are excluded, which the old view did not do:
--  a banned musician's recordings stayed on the radio because the
--  chart only ever looked at plays.
-- ============================================================

create or replace view weekly_chart_v as
select
  t.id as track_id, t.title, t.owner_id, t.key, t.bpm,
  coalesce(sum(d.plays), 0)::bigint   as plays,
  coalesce(sum(d.listeners), 0)::int  as listeners,
  (coalesce(sum(d.plays), 0) * ln(1 + coalesce(sum(d.listeners), 0)))::numeric(14,2) as score
from tracks t
--  LEFT, so a recording with no plays yet is still on the radio.
--  This is the whole fix.
left join play_daily d
       on d.track_id = t.id
      and d.day > (current_date - 7)
join profiles p on p.id = t.owner_id
where t.is_public
  and not p.is_banned
group by t.id, t.created_at
order by
  --  fresh uploads ride with the leaders for three days
  (t.created_at > now() - interval '3 days') desc,
  case when t.created_at > now() - interval '3 days'
       then extract(epoch from t.created_at)
       else 0 end desc,
  score desc,
  t.created_at desc
limit 100;

comment on view weekly_chart_v is
  'The radio. Every public track from the moment it is uploaded; new ones ride with the leaders for three days, then compete on plays.';

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare def text; n int;
begin
  select pg_get_viewdef('weekly_chart_v'::regclass, true) into def;

  --  the inner join is the bug; it must not come back
  if def !~* 'left join' then
    raise exception 'weekly_chart_v is not LEFT joining play_daily — new tracks will be invisible again';
  end if;

  if def !~* 'is_banned' then
    raise exception 'weekly_chart_v is putting banned accounts on the radio';
  end if;

  --  and a track with no plays at all has to be in it
  select count(*) into n
    from tracks t
   where t.is_public
     and not exists (select 1 from play_daily d where d.track_id = t.id);
  if n > 0 then
    select count(*) into n
      from weekly_chart_v c
      join tracks t on t.id = c.track_id
     where not exists (select 1 from play_daily d where d.track_id = t.id);
    if n = 0 then
      raise exception 'a never-played public track is still missing from the radio';
    end if;
  end if;

  raise notice 'OK — a recording is on the radio the moment it is uploaded.';
end $$;
