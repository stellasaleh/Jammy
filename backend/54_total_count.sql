-- ============================================================
--  JAMMY — 54_total_count.sql
--
--  The join page's counter counts everyone, everywhere.
--
--  Stella, 1 Jan 2027: "modify the boston musicians to just total
--  musicians, not local to just boston"
--
--  53 could also count members in one city ("in_city"). The join
--  page never asked for it, but it was there to be asked. It goes:
--  the counter is the total number of musicians on Jammy, and no
--  city-by-city count can be read by anyone.
--
--  Same name and inputs as before, so the join page needs no
--  change; a city passed in is simply ignored.
--  Run AFTER 53_prelaunch.sql. Safe to run more than once.
-- ============================================================

begin;
set local search_path = public, extensions;

create or replace function prelaunch_stats(p_city text default null) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'members',  (select count(*) from profiles where not is_banned),
    'founding', (select count(*) from profiles where founding_member and not is_banned),
    'launch_at', jammy_launch_at()) $$;

grant execute on function prelaunch_stats(text) to anon, authenticated;

commit;
