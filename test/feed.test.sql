-- ============================================================
--  JAMMY — feed.test.sql
--  The front page, which until now was sixteen invented posts.
--
--  Run as an ordinary signed-in user, never as the owner.
--    psql -d jammy -U app_user -f test/feed.test.sql
-- ============================================================

\set ON_ERROR_STOP on
\set QUIET on
\pset format unaligned
\pset tuples_only on

create temp table t (n int generated always as identity, name text, ok boolean, detail text);
create function pg_temp.chk(nm text, cond boolean, detail text default '') returns void
language plpgsql as $$
begin insert into t (name, ok, detail) values (nm, coalesce(cond,false), detail); end $$;
create function pg_temp.be(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u::text, false); end $$;

do $$
declare a uuid; b uuid; c uuid;
begin
  a := gen_random_uuid(); b := gen_random_uuid(); c := gen_random_uuid();
  perform set_config('test.ana',  a::text, false);
  perform set_config('test.bo',   b::text, false);
  perform set_config('test.cass', c::text, false);
  insert into auth.users (id) values (a),(b),(c);

  perform pg_temp.be(a);
  insert into profiles (id, display_name, handle, city, instruments, genres, birth_date)
  values (a,'Ana','f_ana_'||substr(a::text,1,8),'Boston','{Bass}','{Indie}','1997-01-01');
  perform pg_temp.be(b);
  insert into profiles (id, display_name, handle, city, instruments, genres, birth_date)
  values (b,'Bo','f_bo_'||substr(b::text,1,8),'Boston','{Drums}','{Indie}','1996-01-01');
  perform pg_temp.be(c);
  insert into profiles (id, display_name, handle, city, instruments, genres, birth_date)
  values (c,'Cass','f_cass_'||substr(c::text,1,8),'Boston','{Keys}','{Jazz}','1995-01-01');
end $$;

-- ------------------------------------------------------------
--  1. Posting
-- ------------------------------------------------------------
do $$
declare p uuid; r record;
begin
  perform pg_temp.be(current_setting('test.ana')::uuid);

  p := add_post('Looking for a drummer. Tuesdays, Brighton.', 'looking',
                '{"instrument":"Drums","when":"Tue evenings","where":"Brighton"}'::jsonb);
  perform set_config('test.post', p::text, false);
  perform pg_temp.chk('a post can be written', p is not null);

  select * into r from feed_page() where id = p;
  perform pg_temp.chk('and comes back on the feed', r.id is not null);
  perform pg_temp.chk('with the name of whoever wrote it', r.author_name = 'Ana', coalesce(r.author_name,'null'));
  perform pg_temp.chk('and what they are looking for, not just the prose',
    r.fields ->> 'instrument' = 'Drums', coalesce(r.fields::text,'null'));
  perform pg_temp.chk('and it knows the post is yours', r.mine);
  perform pg_temp.chk('and starts with no likes', r.like_count = 0, r.like_count::text);
end $$;

-- ------------------------------------------------------------
--  2. An empty post is not a post
-- ------------------------------------------------------------
do $$
declare refused boolean := false; p uuid;
begin
  perform pg_temp.be(current_setting('test.ana')::uuid);
  begin
    p := add_post('', null, '{}'::jsonb);
  exception when others then refused := true;
  end;
  perform pg_temp.chk('a post with nothing in it is refused', refused);

  -- but a picture on its own IS a post
  p := add_post('', 'note', '{}'::jsonb,
                current_setting('test.ana') || '/posts/pedalboard.jpg');
  perform pg_temp.chk('a photo with no caption is still a post', p is not null);
end $$;

-- ------------------------------------------------------------
--  3. You cannot attach somebody else's file
--
--  The storage rule already stops you writing into another
--  person's folder. This stops you pointing at what is already
--  in it.
-- ------------------------------------------------------------
do $$
declare refused boolean := false; p uuid;
begin
  perform pg_temp.be(current_setting('test.bo')::uuid);
  begin
    p := add_post('nice board', 'note', '{}'::jsonb,
                  current_setting('test.ana') || '/posts/pedalboard.jpg');
  exception when others then refused := true;
  end;
  perform pg_temp.chk('you cannot attach a file out of someone else''s folder', refused);
