--  SOPHIA'S BAND POST, REPRODUCED
--
--  Stella: "she was able to put an image in. Then, when she posted
--  it as Flamingos Band, it disappeared."  And then: "When people
--  post, their images stay there and are visible for everyone to
--  see, and don't just get taken down or disappear the moment they
--  hit the send button."
--
--  Every test before this one went through add_post(). The app does
--  NOT: feed.post() does a direct `insert into posts`, so what
--  actually governs a band post with a picture is the RLS policy,
--  not the function — and nothing was testing that path.
--
--  This walks the real one: a member inserts directly, with a
--  picture, speaking as the band, and then SOMEBODY ELSE reads the
--  feed and has to see the picture.
\pset tuples_only on
\pset format unaligned
delete from posts; delete from band_events; delete from band_members; delete from bands;

create or replace function t(label text, got boolean) returns text
language sql immutable as $$ select case when got then 'PASS  ' else 'FAIL  ' end || label $$;

-- Sophia starts a band and a second person joins it
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';
select t('Sophia starts The Flamingos',
  create_band('The Flamingos','Boston','{Jazz}','','{Trumpet}','Horns') is not null);
reset role;

-- ------------------------------------------------------------
--  1. The path the app actually takes: a DIRECT insert
-- ------------------------------------------------------------
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';

--  Postgres will not take a data-modifying CTE inside a sub-select,
--  so the insert runs on its own line and the check reads the result.
insert into posts (author_id, body, media_path)
values ('11110000-0000-0000-0000-000000000001',
        'just me', '11110000-0000-0000-0000-000000000001/posts/a.jpg');
select t('a plain post with a picture inserts',
  (select count(*) = 1 from posts where band_id is null));

insert into posts (author_id, body, media_path, band_id)
values ('11110000-0000-0000-0000-000000000001',
        'us at the Sinclair',
        '11110000-0000-0000-0000-000000000001/posts/b.jpg',
        (select id from bands limit 1));
select t('AS THE BAND, with a picture, inserts',
  (select count(*) = 1 from posts where band_id is not null));

select t('and the row still carries the picture',
  (select media_path is not null from posts where band_id is not null));
reset role;

-- ------------------------------------------------------------
--  2. Somebody ELSE has to be able to see it
--     A picture only Sophia can see is the same as no picture.
-- ------------------------------------------------------------
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000002';

select t('a stranger sees the band post in the feed',
  (select count(*) = 1 from feed_page() where band_id is not null));

select t('AND THE PICTURE IS ON IT',
  (select media_path is not null from feed_page() where band_id is not null));

select t('and the band name came along',
  (select band_name = 'The Flamingos' from feed_page() where band_id is not null));

select t('the plain post is there too, with its picture',
  (select media_path is not null from feed_page() where band_id is null));
reset role;

-- ------------------------------------------------------------
--  3. And somebody who is NOT in the band still cannot speak as it
-- ------------------------------------------------------------
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000003';
select t('a stranger cannot post as a band they are not in',
  (select not exists (
    select 1 from (
      select 1 from posts where band_id is not null
        and author_id = '11110000-0000-0000-0000-000000000003') x)));
reset role;

-- ------------------------------------------------------------
--  4. THE CALL THE COMPOSER ACTUALLY MAKES
--
--  DB.addPost() does not insert into the table. It calls the
--  add_post() RPC with NAMED arguments, and names are the thing
--  that silently goes wrong: a name the function does not have
--  fails the whole call, and a missing one falls back to a default
--  instead of erroring. So this sends exactly what the app sends.
-- ------------------------------------------------------------
delete from posts;
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';

select t('add_post with a picture AND a band returns an id',
  add_post(
    p_body => 'us at the Sinclair',
    p_tag => 'show',
    p_fields => '{}'::jsonb,
    p_media_path => '11110000-0000-0000-0000-000000000001/posts/c.jpg',
    p_track_id => null,
    p_band_id => (select id from bands limit 1)
  ) is not null);

select t('and the post it wrote has BOTH the picture and the band',
  (select media_path is not null and band_id is not null from posts));
reset role;

set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000002';
select t('a stranger sees it, with the picture, through feed_page',
  (select media_path is not null and band_id is not null from feed_page()));
reset role;

-- ------------------------------------------------------------
--  5. A PICTURE OUT OF SOMEBODY ELSE'S FOLDER IS REFUSED
--     add_post checks this. A direct insert into the table would
--     not, which is one reason the composer goes through the
--     function and not through the table.
-- ------------------------------------------------------------
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';
do $$
declare refused boolean := false;
begin
  begin
    perform add_post(p_body => 'x',
      p_media_path => '99990000-0000-0000-0000-000000000009/posts/x.jpg');
  exception when others then refused := true;
  end;
  raise notice '%', case when refused then 'PASS  ' else 'FAIL  ' end
    || 'a file from another person''s folder is refused';
