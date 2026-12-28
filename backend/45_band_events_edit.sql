-- ============================================================
--  JAMMY — 45_band_events_edit.sql
--
--  A band can edit and delete its own gigs and practices, and a
--  band's gig can carry the venue's exact spot.
--
--  Stella, 28 Dec: "make it so i can edit any gigs or practices i
--  post to my band ... sometimes bands might have a gig outside of
--  where they are based and right now this is ruining the
--  navigation to the gig feature. make it so that when they type a
--  location to set their gig for their band, its just like the
--  posting a gig feature and they can 'find' the right one from
--  several choices so they don't accidentally route people to the
--  wrong thing. you should also be able to delete or edit a
--  practice."
--
--  What was wrong: band_events had only a typed "place", and the
--  Gigs list measured distance from the BAND's home and sent
--  directions to "<place>, <band's city>". A Boston band's gig in
--  Seattle was listed as nearby to Boston and routed to Boston.
--
--  Run AFTER 44_feed_ranked.sql (it uses jammy_lat / jammy_lng /
--  jammy_miles from there). Safe to run more than once. Changes no
--  existing data: old events simply have no pin until edited.
-- ============================================================

begin;
set local search_path = public, extensions;

-- ------------------------------------------------------------
--  1. Where an event is, exactly
-- ------------------------------------------------------------
alter table band_events add column if not exists lat double precision;
alter table band_events add column if not exists lng double precision;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'band_events_latlng_ck') then
    alter table band_events add constraint band_events_latlng_ck check (
      (lat is null and lng is null)
      or (lat between -90 and 90 and lng between -180 and 180 and not (lat = 0 and lng = 0))
    );
  end if;
end $$;

-- ------------------------------------------------------------
--  2. Adding one, now with the pin
--
--  The old eight-argument version goes, so there is exactly one
--  add_band_event. An app that has not updated still calls it with
--  eight named arguments, and the two new ones default to nothing.
-- ------------------------------------------------------------
drop function if exists add_band_event(uuid, text, timestamptz, text, text, text, timestamptz, text);

create or replace function add_band_event(
  b uuid,
  p_kind text,
  p_starts_at timestamptz,
  p_place text default null,
  p_address text default null,
  p_note text default null,
  p_ends_at timestamptz default null,
  p_visibility text default null,
  p_lat double precision default null,
  p_lng double precision default null
)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := (select auth.uid());
  vis text;
  id_out uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  if not is_band_member(b) then raise exception 'only the band can put something in its diary'; end if;
  if p_kind not in ('practice','gig','recording','call') then
    raise exception 'a date is a practice, a gig, a recording or a call';
  end if;
  if (p_lat is null) <> (p_lng is null) then
    raise exception 'A place needs both its latitude and its longitude.';
  end if;

  vis := coalesce(p_visibility, case when p_kind = 'gig' then 'public' else 'members' end);
  if vis = 'public' and p_kind in ('practice','call') then
    raise exception 'A % is always private. It is usually somebody''s home, and a public address is an address a stranger can turn up at. Post the gig instead.', p_kind;
  end if;

  insert into band_events (band_id, kind, starts_at, ends_at, place, address, note, visibility, created_by, lat, lng)
  values (b, p_kind, p_starts_at, p_ends_at, nullif(btrim(coalesce(p_place, '')), ''), p_address, p_note, vis, me, p_lat, p_lng)
  returning id into id_out;

  return id_out;
end $$;

grant execute on function add_band_event(uuid, text, timestamptz, text, text, text, timestamptz, text, double precision, double precision) to authenticated;

-- ------------------------------------------------------------
--  3. Editing one
--
--  Anyone in the band may change a date, as anyone in the band may
--  already cancel one (cancel_band_event). The edit sends the whole
--  event as it should now be: a pin left out means "no pin".
--  The same rule as adding: practices and calls stay private.
-- ------------------------------------------------------------
create or replace function edit_band_event(
  e uuid,
  p_kind text,
  p_starts_at timestamptz,
  p_place text default null,
  p_address text default null,
  p_note text default null,
  p_visibility text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_ends_at timestamptz default null
)
returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := (select auth.uid());
  b uuid;
  vis text;
