-- ============================================================
--  JAMMY — 51_moderation.sql
--
--  Reports that a person actually reviews, decides, and closes,
--  with the reporter and the reported person both told what
--  happened, and a way to appeal.
--
--  Stella, 30 Dec: "fix the backend for the reporting tech so that
--  I as the owner can review reports and proceed. No gaps are
--  allowed ever! use standards set by apps like facebook,
--  instagram, and strava"
--
--  What was wrong before this file
--   * Reports landed in a table nobody was shown. The only way to
--     read one was the SQL console.
--   * Only a PERSON could be reported. The post menu reported the
--     author, not the post, so nobody knew which post was meant.
--   * If the author deleted the post or message, the report was
--     deleted with it (ON DELETE CASCADE). Deleting the evidence
--     made the complaint disappear.
--   * The report sheet promised "we'll tell you the outcome" and
--     nothing ever did.
--   * A ban was a single flag with no end date, no reason, no
--     message to the person, no appeal and no record of who did it.
--   * Anyone banned could delete the account and sign up again
--     with the same email.
--
--  What this file adds (each is a numbered section below)
--   1. More reasons, the same list Instagram and Facebook use.
--   2. Anything can be reported: a person, post, comment, message,
--      jam card, track or band.
--   3. Evidence is copied at the moment of the report, and the
--      report survives the content being deleted.
--   4. Reported photos, videos and clips are held: the author can
--      no longer delete the file while it is being looked at.
--   5. Cases: every report about the same thing is one case, so
--      ten reports about one post are one decision, not ten.
--   6. An audit log of every decision, who made it, and why.
--      Nothing in it is ever edited or deleted by the app.
--   7. Penalties: warning, suspension for a set number of days,
--      or a permanent ban; removal of content; all reversible.
--   8. Restricted accounts cannot post, comment, message, swipe,
--      like, upload or create bands. They can still read their
--      notices, appeal, block, report and delete their account.
--   9. Notices: the reporter hears that the report arrived and
--      what was decided; the reported person hears what was done
--      and why, never who reported them.
--  10. Appeals within 30 days. The person whose content was
--      removed, or whose account was restricted, can ask for a
--      second look; so can a reporter whose report was dismissed.
--  11. Ban evasion: a banned email address cannot sign up again.
--  12. Urgent reasons (a child at risk, suicide or self-harm,
--      threats) go to the top of the queue, and the reporter is
--      shown emergency numbers straight away.
--  13. Staff functions behind is_staff() for the in-app queue.
--  14. Housekeeping: suspensions end by themselves, and evidence
--      is cleared 12 months after a case closes, as the privacy
--      policy says (child-safety evidence is never auto-cleared).
--
--  Run AFTER 50_setlists.sql. Safe to run more than once. Keeps
--  every existing report; old ones become cases in the queue.
-- ============================================================

begin;
set local search_path = public, extensions;

-- ------------------------------------------------------------
--  0. Words. One place that turns a stored key into English, so
--     the queue, the notices and the app all say the same thing.
-- ------------------------------------------------------------
create or replace function mod_reason_label(r text) returns text
language sql immutable as $$
  select case r
    when 'harassment'   then 'bullying or harassment'
    when 'hate'         then 'hate speech or symbols'
    when 'threat'       then 'violence or threats'
    when 'sexual'       then 'nudity or sexual content'
    when 'self_harm'    then 'suicide or self-harm'
    when 'child_safety' then 'child safety'
    when 'minor'        then 'being under 18'
    when 'scam'         then 'scams or fraud'
    when 'spam'         then 'spam'
    when 'fake'         then 'fake accounts or impersonation'
    when 'ip'           then 'using someone else''s music or photos'
    else 'our community guidelines' end $$;

create or replace function mod_kind_label(k text) returns text
language sql immutable as $$
  select case k
    when 'user' then 'account' when 'post' then 'post'
    when 'comment' then 'comment' when 'message' then 'message'
    when 'card' then 'jam card' when 'track' then 'track'
    when 'band' then 'band' else 'item' end $$;

--  1 is "look now", 3 is "look today".
create or replace function mod_priority(r text) returns smallint
language sql immutable as $$
  select (case
    when r in ('child_safety','self_harm','threat') then 1
    when r in ('minor','hate','sexual','harassment') then 2
    else 3 end)::smallint $$;

-- ------------------------------------------------------------
--  1 + 2 + 3. The reports table, widened.
-- ------------------------------------------------------------
alter table reports drop constraint if exists reports_reason_check;
alter table reports add constraint reports_reason_check check (reason in (
  'harassment','hate','threat','sexual','self_harm','child_safety',
  'minor','scam','spam','fake','ip','other'));

alter table reports add column if not exists target_kind  text;
alter table reports add column if not exists target_id    uuid;
alter table reports add column if not exists target_owner uuid;   -- no FK: outlives the account
alter table reports add column if not exists evidence     jsonb;
alter table reports add column if not exists case_id      uuid;
alter table reports drop constraint if exists reports_target_kind_check;
alter table reports add constraint reports_target_kind_check check (target_kind is null or target_kind in
  ('user','post','comment','message','card','track','band'));

--  Reports no longer vanish with the thing reported.
alter table reports drop constraint if exists reports_target_user_fkey;
alter table reports add  constraint reports_target_user_fkey
  foreign key (target_user) references profiles(id) on delete set null;
alter table reports drop constraint if exists reports_target_post_fkey;
alter table reports add  constraint reports_target_post_fkey
  foreign key (target_post) references posts(id) on delete set null;
alter table reports drop constraint if exists reports_target_message_fkey;
alter table reports add  constraint reports_target_message_fkey
  foreign key (target_message) references messages(id) on delete set null;
alter table reports drop constraint if exists reports_target_comment_fkey;
alter table reports add  constraint reports_target_comment_fkey
  foreign key (target_comment) references post_comments(id) on delete set null;

create index if not exists reports_case_idx     on reports (case_id);
create index if not exists reports_reporter_idx on reports (reporter_id, created_at desc);

-- ------------------------------------------------------------
--  5. Cases.
-- ------------------------------------------------------------
create table if not exists mod_cases (
  id            uuid primary key default gen_random_uuid(),
  target_kind   text not null check (target_kind in ('user','post','comment','message','card','track','band')),
  target_id     uuid not null,
  target_owner  uuid,                      -- the person responsible; no FK on purpose
  label         text,                      -- a few words to recognise it by
  reasons       text[] not null default '{}',
  priority      smallint not null default 3,
  status        text not null default 'open' check (status in ('open','actioned','dismissed')),
  evidence      jsonb,
  opened_by     uuid,                      -- staff, when staff opened it themselves
  created_at    timestamptz not null default now(),
  last_report_at timestamptz not null default now(),
  resolved_by   uuid,
  resolved_at   timestamptz,
  decision_id   uuid,
  reopened_at   timestamptz
);
create unique index if not exists mod_cases_one_open
  on mod_cases (target_kind, target_id) where status = 'open';
create index if not exists mod_cases_queue on mod_cases (status, priority, created_at);
create index if not exists mod_cases_owner on mod_cases (target_owner);

