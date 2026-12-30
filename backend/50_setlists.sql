-- ============================================================
--  JAMMY — 50_setlists.sql
--
--  A band can put a setlist on any practice or gig. Only the band
--  ever sees it, even on a public gig.
--
--  Stella, 29 Dec: "make it possible for a band to add a setlist
--  feature to their gig and practice scheduling. setlists should be
--  private visible to members only even for the gig part though
--  other gig details can be public"
--
--  Why a table of its own: anyone signed in can read a PUBLIC gig's
--  row in band_events (that is how the Gigs list works), so a column
--  on that row would be public too. This table has one rule - band
--  members only - and the app never writes to it directly: saving
--  goes through save_event_setlist(), which checks and tidies every
--  song.
--
--  A song is {"t": title, "k": key, "n": note}. Key and note are
--  optional.
--
--  Run AFTER 45_band_events_edit.sql (it replaces band_schedule from
--  there with the same columns plus the setlist). Safe to run more
--  than once. Changes no existing data.
-- ============================================================

begin;
set local search_path = public, extensions;

-- ------------------------------------------------------------
--  1. The setlists
-- ------------------------------------------------------------
create table if not exists event_setlists (
  event_id   uuid primary key references band_events on delete cascade,
  band_id    uuid not null references bands on delete cascade,
  songs      jsonb not null default '[]'::jsonb,
  updated_by uuid references profiles on delete set null,
  updated_at timestamptz not null default now(),
  constraint setlist_is_a_list check (jsonb_typeof(songs) = 'array'),
  constraint setlist_not_endless check (jsonb_array_length(songs) <= 80)
);
create index if not exists event_setlists_band_idx on event_setlists (band_id, updated_at desc);

alter table event_setlists enable row level security;

-- Read by the band, nobody else. No insert/update/delete policy at
-- all: the only way in is save_event_setlist() below.
drop policy if exists "setlists are band-only" on event_setlists;
create policy "setlists are band-only" on event_setlists for select to authenticated
  using (is_band_member(band_id));

revoke all on event_setlists from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on event_setlists from anon';
  end if;
end $$;
grant select on event_setlists to authenticated;

-- ------------------------------------------------------------
--  2. Saving one
--
--  Sends the whole list as it should now be. An empty list removes
--  the setlist. p_base is the updated_at the app loaded (null if
--  there was none): if somebody else in the band saved in between,
--  the save is refused with a sentence instead of quietly wiping
--  their changes. p_force saves anyway, after the person has been
--  told. Returns how many songs were kept.
-- ------------------------------------------------------------
create or replace function save_event_setlist(
  e uuid,
  p_songs jsonb,
  p_base timestamptz default null,
  p_force boolean default false
)
returns table (song_count int, saved_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := (select auth.uid());
  b uuid;
  cur timestamptz;
  item jsonb;
  t text; k text; n text;
  clean jsonb := '[]'::jsonb;
  stamp timestamptz := clock_timestamp();
begin
  if me is null then raise exception 'not signed in'; end if;

  select ev.band_id into b from band_events ev where ev.id = e;
  if b is null then raise exception 'That date has been deleted.'; end if;
  if not is_band_member(b) then raise exception 'Only the band can see or change its setlists.'; end if;

  if p_songs is null then p_songs := '[]'::jsonb; end if;
  if jsonb_typeof(p_songs) <> 'array' then raise exception 'A setlist is a list of songs.'; end if;

  for item in select value from jsonb_array_elements(p_songs) loop
    if jsonb_typeof(item) = 'string' then
      t := item #>> '{}'; k := null; n := null;
    elsif jsonb_typeof(item) = 'object' then
      t := item ->> 't'; k := item ->> 'k'; n := item ->> 'n';
    else
      continue;
    end if;
    t := btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g'));
    k := nullif(btrim(regexp_replace(coalesce(k, ''), '\s+', ' ', 'g')), '');
    n := nullif(btrim(regexp_replace(coalesce(n, ''), '\s+', ' ', 'g')), '');
    if t = '' then continue; end if;
    if length(t) > 120 then raise exception 'A song title can be up to 120 characters.'; end if;
    if length(coalesce(k, '')) > 16 then raise exception 'A key can be up to 16 characters, like "F# minor".'; end if;
    if length(coalesce(n, '')) > 160 then raise exception 'A song note can be up to 160 characters.'; end if;
    clean := clean || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('t', t, 'k', k, 'n', n)));
  end loop;

  if jsonb_array_length(clean) > 80 then
    raise exception 'A setlist can have up to 80 songs.';
  end if;

  select s.updated_at into cur from event_setlists s where s.event_id = e for update;
  if found and not p_force and cur is distinct from p_base then
    raise exception 'Someone in the band changed this setlist while you were editing it. Press Save again to replace their version with yours.'
      using errcode = 'P0409';
  end if;

  if jsonb_array_length(clean) = 0 then
    delete from event_setlists s where s.event_id = e;
    return query select 0, null::timestamptz;
    return;
  end if;

  insert into event_setlists as s (event_id, band_id, songs, updated_by, updated_at)
  values (e, b, clean, me, stamp)
  on conflict (event_id) do update
    set songs = excluded.songs, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  return query select jsonb_array_length(clean), stamp;
