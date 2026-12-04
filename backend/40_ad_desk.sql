-- ============================================================
--  40_ad_desk.sql — ADS, FROM A FORM TO A PAYMENT TO THE FEED
--
--  Stella: "build a place for me, as the moderator of this entire
--  thing, to manage the ads. I want people to be able to submit
--  ads, companies, that is, directly to me, Stella Saleh, so that
--  I can audit them before going on the app... if there's a way
--  for me to vet each ad, to charge a price, to get paid before
--  it goes up, that would be a great start."
--
--  Three things were missing and one was wrong.
--
--  1. NOTHING COULD SUBMIT. advertise.html posts to an edge
--     function called "ad-request". The source for it is in
--     backend/functions/ad-request, and an edge function only
--     exists once it has been DEPLOYED with the Supabase CLI —
--     which is a login, an install and a command, and as far as I
--     can tell has never been run. Until it is, every placement
--     request on the live site fails into "Something went wrong
--     sending that, please email us instead."
--
--     So submission moves to an ordinary function that works the
--     moment this file is run. No CLI, no deploy, no second thing
--     to keep alive. The edge function can stay where it is; this
--     does not need it.
--
--  2. THERE WAS NO MONEY STEP. approve_ad() put an ad straight
--     into the feed. "Get paid before it goes up" was not
--     expressible: nothing recorded whether anybody had paid.
--
--  3. THE ONLY MODERATOR TOOL WAS A SQL FILE. Running the business
--     meant pasting queries into the Supabase editor. That is fine
--     once and miserable weekly.
--
--  And the wrong thing: approve_ad() is SECURITY DEFINER and
--  checks is_staff() in its body, which is right — but nothing
--  stopped it being called on a request nobody had paid for,
--  because there was no such idea.
-- ============================================================

begin;

-- ------------------------------------------------------------
--  1. Money
-- ------------------------------------------------------------
alter table ad_requests add column if not exists paid_at timestamptz;
alter table ad_requests add column if not exists amount_paid_cents int;
alter table ad_requests add column if not exists payment_ref text;

comment on column ad_requests.paid_at is
  'When Stella confirmed the money arrived. approve_ad() refuses '
  'without it unless it is explicitly told the placement is free. '
  'Jammy takes no card details and stores none: payment happens in '
  'Stripe, or a bank transfer, or cash, and this records that it '
  'happened. payment_ref is whatever she can find it by later.';

-- ------------------------------------------------------------
--  2. Submitting, without an account and without a deploy
--
--  SECURITY DEFINER and granted to anon, because the whole point
--  is that a venue with no Jammy account can ask. That makes this
--  the only unauthenticated write in the entire database, so it
--  does its own validating and its own rate limiting, and it
--  writes exactly one row into exactly one table with a status it
--  chooses itself. A submission can never arrive already approved.
-- ------------------------------------------------------------
create or replace function submit_ad_request(
  p_business text,
  p_contact_email text,
  p_kind text,
  p_headline text,
  p_body text,
  p_plan text,
  p_price_cents int,
  p_contact_name text default null,
  p_cta_label text default 'Learn more',
  p_cta_url text default null,
  p_target_city text default null,
  p_target_genres text[] default '{}',
  p_target_instruments text[] default '{}',
  p_note text default null
)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  new_id uuid;
  recent int;
