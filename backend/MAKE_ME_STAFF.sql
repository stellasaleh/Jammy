-- ============================================================
--  MAKE_ME_STAFF.sql
--
--  Run the first query. Read it. Then run the second.
--  Takes about thirty seconds.
--
--  Being "staff" is what makes the ad desk appear on your profile
--  and the report queue visible. Nobody else gets either, and the
--  server refuses every one of those calls for anybody who is not
--  on this list — so this is the one row that turns Jammy's
--  moderation on for you.
--
--  MODERATOR.sql had this as job 1. The check says it did not
--  take. It may simply have been run before your account existed:
--  there is nothing to add to the list until you have signed in
--  at least once.
-- ============================================================


-- ---- 1. WHO IS STAFF RIGHT NOW, AND WHAT IS YOUR EMAIL ----
--
--  Run this on its own first. It prints every account, whether it
--  is staff, and the email it signed up with. Find your row.

select
  u.email                                   as "email",
  coalesce(p.display_name, '(no name yet)') as "name",
  coalesce('@' || p.handle, '(no handle)')  as "handle",
  case when s.user_id is null then 'no' else 'YES — staff' end as "staff?"
from auth.users u
left join profiles p on p.id = u.id
left join staff    s on s.user_id = u.id
order by u.created_at;


-- ---- 2. MAKE YOURSELF STAFF ----
--
--  Put YOUR email from the list above between the quotes, then run
--  just this statement.
--
--  Matching on email rather than on name or handle on purpose:
--  an email is unique and is the one thing you cannot mistype
--  without it simply failing, whereas a name can match two people
--  and a handle can be changed later.

insert into staff (user_id)
select id from auth.users
 where lower(email) = lower('PUT_YOUR_EMAIL_HERE@example.com')
on conflict do nothing;


-- ---- 3. CHECK IT WORKED ----
--
--  Should print one row saying YES.

select
  u.email                      as "email",
  'YES — staff'                as "staff?"
from staff s join auth.users u on u.id = s.user_id;