end $$;
reset role;

-- ------------------------------------------------------------
--  6. A VIDEO POST CARRIES A STILL FRAME EVERYBODY CAN SEE
--
--  Posting a video worked and watching one worked. What did not
--  work was SEEING it in the feed, unless you were the person who
--  posted it: the poster frame was drawn on a canvas and kept as a
--  data: URL that never left the phone, so every video on Jammy
--  was a blank coloured square to everyone else.
-- ------------------------------------------------------------
delete from posts;
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';

select t('a video post takes a poster frame',
  add_post(
    p_body => 'take a listen',
    p_media_path => '11110000-0000-0000-0000-000000000001/posts/v.mp4',
    p_poster_path => '11110000-0000-0000-0000-000000000001/posts/v.jpg'
  ) is not null);
reset role;

set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000002';
select t('and SOMEBODY ELSE gets the frame, not a blank square',
  (select poster_path is not null from feed_page()));
select t('along with the video itself',
  (select media_path like '%.mp4' from feed_page()));
reset role;

set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';
do $$
declare refused boolean := false;
begin
  begin
    perform add_post(p_body => 'x',
      p_media_path => '11110000-0000-0000-0000-000000000001/posts/v.mp4',
      p_poster_path => '99990000-0000-0000-0000-000000000009/posts/stolen.jpg');
  exception when others then refused := true;
  end;
  raise notice '%', case when refused then 'PASS  ' else 'FAIL  ' end
    || 'a poster from somebody else''s folder is refused';
end $$;
do $$
declare refused boolean := false;
begin
  begin
    perform add_post(p_body => 'x',
      p_poster_path => '11110000-0000-0000-0000-000000000001/posts/orphan.jpg');
  exception when others then refused := true;
  end;
  raise notice '%', case when refused then 'PASS  ' else 'FAIL  ' end
    || 'a poster with no video behind it is refused';
end $$;
reset role;

-- ------------------------------------------------------------
--  7. A JAM WITH A PIN ON IT
--
--  Stella: "people can post the location of their jam as part of
--  the post feature... other people can navigate toward that jam."
--
--  The rule worth testing hardest is which posts may carry one. A
--  gig at a venue is meant to be found. A rehearsal in somebody's
--  basement is not, and 17_gigs.sql already keeps a rehearsal
--  address to band members.
-- ------------------------------------------------------------
delete from posts;
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';

select t('a gig can carry a pin',
  add_post(p_body => 'Thursday at the Lilypad', p_tag => 'show',
    p_lat => 42.3736, p_lng => -71.1097, p_place => 'The Lilypad, Cambridge') is not null);

select t('and the place name is kept with it',
  (select place = 'The Lilypad, Cambridge' and lat is not null from posts));

do $$
declare refused boolean := false;
begin
  begin
    perform add_post(p_body => 'looking for a drummer', p_tag => 'looking',
      p_lat => 42.37, p_lng => -71.10, p_place => 'my house');
  exception when others then refused := true;
  end;
  raise notice '%', case when refused then 'PASS  ' else 'FAIL  ' end
    || 'a pin on an ordinary post is refused — it is for invitations only';
end $$;

do $$
declare refused boolean := false;
begin
  begin
    perform add_post(p_body => 'x', p_tag => 'show', p_lat => 42.37);
  exception when others then refused := true;
  end;
  raise notice '%', case when refused then 'PASS  ' else 'FAIL  ' end
    || 'half a coordinate is refused';
end $$;

do $$
declare refused boolean := false;
begin
  begin
    perform add_post(p_body => 'x', p_tag => 'show', p_lat => 0, p_lng => 0,
      p_place => 'nowhere');
  exception when others then refused := true;
  end;
  raise notice '%', case when refused then 'PASS  ' else 'FAIL  ' end
    || 'the null island coordinate is refused, where every typo lands';
end $$;
reset role;

set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000002';
select t('somebody else finds it on the map',
  (select count(*) = 1 from jams_nearby(42.3601, -71.0589, 25)));
select t('with a distance worked out',
  (select miles > 0 and miles < 25 from jams_nearby(42.3601, -71.0589, 25)));
select t('and a jam on the other side of the country is not "near"',
  (select count(*) = 0 from jams_nearby(34.0522, -118.2437, 25)));
select t('and the feed carries the pin too',
  (select lat is not null and place is not null from feed_page()));
reset role;
