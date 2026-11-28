-- ============================================================
--  JAMMY — roster.test.sql
--  Getting into a band, and back out of it.
--
--  The question that started this: "why does it say Hasan is a
--  member of the band? is he?" He was — he got in through the old
--  rule that let anyone add themselves — and there was no way to
--  take him out, and no way for him to leave either.
--
--  Run as an ordinary signed-in user, never as the owner.
--    psql -d jammy -U app_user -f test/roster.test.sql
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

-- ------------------------------------------------------------
--  Stella runs a band. Hasan and Noor are in it. Priya is not.
-- ------------------------------------------------------------
do $$
declare s uuid; h uuid; n uuid; p uuid; b uuid; q uuid;
begin
  s := gen_random_uuid(); h := gen_random_uuid();
  n := gen_random_uuid(); p := gen_random_uuid();
  perform set_config('test.stella', s::text, false);
  perform set_config('test.hasan',  h::text, false);
  perform set_config('test.noor',   n::text, false);
  perform set_config('test.priya',  p::text, false);

  insert into auth.users (id) values (s),(h),(n),(p);

  perform pg_temp.be(s);
  insert into profiles (id, display_name, handle, city, instruments, genres, birth_date)
  values (s,'Stella','r_stella_'||substr(s::text,1,8),'Boston','{Guitar}','{Indie}','1999-04-02');
  perform pg_temp.be(h);
  insert into profiles (id, display_name, handle, city, instruments, genres, birth_date)
  values (h,'Hasan','r_hasan_'||substr(h::text,1,8),'Boston','{Bass}','{Indie}','1998-02-02');
  perform pg_temp.be(n);
  insert into profiles (id, display_name, handle, city, instruments, genres, birth_date)
  values (n,'Noor','r_noor_'||substr(n::text,1,8),'Boston','{Drums}','{Indie}','1997-03-03');
  perform pg_temp.be(p);
  insert into profiles (id, display_name, handle, city, instruments, genres, birth_date)
  values (p,'Priya','r_priya_'||substr(p::text,1,8),'Boston','{Keys}','{Jazz}','1996-04-04');

  perform pg_temp.be(s);
  b := create_band('The Fog Signals','Boston','{Indie}','','{Guitar}','Guitar');
  perform set_config('test.band', b::text, false);
  perform add_band_event(b,'practice', now() + interval '2 days',
                         'Stella''s place','14 Dane St','bring the DI box');

  -- Hasan and Noor ask, Stella says yes to both
  perform pg_temp.be(h); perform ask_to_join_band(b,'{Bass}','Bass',null);
  perform pg_temp.be(n); perform ask_to_join_band(b,'{Drums}','Drums',null);
  perform pg_temp.be(s);
  for q in select request_id from band_requests(b) loop
    perform answer_band_request(q, true);
  end loop;
end $$;

do $$
declare n int;
begin
  perform pg_temp.be(current_setting('test.stella')::uuid);
  select count(*) into n from band_roster(current_setting('test.band')::uuid);
  perform pg_temp.chk('three people are in the band', n = 3, n::text);
end $$;

-- ------------------------------------------------------------
--  1. "Is he really in it?" — the band can see how he got there
-- ------------------------------------------------------------
do $$
declare r record; n int;
begin
  perform pg_temp.be(current_setting('test.stella')::uuid);

  select * into r from band_roster_detail(current_setting('test.band')::uuid)
   where user_id = current_setting('test.hasan')::uuid;
  perform pg_temp.chk('the band can see when somebody joined', r.joined_at is not null);
  perform pg_temp.chk('and that he does not run the band', r.is_admin = false);
  perform pg_temp.chk('and that he can be removed', r.can_remove);

  select * into r from band_roster_detail(current_setting('test.band')::uuid)
   where is_me;
  perform pg_temp.chk('and that you cannot remove yourself', r.can_remove = false);

  -- a stranger gets nothing: joining dates are the band's business
  perform pg_temp.be(current_setting('test.priya')::uuid);
  select count(*) into n from band_roster_detail(current_setting('test.band')::uuid);
  perform pg_temp.chk('somebody outside the band sees no joining dates', n = 0, n::text);
end $$;

