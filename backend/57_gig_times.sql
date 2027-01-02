-- ============================================================
--  JAMMY — 57_gig_times.sql
--
--  A gig at 6:30 PM is at 6:30 PM where the gig is.
--
--  Stella, 2 Jan 2027: "fix ... the thing about UTC that is clunky
--  and makes no sense"
--
--  A gig post stores its date and start time as the poster typed
--  them ("2027-01-02", "18:30"), with no time zone. The feed read
--  them as London time (UTC). So The Flamingos' 6:30 PM gig in Port
--  Townsend counted as 10:30 AM Pacific, and the feed decided it was
--  over - and sank it - at 4:30 in the afternoon, two hours before
--  the doors opened.
--
--  Now:
--   * the app sends the poster's time zone with every dated post
--     (fields.tz, e.g. "America/Los_Angeles");
--   * jammy_event_at() reads the date and time in that zone;
--   * gig posts from before today get a zone worked out from where
--     they are (the pin, else the poster's location): Pacific,
--     Mountain, Central or Eastern;
--   * a post with no zone at all is read as Eastern time, the
--     likeliest for Jammy today, instead of London.
--
--  Same function name and inputs, so the ranked feed (52) uses the
--  corrected times straight away. Run AFTER 56_gig_posts.sql. Safe
--  to run more than once.
-- ============================================================

begin;
set local search_path = public, extensions;

create or replace function jammy_event_at(p_tag text, f jsonb)
returns timestamptz language plpgsql stable as $$
declare wall timestamp; tz text;
begin
  if p_tag is distinct from 'show' then return null; end if;
  if coalesce(f->>'when', '') !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  begin
    wall := ((f->>'when') || ' ' ||
             case when coalesce(f->>'time', '') ~ '^\d{2}:\d{2}$' then f->>'time' else '20:00' end)::timestamp;
  exception when others then
    return null;
  end;
  tz := nullif(btrim(coalesce(f->>'tz', '')), '');
  if tz is null or not exists (select 1 from pg_timezone_names where name = tz) then
    tz := 'America/New_York';
  end if;
  return wall at time zone tz;
end $$;

--  US zone from a longitude. Only for posts made before the app sent
--  its own zone.
create or replace function jammy_tz_guess(lng double precision) returns text
language sql immutable as $$
  select case
    when lng is null  then 'America/New_York'
    when lng < -140   then 'America/Anchorage'
    when lng < -114.5 then 'America/Los_Angeles'
    when lng < -101.5 then 'America/Denver'
    when lng < -86.5  then 'America/Chicago'
    else 'America/New_York' end $$;

update posts p
   set fields = p.fields || jsonb_build_object('tz', jammy_tz_guess(coalesce(
         p.lng,
         (select jammy_lng(b.location) from bands b where b.id = p.band_id),
         (select jammy_lng(pr.location) from profiles pr where pr.id = p.author_id))))
 where p.fields ? 'when'
   and not p.fields ? 'tz';

commit;
