-- ============================================================
--  43_jam_cards.sql — THE CARD YOU POST SOMEWHERE ELSE
--
--  Stella: "When someone puts up a story it is the little jam
--  share card thing... I only want the jam card."
--
--  WHY THIS IS NOT THE STORIES IDEA WE TURNED DOWN
--
--  Migration 39 argued against stories and still would. Stories
--  are a density feature: the rail looks right on Instagram
--  because enough people post daily to keep it full, and on an app
--  with eighteen testers it shows the same two faces for a week,
--  which reads as a product nobody uses. LinkedIn shipped stories
--  in 2020 and pulled them in 2021 for exactly that.
--
--  A jam card is a different animal wearing the same coat. Its
--  real home is Instagram, not this rail. Somebody finishes a jam,
--  makes a card, and posts it where their friends already are.
--  Anyone who sees it sees three musicians who met on a Tuesday
--  and the app that introduced them. That is the Strava trace and
--  the Spotify Wrapped slide: the artefact does the work off the
--  platform, and the rail is only where you find your own again.
--
--  So the density problem is real but no longer fatal: an empty
--  rail costs us nothing if the cards are earning their keep
--  somewhere else. The app hides the rail when it is empty rather
--  than showing a lonely circle.
--
--  WHAT A CARD IS
--
--  A photo somebody took, untouched at the top, with one of two
--  brand colours - berry (pink into purple) or orange - fading in
--  under the facts of the jam: the song, the key, how long you
--  played, who was there, where. The recording plays behind it,
--  and its waveform runs along the bottom.
--
--  SAFE TO RUN TWICE
--
--  The first draft of this file had four tints (none, fuchsia,
--  tangerine, plum) and no waveform column. Everything below is
--  written so that running this file brings either state - nothing
--  yet, or that first draft - to the same place.
--
--  The audio is the part no other app can copy. A running app has
--  a map line. A study app has a timer. Only this one has the
--  sound of the thing that happened.
--
--  WHO CAN SEE ONE
--
--  Cards are made to be shared, so "public" means public: any
--  signed-in person can read one. A card marked "private" is for
--  its author alone, because a first attempt you are not happy
--  with should not be the thing the world sees. There is no
--  halfway state on purpose — "sort of public" is how people end
--  up posting something they thought was private.
--
--  The people on a card are stored as plain text, not as accounts.
--  Somebody's bass player may not be on Jammy yet, and refusing to
--  name them until they sign up would make the card worse and the
--  app pushier.
-- ============================================================

create table if not exists jam_cards (
  id           uuid primary key default gen_random_uuid(),
  author       uuid not null references auth.users(id) on delete cascade,

  -- the picture behind it, and the colour that fades in under the words
  photo_path   text,
  tint         text not null default 'berry',

  -- the sound of the jam itself, and its waveform: 8 to 128 loudness
  -- values between 0 and 1, worked out on the phone that made the
  -- card, so nobody who views it has to download the whole recording
  -- to draw the bars
  audio_path   text,
  audio_mime   text,
  wave         real[],
  -- how long the recording itself runs, in seconds. Not length_s:
  -- that is how long they PLAYED, which for a two-hour session with
  -- a three-minute clip on the card is a different number. The story
  -- needs this one, because some recordings (a phone's own webm, for
  -- one) do not say how long they are until they have finished.
  clip_s       real check (clip_s is null or clip_s between 0 and 7200),

  -- the facts on the front
  title        text not null default 'Untitled jam',
  song_key     text,
  bpm          smallint check (bpm is null or bpm between 20 and 400),
  length_s     integer check (length_s is null or length_s between 0 and 86400),
  people       text[] not null default '{}',
  place        text,
  lat          double precision,
  lng          double precision,
  played_on    date,

  visibility   text not null default 'public'
               check (visibility in ('public','private')),
  created_at   timestamptz not null default now()
);

-- ------------------------------------------------------------
--  BRINGING THE FIRST DRAFT FORWARD
-- ------------------------------------------------------------
alter table jam_cards add column if not exists wave real[];
alter table jam_cards add column if not exists clip_s real;
alter table jam_cards drop constraint if exists jam_cards_clip_s_check;
alter table jam_cards add constraint jam_cards_clip_s_check
  check (clip_s is null or clip_s between 0 and 7200);

alter table jam_cards drop constraint if exists jam_cards_tint_check;
update jam_cards
   set tint = case when tint in ('tangerine','orange') then 'orange' else 'berry' end
 where tint is null or tint not in ('berry','orange');
alter table jam_cards alter column tint set default 'berry';
alter table jam_cards add constraint jam_cards_tint_check
  check (tint in ('berry','orange'));

alter table jam_cards drop constraint if exists jam_cards_wave_check;
alter table jam_cards add constraint jam_cards_wave_check
  check (wave is null or array_length(wave, 1) between 8 and 128);

