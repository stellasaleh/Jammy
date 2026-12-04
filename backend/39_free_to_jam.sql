-- ============================================================
--  39_free_to_jam.sql — THE STRIP AT THE TOP OF THE FEED
--
--  Stella: "figure out what to do with those circle icons at the
--  top of the page... Are we filling the rest of that bar with
--  other circles like Instagram stories, or what is the industry
--  standard for that?"
--
--  THE ANSWER IS NOT STORIES
--
--  Stories are a density feature. They look right on Instagram
--  because enough people post every day that the rail is always
--  full. On an app with eighteen testers the rail is empty, or
--  shows the same two faces for a week, and an empty rail at the
--  top of the screen reads as an app nobody uses. LinkedIn shipped
--  stories in 2020 and removed them in 2021 for that reason.
--  Jammy would get the moderation cost of ephemeral video and the
--  look of an abandoned product, in exchange for nothing.
--
--  And in Jammy's case it was worse than empty: allStories()
--  returns [] whenever somebody is signed in, so the rail has been
--  dead code in the live app the whole time.
--
--  WHAT THAT SPACE IS WORTH
--
--  The strip under the header is the most valuable real estate in
--  the app. Instagram spends it on stories because posting is
--  their engine. Jammy's engine is finding somebody to play with,
--  and the single most useful thing one musician can know about
--  another is whether they are free THIS WEEKEND.
--
--  So: same circles, same gesture, real information. You tap your
--  own face to say you are free, and the rest of the strip is the
--  people near you who said the same thing.
--
--  It is honest about scarcity, too. A stories rail with one item
--  looks broken. A "free to jam" rail with one item — yours —
--  reads as an invitation, because the thing it is asking you to
--  do is the thing you came to do.
-- ============================================================

begin;

alter table profiles add column if not exists free_until timestamptz;

comment on column profiles.free_until is
  'I am up for playing until this moment. Null means not right now. '
  'Never shown as a timestamp — the app says "free today" or "free '
  'this weekend" — and it expires on its own, so nobody is left '
  'advertising availability they forgot about.';

--  Looked up constantly and almost always null, so the index only
--  carries the rows that are actually free.
create index if not exists profiles_free_until_idx
  on profiles (free_until) where free_until is not null;

-- ------------------------------------------------------------
--  Saying you are free
--
--  Capped at a week. A date somebody set in March and forgot is
--  worse than no date: it sends people to somebody who is not
--  there. Anything further out is a plan, and a plan is a gig
--  post, which Jammy already has.
-- ------------------------------------------------------------
create or replace function set_free_until(p_until timestamptz default null)
returns timestamptz
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := (select auth.uid());
  capped timestamptz;
begin
  if me is null then raise exception 'not signed in'; end if;

  if p_until is null then
    update profiles set free_until = null where id = me;
    return null;
  end if;

  if p_until <= now() then
    raise exception 'that time has already passed';
  end if;

  capped := least(p_until, now() + interval '7 days');
  update profiles set free_until = capped where id = me;
  return capped;
end $$;

revoke all on function set_free_until(timestamptz) from public;
grant execute on function set_free_until(timestamptz) to authenticated;

