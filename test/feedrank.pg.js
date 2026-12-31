/*  The ranked feed and the ad server, run for real.

    Starts a throwaway Postgres, builds just enough of Jammy's schema
    for 44_feed_ranked.sql to install unchanged, fills it with posts
    at known distances and dates, and checks the order people would
    actually see.

    PostGIS is not available here, so geography/geometry are stand-in
    domains over Postgres's own point type, with st_x / st_y to match.
    The migration only ever reads coordinates through jammy_lat() and
    jammy_lng(), so the same file runs here and on Supabase.

    Stella, 28 Dec: "do those adjustments to the feed, also adding in
    paid promotion advertisements which will take some form of
    priority without ruining or dominating the feed". */
const { execFileSync } = require("child_process");
const fs = require("fs"), path = require("path"), os = require("os");

const BIN = "/usr/lib/postgresql/16/bin";
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "jammy-pg-"));
const PORT = String(55000 + Math.floor(Math.random() * 900));
const MIGRATION = path.join(__dirname, "..", "backend", "44_feed_ranked.sql");
const FRESH = path.join(__dirname, "..", "backend", "52_feed_fresh.sql");
const asPg = (cmd, args, opts = {}) => {
  const isRoot = process.getuid && process.getuid() === 0;
  return isRoot
    ? execFileSync("runuser", ["-u", "postgres", "--", cmd, ...args], { encoding: "utf8", ...opts })
    : execFileSync(cmd, args, { encoding: "utf8", ...opts });
};
let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + extra : "")) } };