-- ------------------------------------------------------------
--  2. Only the band can remove somebody
-- ------------------------------------------------------------
do $$
declare refused boolean := false; n int;
begin
  perform pg_temp.be(current_setting('test.priya')::uuid);
  begin
    perform remove_band_member(current_setting('test.band')::uuid,
                               current_setting('test.hasan')::uuid);
  exception when others then refused := true;
  end;
  perform pg_temp.chk('a stranger cannot remove anyone', refused);

  -- a member who does not run the band cannot either
  refused := false;
  perform pg_temp.be(current_setting('test.noor')::uuid);
  begin
    perform remove_band_member(current_setting('test.band')::uuid,
                               current_setting('test.hasan')::uuid);
  exception when others then refused := true;
  end;
  perform pg_temp.chk('and nor can a member who does not run it', refused);

  perform pg_temp.be(current_setting('test.stella')::uuid);
  select count(*) into n from band_roster(current_setting('test.band')::uuid);
  perform pg_temp.chk('so nobody has left', n = 3, n::text);
end $$;

-- ------------------------------------------------------------
--  3. Removing somebody — THE ANSWER TO HER QUESTION
-- ------------------------------------------------------------
do $$
declare got boolean; n int; conv uuid;
begin
  perform pg_temp.be(current_setting('test.stella')::uuid);
  got := remove_band_member(current_setting('test.band')::uuid,
                            current_setting('test.hasan')::uuid);
  perform pg_temp.chk('whoever runs the band can remove somebody', got);

  select count(*) into n from band_roster(current_setting('test.band')::uuid);
  perform pg_temp.chk('and they are off the roster', n = 2, n::text);

  select c.id into conv from conversations c
   where c.kind = 'band' and c.band_id = current_setting('test.band')::uuid;
  select count(*) into n from conversation_members
   where conversation_id = conv and user_id = current_setting('test.hasan')::uuid;
  perform pg_temp.chk('and out of the band chat', n = 0, n::text);

  -- and the practice address goes with it
  perform pg_temp.be(current_setting('test.hasan')::uuid);
  select count(*) into n from band_schedule(current_setting('test.band')::uuid)
   where address is not null;
  perform pg_temp.chk('and can no longer read the practice address', n = 0, n::text);

  select count(*) into n from band_schedule(current_setting('test.band')::uuid);
  perform pg_temp.chk('or see the practice at all', n = 0, n || ' dates');

  select count(*) into n from my_bands();
  perform pg_temp.chk('and the band is gone from their list', n = 0, n::text);
end $$;

-- ------------------------------------------------------------
--  4. Removing twice is not an error, and asking again still works
-- ------------------------------------------------------------
do $$
declare got boolean; s text;
begin
  perform pg_temp.be(current_setting('test.stella')::uuid);
  got := remove_band_member(current_setting('test.band')::uuid,
                            current_setting('test.hasan')::uuid);
  perform pg_temp.chk('removing somebody already gone says so quietly', got = false);

  perform pg_temp.be(current_setting('test.hasan')::uuid);
  s := ask_to_join_band(current_setting('test.band')::uuid,'{Bass}','Bass',null);
  perform pg_temp.chk('and they may ask again afterwards', s = 'sent', s);
end $$;

-- ------------------------------------------------------------
--  5. A band is never emptied or left without an admin
-- ------------------------------------------------------------
do $$
declare refused boolean := false; n int; b2 uuid;
begin
  perform pg_temp.be(current_setting('test.stella')::uuid);
  b2 := create_band('A Band Of One','Boston','{Indie}','','{Guitar}','Guitar');

  begin
    perform remove_band_member(b2, current_setting('test.stella')::uuid);
  exception when others then refused := true;
  end;
  perform pg_temp.chk('you cannot remove yourself, you leave', refused);

  select count(*) into n from band_members where band_id = b2;
  perform pg_temp.chk('and the band still has somebody in it', n = 1, n::text);

  -- removing the only other person from the main band leaves one admin
  perform remove_band_member(current_setting('test.band')::uuid,
                             current_setting('test.noor')::uuid);
  select count(*) into n from band_members
   where band_id = current_setting('test.band')::uuid and is_admin;
  perform pg_temp.chk('a band always keeps somebody running it', n >= 1, n::text);
end $$;

