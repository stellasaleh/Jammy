-- ============================================================
--  29_band_invites.sql — being in a band takes two yeses
--
--  Stella asked the right question: "what's to stop random people
--  from saying that they are in her band?"
--
--  Nothing could, from outside: adding somebody to a roster has
--  always required already being in that band, and asking to join
--  files a request an existing member has to approve. That half
--  was solid.
--
--  The half nobody had looked at is the other direction. The
--  roster policy is:
--
--      with check (is_band_member(band_id))
--
--  — it asks whether the PERSON DOING THE ADDING is in the band.
--  It never asks the person being added. So any member could put
--  any Jammy account on their roster, and that band would appear
--  on that person's profile, under their name, without them ever
--  being told. Somebody could have been made a member of a band
--  they had never played in, or heard of.
--
--  That is the same kind of wrong as a stranger posting as your
--  band, just pointed the other way, and it is worse in one
--  respect: it puts words in a real person's mouth on their own
--  profile.
--
--  So from here, joining a band needs both sides to agree:
--
--      the person asks   -> a member approves   (already existed)
--      a member invites  -> the person accepts  (this file)
--
--  and the roster itself can no longer be written directly by
--  anybody, in either direction. Both routes go through a
--  definer function that checks the consent actually happened.
--
--  WHAT IS NOT CHANGED
--
--  Off-Jammy members — the ones with a display_name and no
--  user_id — stay exactly as they are. They are a note on the
--  roster, not an account: nobody's profile changes, so there is
--  nobody to ask. A band that is three friends and one person who
--  is not on the app should not be blocked from writing that down.
-- ============================================================

-- ------------------------------------------------------------
--  1. Invitations
-- ------------------------------------------------------------
create table if not exists band_invites (
  id           uuid primary key default gen_random_uuid(),
  band_id      uuid not null references bands on delete cascade,
  user_id      uuid not null references profiles on delete cascade,
  invited_by   uuid references profiles on delete set null,
  instruments  text[] not null default '{}',
  role_label   text,
  note         text,
  status       text not null default 'pending'
               check (status in ('pending','accepted','declined')),
  created_at   timestamptz not null default now(),
  answered_at  timestamptz
);

--  one live invitation per person per band
create unique index if not exists band_invites_pending_idx
  on band_invites (band_id, user_id) where status = 'pending';

create index if not exists band_invites_for_me_idx
  on band_invites (user_id) where status = 'pending';

alter table band_invites enable row level security;

--  You can see an invitation addressed to you, and members can see
--  the ones their band has sent. Nobody else, so an invitation is
--  not a way to find out who a band has been talking to.
drop policy if exists "see my invites" on band_invites;
create policy "see my invites" on band_invites for select to authenticated
  using (user_id = (select auth.uid()) or is_band_member(band_id));

--  Writing goes through the functions below, never directly.
revoke all on band_invites from authenticated;
grant select on band_invites to authenticated;

-- ------------------------------------------------------------
--  2. The roster becomes read-only to ordinary writes
--
--  This is the actual fix. Until now "roster: the band adds
--  people" let a member insert any row they liked, including one
--  naming somebody who had never agreed to anything.
--
--  Adding an off-Jammy name is still allowed, because that is a
--  note rather than a claim about an account. Adding a real
--  account is not: that goes through accept_band_invite(), which
--  is a definer function and checks the invitation.
-- ------------------------------------------------------------
drop policy if exists "roster: the band adds people" on band_members;
create policy "roster: the band adds people" on band_members for insert to authenticated
  with check (
    is_band_member(band_id)
    --  a name on the roster, not an account: nobody is misrepresented
    and user_id is null
  );

--  Editing somebody's listed instruments is still a band matter,
--  but their identity is not: user_id cannot be changed into
--  somebody else's by an update either.
drop policy if exists "roster: the band edits people" on band_members;
create policy "roster: the band edits people" on band_members for update to authenticated
  using (is_band_member(band_id))
  with check (is_band_member(band_id) and user_id is null);

