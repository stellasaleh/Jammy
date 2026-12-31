-- ============================================================
--  MODERATOR.sql — Stella's console
--
--  This is NOT a migration. Do not run the whole file.
--
--  It is a set of separate, numbered jobs. Open the Supabase SQL
--  editor, paste ONE of them, change the bits in <angle brackets>,
--  and run it. Save the ones you use often as snippets so they are
--  one click next time.
--
--  WHY HERE AND NOT IN THE APP
--
--  Anything built into Jammy ships to every phone, and the only
--  thing standing between a tester and it is a role check. That is
--  exactly what went wrong with the "Ad requests" panel, which sat
--  at the bottom of everybody's settings. The Supabase dashboard
--  already exists, costs nothing, and only you can sign in.
--
--  BEFORE ANYTHING ELSE
--
--  Turn on two-factor authentication on your Supabase account.
--  That login is the master key to every account, message and
--  recording on Jammy. It is five minutes and it is the single
--  most valuable thing on this page.
--
--  Never paste your service_role key into the app, a web page, or
--  a message. It ignores every rule in the database.
-- ============================================================


-- ------------------------------------------------------------
--  1. MAKE YOURSELF STAFF
--
--  Nobody is staff right now, including you — so approve_ad()
--  would refuse you too. That is deliberate: better empty than
--  handing anybody a console before it is needed.
--
--  Run this when you are ready to start approving ads. Change the
--  handle to yours if it is different.
-- ------------------------------------------------------------
insert into staff (user_id, role)
select id, 'admin' from profiles where handle = 'stella'
on conflict (user_id) do nothing;

--  check it worked — should show one row, you
select p.handle, p.display_name, s.role
  from staff s join profiles p on p.id = s.user_id;


-- ------------------------------------------------------------
--  2. REPORTS NOW LIVE IN THE APP
--
--  Since 51_moderation.sql, reports are reviewed in Jammy itself:
--  You -> Settings -> Safety queue. It shows only on staff
--  accounts, and every button behind it checks is_staff() on the
--  server, so a member who found it would be refused.
--
--  There you can see each case with a copy of what was reported,
--  every report about it, and the person's history; remove it;
--  warn, suspend (1 to 365 days) or ban the person; dismiss it;
--  send support resources; decide appeals. Everyone involved is
--  told the outcome automatically.
--
--  Do NOT decide cases by editing tables here. The functions in
--  the app keep the audit log, the notices and the appeal rights
--  in step; an UPDATE typed here skips all three.
--
--  The jobs below only READ, for when the app is not to hand.
-- ------------------------------------------------------------
--  what is waiting, worst first
select c.created_at, c.priority, c.target_kind, c.label, c.reasons,
       (select count(*) from reports r where r.case_id = c.id) as reports,
       p.handle as about
  from mod_cases c left join profiles p on p.id = c.target_owner
 where c.status = 'open'
 order by c.priority, c.created_at;

--  everything ever decided about one person
select m.created_at, m.action, m.rule, m.until, m.user_message, m.internal_note,
       m.reversed_at, mo.handle as by
  from mod_actions m
  left join profiles mo on mo.id = m.moderator_id
 where m.user_id = (select id from profiles where handle = '<handle>')
 order by m.created_at desc;

--  appeals waiting
select a.created_at, a.side, a.reason, m.action, m.rule
  from appeals a join mod_actions m on m.id = a.action_id
 where a.status = 'open' order by a.created_at;


-- ------------------------------------------------------------
--  3 to 5. (Retired. Deciding, suspending and lifting are in the
--  app now, for the reason above.)
-- ------------------------------------------------------------


-- ------------------------------------------------------------
--  6. ADS WAITING FOR YOU
--
--  These come from the form on advertise.html, through the
--  ad-request function. Nothing here is visible to anybody until
--  you approve it.
-- ------------------------------------------------------------
select id, created_at, business, contact_name, contact_email,
       kind, plan, price_cents / 100.0 as price_dollars,
       headline, body, cta_label, cta_url, image_path,
       target_city, target_radius_miles, target_genres, note
  from ad_requests
 where status = 'pending'
 order by created_at;


-- ------------------------------------------------------------
--  7. APPROVE ONE
--
--  ALWAYS through approve_ad(). Never by editing the tables by
--  hand. This is the one path that records who approved it and
--  when, and that always sets an end date — a hand-made row has
--  neither, and an ad with no end date runs until a user tells you.
--
--  The second number is how many weeks it runs.
--
--  BEFORE YOU RUN IT: open the cta_url yourself and look at the
--  image. An ad is the one place in Jammy where you are vouching
--  for a stranger's content to every person using it.
-- ------------------------------------------------------------
select approve_ad('<request id>', 2);     -- two weeks

--  decline instead, with a reason you would be happy for them to read
update ad_requests
   set status = 'declined',
       decline_reason = '<why>',
       reviewed_by = (select id from profiles where handle = 'stella'),
       reviewed_at = now()
 where id = '<request id>';


-- ------------------------------------------------------------
--  8. WHAT IS RUNNING, AND STOPPING IT
-- ------------------------------------------------------------
select a.id, adv.name as advertiser, a.headline,
       a.starts_at, a.ends_at, a.active,
       coalesce(sum(d.impressions), 0) as shown,
       coalesce(sum(d.clicks), 0)      as clicks
  from ads a
  join advertisers adv on adv.id = a.advertiser_id
  left join ad_daily d on d.ad_id = a.id
 group by a.id, adv.name
 order by a.starts_at desc;

--  stop one immediately
update ads set active = false where id = '<ad id>';


-- ------------------------------------------------------------
--  9. WHAT TO SEND AN ADVERTISER AT THE END
-- ------------------------------------------------------------
select * from ad_report('<ad id>');


-- ============================================================
--  ONE THING STANDS BETWEEN APPROVING AN AD AND PEOPLE SEEING IT
--
--  The server side is finished and correct. approve_ad() writes a
--  real ad with an end date, and ads_for_me() serves it — targeted
--  by city, genre and instrument, only while it is active and in
--  date. It runs with elevated rights (06_lockdown.sql) so it can
--  read the ads tables, which are otherwise closed to everybody,
--  and it returns only what is printed on the card: headline,
--  body, button, sponsor name. Never a contact email, never a
--  budget, never anyone else's profile.
--
--  Verified here by approving one and asking for it as an ordinary
--  signed-in member: it comes back.
--
--  THE GAP IS THE APP. It never calls ads_for_me(), so nothing is
--  ever asked for and nothing is ever shown.
--
--  That is deliberate for now. You are testing with real people in
--  an app you have just cleared of every invented post — sponsored
--  content is the last thing that should appear in it this week.
--
--  When a venue has actually paid, say so and I will wire the app
--  to ask for ads. It is a small change and it is the only one
--  left.
-- ============================================================