-- ------------------------------------------------------------
--  Who is free near me
--
--  SECURITY DEFINER for the same reason discover() is, and with
--  the same care: 23_columns.sql took the table-wide select on
--  profiles away, so an ordinary member cannot read these rows
--  directly. This function enforces its own rules instead —
--  not me, not banned, not blocked in either direction, actually
--  free, actually near — and it returns `miles`, never anybody's
--  coordinates.
--
--  Listen-only people are left out for the reason 37_listeners
--  gives: somebody who came to listen is not looking for a jam,
--  and putting them in a row of people who are is a wasted tap for
--  both of them.
-- ------------------------------------------------------------
create or replace function free_nearby(
  radius_miles numeric default 30,
  max_results  int     default 20
)
returns table (
  id uuid, display_name text, handle text, city text,
  instruments text[], photo_path text, miles numeric, free_until timestamptz
)
language sql stable security definer set search_path = public, extensions as $$
  with me as (select * from profiles where id = auth.uid())
  select p.id, p.display_name, p.handle, p.city, p.instruments, p.photo_path,
         case when p.location is null or me.location is null then null
              else round((st_distance(p.location, me.location) / 1609.34)::numeric, 1)
         end as miles,
         p.free_until
    from profiles p, me
   where p.id <> me.id
     and p.free_until is not null
     and p.free_until > now()
     and not p.is_banned
     and not blocked_between(p.id, me.id)
     and btrim(coalesce(p.looking_for, '')) <> 'Just here to listen'
     and (
       --  Somebody with no location set is still worth showing:
       --  they said they are free, and Jammy knows their city.
       p.location is null or me.location is null
       or st_distance(p.location, me.location) / 1609.34 <= radius_miles
     )
   order by
     case when p.location is null or me.location is null then 1 else 0 end,
     case when p.location is null or me.location is null then null
          else st_distance(p.location, me.location) end,
     p.free_until desc
   limit least(greatest(max_results, 1), 50);
$$;

revoke all on function free_nearby(numeric, int) from public;
grant execute on function free_nearby(numeric, int) to authenticated;

-- ------------------------------------------------------------
--  And the column has to be READABLE
--
--  23_columns.sql took the table-wide select on profiles away and
--  handed back a fixed list of columns. A column added afterwards
--  is not on that list, so reading it fails with "permission denied
--  for table profiles" — and the app reads free_until off its own
--  profile row to know whether to light the strip up.
--
--  Granting the read but NOT the write is the point: anybody may
--  see that you are free, and only set_free_until() may say that
--  you are, because that is where the one-week cap lives. A direct
--  update would walk straight past it.
-- ------------------------------------------------------------
grant select (free_until) on profiles to authenticated;

commit;

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare n int; def text;
begin
  select count(*) into n from information_schema.columns
   where table_name = 'profiles' and column_name = 'free_until';
  if n <> 1 then raise exception 'profiles.free_until was not added'; end if;

  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'free_nearby' and p.prosecdef;
  if n <> 1 then
    raise exception 'free_nearby() is not security definer — it cannot read profiles at all';
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'free_nearby';

  --  Definer means the policies do not apply, so the rules have to
  --  be in the body. Each of these is one of them.
  if def !~ 'blocked_between' then
    raise exception 'free_nearby() would show you somebody you blocked';
  end if;
  if def !~ 'is_banned' then
    raise exception 'free_nearby() would show a banned account';
  end if;
  if def !~ 'free_until > now' then
    raise exception 'free_nearby() would show availability that has already expired';
  end if;
  --  Whether a coordinate leaks is a question about the RETURN
  --  TYPE, not about the body. Grepping the body for "location"
  --  matched the ORDER BY, which sorts by distance and returns
  --  nothing — so the check failed on correct code. What matters
  --  is the list of columns a caller actually receives.
  if (select pg_get_function_result(p.oid) from pg_proc p
       join pg_namespace ns on ns.oid = p.pronamespace
      where ns.nspname = 'public' and p.proname = 'free_nearby') ~* 'location|geography|geometry' then
    raise exception 'free_nearby() hands back a coordinate';
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'set_free_until';
  if def !~ '7 days' then
    raise exception 'set_free_until() does not cap how far ahead you can claim to be free';
  end if;

  --  readable by members, and writable only through the function
  if not has_column_privilege('authenticated', 'profiles', 'free_until', 'select') then
    raise exception 'free_until cannot be read — the app cannot tell whether you are free';
  end if;
  if has_column_privilege('authenticated', 'profiles', 'free_until', 'update') then
    raise exception 'free_until can be written directly, which walks past the one-week cap';
  end if;

  raise notice 'OK — the strip at the top of the feed has something true to say.';
end $$;
