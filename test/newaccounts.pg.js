/*  Limits on brand-new accounts, on a real Postgres.

    Stella, 28 Dec: protection "so my app doesn't get flooded with
    bots" - "go for it". 46_new_account_limits.sql. */
const fs = require("fs"), path = require("path");
const { start, BACKEND } = require("./pgtest");

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log("  ✓ " + what) } else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + extra : "")) } };
const tries = (fn) => { try { return { out: fn(), err: null }; } catch (e) { return { out: null, err: String(e.stderr || e.message) }; } };

const id = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const NEW = id(1), OLD = id(2);
const db = start();
try {
  db.sql(`
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key, email text);
    create table profiles(id uuid primary key, display_name text, created_at timestamptz not null default now());
    create table swipes(from_id uuid references profiles on delete cascade, to_id uuid references profiles on delete cascade,
      direction text not null check (direction in ('yes','no')), created_at timestamptz not null default now(),
      primary key (from_id, to_id));
    create table conversations(id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('dm','band')), band_id uuid);
    create table messages(id uuid primary key default gen_random_uuid(), conversation_id uuid not null references conversations on delete cascade,
      sender_id uuid references profiles, body text, created_at timestamptz not null default now());
  `);
  const people = [];
  for (let i = 1; i <= 40; i++) people.push(`('${id(i)}','p${i}', now() - interval '${i === 2 ? "30 days" : "1 hour"}')`);
  db.sql(`insert into auth.users select id::uuid, display_name || '@gmail.com' from (values ${people.map(p => p.replace(/, now\(\).*\)$/, ")")).join(",")}) v(id, display_name);
          insert into profiles(id, display_name, created_at) values ${people.join(",")};`);

  console.log("\nINSTALLING");
  const i1 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "46_new_account_limits.sql"), "utf8")));
  ok(!i1.err, "46_new_account_limits.sql installs", i1.err);
  const i2 = tries(() => db.sql(fs.readFileSync(path.join(BACKEND, "46_new_account_limits.sql"), "utf8")));
  ok(!i2.err, "and runs a second time without harm", i2.err);

  console.log("\n1. CONNECTION REQUESTS FROM A NEW ACCOUNT");
  let err = null;
  for (let i = 3; i <= 22; i++) { const r = tries(() => db.sql(`insert into swipes values ('${NEW}','${id(i)}','yes')`)); if (r.err) { err = r.err; break; } }
  ok(!err, "20 requests in a day go through", err);
  const r21 = tries(() => db.sql(`insert into swipes values ('${NEW}','${id(23)}','yes')`));
  ok(r21.err && /20 connection requests a day/.test(r21.err), "the 21st is refused, and says why", r21.err);
  const no = tries(() => db.sql(`insert into swipes values ('${NEW}','${id(24)}','no')`));
  ok(!no.err, "passing on someone is never limited", no.err);
  const same = tries(() => db.sql(`insert into swipes values ('${NEW}','${id(3)}','yes') on conflict (from_id,to_id) do update set direction = excluded.direction`));
  ok(!same.err, "saying yes again to someone already asked changes nothing and isn't refused", same.err);
  db.sql(`insert into swipes values ('${id(30)}','${NEW}','yes')`);
  const reply = tries(() => db.sql(`insert into swipes values ('${NEW}','${id(30)}','yes')`));
  ok(!reply.err, "saying yes to someone who asked first is a reply, and always allowed", reply.err);
  const flip = tries(() => db.sql(`update swipes set direction = 'yes' where from_id = '${NEW}' and to_id = '${id(24)}'`));
  ok(flip.err && /20 connection requests/.test(flip.err), "changing a no to a yes counts as a request too", flip.err);
  let oerr = null;
  for (let i = 3; i <= 25; i++) { const r = tries(() => db.sql(`insert into swipes values ('${OLD}','${id(i)}','yes')`)); if (r.err) { oerr = r.err; break; } }
  ok(!oerr, "an account older than three days has no limit", oerr);

  console.log("\n2. NEW CONVERSATIONS FROM A NEW ACCOUNT");
  const convs = [];
  for (let i = 0; i < 12; i++) convs.push(db.sql(`insert into conversations(kind) values ('dm') returning id`));
  let merr = null;
  for (let i = 0; i < 10; i++) { const r = tries(() => db.sql(`insert into messages(conversation_id, sender_id, body) values ('${convs[i]}','${NEW}','hi')`)); if (r.err) { merr = r.err; break; } }
  ok(!merr, "10 new conversations in a day go through", merr);
  const m11 = tries(() => db.sql(`insert into messages(conversation_id, sender_id, body) values ('${convs[10]}','${NEW}','hi')`));
  ok(m11.err && /10 conversations a day/.test(m11.err), "the 11th is refused, and says why", m11.err);
  const more = tries(() => db.sql(`insert into messages(conversation_id, sender_id, body) values ('${convs[0]}','${NEW}','also')`));
  ok(!more.err, "writing again in a conversation already started is fine", more.err);
  db.sql(`insert into messages(conversation_id, sender_id, body) values ('${convs[11]}','${id(5)}','hey!')`);
  const ans = tries(() => db.sql(`insert into messages(conversation_id, sender_id, body) values ('${convs[11]}','${NEW}','hi back')`));
  ok(!ans.err, "answering someone who wrote first is always fine", ans.err);
  const band = db.sql(`insert into conversations(kind) values ('band') returning id`);
  const b = tries(() => db.sql(`insert into messages(conversation_id, sender_id, body) values ('${band}','${NEW}','band hi')`));
  ok(!b.err, "band chats aren't limited", b.err);

  console.log("\n3. THROWAWAY INBOXES");
  db.sql(`insert into auth.users values ('${id(90)}','bot@mailinator.com'),('${id(91)}','x@sub.yopmail.com'),('${id(92)}','real@harvard.edu'),('${id(93)}','someone@gmail.com')`);
  const t1 = tries(() => db.sql(`insert into profiles(id, display_name) values ('${id(90)}','bot')`));
  ok(t1.err && /Temporary inboxes/.test(t1.err), "a mailinator.com address can't finish signing up, and is told why", t1.err);
  const t2 = tries(() => db.sql(`insert into profiles(id, display_name) values ('${id(91)}','bot2')`));
  ok(t2.err && /Temporary inboxes/.test(t2.err), "nor a subdomain of one", t2.err);
  const t3 = tries(() => db.sql(`insert into profiles(id, display_name) values ('${id(92)}','real')`));
  const t4 = tries(() => db.sql(`insert into profiles(id, display_name) values ('${id(93)}','real2')`));
  ok(!t3.err && !t4.err, "ordinary addresses (a school, Gmail) sign up as normal", t3.err || t4.err);
} finally {
  db.stop();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
