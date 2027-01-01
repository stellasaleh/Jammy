/*  A throwaway Postgres for testing migrations, shared by the *.pg.js
    tests. PostGIS is not available here, so geography / geometry are
    stand-in domains over Postgres's own point type, with st_x / st_y.
    The migrations only ever read coordinates through jammy_lat() and
    jammy_lng(), so the same files run here and on Supabase. */
const { execFileSync } = require("child_process");
const fs = require("fs"), path = require("path"), os = require("os");

const BIN = "/usr/lib/postgresql/16/bin";

function start(extra = "") {
  const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "jammy-pg-"));
  const PORT = String(55000 + Math.floor(Math.random() * 900));
  const isRoot = process.getuid && process.getuid() === 0;
  const asPg = (cmd, args, opts = {}) => isRoot
    ? execFileSync("runuser", ["-u", "postgres", "--", cmd, ...args], { encoding: "utf8", ...opts })
    : execFileSync(cmd, args, { encoding: "utf8", ...opts });
  fs.chmodSync(DIR, 0o777);
  asPg(`${BIN}/initdb`, ["-D", path.join(DIR, "data"), "-U", "postgres", "--auth=trust", "-E", "UTF8"], { stdio: "pipe" });
  asPg(`${BIN}/pg_ctl`, ["-D", path.join(DIR, "data"), "-o", `-p ${PORT} -k ${DIR} -c listen_addresses='' ${extra}`,
    "-l", path.join(DIR, "log"), "-w", "start"], { stdio: "pipe" });
  const sql = (text, uid) => asPg("psql",
    ["-h", DIR, "-p", PORT, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-qAtX", "-F", "|"],
    { stdio: ["pipe", "pipe", "pipe"], input: (uid ? `set test.uid = '${uid}';\n` : "set test.uid = '';\n") + text }).trim();
  const stop = () => {
    try { asPg(`${BIN}/pg_ctl`, ["-D", path.join(DIR, "data"), "-m", "immediate", "stop"], { stdio: "pipe" }); } catch (e) {}
    try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) {}
  };
  return { sql, stop, DIR, PORT, isRoot };
}

/*  Just enough of Jammy's schema for 44 and 45 to install unchanged. */
const BASE = `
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
  create table bands(id uuid primary key default gen_random_uuid(), name text not null, city text,
    genres text[] not null default '{}', avatar_path text, location geography);
  create table band_members(id uuid primary key default gen_random_uuid(), band_id uuid not null references bands on delete cascade,
    user_id uuid references profiles on delete cascade, is_admin boolean not null default false);
  create function is_band_member(b uuid) returns boolean language sql stable as
    $$ select exists (select 1 from band_members where band_id = b and user_id = auth.uid()) $$;
  create table band_events(id uuid primary key default gen_random_uuid(), band_id uuid not null references bands on delete cascade,
    kind text not null check (kind in ('practice','gig','recording','call')), starts_at timestamptz not null, ends_at timestamptz,
    place text, address text, note text, recurrence text,
    visibility text not null check (visibility in ('members','public')),
    created_by uuid references profiles on delete set null, created_at timestamptz not null default now(),
    private_function boolean not null default false,
    constraint rehearsals_never_public check (visibility = 'members' or kind in ('gig','recording')));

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
`;

module.exports = { start, BASE, BACKEND: path.join(__dirname, "..", "backend") };
