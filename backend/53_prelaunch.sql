-- ============================================================
--  JAMMY — 53_prelaunch.sql
--
--  Pre-registration: claim your @handle before the phone apps
--  come out, a Founding member mark for everyone who joins before
--  launch, and invite links.
--
--  Stella, 1 Jan 2027: "I want to open up Jammy to preregistration
--  ... so that they immediately get an account started or set up
--  when the app does come out ... start building ... make sure that
--  two people can't take the same handle"
--
--  1. HANDLES: ONE PERSON EACH, NO MATTER WHAT
--     profiles.handle was already unique, but that was only checked
--     at the very END of sign-up, after six screens: you found out
--     your handle was gone when you pressed the last button. And in
--     the minutes between typing it and finishing, anyone else could
--     take it. Now:
--       * claim_handle() takes it the moment you press Continue on
--         the name screen, and HOLDS it for you for 24 hours while
--         you finish. Nobody else can claim or use it meanwhile.
--       * Two people pressing Continue on the same handle at the same
--         instant: a lock on the handle means one wins and the other
--         is told at once and offered alternatives.
--       * Changing your handle later keeps your old one for you for
--         14 days (Instagram does the same), so nobody can grab it
--         the moment you let go and pretend to be you.
--       * Names people would trust as official (jammy, support,
--         safety, admin ...) can't be taken by members.
--       * The unique index on profiles stays as the last line.
--     Handles were already case-proof: only a-z, 0-9 and _ are
--     allowed, so "Stella" and "stella" are the same handle.
--
--  2. FOUNDING MEMBERS
--     Everyone whose account is created before the launch date is a
--     founding member, for good. The launch date is unset until you
--     set it (see the bottom of this file), so for now everybody
--     who joins is one. Set by the database, never by the app.
--
--  3. INVITES
--     Your link is jammy.social/join?from=<your handle>. Whoever
--     joins through it is recorded as invited by you, once, in their
--     first day, and never by themselves.
--
--  4. COUNTS FOR THE JOIN PAGE
--     How many musicians have joined, in total and in a city. Only
--     the numbers: no names, nobody's details.
--
--  Run AFTER 52_feed_fresh.sql. Safe to run more than once.
-- ============================================================

begin;
set local search_path = public, extensions;

-- ------------------------------------------------------------
--  Settings: one row per setting. Only the launch date for now.
-- ------------------------------------------------------------
create table if not exists jammy_settings (
  key   text primary key,
  value text,
  updated_at timestamptz not null default now()
);
alter table jammy_settings enable row level security;
revoke all on jammy_settings from anon, authenticated;

create or replace function jammy_launch_at() returns timestamptz
language sql stable security definer set search_path = public, extensions as $$
  select nullif(value, '')::timestamptz from jammy_settings where key = 'launch_at' $$;

-- ------------------------------------------------------------
--  1. Handles
-- ------------------------------------------------------------
create or replace function handle_reserved(h text) returns boolean
language sql immutable as $$
  select lower(h) = any (array[
    'jammy','jammyapp','jammysocial','jammy_social','jammyhq','jammy_hq','teamjammy','team_jammy',
    'admin','administrator','root','system','staff','team','official','mod','mods','moderator',
    'support','help','helpdesk','safety','trust','security','privacy','legal','terms','abuse',
    'report','reports','appeal','appeals','verify','verified','billing','ads','advertise',
    'press','news','info','contact','hello','api','www','app','mail','email','null','undefined',
    'everyone','here','anonymous','deleted','unknown'])
  or lower(h) ~ '^(jammy|official|admin|support|safety|staff|mod)_' $$;

