-- ============================================================
--  30_post_as_band.sql — the composer can name a band
--
--  28_band_voice.sql gave posts a band_id and the rule that you
--  may only use one for a band you are in. What it did not do is
--  give the app a way to SET it, because every post the app makes
--  goes through add_post(), not through a direct insert, and
--  add_post() knew nothing about bands.
--
--  The tempting shortcut was to have the composer insert into
--  posts directly when a band is chosen. That would have skipped
--  add_post()'s checks, and one of them matters:
--
--      if p_media_path is not null
--         and split_part(p_media_path, '/', 1) <> me::text then
--        raise exception 'that file is not yours';
--
--  — you may only attach a file out of your own folder. Routing
--  band posts around that would have meant a band post could
--  attach somebody else's upload. A band is not a reason to check
--  less.
--
--  So add_post() learns about bands instead.
--
--  DROP then CREATE, not CREATE OR REPLACE: adding a parameter
--  makes a new signature rather than replacing the old one, and
--  the two would then be ambiguous for any five-argument call.
--  Wrapped, so a live database never has a moment with no way to
--  post.
-- ============================================================

begin;

--  Drop the FIVE-argument version, which is the one that exists
--  before this file has ever run. On a second run that drop finds
--  nothing, which is fine — the create below is a REPLACE, so it
--  takes over the six-argument version this file made last time.
--  Written as create-not-replace it collided with itself:
--
--      ERROR: function "add_post" already exists with same argument types
--
--  caught by the harness check that every migration can be run
--  twice, because a migration you cannot re-run is one you cannot
--  safely apply to a database whose state you are unsure of.
drop function if exists add_post(text, text, jsonb, text, uuid);

--  Later migrations supersede this with longer versions of
--  add_post(): 38 adds a poster frame, 41 adds a pin. If one of
--  them is already here, STOP: re-running this file would stand a
--  second add_post() up beside it, and PostgREST would have to
--  guess which one a call meant.
--
--  The test is "does a LONGER one exist", not "does version 38
--  exist". Naming the specific successor meant this guard had to be
--  edited every time a new argument was added, and it was already
--  wrong once — 41 landed, the guard was still looking for the
--  seven-argument version, and the re-run check caught it standing
--  up a duplicate. Counting arguments needs no maintenance.
--
--  Migrations get re-run — that is the point of them being
--  re-runnable — and "re-runnable" has to mean "ends in the right
--  state", not "executes without error". A file that quietly
--  reinstates the version before it is a downgrade wearing a
--  migration's clothes.
do $guard$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'add_post'
                and p.pronargs > 6) then
    raise notice 'SKIPPING — a newer add_post() is already installed.';
    return;
  end if;

  execute $fn$
create or replace function add_post(
  p_body text default '',
  p_tag text default null,
  p_fields jsonb default '{}'::jsonb,
  p_media_path text default null,
  p_track_id uuid default null,
  p_band_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = public, extensions as $body$
declare
  me uuid := (select auth.uid());
  id_out uuid;
begin
  if me is null then raise exception 'not signed in'; end if;

  if coalesce(btrim(p_body),'') = ''
     and p_media_path is null and p_track_id is null
     and coalesce(p_fields,'{}'::jsonb) = '{}'::jsonb then
    raise exception 'A post needs something in it — a few words, a picture or a track.';
  end if;

  -- you may only attach a file out of your own folder
  if p_media_path is not null
     and split_part(p_media_path, '/', 1) <> me::text then
    raise exception 'that file is not yours';
  end if;

  --  Speaking for a band is checked HERE as well as by the policy
  --  on posts. This function is security definer, so it runs with
  --  the owner's rights and the policy does not apply to its own
  --  insert — without this check the rule added in 28 would be
  --  bypassed by the very path the app uses, which is the only
  --  path that matters.
  --
  --  The message is written for the person reading it, because
  --  this one is reachable from the composer: being removed from
  --  a band between opening the sheet and pressing Post is an
  --  ordinary thing to happen, not an attack.
  if p_band_id is not null and not is_band_member(p_band_id) then
    raise exception 'You are not in that band any more, so you cannot post as it.';
  end if;

  insert into posts (author_id, body, tag, fields, media_path, track_id, band_id)
  values (me, coalesce(btrim(p_body),''), nullif(btrim(coalesce(p_tag,'')),''),
          coalesce(p_fields,'{}'::jsonb), p_media_path, p_track_id, p_band_id)
  returning id into id_out;

  return id_out;
end $body$;
  $fn$;

  execute 'revoke all on function add_post(text, text, jsonb, text, uuid, uuid) from public';
  execute 'grant execute on function add_post(text, text, jsonb, text, uuid, uuid) to authenticated';
end $guard$;

commit;

-- ------------------------------------------------------------
--  Proof
-- ------------------------------------------------------------
do $$
declare n int;
begin
  --  exactly one add_post, or calls become ambiguous. This holds
  --  whether this file installed it or skipped because 38 had
  --  already put a newer one here — in both cases there must be
  --  exactly one, and it must take a band.
  select count(*) into n from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'add_post';
  if n <> 1 then
    raise exception 'there are % versions of add_post() — calls will be ambiguous', n;
  end if;

  select count(*) into n
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'add_post'
     and 'p_band_id' = any (p.proargnames);
  if n <> 1 then raise exception 'add_post() cannot be given a band'; end if;

  select count(*) into n
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'add_post'
     and pg_get_functiondef(p.oid) like '%is_band_member(p_band_id)%';
  if n <> 1 then
    raise exception 'add_post() does not check band membership, and it is definer — the policy will not save you';
  end if;

  raise notice 'OK — the composer can post as a band, and only a real one.';
end $$;