-- ------------------------------------------------------------
--  6. The audit log. Append-only: there is no policy that lets
--     anyone edit or delete a row, and the functions below only
--     ever insert, or stamp reversed_at when an appeal wins.
-- ------------------------------------------------------------
create table if not exists mod_actions (
  id            uuid primary key default gen_random_uuid(),
  decision_id   uuid not null,             -- one decision can be several actions
  case_id       uuid references mod_cases on delete set null,
  appeal_id     uuid,
  user_id       uuid,                      -- the person it was done to
  target_kind   text,
  target_id     uuid,
  action        text not null check (action in (
                  'dismiss','remove','clear_profile','warn','suspend','ban',
                  'restore','lift','reopen','uphold','resources','note','ncmec')),
  rule          text,
  until         timestamptz,
  user_message  text,                      -- what the person was told, in your words
  internal_note text,                      -- for staff only
  snapshot      jsonb,
  moderator_id  uuid,
  created_at    timestamptz not null default now(),
  reversed_at   timestamptz,
  reversed_by   uuid
);
create index if not exists mod_actions_user on mod_actions (user_id, created_at desc);
create index if not exists mod_actions_case on mod_actions (case_id);
create index if not exists mod_actions_decision on mod_actions (decision_id);

-- ------------------------------------------------------------
--  7. Restrictions on an account. is_banned stays the switch
--     every other query already obeys (forty-odd places hide a
--     banned person); this table says why, and until when.
-- ------------------------------------------------------------
create table if not exists account_restrictions (
  user_id     uuid primary key references profiles on delete cascade,
  kind        text not null check (kind in ('suspended','banned')),
  until       timestamptz,                 -- null = permanent
  rule        text,
  action_id   uuid,
  created_at  timestamptz not null default now()
);

-- ------------------------------------------------------------
--  9. Notices — the Support inbox.
-- ------------------------------------------------------------
create table if not exists safety_notices (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles on delete cascade,
  kind        text not null check (kind in ('report_received','report_outcome','action',
                'appeal_received','appeal_outcome','resources','lifted')),
  title       text not null,
  body        text not null,
  case_id     uuid,
  action_id   uuid,
  appeal_id   uuid,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists safety_notices_user on safety_notices (user_id, created_at desc);

-- ------------------------------------------------------------
--  10. Appeals.
-- ------------------------------------------------------------
create table if not exists appeals (
  id          uuid primary key default gen_random_uuid(),
  action_id   uuid not null references mod_actions on delete cascade,
  user_id     uuid not null references profiles on delete cascade,
  side        text not null check (side in ('owner','reporter')),
  reason      text check (char_length(reason) <= 1000),
  status      text not null default 'open' check (status in ('open','upheld','overturned')),
  decided_by  uuid,
  decided_at  timestamptz,
  decision_note text,
  created_at  timestamptz not null default now(),
  unique (action_id, user_id)
);
create index if not exists appeals_open on appeals (status, created_at);

-- ------------------------------------------------------------
--  11. Ban evasion. Only a fingerprint of the address is kept,
--      never the address.
-- ------------------------------------------------------------
create table if not exists banned_identities (
  email_key   text primary key,
  user_id     uuid,
  action_id   uuid,
  created_at  timestamptz not null default now()
);

--  Same inbox, same fingerprint: case, dots in Gmail, and +tags.
create or replace function mod_email_key(em text) returns text
language plpgsql immutable as $$
declare l text; d text;
begin
  if em is null or position('@' in em) = 0 then return null; end if;
  l := lower(split_part(btrim(em), '@', 1));
  d := lower(split_part(btrim(em), '@', 2));
  l := split_part(l, '+', 1);
  if d in ('gmail.com','googlemail.com') then
    l := replace(l, '.', ''); d := 'gmail.com';
  end if;
  return encode(sha256(convert_to(l || '@' || d, 'UTF8')), 'hex');
end $$;

create or replace function mod_block_banned_signup()
returns trigger language plpgsql security definer set search_path = public, auth as $$
declare em text;
begin
  select email into em from auth.users where id = new.id;
  if em is not null and exists (select 1 from banned_identities where email_key = mod_email_key(em)) then
    raise exception 'This email address can''t be used to join Jammy. If you think that''s a mistake, write to safety@jammy.social.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists profiles_no_banned_identity on profiles;
create trigger profiles_no_banned_identity
  before insert on profiles
  for each row execute function mod_block_banned_signup();

-- ------------------------------------------------------------
--  4. Holds on reported media.
-- ------------------------------------------------------------
create table if not exists moderation_holds (
  path        text not null,
  case_id     uuid not null references mod_cases on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (path, case_id)
);

create or replace function is_held(p text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from moderation_holds where path = p) $$;

--  RESTRICTIVE: these are added to every other rule, never instead
--  of one. A file under hold cannot be deleted or replaced by
--  anybody signed in, including the person who uploaded it.
drop policy if exists "held media cannot be deleted" on storage.objects;
create policy "held media cannot be deleted" on storage.objects
  as restrictive for delete to authenticated
  using (not public.is_held(name));
drop policy if exists "held media cannot be replaced" on storage.objects;
create policy "held media cannot be replaced" on storage.objects
  as restrictive for update to authenticated
  using (not public.is_held(name));

--  Staff can open a held file (a clip in a private chat, say) to
--  review it, and nothing else.
drop policy if exists "staff read held media" on storage.objects;
create policy "staff read held media" on storage.objects
  for select to authenticated
  using (public.is_staff() and public.is_held(name));

-- ------------------------------------------------------------
--  3. Evidence: a copy of the thing, made when it is reported.
-- ------------------------------------------------------------
create or replace function mod_handle(u uuid) returns text
language sql stable security definer set search_path = public, extensions as $$
  select handle from profiles where id = u $$;

create or replace function mod_snapshot(k text, t uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare r jsonb; owner uuid; lbl text; extra jsonb := '{}'::jsonb; conv uuid; msg_at timestamptz;
begin
  if k = 'user' then
    select to_jsonb(p) - 'location' into r from profiles p where id = t;
    owner := t;
    lbl := (r->>'display_name') || ' (@' || (r->>'handle') || ')';
  elsif k = 'post' then
    select to_jsonb(p) into r from posts p where id = t;
    owner := (r->>'author_id')::uuid;
    lbl := coalesce(nullif(left(r->>'body', 90), ''), 'a post');
  elsif k = 'comment' then
    select to_jsonb(c) into r from post_comments c where id = t;
    owner := (r->>'author_id')::uuid;
    lbl := left(r->>'body', 90);
    select jsonb_build_object('post_body', left(body, 300), 'post_author', mod_handle(author_id))
      into extra from posts where id = (r->>'post_id')::uuid;
  elsif k = 'message' then
    select to_jsonb(m), m.conversation_id, m.created_at into r, conv, msg_at from messages m where m.id = t;
    owner := (r->>'sender_id')::uuid;
    lbl := coalesce(nullif(left(r->>'body', 90), ''), case when r->>'clip_path' is not null then 'a voice clip' else 'a message' end);
    --  The ten messages before it, as Facebook and Instagram share
    --  with reviewers, so a reply is read in its conversation. The
    --  report sheet says so before anyone sends.
    if conv is not null then
      select jsonb_build_object('conversation_kind', (select kind from conversations where id = conv),
             'context', coalesce(jsonb_agg(x order by x->>'at'), '[]'::jsonb))
        into extra
        from (select jsonb_build_object('id', m.id, 'from', mod_handle(m.sender_id), 'sender_id', m.sender_id,
                       'body', m.body, 'clip_path', m.clip_path, 'at', m.created_at) x
                from messages m
               where m.conversation_id = conv and m.created_at <= msg_at
               order by m.created_at desc limit 11) s;
    end if;
  elsif k = 'card' then
    select to_jsonb(c) into r from jam_cards c where id = t;
    owner := (r->>'author')::uuid;
    lbl := coalesce(nullif(r->>'title', ''), 'a jam card');
  elsif k = 'track' then
    select to_jsonb(x) into r from tracks x where id = t;
    owner := (r->>'owner_id')::uuid;
    lbl := coalesce(nullif(r->>'title', ''), 'a track');
  elsif k = 'band' then
    select to_jsonb(b) - 'location' into r from bands b where id = t;
    owner := (r->>'created_by')::uuid;
    lbl := r->>'name';
    select jsonb_build_object('members', coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb))
      into extra from band_members m where band_id = t;
  else
    raise exception 'Unknown kind of thing to report: %', k;
  end if;
  if r is null then return null; end if;
  return jsonb_build_object('kind', k, 'row', r, 'owner', owner, 'owner_handle', mod_handle(owner),
                            'label', lbl, 'taken_at', now()) || coalesce(extra, '{}'::jsonb);
end $$;

--  Every stored file a snapshot points at.
create or replace function mod_media(snap jsonb) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct p) filter (where p is not null and p <> ''), '{}')
    from (
      select snap->'row'->>f as p
        from unnest(array['photo_path','media_path','poster_path','audio_path','cover_path','clip_path','avatar_path']) f
      union all
      select c->>'clip_path' from jsonb_array_elements(coalesce(snap->'context', '[]'::jsonb)) c
    ) s $$;

