/*  Setlists on band practices and gigs. 50_setlists.sql on a real
    Postgres, installed after 44 and 45 as on Supabase.

    Stella, 29 Dec: "setlists should be private visible to members
    only even for the gig part though other gig details can be
    public" */
const fs = require("fs"), path = require("path");
const { start, BASE, BACKEND } = require("./pgtest");

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + extra : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };

const STELLA = "00000000-0000-0000-0000-0000000000a1";  // in the band
const KAI = "00000000-0000-0000-0000-0000000000a2";     // in the band
const FAN = "00000000-0000-0000-0000-0000000000a3";     // not in the band
const BAND = "00000000-0000-0000-0000-0000000000b1";

const db = start();
try {
  db.sql(BASE + `
    create role anon;
    grant select on band_members to authenticated;
    grant usage on schema auth to authenticated;
  `);
  console.log("\nINSTALLING 44, 45, THEN 50");
  const i44 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "44_feed_ranked.sql"), "utf8")));
  ok(!i44.err, "44_feed_ranked.sql installs", i44.err);
  const i45 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "45_band_events_edit.sql"), "utf8")));
  ok(!i45.err, "45_band_events_edit.sql installs", i45.err);
  const i50 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "50_setlists.sql"), "utf8")));
  ok(!i50.err, "50_setlists.sql installs", i50.err);
  const again = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "50_setlists.sql"), "utf8")));
  ok(!again.err, "and can be run a second time without harm", again.err);

  db.sql(`
    insert into profiles(id, display_name, handle) values
      ('${STELLA}', 'Stella', 'stella'), ('${KAI}', 'Kai', 'kai'), ('${FAN}', 'Fan', 'fan');
    insert into bands(id, name, city) values ('${BAND}', 'The Flamingos', 'Boston');
    insert into band_members(band_id, user_id) values ('${BAND}', '${STELLA}'), ('${BAND}', '${KAI}');
  `);
  const gig = db.sql(`select add_band_event('${BAND}', 'gig', now() + interval '3 days', 'The Lilypad', null, 'Load in 7', null, 'public', 42.37, -71.10);`, STELLA);
  const prac = db.sql(`select add_band_event('${BAND}', 'practice', now() + interval '1 day', 'Kai''s basement', 'Kai''s basement', null, null, 'members');`, KAI);

  console.log("\nSAVING");
  const saved = db.sql(`select song_count from save_event_setlist('${gig}', '[
      {"t":"  Night   Bus ","k":"F","n":"count in x4"},
      "Porch Song",
      {"t":"   "},
      {"t":"Basement Waltz","k":"D minor","n":""}]'::jsonb)`, STELLA);
  ok(saved === "3", "a member saves a setlist; blank songs are dropped", saved);
  const songs = db.sql(`select songs::text from event_setlists where event_id = '${gig}'`);
  ok(songs === '[{"k": "F", "n": "count in x4", "t": "Night Bus"}, {"t": "Porch Song"}, {"k": "D minor", "t": "Basement Waltz"}]',
     "titles are tidied, the order is kept, empty keys and notes are left out", songs);
  const by = db.sql(`select updated_by from event_setlists where event_id = '${gig}'`);
  ok(by === STELLA, "it records who saved it", by);
  const pracSave = db.sql(`select song_count from save_event_setlist('${prac}', '["Scales","Night Bus"]'::jsonb)`, KAI);
  ok(pracSave === "2", "a practice can have a setlist too", pracSave);

  console.log("\nWHO CAN SEE IT");
  const memberRow = db.sql(`select setlist::text is not null, setlist_by from band_schedule('${BAND}') where id = '${gig}'`, KAI);
  ok(memberRow === "t|Stella", "the band sees the setlist on its schedule, and who saved it", memberRow);
  const fanRow = db.sql(`select place, setlist is null, setlist_at is null, setlist_by is null from band_schedule('${BAND}') where id = '${gig}'`, FAN);
  ok(fanRow === "The Lilypad|t|t|t", "someone outside the band sees the public gig but not its setlist", fanRow);
  const fanPrac = db.sql(`select count(*) from band_schedule('${BAND}') where id = '${prac}'`, FAN);
  ok(fanPrac === "0", "and doesn't see the practice at all", fanPrac);
  const fanTable = db.sql(`set role authenticated; select count(*) from event_setlists;`, FAN);
  ok(fanTable === "0", "reading the setlists table directly shows them nothing", fanTable);
  const kaiTable = db.sql(`set role authenticated; select count(*) from event_setlists;`, KAI);
  ok(kaiTable === "2", "while a member reads both of the band's", kaiTable);
  const fanRecent = db.sql(`select count(*) from band_recent_setlists('${BAND}')`, FAN);
  ok(fanRecent === "0", "past setlists are empty for someone outside the band", fanRecent);
  const kaiRecent = db.sql(`select string_agg(kind, ',' order by starts_at desc) from band_recent_setlists('${BAND}')`, KAI);
  ok(kaiRecent === "gig,practice", "and listed, newest date first, for the band", kaiRecent);
  ok(db.sql(`select has_table_privilege('anon','event_setlists','select')`) === "f", "a signed-out visitor can't read the table");
  ok(db.sql(`select has_function_privilege('anon','save_event_setlist(uuid,jsonb,timestamptz,boolean)','execute')`) === "f"
     && db.sql(`select has_function_privilege('anon','band_recent_setlists(uuid,int)','execute')`) === "f",
     "or call either setlist function");

  console.log("\nWHO CAN CHANGE IT");
  const fanSave = tries(() => db.sql(`select * from save_event_setlist('${gig}', '["Free Bird"]'::jsonb, null, true)`, FAN));
  ok(fanSave.err && /Only the band/.test(fanSave.err), "someone outside the band can't change it, even forcing", fanSave.err && fanSave.err.split("\n")[0]);
  const direct = tries(() => db.sql(`set role authenticated; update event_setlists set songs = '["Free Bird"]'::jsonb;`, KAI));
  const after = db.sql(`select songs->0->>'t' from event_setlists where event_id = '${gig}'`);
  ok(after === "Night Bus", "writing to the table directly does nothing, even for a member", direct.err ? direct.err.split("\n")[0] : "no error, no change");

  console.log("\nTWO PEOPLE EDITING AT ONCE");
  const base = db.sql(`select updated_at from event_setlists where event_id = '${gig}'`);
  const kaiEdit = db.sql(`select song_count from save_event_setlist('${gig}', '["Night Bus","Porch Song"]'::jsonb, '${base}')`, KAI);
  ok(kaiEdit === "2", "saving on top of the version you loaded works", kaiEdit);
  const stale = tries(() => db.sql(`select * from save_event_setlist('${gig}', '["Something else"]'::jsonb, '${base}')`, STELLA));
  ok(stale.err && /changed this setlist while you were editing/.test(stale.err), "saving over a newer version is stopped with a sentence", stale.err && stale.err.split("\n")[0]);
  const stillKai = db.sql(`select jsonb_array_length(songs) from event_setlists where event_id = '${gig}'`);
  ok(stillKai === "2", "and Kai's version is untouched", stillKai);
  const forced = db.sql(`select song_count from save_event_setlist('${gig}', '["Something else"]'::jsonb, '${base}', true)`, STELLA);
  ok(forced === "1", "pressing Save again replaces it on purpose", forced);
  const raced = tries(() => db.sql(`select * from save_event_setlist('${prac}', '["Mine"]'::jsonb, null)`, STELLA));
  ok(raced.err && /changed this setlist/.test(raced.err), "starting a new setlist where one appeared meanwhile is also caught", raced.err && raced.err.split("\n")[0]);

  console.log("\nLIMITS");
  const long = tries(() => db.sql(`select * from save_event_setlist('${gig}', jsonb_build_array(repeat('x', 121)), null, true)`, STELLA));
  ok(long.err && /up to 120 characters/.test(long.err), "a 121-character title is refused with a sentence", long.err && long.err.split("\n")[0]);
  const many = tries(() => db.sql(`select * from save_event_setlist('${gig}', (select jsonb_agg('Song ' || g) from generate_series(1, 81) g), null, true)`, STELLA));
  ok(many.err && /up to 80 songs/.test(many.err), "81 songs are refused", many.err && many.err.split("\n")[0]);
  const eighty = db.sql(`select song_count from save_event_setlist('${gig}', (select jsonb_agg('Song ' || g) from generate_series(1, 80) g), null, true)`, STELLA);
  ok(eighty === "80", "80 is fine", eighty);
  const notList = tries(() => db.sql(`select * from save_event_setlist('${gig}', '{"t":"x"}'::jsonb, null, true)`, STELLA));
  ok(notList.err && /list of songs/.test(notList.err), "something that isn't a list is refused", notList.err && notList.err.split("\n")[0]);

  console.log("\nREMOVING");
  const base2 = db.sql(`select updated_at from event_setlists where event_id = '${gig}'`);
  const cleared = db.sql(`select song_count from save_event_setlist('${gig}', '[]'::jsonb, '${base2}')`, STELLA);
  ok(cleared === "0" && db.sql(`select count(*) from event_setlists where event_id = '${gig}'`) === "0",
     "saving an empty list removes the setlist", cleared);
  db.sql(`delete from band_events where id = '${prac}'`);
  ok(db.sql(`select count(*) from event_setlists`) === "0", "deleting the practice deletes its setlist with it");
  const gone = tries(() => db.sql(`select * from save_event_setlist('${prac}', '["x"]'::jsonb)`, KAI));
  ok(gone.err && /has been deleted/.test(gone.err), "and saving to a deleted date says so", gone.err && gone.err.split("\n")[0]);
} finally { db.stop(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
