/*  "Request sent", remembered by the server.
    58_sent_requests.sql on the whole schema (01 to 57).

    Stella, 2 Jan 2027: "if you've already sent a request, rather than
    the red button that says Connect with so-and-so, it should say
    Already Asked" */
const fs = require("fs"), path = require("path");
const { startFull } = require("./fullschema");
const { BACKEND } = require("./pgtest");

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + String(extra).slice(0, 500) : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };

const db = startFull(57);
try {
  let r = tries(() => { const q = fs.readFileSync(path.join(BACKEND, "58_sent_requests.sql"), "utf8"); db.sql(q); db.sql(q); });
  ok(!r.err, "58_sent_requests.sql installs, twice", r.err);

  const stella = db.user("stella"), lauren = db.user("lauren"), kalman = db.user("kalman"), jason = db.user("jason"), ulla = db.user("ulla");
  const ask = (from, to, dir = "yes") => db.as(from, `select matched from swipe_and_check('${to}', '${dir}')`);
  const sent = (uid) => db.as(uid, `select coalesce(string_agg(id::text, ','), '') from my_sent_requests()`);

  ok(sent(stella) === "", "nobody asked yet: an empty list");
  ask(stella, lauren); ask(stella, kalman);
  let s = sent(stella);
  ok(s.includes(lauren) && s.includes(kalman), "asking Lauren and Kalman: both listed as sent", s);
  ok(!sent(lauren).includes(stella), "it's Stella's list, not Lauren's");
  ok(db.as(lauren, `select count(*) from incoming_requests() where id = '${stella}'`) === "1", "and Lauren sees it as a request to her");
  ask(stella, lauren);
  ok(db.sql(`select count(*) from swipes where from_id = '${stella}' and to_id = '${lauren}'`) === "1", "asking again doesn't make a second request");

  ask(stella, jason); ask(jason, stella);
  ok(!sent(stella).includes(jason), "once Jason says yes they're connected, not 'sent'");

  ask(stella, ulla, "no");
  ok(!sent(stella).includes(ulla), "passing on someone isn't a request");

  ask(kalman, stella, "no");
  ok(sent(stella).includes(kalman), "if Kalman passes, Stella's still reads as sent, as on Instagram");

  db.sql(`insert into blocks(blocker_id, blocked_id) values ('${lauren}', '${stella}')`);
  ok(!sent(stella).includes(lauren), "someone who blocked you drops off the list");
  db.sql(`delete from blocks`);

  console.log("\nTAKING A REQUEST BACK");
  ok(db.as(stella, `select cancel_request('${lauren}')`) === "t", "Stella can cancel her request to Lauren");
  ok(!sent(stella).includes(lauren), "it's gone from her list");
  ok(db.as(lauren, `select count(*) from incoming_requests() where id = '${stella}'`) === "0", "and from Lauren's requests");
  ok(db.as(stella, `select count(*) from discover(0, false, '{}', 0, true, 50) where id = '${lauren}'`) === "1", "Lauren is back in Stella's Discover");
  ok(db.as(stella, `select cancel_request('${jason}')`) === "f", "a connection can't be 'cancelled' (that's Disconnect, which asks first)");
  ok(db.sql(`select count(*) from connections where a_id = least('${stella}'::uuid, '${jason}'::uuid)`) === "1", "and Jason stays connected");
  ok(db.as(lauren, `select cancel_request('${kalman}')`) === "f", "cancelling a request you never sent does nothing");
  ok(db.sql(`select count(*) from swipes where from_id = '${kalman}' and to_id = '${stella}'`) === "1", "and can't touch anybody else's");
  ask(stella, lauren);
  ok(sent(stella).includes(lauren), "she can ask again after cancelling");

  r = tries(() => db.anon(`select * from my_sent_requests()`));
  ok(!!r.err, "signed-out visitors can't call it");
  r = tries(() => db.anon(`select cancel_request('${lauren}')`));
  ok(!!r.err, "or cancel anything");
} catch (e) {
  fail++; console.log("CRASHED:", String(e.stderr || e.stack || e).slice(0, 2000));
} finally {
  db.stop();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
