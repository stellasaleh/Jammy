/*  The whole of Jammy's database, installed into a throwaway Postgres
    exactly as it is on Supabase: every numbered migration, in order,
    unchanged. Only the parts Supabase itself provides are stood in for
    here: the auth and storage schemas, the API roles and the realtime
    publication. PostGIS and pg_cron are the real extensions.

    Use:
      const db = require("./fullschema").startFull();   // up to 50
      const db = require("./fullschema").startFull(51); // up to 51
      db.sql(text)          as the database owner (no row security)
      db.as(uid, text)      as a signed-in user, with row security on
      db.anon(text)         as a signed-out visitor
      db.user(name)         makes a sign-in + profile, returns its id
      db.stop()                                                      */
const fs = require("fs"), path = require("path");
const { start, BACKEND } = require("./pgtest");

const SUPABASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant anon, authenticated, service_role to postgres;

  create schema auth;
  create table auth.users(
    id uuid primary key default gen_random_uuid(),
    email text unique,
    raw_user_meta_data jsonb not null default '{}',
    created_at timestamptz not null default now());
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as
    $$ select case when auth.uid() is null then 'anon' else 'authenticated' end $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on all functions in schema auth to anon, authenticated, service_role;

  create schema storage;
  create table storage.buckets(
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[],
    created_at timestamptz default now(), updated_at timestamptz default now());
  create table storage.objects(
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets,
    name text, owner uuid, metadata jsonb,
    created_at timestamptz default now(), updated_at timestamptz default now(),
    last_accessed_at timestamptz default now(),
    unique (bucket_id, name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
    declare _parts text[];
    begin
      select string_to_array(name, '/') into _parts;
      return _parts[1:array_length(_parts, 1) - 1];
    end $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
  grant select on storage.buckets to anon, authenticated, service_role;
  grant execute on all functions in schema storage to anon, authenticated, service_role;

  create publication supabase_realtime;
`;

function migrations(upto) {
  return fs.readdirSync(BACKEND)
    .filter(f => /^\d\d_.*\.sql$/.test(f))
    .filter(f => parseInt(f, 10) <= upto)
    .sort();
}

function startFull(upto = 50) {
  const pg = start("-c shared_preload_libraries=pg_cron -c cron.database_name=postgres");
  const raw = pg.sql;
  raw(SUPABASE);
  for (const f of migrations(upto)) {
    try {
      raw(fs.readFileSync(path.join(BACKEND, f), "utf8"));
    } catch (e) {
      pg.stop();
      throw new Error(`${f} failed to install:\n${(e.stderr || e.message || "").toString().slice(0, 2000)}`);
    }
  }
  const sql = (text) => raw(text);
  const as = (uid, text) => raw(
    `set role authenticated;\nset test.uid = '${uid}';\n` + text + `\n;reset role;`);
  const anon = (text) => raw(`set role anon;\n` + text + `\n;reset role;`);
  let n = 0;
  const user = (name, extra = {}) => {
    n++;
    const handle = (name || "user" + n).toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20).padEnd(3, "x");
    const email = extra.email || `${handle}${n}@example.com`;
    const id = raw(`insert into auth.users(email) values ('${email}') returning id`);
    raw(`insert into profiles(id, handle, display_name, birth_date, city)
         values ('${id}', '${(handle + n).slice(0, 20)}', '${name || handle}', '1995-01-01', 'Boston')`);
    return id;
  };
  return { sql, as, anon, user, stop: pg.stop, raw, DIR: pg.DIR, PORT: pg.PORT, isRoot: pg.isRoot };
}

module.exports = { startFull, migrations };

if (require.main === module) {
  const t0 = Date.now();
  const db = startFull(parseInt(process.argv[2] || "50", 10));
  console.log("installed", migrations(parseInt(process.argv[2] || "50", 10)).length, "files in", Date.now() - t0, "ms");
  console.log(db.sql("select count(*) from pg_tables where schemaname = 'public'"), "tables");
  db.stop();
}