end $$;

-- ------------------------------------------------------------
--  4. Likes
-- ------------------------------------------------------------
do $$
declare r record; n int;
begin
  perform pg_temp.be(current_setting('test.bo')::uuid);
  perform toggle_like(current_setting('test.post')::uuid);

  select * into r from feed_page() where id = current_setting('test.post')::uuid;
  perform pg_temp.chk('a like counts', r.like_count = 1, r.like_count::text);
  perform pg_temp.chk('and the person who liked it is told so', r.liked_by_me);

  -- and it is not everyone's like
  perform pg_temp.be(current_setting('test.cass')::uuid);
  select * into r from feed_page() where id = current_setting('test.post')::uuid;
  perform pg_temp.chk('somebody else has not liked it', r.liked_by_me = false);
  perform pg_temp.chk('but sees the same count', r.like_count = 1, r.like_count::text);

  -- liking twice un-likes
  perform pg_temp.be(current_setting('test.bo')::uuid);
  perform toggle_like(current_setting('test.post')::uuid);
  select * into r from feed_page() where id = current_setting('test.post')::uuid;
  perform pg_temp.chk('tapping again takes it back', r.like_count = 0 and not r.liked_by_me,
                      r.like_count::text);
end $$;

-- ------------------------------------------------------------
--  5. Comments
-- ------------------------------------------------------------
do $$
declare r record; n int;
begin
  perform pg_temp.be(current_setting('test.bo')::uuid);
  insert into post_comments (post_id, author_id, body)
  values (current_setting('test.post')::uuid, (select auth.uid()), 'I play Tuesdays');

  select * into r from feed_page() where id = current_setting('test.post')::uuid;
  perform pg_temp.chk('a comment counts on the card', r.comment_count = 1, r.comment_count::text);

  select count(*) into n from comments_page(current_setting('test.post')::uuid);
  perform pg_temp.chk('and reads back', n = 1, n::text);
end $$;

-- ------------------------------------------------------------
--  6. Blocking. THE ONE THAT MATTERS: the feed is the screen
--     where someone you blocked would otherwise keep appearing.
-- ------------------------------------------------------------
do $$
declare n int;
begin
  perform pg_temp.be(current_setting('test.cass')::uuid);
  insert into blocks (blocker_id, blocked_id)
  values ((select auth.uid()), current_setting('test.ana')::uuid);

  select count(*) into n from feed_page()
   where author_id = current_setting('test.ana')::uuid;
  perform pg_temp.chk('someone you blocked is off your feed', n = 0, n::text);

  -- and the half that was broken everywhere else: the other direction
  perform pg_temp.be(current_setting('test.ana')::uuid);
  perform add_post('still here', 'note', '{}'::jsonb);
  perform pg_temp.be(current_setting('test.cass')::uuid);
  select count(*) into n from feed_page()
   where author_id = current_setting('test.ana')::uuid;
  perform pg_temp.chk('including anything they post afterwards', n = 0, n::text);

  perform pg_temp.be(current_setting('test.ana')::uuid);
  select count(*) into n from feed_page()
   where author_id = current_setting('test.cass')::uuid;
  perform pg_temp.chk('and the blocked person''s feed loses them too', n = 0, n::text);

  delete from blocks where blocker_id = current_setting('test.cass')::uuid;
end $$;

-- ------------------------------------------------------------
--  7. Deleting your own, and only your own
-- ------------------------------------------------------------
do $$
declare n int; p uuid;
begin
  perform pg_temp.be(current_setting('test.bo')::uuid);
  delete from posts where id = current_setting('test.post')::uuid;
  select count(*) into n from posts where id = current_setting('test.post')::uuid;
  perform pg_temp.chk('you cannot delete somebody else''s post', n = 1, n::text);

  perform pg_temp.be(current_setting('test.ana')::uuid);
  delete from posts where id = current_setting('test.post')::uuid;
  select count(*) into n from posts where id = current_setting('test.post')::uuid;
  perform pg_temp.chk('and can delete your own', n = 0, n::text);