begin
  if me is null then raise exception 'not signed in'; end if;
  select band_id into b from band_events where id = e;
  if b is null then raise exception 'That date has already been deleted.'; end if;
  if not is_band_member(b) then raise exception 'only the band can change its own dates'; end if;
  if p_kind not in ('practice','gig','recording','call') then
    raise exception 'a date is a practice, a gig, a recording or a call';
  end if;
  if p_starts_at is null then raise exception 'It needs a date and a time.'; end if;
  if (p_lat is null) <> (p_lng is null) then
    raise exception 'A place needs both its latitude and its longitude.';
  end if;

  vis := coalesce(p_visibility, case when p_kind = 'gig' then 'public' else 'members' end);
  if vis = 'public' and p_kind in ('practice','call') then
    raise exception 'A % is always private. It is usually somebody''s home, and a public address is an address a stranger can turn up at.', p_kind;
  end if;

  update band_events
     set kind = p_kind,
         starts_at = p_starts_at,
         ends_at = p_ends_at,
         place = nullif(btrim(coalesce(p_place, '')), ''),
         address = p_address,
         note = p_note,
         visibility = vis,
         lat = p_lat,
         lng = p_lng
   where id = e;
  return true;
end $$;

revoke all on function edit_band_event(uuid, text, timestamptz, text, text, text, text, double precision, double precision, timestamptz) from public;
grant execute on function edit_band_event(uuid, text, timestamptz, text, text, text, text, double precision, double precision, timestamptz) to authenticated;

-- ------------------------------------------------------------
--  4. The band's schedule carries the pin
--
--  Rows are already limited to public gigs plus, for members,
--  everything; the pin goes wherever the row goes. A public gig's
--  venue is public anyway. The street address stays members-only.
-- ------------------------------------------------------------
drop function if exists band_schedule(uuid, int);

create function band_schedule(b uuid, limit_n int default 20)
returns table (
  id uuid, kind text, starts_at timestamptz, ends_at timestamptz,
  place text, address text, note text, visibility text, mine boolean,
  lat double precision, lng double precision
)
language sql stable security definer set search_path = public, extensions as $$
  select e.id, e.kind, e.starts_at, e.ends_at, e.place,
         case when is_band_member(b) then e.address else null end,
         case when is_band_member(b) then e.note else null end,
         e.visibility,
         is_band_member(b),
         e.lat, e.lng
  from band_events e
  where e.band_id = b
    and (e.visibility = 'public' or is_band_member(b))
    and e.starts_at > now() - interval '12 hours'
  order by e.starts_at asc
  limit least(limit_n, 50);
$$;

grant execute on function band_schedule(uuid, int) to authenticated;

-- ------------------------------------------------------------
--  5. Gigs near you, measured from the gig
--
--  A gig with a pin is measured from its venue, wherever the band
--  lives, and carries no city - the band's home town is not where
--  that gig is, and the app used to send directions there. A gig
--  without one falls back to the band's home, exactly as before.
-- ------------------------------------------------------------
drop function if exists gigs_near_me(numeric, int);

create function gigs_near_me(radius_miles numeric default 25, days int default 30)
returns table (
  event_id uuid, band_id uuid, band_name text, band_genres text[],
  band_avatar text, starts_at timestamptz, place text, city text,
  miles numeric, i_am_member boolean,
  lat double precision, lng double precision
)
language sql stable security definer set search_path = public, extensions as $$
  with me as (
    select jammy_lat(pr.location) as lat, jammy_lng(pr.location) as lng, pr.city
      from profiles pr where pr.id = (select auth.uid())
  ),
  ev as (
    select e.id, b.id as band_id, b.name, b.genres, b.avatar_path,
           e.starts_at, e.place, e.lat, e.lng,
           case when e.lat is null then b.city else null end as city,
           jammy_miles((select me.lat from me), (select me.lng from me),
                       coalesce(e.lat, jammy_lat(b.location)),
                       coalesce(e.lng, jammy_lng(b.location))) as miles
      from band_events e
      join bands b on b.id = e.band_id
     where e.kind = 'gig'
       and e.visibility = 'public'
       and e.starts_at between now() - interval '3 hours'
                           and now() + make_interval(days => greatest(days, 1))
  )
  select ev.id, ev.band_id, ev.name, ev.genres, ev.avatar_path,
         ev.starts_at, ev.place, ev.city, ev.miles,
         is_band_member(ev.band_id),
         ev.lat, ev.lng
    from ev
   where radius_miles <= 0
      or (ev.miles is not null and ev.miles <= radius_miles)
      or (ev.miles is null and ev.city is not null
          and lower(btrim(ev.city)) = lower(btrim(coalesce((select me.city from me), ''))))
   order by ev.starts_at asc
   limit 100;
$$;

grant execute on function gigs_near_me(numeric, int) to authenticated;

commit;
