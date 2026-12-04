--  THE AD DESK: a venue asks, Stella vets, charges, then publishes.
--
--  Stella: "I want people to be able to submit ads, companies, that
--  is, directly to me, Stella Saleh, so that I can audit them
--  before going on the app... if there's a way for me to vet each
--  ad, to charge a price, to get paid before it goes up."
--
--  The part worth testing hardest is the word BEFORE.
\pset tuples_only on
\pset format unaligned
delete from ads; delete from advertisers; delete from ad_requests;

create or replace function t(label text, got boolean) returns text
language sql immutable as $$ select case when got then 'PASS  ' else 'FAIL  ' end || label $$;

-- ------------------------------------------------------------
--  1. A venue with NO ACCOUNT can ask
-- ------------------------------------------------------------
set role anon;
select t('a venue with no Jammy account can submit a request',
  submit_ad_request(
    p_business => 'The Sinclair', p_contact_email => 'book@sinclair.test',
    p_kind => 'venue', p_headline => 'Open Tuesday slots',
    p_body => 'We have Tuesday nights free for local bands through the spring. Short sets, paid.',
    p_plan => 'venue_week', p_price_cents => 4000) is not null);
reset role;

select t('and it arrives PENDING, never live',
  (select status = 'pending' from ad_requests));
select t('and nobody has paid for it',
  (select paid_at is null from ad_requests));

-- ------------------------------------------------------------
--  2. The door validates, because the form is only a convenience
-- ------------------------------------------------------------
set role anon;
do $$
declare bad int := 0;
  procedure_label text;
begin
  --  a bad email
  begin perform submit_ad_request('X','not-an-email','venue','Hi',
    'This is a long enough body to pass the length check easily.','venue_week',4000);
  exception when others then bad := bad + 1; end;
  --  a kind that is not a kind
  begin perform submit_ad_request('X','a@b.co','sponsorship','Hi',
    'This is a long enough body to pass the length check easily.','venue_week',4000);
  exception when others then bad := bad + 1; end;
  --  a button link that is not a link
  begin perform submit_ad_request('X','a@b.co','venue','Hi',
    'This is a long enough body to pass the length check easily.','venue_week',4000,
    null,'Go','javascript:alert(1)');
  exception when others then bad := bad + 1; end;
  --  a price somebody typed badly
  begin perform submit_ad_request('X','a@b.co','venue','Hi',
    'This is a long enough body to pass the length check easily.','venue_week',-500);
  exception when others then bad := bad + 1; end;
  raise notice '%', case when bad = 4 then 'PASS  ' else 'FAIL  ' end
    || 'bad submissions are refused at the door (' || bad || ' of 4)';
end $$;
reset role;

-- ------------------------------------------------------------
--  3. An ordinary member is not staff and cannot run the business
-- ------------------------------------------------------------
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000002';
select t('an ordinary member sees nothing in the queue',
  (select count(*) = 0 from ad_queue('all')));
select t('and their waiting-count is zero, not the real one',
  ad_queue_count() = 0);
do $$
declare blocked int := 0;
begin
  begin perform approve_ad((select id from ad_requests limit 1), 1, true);
  exception when others then blocked := blocked + 1; end;
  begin perform mark_ad_paid((select id from ad_requests limit 1));
  exception when others then blocked := blocked + 1; end;
  begin perform decline_ad((select id from ad_requests limit 1), 'no');
  exception when others then blocked := blocked + 1; end;
  begin perform end_ad((select id from ad_requests limit 1));
  exception when others then blocked := blocked + 1; end;
  raise notice '%', case when blocked = 4 then 'PASS  ' else 'FAIL  ' end
    || 'and cannot approve, charge, decline or end anything (' || blocked || ' of 4)';
end $$;
reset role;

-- ------------------------------------------------------------
--  4. Stella is staff
-- ------------------------------------------------------------
insert into staff (user_id) values ('11110000-0000-0000-0000-000000000001')
  on conflict do nothing;

set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';
select t('Stella sees the request waiting',
  (select count(*) = 1 from ad_queue('pending')));
select t('and the count says one',
  ad_queue_count() = 1);
select t('with everything a decision needs on the row',
  (select business = 'The Sinclair' and price_cents = 4000
          and headline = 'Open Tuesday slots' from ad_queue('pending')));

-- ------------------------------------------------------------
--  5. AN UNPAID AD CANNOT GO UP. This is the whole point.
-- ------------------------------------------------------------
do $$
declare refused boolean := false;
begin
  begin perform approve_ad((select id from ad_requests limit 1), 1);
  exception when others then refused := true; end;
  raise notice '%', case when refused then 'PASS  ' else 'FAIL  ' end
    || 'approving an UNPAID placement is refused';
end $$;

select t('and nothing reached the feed',
  (select count(*) = 0 from ads));

-- ------------------------------------------------------------
--  6. Paid, then published
-- ------------------------------------------------------------
select t('marking it paid works',
  mark_ad_paid((select id from ad_requests limit 1), 4000, 'stripe_abc') is not null);
select t('and the request records what was paid and how to find it',
  (select amount_paid_cents = 4000 and payment_ref = 'stripe_abc'
     from ad_queue('all')));
select t('NOW it can be approved',
  approve_ad((select id from ad_requests limit 1), 2) is not null);
reset role;
select t('and it is live in the feed',
  (select count(*) = 1 from ads where active));
select t('for the number of weeks that was asked for',
  (select ends_at::date = (now() + interval '2 weeks')::date from ads where active));
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';
select t('and the request says live',
  (select status = 'live' from ad_queue('all')));

-- ------------------------------------------------------------
--  7. Approving the same thing twice does not run it twice
-- ------------------------------------------------------------
do $$
declare refused boolean := false;
begin
  begin perform approve_ad((select id from ad_requests limit 1), 1);
  exception when others then refused := true; end;
  raise notice '%', case when refused then 'PASS  ' else 'FAIL  ' end
    || 'approving one that is already running is refused';
end $$;

-- ------------------------------------------------------------
--  8. Pulling it
-- ------------------------------------------------------------
select end_ad((select id from ad_requests where business='The Sinclair'));
select t('ending it marks the request ended',
  (select status = 'ended' from ad_queue('all') where business = 'The Sinclair'));
reset role;
select t('and it is out of the feed',
  (select count(*) = 0 from ads where active));
set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';
select t('and the record of it is kept',
  (select count(*) = 1 from ad_queue('all')));
reset role;

-- ------------------------------------------------------------
--  9. A free placement, said out loud
-- ------------------------------------------------------------
set role anon;
select t('a second venue asks',
  submit_ad_request('Lilypad','hi@lilypad.test','venue','Sunday sessions',
    'Open jam every Sunday afternoon, all levels welcome, no cover charge at all.',
    'venue_week', 0) is not null);
reset role;

set role app_user;
set request.jwt.claim.sub = '11110000-0000-0000-0000-000000000001';
select t('and a free one goes up only when it is called free',
  approve_ad((select id from ad_requests where business='Lilypad'), 1, true) is not null);
reset role;