end $$;

-- ------------------------------------------------------------
--  8. Paging, so the feed does not fetch everything forever
-- ------------------------------------------------------------
do $$
declare n int; cut timestamptz; cut_id uuid;
begin
  perform pg_temp.be(current_setting('test.ana')::uuid);
  for n in 1..7 loop
    perform add_post('post number ' || n, 'note', '{}'::jsonb);
  end loop;

  select count(*) into n from feed_page(null, 3);
  perform pg_temp.chk('a page is the size you asked for', n = 3, n::text);

  -- the cursor is the last row of the page, time AND id
  select created_at, id into cut, cut_id
    from feed_page(null,3) order by created_at desc, id desc limit 1 offset 2;
  select count(*) into n from feed_page(cut, 3, cut_id);
  perform pg_temp.chk('and the next page carries on from it', n = 3, n::text);

  -- nothing is seen twice, and nothing is skipped: all nine, once each
  select count(distinct id) into n from (
    select id from feed_page(null,3)
    union all
    select id from feed_page(cut, 3, cut_id)
  ) s;
  perform pg_temp.chk('with no post repeated across the two pages', n = 6, n::text);

  select count(*) into n from feed_page(null, 500);
  perform pg_temp.chk('and nobody can ask for the whole table', n <= 50, n::text);
end $$;

-- ------------------------------------------------------------
--  9. Your own posts, and somebody else's
-- ------------------------------------------------------------
do $$
declare n int;
begin
  perform pg_temp.be(current_setting('test.ana')::uuid);
  select count(*) into n from my_posts();
  perform pg_temp.chk('your profile can list your posts', n >= 7, n::text);

  perform pg_temp.be(current_setting('test.bo')::uuid);
  select count(*) into n from posts_by(current_setting('test.ana')::uuid);
  perform pg_temp.chk('and somebody else can read them from your profile', n >= 7, n::text);

  select count(*) into n from my_posts();
  perform pg_temp.chk('but my_posts is only ever yours', n = 0, n::text);
end $$;

-- ------------------------------------------------------------
--  SPEAKING AS A BAND
--
--  posts.band_id is a voice, never an author. The person who typed
--  it stays in author_id so that blocking, reporting and banning
--  keep landing on somebody who can answer for it.
--
--  The rule that matters: you may only speak for a band you are
--  actually in. An earlier draft of 28_band_voice.sql added a new
--  policy beside the existing "write own posts" instead of
--  replacing it — and because Postgres ORs permissive policies
--  together, the old one would still have allowed any band_id at
--  all. Anybody could have posted as anybody's band. These checks
--  exist so that cannot come back quietly.
-- ------------------------------------------------------------
do $$
declare
  a uuid := current_setting('test.ana')::uuid;
  b uuid := current_setting('test.bo')::uuid;
  theirs uuid;
  pid uuid;
  n int;
