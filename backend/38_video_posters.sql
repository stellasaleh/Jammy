-- ============================================================
--  38_video_posters.sql — A VIDEO POST THAT OTHER PEOPLE CAN SEE
--
--  Stella: "Videos that are sent over chat, or anything like that,
--  work well." And: "uploading videos to the feed, to the clips."
--
--  THE BUG
--
--  Posting a video worked. Watching one worked. What did not work
--  was SEEING it in the feed, and only if you were not the person
--  who posted it.
--
--  When a video is attached, the app draws its first frame onto a
--  canvas and keeps it as a data: URL for the preview. That poster
--  never left the phone. The card then does this:
--
--      const src = m.poster || (m.kind !== "video" ? m.url : null);
--
--  For a photo there is a URL to fall back on. For a VIDEO there is
--  deliberately none — you do not want an <img> pointed at an mp4 —
--  so for everybody except the person who attached it, src was null
--  and the card drew the generic coloured gradient instead.
--
--  So every video on Jammy looked like a blank swatch to everyone
--  else. It played if you tapped it. Nobody would tap it.
--
--  THE FIX, AND WHY IT IS A COLUMN AND NOT A TRICK
--
--  The frame already exists; it was simply never uploaded. Now it
--  is, and the path is kept alongside the video's.
--
--  The alternative was to point a <video preload="metadata"> at the
--  file and let the browser show its own first frame. That needs no
--  column and no second upload, and it would cost Stella her whole
--  month: every card in the feed would range-request real video
--  bytes to decode a frame. A poster is about 40 KB. On the free
--  plan's 5 GB of egress that is the difference between a feed
--  anybody can scroll and one that stops working halfway through
--  the month.
--
--  Nothing here is required. A post with no poster_path keeps
--  working exactly as it did, and every post made before today has
--  none.
-- ============================================================

begin;

alter table posts add column if not exists poster_path text;

comment on column posts.poster_path is
  'For a video post: the still frame shown in the feed. Lives in the '
  'same bucket and the same per-user folder as media_path. Null for '
  'photos, and for every video posted before migration 38.';

-- ------------------------------------------------------------
--  add_post() carries it
--
--  A SEVENTH argument, added at the END and defaulted, so every
--  existing call keeps working untouched — including the app's
--  own, which only names the arguments it has.
--
--  The six-argument version has to go, or Postgres keeps both and
--  PostgREST has to guess which one a call meant. 30_post_as_band
--  learned this the same way.
-- ------------------------------------------------------------
--  Same guard as 30, for the same reason: 41_jam_map.sql adds a
--  pin and makes this version the old one. Re-running this file
--  after that would drop the six-argument version it no longer
--  owns and stand a seven-argument one beside the ten.
do $guard$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'add_post'
                and p.pronargs > 7) then
    raise notice 'SKIPPING the add_post change — a newer one is already installed.';
    return;
  end if;

  execute 'drop function if exists add_post(text, text, jsonb, text, uuid, uuid)';

  execute $fn$
create or replace function add_post(
  p_body text default '',
  p_tag text default null,
  p_fields jsonb default '{}'::jsonb,
  p_media_path text default null,
  p_track_id uuid default null,
  p_band_id uuid default null,
  p_poster_path text default null
)
returns uuid
language plpgsql security definer set search_path = public, extensions as $body$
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

  -- you may only attach a file out of your own folder
  if p_media_path is not null
     and split_part(p_media_path, '/', 1) <> me::text then
    raise exception 'that file is not yours';
  end if;

  --  The poster is a file like any other and gets the same check.
  --  Without it somebody could point a post's thumbnail at any
  --  object in the bucket, which is a way to put a picture you do
  --  not own under your own name.
  if p_poster_path is not null
     and split_part(p_poster_path, '/', 1) <> me::text then
    raise exception 'that file is not yours';
  end if;

  --  A poster with no video behind it is meaningless, and would
  --  draw a still frame that plays nothing when tapped.
  if p_poster_path is not null and p_media_path is null then
    raise exception 'a poster frame needs a video to belong to';
  end if;

  if p_band_id is not null and not is_band_member(p_band_id) then
    raise exception 'You are not in that band any more, so you cannot post as it.';
  end if;

  insert into posts (author_id, body, tag, fields, media_path, track_id, band_id, poster_path)
  values (me, coalesce(btrim(p_body),''), nullif(btrim(coalesce(p_tag,'')),''),
          coalesce(p_fields,'{}'::jsonb), p_media_path, p_track_id, p_band_id, p_poster_path)
  returning id into id_out;

  return id_out;
end $body$;
  $fn$;

  execute 'revoke all on function add_post(text, text, jsonb, text, uuid, uuid, text) from public';
  execute 'grant execute on function add_post(text, text, jsonb, text, uuid, uuid, text) to authenticated';
end $guard$;

-- ------------------------------------------------------------
--  The feed carries it
--
--  Added at the END of the return type, like every column before
--  it, so anything that does not know about poster_path keeps
--  reading the same columns in the same places.
--
--  Drop and create inside the transaction: CREATE OR REPLACE
--  cannot change a return type, and a live database should never
--  have a moment with no feed in it.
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
  poster_path text
)
language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.author_id, p.body, p.tag, p.track_id, p.media_path,
         p.fields, p.created_at, p.like_count, p.comment_count,
         pr.display_name, pr.handle, pr.city, pr.photo_path,
         exists (select 1 from post_likes l
                  where l.post_id = p.id and l.user_id = (select auth.uid())),
         (p.author_id = (select auth.uid())),
         p.band_id, b.name, b.avatar_path,
         p.edited_at,
         p.poster_path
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

commit;

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare def text; n int;
begin
  select count(*) into n from information_schema.columns
   where table_name = 'posts' and column_name = 'poster_path';
  if n <> 1 then raise exception 'posts.poster_path was not added'; end if;

  --  exactly one add_post, or PostgREST has to guess
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'add_post';
  if n <> 1 then
    raise exception 'there are % versions of add_post() — there must be exactly one', n;
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'add_post';
  if def !~ 'p_poster_path' then
    raise exception 'add_post() does not take a poster frame';
  end if;
  --  the ownership check on the poster is the point of the two
  --  split_part lines; losing one is losing half the rule
  if (length(def) - length(replace(def, 'split_part', ''))) / length('split_part') < 2 then
    raise exception 'add_post() is not checking that the poster file belongs to you';
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'feed_page';
  if def !~ 'poster_path' then
    raise exception 'feed_page() does not return poster_path, so a video still has no thumbnail';
  end if;
  if def !~ 'edited_at' then
    raise exception 'feed_page() lost edited_at — migration 36 was undone';
  end if;

  raise notice 'OK — a video post carries a still frame everyone can see.';
end $$;
