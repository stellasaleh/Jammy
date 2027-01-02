/*  Discover → Gigs lists gigs announced in the feed, pinned or not.
    56_gig_posts.sql on the whole schema (01 to 55).

    Stella, 2 Jan 2027: "discover gigs doesn't seem to be displaying
    gigs in the area like the flamingos gig happening today" */
const fs = require("fs"), path = require("path");
const { startFull } = require("./fullschema");
const { BACKEND } = require("./pgtest");

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + String(extra).slice(0, 500) : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };

const db = startFull(55);
try {
  let r = tries(() => { db.sql(fs.readFileSync(path.join(BACKEND, "56_gig_posts.sql"), "utf8")); db.sql(fs.readFileSync(path.join(BACKEND, "56_gig_posts.sql"), "utf8")); });
  ok(!r.err, "56_gig_posts.sql installs, twice", r.err);

  const at = (uid, lat, lng, city) => db.sql(`update profiles set city = '${city}', location = st_setsrid(st_makepoint(${lng}, ${lat}), 4326)::geography where id = '${uid}'`);
  const sophia = db.user("sophia"), near = db.user("neighbour"), far = db.user("boston"), nowhere = db.user("noloc");
  at(sophia, 47.626, -122.52, "Bainbridge Island");
  at(near, 47.65, -122.55, "Bainbridge Island");
  at(far, 42.36, -71.06, "Boston");
  db.sql(`update profiles set city = 'Bainbridge Island' where id = '${nowhere}'`);
  //  The band has a town but no point on the map, like The Flamingos.
  const band = db.sql(`insert into bands(name, created_by, city) values ('The Flamingos', '${sophia}', 'Bainbridge Island') returning id`);
  db.sql(`insert into band_members(band_id, user_id, is_admin) values ('${band}', '${sophia}', true)`);
  const today = db.sql(`select current_date::text`);
  const post = (when, extra = "") => db.sql(`insert into posts(author_id, band_id, tag, body, fields${extra ? ", lat, lng, place" : ""})
      values ('${sophia}', '${band}', 'show', 'gig', '{"when":"${when}","time":"18:30","venue":"Brigid''s Loft, Port Townsend"}'${extra})
      returning id`);
  const tonight = post(today);
  const list = (uid, miles = 25) => db.as(uid, `select id || '|' || coalesce(place,'') || '|' || coalesce(miles::text,'-') || '|' || pinned from gig_posts_near(${miles}, 60)`);

  let l = list(near);
  ok(l.includes(tonight) && /Brigid's Loft, Port Townsend/.test(l) && /\|false$/.test(l.split("\n")[0]),
     "tonight's gig, with no map pin, shows for someone nearby, with its venue", l);
  ok(list(sophia).includes(tonight), "and for the band member who posted it");
  ok(!list(far).includes(tonight), "but not in Boston, 2,400 miles away");
  ok(list(far, 0).includes(tonight), "unless they look anywhere");
  ok(list(nowhere).includes(tonight), "someone with no location but the same town still sees it");

  const past = post(db.sql(`select (current_date - 3)::text`));
  ok(!list(near).includes(past), "a gig from three days ago doesn't show");
  const later = post(db.sql(`select (current_date + 30)::text`));
  ok(list(near).includes(later), "one next month does");
  const tooFar = post(db.sql(`select (current_date + 90)::text`));
  ok(!list(near).includes(tooFar), "one in three months is beyond the 60 days asked for");

  //  A pinned gig is measured from its pin, not from who posted it.
  const pinnedFar = post(today, `, 42.36, -71.06, 'Club Passim'`);
  ok(!list(near).includes(pinnedFar), "a gig pinned in Boston doesn't show in Bainbridge, though the poster lives there");
  ok(list(far).includes(pinnedFar), "it shows in Boston");

  const other = db.sql(`insert into posts(author_id, tag, body) values ('${sophia}', 'chat', 'hello') returning id`);
  ok(!list(near).includes(other), "ordinary posts never appear as gigs");

  db.sql(`insert into blocks(blocker_id, blocked_id) values ('${near}', '${sophia}')`);
  ok(!list(near).includes(tonight), "nothing from someone you've blocked");
  db.sql(`delete from blocks`);
  db.sql(`update profiles set is_banned = true where id = '${sophia}'`);
  ok(!list(near).includes(tonight), "nothing from a banned account");
  db.sql(`update profiles set is_banned = false where id = '${sophia}'`);

  console.log("\nTIME ZONES (57_gig_times.sql)");
  const oldGig = db.sql(`insert into posts(author_id, tag, body, fields) values ('${sophia}', 'show', 'old', '{"when":"2027-01-02","time":"18:30"}') returning id`);
  r = tries(() => { const q = fs.readFileSync(path.join(BACKEND, "57_gig_times.sql"), "utf8"); db.sql(q); db.sql(q); });
  ok(!r.err, "57_gig_times.sql installs, twice", r.err);
  ok(db.sql(`select fields->>'tz' from posts where id = '${oldGig}'`) === "America/Los_Angeles",
     "a gig posted before today from Bainbridge is given Pacific time");
  const when = (f) => db.sql(`select to_char(jammy_event_at('show', '${f}'::jsonb) at time zone 'UTC', 'YYYY-MM-DD HH24:MI')`);
  ok(when('{"when":"2027-01-02","time":"18:30","tz":"America/Los_Angeles"}') === "2027-01-03 02:30",
     "6:30 PM in Port Townsend is 6:30 PM Pacific, not London", when('{"when":"2027-01-02","time":"18:30","tz":"America/Los_Angeles"}'));
  ok(when('{"when":"2027-07-04","time":"20:00","tz":"America/New_York"}') === "2027-07-05 00:00", "summer time is handled (Eastern daylight time)");
  ok(when('{"when":"2027-01-02","time":"18:30"}') === "2027-01-02 23:30", "a post with no zone is read as Eastern, not London");
  ok(when('{"when":"2027-01-02","time":"18:30","tz":"Not/AZone"}') === "2027-01-02 23:30", "a nonsense zone is ignored safely");
  ok(db.sql(`select jammy_event_at('show', '{"when":"garbage"}'::jsonb) is null`) === "t", "a broken date is no date");
  db.as(sophia, `select 1`);
  //  The feed no longer sinks tonight's gig in the afternoon.
  const over = db.sql(`select (jammy_event_at('show', '{"when":"2027-01-02","time":"18:30","tz":"America/Los_Angeles"}'::jsonb)
                                <= '2027-01-02 16:30 America/Los_Angeles'::timestamptz - interval '6 hours')::text`);
  ok(over === "false", "at 4:30 PM Pacific the feed no longer treats a 6:30 PM gig as over");

  r = tries(() => db.anon(`select * from gig_posts_near()`));
  ok(!!r.err, "signed-out visitors can't call it");
} catch (e) {
  fail++; console.log("CRASHED:", String(e.stderr || e.stack || e).slice(0, 2000));
} finally {
  db.stop();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