-- ------------------------------------------------------------
--  5. Putting a report into a case.
-- ------------------------------------------------------------
create or replace function mod_attach(k text, t uuid, rsn text, snap jsonb, staff_opener uuid default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare cid uuid; pr smallint := mod_priority(coalesce(rsn, 'other'));
begin
  select id into cid from mod_cases where target_kind = k and target_id = t and status = 'open' for update;
  if cid is null then
    insert into mod_cases (target_kind, target_id, target_owner, label, reasons, priority, evidence, opened_by)
    values (k, t, (snap->>'owner')::uuid, left(snap->>'label', 120),
            case when rsn is null then '{}' else array[rsn] end, pr, snap, staff_opener)
    on conflict (target_kind, target_id) where status = 'open' do nothing
    returning id into cid;
    if cid is null then
      select id into cid from mod_cases where target_kind = k and target_id = t and status = 'open';
    end if;
  else
    update mod_cases
       set priority = least(priority, pr),
           reasons  = case when rsn is null or rsn = any(reasons) then reasons else reasons || rsn end,
           last_report_at = now(),
           evidence = coalesce(snap, evidence)
     where id = cid;
  end if;
  insert into moderation_holds (path, case_id)
  select p, cid from unnest(mod_media(snap)) p
  on conflict do nothing;
  return cid;
end $$;

create or replace function mod_notify(u uuid, k text, ttl text, bdy text,
                                      c uuid default null, a uuid default null, ap uuid default null)
returns void language sql security definer set search_path = public, extensions as $$
  insert into safety_notices (user_id, kind, title, body, case_id, action_id, appeal_id)
  select u, k, ttl, bdy, c, a, ap where u is not null and exists (select 1 from profiles where id = u) $$;

-- ------------------------------------------------------------
--  Every report, however it arrives (the new file_report(), or an
--  older copy of the app inserting straight into the table), goes
--  through this. It is the only door.
-- ------------------------------------------------------------
create or replace function mod_prepare_report()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); snap jsonb; owner uuid; conv uuid;
begin
  if me is null then
    raise exception 'Sign in to report something.' using errcode = 'P0001';
  end if;
  new.reporter_id := me;
  new.status := 'open';

  --  An older app only knew the old columns.
  if new.target_kind is null then
    new.target_kind := case
      when new.target_message is not null then 'message'
      when new.target_comment is not null then 'comment'
      when new.target_post    is not null then 'post'
      when new.target_user    is not null then 'user' end;
    new.target_id := coalesce(new.target_message, new.target_comment, new.target_post, new.target_user);
  end if;
  if new.target_kind is null or new.target_id is null then
    raise exception 'Say what you are reporting.' using errcode = 'P0001';
  end if;
  if new.note is not null then new.note := left(btrim(new.note), 1000); end if;

  if (select count(*) from reports where reporter_id = me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'You''ve sent a lot of reports today. If someone is in danger, call 911. Otherwise, try again tomorrow or write to safety@jammy.social.'
      using errcode = 'P0001';
  end if;

  snap := mod_snapshot(new.target_kind, new.target_id);
  if snap is null then
    raise exception 'That''s no longer on Jammy, so there''s nothing to report. If it was serious, write to safety@jammy.social.'
      using errcode = 'P0001';
  end if;
  owner := (snap->>'owner')::uuid;

  if new.target_kind = 'user' and new.target_id = me then
    raise exception 'You can''t report your own account.' using errcode = 'P0001';
  end if;
  if new.target_kind <> 'user' and owner = me then
    raise exception 'That''s yours. You can delete it yourself.' using errcode = 'P0001';
  end if;
  if new.target_kind = 'message' then
    conv := (snap->'row'->>'conversation_id')::uuid;
    if not exists (select 1 from conversation_members where conversation_id = conv and user_id = me) then
      raise exception 'You can only report messages in your own conversations.' using errcode = 'P0001';
    end if;
  end if;

  --  One open report per person per thing. Sending it twice does
  --  not make it louder; it makes the queue longer.
  if exists (select 1 from reports r join mod_cases c on c.id = r.case_id
              where c.status = 'open' and c.target_kind = new.target_kind
                and c.target_id = new.target_id and r.reporter_id = me) then
    return null;
  end if;

  new.target_owner   := owner;
  new.target_user    := case when exists (select 1 from profiles where id = owner) then owner end;
  new.target_post    := case when new.target_kind = 'post'    then new.target_id end;
  new.target_comment := case when new.target_kind = 'comment' then new.target_id end;
  new.target_message := case when new.target_kind = 'message' then new.target_id end;
  new.evidence       := snap;
  new.case_id        := mod_attach(new.target_kind, new.target_id, new.reason, snap);

  perform mod_notify(me, 'report_received',
    'We got your report',
    'Thanks for telling us about this ' || mod_kind_label(new.target_kind) || ' (' || mod_reason_label(new.reason)
      || '). A person will review it, usually within 24 hours, and we''ll let you know what we decide. '
      || 'They won''t be told who reported them.',
    new.case_id);
  return new;
end $$;
drop trigger if exists reports_prepare on reports;
create trigger reports_prepare before insert on reports
  for each row execute function mod_prepare_report();

--  Reports are written once. Changing one is done by the staff
--  functions below, which run with the owner's rights.
revoke update, delete on reports from authenticated, anon;

--  Reporters used to be able to read their own rows straight from
--  the table. A row now carries the evidence copy, which can hold
--  things about the other person (a date of birth on a profile,
--  say) that the reporter was never shown. my_reports() returns
--  what the reporter should see, and nothing else.
drop policy if exists "read own reports" on reports;

-- ------------------------------------------------------------
--  8. Restricted accounts can read but not act.
-- ------------------------------------------------------------
create or replace function mod_guard_restricted()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid();
begin
  if me is not null and exists (select 1 from profiles where id = me and is_banned) then
    raise exception 'Your account is restricted right now, so you can''t do that. Open Jammy to see why and to appeal.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['posts','post_comments','post_likes','messages','swipes','jam_cards',
                           'tracks','bands','band_events','band_join_requests','band_invites',
                           'event_rsvps','connections','conversations']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on %I', t || '_restricted', t);
      execute format('create trigger %I before insert on %I for each row execute function mod_guard_restricted()',
                     t || '_restricted', t);
    end if;
  end loop;
