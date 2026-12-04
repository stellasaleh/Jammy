-- ============================================================
--  41_jam_map.sql — WHERE THE JAM IS
--
--  Stella: "consider building an interactive map feature where
--  people can see the locations of jams, and people can post the
--  location of their jam as part of the post feature... you can
--  drop a pin on Google Maps API, and then other people can
--  navigate toward that jam, that performance, or that place."
--
--  NOT THE GOOGLE MAPS API, AND HERE IS WHY
--
--  The Google Maps JavaScript API needs an API key attached to a
--  billing account with a card on it. It is generous — a few
--  hundred dollars of free use a month — but a key that ships
--  inside a web page is a key anybody can read and use, and the
--  bill is Stella's. Restricting it by referrer helps and does not
--  remove the problem.
--
--  None of this feature actually needs it:
--
--    - NAVIGATION needs no API at all. A plain link opens the maps
--      app the person already uses, already signed in, with the
--      destination filled in. Google, Apple, whatever they have.
--    - THE MAP ITSELF uses OpenStreetMap tiles through Leaflet,
--      which are free and need no key.
--    - FINDING AN ADDRESS uses Nominatim, OpenStreetMap's own
--      geocoder, which is free and needs no key.
--
--  So: no key to leak, no billing account, nothing to switch on,
--  and no line item on a thousand-dollar budget.
--
--  WHAT GOES IN THE DATABASE
--
--  A gig post already carried fields.venue — "The Lilypad,
--  Cambridge" — as free text. Good enough to read, useless to
--  navigate to and impossible to search by distance. Coordinates
--  go in real columns so "what is on near me" is a query and not
--  a scan.
--
--  A PIN IS PUBLIC, AND THE APP SAYS SO
--
--  This is the first thing in Jammy where somebody publishes an
--  exact point on the earth. A gig at a venue is meant to be
--  found. A rehearsal in somebody's basement is not, and
--  17_gigs.sql already treats a rehearsal address as
--  members-only. So pins are only accepted on the kinds of post
--  that are invitations — a gig, a jam, a room for hire — and the
--  composer says in plain words that anybody can see it.
-- ============================================================

begin;

alter table posts add column if not exists lat  double precision;
alter table posts add column if not exists lng  double precision;
alter table posts add column if not exists place text;

comment on column posts.lat is
  'Where the jam is. Only ever set on a post that is an invitation '
  '— a gig, a jam, a room for hire — never on a rehearsal, whose '
  'address 17_gigs.sql deliberately keeps to band members. Public '
  'to anybody who can see the post, which the composer says out '
  'loud before it is set.';

--  A sanity range, so a typo cannot put a jam in the sea off
--  Africa at 0,0 — which is where every bad coordinate ends up.
alter table posts drop constraint if exists posts_latlng_ck;
alter table posts add constraint posts_latlng_ck check (
  (lat is null and lng is null)
  or (lat between -90 and 90 and lng between -180 and 180
      and not (lat = 0 and lng = 0))
);

create index if not exists posts_latlng_idx on posts (lat, lng)
  where lat is not null;

-- ------------------------------------------------------------
--  add_post() takes a pin
--
--  Eighth, ninth and tenth arguments, at the end and defaulted,
--  so every existing call keeps working. The six-argument version
--  went in 38; this replaces the seven.
-- ------------------------------------------------------------
drop function if exists add_post(text, text, jsonb, text, uuid, uuid, text);

create or replace function add_post(
  p_body text default '',
  p_tag text default null,
  p_fields jsonb default '{}'::jsonb,
  p_media_path text default null,
  p_track_id uuid default null,
  p_band_id uuid default null,
  p_poster_path text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_place text default null
)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := (select auth.uid());
  id_out uuid;
begin
  if me is null then raise exception 'not signed in'; end if;

  if coalesce(btrim(p_body),'') = ''
     and p_media_path is null and p_track_id is null
     and coalesce(p_fields,'{}'::jsonb) = '{}'::jsonb then
    raise exception 'A post needs something in it — a few words, a picture or a track.';
  end if;

  if p_media_path is not null
     and split_part(p_media_path, '/', 1) <> me::text then
    raise exception 'that file is not yours';
  end if;
  if p_poster_path is not null
     and split_part(p_poster_path, '/', 1) <> me::text then
    raise exception 'that file is not yours';
  end if;
  if p_poster_path is not null and p_media_path is null then
    raise exception 'a poster frame needs a video to belong to';
  end if;

  if p_band_id is not null and not is_band_member(p_band_id) then
    raise exception 'You are not in that band any more, so you cannot post as it.';
  end if;

  --  A pin belongs to an invitation, not to every post. Somebody
  --  writing "looking for a drummer" is not announcing a place,
  --  and a rehearsal address is members-only by design.
  if p_lat is not null and coalesce(p_tag,'') not in ('show','jam','space') then
    raise exception 'A location can only go on a gig, a jam or a space for hire.';
  end if;
  if (p_lat is null) <> (p_lng is null) then
    raise exception 'a pin needs both halves of a coordinate';
  end if;

  insert into posts (author_id, body, tag, fields, media_path, track_id, band_id,
                     poster_path, lat, lng, place)
  values (me, coalesce(btrim(p_body),''), nullif(btrim(coalesce(p_tag,'')),''),
          coalesce(p_fields,'{}'::jsonb), p_media_path, p_track_id, p_band_id,
          p_poster_path, p_lat, p_lng, nullif(btrim(coalesce(p_place,'')),''))
  returning id into id_out;

  return id_out;
end $$;

revoke all on function add_post(text,text,jsonb,text,uuid,uuid,text,double precision,double precision,text) from public;
grant execute on function add_post(text,text,jsonb,text,uuid,uuid,text,double precision,double precision,text) to authenticated;