-- ------------------------------------------------------------
--  6. LEAVING. The app's Leave button never told the database,
--     so a person who left stayed on the roster, in the chat,
--     and could still read the address.
-- ------------------------------------------------------------
do $$
declare got boolean; n int; conv uuid; b uuid; q uuid;
begin
  b := current_setting('test.band')::uuid;

  -- Noor comes back properly
  perform pg_temp.be(current_setting('test.noor')::uuid);
  perform ask_to_join_band(b,'{Drums}','Drums',null);
  perform pg_temp.be(current_setting('test.stella')::uuid);
  select request_id into q from band_requests(b)
   where user_id = current_setting('test.noor')::uuid;
  perform answer_band_request(q, true);

  select count(*) into n from band_roster(b);
  perform pg_temp.chk('Noor is back in the band', n = 2, n::text);

  -- and then leaves
  perform pg_temp.be(current_setting('test.noor')::uuid);
  got := leave_band(b);
  perform pg_temp.chk('leaving works', got);

  select count(*) into n from my_bands();
  perform pg_temp.chk('and the band leaves their list', n = 0, n::text);

  perform pg_temp.be(current_setting('test.stella')::uuid);
  select count(*) into n from band_roster(b);
  perform pg_temp.chk('and they are off the roster, which is the part that was broken',
                      n = 1, n::text);

  select c.id into conv from conversations c where c.kind='band' and c.band_id = b;
  select count(*) into n from conversation_members
   where conversation_id = conv and user_id = current_setting('test.noor')::uuid;
  perform pg_temp.chk('and out of the band chat', n = 0, n::text);

  perform pg_temp.be(current_setting('test.noor')::uuid);
  select count(*) into n from band_schedule(b) where address is not null;
  perform pg_temp.chk('and cannot read the practice address any more', n = 0, n::text);
end $$;

-- ------------------------------------------------------------
--  7. And the old door is still shut
-- ------------------------------------------------------------
do $$
declare got boolean; n int; failed boolean := false;
begin
  perform pg_temp.be(current_setting('test.priya')::uuid);

  got := join_band(current_setting('test.band')::uuid,'{Keys}','Keys');
  perform pg_temp.chk('join_band still only asks', got = false);

  begin
    insert into band_members (band_id, user_id, instruments)
    values (current_setting('test.band')::uuid, current_setting('test.priya')::uuid, '{Keys}');
  exception when others then failed := true;
  end;
  select count(*) into n from band_members
   where band_id = current_setting('test.band')::uuid
     and user_id = current_setting('test.priya')::uuid;
  perform pg_temp.chk('and nobody can still add themselves', failed and n = 0,
                      case when n > 0 then 'SHE IS IN THE BAND' else 'refused' end);
end $$;

-- ------------------------------------------------------------
--  BEING IN A BAND TAKES TWO YESES
--
--  Stella asked what stops random people claiming to be in her
--  sister's band. Nothing could get IN from outside — adding to a
--  roster has always needed to be in the band already.
--
--  The direction nobody had protected was the other one. The old
--  policy asked whether the person DOING the adding was a member.
--  It never asked the person being added. So any member could put
--  any account on their roster, and that band would appear on that
--  person's profile, under their name, without them being told.
--
--  Now a real account joins only by accepting an invitation.
--  Off-Jammy names still go straight on, because a name on a
--  roster is a note, not a claim about somebody's account.
-- ------------------------------------------------------------
do $$
declare
  ana uuid; bo uuid; cass uuid;
  bnd uuid; inv uuid; res text; n int;
