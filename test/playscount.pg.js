/*  Plays: a listen that arrives as 14 seconds counts, the dropped
    ones are counted once (never twice), and the old rules stand.
    49_plays_count.sql on a real Postgres. */
const fs = require("fs"), path = require("path");
const { start, BASE, BACKEND } = require("./pgtest");
let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + extra : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };
const RK = "00000000-0000-0000-0000-0000000000a1", SO = "00000000-0000-0000-0000-0000000000a2";
const XMAS = "00000000-0000-0000-0000-0000000000c1", SHORT = "00000000-0000-0000-0000-0000000000c2";
const db = start();
try {
  db.sql(BASE + `
    create role anon;
    create schema if not exists extensions;
    create table tracks(id uuid primary key, owner_id uuid, title text, duration_ms int, play_count int not null default 0);
    create table plays(id bigserial primary key, track_id uuid not null references tracks, user_id uuid, seconds int not null,
      source text, created_at timestamptz not null default now());
    create table play_dedupe(track_id uuid not null, user_id uuid not null, day date not null, primary key(track_id,user_id,day));
    create table play_daily(track_id uuid not null, day date not null, plays bigint not null default 0, listeners int not null default 0,
      primary key(track_id, day));
    insert into profiles(id, display_name, handle) values ('${RK}','Ragtime Kid','rk'),('${SO}','Sophia','so');
    insert into tracks(id, owner_id, title, duration_ms) values ('${XMAS}','${RK}','Christmas Time Is Here',259241),
      ('${SHORT}','${RK}','Drum take',9000);
  `);
  /*  Today's rule (33), and today's data: Sophia's 14, Ragtime's 124, Ragtime's 14. */
  const old = fs.readFileSync(path.join(BACKEND, "33_short_tracks_count.sql"), "utf8");
  const fn = (old.match(/create or replace function roll_up_play\(\)[\s\S]*?\nend \$\$;/) || [""])[0];
  db.sql(fn + `
    create trigger plays_rollup after insert on plays for each row execute function roll_up_play();
    insert into plays(track_id,user_id,seconds) values ('${XMAS}','${SO}',14),('${XMAS}','${RK}',124),('${XMAS}','${RK}',14);`);
  ok(db.sql(`select play_count from tracks where id='${XMAS}'`) === "1", "(before: only 1 of the 3 listens counted)");

  console.log("\nINSTALLING");
  const i1 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "49_plays_count.sql"), "utf8")));
  ok(!i1.err, "49_plays_count.sql installs", i1.err);
  ok(db.sql(`select play_count from tracks where id='${XMAS}'`) === "3", "the two dropped listens are counted",
     db.sql(`select play_count from tracks where id='${XMAS}'`));
  ok(db.sql(`select plays||'/'||listeners from play_daily where track_id='${XMAS}'`) === "3/2",
     "3 plays by 2 people on the chart", db.sql(`select plays||'/'||listeners from play_daily where track_id='${XMAS}'`));
  const i2 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "49_plays_count.sql"), "utf8")));
  ok(!i2.err && db.sql(`select play_count from tracks where id='${XMAS}'`) === "3", "running it again counts nothing twice", i2.err);

  console.log("\nFROM NOW ON");
  db.sql(`insert into plays(track_id,user_id,seconds) values ('${XMAS}','${SO}',14)`);
  ok(db.sql(`select play_count from tracks where id='${XMAS}'`) === "4", "a listen that arrives as 14 seconds counts");
  db.sql(`insert into plays(track_id,user_id,seconds) values ('${XMAS}','${SO}',8)`);
  ok(db.sql(`select play_count from tracks where id='${XMAS}'`) === "4", "8 seconds of a long song does not");
  db.sql(`insert into plays(track_id,user_id,seconds) values ('${SHORT}','${SO}',9)`);
  ok(db.sql(`select play_count from tracks where id='${SHORT}'`) === "1", "all of a 9-second take still counts");
  db.sql(`insert into plays(track_id,user_id,seconds) values ('${XMAS}',null,60)`);
  ok(db.sql(`select play_count from tracks where id='${XMAS}'`) === "4", "a signed-out listen still does not count");
  ok(db.sql(`select listeners from play_daily where track_id='${XMAS}'`) === "2", "and Sophia is still one listener, however often she plays it");
} finally { db.stop(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