begin
  --  Validate here, not in the browser. The browser form is a
  --  convenience; this is the door.
  if coalesce(btrim(p_business), '') = '' then
    raise exception 'Tell us the name of the business.';
  end if;
  if p_contact_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'That email address does not look right.';
  end if;
  if p_kind not in ('venue','brand') then
    raise exception 'A placement is either a venue listing or a brand placement.';
  end if;
  if char_length(btrim(coalesce(p_headline,''))) < 3 then
    raise exception 'Add a headline.';
  end if;
  if char_length(btrim(coalesce(p_body,''))) < 20 then
    raise exception 'Add a little more detail so musicians know what you are offering.';
  end if;
  if char_length(p_headline) > 100 or char_length(p_body) > 400 then
    raise exception 'That is longer than a placement can be.';
  end if;
  if p_price_cents is null or p_price_cents < 0 or p_price_cents > 1000000 then
    raise exception 'That price does not look right.';
  end if;
  --  A link people will tap has to be a link, and has to be
  --  somewhere a browser will go.
  if p_cta_url is not null and btrim(p_cta_url) <> ''
     and p_cta_url !~* '^https?://' then
    raise exception 'The button link has to start with http:// or https://';
  end if;

  --  Rate limit. The only unauthenticated write in the database is
  --  worth protecting from somebody with a loop: five from one
  --  address an hour, and twenty from everybody an hour, is far
  --  more than a real venue needs and far less than a script wants.
  select count(*) into recent from ad_requests
   where lower(contact_email) = lower(p_contact_email)
     and created_at > now() - interval '1 hour';
  if recent >= 5 then
    raise exception 'That is a lot of requests from one address. Email contact@jammy.social instead.';
  end if;
  select count(*) into recent from ad_requests
   where created_at > now() - interval '1 hour';
  if recent >= 20 then
    raise exception 'We are getting a lot of requests right now — please try again shortly.';
  end if;

  insert into ad_requests (
    business, contact_email, contact_name, kind,
    headline, body, cta_label, cta_url,
    plan, price_cents, target_city, target_genres, target_instruments, note,
    status)
  values (
    btrim(p_business), lower(btrim(p_contact_email)), nullif(btrim(coalesce(p_contact_name,'')),''), p_kind,
    btrim(p_headline), btrim(p_body), coalesce(nullif(btrim(p_cta_label),''),'Learn more'),
    nullif(btrim(coalesce(p_cta_url,'')),''),
    p_plan, p_price_cents, nullif(btrim(coalesce(p_target_city,'')),''),
    coalesce(p_target_genres,'{}'), coalesce(p_target_instruments,'{}'),
    nullif(btrim(coalesce(p_note,'')),''),
    --  Chosen here, never passed in. A request cannot arrive live.
    'pending')
  returning id into new_id;

  return new_id;
end $$;

revoke all on function submit_ad_request(text,text,text,text,text,text,int,text,text,text,text,text[],text[],text) from public;
grant execute on function submit_ad_request(text,text,text,text,text,text,int,text,text,text,text,text[],text[],text)
  to anon, authenticated;

-- ------------------------------------------------------------
--  3. The desk
--
--  One row per request with everything a decision needs on it, so
--  the moderator screen is one call and not six.
-- ------------------------------------------------------------
create or replace function ad_queue(p_status text default 'pending')
returns table (
  id uuid, business text, contact_email text, contact_name text, kind text,
  headline text, body text, cta_label text, cta_url text, image_path text,
  plan text, price_cents int, target_city text,
  target_genres text[], target_instruments text[], note text,
  status text, decline_reason text,
  paid_at timestamptz, amount_paid_cents int, payment_ref text,
  starts_at timestamptz, ends_at timestamptz, created_at timestamptz
)
language sql stable security definer set search_path = public, extensions as $$
  select r.id, r.business, r.contact_email, r.contact_name, r.kind,
         r.headline, r.body, r.cta_label, r.cta_url, r.image_path,
         r.plan, r.price_cents, r.target_city,
         r.target_genres, r.target_instruments, r.note,
         r.status, r.decline_reason,
         r.paid_at, r.amount_paid_cents, r.payment_ref,
         r.starts_at, r.ends_at, r.created_at
    from ad_requests r
   where is_staff()
     and (p_status = 'all' or r.status = p_status)
   order by r.created_at desc
   limit 200;
$$;

revoke all on function ad_queue(text) from public;
grant execute on function ad_queue(text) to authenticated;

--  How many are waiting, for a badge. Cheap enough to call often.
create or replace function ad_queue_count()
returns int language sql stable security definer set search_path = public, extensions as $$
  select case when is_staff()
           then (select count(*)::int from ad_requests where status = 'pending')
           else 0 end;
$$;
revoke all on function ad_queue_count() from public;
grant execute on function ad_queue_count() to authenticated;