--  unchanged: the band can remove people, and you can always leave
drop policy if exists "roster: the band removes, or you leave" on band_members;
create policy "roster: the band removes, or you leave" on band_members for delete to authenticated
  using (is_band_member(band_id) or user_id = (select auth.uid()));

-- ------------------------------------------------------------
--  3. Inviting somebody
-- ------------------------------------------------------------
create or replace function invite_to_band(
  b uuid,
  who uuid,
  p_instruments text[] default '{}',
  p_role text default null,
  p_note text default null
)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not signed in'; end if;
  if not is_band_member(b) then
    raise exception 'only somebody in the band can invite people to it';
  end if;
  if not exists (select 1 from profiles where id = who and not is_banned) then
    raise exception 'no such person';
  end if;

  --  An invitation is a message. Somebody who has blocked you, or
  --  whom you have blocked, must not receive one.
  if blocked_between(who, me) then
    raise exception 'no such person';
  end if;

  if exists (select 1 from band_members where band_id = b and user_id = who) then
    return 'member';
  end if;

  if exists (select 1 from band_invites
              where band_id = b and user_id = who and status = 'pending') then
    return 'pending';
  end if;

  --  Somebody who has already asked to join does not need inviting:
  --  approving their request is the same act, and doing both would
  --  leave a stale request behind.
  if exists (select 1 from band_join_requests
              where band_id = b and user_id = who and status = 'pending') then
    return 'already asked';
  end if;

  insert into band_invites (band_id, user_id, invited_by, instruments, role_label, note)
  values (b, who, me, coalesce(p_instruments,'{}'), p_role,
          nullif(btrim(coalesce(p_note,'')), ''));
  return 'sent';
end $$;

-- ------------------------------------------------------------
--  4. The invitations waiting for me
-- ------------------------------------------------------------
create or replace function my_band_invites()
returns table (
  invite_id uuid, band_id uuid, band_name text, band_avatar text, band_city text,
  invited_by uuid, inviter_name text,
  instruments text[], role_label text, note text, created_at timestamptz
)
language sql stable security definer set search_path = public, extensions as $$
  select i.id, b.id, b.name, b.avatar_path, b.city,
         i.invited_by, p.display_name,
         i.instruments, i.role_label, i.note, i.created_at
    from band_invites i
    join bands b on b.id = i.band_id
    left join profiles p on p.id = i.invited_by
   where i.user_id = (select auth.uid())
     and i.status = 'pending'
   order by i.created_at desc;
$$;

create or replace function my_band_invite_count()
returns int
language sql stable security definer set search_path = public, extensions as $$
  select count(*)::int from band_invites
   where user_id = (select auth.uid()) and status = 'pending';
$$;

-- ------------------------------------------------------------
--  5. Accepting, which is the only way an account joins a band
-- ------------------------------------------------------------
create or replace function answer_band_invite(inv uuid, yes boolean)
returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  me  uuid := (select auth.uid());
  rec band_invites%rowtype;
begin
  if me is null then raise exception 'not signed in'; end if;

  select * into rec from band_invites where id = inv;
  if rec.id is null then raise exception 'no such invitation'; end if;

  --  only the person invited may answer it. Not the band, not an
  --  admin, not whoever sent it.
  if rec.user_id <> me then raise exception 'that invitation is not yours'; end if;
  if rec.status <> 'pending' then return rec.status = 'accepted'; end if;

  if not yes then
    update band_invites set status = 'declined', answered_at = now() where id = inv;
    return false;
  end if;

  update band_invites set status = 'accepted', answered_at = now() where id = inv;

  if not exists (select 1 from band_members where band_id = rec.band_id and user_id = me) then
    insert into band_members (band_id, user_id, instruments, role_label, is_admin)
    values (rec.band_id, me, coalesce(rec.instruments,'{}'), rec.role_label, false);
  end if;

  --  anything they had asked for themselves is now moot
  --  decided_at/decided_by, not answered_at: that is this table's
  --  own naming, and the column list is not ours to guess at
  update band_join_requests
     set status = 'approved', decided_at = now(), decided_by = me
   where band_id = rec.band_id and user_id = me and status = 'pending';

  perform band_conversation(rec.band_id);
  return true;