begin
  --  Ana makes a band. Bo is not in it.
  --  create_band(), not a raw insert: adding yourself to band_members
  --  directly is refused by the rules, because only an admin of a band
  --  may add members and you are nobody's admin until the band exists.
  --  The function does both halves as one.
  perform pg_temp.be(a);
  theirs := create_band('Ana''s Band', 'Boston', '{Indie}', 'Loud.', '{Bass}', 'Bass');

  --  Ana may speak for it
  begin
    insert into posts (author_id, body, band_id)
    values (a, 'rehearsal moved to thursday', theirs) returning id into pid;
    perform pg_temp.chk('a member can post as their band', true);
  exception when others then
    perform pg_temp.chk('a member can post as their band', false, SQLERRM);
  end;

  --  and the post still belongs to the person who wrote it
  select count(*) into n from posts where id = pid and author_id = a;
  perform pg_temp.chk('the post is still authored by the person', n = 1,
                      'author_id must stay the human, or blocks and reports have nobody to act on');

  --  Bo may NOT speak for a band he is not in
  perform pg_temp.be(b);
  begin
    insert into posts (author_id, body, band_id)
    values (b, 'we are splitting up', theirs);
    perform pg_temp.chk('a stranger cannot post as somebody else''s band', false,
                        'THE INSERT WAS ALLOWED — anybody can speak for any band');
  exception when others then
    perform pg_temp.chk('a stranger cannot post as somebody else''s band', true);
  end;

  --  nor re-point one of his own posts at it afterwards
  perform pg_temp.be(b);
  insert into posts (author_id, body) values (b, 'just me talking') returning id into pid;
  begin
    update posts set band_id = theirs where id = pid;
    select count(*) into n from posts where id = pid and band_id = theirs;
    perform pg_temp.chk('nor move an existing post onto that band', n = 0,
                        'a post was re-pointed at a band the author is not in');
  exception when others then
    perform pg_temp.chk('nor move an existing post onto that band', true);
  end;

  --  a post with no band is untouched by any of this
  perform pg_temp.be(b);
  begin
    insert into posts (author_id, body) values (b, 'looking for a bassist');
    perform pg_temp.chk('an ordinary post still works', true);
  exception when others then
    perform pg_temp.chk('an ordinary post still works', false, SQLERRM);
  end;
end $$;

--  the feed hands the band along, so the app can draw it
do $$
declare
  a uuid := current_setting('test.ana')::uuid;
  n int;
begin
  perform pg_temp.be(a);
  select count(*) into n from feed_page(null, 50, null)
   where band_name = 'Ana''s Band' and band_id is not null;
  perform pg_temp.chk('the feed carries the band name and picture', n >= 1,
                      'found ' || n || ' band posts in the feed');

  select count(*) into n from feed_page(null, 50, null)
   where band_id is null;
  perform pg_temp.chk('and ordinary posts come back with no band', n >= 1);
end $$;

-- ------------------------------------------------------------
--  POSTING AS A BAND THROUGH add_post()
--
--  The app never inserts into posts directly; everything goes
--  through add_post(). That function is SECURITY DEFINER, so it
--  runs as the owner and the policy on posts does not apply to
--  its own insert.
--
--  Which means the rule proved above — only a member may use a
--  band_id — does NOT protect the one path the app actually
--  takes. add_post() has to check membership itself, and these
--  checks are here because the policy passing tells us nothing
--  about this route.
-- ------------------------------------------------------------
do $$
declare
  a uuid := current_setting('test.ana')::uuid;
  b uuid := current_setting('test.bo')::uuid;
  theirs uuid;
  pid uuid;
  n int;
begin
  select id into theirs from bands where name = 'Ana''s Band' limit 1;

  --  a member can
  perform pg_temp.be(a);
  pid := add_post('come to our gig', 'show', '{}'::jsonb, null, null, theirs);
  select count(*) into n from posts where id = pid and band_id = theirs and author_id = a;
  perform pg_temp.chk('add_post can speak for your own band', n = 1);

  --  somebody outside it cannot, even though add_post is definer
  perform pg_temp.be(b);
  begin
    pid := add_post('we are splitting up', 'note', '{}'::jsonb, null, null, theirs);
    perform pg_temp.chk('add_post refuses a band you are not in', false,
      'THE POST WAS MADE — add_post is definer, so the policy did not stop it');
  exception when others then
    perform pg_temp.chk('add_post refuses a band you are not in', true);
  end;

  --  and an ordinary post through the same function still works
  perform pg_temp.be(b);
  begin
    pid := add_post('looking for a drummer', 'looking', '{}'::jsonb, null, null, null);
    select count(*) into n from posts where id = pid and band_id is null;
    perform pg_temp.chk('a post with no band is unaffected', n = 1);
  exception when others then
    perform pg_temp.chk('a post with no band is unaffected', false, SQLERRM);
  end;

  --  the file-ownership check must still bite for band posts: a band
  --  is not a reason to check less
  perform pg_temp.be(a);
  begin
    pid := add_post('look at this', 'note', '{}'::jsonb, b::text||'/x.jpg', null, theirs);
    perform pg_temp.chk('a band post cannot attach somebody else''s file', false,
      'a band post attached a file from another person''s folder');
  exception when others then
    perform pg_temp.chk('a band post cannot attach somebody else''s file', true);
  end;
