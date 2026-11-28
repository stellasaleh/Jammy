-- ============================================================
--  28_band_voice.sql — a band can speak, and a band has a face
--
--  Two things Stella asked for, which turn out to be one idea:
--  a band is somebody on Jammy, not just a list of members.
--
--  POSTING AS A BAND
--
--  posts.author_id stays exactly as it is: the PERSON who typed
--  it. That is deliberate and it is the whole safety design.
--
--  If a band post were authored by the band, then a report, a
--  block or a ban would land on an abstraction that four people
--  share and nobody answers for. Blocking a band you had a bad
--  experience with would not hide the member who wrote the thing,
--  and banning the member would leave the post standing. Both are
--  worse than useless.
--
--  So band_id is a VOICE, not an author. The post is displayed
--  under the band's name and picture, and underneath it is still
--  one accountable person: blocks work, reports work, bans work,
--  and the existing blocked_between() check needs no change at
--  all because it was always checking the right column.
--
--  A BAND'S PICTURE
--
--  bands.avatar_path already existed and nothing ever wrote to
--  it. The app kept band photos in S.bandPhotos — in one browser's
--  local storage — which is the same bug profile pictures had:
--  the person who uploaded it saw it, nobody else ever did, and
--  it disappeared when they next opened the app somewhere else.
--
--  No new column for that one. It only ever needed using.
-- ============================================================

-- ------------------------------------------------------------
--  1. The column
-- ------------------------------------------------------------
alter table posts
  add column if not exists band_id uuid references bands on delete set null;

--  on delete set null, not cascade: if a band is deleted the posts
--  its members wrote are still theirs and still said what they said.
--  They simply go back to being posted by the person.

create index if not exists posts_band_idx on posts (band_id) where band_id is not null;

comment on column posts.band_id is
  'The band this post speaks as. author_id is still the person who wrote it, so blocks, reports and bans keep working.';

-- ------------------------------------------------------------
--  2. You may only speak for a band you are in
--
--  Checked on the server, because a client check is a suggestion.
--  is_band_member() already exists and is used by the policy that
--  lets members edit their band.
-- ------------------------------------------------------------
--  The real policy on posts is called "write own posts", from
--  02_security_and_functions.sql, and it is `for all` with
--  `check (author_id = auth.uid())`.
--
--  An earlier draft of this file added two NEW policies alongside
--  it instead of replacing it. Postgres ORs permissive policies
--  together, so the original would still have allowed an insert
--  with any band_id at all: anybody could have posted as anybody's
--  band, and the band-membership check here would have been pure
--  decoration. It has to be the SAME policy, replaced.
drop policy if exists "write own posts" on posts;
create policy "write own posts" on posts for all to authenticated
  using (author_id = (select auth.uid()))
  with check (
    author_id = (select auth.uid())
    and (band_id is null or is_band_member(band_id))
  );

-- ------------------------------------------------------------
--  3. The feed carries the band along
--
--  Columns are ADDED at the end. The app reads these by name, and
--  anything that does not know about them keeps working exactly
--  as it did.
--
--  A left join, because almost every post has no band.
-- ------------------------------------------------------------
--  Adding columns changes the return type, and CREATE OR REPLACE
--  cannot do that — it fails with "cannot change return type of
--  existing function". So: drop, then create, inside a transaction,
--  so a live database never has a moment with no feed in it.
begin;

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
  band_id uuid, band_name text, band_avatar text
)
language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.author_id, p.body, p.tag, p.track_id, p.media_path,
         p.fields, p.created_at, p.like_count, p.comment_count,
         pr.display_name, pr.handle, pr.city, pr.photo_path,
         exists (select 1 from post_likes l
                  where l.post_id = p.id and l.user_id = (select auth.uid())),
         (p.author_id = (select auth.uid())),
         p.band_id, b.name, b.avatar_path
  from posts p
  join profiles pr on pr.id = p.author_id
  left join bands b on b.id = p.band_id
  where (before is null
         or p.created_at < before
         or (p.created_at = before and before_id is not null and p.id < before_id))
    and not pr.is_banned
    --  unchanged, and the reason band_id had to be a voice rather
    --  than an author: this still checks the person
    and not blocked_between(p.author_id, (select auth.uid()))
  order by p.created_at desc, p.id desc
  limit least(greatest(page_size, 1), 50);
$$;

revoke all on function feed_page(timestamptz, int, uuid) from public;
grant execute on function feed_page(timestamptz, int, uuid) to authenticated;

commit;

-- ------------------------------------------------------------
--  4. Which bands may I speak for?
--
--  NOTHING HERE. my_bands() already exists, from 16_bands.sql, and
--  it already returns exactly what the picker needs.
--
--  An earlier draft of this file redefined it with four columns.
--  The real one returns twelve, and the whole bands screen reads
--  them. Postgres refuses to change a function's return type with
--  CREATE OR REPLACE, so this migration would have stopped here
--  with an error partway through — and had it succeeded, it would
--  have taken the bands screen down with it.
--
--  Left as a note rather than deleted, because the next person to
--  want a "my bands" helper should find out that one exists before
--  writing a second one.
-- ------------------------------------------------------------

-- ------------------------------------------------------------
--  5. Proof
--
--  Each of these fails loudly if the migration did not take, so
--  running this file is its own answer about whether it worked.
-- ------------------------------------------------------------
do $$
declare n int;
begin
  select count(*) into n from information_schema.columns
   where table_schema = 'public' and table_name = 'posts' and column_name = 'band_id';
  if n <> 1 then
    raise exception 'posts.band_id is missing';
  end if;

  select count(*) into n from information_schema.columns
   where table_schema = 'public' and table_name = 'bands' and column_name = 'avatar_path';
  if n <> 1 then
    raise exception 'bands.avatar_path is missing';
  end if;

  --  my_bands() is not ours to create, but the picker needs it, so
  --  check it is there rather than assuming
  select count(*) into n from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'my_bands';
  if n < 1 then
    raise exception 'my_bands() is missing — run 16_bands.sql first';
  end if;

  --  the feed must hand back the three new columns, by name
  select count(*) into n
    from unnest(array['band_id','band_name','band_avatar']) col
   where col in (
     select unnest(proargnames) from pg_proc p
       join pg_namespace ns on ns.oid = p.pronamespace
      where ns.nspname = 'public' and p.proname = 'feed_page'
   );
  if n <> 3 then
    raise exception 'feed_page() is not returning the band columns';
  end if;

  raise notice 'OK — bands can post, and bands have a picture.';
end $$;