end $$;

--  A suspended or banned person can still read their OWN profile.
--  "read profiles" hides every banned row, which used to include
--  your own: the app then thought you had no account and sent you
--  back to sign-up. Everyone else still can't see you.
drop policy if exists "read own profile" on profiles;
create policy "read own profile" on profiles for select to authenticated using (id = auth.uid());

-- ------------------------------------------------------------
--  7. Restricting and lifting.
-- ------------------------------------------------------------
create or replace function mod_restrict(u uuid, k text, til timestamptz, rul text, act uuid)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare em text;
begin
  insert into account_restrictions (user_id, kind, until, rule, action_id)
  values (u, k, til, rul, act)
  on conflict (user_id) do update
    set kind = excluded.kind, until = excluded.until, rule = excluded.rule,
        action_id = excluded.action_id, created_at = now();
  update profiles set is_banned = true where id = u;
  if k = 'banned' then
    select email into em from auth.users where id = u;
    if mod_email_key(em) is not null then
      insert into banned_identities (email_key, user_id, action_id)
      values (mod_email_key(em), u, act) on conflict (email_key) do nothing;
    end if;
  end if;
end $$;

create or replace function mod_unrestrict(u uuid)
returns void language sql security definer set search_path = public, extensions as $$
  delete from account_restrictions where user_id = u;
  delete from banned_identities where user_id = u;
  update profiles set is_banned = false where id = u;
$$;

--  Suspensions end on their own. Run every five minutes, and also
--  whenever the person opens the app (my_account_status).
create or replace function mod_lift_expired() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare n int := 0; r record;
begin
  for r in select user_id from account_restrictions
            where kind = 'suspended' and until is not null and until <= now()
  loop
    perform mod_unrestrict(r.user_id);
    perform mod_notify(r.user_id, 'lifted', 'Your account is back',
      'Your suspension has ended and everything works again. Please keep to the community guidelines; '
      || 'further problems can lead to a longer suspension or a permanent ban.');
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------
--  Removing and restoring content. Removal deletes the row (every
--  feed, chart and map in Jammy already copes with a deleted row);
--  the snapshot in the case is what lets an appeal put it back.
-- ------------------------------------------------------------
create or replace function mod_remove_target(k text, t uuid)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare n int := 0;
begin
  if    k = 'post'    then delete from posts where id = t;
  elsif k = 'comment' then delete from post_comments where id = t;
  elsif k = 'message' then delete from messages where id = t;
  elsif k = 'card'    then delete from jam_cards where id = t;
  elsif k = 'track'   then delete from tracks where id = t;
  elsif k = 'band'    then delete from bands where id = t;
  elsif k = 'user'    then update profiles set photo_path = null, bio = null where id = t;
  end if;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function mod_restore_target(snap jsonb)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare k text := snap->>'kind'; r jsonb := snap->'row'; n int := 0;
begin
  if r is null then return false; end if;
  begin
    if k = 'post' then
      insert into posts select * from jsonb_populate_record(null::posts,
        r || '{"like_count":0,"comment_count":0}'::jsonb) on conflict do nothing;
    elsif k = 'comment' then
      insert into post_comments select * from jsonb_populate_record(null::post_comments, r) on conflict do nothing;
    elsif k = 'message' then
      insert into messages select * from jsonb_populate_record(null::messages, r) on conflict do nothing;
    elsif k = 'card' then
      insert into jam_cards select * from jsonb_populate_record(null::jam_cards, r) on conflict do nothing;
    elsif k = 'track' then
      insert into tracks select * from jsonb_populate_record(null::tracks, r || '{"play_count":0}'::jsonb) on conflict do nothing;
    elsif k = 'band' then
      insert into bands select * from jsonb_populate_record(null::bands, r) on conflict do nothing;
      insert into band_members
      select * from jsonb_populate_recordset(null::band_members, coalesce(snap->'members', '[]'::jsonb)) m
       where exists (select 1 from profiles where id = m.user_id)
      on conflict do nothing;
    elsif k = 'user' then
      update profiles set photo_path = r->>'photo_path', bio = r->>'bio' where id = (r->>'id')::uuid;
    end if;
    get diagnostics n = row_count;
  exception when others then
    --  The conversation, post or author it belonged to is gone.
    return false;
  end;
  return n > 0;
end $$;

-- ------------------------------------------------------------
--  9. The person told, in plain words.
-- ------------------------------------------------------------
create or replace function mod_owner_notice(pen text, removed boolean, k text, rul text,
                                            til timestamptz, msg text)
returns text language sql stable as $$
  select concat_ws(' ',
    case when removed and k = 'user'
           then 'We removed your profile photo and bio because they go against our guidelines on ' || mod_reason_label(rul) || '.'
         when removed
           then 'We removed your ' || mod_kind_label(k) || ' because it goes against our guidelines on ' || mod_reason_label(rul) || '.'
         else 'We reviewed your ' || mod_kind_label(k) || ' and found it goes against our guidelines on ' || mod_reason_label(rul) || '.' end,
    case pen
      when 'warn'    then 'This is a warning. Further problems can lead to your account being suspended.'
      when 'suspend' then 'Your account is suspended until ' || to_char(til at time zone 'America/New_York', 'FMMonth FMDD, YYYY "at" FMHH12:MI AM') || ' Eastern. Until then you can''t post, message or swipe.'
      when 'ban'     then 'Your account has been permanently disabled and can''t be used on Jammy again.'
      else null end,
    case when coalesce(btrim(msg), '') <> '' then 'Note from Jammy: ' || btrim(msg) else null end,
    'If you think we got this wrong, you can ask us to review it again within 30 days.') $$;

