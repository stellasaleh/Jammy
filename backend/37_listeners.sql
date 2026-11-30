-- ============================================================
--  37_listeners.sql — people who are here to listen
--
--  Stella: "is there an option to be a listener on jammy in the
--  'what do you play' section?" — then, once we had talked about
--  where it belongs: "put it in what are you here for."
--
--  That was the right call. "What do you play" is the instruments
--  list, and instruments are what Discover matches on. A Listener
--  added there would have been offered to every band in Boston as
--  somebody to play it.
--
--  So it is a GOAL — "Just here to listen" — stored in looking_for
--  alongside the others, which needs no new column.
--
--  WHAT THIS FILE DOES
--
--  Keeps somebody who ticked ONLY that box out of the match pool.
--  Discover is the screen for finding people to play with, and
--  offering it somebody who has said they do not play wastes both
--  their time and the time of whoever swipes on them.
--
--  ONLY that box. Ticking "Just here to listen" alongside "Join a
--  band" means somebody who wants both, and they stay in Discover
--  where they belong. The test is exact: the goals field is that
--  one phrase and nothing else.
--
--  WHAT A LISTENER CAN STILL DO
--
--  Everything except appear in Discover. The radio, following,
--  likes, comments, messages with people they are connected to,
--  bands they are invited to. They are a member of Jammy, not a
--  lesser account — they simply are not an answer to "who can I
--  play with on Thursday".
--
--  THEY CAN STILL SEE DISCOVER THEMSELVES
--
--  This hides them FROM other people's Discover. It does not stop
--  them browsing: somebody who came to listen and then decides they
--  want to play should be able to look, and the moment they tick
--  another goal they are in the pool like anyone else.
-- ============================================================

--  THE SIGNATURE IS COPIED FROM 14_blocking_fix.sql, NOT INVENTED.
--
--  A first draft of this file guessed the parameter order — needs
--  before exclude_same — and `create or replace` does not replace
--  anything when the arguments differ: it CREATES A SECOND
--  FUNCTION. There were then two discover()s with the same
--  parameter names in a different order, and which one answered a
--  named call from the app was anyone's guess.
--
--  The proof at the bottom caught it, because pg_get_functiondef
--  read the other one. Same shape as the my_bands() near-miss:
--  check what is already there before replacing it.
create or replace function discover(
  radius_miles     numeric default 7,
  exclude_same     boolean default true,
  needs            text[]  default '{}',
  min_shared_genres int    default 0,
  include_remote   boolean default false,
  max_results      int     default 50
)
returns table (
  id uuid, display_name text, handle text, city text,
  instruments text[], genres text[], looking_for text, bio text,
  photo_path text, miles numeric, shared_genres text[],
  they_need_me text[], is_remote boolean, fit int
)
--  SECURITY DEFINER, declared here rather than bolted on later.
--
--  23_columns.sql took away the table-wide select on profiles and
--  handed back a column list, then ran:
--
--      alter function discover(...) security definer;
--      alter function discover(...) set search_path = ...;
--
--  CREATE OR REPLACE resets both of those to their defaults. A
--  draft of this file replaced the function without them and every
--  call died with "permission denied for table profiles", because
--  discover reads `select * from profiles` and an ordinary member
--  no longer may.
--
--  It is safe to elevate for the reason 23_columns gives: this
--  function enforces its own rules — not banned, not blocked
--  either way, not already swiped, and now not a listener — and it
--  returns `miles`, never anybody's coordinates.
language sql stable security definer set search_path = public, extensions as $$
  with me as (select * from profiles where id = auth.uid())
  select
    p.id, p.display_name, p.handle, p.city, p.instruments, p.genres,
    p.looking_for, p.bio, p.photo_path,
    case when p.location is null or me.location is null then null
         else round((st_distance(p.location, me.location) / 1609.34)::numeric, 1)
    end as miles,
    array(select unnest(p.genres) intersect select unnest(me.genres))                       as shared_genres,
    array(select unnest(p.looking_for_instruments) intersect select unnest(me.instruments)) as they_need_me,
    (p.location is not null and me.location is not null and p.remote_ok
     and radius_miles > 0
     and st_distance(p.location, me.location) > greatest(radius_miles, 25) * 1609.34) as is_remote,
    least(100, (
        14 * least(3, cardinality(array(select unnest(p.genres) intersect select unnest(me.genres))))
      + case when p.looking_for_instruments && me.instruments then 24 else 0 end
      + case when needs <> '{}' and p.instruments && needs   then 20 else 0 end
      + case when not (p.instrument_keys && me.instrument_keys) then 12 else 0 end
      + case
          when p.location is null or me.location is null then 7
          else greatest(0, 14 - (st_distance(p.location, me.location) / 1609.34) * 0.9)::int
        end
      + case when p.rehearsal_days && me.rehearsal_days then 8 else 0 end
    ))::int as fit
  from profiles p, me
  where p.id <> me.id
    and not p.is_banned
    --  Here to listen, and nothing else. btrim because the app
    --  joins goals with " · " and a single goal arrives bare, but
    --  an older profile may carry stray spacing.
    and btrim(coalesce(p.looking_for, '')) <> 'Just here to listen'
    and not exists (select 1 from blocks
                    where (blocker_id = p.id and blocked_id = me.id)
                       or (blocker_id = me.id and blocked_id = p.id))
    and not exists (select 1 from swipes where from_id = me.id and to_id = p.id)
    and (
      -- no limit asked for: everyone is near enough
      radius_miles <= 0
      -- both placed: the ring decides
      or (p.location is not null and me.location is not null and (
            st_dwithin(p.location, me.location, radius_miles * 1609.34)
            or (include_remote and p.remote_ok
                and st_distance(p.location, me.location) > greatest(radius_miles, 25) * 1609.34)))
      -- either unplaced: the city decides
      or ((p.location is null or me.location is null)
          and p.city is not null and me.city is not null
          and lower(btrim(p.city)) = lower(btrim(me.city)))
    )
    and (not exclude_same or not (p.instrument_keys && me.instrument_keys))
    and (needs = '{}' or p.instruments && needs)
    and (min_shared_genres = 0
         or cardinality(array(select unnest(p.genres) intersect select unnest(me.genres))) >= min_shared_genres)
  order by fit desc, miles asc nulls last
  limit max_results;
