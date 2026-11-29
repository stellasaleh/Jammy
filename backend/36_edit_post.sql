-- ============================================================
--  36_edit_post.sql — editing a post, for real
--
--  Stella: "you should have the option to edit posts and it
--  immediately disappeared."
--
--  The option was there. The edit was not.
--
--  Tapping Edit reopened the composer with the post in it, and
--  pressing save ran this:
--
--      const i = S.posts.findIndex(p => p.id === editing.id);
--      if (i >= 0) S.posts[i] = ...
--      save(); renderFeed();
--
--  S.posts is the signed-out demo's array. A post from the server
--  lives in LIVEPOSTS and is not in it, so findIndex returned -1,
--  nothing was written, nothing was sent, and renderFeed() redrew
--  the feed from the server's copy — which still said what it said
--  before. The edit vanished the instant it was made. No error.
--
--  There was no edit_post() to call. There is now.
--
--  WHAT MAY CHANGE, AND WHAT MAY NOT
--
--  Changeable: the words, the fields, the track it points at.
--
--  Not changeable: the author, the band it speaks for, the picture,
--  and when it was posted. A post that could swap its own photo
--  after people had replied to it is a different post wearing the
--  same comments — and the same goes for who said it. Somebody who
--  wants a different picture can delete and post again, which
--  takes the replies with it, as it should.
--
--  Banned accounts cannot edit, the same as they cannot post.
--
--  AND IT SAYS SO
--
--  posts.edited_at. A post that has been changed after other people
--  have read it should admit that, and the feed carries the flag so
--  the app can show it.
-- ============================================================

-- ------------------------------------------------------------
--  1. When it was last changed
-- ------------------------------------------------------------
alter table posts add column if not exists edited_at timestamptz;

-- ------------------------------------------------------------
--  2. The edit itself
--
--  SECURITY DEFINER, so it carries its own author check. The RLS
--  policy on posts does not cover a definer function — that lesson
--  cost us add_post(), where a band check written as a policy did
--  nothing at all because the app never took the policy's path.
-- ------------------------------------------------------------
create or replace function edit_post(
  p_id     uuid,
  p_body   text,
  p_fields jsonb default '{}'::jsonb,
  p_track_id uuid default null
) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := (select auth.uid()); owner uuid;
begin
  if me is null then
    raise exception 'sign in to edit a post';
  end if;

  if exists (select 1 from profiles where id = me and is_banned) then
    raise exception 'this account cannot post';
  end if;

  select author_id into owner from posts where id = p_id;
  if owner is null then
    raise exception 'that post no longer exists';
  end if;
  --  the author check this function exists to make
  if owner <> me then
    raise exception 'you can only edit your own posts';
  end if;

  if p_body is null or char_length(btrim(p_body)) = 0 then
    raise exception 'a post needs some words';
  end if;
  if char_length(p_body) > 2000 then
    raise exception 'that post is too long';
  end if;

  --  author_id, band_id, media_path and created_at are deliberately
  --  absent. See the note at the top.
  update posts
     set body = p_body,
         fields = coalesce(p_fields, '{}'::jsonb),
         track_id = p_track_id,
         edited_at = now()
   where id = p_id;

  return true;
end $$;

revoke all on function edit_post(uuid, text, jsonb, uuid) from public;
grant execute on function edit_post(uuid, text, jsonb, uuid) to authenticated;

-- ------------------------------------------------------------
--  3. And the feed carries the flag
--
--  Adding a column changes the return type, which CREATE OR REPLACE
--  cannot do. Drop and create inside a transaction, so a live
--  database never has a moment with no feed in it — the same shape
--  28_band_voice.sql used.
--
--  edited_at goes at the END of the column list. The app reads
--  these by name and anything that does not know about it keeps
--  working exactly as it did.
-- ------------------------------------------------------------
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
  band_id uuid, band_name text, band_avatar text,
  edited_at timestamptz
)
language sql stable security definer set search_path = public, extensions as $$
  select p.id, p.author_id, p.body, p.tag, p.track_id, p.media_path,
         p.fields, p.created_at, p.like_count, p.comment_count,
         pr.display_name, pr.handle, pr.city, pr.photo_path,
         exists (select 1 from post_likes l
                  where l.post_id = p.id and l.user_id = (select auth.uid())),
         (p.author_id = (select auth.uid())),
         p.band_id, b.name, b.avatar_path,
         p.edited_at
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
   where table_name = 'posts' and column_name = 'edited_at';
  if n <> 1 then raise exception 'posts.edited_at was not added'; end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'edit_post';
  if def is null then raise exception 'edit_post() does not exist'; end if;

  --  the author check is the whole point of the function
  if def !~ 'owner <> me' then
    raise exception 'edit_post() is not checking that the post is yours';
  end if;
  --  and the things an edit must never touch
  if def ~ 'set[^;]*author_id' then
    raise exception 'edit_post() can change a post''s author';
  end if;
  if def ~ 'set[^;]*media_path' then
    raise exception 'edit_post() can swap a post''s picture out from under its replies';
  end if;
  if def ~ 'set[^;]*band_id' then
    raise exception 'edit_post() can change which band a post speaks for';
  end if;

  --  and the feed says when something was changed
  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'feed_page';
  if def !~ 'edited_at' then
    raise exception 'feed_page() does not return edited_at, so an edited post cannot say so';
  end if;

  raise notice 'OK — you can edit your own posts, and only your own.';
end $$;
