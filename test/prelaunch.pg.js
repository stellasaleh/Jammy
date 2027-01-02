/*  Pre-registration: handles, founding members, invites, counts.
    53_prelaunch.sql on the whole of Jammy's schema (01 to 52).

    Stella, 1 Jan 2027: "make sure that two people can't take the
    same handle" */
const fs = require("fs"), path = require("path");
const { spawn } = require("child_process");
const { startFull } = require("./fullschema");
const { BACKEND } = require("./pgtest");

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + String(extra).slice(0, 500) : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };
const J = (s) => JSON.parse(s);

//  A second, separate connection, for two people at the same instant.
function session(db, text) {
  const args = ["-h", db.DIR, "-p", db.PORT, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-qAtX"];
  const p = db.isRoot ? spawn("runuser", ["-u", "postgres", "--", "psql", ...args]) : spawn("psql", args);
  let out = "", err = "";
  p.stdout.on("data", d => out += d); p.stderr.on("data", d => err += d);
  p.stdin.end(text);
  return new Promise(r => p.on("close", () => r({ out: out.trim(), err })));
}

const db = startFull(52);
const SQL53 = fs.readFileSync(path.join(BACKEND, "53_prelaunch.sql"), "utf8");
const SQL54 = fs.readFileSync(path.join(BACKEND, "54_total_count.sql"), "utf8");
const SQL55 = fs.readFileSync(path.join(BACKEND, "55_founding_100.sql"), "utf8");
(async () => {
try {
  const early = db.user("early");   // here before 53
  console.log("\nINSTALLING 53");
  let r = tries(() => db.sql(SQL53));
  ok(!r.err, "53_prelaunch.sql installs on the full schema", r.err);
  r = tries(() => db.sql(SQL53));
  ok(!r.err, "and can be run a second time", r.err);
  ok(db.sql(`select founding_member from profiles where id = '${early}'`) === "t", "everyone already here is a founding member");

  const signup = (email) => db.sql(`insert into auth.users(email) values ('${email}') returning id`);
  const profile = (uid, handle) => db.as(uid, `insert into profiles(id, handle, display_name, birth_date, city)
      values ('${uid}', '${handle}', 'X', '1995-01-01', 'Boston') returning handle`);
  const status = (h, uid) => J(uid ? db.as(uid, `select handle_status('${h}')`) : db.anon(`select handle_status('${h}')`));

  console.log("\nCHECKING A HANDLE, AS YOU TYPE");
  db.sql(`update profiles set handle = 'drummerdan' where id = '${early}'`);
  let s = status("newname");
  ok(s.available === true && /is free/.test(s.message), "anyone, even signed out, can see a handle is free", JSON.stringify(s));
  s = status("drummerdan");
  ok(s.available === false && s.reason === "taken" && s.suggestions.length === 3 && s.suggestions.every(x => !/drummerdan$/.test(x) || true),
     "a taken one says so and offers three free alternatives", JSON.stringify(s));
  ok(s.suggestions.every(x => status(x).available), "and the alternatives really are free", JSON.stringify(s.suggestions));
  s = status("@DrummerDan");
  ok(s.available === false && s.handle === "drummerdan", "capitals and a leading @ don't make a different handle");
  for (const h of ["jammy", "support", "safety", "admin", "jammy_official", "official_jammy"]) {
    s = status(h);
    ok(s.available === false && s.reason === "reserved", `@${h} is kept for Jammy`, JSON.stringify(s));
  }
  for (const h of ["ab", "has space", "way_too_long_a_handle_for_this", "emoji😀"]) {
    ok(status(h).reason === "invalid", `"${h}" is refused as a handle`);
  }

  console.log("\nCLAIMING ONE DURING SIGN-UP");
  const ann = signup("ann@example.com"), bob = signup("bob@example.com"), cat = signup("cat@example.com");
  let c = J(db.as(ann, `select claim_handle('@Fiddler')`));
  ok(c.claimed === true && c.handle === "fiddler", "Ann claims @fiddler when she presses Continue", JSON.stringify(c));
  s = status("fiddler");
  ok(s.available === false && s.reason === "taken", "from that moment it shows as taken to everyone else");
  ok(status("fiddler", ann).available === true, "but still as hers to Ann");
  c = J(db.as(bob, `select claim_handle('fiddler')`));
  ok(c.claimed === false && c.suggestions.length > 0, "Bob can't claim it while Ann is finishing, and gets alternatives", JSON.stringify(c));
  r = tries(() => profile(bob, "fiddler"));
  ok(r.err && /taken/.test(r.err), "nor can Bob create an account with it by any other route", r.err);
  c = J(db.as(ann, `select claim_handle('fiddler')`));
  ok(c.claimed === true, "Ann pressing Continue again is fine");
  r = tries(() => profile(ann, "fiddler"));
  ok(!r.err && r.out === "fiddler", "Ann finishes sign-up with @fiddler", r.err);
  ok(db.sql(`select count(*) from handle_holds where user_id = '${ann}'`) === "0", "and her hold is no longer needed");
  r = tries(() => profile(bob, "FIDDLER"));
  ok(r.err && /taken/.test(r.err), "@FIDDLER is @fiddler");

  c = J(db.as(bob, `select claim_handle('cello_bob')`));
  J(db.as(bob, `select claim_handle('cello_robert')`));
  ok(status("cello_bob").available === true, "changing your mind during sign-up gives the first one back");
  db.sql(`update handle_holds set expires_at = now() - interval '1 minute' where user_id = '${bob}'`);
  c = J(db.as(cat, `select claim_handle('cello_robert')`));
  ok(c.claimed === true, "a hold lasts 24 hours; after that somebody else may claim it");
  r = tries(() => profile(bob, "cello_robert"));
  ok(r.err && /taken/.test(r.err), "and Bob, who let it lapse, then can't use it");

  console.log("\nTWO PEOPLE, THE SAME HANDLE, THE SAME INSTANT");
  const dee = signup("dee@example.com"), eve = signup("eve@example.com");
  for (let round = 0; round < 5; round++) {
    const h = "samehandle" + round;
    //  Dee's claim holds its lock for half a second before committing;
    //  Eve's starts in the middle of that.
    const a = session(db, `set test.uid = '${dee}'; begin; select claim_handle('${h}')->>'claimed'; select pg_sleep(0.5); commit;`);
    await new Promise(res => setTimeout(res, 150));
    const b = session(db, `set test.uid = '${eve}'; begin; select claim_handle('${h}')->>'claimed'; commit;`);
    const [ra, rb] = await Promise.all([a, b]);
    const wins = [ra.out.split("\n")[0], rb.out.split("\n")[0]];
    ok(wins.filter(x => x === "true").length === 1, `round ${round + 1}: exactly one of them gets @${h}`, JSON.stringify(wins) + ra.err + rb.err);
  }
  //  And the same at the very last step, both creating their accounts at once.
  const fay = signup("fay@example.com"), gus = signup("gus@example.com");
  const a = session(db, `set test.uid = '${fay}'; begin; insert into profiles(id, handle, display_name, birth_date, city) values ('${fay}', 'lastsecond', 'F', '1995-01-01', 'Boston'); select pg_sleep(0.5); commit;`);
  await new Promise(res => setTimeout(res, 150));
  const b = session(db, `set test.uid = '${gus}'; insert into profiles(id, handle, display_name, birth_date, city) values ('${gus}', 'lastsecond', 'G', '1995-01-01', 'Boston');`);
  const [fa, gb] = await Promise.all([a, b]);
  ok(db.sql(`select count(*) from profiles where handle = 'lastsecond'`) === "1" && /taken|duplicate/.test(fa.err + gb.err),
     "two accounts created at the same instant with one handle: one gets it, one is told", fa.err + gb.err);

  console.log("\nCHANGING YOUR HANDLE");
  r = tries(() => db.as(ann, `update profiles set handle = 'violin_ann' where id = '${ann}'`));
  ok(!r.err, "Ann renames herself @violin_ann", r.err);
  s = status("fiddler");
  ok(s.available === false, "@fiddler stays hers for 14 days, so nobody can pose as her with it", JSON.stringify(s));
  r = tries(() => profile(dee, "fiddler"));
  ok(r.err && /taken/.test(r.err), "nobody else can sign up as @fiddler meanwhile");
  r = tries(() => db.as(ann, `update profiles set handle = 'fiddler' where id = '${ann}'`));
  ok(!r.err, "Ann can change her mind and take it back", r.err);
  r = tries(() => db.as(ann, `update profiles set handle = 'drummerdan' where id = '${ann}'`));
  ok(r.err && /taken/.test(r.err), "renaming yourself to someone else's handle is refused");
  r = tries(() => db.as(ann, `update profiles set handle = 'support' where id = '${ann}'`));
  ok(r.err && /kept for Jammy/.test(r.err), "and to a reserved one");
  const staffer = db.user("staffer");
  db.sql(`insert into staff(user_id, role) values ('${staffer}', 'admin')`);
  r = tries(() => db.as(staffer, `update profiles set handle = 'jammy' where id = '${staffer}'`));
  ok(!r.err, "staff can take @jammy for the official account", r.err);

  console.log("\nFOUNDING MEMBERS: THE FIRST 100 SIGN-UPS");
  r = tries(() => { db.sql(SQL54); db.sql(SQL55); db.sql(SQL55); });
  ok(!r.err, "54 and 55 install (55 twice)", r.err);
  ok(db.sql(`select founding_member from profiles where id = '${ann}'`) === "t", "everyone who already had the star keeps it");
  const given0 = +db.sql(`select value from jammy_settings where key = 'founding_given'`);
  ok(given0 === +db.sql(`select count(*) from profiles where founding_member`), "and counts towards the 100", given0);
  r = tries(() => db.as(ann, `update profiles set founding_member = false where id = '${ann}'`));
  ok(!!r.err, "nobody can change the star themselves");
  ok(db.as(bob, `select founding_member from profiles where id = '${ann}'`) === "t", "everyone can see it");
  //  Fill the places up to 99 given, then sign two more people up.
  db.sql(`update jammy_settings set value = '98' where key = 'founding_given'`);
  const n99 = signup("n99@example.com"), n100 = signup("n100@example.com"), n101 = signup("n101@example.com");
  db.as(n99, `insert into profiles(id, handle, display_name, birth_date, city, founding_member) values ('${n99}', 'number99', 'A', '1995-01-01', 'Boston', false)`);
  db.as(n100, `insert into profiles(id, handle, display_name, birth_date, city) values ('${n100}', 'number100', 'B', '1995-01-01', 'Boston')`);
  db.as(n101, `insert into profiles(id, handle, display_name, birth_date, city, founding_member) values ('${n101}', 'number101', 'C', '1995-01-01', 'Boston', true)`);
  ok(db.sql(`select founding_member from profiles where id = '${n99}'`) === "t", "the 99th sign-up gets the star (even if the app says otherwise)");
  ok(db.sql(`select founding_member from profiles where id = '${n100}'`) === "t", "so does the 100th");
  ok(db.sql(`select founding_member from profiles where id = '${n101}'`) === "f", "the 101st doesn't, even if the app says it should");
  db.sql(`delete from profiles where id = '${n99}'`);
  const n102 = signup("n102@example.com");
  db.as(n102, `insert into profiles(id, handle, display_name, birth_date, city) values ('${n102}', 'number102', 'D', '1995-01-01', 'Boston')`);
  ok(db.sql(`select founding_member from profiles where id = '${n102}'`) === "f", "a founding member deleting their account doesn't open up a place");
  ok(J(db.anon(`select prelaunch_stats()`)).founding_left === 0, "the join page can see there are none left");
  //  The 100th place, two people at the same instant.
  db.sql(`update jammy_settings set value = '99' where key = 'founding_given'`);
  const x1 = signup("x1@example.com"), x2 = signup("x2@example.com");
  const s1 = session(db, `set test.uid = '${x1}'; begin; insert into profiles(id, handle, display_name, birth_date, city) values ('${x1}', 'racer_one', 'X', '1995-01-01', 'Boston'); select pg_sleep(0.5); commit;`);
  await new Promise(res => setTimeout(res, 150));
  const s2 = session(db, `set test.uid = '${x2}'; insert into profiles(id, handle, display_name, birth_date, city) values ('${x2}', 'racer_two', 'Y', '1995-01-01', 'Boston');`);
  const [o1, o2] = await Promise.all([s1, s2]);
  ok(db.sql(`select count(*) from profiles where id in ('${x1}', '${x2}') and founding_member`) === "1",
     "two people signing up for the last place at the same instant: exactly one gets it", o1.err + o2.err);
  //  Back to a normal count for the rest of the test.
  db.sql(`update jammy_settings set value = '10' where key = 'founding_given'`);

  console.log("\nINVITE LINKS");
  const ivy = signup("ivy@example.com");
  profile(ivy, "ivy_keys");
  ok(db.as(ivy, `select set_my_inviter('@fiddler')`) === "t", "Ivy, who arrived by Ann's link, is recorded as invited by her");
  ok(db.as(ivy, `select set_my_inviter('drummerdan')`) === "f", "once only: it can't be changed afterwards");
  ok(db.as(ann, `select set_my_inviter('fiddler')`) === "f", "you can't invite yourself");
  r = tries(() => db.as(ivy, `update profiles set invited_by = '${early}' where id = '${ivy}'`));
  ok(!!r.err, "nor rewrite it by hand");
  const jon = signup("jon@example.com");
  profile(jon, "jon_bass");
  db.sql(`update profiles set created_at = now() - interval '2 days' where id = '${jon}'`);
  ok(db.as(jon, `select set_my_inviter('fiddler')`) === "f", "and only in your first day");
  ok(db.as(ann, `select string_agg(handle, ',') from my_invites()`) === "ivy_keys", "Ann sees who joined through her link");
  ok(db.as(bob, `select count(*) from my_invites()`) === "0", "and nobody else sees hers");
  r = tries(() => db.anon(`select invited_by from profiles limit 1`));
  ok(!!r.err || r.out === "", "who invited whom isn't readable straight from the table");

  console.log("\nCOUNTS FOR THE JOIN PAGE");
  db.sql(`update profiles set city = 'Chicago' where id = '${ivy}'`);
  const st = J(db.anon(`select prelaunch_stats('Boston')`));
  const total = +db.sql(`select count(*) from profiles where not is_banned`);
  ok(st.members === total && st.founding === +db.sql(`select count(*) from profiles where founding_member and not is_banned`),
     "anyone can see how many musicians have joined, everywhere (Chicago counts too)", JSON.stringify(st) + " " + total);
  ok(Object.keys(st).sort().join(",") === "founding,founding_left,launch_at,members", "and nothing but the totals: no count by city", JSON.stringify(st));
  ok(st.founding_left === 100 - +db.sql(`select value from jammy_settings where key = 'founding_given'`), "and how many founding places are left", st.founding_left);
  ok(JSON.stringify(J(db.anon(`select prelaunch_stats()`))) === JSON.stringify(st), "asking with a city or without gives the same total");
  db.sql(`update profiles set is_banned = true where id = '${jon}'`);
  ok(J(db.anon(`select prelaunch_stats()`)).members === st.members - 1, "banned accounts aren't counted");

  console.log("\nSIGNED-OUT VISITORS CAN ONLY CHECK AND COUNT");
  r = tries(() => db.anon(`select claim_handle('anonclaim')`));
  ok(!!r.err, "claiming needs an account");
  r = tries(() => db.anon(`select * from handle_holds`));
  ok(!!r.err, "nobody reads the list of held handles");
} catch (e) {
  fail++; console.log("CRASHED:", String(e.stderr || e.stack || e).slice(0, 2000));
} finally {
  db.stop();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
})();