-- How hard the old tint was pushed. There is no tint to push now.
alter table jam_cards drop column if exists tint_strength;

-- The rail asks for "the newest cards" on every feed load, so that
-- is the index to have. Author-scoped lookups ride the same one.
create index if not exists jam_cards_recent on jam_cards (created_at desc);
create index if not exists jam_cards_author on jam_cards (author, created_at desc);

alter table jam_cards enable row level security;

-- Read: a public card is readable by anyone signed in; a private one
-- only by the person who made it.
drop policy if exists jam_cards_read on jam_cards;
create policy jam_cards_read on jam_cards
  for select using (
    visibility = 'public' or author = auth.uid()
  );

-- Write: your own cards, and only your own. Author is pinned to the
-- caller so a card cannot be posted in somebody else's name.
drop policy if exists jam_cards_insert on jam_cards;
create policy jam_cards_insert on jam_cards
  for insert with check (author = auth.uid());

drop policy if exists jam_cards_update on jam_cards;
create policy jam_cards_update on jam_cards
  for update using (author = auth.uid()) with check (author = auth.uid());

drop policy if exists jam_cards_delete on jam_cards;
create policy jam_cards_delete on jam_cards
  for delete using (author = auth.uid());

-- ------------------------------------------------------------
--  THE RAIL
--
--  A definer function, because it joins profiles, and profiles has
--  a fixed column grant rather than a table-wide one (see
--  23_columns.sql). Definer means RLS is skipped, so the policy
--  above is re-implemented in the where clause by hand. Getting
--  this wrong would publish private cards, so it says so twice.
-- ------------------------------------------------------------
-- Dropped first: its columns changed, and Postgres will not replace
-- a function whose result has a different shape.
drop function if exists jam_cards_recent(int);

create function jam_cards_recent(lim int default 30)
returns table (
  id uuid, author uuid, display_name text, handle text, photo_path text,
  card_photo text, tint text, wave real[], clip_s real,
  audio_path text, audio_mime text, title text, song_key text, bpm smallint,
  length_s integer, people text[], place text, lat double precision,
  lng double precision, played_on date, visibility text, created_at timestamptz
)
language sql
security definer
set search_path = public
as $fn$
  select c.id, c.author, p.display_name, p.handle, p.photo_path,
         c.photo_path, c.tint, c.wave, c.clip_s,
         c.audio_path, c.audio_mime, c.title, c.song_key, c.bpm,
         c.length_s, c.people, c.place, c.lat, c.lng, c.played_on,
         c.visibility, c.created_at
    from jam_cards c
    join profiles p on p.id = c.author
   -- RE-IMPLEMENTING jam_cards_read BY HAND. Definer skips RLS.
   where (c.visibility = 'public' or c.author = auth.uid())
     and auth.uid() is not null
   order by c.created_at desc
   limit greatest(1, least(coalesce(lim, 30), 100));
$fn$;

revoke all on function jam_cards_recent(int) from public;
grant execute on function jam_cards_recent(int) to authenticated;

-- ------------------------------------------------------------
--  PROOF — run this and read the NOTICEs.
-- ------------------------------------------------------------
do $proof$
declare
  n int;
begin
  select count(*) into n from pg_policies
   where tablename = 'jam_cards';
  if n < 4 then
    raise exception 'jam_cards should have 4 policies, found %', n;
  end if;
  raise notice 'policies: % (read, insert, update, delete)', n;

  -- the definer must not be readable by anonymous callers
  select count(*) into n
    from information_schema.role_routine_grants
   where routine_name = 'jam_cards_recent' and grantee = 'anon';
  if n > 0 then
    raise exception 'jam_cards_recent is callable by anon — private cards would leak';
  end if;
  raise notice 'anon cannot call jam_cards_recent: correct';

  -- and the body must still carry its own visibility check
  if position('visibility = ''public''' in
       pg_get_functiondef('jam_cards_recent(int)'::regprocedure)) = 0 then
    raise exception 'jam_cards_recent lost its visibility check — it is SECURITY DEFINER, so RLS will not save you';
  end if;
  raise notice 'definer re-checks visibility by hand: correct';

  -- the two colours, and only those
  if exists (select 1 from jam_cards where tint not in ('berry','orange')) then
    raise exception 'a card still has an old tint';
  end if;
  raise notice 'tints: berry or orange only';

  if not exists (select 1 from information_schema.columns
                  where table_name = 'jam_cards' and column_name = 'wave') then
    raise exception 'jam_cards has no wave column';
  end if;
  raise notice 'waveform column: present';

  raise notice 'jam_cards installed.';
end
$proof$;

-- Tell the API about the new table and function straight away, so
-- the app can post a card the moment this finishes rather than
-- after the API's own cache catches up.
notify pgrst, 'reload schema';