-- ------------------------------------------------------------
--  13. Staff: deciding a case.
-- ------------------------------------------------------------
create or replace function mod_decide(
  p_case uuid, p_decision text, p_remove boolean default false, p_penalty text default 'none',
  p_days int default null, p_rule text default null, p_message text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid(); c mod_cases; dec uuid := gen_random_uuid(); main uuid; a uuid;
  removed boolean := false; til timestamptz; who uuid; rep record; rul text;
  owner_exists boolean;
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into c from mod_cases where id = p_case for update;
  if c.id is null then raise exception 'No such case.'; end if;
  if c.status <> 'open' then raise exception 'This case has already been decided.' using errcode = 'P0001'; end if;
  who := c.target_owner;
  owner_exists := exists (select 1 from profiles where id = who);
  p_penalty := coalesce(p_penalty, 'none');

  if p_decision = 'dismiss' then
    insert into mod_actions (decision_id, case_id, user_id, target_kind, target_id, action,
                             internal_note, snapshot, moderator_id)
    values (dec, c.id, who, c.target_kind, c.target_id, 'dismiss', p_note, c.evidence, me)
    returning id into main;
    update reports set status = 'dismissed' where case_id = c.id and status = 'open';
    update mod_cases set status = 'dismissed', resolved_by = me, resolved_at = now(), decision_id = dec
     where id = c.id;
    delete from moderation_holds where case_id = c.id;
    for rep in select distinct reporter_id from reports where case_id = c.id and reporter_id is not null loop
      perform mod_notify(rep.reporter_id, 'report_outcome', 'We reviewed your report',
        'We looked at the ' || mod_kind_label(c.target_kind) || ' you reported and found it doesn''t go against our community guidelines, '
        || 'so we haven''t taken it down. We know that can be disappointing. You can block them so you don''t see them again. '
        || 'If you think we got this wrong, you can ask us to look again within 30 days.',
        c.id, main);
    end loop;
    return jsonb_build_object('decision', dec, 'status', 'dismissed');
  end if;

  if p_decision <> 'action' then raise exception 'Choose dismiss or action.'; end if;
  rul := coalesce(nullif(p_rule, ''), c.reasons[1], 'other');
  if not p_remove and p_penalty = 'none' then
    raise exception 'Choose what to do: remove it, or warn, suspend or ban the person.' using errcode = 'P0001';
  end if;
  if p_penalty not in ('none','warn','suspend','ban') then raise exception 'Unknown penalty.'; end if;
  if p_penalty <> 'none' and not owner_exists then
    raise exception 'That account has been deleted, so there is nobody to warn, suspend or ban. Remove the content instead.'
      using errcode = 'P0001';
  end if;
  if p_penalty = 'suspend' then
    if p_days is null or p_days < 1 or p_days > 365 then
      raise exception 'A suspension is between 1 and 365 days.' using errcode = 'P0001';
    end if;
    til := now() + make_interval(days => p_days);
  end if;

  if p_remove then
    removed := mod_remove_target(c.target_kind, c.target_id);
    insert into mod_actions (decision_id, case_id, user_id, target_kind, target_id, action, rule,
                             user_message, internal_note, snapshot, moderator_id)
    values (dec, c.id, who, c.target_kind, c.target_id,
            case when c.target_kind = 'user' then 'clear_profile' else 'remove' end,
            rul, p_message, nullif(concat_ws(' ', p_note, case when removed then null else '(it was already gone)' end), ''), c.evidence, me)
    returning id into a;
    main := a;
  end if;
  if p_penalty <> 'none' then
    insert into mod_actions (decision_id, case_id, user_id, target_kind, target_id, action, rule, until,
                             user_message, internal_note, snapshot, moderator_id)
    values (dec, c.id, who, c.target_kind, c.target_id, p_penalty, rul, til, p_message, p_note, c.evidence, me)
    returning id into a;
    main := a;  -- the penalty is the headline, and what an appeal is about
    if p_penalty in ('suspend','ban') then
      perform mod_restrict(who, case when p_penalty = 'ban' then 'banned' else 'suspended' end, til, rul, a);
    end if;
  end if;

  update reports set status = 'actioned' where case_id = c.id and status = 'open';
  update mod_cases set status = 'actioned', resolved_by = me, resolved_at = now(), decision_id = dec
   where id = c.id;

  perform mod_notify(who, 'action',
    case p_penalty when 'ban' then 'Your account has been disabled'
                   when 'suspend' then 'Your account is suspended'
                   when 'warn' then 'Warning about your ' || mod_kind_label(c.target_kind)
                   else 'We removed your ' || mod_kind_label(c.target_kind) end,
    mod_owner_notice(p_penalty, p_remove, c.target_kind, rul, til, p_message), c.id, main);

  for rep in select distinct reporter_id from reports where case_id = c.id and reporter_id is not null loop
    perform mod_notify(rep.reporter_id, 'report_outcome', 'We took action on your report',
      'Thanks for reporting this ' || mod_kind_label(c.target_kind) || '. We found it goes against our guidelines on '
      || mod_reason_label(rul) || ' and took action. Reports like yours keep Jammy safe.',
      c.id);
  end loop;

  return jsonb_build_object('decision', dec, 'status', 'actioned', 'removed', removed,
                            'penalty', p_penalty, 'until', til);
end $$;

--  Opening a case without a report: something staff found
--  themselves, or an email to safety@.
create or replace function mod_open_case(p_kind text, p_id uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare snap jsonb; cid uuid;
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  snap := mod_snapshot(p_kind, p_id);
  if snap is null then raise exception 'That isn''t on Jammy.' using errcode = 'P0001'; end if;
  cid := mod_attach(p_kind, p_id, null, snap, auth.uid());
  if coalesce(btrim(p_note), '') <> '' then
    insert into mod_actions (decision_id, case_id, user_id, target_kind, target_id, action, internal_note, moderator_id)
    values (gen_random_uuid(), cid, (snap->>'owner')::uuid, p_kind, p_id, 'note', p_note, auth.uid());
  end if;
  return cid;
end $$;

--  A note on the case, or the record of a report to NCMEC.
create or replace function mod_add_note(p_case uuid, p_note text, p_kind text default 'note')
returns void language plpgsql security definer set search_path = public, extensions as $$
declare c mod_cases;
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  if p_kind not in ('note','ncmec') then raise exception 'Unknown note type.'; end if;
  select * into c from mod_cases where id = p_case;
  if c.id is null then raise exception 'No such case.'; end if;
  insert into mod_actions (decision_id, case_id, user_id, target_kind, target_id, action, internal_note, moderator_id)
  values (gen_random_uuid(), c.id, c.target_owner, c.target_kind, c.target_id, p_kind, left(p_note, 2000), auth.uid());
end $$;

--  Instagram's "someone saw your post and is worried about you".
create or replace function mod_send_resources(p_case uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare c mod_cases;
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into c from mod_cases where id = p_case;
  if c.id is null then raise exception 'No such case.'; end if;
  insert into mod_actions (decision_id, case_id, user_id, target_kind, target_id, action, moderator_id)
  values (gen_random_uuid(), c.id, c.target_owner, c.target_kind, c.target_id, 'resources', auth.uid());
  perform mod_notify(c.target_owner, 'resources', 'Someone is thinking about you',
    'Someone on Jammy saw something you shared and wanted to make sure you''re OK. You''re not in trouble. '
    || 'If you''re going through something hard, you can call or text 988 (the Suicide and Crisis Lifeline in the US) any time, '
    || 'or text HOME to 741741 to reach the Crisis Text Line. If you''re outside the US, findahelpline.com lists free, '
    || 'confidential support where you are. If you''re in danger right now, call 911.', c.id);
end $$;

--  Lifting a restriction without an appeal (a mistake, or a ban
--  from before this file).
create or replace function mod_lift(p_user uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare d uuid := gen_random_uuid();
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  update mod_actions set reversed_at = now(), reversed_by = auth.uid()
   where user_id = p_user and action in ('suspend','ban') and reversed_at is null;
  perform mod_unrestrict(p_user);
  insert into mod_actions (decision_id, user_id, target_kind, target_id, action, internal_note, moderator_id)
  values (d, p_user, 'user', p_user, 'lift', p_note, auth.uid());
  perform mod_notify(p_user, 'lifted', 'Your account is back',
    'We''ve lifted the restriction on your account, and everything works again.');
end $$;

-- ------------------------------------------------------------
--  10. Appeals.
-- ------------------------------------------------------------
create or replace function file_appeal(p_action uuid, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); a mod_actions; sd text; id_ uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  select * into a from mod_actions where id = p_action;
  if a.id is null then raise exception 'There''s nothing to appeal there.' using errcode = 'P0001'; end if;
  if a.action in ('remove','clear_profile','warn','suspend','ban') and a.user_id = me then
    sd := 'owner';
  elsif a.action = 'dismiss' and exists (select 1 from reports where case_id = a.case_id and reporter_id = me) then
    sd := 'reporter';
  else
    raise exception 'There''s nothing to appeal there.' using errcode = 'P0001';
  end if;
  if a.reversed_at is not null then raise exception 'That decision has already been reversed.' using errcode = 'P0001'; end if;
  if a.created_at < now() - interval '30 days' then
    raise exception 'Appeals can be made within 30 days of a decision, and this one was longer ago. Write to safety@jammy.social if something has changed.'
      using errcode = 'P0001';
  end if;
  if exists (select 1 from appeals where user_id = me and action_id in
              (select id from mod_actions where decision_id = a.decision_id)) then
    raise exception 'You''ve already asked us to look at this again.' using errcode = 'P0001';
  end if;
  insert into appeals (action_id, user_id, side, reason)
  values (a.id, me, sd, left(btrim(coalesce(p_reason, '')), 1000))
  returning id into id_;
  perform mod_notify(me, 'appeal_received', 'We''ll take another look',
    'Thanks. A person who wasn''t rushed the first time will review the decision again, usually within 48 hours, and tell you what they decide.',
    a.case_id, a.id, id_);
  return id_;
end $$;

create or replace function mod_decide_appeal(p_appeal uuid, p_overturn boolean,
                                             p_message text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid(); ap appeals; a mod_actions; x record; d uuid := gen_random_uuid();
  restored boolean := false; c mod_cases;
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into ap from appeals where id = p_appeal for update;
  if ap.id is null then raise exception 'No such appeal.'; end if;
  if ap.status <> 'open' then raise exception 'This appeal has already been decided.' using errcode = 'P0001'; end if;
  select * into a from mod_actions where id = ap.action_id;

  update appeals set status = case when p_overturn then 'overturned' else 'upheld' end,
         decided_by = me, decided_at = now(), decision_note = p_note
   where id = ap.id;

  if not p_overturn then
    insert into mod_actions (decision_id, case_id, appeal_id, user_id, target_kind, target_id, action,
                             user_message, internal_note, moderator_id)
    values (d, a.case_id, ap.id, a.user_id, a.target_kind, a.target_id, 'uphold', p_message, p_note, me);
    perform mod_notify(ap.user_id, 'appeal_outcome', 'We reviewed it again',
      'We took another look and the original decision stands.'
      || case when coalesce(btrim(p_message), '') <> '' then ' Note from Jammy: ' || btrim(p_message) else '' end,
      a.case_id, a.id, ap.id);
    return jsonb_build_object('status', 'upheld');
  end if;

  if ap.side = 'owner' then
    for x in select * from mod_actions where decision_id = a.decision_id and reversed_at is null
              and action in ('remove','clear_profile','warn','suspend','ban') loop
      if x.action in ('remove','clear_profile') then
        restored := mod_restore_target(x.snapshot) or restored;
      elsif x.action in ('suspend','ban') then
        if exists (select 1 from account_restrictions where user_id = x.user_id and action_id = x.id) then
          perform mod_unrestrict(x.user_id);
        end if;
      end if;
      update mod_actions set reversed_at = now(), reversed_by = me where id = x.id;
    end loop;
    insert into mod_actions (decision_id, case_id, appeal_id, user_id, target_kind, target_id, action,
                             user_message, internal_note, moderator_id)
    values (d, a.case_id, ap.id, a.user_id, a.target_kind, a.target_id, 'restore', p_message, p_note, me);
    perform mod_notify(ap.user_id, 'appeal_outcome', 'You were right',
      'We reviewed the decision again and got it wrong the first time. We''re sorry. '
      || case when a.action in ('suspend','ban') then 'Your account is fully back. ' else '' end
      || case when restored then 'Your ' || mod_kind_label(a.target_kind) || ' is back up. '
              when a.action in ('remove','clear_profile') then 'We couldn''t put your ' || mod_kind_label(a.target_kind) || ' back, because what it belonged to no longer exists. '
              else '' end
      || 'This won''t count against your account.'
      || case when coalesce(btrim(p_message), '') <> '' then ' Note from Jammy: ' || btrim(p_message) else '' end,
      a.case_id, a.id, ap.id);
    return jsonb_build_object('status', 'overturned', 'restored', restored);
  end if;

  --  A reporter's appeal that succeeds reopens the case for a fresh
  --  decision, which tells everyone the outcome again.
  update mod_actions set reversed_at = now(), reversed_by = me where id = a.id;
  select * into c from mod_cases where id = a.case_id;
  if exists (select 1 from mod_cases where target_kind = c.target_kind and target_id = c.target_id
               and status = 'open' and id <> c.id) then
    update reports set case_id = (select id from mod_cases where target_kind = c.target_kind
                                     and target_id = c.target_id and status = 'open' and id <> c.id),
                       status = 'open'
     where case_id = c.id;
  else
    update mod_cases set status = 'open', reopened_at = now(), resolved_by = null, resolved_at = null,
                         priority = least(priority, 2)
     where id = c.id;
    update reports set status = 'open' where case_id = c.id;
    insert into moderation_holds (path, case_id)
    select p, c.id from unnest(mod_media(c.evidence)) p on conflict do nothing;
  end if;
  insert into mod_actions (decision_id, case_id, appeal_id, user_id, target_kind, target_id, action,
                           internal_note, moderator_id)
  values (d, c.id, ap.id, c.target_owner, c.target_kind, c.target_id, 'reopen', p_note, me);
  perform mod_notify(ap.user_id, 'appeal_outcome', 'We''re looking at it again',
    'You asked us to review our decision on your report, and we agree it needs a fresh look. We''ve reopened it and will tell you what we decide.',
    c.id, a.id, ap.id);
  return jsonb_build_object('status', 'reopened');
end $$;

-- ------------------------------------------------------------
--  Members: what they see of all this.
-- ------------------------------------------------------------
create or replace function file_report(p_kind text, p_id uuid, p_reason text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); rid uuid; cid uuid;
begin
  if me is null then raise exception 'Sign in to report something.' using errcode = 'P0001'; end if;
  if p_kind not in ('user','post','comment','message','card','track','band') then
    raise exception 'Unknown kind of thing to report.' using errcode = 'P0001';
  end if;
  --  The trigger runs as the caller only for auth.uid(); run the
  --  insert under the caller's id so reporter_id is right.
  insert into reports (reporter_id, target_kind, target_id, reason, note)
  values (me, p_kind, p_id, p_reason, p_note)
  returning id, case_id into rid, cid;
  return jsonb_build_object(
    'report_id', rid,
    'case_id', coalesce(cid, (select c.id from mod_cases c join reports r on r.case_id = c.id
                               where c.status = 'open' and c.target_kind = p_kind and c.target_id = p_id
                                 and r.reporter_id = me limit 1)),
    'already', rid is null,
    'urgent', p_reason in ('child_safety','self_harm','threat'));
end $$;

create or replace function my_reports()
returns table (id uuid, created_at timestamptz, reason text, reason_label text, target_kind text,
               label text, status text, decided_at timestamptz, dismiss_action uuid, can_appeal boolean)
language sql stable security definer set search_path = public, extensions as $$
  select r.id, r.created_at, r.reason, mod_reason_label(r.reason), r.target_kind,
         coalesce(r.evidence->>'label', mod_kind_label(r.target_kind)),
         r.status, c.resolved_at,
         da.id,
         (da.id is not null and da.reversed_at is null and da.created_at > now() - interval '30 days'
            and not exists (select 1 from appeals ap where ap.action_id = da.id and ap.user_id = auth.uid()))
    from reports r
    left join mod_cases c on c.id = r.case_id
    left join mod_actions da on da.decision_id = c.decision_id and da.action = 'dismiss' and r.status = 'dismissed'
   where r.reporter_id = auth.uid()
   order by r.created_at desc
   limit 200 $$;

create or replace function my_safety_notices()
returns table (id uuid, kind text, title text, body text, created_at timestamptz, read_at timestamptz,
               action_id uuid, can_appeal boolean, appeal_status text)
language sql stable security definer set search_path = public, extensions as $$
  select n.id, n.kind, n.title, n.body, n.created_at, n.read_at, n.action_id,
         (n.kind in ('action','report_outcome') and a.id is not null and a.reversed_at is null
            and a.created_at > now() - interval '30 days'
            and a.action in ('remove','clear_profile','warn','suspend','ban','dismiss')
            and not exists (select 1 from appeals ap
                             where ap.user_id = auth.uid()
                               and ap.action_id in (select id from mod_actions where decision_id = a.decision_id))),
         (select ap.status from appeals ap where ap.user_id = auth.uid()
             and ap.action_id in (select id from mod_actions where decision_id = a.decision_id)
           order by ap.created_at desc limit 1)
    from safety_notices n
    left join mod_actions a on a.id = n.action_id
   where n.user_id = auth.uid()
   order by n.created_at desc
   limit 100 $$;

create or replace function mark_safety_notices_read()
returns void language sql security definer set search_path = public, extensions as $$
  update safety_notices set read_at = now() where user_id = auth.uid() and read_at is null $$;

--  What the app asks on opening: is this account usable, and is
--  there anything new in the Support inbox.
create or replace function my_account_status()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := auth.uid(); r account_restrictions; banned boolean; a mod_actions; ap text; unread int;
begin
  if me is null then return jsonb_build_object('state', 'signed_out'); end if;
  perform mod_lift_expired();
  select is_banned into banned from profiles where id = me;
  select count(*) into unread from safety_notices where user_id = me and read_at is null;
  if not coalesce(banned, false) then
    return jsonb_build_object('state', 'ok', 'unread', unread);
  end if;
  select * into r from account_restrictions where user_id = me;
  if r.user_id is null then
    --  banned by hand before this file existed
    return jsonb_build_object('state', 'banned', 'unread', unread, 'rule', null, 'can_appeal', false,
      'message', 'Your account has been disabled. Write to safety@jammy.social if you think this is a mistake.');
  end if;
  select * into a from mod_actions where id = r.action_id;
  select status into ap from appeals where user_id = me
     and action_id in (select id from mod_actions where decision_id = a.decision_id)
   order by created_at desc limit 1;
  return jsonb_build_object(
    'state', r.kind, 'until', r.until, 'rule', r.rule, 'rule_label', mod_reason_label(r.rule),
    'action_id', r.action_id, 'unread', unread,
    'message', (select body from safety_notices where action_id = r.action_id and user_id = me
                 order by created_at desc limit 1),
    'appeal_status', ap,
    'can_appeal', ap is null and a.id is not null and a.created_at > now() - interval '30 days');
end $$;

-- ------------------------------------------------------------
--  13. Staff: the queue.
-- ------------------------------------------------------------
create or replace function mod_counts() returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not is_staff() then return null; end if;
  return jsonb_build_object(
    'open',    (select count(*) from mod_cases where status = 'open'),
    'urgent',  (select count(*) from mod_cases where status = 'open' and priority = 1),
    'appeals', (select count(*) from appeals where status = 'open'),
    'oldest',  (select min(created_at) from mod_cases where status = 'open'));
end $$;

create or replace function mod_queue(p_status text default 'open', p_limit int default 100)
returns table (id uuid, target_kind text, label text, reasons text[], priority smallint,
               reports bigint, reporters bigint, created_at timestamptz, last_report_at timestamptz,
               status text, owner_handle text, owner_name text, owner_strikes bigint,
               resolved_at timestamptz, outcome text, reopened boolean, opened_by_staff boolean)
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  return query
  select c.id, c.target_kind, c.label, c.reasons,
         --  three different people reporting the same thing makes it
         --  more urgent, whatever they called it
         (case when c.priority > 2 and (select count(distinct r.reporter_id) from reports r where r.case_id = c.id) >= 3
               then 2 else c.priority end)::smallint,
         (select count(*) from reports r where r.case_id = c.id),
         (select count(distinct r.reporter_id) from reports r where r.case_id = c.id),
         c.created_at, c.last_report_at, c.status,
         coalesce(p.handle, c.evidence->>'owner_handle'), p.display_name,
         (select count(*) from mod_actions m where m.user_id = c.target_owner and m.reversed_at is null
             and m.action in ('remove','clear_profile','warn','suspend','ban')
             and m.created_at > now() - interval '365 days'),
         c.resolved_at,
         (select string_agg(m.action, '+' order by m.created_at) from mod_actions m
           where m.decision_id = c.decision_id),
         c.reopened_at is not null, c.opened_by is not null
    from mod_cases c
    left join profiles p on p.id = c.target_owner
   where (p_status = 'open' and c.status = 'open')
      or (p_status = 'done' and c.status <> 'open')
   order by case when p_status = 'open' then 0 else 1 end,
            case when p_status = 'open' then
              (case when c.priority > 2 and (select count(distinct r.reporter_id) from reports r where r.case_id = c.id) >= 3
                    then 2 else c.priority end) end,
            case when p_status = 'open' then c.created_at end asc,
            c.resolved_at desc nulls last
   limit greatest(1, least(coalesce(p_limit, 100), 500));
end $$;

create or replace function mod_case_detail(p_case uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare c mod_cases; o jsonb;
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  select * into c from mod_cases where id = p_case;
  if c.id is null then raise exception 'No such case.'; end if;
  select jsonb_build_object(
      'id', p.id, 'handle', p.handle, 'name', p.display_name, 'photo_path', p.photo_path,
      'created_at', p.created_at, 'birth_date', p.birth_date, 'city', p.city,
      'is_banned', p.is_banned,
      'restriction', (select to_jsonb(r) from account_restrictions r where r.user_id = p.id))
    into o from profiles p where p.id = c.target_owner;
  return jsonb_build_object(
    'case', to_jsonb(c),
    'still_up', mod_snapshot(c.target_kind, c.target_id) is not null,
    'media', to_jsonb(mod_media(c.evidence)),
    'owner', o,
    'reports', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', r.id, 'reason', r.reason, 'reason_label', mod_reason_label(r.reason),
                  'note', r.note, 'at', r.created_at, 'status', r.status,
                  'reporter', mod_handle(r.reporter_id)) order by r.created_at), '[]'::jsonb)
                  from reports r where r.case_id = c.id),
    'history', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', m.id, 'action', m.action, 'rule', m.rule, 'until', m.until, 'at', m.created_at,
                  'case_id', m.case_id, 'kind', m.target_kind, 'note', m.internal_note,
                  'message', m.user_message, 'by', mod_handle(m.moderator_id),
                  'reversed', m.reversed_at is not null) order by m.created_at desc), '[]'::jsonb)
                  from mod_actions m
                 where (m.user_id = c.target_owner and c.target_owner is not null) or m.case_id = c.id),
    'past_cases', (select count(*) from mod_cases x where x.target_owner = c.target_owner and x.id <> c.id),
    'reported_by_owner', (select count(*) from reports x where x.reporter_id = c.target_owner));
