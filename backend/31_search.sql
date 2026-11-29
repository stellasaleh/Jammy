-- ============================================================
--  31_search.sql — search asks the server, not the phone
--
--  Ragtime Kid searched for Sophia Saleh and got nothing.
--
--  Search was never a search. It filtered POOL() — the people
--  already loaded into THIS phone's discovery deck — so it could
--  only ever find somebody the app had already decided to show
--  you. Ragtime Kid is on Bainbridge Island and Sophia is in
--  Boston, about 2,500 miles outside his radius, so she was never
--  in his deck and no amount of typing her name would find her.
--
--  Everyone on Jammy should be findable by name. That is the
--  whole point of knowing somebody's name.
--
--  SECURITY DEFINER, AND WHY THAT MEANS MORE WORK HERE
--
--  This runs as the owner so it can see every profile row. That
--  also means the "read profiles" policy does NOT apply to it —
--  the policy that hides banned accounts and anyone blocked in
--  either direction. So those checks are written out explicitly
--  below. Leaving them to the policy would be the same mistake
--  add_post() nearly shipped with: a rule that looks airtight and
--  does not cover the path the app actually uses.
--
--  WHAT IT WILL NOT RETURN
--
--  No location and no birth_date, ever. 23_columns.sql revoked
--  those column by column precisely so that nobody could read
--  another person's coordinates, and a definer function handing
--  them back through a side door would undo that work.
-- ============================================================

create or replace function search_people(q text, lim int default 20)
returns table (
  id uuid,
  display_name text,
  handle text,
  city text,
  photo_path text,
  instruments text[],
  genres text[]
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with me as (select (select auth.uid()) as id),
       needle as (select '%' || btrim(coalesce(q, '')) || '%' as pat)
  --  there is no role column on profiles: the app builds the
  --  "Bass · Keys" line from instruments, so send those
  select p.id, p.display_name, p.handle, p.city,
         p.photo_path, p.instruments, p.genres
    from profiles p, me, needle
   --  two characters minimum: one letter would hand back a list of
   --  everybody, which is a directory, not a search
   where length(btrim(coalesce(q, ''))) >= 2
     and p.id <> me.id
     and not p.is_banned
     --  the policy does not protect a definer function, so say it here
     and not blocked_between(p.id, me.id)
     and (
          p.display_name ilike needle.pat
       or p.handle       ilike needle.pat
       or p.city         ilike needle.pat
       or exists (select 1 from unnest(p.instruments) i where i ilike needle.pat)
       or exists (select 1 from unnest(p.genres) g      where g ilike needle.pat)
     )
   --  somebody whose NAME matches is almost always who you meant,
   --  so those come first; the rest is alphabetical so the order
   --  does not shuffle between identical searches
   order by (p.display_name ilike needle.pat) desc,
            (p.handle ilike needle.pat) desc,
            p.display_name
   limit least(greatest(coalesce(lim, 20), 1), 50);
$$;

comment on function search_people is
  'Find anybody on Jammy by name, handle, city, instrument or genre. Never returns location or birth_date, and never somebody banned or blocked.';

revoke all on function search_people(text, int) from public;
grant execute on function search_people(text, int) to authenticated;

-- ------------------------------------------------------------
--  Searching bands the same way, for the same reason
-- ------------------------------------------------------------
create or replace function search_bands(q text, lim int default 20)
returns table (
  id uuid,
  name text,
  city text,
  genres text[],
  avatar_path text,
  member_count int
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with needle as (select '%' || btrim(coalesce(q, '')) || '%' as pat)
  select b.id, b.name, b.city, b.genres, b.avatar_path,
         (select count(*)::int from band_members m where m.band_id = b.id)
    from bands b, needle
   where length(btrim(coalesce(q, ''))) >= 2
     and (b.name ilike needle.pat
       or b.city ilike needle.pat
       or b.about ilike needle.pat
       or exists (select 1 from unnest(b.genres) g where g ilike needle.pat))
   order by (b.name ilike needle.pat) desc, b.name
   limit least(greatest(coalesce(lim, 20), 1), 50);
$$;

revoke all on function search_bands(text, int) from public;
grant execute on function search_bands(text, int) to authenticated;

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare n int; def text;
begin
  select count(*) into n from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname in ('search_people','search_bands');
  if n <> 2 then raise exception 'the search functions are not both there'; end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'search_people';

  --  a definer function has to do the policy's job itself
  if def not like '%blocked_between%' then
    raise exception 'search_people() does not check blocks, and it is definer';
  end if;
  if def not like '%is_banned%' then
    raise exception 'search_people() does not exclude banned accounts';
  end if;

  --  and must never hand back what 23_columns.sql locked away
  if def like '%p.location%' or def like '%birth_date%' then
    raise exception 'search_people() returns a column that was deliberately locked away';
  end if;

  raise notice 'OK — everybody is findable by name, and nothing leaks.';
end $$;
