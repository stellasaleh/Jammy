-- ============================================================
--  JAMMY — 58_sent_requests.sql
--  "REQUEST SENT", KNOWN BY THE SERVER. Run after 01–57.
--
--  Stella, 2 Jan 2027: "if you've already sent a request, rather
--  than the red button that says Connect with so-and-so, it should
--  say Already Asked ... instead, you can just click on it as many
--  times as you want, and it still looks like it's the available
--  feature."
--
--  The app only remembered a request on the phone it was sent
--  from, and forgot it when the page was reloaded on another
--  device or the browser was cleared. The server always knew: a
--  request IS a one-sided "yes" swipe (15_requests.sql), there is
--  no separate table. It just never told the app.
--
--  my_sent_requests()   who I have asked, who hasn't connected yet
--  cancel_request(who)  take a request back, as on Instagram
--
--  A request the other person turned down still reads as sent,
--  the way it does on Instagram and Facebook: telling somebody
--  they were declined is not this screen's job.
--
--  Safe to run twice.
-- ============================================================

create or replace function my_sent_requests()
returns table (
  id uuid, display_name text, handle text, city text, photo_path text,
  instruments text[], genres text[], looking_for text, bio text,
  shared_genres text[], they_need_me text[], miles numeric, asked_at timestamptz
)
language sql stable security definer set search_path = public, extensions as $$
  with me as (select * from profiles where id = (select auth.uid()))
  select
    p.id, p.display_name, p.handle, p.city, p.photo_path,
    p.instruments, p.genres, p.looking_for, p.bio,
    array(select unnest(p.genres) intersect select unnest(me.genres))                       as shared_genres,
    array(select unnest(p.looking_for_instruments) intersect select unnest(me.instruments)) as they_need_me,
    case when p.location is null or me.location is null then null
         else round((st_distance(p.location, me.location) / 1609.34)::numeric, 1)
    end as miles,
    s.created_at as asked_at
  from swipes s
  join profiles p on p.id = s.to_id
  cross join me
  where s.from_id = me.id
    and s.direction = 'yes'
    and not exists (select 1 from connections c
                    where c.a_id = least(me.id, p.id) and c.b_id = greatest(me.id, p.id))
    and not p.is_banned
    and not blocked_between(p.id, me.id)
  order by s.created_at desc;
$$;

revoke all on function my_sent_requests() from public, anon;
grant execute on function my_sent_requests() to authenticated;

create or replace function cancel_request(who uuid)
returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not signed in'; end if;
  if who is null or who = me then raise exception 'pick somebody else'; end if;
  --  Already connected: that is ending a connection, which is
  --  disconnect_from()'s job and asks the person first.
  if exists (select 1 from connections
             where a_id = least(me, who) and b_id = greatest(me, who)) then
    return false;
  end if;
  delete from swipes where from_id = me and to_id = who and direction = 'yes';
  return found;
end $$;

revoke all on function cancel_request(uuid) from public, anon;
grant execute on function cancel_request(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'my_sent_requests') then
    raise notice 'Jammy: the app can now show "Request sent" on every device.';
  end if;
end $$;