end $$;

create or replace function mod_appeals(p_status text default 'open')
returns table (id uuid, side text, reason text, status text, created_at timestamptz,
               handle text, action text, rule text, target_kind text, label text, case_id uuid,
               decided_at timestamptz, until timestamptz, snapshot jsonb, user_message text, decided_by text)
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  return query
  select ap.id, ap.side, ap.reason, ap.status, ap.created_at, mod_handle(ap.user_id),
         a.action, a.rule, a.target_kind, c.label, a.case_id, ap.decided_at, a.until, a.snapshot,
         a.user_message, mod_handle(a.moderator_id)
    from appeals ap
    join mod_actions a on a.id = ap.action_id
    left join mod_cases c on c.id = a.case_id
   where (p_status = 'open' and ap.status = 'open') or (p_status <> 'open' and ap.status <> 'open')
   order by case when p_status = 'open' then ap.created_at end asc, ap.decided_at desc nulls last
   limit 200;
end $$;

--  Finding a person to act on directly, banned or not.
create or replace function mod_find_user(p_q text)
returns table (id uuid, handle text, display_name text, is_banned boolean, created_at timestamptz,
               restriction text, until timestamptz, strikes bigint)
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not is_staff() then raise exception 'not authorised' using errcode = '42501'; end if;
  return query
  select p.id, p.handle, p.display_name, p.is_banned, p.created_at, r.kind, r.until,
         (select count(*) from mod_actions m where m.user_id = p.id and m.reversed_at is null
             and m.action in ('remove','clear_profile','warn','suspend','ban'))
    from profiles p left join account_restrictions r on r.user_id = p.id
   where p.handle ilike '%' || ltrim(btrim(p_q), '@') || '%'
      or p.display_name ilike '%' || btrim(p_q) || '%'
   order by p.handle limit 25;
