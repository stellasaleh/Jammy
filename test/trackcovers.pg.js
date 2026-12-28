/*  Track covers: the radio chart and a person's tracks hand back the
    cover. 47_track_covers.sql, on a real Postgres, over 21_chart.sql's
    functions as they are on Supabase today. */
const fs = require("fs"), path = require("path");
const { start, BASE, BACKEND } = require("./pgtest");
let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + extra : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };
const ME = "00000000-0000-0000-0000-0000000000a1", T1 = "00000000-0000-0000-0000-0000000000c1", T2 = "00000000-0000-0000-0000-0000000000c2";
const db = start();
try {
  db.sql(BASE + `
    create role anon;
    create table tracks(id uuid primary key, owner_id uuid references profiles, title text not null, audio_path text not null,
      cover_path text, duration_ms int, key text, bpm int, is_public boolean not null default true, created_at timestamptz not null default now());
    create table play_daily(track_id uuid references tracks, day date not null, plays bigint not null default 0, listeners int not null default 0);
    create table chart_history(week_start date not null, track_id uuid not null, position int not null, score numeric);
    create view weekly_chart_v as select t.id as track_id, t.title, t.owner_id, t.key, t.bpm,
      coalesce(sum(d.plays),0)::bigint as plays, coalesce(sum(d.listeners),0)::int as listeners,
      (coalesce(sum(d.plays),0))::numeric(14,2) as score
      from tracks t left join play_daily d on d.track_id = t.id join profiles p on p.id = t.owner_id
      where t.is_public and not p.is_banned group by t.id;
    create schema extensions;
    insert into profiles(id, display_name, handle) values ('${ME}','Stella Saleh','stella');
    insert into tracks(id, owner_id, title, audio_path, cover_path) values
      ('${T1}','${ME}','Porch Song','a/tracks/1.m4a','a/covers/1.jpg'),
      ('${T2}','${ME}','Basement Waltz','a/tracks/2.m4a',null);
  `);
  const old = fs.readFileSync(path.join(BACKEND, "21_chart.sql"), "utf8");
  const grab = (name) => (old.match(new RegExp("create or replace function " + name + "\\([\\s\\S]*?\\n\\$\\$;")) || [""])[0];
  const pre = tries(() => db.sql(grab("weekly_chart") + "\n" + grab("tracks_by")));
  ok(!pre.err, "(today's weekly_chart and tracks_by are in place first)", pre.err);

  console.log("\nINSTALLING");
  const i1 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "47_track_covers.sql"), "utf8")));
  ok(!i1.err, "47_track_covers.sql installs over them", i1.err);
  const i2 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "47_track_covers.sql"), "utf8")));
  ok(!i2.err, "and runs a second time without harm", i2.err);

  console.log("\nTHE RADIO AND A PERSON'S TRACKS HAND BACK THE COVER");
  const chart = db.sql(`select title || '=' || coalesce(cover_path,'-') from weekly_chart(10) order by title`, ME).split("\n");
  ok(chart.join(",") === "Basement Waltz=-,Porch Song=a/covers/1.jpg", "the radio chart includes each track's cover (or none)", chart.join(","));
  const mine = db.sql(`select title || '=' || coalesce(cover_path,'-') from tracks_by('${ME}') order by title`, ME).split("\n");
  ok(mine.join(",") === "Basement Waltz=-,Porch Song=a/covers/1.jpg", "and so does somebody's list of tracks", mine.join(","));
  const cols = db.sql(`select string_agg(parameter_name, ',' order by ordinal_position) from information_schema.parameters p
     join information_schema.routines r on r.specific_name = p.specific_name where r.routine_name = 'weekly_chart' and p.parameter_mode = 'OUT'`);
  ok(cols === "track_id,title,key,bpm,audio_path,owner_id,artist_name,artist_handle,artist_photo,plays,listeners,last_week_rank,rank,is_new,move,mine,cover_path",
     "every column the app already reads is still there, in the same order", cols);
} finally { db.stop(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