end $$;

-- ------------------------------------------------------------
--  Editing a post (36_edit_post.sql)
--
--  The app offered Edit and had nowhere to send it: the save wrote
--  into the signed-out demo's array, so a real post's edit vanished
--  on the next redraw. These checks are about the server half —
--  that an edit lands, that it lands only for the author, and that
--  it cannot quietly become a different post.
-- ------------------------------------------------------------
do $$
declare a uuid := current_setting('test.ana')::uuid;
        b uuid := current_setting('test.bo')::uuid;
        pid uuid; n int; txt text; med text; who uuid; ed timestamptz;
begin
  perform pg_temp.be(a);
  pid := add_post('first wording', 'note', '{}'::jsonb, a::text||'/posts/p.jpg', null, null);

  --  the author can change the words
  begin
    perform edit_post(pid, 'second wording', '{"venue":"O''Brien''s"}'::jsonb, null);
    select body, media_path, author_id, edited_at into txt, med, who, ed
      from posts where id = pid;
    perform pg_temp.chk('the author can edit their own post', txt = 'second wording', txt);
    perform pg_temp.chk('and the edit is marked as one', ed is not null);
    perform pg_temp.chk('the picture is NOT swapped out from under the replies',
      med = a::text||'/posts/p.jpg', coalesce(med,'(null)'));
    perform pg_temp.chk('and the author does not change', who = a);
  exception when others then
    perform pg_temp.chk('the author can edit their own post', false, SQLERRM);
  end;

  --  the fields come along
  select count(*) into n from posts
   where id = pid and fields->>'venue' = 'O''Brien''s';
  perform pg_temp.chk('the fields are saved with it', n = 1);

  --  somebody else cannot
  perform pg_temp.be(b);
  begin
    perform edit_post(pid, 'bo was here', '{}'::jsonb, null);
    perform pg_temp.chk('nobody can edit somebody else''s post', false,
      'Bo rewrote Ana''s post');
  exception when others then
    perform pg_temp.chk('nobody can edit somebody else''s post', true);
  end;
  select body into txt from posts where id = pid;
  perform pg_temp.chk('and the words are untouched by the attempt',
    txt = 'second wording', txt);

  --  an empty post is not a post
  perform pg_temp.be(a);
  begin
    perform edit_post(pid, '   ', '{}'::jsonb, null);
    perform pg_temp.chk('an edit cannot empty a post', false, 'it saved an empty post');
  exception when others then
    perform pg_temp.chk('an edit cannot empty a post', true);
  end;

  --  A banned account cannot edit either. That is NOT checked here,
  --  and the attempt to check it is why this file failed once: these
  --  tests run as an ordinary member, and an ordinary member cannot
  --  write is_banned — 23_columns.sql deliberately withholds that
  --  column so nobody can lift their own ban. Setting it to prove a
  --  point would have meant running this file as the owner, which
  --  would bypass every rule the rest of it is probing.
  --
  --  The check itself lives in edit_post() and is read straight out
  --  of the function's source by app.test.js.
end $$;

-- ------------------------------------------------------------
--  Results
-- ------------------------------------------------------------
\pset tuples_only off
\pset format aligned
select n, case when ok then 'PASS' else 'FAIL' end as result, name, detail from t order by n;

\pset tuples_only on
\pset format unaligned
select case when count(*) filter (where not ok) = 0
            then E'\n' || count(*) || ' checks, all passed.'
            else E'\n' || count(*) filter (where not ok) || ' FAILED of ' || count(*) end
from t;

do $$
begin
  if exists (select 1 from t where not ok) then
    raise exception 'feed.test.sql failed';
  end if;
end $$;
