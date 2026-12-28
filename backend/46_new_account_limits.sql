-- ============================================================
--  JAMMY — 46_new_account_limits.sql
--
--  Keeping bots and spammers small. Stella, 28 Dec: "now we are
--  getting ready to move into account verification and protection
--  from bots ... so my app doesn't get flooded with bots" — and,
--  on the plan, "go for it".
--
--  For an account's first three days:
--    1. at most 20 connection requests in any 24 hours
--       (saying yes to somebody who already asked you is a reply,
--       not a request, and is never limited)
--    2. at most 10 new conversations in any 24 hours with people
--       who haven't written back
--  And for everyone, from now on:
--    3. no signing up with a throwaway inbox (10-minute-mail and
--       the like). The list is a table, so more can be added.
--
--  Real people never meet these: a new musician does not send
--  twenty requests in a day. A script making accounts does.
--  Links from brand-new accounts being plain text until you reply
--  is in the app, not here.
--
--  Safe to run more than once. Changes no existing data.
-- ============================================================

begin;
set local search_path = public;

-- ------------------------------------------------------------
--  0. How old is an account. profiles.created_at is set when the
--     profile is made, which is when somebody finishes signing up.
-- ------------------------------------------------------------
create or replace function jammy_is_new_account(u uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select created_at > now() - interval '3 days' from profiles where id = u), false)
$$;
revoke all on function jammy_is_new_account(uuid) from public;

-- ------------------------------------------------------------
--  1. Connection requests
-- ------------------------------------------------------------
create or replace function jammy_limit_requests()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if new.direction <> 'yes' then return new; end if;
  -- the same yes again changes nothing
  if tg_op = 'UPDATE' and old.direction = 'yes' then return new; end if;
  if tg_op = 'INSERT' and exists (select 1 from swipes
       where from_id = new.from_id and to_id = new.to_id and direction = 'yes') then
    return new;
  end if;
  -- answering somebody who asked you first is a reply
  if exists (select 1 from swipes
       where from_id = new.to_id and to_id = new.from_id and direction = 'yes') then
    return new;
  end if;
  if not jammy_is_new_account(new.from_id) then return new; end if;

  select count(*) into n from swipes
   where from_id = new.from_id and direction = 'yes'
     and created_at > now() - interval '24 hours';
  if n >= 20 then
    raise exception 'New accounts can send 20 connection requests a day. Try again tomorrow.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists swipes_new_account_limit on swipes;
create trigger swipes_new_account_limit
  before insert or update of direction on swipes
  for each row execute function jammy_limit_requests();

-- ------------------------------------------------------------
--  2. New conversations with people who haven't replied
-- ------------------------------------------------------------
create or replace function jammy_limit_new_conversations()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if new.sender_id is null then return new; end if;
  if not exists (select 1 from conversations where id = new.conversation_id and kind = 'dm') then
    return new;
  end if;
  -- they have written in this conversation: it is a conversation
  if exists (select 1 from messages where conversation_id = new.conversation_id
              and sender_id is distinct from new.sender_id) then
    return new;
  end if;
  -- you have already started this one; only starting counts
  if exists (select 1 from messages where conversation_id = new.conversation_id
              and sender_id = new.sender_id) then
    return new;
  end if;
  if not jammy_is_new_account(new.sender_id) then return new; end if;

  select count(distinct m.conversation_id) into n
    from messages m
    join conversations c on c.id = m.conversation_id and c.kind = 'dm'
   where m.sender_id = new.sender_id
     and m.created_at > now() - interval '24 hours'
     and not exists (select 1 from messages r where r.conversation_id = m.conversation_id
                      and r.sender_id is distinct from new.sender_id);
  if n >= 10 then
    raise exception 'New accounts can start 10 conversations a day with people who haven''t replied yet. Try again tomorrow.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists messages_new_account_limit on messages;
create trigger messages_new_account_limit
  before insert on messages
  for each row execute function jammy_limit_new_conversations();

-- ------------------------------------------------------------
--  3. Throwaway inboxes
-- ------------------------------------------------------------
create table if not exists disposable_email_domains (
  domain text primary key check (domain = lower(domain) and domain like '%.%')
);
alter table disposable_email_domains enable row level security;
-- nobody reads or writes it through the API; the check below runs as its owner

insert into disposable_email_domains (domain) values
  ('10minutemail.com'),('10minutemail.net'),('10minemail.com'),('20minutemail.com'),
  ('anonbox.net'),('anonymbox.com'),('burnermail.io'),('byom.de'),
  ('discard.email'),('discardmail.com'),('discardmail.de'),('dispostable.com'),('dropmail.me'),
  ('easytrashmail.com'),('emailondeck.com'),('emailfake.com'),('emailtemporanea.net'),('emltmp.com'),
  ('fakeinbox.com'),('fakemail.net'),('fakemailgenerator.com'),('getairmail.com'),('getnada.com'),
  ('guerrillamail.com'),('guerrillamail.net'),('guerrillamail.org'),('guerrillamail.biz'),('guerrillamail.de'),
  ('guerrillamail.info'),('guerrillamailblock.com'),('grr.la'),('harakirimail.com'),('inboxbear.com'),
  ('inboxkitten.com'),('incognitomail.org'),('jetable.org'),('mail-temp.com'),('mail.tm'),
  ('mailcatch.com'),('maildrop.cc'),('mailinator.com'),('mailinator.net'),('mailinator2.com'),
  ('mailnesia.com'),('mailpoof.com'),('mailsac.com'),('mailtemp.info'),('mintemail.com'),
  ('mohmal.com'),('moakt.com'),('moakt.cc'),('mt2015.com'),('mytemp.email'),
  ('mytrashmail.com'),('nada.email'),('one-time.email'),('owlymail.com'),('pokemail.net'),
  ('sharklasers.com'),('spam4.me'),('spambox.us'),('spamgourmet.com'),('spamex.com'),
  ('temp-mail.org'),('temp-mail.io'),('temp-mail.ru'),('tempail.com'),('tempinbox.com'),
  ('tempmail.com'),('tempmail.net'),('tempmail.dev'),('tempmail.plus'),('tempmailo.com'),
  ('tempmailaddress.com'),('tempr.email'),('tempsky.com'),('throwawaymail.com'),('tmail.ws'),
  ('tmpmail.net'),('tmpmail.org'),('tmpeml.com'),('trash-mail.com'),('trashmail.com'),
  ('trashmail.de'),('trashmail.net'),('trashmail.io'),('trbvm.com'),('vomoto.com'),
  ('wegwerfmail.de'),('yopmail.com'),('yopmail.fr'),('yopmail.net'),('zetmail.com'),
  ('emailnax.com'),('spamdecoy.net'),('tempemail.co'),('linshiyouxiang.net'),('minuteinbox.com')
on conflict (domain) do nothing;

create or replace function jammy_block_throwaway_email()
returns trigger language plpgsql security definer set search_path = public, auth as $$
declare em text; dom text;
begin
  select lower(email) into em from auth.users where id = new.id;
  if em is null or position('@' in em) = 0 then return new; end if;
  dom := split_part(em, '@', 2);
  if exists (select 1 from disposable_email_domains d
              where dom = d.domain or dom like '%.' || d.domain) then
    raise exception 'Please sign up with an email address you''ll keep. Temporary inboxes can''t be used on Jammy.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists profiles_no_throwaway_email on profiles;
create trigger profiles_no_throwaway_email
  before insert on profiles
  for each row execute function jammy_block_throwaway_email();

commit;
