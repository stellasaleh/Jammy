/*  Band gigs and practices: editing, deleting, and the venue's
    exact spot. Runs 44 and 45 on a real Postgres, in the order
    Stella runs them.

    Stella, 28 Dec: "make it so i can edit any gigs or practices i
    post to my band ... sometimes bands might have a gig outside of
    where they are based and right now this is ruining the
    navigation to the gig feature." */
const fs = require("fs"), path = require("path");
const { start, BASE, BACKEND } = require("./pgtest");

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + extra : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };

const STELLA = "00000000-0000-0000-0000-0000000000a1";  // in the band, on Bainbridge Island
const KAI = "00000000-0000-0000-0000-0000000000a2";     // in the band, Boston
const FAN = "00000000-0000-0000-0000-0000000000a3";     // not in the band, Seattle
const BOSFAN = "00000000-0000-0000-0000-0000000000a4";  // not in the band, Boston
const BAND = "00000000-0000-0000-0000-0000000000b1";    // The Flamingos, based in Boston

const db = start();
try {
  db.sql(BASE);
  console.log("\nINSTALLING 44 THEN 45");
  const i44 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "44_feed_ranked.sql"), "utf8")));
  ok(!i44.err, "44_feed_ranked.sql installs", i44.err);
  /*  The schedule and gig functions as they are on Supabase today,
      so 45 is tested replacing the real thing. */
  const old = fs.readFileSync(path.join(BACKEND, "16_bands.sql"), "utf8");
  const grab = (name) => { const m = old.match(new RegExp("create or replace function " + name + "\\([\\s\\S]*?\\$\\$;|create or replace function " + name + "\\([\\s\\S]*?end \\$\\$;")); return m ? m[0] : ""; };
  const pre = tries(() => db.sql([grab("add_band_event"), grab("cancel_band_event"), grab("band_schedule")].join("\n")));
  ok(!pre.err, "(today's add_band_event, cancel_band_event and band_schedule are in place first)", pre.err);
  const i45 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "45_band_events_edit.sql"), "utf8")));
  ok(!i45.err, "45_band_events_edit.sql installs over them", i45.err);
  const again = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "45_band_events_edit.sql"), "utf8")));
  ok(!again.err, "and can be run a second time without harm", again.err);
  const n = db.sql(`select count(*) from pg_proc where proname = 'add_band_event'`);
  ok(n === "1", "there is exactly one add_band_event, so the app's call can't be ambiguous", n);

  db.sql(`
    insert into profiles(id, display_name, handle, city, location) values
      ('${STELLA}', 'Stella', 'stella', 'Boston', point(-122.5212, 47.6262)),
      ('${KAI}', 'Kai', 'kai', 'Boston', point(-71.0589, 42.3601)),
      ('${FAN}', 'Fan', 'fan', 'Seattle', point(-122.3321, 47.6062)),
      ('${BOSFAN}', 'Bos', 'bos', 'Boston', point(-71.0589, 42.3601));
    insert into bands(id, name, city, location) values ('${BAND}', 'The Flamingos', 'Boston', point(-71.0589, 42.3601));
    insert into band_members(band_id, user_id) values ('${BAND}', '${STELLA}'), ('${BAND}', '${KAI}');
  `);

  console.log("\nADDING, AS THE APP WILL");
  const seattleGig = db.sql(`select add_band_event('${BAND}', 'gig', now() + interval '3 days', 'The Crocodile', null, null, null, 'public', 47.6136, -122.3456);`, STELLA);
  ok(/^[0-9a-f-]{36}$/.test(seattleGig), "a gig with the venue's exact spot is saved", seattleGig);
  const oldStyle = db.sql(`select add_band_event(b => '${BAND}', p_kind => 'practice', p_starts_at => now() + interval '1 day', p_place => 'Kai''s basement', p_address => 'Kai''s basement', p_note => 'Set in order', p_ends_at => null, p_visibility => 'members');`, KAI);
  ok(/^[0-9a-f-]{36}$/.test(oldStyle), "an app that hasn't updated yet can still add a practice the old way", oldStyle);
  const half = tries(() => db.sql(`select add_band_event('${BAND}', 'gig', now() + interval '2 days', 'X', null, null, null, 'public', 47.6, null);`, STELLA));
  ok(half.err && /latitude and its longitude/.test(half.err), "half a location is refused with a sentence", half.err);

  console.log("\nEDITING");
  const ed = db.sql(`select edit_band_event('${oldStyle}', 'practice', now() + interval '2 days', 'Sound Museum, Room 214', 'Sound Museum, Room 214', 'New room', 'members', 42.3468, -71.0386);`, STELLA);
  ok(ed === "t", "anyone in the band can edit a practice someone else added");
  const row = db.sql(`select place, note, round(lat::numeric, 3), starts_at > now() + interval '36 hours' from band_events where id = '${oldStyle}'`);
  ok(row === "Sound Museum, Room 214|New room|42.347|t", "the new place, note, spot and time are all saved", row);
  const pubPractice = tries(() => db.sql(`select edit_band_event('${oldStyle}', 'practice', now() + interval '2 days', 'Room', null, null, 'public');`, STELLA));
  ok(pubPractice.err && /always private/.test(pubPractice.err), "a practice still can't be made public by editing it", pubPractice.err);
  const toGig = db.sql(`select edit_band_event('${oldStyle}', 'gig', now() + interval '2 days', 'Room', null, null, null); select visibility from band_events where id = '${oldStyle}'`, STELLA);
  ok(/public$/.test(toGig), "turning a practice into a gig makes it public by default, as adding one does", toGig);
  const unpin = db.sql(`select edit_band_event('${oldStyle}', 'gig', now() + interval '2 days', 'Room', null, null, 'members', null, null); select coalesce(lat::text,'none'), visibility from band_events where id = '${oldStyle}'`, STELLA);
  ok(/none\|members$/.test(unpin), "an edit without a spot clears the old one, and a private function stays private", unpin);
  const outsider = tries(() => db.sql(`select edit_band_event('${seattleGig}', 'gig', now(), 'Hijacked', null, null, 'public');`, FAN));
  ok(outsider.err && /only the band/.test(outsider.err), "someone outside the band can't edit its gigs", outsider.err);
  const anon = tries(() => db.sql(`select edit_band_event('${seattleGig}', 'gig', now(), 'Hijacked', null, null, 'public');`));
  ok(anon.err && /not signed in/.test(anon.err), "nor can anyone signed out");

  console.log("\nDELETING");
  const outDel = tries(() => db.sql(`select cancel_band_event('${oldStyle}');`, FAN));
  ok(outDel.err && /only the band/.test(outDel.err), "someone outside the band can't delete it");
  const del = db.sql(`select cancel_band_event('${oldStyle}'); select count(*) from band_events where id = '${oldStyle}'`, KAI);
  ok(/t\n?0$/.test(del.replace(/\s+/g, "\n")) || del.endsWith("0"), "anyone in the band can delete it, and it's gone", del);
  const gone = tries(() => db.sql(`select edit_band_event('${oldStyle}', 'gig', now(), 'X', null, null, null);`, KAI));
  ok(gone.err && /already been deleted/.test(gone.err), "editing something already deleted says so plainly", gone.err);

  console.log("\nTHE SCHEDULE CARRIES THE SPOT");
  const sch = db.sql(`select place, round(lat::numeric, 2), round(lng::numeric, 2) from band_schedule('${BAND}')`, FAN);
  ok(sch === "The Crocodile|47.61|-122.35", "the band page gets the venue's spot for a public gig", sch);

  console.log("\nGIGS NEAR YOU, MEASURED FROM THE GIG");
  const near = (uid, r) => db.sql(`select place, coalesce(city,'-'), round(miles) from gigs_near_me(${r}, 30)`, uid);
  const seattle = near(FAN, 25);
  ok(/^The Crocodile\|-\|\d+$/.test(seattle) && +seattle.split("|")[2] <= 2,
     "a Boston band's Seattle gig shows up for someone in Seattle, about a mile away", seattle);
  ok(near(BOSFAN, 25) === "", "and not for someone in Boston, just because the band lives there", near(BOSFAN, 25));
  ok(/\|-\|/.test(seattle), "it carries no city, so directions can't be sent to Boston", seattle);
  const island = near(STELLA, 25);
  ok(/^The Crocodile/.test(island), "Stella, on Bainbridge Island, sees it within 25 miles", island);
  db.sql(`insert into band_events(band_id, kind, starts_at, place, visibility) values ('${BAND}', 'gig', now() + interval '5 days', 'Lizard Lounge', 'public');`);
  const nopin = db.sql(`select place, coalesce(city,'-'), round(miles) from gigs_near_me(25, 30) where place = 'Lizard Lounge'`, BOSFAN);
  ok(nopin === "Lizard Lounge|Boston|0", "a gig with no spot still falls back to the band's home town, as before", nopin);
  const anywhere = db.sql(`select count(*) from gigs_near_me(0, 30)`, BOSFAN);
  ok(anywhere === "2", "'anywhere' lists every public gig", anywhere);
} catch (e) {
  fail++; console.log("  ✗ crashed: " + (e.stderr || e.message));
} finally {
  db.stop();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