$$;

--  search_people() is the other way somebody is found. A listener
--  IS still searchable by name — if you know who they are and want
--  to talk to them, you should be able to find them. Discover is
--  the one that answers "who should I play with", and that is the
--  one this file changes.

--  Remove the accidental overload if an earlier draft of this file
--  created it. Harmless when it is not there, and leaving two
--  discover()s behind would make every call ambiguous.
drop function if exists discover(numeric, text[], boolean, int, boolean, int);

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare def text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'discover';

  if def !~ 'Just here to listen' then
    raise exception 'discover() still offers listeners as people to play with';
  end if;

  --  the things that were already true must still be true: this
  --  function was restated whole, and a restatement is where a
  --  rule quietly goes missing
  if def !~ 'is_banned' then
    raise exception 'discover() stopped excluding banned accounts';
  end if;
  if def !~ 'from blocks' then
    raise exception 'discover() stopped excluding blocked people';
  end if;
  if def !~ 'from swipes' then
    raise exception 'discover() is showing people you have already swiped on';
  end if;
  if def !~ 'instrument_keys' then
    raise exception 'discover() lost the same-instrument filter';
  end if;

  --  and it still runs with the rights it needs to read profiles
  if not exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
                  where ns.nspname = 'public' and p.proname = 'discover' and p.prosecdef) then
    raise exception 'discover() is no longer security definer — every call will fail on profiles';
  end if;

  --  exactly one discover(), or a named call is ambiguous
  if (select count(*) from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
       where ns.nspname = 'public' and p.proname = 'discover') <> 1 then
    raise exception 'there is more than one discover() — a call by name could reach either';
  end if;

  raise notice 'OK — a listener is not offered as somebody to play with.';
end $$;
