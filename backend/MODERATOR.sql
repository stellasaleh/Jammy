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
--  2. WHAT HAS BEEN REPORTED
--
--  Run this once a day while people are testing. Reports arrive
--  silently — nothing emails you — so looking is the only way to
--  know.
--
--  'minor' is the most serious reason and sorts first. Anything
--  involving a child is the one category where you act first and
--  think afterwards: suspend the account and then look.
-- ------------------------------------------------------------
select r.id,
       r.created_at,
       r.reason,
       r.note,
       reporter.handle  as reported_by,
       target.handle    as about,
       target.display_name,
       target.is_banned,
       r.target_post,
       r.target_message
  from reports r
  left join profiles reporter on reporter.id = r.reporter_id
  left join profiles target   on target.id   = r.target_user
 where r.status = 'open'
 order by (r.reason = 'minor') desc, r.created_at;


-- ------------------------------------------------------------
--  3. LOOK AT WHAT WAS REPORTED
--
--  Paste the id from the report above.
-- ------------------------------------------------------------
--  the post, if it was a post
select p.id, p.created_at, p.body, p.tag, p.media_path, au.handle as author
  from posts p join profiles au on au.id = p.author_id
 where p.id = '<post id>';

--  the message, if it was a message
select m.id, m.created_at, m.body, m.clip_label, s.handle as sender
  from messages m join profiles s on s.id = m.sender_id
 where m.id = '<message id>';

--  everything that person has posted lately
select p.created_at, p.tag, p.body
  from posts p join profiles pr on pr.id = p.author_id
 where pr.handle = '<handle>'
 order by p.created_at desc
 limit 25;


-- ------------------------------------------------------------
--  4. DECIDE
--
--  Every report ends as one of these two. Leaving it 'open' means
--  it shows up in job 2 for ever and you stop trusting the list.
-- ------------------------------------------------------------
--  nothing wrong, or already handled another way
update reports set status = 'dismissed' where id = '<report id>';

--  you acted on it
update reports set status = 'actioned'  where id = '<report id>';


-- ------------------------------------------------------------
--  5. SUSPEND AN ACCOUNT
--
--  is_banned hides them from Discover, from search, from the feed
--  and from the radio. Their account and their data stay — this is
--  reversible, and reversible is the right default when you are
--  deciding alone and quickly.
--
--  Deleting somebody's account is NOT done from here. If it ever
--  has to happen, tell me and we will do it properly, because it
--  cannot be undone.
-- ------------------------------------------------------------
update profiles set is_banned = true  where handle = '<handle>';

--  and to lift it
update profiles set is_banned = false where handle = '<handle>';

--  who is currently suspended
select handle, display_name, city from profiles where is_banned;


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