--  Someone else's unexpired hold on a handle.
create table if not exists handle_holds (
  handle     text primary key,
  user_id    uuid not null references auth.users on delete cascade,
  reason     text not null check (reason in ('signup','previous')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists handle_holds_user on handle_holds (user_id);
alter table handle_holds enable row level security;
revoke all on handle_holds from anon, authenticated;

--  Why a handle can't be had, or null if it can. One function used
--  by the join page, the sign-up screen, Edit profile and the
--  database's own check, so they can never disagree.
create or replace function handle_problem(h text, me uuid default null) returns text
language sql stable security definer set search_path = public, extensions as $$
  select case
    when h is null or h !~ '^[a-z0-9_]{3,20}$' then 'invalid'
    when handle_reserved(h) and not exists (select 1 from staff where user_id = me) then 'reserved'
    when exists (select 1 from profiles p where p.handle = h and p.id is distinct from me) then 'taken'
    when exists (select 1 from handle_holds x where x.handle = h and x.user_id is distinct from me
                  and x.expires_at > now()) then 'taken'
    else null end $$;

--  A few free variations, for when the one you wanted is gone.
create or replace function handle_suggestions(h text, me uuid default null) returns text[]
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(array_agg(c order by ord), '{}') from (
    select c, ord from (
      select left(b, 20 - length(s)) || s as c, ord
        from (select regexp_replace(lower(coalesce(h, '')), '[^a-z0-9_]', '', 'g') as b) base,
             unnest(array['music','_music','plays','jams','_','2','3','_live','_sounds','4'])
               with ordinality as t(s, ord)
    ) cands
    where length(c) >= 3 and handle_problem(c, me) is null
    order by ord limit 3
  ) ok $$;

--  For the join page and the sign-up screen, as you type. Anyone,
--  signed in or not, may ask; it says only whether it's free.
create or replace function handle_status(p_handle text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare h text := lower(btrim(regexp_replace(coalesce(p_handle, ''), '^@', ''))); pr text;
begin
  pr := handle_problem(h, auth.uid());
  return jsonb_build_object(
    'handle', h,
    'available', pr is null,
    'reason', pr,
    'message', case pr
      when 'invalid'  then 'Handles are 3 to 20 letters, numbers or underscores.'
      when 'reserved' then 'That one is kept for Jammy itself.'
      when 'taken'    then 'Somebody already has @' || h || '.'
      else '@' || h || ' is free.' end,
    'suggestions', case when pr in ('taken','reserved') then to_jsonb(handle_suggestions(h, auth.uid())) else '[]'::jsonb end);
end $$;

--  Take it, now. Holds it for you for 24 hours while you finish
--  signing up. Calling it again with another handle gives the
--  first one back.
create or replace function claim_handle(p_handle text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); h text := lower(btrim(regexp_replace(coalesce(p_handle, ''), '^@', ''))); pr text;
begin
  if me is null then raise exception 'Sign in first.' using errcode = 'P0001'; end if;
  --  One at a time per handle: of two people pressing Continue at
  --  the same instant, the second waits here, then sees the first's
  --  hold and is told it's taken.
  perform pg_advisory_xact_lock(hashtext('jammy-handle:' || h));
  pr := handle_problem(h, me);
  if pr is not null then
    return handle_status(h) || jsonb_build_object('claimed', false);
  end if;
  if exists (select 1 from profiles where id = me) then
    --  You already have an account: this is a rename, done through
    --  Edit profile, which keeps your old handle for you for 14 days.
    return jsonb_build_object('claimed', false, 'available', true, 'handle', h,
                              'message', 'Change your handle in Edit profile.');
  end if;
  delete from handle_holds where user_id = me and reason = 'signup' and handle <> h;
  insert into handle_holds (handle, user_id, reason, expires_at)
  values (h, me, 'signup', now() + interval '24 hours')
  on conflict (handle) do update
    set user_id = excluded.user_id, reason = excluded.reason,
        expires_at = excluded.expires_at, created_at = now()
    where handle_holds.user_id = me or handle_holds.expires_at <= now();
  return jsonb_build_object('claimed', true, 'available', true, 'handle', h,
                            'message', '@' || h || ' is yours.', 'held_until', now() + interval '24 hours');
end $$;

--  The database's own check, whatever route a handle arrives by:
--  the app, an old copy of the app, or a request typed by hand.
create or replace function profiles_handle_guard() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare pr text;
begin
  if tg_op = 'UPDATE' and new.handle is not distinct from old.handle then return new; end if;
  new.handle := lower(new.handle);
  perform pg_advisory_xact_lock(hashtext('jammy-handle:' || new.handle));
  pr := handle_problem(new.handle, new.id);
  if pr = 'reserved' and auth.uid() is null then pr := null; end if;   -- the owner, in the SQL editor
  if pr is not null then
    raise exception '%', case pr
      when 'taken' then 'That handle is taken. Pick another.'
      when 'reserved' then 'That handle is kept for Jammy itself. Pick another.'
      else 'Handles are 3 to 20 letters, numbers or underscores.' end
      using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    --  Your old handle stays yours for 14 days.
    insert into handle_holds (handle, user_id, reason, expires_at)
    values (old.handle, new.id, 'previous', now() + interval '14 days')
    on conflict (handle) do update
      set user_id = excluded.user_id, reason = 'previous', expires_at = excluded.expires_at;
  end if;
  --  Using a handle you held is the end of holding it.
  delete from handle_holds where handle = new.handle and user_id = new.id;
  if tg_op = 'INSERT' then
    delete from handle_holds where user_id = new.id and reason = 'signup';
  end if;
  return new;
end $$;
drop trigger if exists profiles_handle_guard on profiles;
create trigger profiles_handle_guard
  before insert or update of handle on profiles
  for each row execute function profiles_handle_guard();

-- ------------------------------------------------------------
--  2 + 3. Founding members and who invited you
-- ------------------------------------------------------------
alter table profiles add column if not exists founding_member boolean not null default false;
alter table profiles add column if not exists invited_by uuid references profiles(id) on delete set null;
create index if not exists profiles_invited_by on profiles (invited_by);

create or replace function profiles_prelaunch_stamp() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  --  Decided here, never by what the app sends.
  new.founding_member := (jammy_launch_at() is null or now() < jammy_launch_at());
  new.invited_by := null;
  return new;
end $$;
drop trigger if exists profiles_prelaunch_stamp on profiles;
create trigger profiles_prelaunch_stamp
  before insert on profiles
  for each row execute function profiles_prelaunch_stamp();

--  Everyone already here joined before launch.
update profiles set founding_member = true
 where not founding_member and (jammy_launch_at() is null or created_at < jammy_launch_at());

--  Nobody can award themselves the mark, or rewrite who invited
--  them: neither column is in the members' update grant (23_columns).
grant select (founding_member) on profiles to authenticated;

--  Called once, right after sign-up, with the handle from the link
--  you arrived by. Only in your first day, only once, never
--  yourself, and only someone who exists.
create or replace function set_my_inviter(p_handle text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); who uuid;
begin
  if me is null then return false; end if;
  select id into who from profiles
   where handle = lower(regexp_replace(btrim(coalesce(p_handle, '')), '^@', '')) and not is_banned;
  if who is null or who = me then return false; end if;
  update profiles set invited_by = who
   where id = me and invited_by is null and created_at > now() - interval '1 day';
  return found;
end $$;

--  Who joined through your link.
create or replace function my_invites()
returns table (handle text, display_name text, photo_path text, joined_at timestamptz)
language sql stable security definer set search_path = public, extensions as $$
  select p.handle, p.display_name, p.photo_path, p.created_at
    from profiles p
   where p.invited_by = auth.uid() and not p.is_banned
   order by p.created_at desc
   limit 200 $$;

-- ------------------------------------------------------------
--  4. Counts for the join page. Numbers only.
-- ------------------------------------------------------------
create or replace function prelaunch_stats(p_city text default null) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'members', (select count(*) from profiles where not is_banned),
    'founding', (select count(*) from profiles where founding_member and not is_banned),
    'in_city', case when coalesce(btrim(p_city), '') = '' then null else
       (select count(*) from profiles where not is_banned
          and city ilike '%' || btrim(p_city) || '%') end,
    'launch_at', jammy_launch_at()) $$;

-- ------------------------------------------------------------
--  Setting the launch date. Staff only. After this moment new
--  accounts are no longer founding members.
-- ------------------------------------------------------------
create or replace function set_launch_at(p_at timestamptz) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  insert into jammy_settings (key, value) values ('launch_at', p_at::text)
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ------------------------------------------------------------
--  Who may call what
-- ------------------------------------------------------------
revoke execute on function handle_problem(text, uuid) from public, anon, authenticated;
revoke execute on function handle_suggestions(text, uuid) from public, anon, authenticated;
revoke execute on function profiles_handle_guard() from public, anon, authenticated;
revoke execute on function profiles_prelaunch_stamp() from public, anon, authenticated;
grant execute on function handle_status(text) to anon, authenticated;
grant execute on function prelaunch_stats(text) to anon, authenticated;
revoke execute on function claim_handle(text) from public, anon;
grant execute on function claim_handle(text) to authenticated;
revoke execute on function set_my_inviter(text) from public, anon;
grant execute on function set_my_inviter(text) to authenticated;
revoke execute on function my_invites() from public, anon;
grant execute on function my_invites() to authenticated;
revoke execute on function set_launch_at(timestamptz) from public, anon;
grant execute on function set_launch_at(timestamptz) to authenticated;

--  Old signup holds clear themselves.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'handle-holds-expire';
    perform cron.schedule('handle-holds-expire', '40 * * * *',
      'delete from public.handle_holds where expires_at < now()');
  end if;
end $$;

commit;

--  TO SET THE LAUNCH DATE, when you know it (Eastern time shown):
--    insert into jammy_settings (key, value) values ('launch_at', '2027-03-01 09:00 America/New_York')
--    on conflict (key) do update set value = excluded.value, updated_at = now();