function sql(text, uid) {
  const pre = uid ? `set test.uid = '${uid}';\n` : "set test.uid = '';\n";
  return asPg(`${BIN}/../../../../bin/psql`.replace(/.*/, "psql"),
    ["-h", DIR, "-p", PORT, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-qAtX", "-F", "|"],
    { input: pre + text }).trim();
}

const V = "00000000-0000-0000-0000-00000000000a";     // the viewer, in Boston
const NEAR = "00000000-0000-0000-0000-00000000000b";  // Cambridge, ~3 miles
const MID = "00000000-0000-0000-0000-00000000000c";   // Worcester, ~40 miles
const FAR = "00000000-0000-0000-0000-00000000000d";   // Los Angeles
const NOWHERE = "00000000-0000-0000-0000-00000000000e"; // no location set
const T = "2027-01-10 18:00:00+00";                  // "now", fixed

(async () => {
  try {
    fs.chmodSync(DIR, 0o777);
    asPg(`${BIN}/initdb`, ["-D", path.join(DIR, "data"), "-U", "postgres", "--auth=trust", "-E", "UTF8"], { stdio: "pipe" });
    asPg(`${BIN}/pg_ctl`, ["-D", path.join(DIR, "data"), "-o", `-p ${PORT} -k ${DIR} -c listen_addresses=''`, "-l", path.join(DIR, "log"), "-w", "start"], { stdio: "pipe" });

    sql(`
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create domain geometry as point;
      create domain geography as point;
      create function st_y(g geometry) returns double precision language sql immutable as $$ select g[1] $$;
      create function st_x(g geometry) returns double precision language sql immutable as $$ select g[0] $$;

      create table profiles(id uuid primary key, display_name text, handle text, city text, photo_path text,
        location geography, is_banned boolean not null default false,
        genres text[] not null default '{}', instruments text[] not null default '{}');
      create table bands(id uuid primary key, name text, avatar_path text);
      create table posts(id uuid primary key default gen_random_uuid(), author_id uuid references profiles,
        body text, tag text, track_id uuid, media_path text, fields jsonb not null default '{}',
        created_at timestamptz not null default now(), like_count int not null default 0,
        comment_count int not null default 0, band_id uuid references bands, edited_at timestamptz,
        poster_path text, lat double precision, lng double precision, place text);
      create table post_likes(post_id uuid, user_id uuid);
      create table blocks(a uuid, b uuid);
      create function blocked_between(x uuid, y uuid) returns boolean language sql stable as
        $$ select exists(select 1 from blocks where (a = x and b = y) or (a = y and b = x)) $$;

      create table advertisers(id uuid primary key default gen_random_uuid(), name text not null, kind text not null);
      create table ads(id uuid primary key default gen_random_uuid(), advertiser_id uuid not null references advertisers,
        headline text not null, body text not null, cta_label text not null, cta_url text not null, image_path text,
        target_cities text[], target_genres text[], target_instruments text[], cpm_cents int not null default 0,
        daily_budget_cents int, starts_at timestamptz, ends_at timestamptz, active boolean not null default true);
      create table ad_events(id bigserial primary key, ad_id uuid not null references ads on delete cascade,
        user_id uuid, kind text not null check (kind in ('impression','click')), created_at timestamptz not null default now());
      create table ad_daily(ad_id uuid references ads on delete cascade, day date not null,
        impressions bigint not null default 0, clicks bigint not null default 0, primary key (ad_id, day));
      create function roll_up_ad_event() returns trigger language plpgsql as $$
      declare d date := (new.created_at at time zone 'utc')::date;
      begin
        insert into ad_daily (ad_id, day, impressions, clicks)
        values (new.ad_id, d, case when new.kind='impression' then 1 else 0 end, case when new.kind='click' then 1 else 0 end)
        on conflict (ad_id, day) do update
          set impressions = ad_daily.impressions + case when new.kind='impression' then 1 else 0 end,
              clicks = ad_daily.clicks + case when new.kind='click' then 1 else 0 end;
        return null;
      end $$;
      create trigger ad_events_rollup after insert on ad_events for each row execute function roll_up_ad_event();
    `);

    console.log("\nINSTALLING 44_feed_ranked.sql");
    let installed = true;
    try { sql(fs.readFileSync(MIGRATION, "utf8")); } catch (e) { installed = false; console.log(String(e.stderr || e.message).slice(0, 600)); }
    ok(installed, "the migration installs cleanly");
    let again = true;
    try { sql(fs.readFileSync(MIGRATION, "utf8")); } catch (e) { again = false; }
    ok(again, "and can be run a second time without harm");
    let freshOK = true;
    try { sql(fs.readFileSync(FRESH, "utf8")); sql(fs.readFileSync(FRESH, "utf8")); } catch (e) { freshOK = false; console.log(String(e.stderr || e.message).slice(0, 600)); }
    ok(freshOK, "52_feed_fresh.sql installs on top, twice");
    if (!installed) throw new Error("stop");

    /*  People. point(x, y) is (longitude, latitude). */
    sql(`
      insert into profiles(id, display_name, handle, city, location) values
        ('${V}',      'Viewer',  'viewer',  'Boston',            point(-71.0589, 42.3601)),
        ('${NEAR}',   'Kai',     'kai',     'Cambridge',         point(-71.1097, 42.3736)),
        ('${MID}',    'Wes',     'wes',     'Worcester',         point(-71.8023, 42.2626)),
        ('${FAR}',    'Lola',    'lola',    'Los Angeles',       point(-118.2437, 34.0522)),
        ('${NOWHERE}','Nadia',   'nadia',   null,                null);
    `);

    /*  Posts, each named for what it is. Times are relative to T. */
    const P = (name, author, hoursAgo, extra = "") =>
      `insert into posts(id, author_id, body, tag, fields, created_at, lat, lng, place)
       values (md5('${name}')::uuid, '${author}', '${name}', ${extra || "'note', '{}'::jsonb"},
               timestamptz '${T}' - interval '${hoursAgo} hours', ${extra.includes("PIN") ? "" : "null, null, null"});`;
    const gig = (name, author, hoursAgo, eventInHours, pin) => {
      const when = `to_char((timestamptz '${T}' + interval '${eventInHours} hours') at time zone 'UTC', 'YYYY-MM-DD')`;
      const time = `to_char((timestamptz '${T}' + interval '${eventInHours} hours') at time zone 'UTC', 'HH24:MI')`;
      return `insert into posts(id, author_id, body, tag, fields, created_at, lat, lng, place)
        values (md5('${name}')::uuid, '${author}', '${name}', 'show',
                jsonb_build_object('when', ${when}, 'time', ${time}, 'venue', 'Somewhere'),
                timestamptz '${T}' - interval '${hoursAgo} hours',
                ${pin ? pin.lat : "null"}, ${pin ? pin.lng : "null"}, ${pin ? "'The Middle East'" : "null"});`;
    };
    const cambridge = { lat: 42.3651, lng: -71.1036 };
    sql([
      P("far-1h", FAR, 1),
      P("near-3h", NEAR, 3),
      P("near-10h", NEAR, 10),
      P("far-5h", FAR, 5),
      P("mid-2h", MID, 2),
      P("nowhere-30m", NOWHERE, 0.5),
      P("near-1.5h", NEAR, 1.5),
      P("my-post-1m", V, 1 / 60),
      P("my-post-3h", V, 3),
      gig("flamingos-gig-this-morning", NEAR, 4, 30),
      gig("gig-near-next-week-old", NEAR, 10, 24 * 5),
      gig("gig-near-tomorrow-old", FAR, 240, 20, cambridge),   // LA author, but the venue is pinned in Cambridge
      gig("gig-near-next-week", NEAR, 2, 24 * 6),
      gig("gig-far-tomorrow", FAR, 1.5, 20),
      gig("gig-near-over", NEAR, 30, -48),
      P("future-post", NEAR, -2),                               // posted after "now": waits for a refresh
      `insert into posts(id, author_id, body, tag, fields, created_at)
         values (md5('bad-date')::uuid, '${NEAR}', 'bad-date', 'show', '{"when":"2027-13-45"}', timestamptz '${T}' - interval '20 hours');`,
    ].join("\n"));

    const feed = (uid, extra = "") => sql(
      `select body, round(miles), score from feed_ranked(timestamptz '${T}'${extra}) order by score desc, id desc;`, uid)
      .split("\n").filter(Boolean).map(l => { const [b, m, s] = l.split("|"); return { b, m: m === "" ? null : +m, s: +s }; });

    console.log("\nTHE ORDER SOMEBODY IN BOSTON SEES");
    const f = feed(V);
    const order = f.map(x => x.b);
    console.log("      " + order.join(" > "));
    const at = n => order.indexOf(n);
    ok(at("my-post-1m") === 0, "the post you just made is first in your own feed (Facebook, Instagram)", order.join(", "));
    ok(at("flamingos-gig-this-morning") > at("far-1h") && at("flamingos-gig-this-morning") > at("nowhere-30m"),
       "a nearby gig posted this morning no longer sits above posts made since", order.join(", "));
    ok(at("my-post-3h") > at("far-1h") && at("my-post-3h") < at("far-5h"), "after an hour, your post takes its normal place by time");
    ok(at("gig-near-tomorrow-old") > -1 && at("gig-near-tomorrow-old") < at("far-5h"),
       "a nearby gig happening tomorrow comes back up as a reminder, though it was announced ten days ago", order.join(", "));
    ok(at("gig-near-next-week") < at("far-1h"), "a nearby gig announced two hours ago gets a small lift");
    ok(at("near-1.5h") < at("far-1h"), "something nearby gets a small edge over something far away of about the same age");
    ok(at("far-1h") < at("near-3h"), "but newer wins: a far post from 1 hour ago beats a nearby one from 3 hours ago");
    ok(at("far-5h") < at("near-10h"), "and a far post from 5 hours ago beats a nearby one from 10");
    ok(at("far-1h") < at("far-5h"), "far posts still appear, newest first among themselves");
    ok(at("mid-2h") > -1 && at("mid-2h") < at("far-5h"), "something 40 miles away gets part of the lift (it fades with distance)");
    ok(at("gig-far-tomorrow") > at("far-1h") && at("gig-far-tomorrow") < at("near-3h"), "a gig across the country gets no special treatment: just its time", order.join(", "));
    ok(at("gig-near-next-week-old") > at("near-3h") && at("gig-near-next-week-old") > at("far-5h"),
       "a gig near you next week is NOT pinned at the top until it happens (44 did that)", order.join(", "));
    ok(at("gig-near-over") === order.length - 1 || at("gig-near-over") > at("near-10h"), "a gig that's over sinks below newer posts");
    ok(at("bad-date") > -1, "a gig with a date that makes no sense still shows (it just isn't treated as a gig)");
    ok(at("future-post") === -1, "a post made after the feed was opened waits for the next refresh, so pages never shift");
    ok(at("nowhere-30m") > -1, "posts from someone with no location still appear");
    const miles = Object.fromEntries(f.map(x => [x.b, x.m]));
    ok(miles["near-3h"] === 3 && miles["mid-2h"] >= 38 && miles["mid-2h"] <= 42 && miles["far-1h"] > 2500,
       "distances come out right (Cambridge 3, Worcester ~40, LA ~2,600)", JSON.stringify(miles));
    ok(miles["gig-near-tomorrow-old"] <= 3, "a gig's own venue pin counts, not where its poster lives", JSON.stringify(miles["gig-near-tomorrow-old"]));

    console.log("\nSOMEBODY WITH NO LOCATION");
    const nf = feed(NOWHERE).map(x => x.b);
    const chron = sql(`select body from posts where created_at <= timestamptz '${T}' order by created_at desc, id desc`).split("\n");
    const fresh = nf.filter(b => !["gig-near-over", "gig-near-tomorrow-old", "gig-far-tomorrow", "gig-near-next-week", "flamingos-gig-this-morning", "gig-near-next-week-old", "nowhere-30m"].includes(b));
    ok(JSON.stringify(fresh) === JSON.stringify(chron.filter(b => fresh.includes(b))),
       "gets the plain newest-first feed", nf.join(", "));

    console.log("\nPAGING");
    const all = feed(V).map(x => x.b);
    let seen = [], cur = null, guard = 0;
    while (guard++ < 20) {
      const page = sql(`select body, score, id from feed_ranked(timestamptz '${T}', ${cur ? cur.s : "null"}, ${cur ? `'${cur.id}'` : "null"}, 3);`, V)
        .split("\n").filter(Boolean).map(l => { const [b, s, id] = l.split("|"); return { b, s, id }; });
      if (!page.length) break;
      seen = seen.concat(page.map(x => x.b));
      cur = page[page.length - 1];
    }
    ok(JSON.stringify(seen) === JSON.stringify(all), "three at a time, every post appears exactly once, in the same order", seen.join(", "));

    console.log("\nBLOCKS AND BANS STILL APPLY");
    sql(`insert into blocks values ('${V}', '${FAR}'); update profiles set is_banned = true where id = '${MID}';`);
    const bf = feed(V).map(x => x.b);
    ok(!bf.some(b => /^far-|gig-far|gig-near-tomorrow-old/.test(b)), "nothing from someone you blocked", bf.join(", "));
    ok(!bf.includes("mid-2h"), "nothing from a banned account");
    sql(`delete from blocks; update profiles set is_banned = false;`);

    console.log("\nPAID PROMOTIONS: WHO CAN BE SHOWN WHAT");
    sql(`
      insert into advertisers(id, name, kind) values
        (md5('a1')::uuid, 'Sound Museum', 'venue'),
        (md5('a2')::uuid, 'Guitar Shop', 'brand'),
        (md5('a3')::uuid, 'LA Club', 'venue'),
        (md5('a4')::uuid, 'Old Promo', 'brand');
      insert into ads(id, advertiser_id, headline, body, cta_label, cta_url, target_cities, target_genres, target_instruments, starts_at, ends_at, active) values
        (md5('ad-boston')::uuid, md5('a1')::uuid, 'Rooms by the hour', 'b', 'Book', 'https://example.com', array['Boston, MA'], null, null, now() - interval '1 day', now() + interval '6 days', true),
        (md5('ad-all')::uuid,    md5('a2')::uuid, 'Strings sale', 'b', 'Shop', 'https://example.com', null, '{}', '{}', now() - interval '1 day', now() + interval '6 days', true),
        (md5('ad-la')::uuid,     md5('a3')::uuid, 'Open mic', 'b', 'Go', 'https://example.com', array['Los Angeles'], null, null, now() - interval '1 day', now() + interval '6 days', true),
        (md5('ad-ended')::uuid,  md5('a4')::uuid, 'Last week', 'b', 'Go', 'https://example.com', null, null, null, now() - interval '9 days', now() - interval '2 days', true),
        (md5('ad-off')::uuid,    md5('a4')::uuid, 'Switched off', 'b', 'Go', 'https://example.com', null, null, null, now() - interval '1 day', now() + interval '6 days', false);
    `);
    const ads = uid => sql(`select headline from feed_ads(6) order by headline;`, uid).split("\n").filter(Boolean);
    const vb = ads(V);
    ok(vb.includes("Rooms by the hour"), "a venue targeting 'Boston, MA' reaches someone whose city is 'Boston'", vb.join(", "));
    ok(vb.includes("Strings sale"), "an ad with an empty target reaches everyone (the old function silently skipped these)");
    ok(!vb.includes("Open mic"), "an LA venue's ad does not reach Boston");
    ok(!vb.includes("Last week") && !vb.includes("Switched off"), "an ad that has ended, or been switched off, is never served");
    ok(ads(null).length === 0, "nobody signed out is served anything");

    console.log("\nCOUNTING VIEWS AND TAPS");
    const log = (ad, kind, uid) => sql(`select log_ad_event(md5('${ad}')::uuid, '${kind}');`, uid);
    ok(log("ad-all", "impression", V) === "t", "a view is counted");
    ok(log("ad-all", "impression", V) === "f", "the same person seeing it again within half an hour is not counted twice");
    ok(log("ad-all", "impression", NEAR) === "t", "a different person seeing it is");
    ok(log("ad-all", "click", V) === "t" && log("ad-all", "click", V) === "f", "a tap is counted once, even if double-tapped");
    ok(log("ad-off", "impression", V) === "f", "nothing is counted for an ad that isn't running");
    ok(log("ad-all", "share", V) === "f", "only views and taps are accepted");
    ok(sql(`select log_ad_event(md5('ad-all')::uuid, 'impression');`) === "f", "nobody signed out can log anything");
    const daily = sql(`select impressions, clicks from ad_daily where ad_id = md5('ad-all')::uuid`);
    ok(daily === "2|1", "the daily totals an advertiser is sent add up (2 views, 1 tap)", daily);
    const rot = sql(`select headline from feed_ads(6) limit 1;`, V);
    ok(rot === "Rooms by the hour", "the least-shown ad today comes first, so advertisers share the slots", rot);
  } catch (e) {
    if (e.message !== "stop") { fail++; console.log("  ✗ crashed: " + (e.stderr || e.message)); }
  } finally {
    try { asPg(`${BIN}/pg_ctl`, ["-D", path.join(DIR, "data"), "-m", "immediate", "stop"], { stdio: "pipe" }); } catch (e) {}
    try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) {}
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