begin
  ana := gen_random_uuid(); bo := gen_random_uuid(); cass := gen_random_uuid();
  insert into auth.users (id) values (ana),(bo),(cass);
  perform pg_temp.be(ana);
  insert into profiles (id, display_name, handle, city, instruments, birth_date)
  values (ana,'Ana','inv_ana_'||substr(ana::text,1,8),'Boston','{Bass}','1997-01-01');
  perform pg_temp.be(bo);
  insert into profiles (id, display_name, handle, city, instruments, birth_date)
  values (bo,'Bo','inv_bo_'||substr(bo::text,1,8),'Boston','{Drums}','1996-01-01');
  perform pg_temp.be(cass);
  insert into profiles (id, display_name, handle, city, instruments, birth_date)
  values (cass,'Cass','inv_cass_'||substr(cass::text,1,8),'Boston','{Keys}','1995-01-01');

  perform pg_temp.be(ana);
  bnd := create_band('The Flamingos','Boston','{Soul}','Loud.','{Bass}','Bass');

  --  THE HOLE THAT WAS OPEN: putting somebody on the roster directly
  begin
    insert into band_members (band_id, user_id, instruments, role_label)
    values (bnd, bo, '{Drums}', 'Drums');
    perform pg_temp.chk('a member cannot simply add somebody''s account', false,
      'THE INSERT WAS ALLOWED — anybody in a band can put any account on its roster');
  exception when others then
    perform pg_temp.chk('a member cannot simply add somebody''s account', true);
  end;

  --  a name with no account is still fine: it misrepresents nobody
  begin
    insert into band_members (band_id, display_name, instruments, role_label)
    values (bnd, 'Reggie (not on Jammy)', '{Horns}', 'Horns');
    perform pg_temp.chk('but an off-Jammy name can still be written down', true);
  exception when others then
    perform pg_temp.chk('but an off-Jammy name can still be written down', false, SQLERRM);
  end;

  --  inviting is for members only
  perform pg_temp.be(cass);
  begin
    res := invite_to_band(bnd, bo, '{Drums}', 'Drums', null);
    perform pg_temp.chk('an outsider cannot invite people to a band', false,
      'Cass is not in the band and was allowed to invite');
  exception when others then
    perform pg_temp.chk('an outsider cannot invite people to a band', true);
  end;

  --  Ana invites Bo
  perform pg_temp.be(ana);
  res := invite_to_band(bnd, bo, '{Drums}', 'Drums', 'come and play');
  perform pg_temp.chk('a member can invite somebody', res = 'sent', 'got: ' || res);

  --  Bo is NOT in the band yet
  select count(*) into n from band_members where band_id = bnd and user_id = bo;
  perform pg_temp.chk('an invitation alone does not put them in the band', n = 0,
    'an unanswered invitation must not appear on anybody''s profile');

  --  Bo sees it; Cass does not
  perform pg_temp.be(bo);
  select count(*) into n from my_band_invites() where band_id = bnd;
  perform pg_temp.chk('the person invited can see it', n = 1);
  perform pg_temp.be(cass);
  select count(*) into n from my_band_invites();
  perform pg_temp.chk('somebody else cannot', n = 0);

  --  Cass cannot answer an invitation addressed to Bo
  perform pg_temp.be(bo);
  select invite_id into inv from my_band_invites() where band_id = bnd;
  perform pg_temp.be(cass);
  begin
    perform answer_band_invite(inv, true);
    perform pg_temp.chk('nobody can accept an invitation for somebody else', false,
      'Cass accepted an invitation addressed to Bo');
  exception when others then
    perform pg_temp.chk('nobody can accept an invitation for somebody else', true);
  end;

  --  Bo declines, and stays out
  perform pg_temp.be(bo);
  perform answer_band_invite(inv, false);
  select count(*) into n from band_members where band_id = bnd and user_id = bo;
  perform pg_temp.chk('declining leaves them out of the band', n = 0);

  --  Ana invites again, Bo accepts, and now he is in
  perform pg_temp.be(ana);
  res := invite_to_band(bnd, bo, '{Drums}', 'Drums', null);
  perform pg_temp.be(bo);
  select invite_id into inv from my_band_invites() where band_id = bnd;
  perform pg_temp.chk('a declined invitation can be sent again', inv is not null);
  perform answer_band_invite(inv, true);
  select count(*) into n from band_members where band_id = bnd and user_id = bo;
  perform pg_temp.chk('accepting is what puts them in the band', n = 1);

  --  and now, being in it, he can speak for it
  begin
    insert into posts (author_id, body, band_id)
    values (bo, 'come to our gig', bnd);
    perform pg_temp.chk('and now he can post as the band', true);
  exception when others then
    perform pg_temp.chk('and now he can post as the band', false, SQLERRM);
  end;

  --  Cass still cannot
  perform pg_temp.be(cass);
  begin
    insert into posts (author_id, body, band_id)
    values (cass, 'the flamingos have split up', bnd);
    perform pg_temp.chk('somebody outside the band still cannot', false,
      'an outsider posted as The Flamingos');
  exception when others then
    perform pg_temp.chk('somebody outside the band still cannot', true);
  end;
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
    raise exception 'roster.test.sql failed';
  end if;
end $$;