end $$;

-- ------------------------------------------------------------
--  Row security on everything new. Nothing is readable or writable
--  directly except your own notices and appeals; everything else
--  goes through the functions above.
-- ------------------------------------------------------------
alter table mod_cases            enable row level security;
alter table mod_actions          enable row level security;
alter table account_restrictions enable row level security;
alter table safety_notices       enable row level security;
alter table appeals              enable row level security;
alter table banned_identities    enable row level security;
alter table moderation_holds     enable row level security;

drop policy if exists "read my notices" on safety_notices;
create policy "read my notices" on safety_notices for select to authenticated using (user_id = auth.uid());
drop policy if exists "read my appeals" on appeals;
create policy "read my appeals" on appeals for select to authenticated using (user_id = auth.uid());

revoke all on mod_cases, mod_actions, account_restrictions, banned_identities, moderation_holds from anon, authenticated;
revoke insert, update, delete on safety_notices, appeals from anon, authenticated;

--  Functions: members get the member ones, everyone else gets none.
--  The internal helpers are not callable from the app at all.
do $$
declare f text;
begin
  foreach f in array array[
    'mod_snapshot(text,uuid)','mod_attach(text,uuid,text,jsonb,uuid)',
    'mod_notify(uuid,text,text,text,uuid,uuid,uuid)','mod_restrict(uuid,text,timestamptz,text,uuid)',
    'mod_unrestrict(uuid)','mod_lift_expired()','mod_remove_target(text,uuid)','mod_restore_target(jsonb)',
    'mod_handle(uuid)','mod_prepare_report()','mod_guard_restricted()','mod_block_banned_signup()']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'file_report(text,uuid,text,text)','my_reports()','my_safety_notices()','mark_safety_notices_read()',
    'my_account_status()','file_appeal(uuid,text)',
    'mod_decide(uuid,text,boolean,text,int,text,text,text)','mod_open_case(text,uuid,text)',
    'mod_add_note(uuid,text,text)','mod_send_resources(uuid)','mod_lift(uuid,text)',
    'mod_decide_appeal(uuid,boolean,text,text)','mod_counts()','mod_queue(text,int)',
    'mod_case_detail(uuid)','mod_appeals(text)','mod_find_user(text)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function is_held(text) to authenticated;