end $$;

revoke all on function save_event_setlist(uuid, jsonb, timestamptz, boolean) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function save_event_setlist(uuid, jsonb, timestamptz, boolean) from anon';
  end if;
end $$;
grant execute on function save_event_setlist(uuid, jsonb, timestamptz, boolean) to authenticated;

-- ------------------------------------------------------------
--  3. The band's diary, now with each date's setlist
--
--  Same columns as 45, plus three at the end. The setlist columns
--  are null for anyone outside the band, exactly like the address
--  and notes.
-- ------------------------------------------------------------
drop function if exists band_schedule(uuid, int);

create function band_schedule(b uuid, limit_n int default 20)
returns table (
  id uuid, kind text, starts_at timestamptz, ends_at timestamptz,
  place text, address text, note text, visibility text, mine boolean,
  lat double precision, lng double precision,
  setlist jsonb, setlist_at timestamptz, setlist_by text
)
language sql stable security definer set search_path = public, extensions as $$
  select e.id, e.kind, e.starts_at, e.ends_at, e.place,
         case when is_band_member(b) then e.address else null end,
         case when is_band_member(b) then e.note else null end,
         e.visibility,
         is_band_member(b),
         e.lat, e.lng,
         case when is_band_member(b) then s.songs else null end,
         case when is_band_member(b) then s.updated_at else null end,
         case when is_band_member(b) then p.display_name else null end
  from band_events e
  left join event_setlists s on s.event_id = e.id
  left join profiles p on p.id = s.updated_by
  where e.band_id = b
    and (e.visibility = 'public' or is_band_member(b))
    and e.starts_at > now() - interval '12 hours'
  order by e.starts_at asc
  limit least(limit_n, 50);
$$;

grant execute on function band_schedule(uuid, int) to authenticated;

-- ------------------------------------------------------------
--  4. Setlists the band has used before
--
--  Bands play the same set again and again. This lists the band's
--  recent setlists, past dates included, so a new one can start as
--  a copy. Empty for anyone outside the band.
-- ------------------------------------------------------------
create or replace function band_recent_setlists(b uuid, limit_n int default 12)
returns table (event_id uuid, kind text, starts_at timestamptz, place text, songs jsonb)
language sql stable security definer set search_path = public, extensions as $$
  select e.id, e.kind, e.starts_at, e.place, s.songs
  from event_setlists s
  join band_events e on e.id = s.event_id
  where s.band_id = b
    and is_band_member(b)
  order by e.starts_at desc
  limit least(greatest(limit_n, 1), 30);
$$;

revoke all on function band_recent_setlists(uuid, int) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function band_recent_setlists(uuid, int) from anon';
  end if;
end $$;
grant execute on function band_recent_setlists(uuid, int) to authenticated;

commit;