-- ------------------------------------------------------------
--  4. Taking the money
-- ------------------------------------------------------------
create or replace function mark_ad_paid(
  req uuid, cents int default null, ref text default null)
returns timestamptz
language plpgsql security definer set search_path = public, extensions as $$
declare r ad_requests%rowtype;
begin
  if not is_staff() then raise exception 'not authorised'; end if;
  select * into r from ad_requests where id = req;
  if not found then raise exception 'no such request'; end if;
  if r.status in ('declined','ended') then
    raise exception 'that request is closed';
  end if;

  update ad_requests
     set paid_at = now(),
         amount_paid_cents = coalesce(cents, r.price_cents),
         payment_ref = nullif(btrim(coalesce(ref,'')),''),
         status = case when status = 'pending' then 'approved' else status end,
         reviewed_by = (select auth.uid()), reviewed_at = now()
   where id = req;
  return now();
end $$;
revoke all on function mark_ad_paid(uuid, int, text) from public;
grant execute on function mark_ad_paid(uuid, int, text) to authenticated;

--  Paid by mistake, or refunded.
create or replace function unmark_ad_paid(req uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_staff() then raise exception 'not authorised'; end if;
  update ad_requests set paid_at = null, amount_paid_cents = null, payment_ref = null,
         status = case when status = 'approved' then 'pending' else status end
   where id = req;
end $$;
revoke all on function unmark_ad_paid(uuid) from public;
grant execute on function unmark_ad_paid(uuid) to authenticated;

-- ------------------------------------------------------------
--  5. Saying no, and stopping one early
-- ------------------------------------------------------------
create or replace function decline_ad(req uuid, reason text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_staff() then raise exception 'not authorised'; end if;
  update ad_requests
     set status='declined', decline_reason = nullif(btrim(coalesce(reason,'')),''),
         reviewed_by=(select auth.uid()), reviewed_at=now()
   where id = req and status not in ('live');
  if not found then
    raise exception 'that request is already live — end it instead of declining it';
  end if;
end $$;
revoke all on function decline_ad(uuid, text) from public;
grant execute on function decline_ad(uuid, text) to authenticated;

--  Pull a live placement. Takes it out of the feed immediately;
--  the request is kept, because the money and the decision are a
--  record even once the ad is gone.
create or replace function end_ad(req uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare r ad_requests%rowtype;
begin
  if not is_staff() then raise exception 'not authorised'; end if;
  select * into r from ad_requests where id = req;
  if not found then raise exception 'no such request'; end if;

  update ads a set active = false, ends_at = least(coalesce(a.ends_at, now()), now())
    from advertisers adv
   where a.advertiser_id = adv.id
     and adv.name = r.business
     and a.headline = r.headline
     and a.active;

  update ad_requests set status='ended', ends_at = now() where id = req;
end $$;
revoke all on function end_ad(uuid) from public;
grant execute on function end_ad(uuid) to authenticated;

-- ------------------------------------------------------------
--  6. Approving — now with the money step in front of it
--
--  Recreated rather than altered so the paid check cannot be
--  bypassed by calling the old one: there is only ever one.
--  `allow_unpaid` exists because Stella will want to run a
--  placement for a friend's venue for nothing, and the honest way
--  to do that is to say so, not to leave the door open.
-- ------------------------------------------------------------
drop function if exists approve_ad(uuid, int);

create or replace function approve_ad(
  req uuid, weeks int default 1, allow_unpaid boolean default false)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  r ad_requests%rowtype;
  new_id uuid;
begin
  if not is_staff() then raise exception 'not authorised'; end if;
  select * into r from ad_requests where id = req;
  if not found then raise exception 'no such request'; end if;

  if r.status = 'live' then
    raise exception 'that placement is already running';
  end if;
  if r.status in ('declined','ended') then
    raise exception 'that request is closed';
  end if;

  --  "I want to get paid before it goes up."
  if r.paid_at is null and not allow_unpaid then
    raise exception 'Nobody has paid for this yet. Mark it paid first, or approve it as a free placement.';
  end if;

  if weeks is null or weeks < 1 or weeks > 52 then
    raise exception 'A placement runs between one and fifty-two weeks.';
  end if;

  insert into advertisers (name, kind, contact_email)
  values (r.business, r.kind, r.contact_email)
  on conflict do nothing;

  insert into ads (advertiser_id, headline, body, cta_label, cta_url, image_path,
                   target_cities, target_genres, target_instruments,
                   cpm_cents, starts_at, ends_at, active)
  values ((select id from advertisers where name = r.business limit 1),
          r.headline, r.body, r.cta_label, coalesce(r.cta_url,''), r.image_path,
          case when r.target_city is null then null else array[r.target_city] end,
          r.target_genres, r.target_instruments,
          0, now(), now() + (weeks || ' weeks')::interval, true)
  returning id into new_id;

  update ad_requests
     set status='live', starts_at=now(), ends_at=now() + (weeks || ' weeks')::interval,
         reviewed_by=(select auth.uid()), reviewed_at=now()
   where id = req;

  return new_id;
end $$;

revoke all on function approve_ad(uuid, int, boolean) from public;
grant execute on function approve_ad(uuid, int, boolean) to authenticated;

-- ------------------------------------------------------------
--  7. "Am I staff?"
--
--  The app needs to know whether to draw the desk at all, and
--  inferring it from ad_queue_count() does not work: zero is
--  ambiguous — staff with an empty queue look exactly like
--  everybody else — so a moderator with nothing waiting would
--  never see her own console.
--
--  is_staff() already exists and is security definer; it simply
--  was not callable from outside. It answers about the CALLER and
--  takes no argument, so it cannot be used to ask about anybody
--  else.
-- ------------------------------------------------------------
grant execute on function is_staff() to authenticated;

commit;

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare n int; def text;
begin
  select count(*) into n from information_schema.columns
   where table_name='ad_requests' and column_name='paid_at';
  if n <> 1 then raise exception 'ad_requests.paid_at was not added'; end if;

  --  exactly one approve_ad, or the unpaid check can be walked past
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public' and p.proname='approve_ad';
  if n <> 1 then
    raise exception 'there are % versions of approve_ad() — the old one skips the payment check', n;
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public' and p.proname='approve_ad';
  if def !~ 'paid_at is null' then
    raise exception 'approve_ad() does not check that anybody has paid';
  end if;
  if def !~ 'is_staff' then
    raise exception 'approve_ad() is definer and does not check is_staff — anybody could publish an ad';
  end if;

  --  every one of these runs as the owner, so every one of them
  --  has to ask who is calling
  foreach def in array array['ad_queue','ad_queue_count','mark_ad_paid',
                             'unmark_ad_paid','decline_ad','end_ad'] loop
    if (select pg_get_functiondef(p.oid) from pg_proc p
          join pg_namespace ns on ns.oid=p.pronamespace
         where ns.nspname='public' and p.proname=def) !~ 'is_staff' then
      raise exception '%() is security definer and does not check is_staff()', def;
    end if;
  end loop;

  --  the one unauthenticated write in the database
  if not has_function_privilege('anon',
       'public.submit_ad_request(text,text,text,text,text,text,int,text,text,text,text,text[],text[],text)',
       'execute') then
    raise exception 'a venue with no account cannot submit a request, which is the whole point';
  end if;
  select pg_get_functiondef(p.oid) into def from pg_proc p
    join pg_namespace ns on ns.oid=p.pronamespace
   where ns.nspname='public' and p.proname='submit_ad_request';
  if def !~ '''pending''' then
    raise exception 'submit_ad_request() does not force the status — a request could arrive live';
  end if;
  if def !~ 'interval ''1 hour''' then
    raise exception 'submit_ad_request() has no rate limit, and anybody on earth can call it';
  end if;

  if not has_function_privilege('authenticated', 'public.is_staff()', 'execute') then
    raise exception 'the app cannot ask whether it is staff, so the desk never appears';
  end if;
  if has_function_privilege('anon', 'public.ad_queue(text)', 'execute') then
    raise exception 'a signed-out stranger can read the ad queue';
  end if;

  raise notice 'OK — a venue can ask, Stella can vet, charge, and only then publish.';
end $$;
