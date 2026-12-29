/*  Deleting a message you sent. 48_delete_messages.sql on a real
    Postgres: you can delete your own, never anybody else's, and a
    signed-out visitor cannot call it at all. */
const fs = require("fs"), path = require("path");
const { start, BASE, BACKEND } = require("./pgtest");
let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + extra : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };
const ME = "00000000-0000-0000-0000-0000000000a1", YOU = "00000000-0000-0000-0000-0000000000a2";
const C = "00000000-0000-0000-0000-0000000000c1";
const M1 = "00000000-0000-0000-0000-0000000000e1", M2 = "00000000-0000-0000-0000-0000000000e2", M3 = "00000000-0000-0000-0000-0000000000e3";
const db = start();
try {
  db.sql(BASE + `
    create role anon;
    create schema if not exists extensions;
    create table conversations(id uuid primary key);
    create table messages(id uuid primary key, conversation_id uuid references conversations on delete cascade,
      sender_id uuid references profiles on delete set null, body text, clip_path text, created_at timestamptz default now());
    insert into profiles(id, display_name, handle) values ('${ME}','Stella','stella'),('${YOU}','Pasha','pasha');
    insert into conversations values ('${C}');
    insert into messages(id, conversation_id, sender_id, body, clip_path) values
      ('${M1}','${C}','${ME}','hey', null),
      ('${M2}','${C}','${YOU}','hi back', null),
      ('${M3}','${C}','${ME}', null, 'clips/${C}/x.m4a');
  `);

  console.log("\nINSTALLING");
  const i1 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "48_delete_messages.sql"), "utf8")));
  ok(!i1.err, "48_delete_messages.sql installs", i1.err);
  const i2 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "48_delete_messages.sql"), "utf8")));
  ok(!i2.err, "and runs a second time without harm", i2.err);

  console.log("\nWHO CAN DELETE WHAT");
  const notMine = db.sql(`select count(*) from delete_my_message('${M2}')`, ME);
  ok(notMine === "0" && db.sql(`select count(*) from messages where id='${M2}'`) === "1",
     "you cannot delete somebody else's message", notMine);
  const mine = db.sql(`select conversation_id from delete_my_message('${M1}')`, ME);
  ok(mine === C && db.sql(`select count(*) from messages where id='${M1}'`) === "0",
     "you can delete your own, and it is gone for everybody", mine);
  const clip = db.sql(`select clip_path from delete_my_message('${M3}')`, ME);
  ok(clip === `clips/${C}/x.m4a`, "a deleted clip hands back its file so the app can remove that too", clip);
  const again = db.sql(`select count(*) from delete_my_message('${M1}')`, ME);
  ok(again === "0", "deleting twice is harmless", again);
  const anon = tries(() => db.sql(`select * from delete_my_message('${M2}')`));
  ok(!!anon.err && db.sql(`select count(*) from messages where id='${M2}'`) === "1",
     "a signed-out visitor deletes nothing", anon.err && anon.err.split("\n")[0]);
  ok(db.sql(`select has_function_privilege('anon','delete_my_message(uuid)','execute')`) === "f",
     "and is not even allowed to call it");
} finally { db.stop(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
