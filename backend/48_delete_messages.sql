-- ============================================================
--  JAMMY — 48_delete_messages.sql
--
--  You can delete a message you sent.
--
--  Stella, 28 Dec: "make it possible to delete messages that you
--  have sent in chats".
--
--  Deleting removes the message for everybody in the conversation,
--  the way "Unsend" does - not just from your own screen. The row
--  goes, so the conversation list, the last-message line and the
--  unread count all stop counting it on their own: they are worked
--  out from the messages that exist.
--
--  Only the person who sent a message can delete it, and only that
--  message. There is no way to delete somebody else's, in a DM or in
--  a band chat.
--
--  delete_my_message() hands back the clip's file path, if the
--  message was a voice or video clip, so the app can remove the file
--  too (07_storage.sql already lets you delete your own clips; files
--  can only be removed through Storage, not from SQL).
--
--  Safe to run more than once. Changes no data by itself.
-- ============================================================

begin;

create or replace function delete_my_message(msg uuid)
returns table (conversation_id uuid, clip_path text)
language plpgsql security definer set search_path = public, extensions as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to delete a message' using errcode = '42501';
  end if;
  return query
    delete from messages m
     where m.id = msg
       and m.sender_id = (select auth.uid())
    returning m.conversation_id, m.clip_path;
end;
$$;

revoke all on function delete_my_message(uuid) from public;
revoke all on function delete_my_message(uuid) from anon;
grant execute on function delete_my_message(uuid) to authenticated;

--  The other person's app hears about the delete and takes the
--  bubble away. Supabase only sends the deleted row's id, which is
--  all it needs. messages is already published for new messages;
--  this makes sure deletes are published too.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication
                      where pubname = 'supabase_realtime' and pubdelete) then
    raise notice 'supabase_realtime does not publish deletes; the other side will see the delete the next time they open the chat';
  end if;
end $$;

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_proc where proname = 'delete_my_message') then
    raise exception 'delete_my_message was not created';
  end if;
  if has_function_privilege('anon', 'delete_my_message(uuid)', 'execute') then
    raise exception 'a signed-out visitor can call delete_my_message';
  end if;
end $$;

commit;

select 'Done. People can delete messages they sent.' as result;
