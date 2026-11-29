-- ============================================================
--  35_ghost_band_chats.sql — the band called "Band"
--
--  Stella: "sophia has a band called band in her messages but only
--  1 band called the flamingos in her profile. how does she get rid
--  of this mystery band"
--
--  There is no band. There is a CONVERSATION whose band is gone.
--
--      conversations (
--        kind    text check (kind in ('dm','band')),
--        band_id uuid,              <-- no foreign key. none.
--        ...
--
--  band_id pointed at bands and nothing enforced it. So when a band
--  row went away, its conversation stayed — with every member still
--  in conversation_members, every message still in messages, and
--  nothing anywhere to say what it was. my_conversations() left
--  joins bands, got null for the name, and the app printed its
--  fallback:
--
--      ${esc(r.band_name||"Band")}
--
--  A band called "Band". Sitting in her messages, impossible to
--  leave, because "Leave this band" lives on the band's page and
--  there is no band to open.
--
--  THREE THINGS, IN THIS ORDER
--
--  1. Clear the ones already there. Deleting the conversation
--     cascades to conversation_members and messages, which already
--     have their foreign keys.
--
--  2. Add the foreign key that was missing, so this cannot happen
--     again: delete a band and its chat goes with it.
--
--  3. Teach my_conversations() to skip a band conversation with no
--     band anyway. Belt and braces, and it is the function that
--     actually feeds the screen — a row that cannot be named should
--     never reach it.
--
--  WHAT IS LOST
--
--  The messages in a chat for a band that no longer exists. That is
--  the right trade: they are unreachable and unleaveable as it is,
--  and the band they belonged to has already been deleted by
--  somebody who meant to delete it.
-- ============================================================

-- ------------------------------------------------------------
--  1. The ghosts already in there
-- ------------------------------------------------------------
do $$
declare n int;
begin
  with gone as (
    select c.id from conversations c
     where c.kind = 'band'
       and (c.band_id is null
            or not exists (select 1 from bands b where b.id = c.band_id))
  )
  delete from conversations c using gone where c.id = gone.id;
  get diagnostics n = row_count;
  if n > 0 then
    raise notice 'Cleared % band chat(s) whose band no longer exists.', n;
  else
    raise notice 'No orphaned band chats to clear.';
  end if;
end $$;

-- ------------------------------------------------------------
--  2. The foreign key that should always have been there
--
--     Named, and dropped first, so this file can be run twice.
-- ------------------------------------------------------------
alter table conversations drop constraint if exists conversations_band_fk;
alter table conversations
  add constraint conversations_band_fk
  foreign key (band_id) references bands(id) on delete cascade;

-- ------------------------------------------------------------
--  3. And the list refuses to show one regardless
--
--     The whole body is restated because CREATE OR REPLACE replaces
--     it whole; only the final WHERE has changed. Return type is
--     untouched — changing it would need a DROP, and dropping this
--     takes the Chats tab down for everybody until the next line
--     runs.
-- ------------------------------------------------------------
create or replace function my_conversations()
returns table (
  conversation_id uuid,
  kind            text,
  band_id         uuid,
  other_id        uuid,
  other_name      text,
  other_handle    text,
  other_city      text,
  other_photo     text,
  band_name       text,
  last_body       text,
  last_clip_label text,
  last_duration_ms int,
  last_sender_id  uuid,
  last_at         timestamptz,
  unread          int
)
language sql stable security definer set search_path = public, extensions as $$
  with me as (select (select auth.uid()) as uid),
  mine as (
    select cm.conversation_id, cm.last_read_at, c.kind, c.band_id
    from conversation_members cm
    join conversations c on c.id = cm.conversation_id
    cross join me
    where cm.user_id = me.uid
  ),
  partner as (
    select m.conversation_id, cm.user_id as other_id
    from mine m
    join conversation_members cm
      on cm.conversation_id = m.conversation_id
    cross join me
    where m.kind = 'dm' and cm.user_id <> me.uid
  ),
  last_msg as (
    select distinct on (msg.conversation_id)
           msg.conversation_id, msg.body, msg.clip_label,
           msg.clip_duration_ms, msg.sender_id, msg.created_at
    from messages msg
    where msg.conversation_id in (select conversation_id from mine)
    order by msg.conversation_id, msg.created_at desc
  ),
  unread_counts as (
    select msg.conversation_id, count(*)::int as n
    from messages msg
    join mine m on m.conversation_id = msg.conversation_id
    cross join me
    where msg.created_at > m.last_read_at
      and msg.sender_id is distinct from me.uid
    group by msg.conversation_id
  )
  select
    m.conversation_id,
    m.kind,
    m.band_id,
    p.other_id,
    prof.display_name,
    prof.handle,
    prof.city,
    prof.photo_path,
    b.name,
    lm.body,
    lm.clip_label,
    lm.clip_duration_ms,
    lm.sender_id,
    lm.created_at,
    coalesce(u.n, 0)
  from mine m
  left join partner       p    on p.conversation_id = m.conversation_id
  left join profiles      prof on prof.id = p.other_id
  left join bands         b    on b.id = m.band_id
  left join last_msg      lm   on lm.conversation_id = m.conversation_id
  left join unread_counts u    on u.conversation_id = m.conversation_id
  --  a blocked person's conversation drops out of the list entirely
  where (p.other_id is null or not exists (
    select 1 from blocks
    where (blocker_id = p.other_id and blocked_id = (select auth.uid()))
       or (blocker_id = (select auth.uid()) and blocked_id = p.other_id)
  ))
  --  and a band chat with no band never appears at all. This is the
  --  one that showed up in Sophia's messages calling itself "Band".
  and (m.kind <> 'band' or b.id is not null)
$$;

revoke all on function my_conversations() from public;
grant execute on function my_conversations() to authenticated;

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare n int; def text;
begin
  --  no orphans left
  select count(*) into n from conversations c
   where c.kind = 'band'
     and (c.band_id is null
          or not exists (select 1 from bands b where b.id = c.band_id));
  if n > 0 then
    raise exception '% band chat(s) still point at a band that does not exist', n;
  end if;

  --  and the constraint that stops them coming back
  select count(*) into n from pg_constraint
   where conname = 'conversations_band_fk'
     and confdeltype = 'c';                      -- 'c' = on delete cascade
  if n <> 1 then
    raise exception 'conversations.band_id still has no cascading foreign key — deleting a band will orphan its chat again';
  end if;

  --  and the list itself refuses to show one
  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'my_conversations';
  if def !~ 'kind <> ''band'' or b\.id is not null' then
    raise exception 'my_conversations() can still return a band chat with no band';
  end if;

  raise notice 'OK — no band called "Band", and no way to make another one.';
end $$;
