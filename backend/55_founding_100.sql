-- ============================================================
--  JAMMY — 55_founding_100.sql
--
--  Founding member: the first 100 people to sign up, and only them.
--
--  Stella, 1 Jan 2027: "keep founding member star for the first 100
--  sign ups"
--
--  53 made everyone who joined before the launch date a founding
--  member. Now it's a number, not a date: the first 100 accounts
--  ever created get the star, for good, and nobody after that.
--
--  * Counted, not recounted: a running tally in jammy_settings,
--    so a founding member deleting their account does not open a
--    101st place. "First 100" means the first 100 to sign up.
--  * Two people signing up at the same moment for the 100th place:
--    a lock means exactly one of them gets it.
--  * Everyone who already has the star keeps it, and counts
--    towards the 100.
--  * Still decided here, never by the app.
--
--  Run AFTER 54_total_count.sql. Safe to run more than once.
-- ============================================================

begin;
set local search_path = public, extensions;

insert into jammy_settings (key, value) values ('founding_limit', '100')
on conflict (key) do nothing;
--  How many stars have been given so far. Started from everyone
--  who has one now; never lowered.
insert into jammy_settings (key, value)
select 'founding_given', (select count(*) from profiles where founding_member)::text
on conflict (key) do update
  set value = greatest(jammy_settings.value::int, excluded.value::int)::text;

create or replace function profiles_prelaunch_stamp() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare lim int; given int;
begin
  new.invited_by := null;
  --  One sign-up at a time past this point, so the 100th place
  --  can't be given twice.
  perform pg_advisory_xact_lock(hashtext('jammy-founding'));
  select coalesce(value::int, 100) into lim from jammy_settings where key = 'founding_limit';
  select coalesce(value::int, 0) into given from jammy_settings where key = 'founding_given' for update;
  if coalesce(given, 0) < coalesce(lim, 100) then
    new.founding_member := true;
    update jammy_settings set value = (coalesce(given, 0) + 1)::text, updated_at = now()
     where key = 'founding_given';
  else
    new.founding_member := false;
  end if;
  return new;
end $$;
revoke execute on function profiles_prelaunch_stamp() from public, anon, authenticated;

--  For the join page: how many stars are left. Numbers only.
create or replace function prelaunch_stats(p_city text default null) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'members',  (select count(*) from profiles where not is_banned),
    'founding', (select count(*) from profiles where founding_member and not is_banned),
    'founding_left', greatest(0,
        coalesce((select value::int from jammy_settings where key = 'founding_limit'), 100)
      - coalesce((select value::int from jammy_settings where key = 'founding_given'), 0)),
    'launch_at', jammy_launch_at()) $$;
grant execute on function prelaunch_stats(text) to anon, authenticated;

commit;