end $$;

--  A band can take back an invitation it has not had an answer to.
create or replace function withdraw_band_invite(inv uuid)
returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare rec band_invites%rowtype;
begin
  select * into rec from band_invites where id = inv;
  if rec.id is null then return false; end if;
  if not is_band_member(rec.band_id) then
    raise exception 'only somebody in the band can withdraw its invitations';
  end if;
  delete from band_invites where id = inv and status = 'pending';
  return true;
end $$;

revoke all on function invite_to_band(uuid, uuid, text[], text, text) from public;
revoke all on function my_band_invites() from public;
revoke all on function my_band_invite_count() from public;
revoke all on function answer_band_invite(uuid, boolean) from public;
revoke all on function withdraw_band_invite(uuid) from public;

grant execute on function invite_to_band(uuid, uuid, text[], text, text) to authenticated;
grant execute on function my_band_invites() to authenticated;
grant execute on function my_band_invite_count() to authenticated;
grant execute on function answer_band_invite(uuid, boolean) to authenticated;
grant execute on function withdraw_band_invite(uuid) to authenticated;

comment on table band_invites is
  'A band asking somebody to join. Accepting it is the only way an account gets onto a roster.';

-- ------------------------------------------------------------
--  5b. A band chat must not choke on somebody who is not on Jammy
--
--  Found by the test for the rule above, and nothing to do with
--  invitations: band_conversation() put EVERY roster row into the
--  chat, including the ones that are just a name —
--
--      select conv, bm.user_id from band_members bm ...
--
--  — and conversation_members.user_id is not null. So the moment a
--  band wrote down a member who is not on Jammy, opening its chat
--  threw, and anything that opens the chat as a side effect (like
--  somebody joining) threw with it.
--
--  A name on a roster has no account and so cannot be in a
--  conversation. Skip those rows.
-- ------------------------------------------------------------
create or replace function band_conversation(band uuid)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  me   uuid := (select auth.uid());
  conv uuid;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not is_band_member(band) then
    raise exception 'you are not in this band';
  end if;

  select id into conv from conversations
  where kind = 'band' and band_id = band limit 1;

  if conv is null then
    insert into conversations (kind, band_id) values ('band', band) returning id into conv;
  end if;

  insert into conversation_members (conversation_id, user_id)
  select conv, bm.user_id from band_members bm
   where bm.band_id = band
     and bm.user_id is not null      --  <- the fix
  on conflict do nothing;

  return conv;
end $$;

-- ------------------------------------------------------------
--  6. Proof
-- ------------------------------------------------------------
do $$
declare n int;
begin
  select count(*) into n from information_schema.tables
   where table_schema = 'public' and table_name = 'band_invites';
  if n <> 1 then raise exception 'band_invites was not created'; end if;

  --  the roster policy must now refuse a named account
  select count(*) into n from pg_policies
   where schemaname = 'public' and tablename = 'band_members'
     and policyname = 'roster: the band adds people'
     and with_check like '%user_id IS NULL%';
  if n <> 1 then
    raise exception 'the roster can still be written with somebody elses account';
  end if;

  select count(*) into n from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public'
     and p.proname in ('invite_to_band','answer_band_invite','my_band_invites',
                       'my_band_invite_count','withdraw_band_invite');
  if n < 5 then raise exception 'the invitation functions are not all there'; end if;

  --  the band chat must skip roster names that have no account
  select count(*) into n from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'band_conversation'
     and pg_get_functiondef(p.oid) like '%user_id is not null%';
  if n <> 1 then
    raise exception 'band_conversation() still puts off-Jammy roster names into the chat';
  end if;

  raise notice 'OK — a band and a person both have to agree.';
end $$;