-- ------------------------------------------------------------
--  Every report already filed becomes a case, so nothing that was
--  sent before today is lost.
-- ------------------------------------------------------------
do $$
declare r record; snap jsonb; k text; t uuid; cid uuid;
begin
  for r in select * from reports where case_id is null order by created_at loop
    k := coalesce(r.target_kind, case
           when r.target_message is not null then 'message'
           when r.target_comment is not null then 'comment'
           when r.target_post is not null then 'post'
           when r.target_user is not null then 'user' end);
    t := coalesce(r.target_id, r.target_message, r.target_comment, r.target_post, r.target_user);
    if k is null or t is null then continue; end if;
    snap := mod_snapshot(k, t);
    if snap is null then
      snap := jsonb_build_object('kind', k, 'owner', r.target_user, 'label', 'no longer on Jammy');
    end if;
    if r.status = 'open' then
      cid := mod_attach(k, t, r.reason, snap);
    else
      insert into mod_cases (target_kind, target_id, target_owner, label, reasons, priority, evidence,
                             status, created_at, last_report_at, resolved_at)
      values (k, t, (snap->>'owner')::uuid, left(snap->>'label', 120), array[r.reason], mod_priority(r.reason),
              snap, r.status, r.created_at, r.created_at, r.created_at)
      returning id into cid;
    end if;
    update reports set case_id = cid, target_kind = k, target_id = t, target_owner = (snap->>'owner')::uuid,
                       evidence = coalesce(evidence, snap)
     where id = r.id;
  end loop;
  --  a ban from before this file gets a reason on record
  insert into account_restrictions (user_id, kind, until, rule)
  select id, 'banned', null, null from profiles where is_banned
  on conflict (user_id) do nothing;
end $$;

-- ------------------------------------------------------------
--  14. Housekeeping.
-- ------------------------------------------------------------
create or replace function mod_retention() returns void
language sql security definer set search_path = public, extensions as $$
  --  12 months after a case closes, the copy of the content goes.
  --  The decision, and who made it, stay. Anything involving a
  --  child is kept until staff clear it by hand.
  delete from moderation_holds h using mod_cases c
   where c.id = h.case_id and c.status <> 'open' and c.resolved_at < now() - interval '365 days'
     and not ('child_safety' = any(c.reasons));
  update mod_cases set evidence = null
   where status <> 'open' and resolved_at < now() - interval '365 days' and evidence is not null
     and not ('child_safety' = any(reasons));
  update reports r set evidence = null, note = null
    from mod_cases c
   where c.id = r.case_id and c.status <> 'open' and c.resolved_at < now() - interval '365 days'
     and r.evidence is not null and not ('child_safety' = any(c.reasons));
  update mod_actions m set snapshot = null
   where m.created_at < now() - interval '365 days' and m.snapshot is not null
     and not exists (select 1 from mod_cases c where c.id = m.case_id and 'child_safety' = any(c.reasons));
  delete from safety_notices where created_at < now() - interval '2 years';
$$;
revoke execute on function mod_retention() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('mod-lift-expired','mod-retention');
    perform cron.schedule('mod-lift-expired', '*/5 * * * *', 'select public.mod_lift_expired()');
    perform cron.schedule('mod-retention', '15 5 * * *', 'select public.mod_retention()');
  end if;
end $$;

commit;
