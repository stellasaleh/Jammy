/*  Reports, review, decisions, notices and appeals.
    51_moderation.sql on the WHOLE of Jammy's schema (01 to 50, as
    on Supabase), so every table it touches is the real one.

    Stella, 30 Dec: "fix the backend for the reporting tech so that
    I as the owner can review reports and proceed. No gaps are
    allowed ever! use standards set by apps like facebook,
    instagram, and strava" */
const fs = require("fs"), path = require("path");
const { startFull } = require("./fullschema");
const { BACKEND } = require("./pgtest");

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + String(extra).slice(0, 600) : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };
const J = (s) => JSON.parse(s);

const db = startFull(50);
const SQL51 = fs.readFileSync(path.join(BACKEND, "51_moderation.sql"), "utf8");
try {
  const stella = db.user("stella");     // staff
  const amy = db.user("amy", { email: "Amy.Lee+jam@gmail.com" });   // posts things that get reported
  const ben = db.user("ben");           // reports things
  const cal = db.user("cal");           // reports things too
  const dee = db.user("dee");           // a bystander
  const old = db.user("oldban");        // banned by hand before 51
  db.sql(`update profiles set is_banned = true where id = '${old}'`);

  //  A report filed the old way, before 51 exists.
  const oldPost = db.sql(`insert into posts(author_id, body) values ('${amy}', 'old post') returning id`);
  db.sql(`insert into reports(reporter_id, target_user, target_post, reason, note) values
          ('${ben}', '${amy}', '${oldPost}', 'spam', 'filed before 51'),
          ('${cal}', '${amy}', null, 'fake', 'closed before 51')`);
  db.sql(`update reports set status = 'dismissed' where note = 'closed before 51'`);

  console.log("\nINSTALLING 51");
  const i1 = tries(() => db.sql(SQL51));
  ok(!i1.err, "51_moderation.sql installs on the full schema", i1.err);
  const i2 = tries(() => db.sql(SQL51));
  ok(!i2.err, "and can be run a second time without harm", i2.err);
  ok(db.sql(`select count(*) from mod_cases`) === "2", "the two reports from before 51 became two cases, once each",
     db.sql(`select count(*) from mod_cases`));
  ok(db.sql(`select count(*) from mod_cases where status = 'open' and target_kind = 'post' and target_id = '${oldPost}'`) === "1",
     "the open one is in the queue, about the post it named");
  ok(db.sql(`select count(*) from reports where case_id is null`) === "0", "every old report is attached to a case");
  ok(db.sql(`select kind from account_restrictions where user_id = '${old}'`) === "banned",
     "a ban made by hand before 51 is on record as a ban");
  ok(db.sql(`select count(*) from cron.job where jobname in ('mod-lift-expired','mod-retention')`) === "2",
     "suspension expiry and retention are scheduled, once each");
  db.sql(`insert into staff(user_id, role) values ('${stella}', 'admin')`);

  //  Things to report.
  const post = db.sql(`insert into posts(author_id, body, media_path) values ('${amy}', 'buy followers here', '${amy}/p1.jpg') returning id`);
  db.sql(`insert into storage.objects(bucket_id, name, owner) values
          ('jammy-media', '${amy}/p1.jpg', '${amy}'), ('jammy-media', '${amy}/other.jpg', '${amy}')`);
  const conv = db.sql(`insert into conversations(kind) values ('dm') returning id`);
  db.sql(`insert into conversation_members(conversation_id, user_id) values ('${conv}', '${amy}'), ('${conv}', '${ben}')`);
  const msgs = [];
  db.sql(`alter table messages disable trigger messages_rate; alter table messages disable trigger messages_new_account_limit`);
  for (let i = 1; i <= 13; i++) {
    msgs.push(db.sql(`insert into messages(conversation_id, sender_id, body, created_at)
      values ('${conv}', '${i % 2 ? amy : ben}', 'line ${i}', now() - interval '${100 - i} minutes') returning id`));
  }
  db.sql(`alter table messages enable trigger messages_rate; alter table messages enable trigger messages_new_account_limit`);
  const badMsg = msgs[12];

  console.log("\nREPORTING");
  let r = tries(() => J(db.as(ben, `select file_report('post', '${post}', 'scam', 'asks for money')`)));
  ok(!r.err && r.out.case_id && !r.out.already && !r.out.urgent, "a member can report a post, and gets a case back", r.err || JSON.stringify(r.out));
  const postCase = r.out && r.out.case_id;
  ok(db.sql(`select evidence->'row'->>'body' from mod_cases where id = '${postCase}'`) === "buy followers here",
     "the post is copied into the case at the moment it is reported");
  ok(db.sql(`select count(*) from moderation_holds where case_id = '${postCase}' and path = '${amy}/p1.jpg'`) === "1",
     "its photo is put on hold");
  ok(db.sql(`select title from safety_notices where user_id = '${ben}' and kind = 'report_received'`) === "We got your report",
     "the reporter is told the report arrived");
  ok(db.sql(`select count(*) from safety_notices where user_id = '${amy}'`) === "0",
     "the person reported is not told anything yet, and never who reported them");

  r = tries(() => J(db.as(ben, `select file_report('post', '${post}', 'spam')`)));
  ok(!r.err && r.out.already === true && r.out.case_id === postCase, "reporting the same thing twice is recognised, not duplicated", r.err || JSON.stringify(r.out));
  ok(db.sql(`select count(*) from reports where case_id = '${postCase}'`) === "1", "still one report from Ben");

  r = tries(() => J(db.as(cal, `select file_report('post', '${post}', 'hate')`)));
  ok(!r.err && r.out.case_id === postCase, "a second person's report joins the same case");
  ok(db.sql(`select array_to_string(reasons, ',') || ' ' || priority from mod_cases where id = '${postCase}'`) === "scam,hate 2",
     "both reasons are on the case, and it moves up to the worse one's priority");

  r = tries(() => db.as(amy, `select file_report('user', '${amy}', 'spam')`));
  ok(r.err && /own account/.test(r.err), "you cannot report yourself", r.err);
  r = tries(() => db.as(amy, `select file_report('post', '${post}', 'spam')`));
  ok(r.err && /That's yours/.test(r.err), "you cannot report your own post", r.err);
  r = tries(() => db.as(dee, `select file_report('message', '${badMsg}', 'harassment')`));
  ok(r.err && /own conversations/.test(r.err), "you cannot report a message in somebody else's conversation", r.err);
  r = tries(() => db.as(ben, `select file_report('post', gen_random_uuid(), 'spam')`));
  ok(r.err && /no longer on Jammy/.test(r.err), "reporting something that doesn't exist is refused plainly", r.err);
  r = tries(() => db.as(ben, `select file_report('nonsense', gen_random_uuid(), 'spam')`));
  ok(r.err && /Unknown kind/.test(r.err), "an unknown kind of thing is refused");
  r = tries(() => db.as(ben, `select file_report('user', '${amy}', 'made_up_reason')`));
  ok(!!r.err, "an unknown reason is refused");

  r = tries(() => J(db.as(ben, `select file_report('message', '${badMsg}', 'threat', 'said they know where I live')`)));
  ok(!r.err && r.out.urgent === true, "a threat in a message is reported, and flagged urgent for the app to show 911", r.err);
  const msgCase = r.out && r.out.case_id;
  const ctx = J(db.sql(`select evidence->'context' from mod_cases where id = '${msgCase}'`));
  ok(ctx.length === 11 && ctx[ctx.length - 1].body === "line 13" && ctx[0].body === "line 3",
     "the reported message and the ten before it are kept, in order", JSON.stringify(ctx.map(c => c.body)));
  ok(db.sql(`select priority from mod_cases where id = '${msgCase}'`) === "1", "threats are top priority");

  //  An older copy of the app, inserting straight into the table.
  r = tries(() => db.as(cal, `insert into reports(reporter_id, target_user, reason, note) values ('${cal}', '${amy}', 'harassment', 'from old app')`));
  ok(!r.err, "an older app's direct report still goes in", r.err);
  ok(db.sql(`select count(*) from mod_cases c join reports r on r.case_id = c.id
             where r.note = 'from old app' and c.target_kind = 'user' and c.target_id = '${amy}' and r.evidence is not null`) === "1",
     "and becomes a case about the person, with evidence, like any other");
  r = tries(() => db.as(cal, `insert into reports(reporter_id, target_user, reason) values ('${ben}', '${amy}', 'spam')`));
  ok(r.err || db.sql(`select count(*) from reports where reporter_id = '${ben}' and target_kind = 'user'`) === "0",
     "nobody can file a report in someone else's name");

  console.log("\nTHE EVIDENCE OUTLIVES THE CONTENT");
  db.sql(`delete from messages where id = '${badMsg}'`);
  ok(db.sql(`select count(*) from reports where case_id = '${msgCase}'`) === "1", "deleting the reported message does not delete the report");
  ok(db.sql(`select evidence->'row'->>'body' from mod_cases where id = '${msgCase}'`) === "line 13", "the copy of it is still in the case");
  r = tries(() => db.as(amy, `delete from storage.objects where name = '${amy}/p1.jpg' returning name`));
  ok(!r.err && r.out === "", "the author cannot delete a photo that is on hold", r.err || r.out);
  r = tries(() => db.as(amy, `delete from storage.objects where name = '${amy}/other.jpg' returning name`));
  ok(!r.err && r.out === `${amy}/other.jpg`, "but can still delete their other photos", r.err || r.out);

  console.log("\nNOBODY BUT STAFF SEES THE QUEUE");
  for (const [fn, what] of [["mod_queue()", "the queue"], [`mod_case_detail('${postCase}')`, "a case"], ["mod_appeals()", "appeals"],
                            [`mod_decide('${postCase}', 'dismiss')`, "deciding"], [`mod_find_user('amy')`, "looking people up"]]) {
    r = tries(() => db.as(ben, `select * from ${fn}`));
    ok(r.err && /not authorised/.test(r.err), `a member is refused ${what}`, r.err);
  }
  ok(db.as(ben, `select mod_counts()`) === "", "a member asking for the counts gets nothing");
  for (const t of ["reports", "mod_cases", "mod_actions", "account_restrictions", "banned_identities", "moderation_holds"]) {
    r = tries(() => db.as(ben, `select count(*) from ${t}`));
    ok(r.err || r.out === "0", `a member reads nothing from ${t} directly`, r.err || r.out);
  }
  r = tries(() => db.as(ben, `update reports set status = 'dismissed'`));
  ok(!!r.err, "a member cannot change a report", r.out);
  r = tries(() => db.as(stella, `update mod_actions set internal_note = 'x'`));
  ok(!!r.err, "nobody, staff included, can edit the audit log from the app");
  r = tries(() => db.anon(`select file_report('user', '${amy}', 'spam')`));
  ok(!!r.err, "signed-out visitors cannot report");

  console.log("\nTHE QUEUE");
  const counts = J(db.as(stella, `select mod_counts()`));
  ok(counts.open === 4 && counts.urgent === 1, "staff see how many cases are open and how many are urgent", JSON.stringify(counts));
  let q = db.as(stella, `select id || '|' || target_kind || '|' || priority from mod_queue('open')`).split("\n").map(l => l.split("|"));
  ok(q[0][0] === msgCase, "the threat is first in the queue", JSON.stringify(q));
  const detail = J(db.as(stella, `select mod_case_detail('${postCase}')`));
  ok(detail.reports.length === 2 && detail.reports.every(x => x.reporter) && detail.owner.handle && detail.still_up === true
     && detail.media.includes(`${amy}/p1.jpg`), "a case shows every report, who sent it, the owner, and the media",
     JSON.stringify(detail).slice(0, 400));

  console.log("\nREMOVE AND SUSPEND");
  r = tries(() => J(db.as(stella, `select mod_decide('${postCase}', 'action', true, 'suspend', 7, 'scam', 'Do not ask members for money.', 'second scam post this week')`)));
  ok(!r.err && r.out.status === "actioned" && r.out.removed === true, "staff remove the post and suspend Amy for 7 days", r.err);
  ok(db.sql(`select count(*) from posts where id = '${post}'`) === "0", "the post is gone from Jammy");
  ok(db.sql(`select is_banned from profiles where id = '${amy}'`) === "t", "Amy is hidden everywhere while suspended");
  ok(db.sql(`select round(extract(epoch from until - now()) / 86400) from account_restrictions where user_id = '${amy}'`) === "7",
     "the suspension ends in 7 days");
  ok(db.sql(`select count(*) from reports where case_id = '${postCase}' and status = 'actioned'`) === "2", "both reports are closed as actioned");
  ok(db.sql(`select string_agg(action, ',' order by action) from mod_actions where case_id = '${postCase}'`) === "remove,suspend",
     "the audit log has both actions");
  ok(db.sql(`select count(*) from mod_actions where case_id = '${postCase}' and moderator_id = '${stella}' and internal_note is not null`) === "2",
     "with who did it and the private note");
  const amyNotice = db.sql(`select body from safety_notices where user_id = '${amy}' and kind = 'action'`);
  ok(/removed your post/.test(amyNotice) && /suspended until/.test(amyNotice) && /Do not ask members for money/.test(amyNotice)
     && /within 30 days/.test(amyNotice) && !/ben|cal/i.test(amyNotice), "Amy is told what, why, until when, and how to appeal, never by whom", amyNotice);
  ok(db.sql(`select count(*) from safety_notices where kind = 'report_outcome' and user_id in ('${ben}', '${cal}')
             and title = 'We took action on your report'`) === "2", "both reporters are told action was taken");
  r = tries(() => db.as(stella, `select mod_decide('${postCase}', 'dismiss')`));
  ok(r.err && /already been decided/.test(r.err), "a case cannot be decided twice");

  console.log("\nA RESTRICTED ACCOUNT CAN READ BUT NOT ACT");
  for (const [what, q2] of [
    ["post", `insert into posts(author_id, body) values ('${amy}', 'hi')`],
    ["comment", `insert into post_comments(post_id, author_id, body) values ('${oldPost}', '${amy}', 'hi')`],
    ["message", `insert into messages(conversation_id, sender_id, body) values ('${conv}', '${amy}', 'hi')`],
    ["swipe", `insert into swipes(from_id, to_id, direction) values ('${amy}', '${dee}', 'yes')`],
    ["upload a track", `insert into tracks(owner_id, title, audio_path) values ('${amy}', 't', 'x')`],
    ["make a band", `insert into bands(name, created_by) values ('b', '${amy}')`],
  ]) {
    r = tries(() => db.as(amy, q2));
    ok(r.err && /restricted/.test(r.err), `Amy can't ${what} while suspended`, r.err);
  }
  let st = J(db.as(amy, `select my_account_status()`));
  ok(st.state === "suspended" && st.can_appeal === true && st.until && /removed your post/.test(st.message),
     "the app learns she is suspended, until when, why, and that she can appeal", JSON.stringify(st));
  const notices = db.as(amy, `select kind || '|' || can_appeal from my_safety_notices()`);
  ok(notices === "action|true", "her Support inbox has the notice, with an appeal button", notices);
  ok(db.as(amy, `select count(*) from profiles where id = '${amy}'`) === "1",
     "she can still read her own profile, so the app doesn't think she has no account");
  ok(db.as(ben, `select count(*) from profiles where id = '${amy}'`) === "0", "but nobody else can see her");
  r = tries(() => J(db.as(amy, `select file_report('user', '${dee}', 'spam')`)));
  ok(!r.err, "she can still report someone", r.err);
  r = tries(() => db.as(amy, `insert into blocks(blocker_id, blocked_id) values ('${amy}', '${dee}')`));
  ok(!r.err, "and still block someone", r.err);

  console.log("\nAPPEAL, AND GETTING IT RIGHT");
  const amyAction = db.sql(`select action_id from safety_notices where user_id = '${amy}' and kind = 'action'`);
  r = tries(() => db.as(ben, `select file_appeal('${amyAction}', 'let me')`));
  ok(r.err && /nothing to appeal/.test(r.err), "nobody else can appeal Amy's penalty", r.err);
  r = tries(() => db.as(amy, `select file_appeal('${amyAction}', 'It was a joke between friends')`));
  ok(!r.err, "Amy appeals", r.err);
  const appeal = r.out;
  r = tries(() => db.as(amy, `select file_appeal('${amyAction}', 'again')`));
  ok(r.err && /already asked/.test(r.err), "once per decision");
  const removeId = db.sql(`select id from mod_actions where case_id = '${postCase}' and action = 'remove'`);
  r = tries(() => db.as(amy, `select file_appeal('${removeId}', 'other half')`));
  ok(r.err && /already asked/.test(r.err), "including through the other half of the same decision", r.err);
  ok(J(db.as(stella, `select mod_counts()`)).appeals === 1, "staff see one appeal waiting");
  ok(db.as(stella, `select side || '|' || action || '|' || handle from mod_appeals('open')`) === `owner|suspend|${db.sql(`select handle from profiles where id = '${amy}'`)}`,
     "the appeal shows who, and what decision it is about");
  r = tries(() => J(db.as(stella, `select mod_decide_appeal('${appeal}', true, 'Sorry about that.', 'context made it clear')`)));
  ok(!r.err && r.out.status === "overturned" && r.out.restored === true, "staff overturn it", r.err || JSON.stringify(r.out));
  ok(db.sql(`select body from posts where id = '${post}'`) === "buy followers here", "the post is back, exactly as it was");
  ok(db.sql(`select is_banned from profiles where id = '${amy}'`) === "f" &&
     db.sql(`select count(*) from account_restrictions where user_id = '${amy}'`) === "0", "and Amy's account works again");
  ok(db.sql(`select count(*) from mod_actions where case_id = '${postCase}' and action in ('remove','suspend') and reversed_at is not null`) === "2",
     "both actions are marked reversed in the log, so they no longer count against her");
  ok(/got it wrong/.test(db.sql(`select body from safety_notices where user_id = '${amy}' and kind = 'appeal_outcome'`)),
     "and she is told, with an apology");
  r = tries(() => db.as(stella, `select mod_decide_appeal('${appeal}', false)`));
  ok(r.err && /already been decided/.test(r.err), "an appeal cannot be decided twice");

  console.log("\nDISMISS, AND THE REPORTER'S APPEAL");
  const userCase = db.sql(`select id from mod_cases where target_kind = 'user' and target_id = '${amy}' and status = 'open'`);
  r = tries(() => J(db.as(stella, `select mod_decide('${userCase}', 'dismiss', false, 'none', null, null, null, 'no evidence')`)));
  ok(!r.err && r.out.status === "dismissed", "staff dismiss a case", r.err);
  const calN = db.as(cal, `select kind || '|' || can_appeal from my_safety_notices() where kind = 'report_outcome' and title = 'We reviewed your report'`);
  ok(calN === "report_outcome|true", "the reporter is told it was not removed, and can ask for another look", calN);
  const myr = db.as(cal, `select status || '|' || can_appeal from my_reports() where target_kind = 'user' and dismiss_action is not null`);
  ok(myr === "dismissed|true", "her list of reports shows it, with the same option", myr);
  const dismissId = db.sql(`select id from mod_actions where case_id = '${userCase}' and action = 'dismiss'`);
  r = tries(() => db.as(amy, `select file_appeal('${dismissId}', 'me too')`));
  ok(r.err, "the reported person cannot appeal a dismissal");
  const rap = db.as(cal, `select file_appeal('${dismissId}', 'they keep messaging me')`);
  r = tries(() => J(db.as(stella, `select mod_decide_appeal('${rap}', true)`)));
  ok(!r.err && r.out.status === "reopened", "staff agree, and the case reopens", r.err);
  ok(db.sql(`select status from mod_cases where id = '${userCase}'`) === "open" &&
     db.sql(`select count(*) from reports where case_id = '${userCase}' and status = 'open'`) === "1", "back in the queue with its report");

  console.log("\nBAN, AND BAN EVASION");
  r = tries(() => J(db.as(stella, `select mod_decide('${userCase}', 'action', false, 'ban', null, 'harassment', null, 'repeat')`)));
  ok(!r.err && r.out.penalty === "ban", "staff ban Amy", r.err);
  st = J(db.as(amy, `select my_account_status()`));
  ok(st.state === "banned" && st.until == null && st.can_appeal === true, "she sees she is banned, permanently, and can appeal", JSON.stringify(st));
  ok(db.sql(`select count(*) from banned_identities where user_id = '${amy}'`) === "1", "her email's fingerprint is kept, not the address");
  ok(db.sql(`select count(*) from banned_identities where email_key like '%@%'`) === "0", "no address is stored");
  db.sql(`delete from profiles where id = '${amy}'; delete from auth.users where id = '${amy}'`);
  for (const em of ["amylee@gmail.com", "a.m.y.l.e.e+new@googlemail.com", "AMY.LEE@GMAIL.COM"]) {
    r = tries(() => db.user("amyagain", { email: em }));
    ok(r.err && /can't be used to join/.test(r.err), `she can't come back as ${em}`, r.err);
  }
  r = tries(() => db.user("amyreal", { email: "amy.lee@yahoo.com" }));
  ok(!r.err, "a different address still works");
  ok(db.sql(`select count(*) from reports where case_id = '${userCase}'`) === "1" &&
     db.sql(`select count(*) from mod_actions where user_id = '${amy}'`) !== "0",
     "deleting her account keeps the reports and the record");

  console.log("\nEVERY KIND OF THING");
  const fred = db.user("fred");
  const band = db.sql(`insert into bands(name, created_by) values ('Fred Band', '${fred}') returning id`);
  db.sql(`insert into band_members(band_id, user_id, is_admin) values ('${band}', '${fred}', true), ('${band}', '${dee}', false)`);
  const track = db.sql(`insert into tracks(owner_id, title, audio_path) values ('${fred}', 'Stolen Song', '${fred}/t.mp3') returning id`);
  const card = db.sql(`insert into jam_cards(author, title, photo_path) values ('${fred}', 'Tuesday jam', '${fred}/c.jpg') returning id`);
  const cpost = db.sql(`insert into posts(author_id, body) values ('${dee}', 'hello') returning id`);
  const comment = db.as(fred, `insert into post_comments(post_id, author_id, body) values ('${cpost}', '${fred}', 'mean comment') returning id`);
  const kinds = { band, track, card, comment };
  const kcase = {};
  for (const [k, id] of Object.entries(kinds)) {
    r = tries(() => J(db.as(ben, `select file_report('${k}', '${id}', '${k === "track" ? "ip" : "harassment"}')`)));
    ok(!r.err && r.out.case_id, `a ${k} can be reported`, r.err);
    kcase[k] = r.out && r.out.case_id;
  }
  ok(db.sql(`select count(*) from moderation_holds where path in ('${fred}/t.mp3', '${fred}/c.jpg')`) === "2",
     "a reported track's audio and a jam card's photo are held");
  r = tries(() => J(db.as(stella, `select mod_decide('${kcase.band}', 'action', true, 'warn', null, 'harassment', null, null)`)));
  ok(!r.err && r.out.removed, "staff remove the band and warn its creator", r.err);
  ok(db.sql(`select count(*) from bands where id = '${band}'`) === "0", "the band is gone");
  ok(/warning/.test(db.sql(`select body from safety_notices where user_id = '${fred}' and kind = 'action'`)), "Fred gets a warning");
  const fa = db.sql(`select action_id from safety_notices where user_id = '${fred}' and kind = 'action'`);
  const fap = db.as(fred, `select file_appeal('${fa}', 'we were joking')`);
  r = tries(() => J(db.as(stella, `select mod_decide_appeal('${fap}', true)`)));
  ok(!r.err && r.out.restored, "overturned on appeal", r.err);
  ok(db.sql(`select count(*) from band_members where band_id = '${band}'`) === "2", "the band is back with both members");
  for (const k of ["track", "card", "comment"]) {
    r = tries(() => J(db.as(stella, `select mod_decide('${kcase[k]}', 'action', true, 'none', null, null, null, null)`)));
    ok(!r.err && r.out.removed, `a ${k} can be removed`, r.err);
  }
  r = tries(() => db.as(stella, `select mod_decide('${msgCase}', 'action', false, 'none')`));
  ok(r.err && /Choose what to do/.test(r.err), "'action' with nothing chosen is refused");
  r = tries(() => db.as(stella, `select mod_decide('${msgCase}', 'action', false, 'warn')`));
  ok(r.err && /deleted/.test(r.err), "Amy's account is gone, so there is nobody left to warn, and it says so", r.err);
  r = tries(() => J(db.as(stella, `select mod_decide('${msgCase}', 'action', true, 'none', null, 'threat')`)));
  ok(!r.err, "but the case can still be closed", r.err);

  console.log("\nSUSPENSIONS END ON THEIR OWN");
  const gus = db.user("gus");
  const gcase = db.as(stella, `select mod_open_case('user', '${gus}', 'seen in a screenshot sent to safety@')`);
  ok(/^[0-9a-f-]{36}$/.test(gcase), "staff can open a case themselves, with no report");
  for (const d of [0, 400, null]) {
    r = tries(() => db.as(stella, `select mod_decide('${gcase}', 'action', false, 'suspend', ${d})`));
    ok(r.err && /between 1 and 365/.test(r.err), `a suspension of ${d} days is refused`, r.err);
  }
  db.as(stella, `select mod_decide('${gcase}', 'action', false, 'suspend', 1, 'spam')`);
  ok(db.sql(`select is_banned from profiles where id = '${gus}'`) === "t", "Gus is suspended for a day");
  db.sql(`update account_restrictions set until = now() - interval '1 minute' where user_id = '${gus}'`);
  st = J(db.as(gus, `select my_account_status()`));
  ok(st.state === "ok", "once the time is up, opening the app finds him free", JSON.stringify(st));
  ok(db.sql(`select is_banned from profiles where id = '${gus}'`) === "f", "and he is visible again");
  ok(db.sql(`select count(*) from safety_notices where user_id = '${gus}' and kind = 'lifted'`) === "1", "and he is told");
  r = tries(() => db.as(gus, `insert into posts(author_id, body) values ('${gus}', 'back')`));
  ok(!r.err, "and he can post again", r.err);

  console.log("\nOTHER STAFF TOOLS");
  ok(db.as(stella, `select count(*) from mod_find_user('oldban')`) === "1", "staff can find a banned account by handle");
  db.as(stella, `select mod_lift('${old}', 'banned by mistake in November')`);
  ok(db.sql(`select is_banned from profiles where id = '${old}'`) === "f", "and lift a ban made before 51");
  const hcase = db.as(stella, `select mod_open_case('user', '${dee}')`);
  db.as(stella, `select mod_send_resources('${hcase}')`);
  ok(/988/.test(db.sql(`select body from safety_notices where user_id = '${dee}' and kind = 'resources'`)),
     "staff can send someone crisis resources, with 988, kindly worded");
  db.as(stella, `select mod_add_note('${hcase}', 'CyberTipline report 123', 'ncmec')`);
  ok(db.sql(`select count(*) from mod_actions where case_id = '${hcase}' and action = 'ncmec'`) === "1", "a NCMEC report number can be recorded on a case");
  ok(db.as(stella, `select count(*) from mod_queue('done')`) !== "0", "decided cases are listed under Done");

  console.log("\nLIMITS");
  const spammer = db.user("spammer");
  const targets = [];
  for (let i = 0; i < 31; i++) targets.push(db.user("t" + i));
  let refusedAt = -1;
  for (let i = 0; i < 31; i++) {
    const x = tries(() => db.as(spammer, `select file_report('user', '${targets[i]}', 'spam')`));
    if (x.err) { refusedAt = i; ok(/a lot of reports today/.test(x.err) && /911/.test(x.err), "the message still points to 911", x.err); break; }
  }
  ok(refusedAt === 30, "thirty reports a day, then a polite stop", "stopped at " + refusedAt);

  console.log("\nRETENTION");
  db.sql(`update mod_cases set resolved_at = now() - interval '400 days' where status <> 'open'`);
  db.sql(`update mod_cases set reasons = reasons || 'child_safety'::text where id = '${kcase.card}'`);
  db.sql(`select mod_retention()`);
  ok(db.sql(`select count(*) from mod_cases where status <> 'open' and evidence is not null and not ('child_safety' = any(reasons))`) === "0",
     "copies of content are cleared 12 months after a case closes");
  ok(db.sql(`select evidence is not null from mod_cases where id = '${kcase.card}'`) === "t",
     "except where a child was involved, which is kept until cleared by hand");
  ok(db.sql(`select count(*) from mod_actions`) !== "0", "the decisions themselves are kept");

  console.log("\nMARKING READ");
  db.as(ben, `select mark_safety_notices_read()`);
  ok(J(db.as(ben, `select my_account_status()`)).unread === 0, "opening the inbox clears the badge");
} catch (e) {
  fail++; console.log("CRASHED:", String(e.stderr || e.stack || e).slice(0, 2000));
} finally {
  db.stop();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