-- ------------------------------------------------------------
--  The feed carries the pin
-- ------------------------------------------------------------
drop function if exists feed_page(timestamptz, int, uuid);

create function feed_page(
  before timestamptz default null,
  page_size int default 20,
  before_id uuid default null
) returns table (
  id uuid, author_id uuid, body text, tag text, track_id uuid, media_path text,
  fields jsonb, created_at timestamptz, like_count int, comment_count int,
  author_name text, author_handle text, author_city text, author_photo text,
  liked_by_me boolean, mine boolean,
  band_id uuid, band_name text, band_avatar text,
  edited_at timestamptz,
  poster_path text,
  lat double precision, lng double precision, place text
)
language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.author_id, p.body, p.tag, p.track_id, p.media_path,
         p.fields, p.created_at, p.like_count, p.comment_count,
         pr.display_name, pr.handle, pr.city, pr.photo_path,
         exists (select 1 from post_likes l
                  where l.post_id = p.id and l.user_id = (select auth.uid())),
         (p.author_id = (select auth.uid())),
         p.band_id, b.name, b.avatar_path,
         p.edited_at, p.poster_path,
         p.lat, p.lng, p.place
  from posts p
  join profiles pr on pr.id = p.author_id
  left join bands b on b.id = p.band_id
  where (before is null
         or p.created_at < before
         or (p.created_at = before and before_id is not null and p.id < before_id))
    and not pr.is_banned
    and not blocked_between(p.author_id, (select auth.uid()))
  order by p.created_at desc, p.id desc
  limit least(greatest(page_size, 1), 50);
$$;

revoke all on function feed_page(timestamptz, int, uuid) from public;
grant execute on function feed_page(timestamptz, int, uuid) to authenticated;

-- ------------------------------------------------------------
--  What is on near me
--
--  Definer, like everything else that reads profiles, and
--  enforcing its own rules in the body because definer means the
--  policies do not apply: not banned, not blocked either way, and
--  only posts that actually carry a pin.
--
--  Distance is worked out with plain trigonometry rather than
--  PostGIS, because a post's pin is a pair of numbers and not a
--  geography column — and at city distances the difference between
--  this and a great-circle calculation is metres.
-- ------------------------------------------------------------
create or replace function jams_nearby(
  p_lat double precision,
  p_lng double precision,
  radius_miles numeric default 25,
  max_results int default 60
)
returns table (
  id uuid, author_id uuid, author_name text, author_handle text, author_photo text,
  band_id uuid, band_name text,
  body text, tag text, fields jsonb, created_at timestamptz,
  lat double precision, lng double precision, place text, miles numeric
)
language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.author_id, pr.display_name, pr.handle, pr.photo_path,
         p.band_id, b.name,
         p.body, p.tag, p.fields, p.created_at,
         p.lat, p.lng, p.place,
         round((3958.8 * acos(least(1, greatest(-1,
           sin(radians(p_lat)) * sin(radians(p.lat)) +
           cos(radians(p_lat)) * cos(radians(p.lat)) *
           cos(radians(p.lng) - radians(p_lng))
         ))))::numeric, 1) as miles
    from posts p
    join profiles pr on pr.id = p.author_id
    left join bands b on b.id = p.band_id
   where p.lat is not null
     and not pr.is_banned
     and not blocked_between(p.author_id, (select auth.uid()))
     --  Something that happened last month is not "what is on".
     and p.created_at > now() - interval '60 days'
     and 3958.8 * acos(least(1, greatest(-1,
           sin(radians(p_lat)) * sin(radians(p.lat)) +
           cos(radians(p_lat)) * cos(radians(p.lat)) *
           cos(radians(p.lng) - radians(p_lng))
         ))) <= radius_miles
   order by p.created_at desc
   limit least(greatest(max_results, 1), 200);
$$;

revoke all on function jams_nearby(double precision, double precision, numeric, int) from public;
grant execute on function jams_nearby(double precision, double precision, numeric, int) to authenticated;

commit;

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare def text; n int;
begin
  select count(*) into n from information_schema.columns
   where table_name='posts' and column_name in ('lat','lng','place');
  if n <> 3 then raise exception 'the pin columns were not all added'; end if;

  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public' and p.proname='add_post';
  if n <> 1 then
    raise exception 'there are % versions of add_post() — PostgREST would have to guess', n;
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public' and p.proname='add_post';
  if def !~ 'p_lat' then raise exception 'add_post() does not take a pin'; end if;
  --  the rule that keeps somebody's rehearsal room off the map
  if def !~ '''show'',''jam'',''space''' and def !~ '''show'', ''jam'', ''space''' then
    raise exception 'add_post() would accept a pin on any post, including a rehearsal';
  end if;
  --  and migrations 36 and 38 must still be intact
  if def !~ 'p_poster_path' then raise exception 'add_post() lost the poster frame from 38'; end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public' and p.proname='feed_page';
  if def !~ 'p\.place' then raise exception 'feed_page() does not return the pin'; end if;
  if def !~ 'edited_at' then raise exception 'feed_page() lost edited_at from 36'; end if;
  if def !~ 'poster_path' then raise exception 'feed_page() lost poster_path from 38'; end if;

  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public' and p.proname='jams_nearby' and p.prosecdef;
  if n <> 1 then raise exception 'jams_nearby() is not security definer'; end if;
  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public' and p.proname='jams_nearby';
  if def !~ 'blocked_between' then
    raise exception 'jams_nearby() would put somebody you blocked on your map';
  end if;
  if def !~ 'is_banned' then
    raise exception 'jams_nearby() would put a banned account on your map';
  end if;

  raise notice 'OK — a jam can carry a pin, and only the kinds of post that should.';
end $$;
