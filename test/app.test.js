/* Headless test of the live sign-up path.
   Loads the real index.html in jsdom with a fake Supabase underneath,
   then walks onboarding the way a person would and checks that the app
   talks to the database at the right moments and survives failures. */
const fs = require("fs");
const { JSDOM } = require("jsdom");
const APP = process.env.APP || "/mnt/user-data/outputs/jammy/www/index.html";

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✓ " + m)) : (fail++, console.log("  ✗ " + m)); };

function makeAPI(opts = {}) {
  const log = [];
  const err = (m) => ({ data: null, error: new Error(m) });
  const api = {
    _log: log,
    _disconnected: new Set(),
    _blocked: new Set(),
    sb: { rpc: async (n, a) => {
            log.push("rpc:" + n);
            /* a few RPCs the app calls directly; the rest answer empty */
            if (n === "weekly_chart")   return { data: opts.chart || [], error: null };
            if (n === "listening_now")  return { data: opts.listeners ?? 0, error: null };
            if (n === "rising_track")   return { data: opts.rising || [], error: null };
            if (n === "add_post")       { log.push("add_post:" + (a && a.p_band_id ? a.p_band_id : "")); return opts.addPostFails ? err(opts.addPostFails) : { data: "newpost", error: null }; }
            if (n === "my_posts" || n === "posts_by") return { data: opts.myPosts || [], error: null };
            return { data: [], error: null };
          },
          functions: { invoke: async () => ({ data: null, error: new Error("no edge fn") }) } },
    auth: {
      sendEmailCode: async (e) => { log.push("sendEmailCode:" + e); return opts.sendFails ? err(opts.sendFails) : { data: {}, error: null }; },
      /*  Mirrors the real api.js, which normalises the folder form
          so Google and the emailed link always ask to come back to
          one address. The failure sheet reads this to tell somebody
          the exact address to put on the allowlist, so a fake
          without it would hide a crash in the one screen that only
          ever appears when something has already gone wrong. */
      /*  The secret-free Google route. The app calls this with the
          token Google signs in the page. */
      googleIdToken: async (t) => { log.push("googleIdToken:"+String(t).slice(0,6)); return { data:{}, error:null } },
      oauthReturn: () => { let q = "/Jammy/app/"; return "https://stellasaleh.github.io" + q + "index.html"; },
      sendPhoneCode: async (p) => { log.push("sendPhoneCode:" + p); return { data: {}, error: null }; },
      verifyEmail: async (e, t) => { log.push("verifyEmail:" + t); return opts.verifyFails ? err(opts.verifyFails) : { data: { user: { id: "u1" } }, error: null }; },
      verifyPhone: async () => ({ data: {}, error: null }),
      /* OAuth leaves the page and returns signed in, so there is
         nothing to hand back but "the redirect started" */
      /*  Which ways in the project has switched on. The app asks the
          server this on every load rather than carrying a hardcoded
          list, so turning Google on in the Supabase dashboard makes
          the button appear with no code change. `null` for a key
          means "the server did not say", which must leave the app's
          own assumption alone rather than closing a working door. */
      providers: async () => (opts.providers === undefined
        ? { google:false, apple:false, email:null, phone:null }
        : opts.providers),
      googleOAuth: async () => { log.push("oauth:google"); return { data: {}, error: null }; },
      appleOAuth: async () => { log.push("oauth:apple"); return { data: {}, error: null }; },
      signOut: async () => { log.push("signOut"); return { data: {}, error: null }; },
      session: async () => ({ data: { session: opts.session || null }, error: null }),
      user: async () => ({ data: { user: { id: "u1" } }, error: null }),
      onChange: () => {},
    },
    profile: {
      handleStatus: async (h) => ({ data: { handle: h, available: true, message: "@" + h + " is free.", suggestions: [] }, error: null }),
      claimHandle: async (h) => ({ data: { claimed: true, available: true, handle: h }, error: null }),
      setInviter: async () => ({ data: true, error: null }),
      invites: async () => ({ data: [], error: null }),
      founding: async () => ({ data: false, error: null }),
      create: async (f) => { log.push("createProfile:" + f.handle); return opts.createFails ? err(opts.createFails) : { data: { id: "u1", handle: f.handle, display_name: f.name, city: f.city, instruments: f.instruments, genres: f.genres, looking_for: f.lookingFor, rehearsal_days: f.days }, error: null }; },
      mine: async () => { log.push("loadMe"); return opts.profile ? { data: opts.profile, error: null } : { data: null, error: null }; },
      /* setLocationFails lets a test hold srvLoc still. Saving a location
         successfully also sets it, so a test watching what the PROFILE
         READ decided is otherwise racing the location detector that runs
         a moment after boot. */
      createdAt: async () => ({ data: { created_at: "2020-01-01T00:00:00Z" }, error: null }),
      setLocation: async () => { log.push("setLocation"); return opts.setLocationFails ? err(opts.setLocationFails) : { data: {}, error: null }; },
      get: async () => ({ data: null, error: null }),
      /*  The real profile.update() ends in `.select(PROFILE_COLUMNS).single()`,
          so it answers with the saved row. This used to answer null and log
          nothing, which meant a test could watch the Edit sheet all day and
          never notice the sheet was not calling it at all — which is exactly
          what was happening. A fake that stays quiet proves nothing. */
      update: async (patch) => {
        log.push("updateProfile:" + JSON.stringify(patch));
        if (opts.updateProfileFails) return err(opts.updateProfileFails);
        const base = opts.profile || { id: "u1", handle: "you", display_name: "You" };
        return { data: Object.assign({}, base, patch), error: null };
      },
      /* A saved profile picture answers with the stored path, the way
         the real one does. The app swaps its local data: URL for that
         path so every device and every other person sees the same
         file — which is the whole point of the fix. */
      setPhoto: async (blob) => {
        log.push("setPhoto:" + (blob && blob.size));
        return opts.setPhotoFails ? err(opts.setPhotoFails)
                                  : { data: { photo_path: "u1/avatar/a.jpg" }, error: null };
      },
      clearPhoto: async () => {
        log.push("clearPhoto");
        return opts.clearPhotoFails ? err(opts.clearPhotoFails)
                                    : { data: { photo_path: null }, error: null };
      },
      photoUrl: (p) => p ? "https://files.example/" + p : null,
      /* a band's picture lives on the server too, so every member
         and every visitor sees the same one — it used to sit in one
         browser's local storage where nobody else could */
      clearBandPhoto: async (bandId) => {
        log.push("clearBandPhoto:" + bandId);
        return opts.clearBandPhotoFails ? err(opts.clearBandPhotoFails)
          : { data: { id: bandId, avatar_path: null }, error: null };
      },
      setBandPhoto: async (bandId, blob) => {
        log.push("setBandPhoto:" + bandId);
        return opts.setBandPhotoFails ? err(opts.setBandPhotoFails)
          : { data: { id: bandId, avatar_path: bandId + "/band.jpg" }, error: null };
      },
    },
    discover: {
      find: async (f) => { log.push("find:r" + (f && f.radius)); return opts.findFails ? err(opts.findFails) : { data: opts.people || [], error: null }; },
      swipe: async (id, dir) => { log.push("swipe:" + dir + ":" + id); return opts.swipeFails ? err(opts.swipeFails) : { data: [{ matched: !!opts.matched, conversation_id: opts.matched ? "c1" : null }], error: null }; },
      connections: async () => ({ data: [], error: null }),
      requests: async () => { log.push("requests"); return { data: opts.requests || [], error: null }; },
      requestCount: async () => ({ data: (opts.requests || []).length, error: null }),
      sent: async () => ({ data: opts.sent || [], error: null }),
      cancelRequest: async (id) => { log.push("cancelRequest:" + id); return { data: true, error: null }; },
    },
    chat: {
      /* the real my_conversations() drops anyone blocked either way, so the
         fake one must too, or tests pass against a server that does not exist */
      list: async () => {
        log.push("convoList");
        const rows = (opts.convos || [])
          .filter((c) => !api._blocked.has(c.other_id))
          .filter((c) => !api._disconnected.has(c.other_id));
        return { data: rows, error: null };
      },
      dmWith: async (u) => { log.push("dmWith:" + u); return { data: "c1", error: null }; },
      bandConversation: async (b) => ({ data: "cb1", error: null }),
      people: async () => ({ data: [], error: null }),
      conversations: async () => ({ data: [], error: null }),
      messages: async (c) => { log.push("thread:" + c); return opts.threadFails ? err(opts.threadFails) : { data: opts.messages || [], error: null }; },
      send: async (c, body) => { log.push("send:" + body); return opts.sendFails ? err(opts.sendFails) : { data: { id: "m99", created_at: "2026-11-18T12:00:00Z" }, error: null }; },
      subscribe: (c, cb) => { log.push("subscribe:" + c); api._push = cb; return { ch: c }; },
      unsubscribe: (ch) => { log.push("unsubscribe"); },
      /* records the handler so a test can play the part of somebody else
         posting, the way the real realtime channel would */
      watchPosts: (fn) => { log.push("watchPosts"); api._onNewPost = fn; return { ch: "feed:new" }; },
      markRead: async (c) => { log.push("markRead:" + c); return { data: {}, error: null }; },
      deleteMessage: async (id) => { log.push("deleteMessage:" + id); return { data: null, error: null }; },
    },
    feed: {
      upload: async (blob, kind) => { log.push("upload:" + kind); return opts.uploadFails ? err(opts.uploadFails) : { data: "u1/posts/x.jpg", error: null }; },
      mediaUrl: (p) => p ? "https://files.example/" + p : null,
      remove: async (id) => { log.push("deletePost:" + id); return opts.deletePostFails ? err(opts.deletePostFails) : { data: null, error: null }; }, posts: async (before, n, beforeId) => { log.push("feedPage:" + (before ? "more" : "first")); return { data: opts.feed || [], error: null }; }, ranked: async (asOf, score, id, n, miles) => { log.push("feedRanked:" + (score != null ? "more" : "first")); if (!opts.ranked) return { data: null, error: { code: "PGRST202", message: "Could not find the function public.feed_ranked" } }; return { data: opts.ranked, error: null }; }, comments: async () => ({ data: [], error: null }), comment: async () => ({ data: {}, error: null }), deleteComment: async () => ({ data: {}, error: null }), subscribeComments: () => ({}), unsubscribe: () => {}, like: async () => ({ data: {}, error: null }), likers: async () => ({ data: [], error: null }), post: async () => ({ data: {}, error: null }),
      /* the real one writes, so this one records what it was asked to write */
      edit: async (id, patch) => { log.push("editPost:" + id + ":" + (patch && patch.body)); return opts.editPostFails ? err(opts.editPostFails) : { data: true, error: null }; },
      /* every post of yours, for the You page; and a gig's pin moved */
      mine: async () => { log.push("myPosts"); return { data: opts.myPosts || [], error: null }; },
      setPin: async (id, pin) => { log.push("setPin:" + id + ":" + (pin ? pin.place : "off")); return { data: null, error: null }; } },
    bands: {
      mine: async () => { log.push("myBands"); return { data: opts.bands || [], error: null }; },
      roster: async (b) => { log.push("roster:" + b); return { data: opts.roster || [], error: null }; },
      schedule: async (b) => { log.push("schedule:" + b); return { data: opts.bandEvents || [], error: null }; },
      create: async (f) => { log.push("createBand:" + f.name); return opts.createBandFails ? err(opts.createBandFails) : { data: "band1", error: null }; },
      join: async (b) => { log.push("joinBand:" + b); return { data: true, error: null }; },
      leave: async (b) => { log.push("leaveBand:" + b); return { data: true, error: null }; },
      addEvent: async (b, ev) => { log.push("addEvent:" + ev.kind + ":" + (ev.visibility || "")); return opts.addEventFails ? err(opts.addEventFails) : { data: "ev1", error: null }; },
      editEvent: async (id, ev) => { log.push("editEvent:" + id + ":" + ev.kind); return { data: id, error: null }; },
      cancelEvent: async () => ({ data: true, error: null }),
      saveSetlist: async () => ({ data: [{ song_count: 0, saved_at: null }], error: null }),
      recentSetlists: async () => ({ data: [], error: null }),
      schedule_mine: async () => ({ data: [], error: null }),
      gigsNearMe: async (m, d) => { log.push("gigsNearMe:" + m); return { data: opts.gigs || [], error: null }; },
      gigPostsNear: async (m, d) => { log.push("gigPostsNear:" + m); return { data: opts.gigPosts || [], error: null }; },
      page: async (b) => { log.push("bandPage:" + b); return { data: opts.bandPage ? [opts.bandPage] : [], error: null }; },
      askToJoin: async (b) => { log.push("askToJoin:" + b); return opts.askFails ? err(opts.askFails) : { data: "sent", error: null }; },
      removeMember: async (b, u) => { log.push("removeMember:" + b + ":" + u); return opts.removeFails ? err(opts.removeFails) : { data: true, error: null }; },
      requests: async (b) => { log.push("bandRequests:" + (b || "all")); return { data: opts.bandRequests || [], error: null }; },
      requestCount: async () => ({ data: (opts.bandRequests || []).length, error: null }),
      answerRequest: async (r, y) => { log.push("answerBandRequest:" + r + ":" + y); return opts.answerBandFails ? err(opts.answerBandFails) : { data: true, error: null }; },
      media: async () => ({ data: [], error: null }),
      /*  The upload the form used to throw away. band_media has
          taken inserts since the first schema; nothing ever sent
          one. */
      addMedia: async (id, blob, meta) => { log.push("addMedia:" + (meta && meta.media));
        return { data: { id: "bm-srv", band_id: id, media: (meta&&meta.media)||"clip",
          title: (meta&&meta.title)||"Untitled", storage_path: "p/x.mp4",
          visibility: (meta&&meta.visibility)||"members" }, error: null } },
      removeMedia: async (id) => { log.push("removeMedia:" + id); return { data: null, error: null } },
      /*  Band invitations. A band is exclusive only if somebody
          already inside it has to ask you in, so every one of
          these goes to the server and none of it is kept here. */
      invite: async (b, who) => { log.push("invite:" + b + ":" + who); return opts.inviteFails ? err(opts.inviteFails) : { data: true, error: null }; },
      invites: async () => ({ data: opts.bandInvites || [], error: null }),
      inviteCount: async () => ({ data: (opts.bandInvites || []).length, error: null }),
      answerInvite: async (inv, yes) => { log.push("answerInvite:" + inv + ":" + yes); return opts.answerInviteFails ? err(opts.answerInviteFails) : { data: true, error: null }; },
      withdrawInvite: async (inv) => { log.push("withdrawInvite:" + inv); return { data: true, error: null }; },
    },
    /*  Free to jam — the strip at the top of the feed, which
        replaced a stories rail that never showed anything to a
        signed-in person. 39_free_to_jam.sql has the reasoning. */
    free: {
      set: async (until) => { log.push("free.set:" + until); return { data: until, error: null }; },
      nearby: async () => ({ data: opts.freeNearby || [], error: null }),
    },
    /*  Jam cards: the rail above the feed shows these and nothing else. */
    cards: {
      recent: async () => ({ data: opts.cards || [], error: null }),
      mine: async () => ({ data: [], error: null }),
      create: async (photo, audio, meta) => { log.push("cards.create:" + JSON.stringify(meta || {}));
        return opts.cardCreateFails ? err(opts.cardCreateFails)
          : { data: { id: "card-new", author: "me", tint: (meta && meta.tint) || "berry",
                      title: (meta && meta.title) || "Untitled jam", people: (meta && meta.people) || [],
                      wave: meta && meta.wave, created_at: new Date().toISOString() }, error: null }; },
      remove: async (id) => { log.push("cards.remove:" + id); return { data: null, error: null }; },
    },
    /*  The ad desk. amStaff answers false by default: a musician is
        not a moderator, and the row must never appear for one. */
    mod: {
      counts: async () => ({ data: null, error: null }), queue: async () => ({ data: [], error: null }),
      detail: async () => ({ data: null, error: null }), decide: async () => ({ data: {}, error: null }),
      openCase: async () => ({ data: null, error: null }), note: async () => ({ data: null, error: null }),
      sendResources: async () => ({ data: null, error: null }), lift: async () => ({ data: null, error: null }),
      appeals: async () => ({ data: [], error: null }), decideAppeal: async () => ({ data: {}, error: null }),
      findUser: async () => ({ data: [], error: null }), mediaUrl: async () => null,
    },
    ads: {
      amStaff: async () => ({ data: !!opts.staff, error: null }),
      queue: async () => ({ data: opts.adQueue || [], error: null }),
      waiting: async () => ({ data: (opts.adQueue || []).filter(a => a.status === "pending").length, error: null }),
      markPaid: async (req, cents, ref) => { log.push("ads.markPaid:" + req + ":" + cents); return { data: new Date().toISOString(), error: null }; },
      unmarkPaid: async () => ({ data: null, error: null }),
      approve: async (req, weeks, unpaid) => { log.push("ads.approve:" + req + ":" + weeks + ":" + unpaid); return { data: "ad1", error: null }; },
      decline: async (req) => { log.push("ads.decline:" + req); return { data: null, error: null }; },
      end: async (req) => { log.push("ads.end:" + req); return { data: null, error: null }; },
      forFeed: async () => ({ data: opts.feedAds || [], error: null }),
      log: async (id, kind) => { log.push("ads.log:" + kind + ":" + id); return { data: true, error: null }; },
    },
    /*  Where the jam is. 41_jam_map.sql explains why none of this
        touches the Google Maps API. */
    map: {
      nearby: async () => ({ data: opts.jams || [], error: null }),
      search: async (q) => { log.push("map.search:" + q); return { data: opts.places || [], error: null }; },
      reverse: async (lat, lng) => ({ data: { name: "", place: opts.placeAt || "" }, error: null }),
    },
    clips: {
      send: async (c, blob, meta) => { log.push("sendClip:" + c); return opts.clipFails ? err(opts.clipFails) : { data: { id: "m1" }, error: null }; },
      url: async (p) => ({ data: { signedUrl: "https://files.example/" + p }, error: null }),
    },
    find: {
      /* the server answers search now — the app used to filter the
         discovery deck it already had, so it could only find people
         it had already been shown */
      people: async (q) => { log.push("searchPeople:" + q); return { data: opts.foundPeople || [], error: null }; },
      bands: async (q) => { log.push("searchBands:" + q); return { data: opts.foundBands || [], error: null }; },
    },
    radio: {
      chart: async () => ({ data: opts.chart || [], error: null }),
      logPlay: async (id, secs, src) => { log.push("logPlay:" + id + ":" + Math.round(secs)); return { data: null, error: null }; },
      upload: async (blob, meta) => { log.push("uploadTrack:" + (meta && meta.title)); return opts.uploadTrackFails ? err(opts.uploadTrackFails) : { data: { id: "t9" }, error: null }; },
      url: (p) => p ? "https://files.example/" + p : null,
      mine: async () => ({ data: opts.myTracks || [], error: null }),
      /* Somebody ELSE's recordings. Empty is the honest default: most
         people have uploaded nothing, and the app has to draw that
         rather than inventing a track for them, which is exactly what
         it used to do. */
      of: async (who) => { log.push("tracksOf:" + who); return { data: opts.theirTracks || [], error: null }; },
      setCover: async (id) => { log.push("setCover:" + id); return { data: { id, cover_path: "u1/covers/x.jpg" }, error: null }; },
      removeTrack: async (id) => { log.push("removeTrack:" + id); return opts.removeTrackFails ? err(opts.removeTrackFails) : { data: true, error: null }; },
    },
    account: {
      export: async () => { log.push("exportMyData"); return { data: opts.exportData || { profile: { display_name: "Stella Saleh" }, posts: [] }, error: null }; },
      remove: async (w) => { log.push("deleteAccount:" + w); return opts.deleteAccountFails ? err(opts.deleteAccountFails) : { data: { deleted: true }, error: null }; },
    },
    safety: {
      /* the server's list of who you've blocked — the app used to never
         ask for this, so a stale local entry hid somebody for ever */
      blocked: async () => { log.push("blocked"); return { data: opts.serverBlocks || [], error: null }; },
      status: async () => ({ data: opts.accountStatus || { state: "ok", unread: 0 }, error: null }),
      myReports: async () => ({ data: [], error: null }),
      notices: async () => ({ data: [], error: null }),
      markNoticesRead: async () => ({ data: null, error: null }),
      appeal: async () => ({ data: "ap", error: null }),
      block: async (id) => {
        log.push("block:" + id);
        if (opts.blockFails) return err(opts.blockFails);
        api._blocked.add(id);
        return { data: {}, error: null };
      },
      unblock: async (id) => { log.push("unblock:" + id); api._blocked.delete(id); return { data: {}, error: null }; },
      disconnect: async (id) => {
        log.push("disconnect:" + id);
        if (opts.disconnectFails) return err(opts.disconnectFails);
        /* the real server drops the DM from both people's lists, so a
           later convos() must not hand it back — otherwise this fake
           would report success on something the database does not do */
        api._disconnected.add(id);
        return { data: null, error: null };
      },
      report: async (r) => { log.push("report:" + r.reason); return opts.reportFails ? err(opts.reportFails) : { data: {}, error: null }; },
    },
  };
  return api;
}

async function boot(live, apiOpts) {
  const html = fs.readFileSync(APP, "utf8")
    .replace(/<script src="https:\/\/cdn[^"]*"><\/script>/g, "")
    .replace(/<script src="config\.js"><\/script>/, "")
    .replace(/<script src="api\.js"><\/script>/, "");
  const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true, url: "https://jammy.social/" });
  const w = dom.window;
  w.JAMMY_LIVE = live;
  /* the "are you a person" check is tested in signin.browser.js; off here */
  w.JAMMY_CONFIG = Object.assign({}, w.JAMMY_CONFIG || {}, { turnstileSiteKey: "" });
  w.JammyAPI = live ? makeAPI(apiOpts || {}) : null;
  w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  w.scrollTo = () => {};
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.navigator.geolocation = { getCurrentPosition: (_s, e) => e && e({ code: 1 }) };
  w.indexedDB = undefined;
  const errors = [];
  w.addEventListener("error", (e) => errors.push(String(e.message || e.error)));
  const script = [...fs.readFileSync(APP, "utf8").matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)][0][1];
  /* the appended line gives the test a window into the app's own scope */
  try { w.eval(script + "\n;window.__peek=function(x){return eval(x)};"); }
  catch (e) { errors.push("THREW: " + e.message); }
  await new Promise((r) => setTimeout(r, 60));
  return { w, dom, errors, api: w.JammyAPI };
}

const click = (w, sel) => { const e = w.document.querySelector(sel); if (!e) throw new Error("no element " + sel); e.click(); };
const type = (w, sel, v) => { const e = w.document.querySelector(sel); e.value = v; e.dispatchEvent(new w.Event("input", { bubbles: true })); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  console.log("\n1. DEMO MODE still works end to end");
  {
    const { w, errors } = await boot(false);
    ok(errors.length === 0, "app starts with no errors" + (errors.length ? " — " + errors[0] : ""));
    ok(w.document.querySelector("#onb").classList.contains("on"), "onboarding opens for a new user");
    click(w, "#ob-next");                                  // welcome
    click(w, '[data-m="email"]');                          // choose email
    type(w, "#ob-contact", "stella@example.com");
    click(w, "#ob-next"); await wait(20);                  // send code
    ok(w.document.querySelector("#ob-codewrap").style.display === "block", "code box appears");
    type(w, "#ob-code", "012345");
    click(w, "#ob-next"); await wait(20);
    ok(w.document.querySelector("h1").textContent.includes("born"), "demo accepts any code and moves on");
  }

  console.log("\n2. LIVE MODE talks to the database at the right moments");
  {
    const { w, errors, api } = await boot(true);
    ok(errors.length === 0, "app starts with no errors" + (errors.length ? " — " + errors[0] : ""));
    click(w, "#ob-next");
    click(w, '[data-m="email"]');
    type(w, "#ob-contact", "stella@example.com");
    click(w, "#ob-next"); await wait(30);
    ok(api._log.includes("sendEmailCode:stella@example.com"), "asks the server to send a real code");
    type(w, "#ob-code", "123456");
    click(w, "#ob-next"); await wait(40);
    ok(api._log.some((l) => l.startsWith("verifyEmail:")), "verifies the code against the server");
    ok(api._log.includes("loadMe"), "checks whether a profile already exists");
    ok(w.document.querySelector("h1").textContent.includes("born"), "new user continues to the age gate");
  }

  /* ------------------------------------------------------------
     This used to assert that pressing Apple or phone was REFUSED —
     that the button was there, you pressed it, and a toast told you
     to use email instead. That was the old behaviour and it was the
     bug: "Continue with phone" was the big primary button on the
     screen and could not work, so Stella's testers pressed it,
     bounced, and reported the sign-in page broken.

     A button that cannot work is not a choice, it is a trap. The
     test now asserts it is not drawn at all, and that whatever IS
     drawn first is something that works.
     ------------------------------------------------------------ */
  console.log("\n3. LIVE MODE only offers ways in that work");
  {
    const { w, api } = await boot(true);
    click(w, "#ob-next"); await wait(20);

    const shown = [...w.document.querySelectorAll("[data-m]")].map((b) => b.dataset.m);
    ok(shown.includes("email"), "email is offered", "shown: " + shown.join(", "));
    ok(!shown.includes("apple"), "Apple is not offered while it is switched off");
    ok(!shown.includes("phone"), "nor phone, which needs a paid SMS account");

    const first = w.document.querySelector("[data-m]");
    ok(first && first.classList.contains("primary"),
       "and the first way in is the prominent one");
    ok(first && first.dataset.m === "email",
       "which is email — the one that actually works",
       "first: " + (first && first.dataset.m));
    if (api._log.length) console.log("      sent: " + api._log.join(", "));
    ok(api._log.length === 0, "nothing was sent to the server just by looking");
  }

  console.log("\n4. A WRONG CODE is handled, not swallowed");
  {
    const { w, api } = await boot(true, { verifyFails: "Token has expired or is invalid" });
    click(w, "#ob-next"); click(w, '[data-m="email"]');
    type(w, "#ob-contact", "stella@example.com");
    click(w, "#ob-next"); await wait(30);
    type(w, "#ob-code", "999999");
    click(w, "#ob-next"); await wait(40);
    ok(!w.document.querySelector("h1").textContent.includes("born"), "stays on the code screen");
    ok(w.document.querySelector("#ob-code").value === "", "clears the field to retype");
    const box = w.document.querySelector(".oberr.on");
    ok(!!box, "shows an error that stays on screen");
    ok(/wrong or has expired/i.test(box.textContent), "says the code is wrong in plain English");
    ok(/expired or is invalid/i.test(box.textContent), "and keeps the server's own words underneath");
  }

  console.log("\n5. A RETURNING user skips onboarding");
  {
    const { w, api } = await boot(true, {
      session: { access_token: "x" },
      profile: { id: "u1", handle: "stella", display_name: "Stella Saleh", city: "Boston", instruments: ["Trumpet"], genres: ["Jazz"], looking_for: "Form a band", rehearsal_days: ["Wed"] },
    });
    await wait(60);
    ok(!w.document.querySelector("#onb").classList.contains("on"), "goes straight into the app");
    ok(w.__peek("S.me.name") === "Stella Saleh", "loads the real profile from the server");
    ok(w.__peek("S.me.handle") === "@stella", "uses the handle the server stored");
  }

  console.log("\n6. AN EXPIRED session is caught instead of failing silently");
  {
    const { w } = await boot(true, { session: null });
    w.__peek("S.onboarded=true;save();");
    await w.__peek("resumeSession()"); await wait(40);
    ok(w.document.querySelector("#onb").classList.contains("on"), "asks the user to sign in again");
    ok(w.__peek("S.onboarded") === false, "stops claiming to be signed in");
  }

  console.log("\n7. A REJECTED profile keeps the user on the screen");
  {
    const { w, api } = await boot(true, { createFails: 'duplicate key value violates unique constraint "profiles_handle_key"' });
    w.__peek(`obDraft={instruments:["Bass"],genres:["Jazz"],goal:"Form a band",agreed:true,method:"email",name:"Stella",handle:"@stella",city:"Boston",dob:"2004-03-01",days:["Wed"]};`);
    await w.__peek("finishOnboarding()"); await wait(40);
    ok(api._log.some((l) => l.startsWith("createProfile:")), "tries to create the profile");
    ok(w.__peek("S.onboarded") === false, "does NOT mark the account as set up");
    const box = w.document.querySelector(".oberr.on");
    ok(!!box, "shows an error that stays on screen");
    ok(/handle is taken/i.test(box.textContent), "explains that the handle is taken");
  }

  console.log("\n8. A GOOD profile is adopted from what the server stored");
  {
    const { w, api } = await boot(true, {});
    w.__peek(`obDraft={instruments:["Bass"],genres:["Jazz"],goal:"Form a band",agreed:true,method:"email",name:"Stella Saleh",handle:"@Stella Saleh!!",city:"Boston",dob:"2004-03-01",days:["Wed"]};`);
    await w.__peek("finishOnboarding()"); await wait(40);
    ok(api._log.some((l) => l === "createProfile:stellasaleh"), "cleans the handle to what the database allows");
    ok(w.__peek("S.onboarded") === true, "marks the account as set up");
    ok(w.__peek("S.me.id") === "u1", "adopts the server's id rather than the local placeholder");
  }


  const PEOPLE = [
    { id: "p1", display_name: "Mina Okafor", handle: "minabass", city: "Jamaica Plain", instruments: ["Bass"], genres: ["Funk", "Jazz"], looking_for: "A rhythm section", bio: "Low end first.", photo_path: null, miles: 2.4, shared_genres: ["Jazz"], they_need_me: ["Trumpet"], is_remote: false, fit: 82 },
    { id: "p2", display_name: "Leo Park", handle: "leodrums", city: "Allston", instruments: ["Drums"], genres: ["Jazz"], looking_for: "Weekly rehearsals", bio: "Pocket.", photo_path: null, miles: 5.1, shared_genres: ["Jazz"], they_need_me: [], is_remote: false, fit: 61 },
  ];
  const signedIn = (extra) => Object.assign({
    session: { access_token: "x" },
    profile: { id: "u1", handle: "stella", display_name: "Stella Saleh", city: "Boston", instruments: ["Trumpet"], genres: ["Jazz"], looking_for: "Form a band", rehearsal_days: ["Wed"] },
    people: PEOPLE,
  }, extra || {});

  /* ------------------------------------------------------------
     The server stopped handing out coordinates (23_columns.sql).
     The app only ever wanted one bit from that column — does the
     server know where I am — and it now reads that bit by name.
     Checked here because the browser fakes could go on returning
     a coordinate for months and nothing would have noticed.
     ------------------------------------------------------------ */
  console.log("\n8b. WHERE THE APP THINKS YOU ARE");
  {
    const { w } = await boot(true, signedIn({
      profile: { id: "u1", handle: "stella", display_name: "Stella Saleh",
                 city: "Boston", instruments: ["Trumpet"], genres: ["Jazz"],
                 looking_for: "Form a band", rehearsal_days: ["Wed"],
                 has_location: true },
      setLocationFails: "offline",   /* so only the profile read can set it */
    }));
    await wait(260);
    ok(w.__peek("srvLoc") === true,
       "the app learns the server has your location from has_location");
  }
  {
    const { w } = await boot(true, signedIn({
      profile: { id: "u1", handle: "stella", display_name: "Stella Saleh",
                 city: "Boston", instruments: ["Trumpet"], genres: ["Jazz"],
                 looking_for: "Form a band", rehearsal_days: ["Wed"],
                 has_location: false },
      setLocationFails: "offline",
    }));
    await wait(260);
    ok(w.__peek("srvLoc") === false,
       "and knows when it does not, so Discover can say so");
  }
  {
    /* the shape the server will never send again */
    const { w } = await boot(true, signedIn({
      profile: { id: "u1", handle: "stella", display_name: "Stella Saleh",
                 city: "Boston", instruments: ["Trumpet"], genres: ["Jazz"],
                 looking_for: "Form a band", rehearsal_days: ["Wed"],
                 location: "POINT(-71 42)" },
      setLocationFails: "offline",
    }));
    await wait(260);
    ok(w.__peek("srvLoc") === false,
       "and a raw coordinate is not treated as an answer");
  }

  /* ------------------------------------------------------------
     Stella, testing as "Hey": "I edited my profile and it didn't
     save my new name."

     The Save button read the seven fields, wrote them into S.me,
     called save() — localStorage, on that one phone — and said
     "Profile updated". Nothing was sent anywhere, ever. The next
     launch read the real profile from the database and overwrote
     all seven. A change that appears to work, survives until you
     reload, and then silently reverts.

     Every assertion below is about the server, not about S.me,
     because S.me was never the problem.
     ------------------------------------------------------------ */
  console.log("\n8c. EDITING YOUR PROFILE SAVES IT WHERE THE PROFILE LIVES");
  {
    const { w, api } = await boot(true, signedIn());
    await wait(260);
    w.__peek("openEdit()");
    await wait(60);

    ok(w.document.querySelector("#ed-name").value === "Stella Saleh",
       "the sheet opens showing the name the server holds");

    type(w, "#ed-name", "Stella S");
    /*  "What you play" is the instrument picker now (29 Dec): clear
        what is picked, then pick two popular ones and one from More. */
    w.__peek('(()=>{let b,n=0;while((b=document.querySelector("#ed-main .pick.on"))&&n++<30)b.click()})()');
    click(w, '#ed-main [data-p="Trumpet"]');
    click(w, '#ed-main [data-p="Keys"]');
    click(w, "#ed-more");
    click(w, '#ed-morepanel [data-p="French horn"]');
    click(w, "#ed-save");
    await wait(160);

    const sent = api._log.find((l) => l.startsWith("updateProfile:"));
    ok(!!sent, "saving sends the change to the database");

    const patch = sent ? JSON.parse(sent.slice("updateProfile:".length)) : {};
    ok(patch.display_name === "Stella S",
       `the new name is what it sends (${JSON.stringify(patch.display_name)})`);

    /*  "What you play" has no column of its own — adoptProfile builds
        that line out of `instruments`. Writing it anywhere else is a
        change that cannot survive a reload. */
    ok(Array.isArray(patch.instruments) && patch.instruments.join(",") === "Trumpet,Keys,French horn",
       "and What you play is saved as the instruments picked, More included", JSON.stringify(patch.instruments));

    ok(w.__peek("S.me.name") === "Stella S",
       "the app then shows what the server saved back, not what was typed");
    ok(!w.document.querySelector("#sheet").classList.contains("on"),
       "and the sheet closes");
  }
  {
    /*  And when the server refuses — a handle someone else has, most
        likely — the app must not close the sheet and congratulate you
        on a change that did not happen. */
    const { w, api } = await boot(true, signedIn({
      updateProfileFails: "duplicate key value violates unique constraint profiles_handle_key",
    }));
    await wait(260);
    w.__peek("openEdit()");
    await wait(60);
    type(w, "#ed-name", "Stella S");
    click(w, "#ed-save");
    await wait(160);

    ok(w.__peek("S.me.name") === "Stella Saleh",
       "a refused save does not change the name on screen");
    ok(w.document.querySelector("#sheet").classList.contains("on"),
       "the sheet stays open so the edit is not lost");
    ok(/taken/i.test(w.document.querySelector("#toast").textContent || ""),
       "and it says the handle is taken rather than 'Profile updated'");
    ok(w.document.querySelector("#ed-save").textContent === "Save",
       "the button comes back from 'Saving…'");
  }

  /* ------------------------------------------------------------
     "Are you able to sign out of the app now?"

     Three separate things had to be true and only one of them was:
     the button has to EXIST for somebody who signed back in (it
     keyed off S.account, written only during fresh onboarding), it
     has to end the session on the SERVER and not just locally, and
     it has to leave you somewhere you can sign in again. The last
     one cleared the state, re-rendered, and left the tester inside
     an empty copy of Jammy with no sign-in screen anywhere.
     ------------------------------------------------------------ */
  console.log("\n8d. SIGNING OUT, AND BACK IN");
  {
    const { w, api } = await boot(true, signedIn());
    await wait(260);
    w.__peek("renderYou()");
    await wait(60);

    const named = (root, text) =>
      [...w.document.querySelectorAll(root + " button")]
        .filter((b) => b.textContent.trim() === text);

    const btn = named("#you", "Sign out");
    ok(btn.length === 1,
       "Settings offers Sign out to somebody who signed back in, not only to a brand new account");

    btn[0].click();
    await wait(80);
    ok(named("#sheet", "Sign out").length === 1,
       "it asks first — it sits next to Delete my account and one of those cannot be undone");

    named("#sheet", "Sign out")[0].click();
    await wait(140);

    ok(api._log.includes("signOut"),
       "the session is ended on the server, not just forgotten on this phone");
    ok(w.__peek("S.onboarded") === false,
       "the phone stops claiming to be signed in");
    /*  S.me.id goes back to the "me" placeholder rather than empty,
        so the check is that it is no longer HERS. */
    ok(w.__peek("S.me.name") !== "Stella Saleh" && !w.__peek("S.account"),
       "and the last person's name and account are gone from this phone");
    ok(w.document.querySelector("#onb").classList.contains("on"),
       "you land on the way back in, rather than inside an empty app");
  }

  console.log("\n9. DISCOVER shows real people from the database");
  {
    const { w, api } = await boot(true, signedIn());
    await wait(80);
    ok(api._log.some((l) => l.startsWith("find:")), "asks the database who is nearby");
    ok(w.__peek("LIVEPOOL.length") === 2, "holds the people it was sent");
    ok(w.document.querySelectorAll(".dcard").length > 0, "draws cards for them");
    /* the deck stacks back-to-front: the top card is the last in the DOM */
    const cards = [...w.document.querySelectorAll(".dcard")];
    const top = cards[cards.length - 1];
    ok(w.__peek("queue()[0].id") === "p1", "puts the best-fitting person first");
    ok(/Mina/.test(top.textContent), "shows them on the top card");
    ok(/82% fit/.test(top.textContent), "uses the score the database worked out");
    ok(/2\.4 mi/.test(top.textContent), "uses the distance the database worked out");
    ok(/Needs a trumpet/i.test(top.textContent), "says why they match");
  }

  console.log("\n10. A SWIPE is recorded, and a non-match says so");
  {
    const { w, api } = await boot(true, signedIn({ matched: false }));
    await wait(80);
    click(w, "#d-yes"); await wait(60);
    ok(api._log.some((l) => l === "swipe:yes:p1"), "tells the database about the swipe");
    const t = w.document.querySelector("#toast");
    ok(t && /request sent/i.test(t.textContent), "says the request was sent");
    ok(w.__peek("S.connections.length") === 0, "does not invent a connection");
  }

  console.log("\n11. A MUTUAL swipe opens a real connection");
  {
    /* the real server creates the conversation as part of the match, so the
       list it returns a moment later already contains it */
    const newConvo = [{ conversation_id: "c1", kind: "dm", band_id: null, other_id: "p1", other_name: "Mina Okafor", other_handle: "minabass", other_city: "Jamaica Plain", other_photo: null, band_name: null, last_body: null, last_clip_label: null, last_sender_id: null, last_at: null, unread: 0 }];
    const { w, api } = await boot(true, signedIn({ matched: true, convos: newConvo }));
    await wait(80);
    click(w, "#d-yes"); await wait(120);
    ok(w.__peek("S.connections.length") === 1, "records the connection");
    ok(w.__peek("S.connections[0]") === "p1", "with the right person");
    ok(w.__peek("CONVOID.p1") === "c1", "and the conversation the server made for it");
    ok(w.__peek("(S.threads.p1||[]).length") === 0, "the thread starts genuinely empty — no fabricated hello");
  }

  console.log("\n12. A FAILED swipe is put back, not silently lost");
  {
    const { w, api } = await boot(true, signedIn({ swipeFails: "Failed to fetch" }));
    await wait(80);
    click(w, "#d-yes"); await wait(60);
    ok(w.__peek("S.seen.p1") === undefined, "the card comes back rather than vanishing");
    const t = w.document.querySelector("#toast");
    ok(t && /connection/i.test(t.textContent), "tells the user it did not save");
  }

  console.log("\n13. CHANGING the distance asks the database again");
  {
    const { w, api } = await boot(true, signedIn());
    await wait(80);
    const before = api._log.filter((l) => l.startsWith("find:")).length;
    w.__peek("S.filters.radius=3;save();loadDeckSoon();"); await wait(300);
    const after = api._log.filter((l) => l.startsWith("find:")).length;
    ok(after === before + 1, "refetches once for the new ring");
    ok(api._log[api._log.length - 1] === "find:r3" || api._log.includes("find:r3"), "asks for the ring that was chosen");
  }

  console.log("\n14. DEMO mode is untouched by all of this");
  {
    const { w, errors } = await boot(false);
    w.__peek("S.onboarded=true;save();renderAll();");
    await wait(40);
    ok(errors.length === 0, "still starts clean");
    ok(w.__peek("POOL().length") === w.__peek("ARTISTS.length"), "still uses the written-in musicians");
    ok(w.document.querySelectorAll(".dcard").length > 0, "still deals a deck");
  }


  const CONVOS = [
    { conversation_id: "c1", kind: "dm", band_id: null, other_id: "p1", other_name: "Mina Okafor", other_handle: "minabass", other_city: "Jamaica Plain", other_photo: null, band_name: null, last_body: "bring the trumpet", last_clip_label: null, last_duration_ms: null, last_sender_id: "p1", last_at: "2026-11-18T11:00:00Z", unread: 2 },
  ];
  const MSGS = [
    { id: "m2", sender_id: "u1", body: "on my way", created_at: "2026-11-18T11:01:00Z", clip_path: null },
    { id: "m1", sender_id: "p1", body: "bring the trumpet", created_at: "2026-11-18T11:00:00Z", clip_path: null },
  ];

  console.log("\n15. THE MESSAGE LIST comes from the database");
  {
    const { w, api } = await boot(true, signedIn({ convos: CONVOS }));
    await wait(90);
    ok(api._log.includes("convoList"), "asks the server for the conversation list");
    ok(w.__peek("S.connections.length") === 1, "learns who you're connected to from it");
    ok(w.__peek("S.unread.p1") === 2, "carries the unread count the server worked out");
    ok(w.__peek("CONVOID.p1") === "c1", "remembers which conversation that is");
    const rows = [...w.document.querySelectorAll("#chats .crow")].map((r) => r.textContent);
    ok(rows.some((t) => /Mina Okafor/.test(t)), "draws the row");
    ok(rows.some((t) => /bring the trumpet/.test(t)), "shows the last message without opening it");
    ok(rows.some((t) => /2/.test(t)), "shows the unread badge");
  }

  console.log("\n16. OPENING a thread loads it and marks it read");
  {
    const { w, api } = await boot(true, signedIn({ convos: CONVOS, messages: MSGS }));
    await wait(90);
    w.__peek('openChat("p1")'); await wait(90);
    ok(api._log.includes("thread:c1"), "fetches the messages");
    ok(w.__peek("S.threads.p1.length") === 2, "stores both of them");
    ok(w.__peek("S.threads.p1[0].t") === "bring the trumpet", "oldest first, the way the screen reads");
    ok(w.__peek('S.threads.p1[1].f') === "me", "knows which ones are yours");
    ok(api._log.includes("markRead:c1"), "marks it read");
    ok(api._log.includes("subscribe:c1"), "subscribes for new messages");
  }

  console.log("\n17. SENDING shows immediately, then confirms");
  {
    const { w, api } = await boot(true, signedIn({ convos: CONVOS, messages: MSGS }));
    await wait(90);
    w.__peek('openChat("p1")'); await wait(90);
    w.__peek('sendMsg("sounds good")');
    ok(w.__peek("S.threads.p1.length") === 3, "appears on screen straight away");
    ok(w.__peek("S.threads.p1[2].sending") === true, "marked as still sending");
    await wait(60);
    ok(api._log.includes("send:sounds good"), "sends it to the server");
    ok(w.__peek("S.threads.p1[2].sending") === undefined, "clears the sending state");
    ok(w.__peek("S.threads.p1[2].id") === "m99", "keeps the id the server gave it");
    ok(w.__peek("JSON.stringify(S.threads.p1.map(m=>m.t))").includes("sounds good"), "the message stays put");
  }

  console.log("\n18. A FAILED send is kept and retryable, not lost");
  {
    const { w, api } = await boot(true, signedIn({ convos: CONVOS, messages: MSGS, sendFails: "Failed to fetch" }));
    await wait(90);
    w.__peek('openChat("p1")'); await wait(90);
    w.__peek('sendMsg("did this send")'); await wait(60);
    ok(w.__peek("S.threads.p1[2].failed") === true, "the message is marked as failed");
    ok(w.__peek("S.threads.p1[2].t") === "did this send", "the text is still there to retry");
    ok(w.__peek("S.threads.p1[2].why") === "Failed to fetch",
       "keeps the server's own words about why it failed");
    const failed = w.document.querySelector(".msg.failed");
    ok(!!failed, "shows it differently on screen");
    ok(/tap to retry/i.test(failed.textContent), "says how to retry");
    ok(/Failed to fetch/.test(failed.textContent), "and shows the reason on the message itself");
  }

  console.log("\n19. AN INCOMING message arrives without a refresh");
  {
    const { w, api } = await boot(true, signedIn({ convos: CONVOS, messages: MSGS }));
    await wait(90);
    w.__peek('openChat("p1")'); await wait(90);
    api._push({ id: "m100", sender_id: "p1", body: "see you at 7", created_at: "2026-11-18T12:05:00Z", clip_path: null });
    await wait(30);
    ok(w.__peek("S.threads.p1.length") === 3, "lands in the thread");
    ok(w.__peek("S.threads.p1[2].t") === "see you at 7", "with the right text");
    ok(/see you at 7/.test(w.document.querySelector("#ch-msgs").textContent), "and on screen");
  }

  console.log("\n20. YOUR OWN message doesn't arrive twice");
  {
    const { w, api } = await boot(true, signedIn({ convos: CONVOS, messages: MSGS }));
    await wait(90);
    w.__peek('openChat("p1")'); await wait(90);
    w.__peek('sendMsg("only once")'); await wait(60);
    /* the server echoes every insert back down the subscription, including ours */
    api._push({ id: "m99", sender_id: "u1", body: "only once", created_at: "2026-11-18T12:00:00Z", clip_path: null });
    await wait(30);
    const texts = JSON.parse(w.__peek("JSON.stringify(S.threads.p1.map(m=>m.t))"));
    ok(texts.filter((t) => t === "only once").length === 1, "appears exactly once, not twice");
  }

  console.log("\n21. LIVE mode doesn't show the made-up bands");
  {
    const { w } = await boot(true, signedIn({ convos: CONVOS }));
    await wait(90);
    const chats = w.document.querySelector("#chats").textContent;
    ok(!/Flaming Weirdos|Buttheads/i.test(chats), "none of the demo bands appear");
    /* Stella, 28 Dec: the "Every band gets its own group chat
       here..." paragraph should go. */
    ok(!/Every band gets its own group chat/i.test(chats),
       "and the paragraph about band group chats is gone");
    ok(!/arrive with the bands feature/i.test(chats),
       "with no leftover copy claiming bands don't work yet");
  }


  console.log("\n22. THE CODE FIELD accepts whatever length the server sends");
  {
    const { w, api } = await boot(true, {});
    click(w, "#ob-next"); click(w, '[data-m="email"]');
    type(w, "#ob-contact", "stella@example.com");
    click(w, "#ob-next"); await wait(30);
    const f = w.document.querySelector("#ob-code");
    ok(!!f, "there is a single code field, not a fixed row of boxes");
    type(w, "#ob-code", "12345678");
    ok(f.value === "12345678", "an eight-digit code fits");
    ok(w.document.querySelector("#ob-next").disabled === false, "and the button is usable");
    type(w, "#ob-code", "1234");
    ok(f.value === "1234", "a four-digit code fits too");
    type(w, "#ob-code", "12 34-56");
    ok(f.value === "123456", "spaces and dashes from a pasted code are stripped");
    type(w, "#ob-code", "12a3b");
    ok(f.value === "123", "letters are ignored");
    type(w, "#ob-code", "123");
    ok(w.document.querySelector("#ob-next").disabled === true, "too short leaves the button off");
  }


  console.log("\n23. CONNECT goes through the server, and tells the truth about it");
  {
    const { w, api } = await boot(true, signedIn({ matched: false }));
    await wait(90);
    await w.__peek('connect("p1")'); await wait(60);
    ok(api._log.some((l) => l === "swipe:yes:p1"), "asks the server, instead of deciding by itself");
    ok(w.__peek("S.connections.length") === 0, "does NOT claim you are connected");
    ok(!!w.__peek("S.requested.p1"), "remembers that you asked");
    const t = w.document.querySelector("#toast");
    ok(t && /say yes/i.test(t.textContent), "says you are waiting on them");
  }

  console.log("\n24. CONNECT when they already said yes");
  {
    const newConvo = [{ conversation_id: "c1", kind: "dm", band_id: null, other_id: "p1", other_name: "Mina Okafor", other_handle: "minabass", other_city: "JP", other_photo: null, band_name: null, last_body: null, last_clip_label: null, last_sender_id: null, last_at: null, unread: 0 }];
    const { w, api } = await boot(true, signedIn({ matched: true, convos: newConvo }));
    await wait(90);
    await w.__peek('connect("p1", true)'); await wait(90);
    ok(w.__peek("S.connections.indexOf('p1')") > -1, "connects you");
    ok(w.__peek("S.requested.p1") === undefined, "and stops calling it a request");
  }

  console.log("\n25. A REFUSED connect does not leave a false 'Requested'");
  {
    const { w, api } = await boot(true, signedIn({ swipeFails: "Failed to fetch" }));
    await wait(90);
    await w.__peek('connect("p1")'); await wait(60);
    ok(w.__peek("S.requested.p1") === undefined, "the button goes back to Connect");
    ok(w.__peek("S.connections.length") === 0, "and you are not connected");
  }

  console.log("\n26. BLOCKING reaches the server");
  {
    const { w, api } = await boot(true, signedIn({ convos: CONVOS }));
    await wait(90);
    const ok1 = await w.__peek('blockUser("p1","harassment","")'); await wait(60);
    ok(api._log.some((l) => l === "block:p1"), "tells the server about the block");
    ok(ok1 === true, "and reports that it worked");
    ok(w.__peek("isBlocked('p1')") === true, "the person is blocked here too");
    ok(w.__peek("S.connections.indexOf('p1')") === -1, "and removed from your connections");
  }

  console.log("\n27. A BLOCK the server refuses is undone, not pretended");
  {
    const { w, api } = await boot(true, signedIn({ convos: CONVOS, blockFails: "Failed to fetch" }));
    await wait(90);
    const res = await w.__peek('blockUser("p1","harassment","")'); await wait(60);
    ok(res === false, "reports the failure instead of swallowing it");
    ok(w.__peek("isBlocked('p1')") === false, "the block is rolled back");
    ok(w.__peek("S.connections.indexOf('p1')") > -1, "and the connection comes back");
    const t = w.document.querySelector("#toast");
    ok(t && /couldn't block/i.test(t.textContent), "and says so plainly");
  }

  console.log("\n28. REPORTS are filed with the server, or not claimed");
  {
    const { w, api } = await boot(true, signedIn({}));
    await wait(90);
    const sent = (await w.__peek('reportUser("p1","harassment","they would not stop")')).ok;
    ok(api._log.some((l) => l === "report:harassment"), "the report is sent");
    ok(sent === true, "and confirmed");
  }
  {
    const { w, api } = await boot(true, signedIn({ reportFails: "Failed to fetch" }));
    await wait(90);
    const sent = (await w.__peek('reportUser("p1","harassment","")')).ok;
    ok(sent === false, "a report that could not be filed is never called filed");
    const t = w.document.querySelector("#toast");
    ok(t && /couldn't send that report/i.test(t.textContent), "and the user is told");
  }


  const ASKED = [{ id: "p2", display_name: "Leo Park", handle: "leodrums", city: "Allston",
    photo_path: null, instruments: ["Drums"], genres: ["Jazz"], looking_for: "A horn player",
    bio: "", shared_genres: ["Jazz"], they_need_me: ["Trumpet"], miles: 5.1,
    asked_at: "2026-11-19T10:00:00Z" }];

  console.log("\n29. SOMEONE ASKING TO PLAY shows up instead of vanishing");
  {
    const { w, api } = await boot(true, signedIn({ requests: ASKED }));
    await wait(90);
    w.__peek('go("chats")'); await wait(90);
    ok(api._log.includes("requests"), "the app asks who is waiting on you");
    ok(w.__peek("REQUESTS.length") === 1, "and holds them");
    const txt = w.document.querySelector("#chats").textContent;
    ok(/Requests/.test(txt), "there is a section for it");
    ok(/Leo Park/.test(txt), "naming the person");
    ok(/Drums/.test(txt), "showing what they play");
    ok(!!w.document.querySelector("[data-req-yes='p2']"), "with an Approve button");
    ok(!!w.document.querySelector("[data-req-no='p2']"), "and a Decline button");
    const badge = w.document.querySelector("#nb");
    ok(badge && !badge.hidden, "the tab badge counts them");
  }

  console.log("\n30. ACCEPTING connects you; passing does not");
  {
    const newConvo = [{ conversation_id: "c9", kind: "dm", band_id: null, other_id: "p2", other_name: "Leo Park", other_handle: "leodrums", other_city: "Allston", other_photo: null, band_name: null, last_body: null, last_clip_label: null, last_sender_id: null, last_at: null, unread: 0 }];
    const { w, api } = await boot(true, signedIn({ requests: ASKED, matched: true, convos: newConvo }));
    await wait(90);
    w.__peek('go("chats")'); await wait(90);
    /* click the actual button — calling the function directly is how a
       dead button passed a test once already */
    w.document.querySelector("[data-req-yes='p2']").click(); await wait(120);
    ok(api._log.some((l) => l === "swipe:yes:p2"), "clicking Approve tells the server");
    ok(w.__peek("S.connections.indexOf('p2')") > -1, "and connects you");
    ok(w.__peek("REQUESTS.length") === 0, "the request is cleared");
  }
  {
    const { w, api } = await boot(true, signedIn({ requests: ASKED, matched: false }));
    await wait(90);
    w.__peek('go("chats")'); await wait(90);
    w.document.querySelector("[data-req-no='p2']").click(); await wait(120);
    ok(api._log.some((l) => l === "swipe:no:p2"), "clicking Decline tells the server too");
    ok(w.__peek("S.connections.length") === 0, "and does not connect you");
    ok(w.__peek("REQUESTS.length") === 0, "and clears the request");
  }

  console.log("\n31. A REFUSED answer puts the request back");
  {
    const { w, api } = await boot(true, signedIn({ requests: ASKED, swipeFails: "Failed to fetch" }));
    await wait(90);
    w.__peek('go("chats")'); await wait(90);
    w.document.querySelector("[data-req-yes='p2']").click(); await wait(160);
    ok(w.__peek("REQUESTS.length") === 1, "the person is still waiting, not silently dropped");
    ok(w.__peek("S.connections.length") === 0, "and you are not falsely connected");
  }


  const BAND = [{ id: "band1", name: "The Flaming Weirdos", city: "Boston",
    genres: ["Jazz", "Funk"], about: "Loud.", avatar_path: null, my_role: "Horns",
    i_am_admin: true, member_count: 2, next_kind: "practice",
    next_at: "2026-11-26T19:00:00Z", next_place: "Sound Museum" }];
  const ROSTER = [
    { user_id: "u1", display_name: "Stella Saleh", handle: "stella", photo_path: null,
      instruments: ["Trumpet"], role_label: "Horns", is_admin: true, on_jammy: true },
    { user_id: "p1", display_name: "Mina Okafor", handle: "minabass", photo_path: null,
      instruments: ["Bass"], role_label: "Bass", is_admin: false, on_jammy: true },
  ];
  /* Dated from today, not written down. These were fixed dates in
     November 2026, and once those days passed the practice stopped being
     the next event and this fixture started failing on the calendar
     rather than on anything in the app. Anything asserting "the next
     one" has to be relative to now. */
  const inDays = (n, h) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + n);
    d.setUTCHours(h, 0, 0, 0);
    return d.toISOString();
  };
  const BANDEVENTS = [
    { id: "e1", kind: "practice", starts_at: inDays(2, 19), ends_at: null,
      place: "Sound Museum", address: "Room 214", note: "bring the PA",
      visibility: "members", mine: true },
    { id: "e2", kind: "gig", starts_at: inDays(5, 20), ends_at: null,
      place: "Lilypad", address: "1353 Cambridge St", note: "doors 8",
      visibility: "public", mine: true },
  ];

  console.log("\n32. BANDS come from the database, not the written-in four");
  {
    const { w, api } = await boot(true, signedIn({ bands: BAND }));
    await wait(120);
    ok(api._log.includes("myBands"), "the app asks the server for your bands");
    ok(w.__peek("ALLBANDS().length") === 1, "and shows only the real one");
    ok(w.__peek("ALLBANDS()[0].name") === "The Flaming Weirdos", "with its real name");
    ok(w.__peek("S.joined.length") === 1, "membership comes from the server too");
    w.__peek('openBandList()'); await wait(40);
    ok(!/Buttheads|Flaming Weirdos *$/.test(w.document.querySelector("#bl-body").textContent.replace("The Flaming Weirdos","")),
       "the band list shows no made-up bands");
  }

  console.log("\n33. A BAND PAGE loads its roster and diary");
  {
    const { w, api } = await boot(true, signedIn({ bands: BAND, roster: ROSTER, bandEvents: BANDEVENTS }));
    await wait(120);
    w.__peek('openBand("band1")'); await wait(140);
    ok(api._log.includes("roster:band1"), "asks for the roster");
    ok(api._log.includes("schedule:band1"), "and the diary");
    /* The roster the server sends includes YOU (u1 here). The band page
       draws you separately at the top, so your own row has to come out
       or you are on the screen twice and counted twice. */
    ok(w.__peek("ALLBANDS()[0].members.length") === 1, "the other member is there");
    ok(w.__peek("ALLBANDS()[0].members[0].role") === "Bass", "with what they play");
    ok(w.__peek('ALLBANDS()[0].members.some(m=>m.id==="u1")') === false,
       "and you are not listed among them, because you are drawn above");
    ok(w.__peek("ALLBANDS()[0].myRole") === "Horns",
       "but your own part in the band is kept from that row");
    ok(w.__peek("bandEvents(ALLBANDS()[0]).length") === 2, "both dates are there");
    ok(w.__peek("nextEvent(ALLBANDS()[0]).type") === "practice", "and the next one is the practice");
  }

  console.log("\n34. STARTING a band creates it on the server");
  {
    const { w, api } = await boot(true, signedIn({ bands: [] }));
    await wait(120);
    w.__peek('openAddBand()'); await wait(40);
    w.document.querySelector("#nb-name").value = "The Buttheads";
    w.document.querySelector("#nb-city").value = "Allston";
    w.document.querySelector("#nb-gen").value = "Punk, Ska";
    w.document.querySelector("#nb-go").click(); await wait(160);
    ok(api._log.some((l) => l === "createBand:The Buttheads"), "one call makes the band, your membership and the chat");
    ok(api._log.filter((l) => l === "myBands").length > 1, "then reloads from the server rather than guessing");
  }

  console.log("\n35. A PRACTICE is never offered as public");
  {
    const { w, api } = await boot(true, signedIn({ bands: BAND, roster: ROSTER, bandEvents: BANDEVENTS }));
    await wait(120);
    w.__peek('openBand("band1")'); await wait(140);
    w.__peek('openAddEvent("band1")'); await wait(40);
    w.document.querySelector("#ne-type").value = "practice";
    w.document.querySelector("#ne-place").value = "My flat";
    w.document.querySelector("#ne-go").click(); await wait(140);
    ok(api._log.some((l) => l === "addEvent:practice:members"),
       "a practice is sent as members-only whatever the screen was showing");
  }

  console.log("\n36. A GIG goes out public by default");
  {
    const { w, api } = await boot(true, signedIn({ bands: BAND, roster: ROSTER, bandEvents: BANDEVENTS }));
    await wait(120);
    w.__peek('openBand("band1")'); await wait(140);
    w.__peek('openAddEvent("band1")'); await wait(40);
    w.document.querySelector("#ne-type").value = "gig";
    w.document.querySelector("#ne-type").dispatchEvent(new w.Event("change"));
    w.document.querySelector("#ne-place").value = "Lilypad";
    /*  The first press on an unpicked venue looks it up instead of
        saving, so nobody gets sent to the wrong door. The second
        press saves it as typed. */
    w.document.querySelector("#ne-go").click(); await wait(140);
    ok(!api._log.some((l) => l.startsWith("addEvent:")), "the first press looks the venue up instead of saving");
    w.document.querySelector("#ne-go").click(); await wait(140);
    ok(api._log.some((l) => l === "addEvent:gig:public"), "a gig is announced");
  }

  console.log("\n37. A REFUSED date is not shown as added");
  {
    const { w, api } = await boot(true, signedIn({ bands: BAND, roster: ROSTER, bandEvents: BANDEVENTS, addEventFails: "only the band can put something in its diary" }));
    await wait(120);
    w.__peek('openBand("band1")'); await wait(140);
    w.__peek('openAddEvent("band1")'); await wait(40);
    w.document.querySelector("#ne-place").value = "Nowhere";
    w.document.querySelector("#ne-go").click(); await wait(140);
    ok(w.__peek("bandEvents(ALLBANDS()[0]).length") === 2, "the diary is unchanged");
    const t = w.document.querySelector("#toast");
    ok(t && /only the band/i.test(t.textContent), "and the reason is shown");
  }

  /* ----------------------------------------------------------
     38. The fake API must keep up with the real one.

     Every bug in this section so far has been the same bug: a new
     call added to api.js, not added to the fake, and a test suite
     that then proves nothing about the screen using it. This reads
     the real api.js and insists the fake answers everything the
     app's DB facade actually reaches for.
     ---------------------------------------------------------- */
  console.log("\n38. THE FAKE API still matches the real one");
  {
    const apiSrc = fs.readFileSync(APP.replace(/index\.html$/, "api.js"), "utf8");
    const appSrc = fs.readFileSync(APP, "utf8");

    // every JammyAPI.<group>.<method> the app actually calls
    const used = new Set();
    for (const m of appSrc.matchAll(/JammyAPI\.(\w+)\.(\w+)\s*\(/g)) used.add(m[1] + "." + m[2]);

    const fake = makeAPI({});
    const missing = [...used].filter((k) => {
      const [g, fn] = k.split(".");
      return !(fake[g] && typeof fake[g][fn] === "function");
    });
    ok(missing.length === 0,
       missing.length ? "the fake API is missing: " + missing.join(", ")
                      : `the fake answers all ${used.size} calls the app makes`);

    // and nothing the app calls is missing from the real api.js either
    const notReal = [...used].filter((k) => {
      const fn = k.split(".")[1];
      // `sb` is the raw Supabase client passed straight through, not a
      // list of named helpers, so there is nothing to match against
      if (k.startsWith("sb.")) return false;
      // defined as `name:` , `name(` or `async name(`
      return !new RegExp("(^|[\\s{,])(async\\s+)?" + fn + "\\s*[:(]").test(apiSrc);
    });
    ok(notReal.length === 0,
       notReal.length ? "the app calls something api.js does not define: " + notReal.join(", ")
                      : "and every one of them exists in api.js");
  }

  /* ----------------------------------------------------------
     39. GIGS NEAR YOU — the screen that was missing entirely.

     The database rule and gigs_near_me() both existed; no screen
     called either, so a public gig was correctly public and
     completely invisible.
     ---------------------------------------------------------- */
  const GIGS = [{
    event_id: "e9", band_id: "band9", band_name: "The Fog Signals",
    band_genres: ["Indie"], band_avatar: null,
    starts_at: new Date(Date.now() + 6 * 864e5).toISOString(),
    place: "The Middle East", city: "Boston", miles: 2.8, i_am_member: false
  }];

  console.log("\n39. GIGS NEAR YOU asks the server and lists what it gets");
  {
    const { w, api } = await boot(true, signedIn({ gigs: GIGS }));
    await wait(120);
    w.__peek('go("disc")'); await wait(40);
    w.document.querySelector("#m-gigs").click(); await wait(140);

    ok(api._log.some((l) => l.startsWith("gigsNearMe")), "switching to Gigs asks the server");
    const txt = w.document.querySelector("#gigs").textContent;
    ok(/Fog Signals/.test(txt), "and the gig is on the screen");
    ok(/Middle East/.test(txt), "with where it is");
    ok(/2\.8|3 mi/.test(txt), "and how far away");
    ok(w.document.querySelector("#gigs").style.display !== "none", "the gig list is visible");
    ok(w.document.querySelector("#deck").style.display === "none", "and the people deck is not");
  }

  console.log("\n39b. AND NOTHING NEARBY says so, instead of looking broken");
  {
    const { w } = await boot(true, signedIn({ gigs: [] }));
    await wait(120);
    w.__peek('go("disc")'); await wait(40);
    w.document.querySelector("#m-gigs").click(); await wait(140);
    const txt = w.document.querySelector("#gigs").textContent;
    ok(/No gigs coming up/i.test(txt), "an empty list explains itself");
    /* Jammy now searches everywhere by default — a 7-mile default made a
       new person's app look dead. With nothing to widen, offering to
       "look anywhere" would be nonsense, so the way forward is Try again. */
    ok(/anywhere/i.test(txt), "and says it already looked everywhere");
    ok(/Try again/i.test(txt), "and offers a way forward");
  }

  /* and when the search IS narrowed, widening is what it offers */
  {
    const { w } = await boot(true, signedIn({ gigs: [] }));
    await wait(120);
    w.__poke && w.__poke("S.filters.radius", 7);
    w.__peek('S.filters.radius=7'); await wait(20);
    w.__peek('go("disc")'); await wait(40);
    w.document.querySelector("#m-gigs").click(); await wait(140);
    const txt = w.document.querySelector("#gigs").textContent;
    ok(/within 7 miles/i.test(txt), "a narrowed search says how narrow");
    ok(/Look anywhere/i.test(txt), "and offers to widen it");
  }

  /* ----------------------------------------------------------
     40. A BAND YOU ARE NOT IN can be opened from a gig
     ---------------------------------------------------------- */
  const PAGE = {
    id: "band9", name: "The Fog Signals", city: "Boston",
    genres: ["Indie"], about: "We practise Tuesdays", avatar_path: null,
    member_count: 3, next_gig: new Date(Date.now() + 6 * 864e5).toISOString(),
    i_am_member: false, i_am_admin: false, my_request: null
  };

  console.log("\n40. A GIG'S BAND BUTTON opens that band, even though you're not in it");
  {
    const { w, api } = await boot(true, signedIn({ gigs: GIGS, bandPage: PAGE }));
    await wait(120);
    w.__peek('go("disc")'); await wait(40);
    w.document.querySelector("#m-gigs").click(); await wait(140);

    const dir = w.document.querySelector("#gigs .gigmain");
    ok(dir && /google\.com\/maps\/dir/.test(dir.getAttribute("href")) && /Middle%20East/.test(dir.getAttribute("href")),
       "the gig itself is a Google Maps directions link to its venue", dir && dir.getAttribute("href"));
    const row = w.document.querySelector("#gigs .gigwho");
    ok(!!row, "and has a Band button you can press");
    row.click(); await wait(220);

    ok(api._log.includes("bandPage:band9"), "pressing it fetches that band");
    ok(w.document.querySelector("#bandview").classList.contains("on"), "and opens the band page");
    const body = w.document.querySelector("#bv-body").textContent;
    ok(/Fog Signals/.test(body), "showing the band");
    ok(/not in this band/i.test(body), "and saying plainly that you are not in it");
  }

  console.log("\n40b. AND IT DOES NOT CALL YOU A MEMBER OF IT");
  /* THE BUG STELLA FOUND. The Members list always opened with you,
     tagged YOU, and the count always added one for you, whether or not
     you were in the band. The first person ever to open a band page
     from a gig was told he was in a band he had never joined. */
  {
    const OTHERROSTER = [
      { user_id: "u9", display_name: "Hey Sandoval", handle: "hey", photo_path: null,
        instruments: ["Guitar"], role_label: "Guitar", is_admin: true, on_jammy: true },
    ];
    const { w } = await boot(true, signedIn({
      gigs: GIGS,
      bandPage: { ...PAGE, member_count: 1 },
      roster: OTHERROSTER }));
    await wait(120);
    w.__peek('openBand("band9")'); await wait(260);

    const body = w.document.querySelector("#bv-body");
    const txt = body.textContent;
    ok(/Hey Sandoval/.test(txt), "the people actually in the band are listed");
    ok(body.querySelectorAll(".mrow2").length === 1,
       "and there is one member row, not one for you as well");
    ok(body.querySelectorAll(".tagme").length === 0,
       "there is no YOU tag on a band you are not in");
    ok(/Members[\s\S]{0,40}?1 person/.test(txt),
       "and the count is the people in it, not them plus you");
  }

  console.log("\n40c. BUT ON YOUR OWN BAND you are still there, once");
  {
    const { w } = await boot(true, signedIn({ bands: BAND, roster: ROSTER }));
    await wait(120);
    w.__peek('openBand("band1")'); await wait(260);
    const body = w.document.querySelector("#bv-body");
    ok(body.querySelectorAll(".tagme").length === 1, "you are tagged YOU exactly once");
    const txt = body.textContent;
    ok((txt.match(/Stella Saleh/g) || []).length <= 1, "and appear once, not twice");
    ok(/Members[\s\S]{0,40}?2 people/.test(txt), "and the count includes you");
  }

  console.log("\n41. ASK TO JOIN is there, and does something");
  {
    const { w, api } = await boot(true, signedIn({ gigs: GIGS, bandPage: PAGE }));
    await wait(120);
    w.__peek('openBand("band9")'); await wait(220);

    const btns = [...w.document.querySelectorAll("#bv-body button")];
    const ask = btns.find((b) => /ask to join/i.test(b.textContent));
    ok(!!ask, "a non-member is offered Ask to join");
    ask.click(); await wait(160);
    ok(api._log.includes("askToJoin:band9"), "and pressing it reaches the server");

    const body = w.document.querySelector("#bv-body").textContent;
    ok(/asked to join/i.test(body), "and the page then says it is waiting on them");
  }

  console.log("\n41b. AND IT IS NOT AUTOMATIC — nobody joins by pressing a button");
  {
    const { w } = await boot(true, signedIn({ gigs: GIGS, bandPage: PAGE }));
    await wait(120);
    w.__peek('openBand("band9")'); await wait(220);
    const ask = [...w.document.querySelectorAll("#bv-body button")]
      .find((b) => /ask to join/i.test(b.textContent));
    ask.click(); await wait(160);
    ok(w.__peek('S.joined.includes("band9")') === false,
       "asking does not put you in the band");
  }

  /* ----------------------------------------------------------
     42. APPROVE AND DECLINE must be pressable.

     This is the bug she hit twice: the handler lived somewhere the
     click never reached. Press the real button, not the function.
     ---------------------------------------------------------- */
  const BANDREQ = [{
    request_id: "q1", band_id: "band1", band_name: "The Flaming Weirdos",
    user_id: "u7", display_name: "Hasan", handle: "hasan", photo_path: null,
    instruments: ["Bass"], role_label: "Bass", note: "saw you at the Middle East",
    asked_at: new Date().toISOString()
  }];

  console.log("\n42. SOMEBODY ASKING TO JOIN shows up with Approve and Decline");
  {
    const { w, api } = await boot(true, signedIn({ bands: BAND, bandRequests: BANDREQ }));
    await wait(120);
    w.__peek('go("chats")'); await wait(160);

    const txt = w.document.querySelector("#chats").textContent;
    ok(/Wants to join your band/i.test(txt), "it appears in Chats, where the other requests are");
    ok(/Hasan/.test(txt), "with who is asking");
    ok(/Middle East/.test(txt), "and what they said");

    const yes = w.document.querySelector("[data-bq-yes]");
    ok(!!yes, "Approve is a real button");
    yes.click(); await wait(160);
    ok(api._log.some((l) => l === "answerBandRequest:q1:true"),
       "and pressing it reaches the server");
    ok(!/Wants to join your band/i.test(w.document.querySelector("#chats").textContent),
       "and the request clears off the screen");
  }

  console.log("\n42b. DECLINE reaches the server too, and connects nobody");
  {
    const { w, api } = await boot(true, signedIn({ bands: BAND, bandRequests: BANDREQ }));
    await wait(120);
    w.__peek('go("chats")'); await wait(160);
    w.document.querySelector("[data-bq-no]").click(); await wait(160);
    ok(api._log.some((l) => l === "answerBandRequest:q1:false"), "Decline is wired too");
  }

  console.log("\n42c. A REFUSED approval puts the request back rather than losing it");
  {
    const { w } = await boot(true, signedIn({
      bands: BAND, bandRequests: BANDREQ,
      answerBandFails: "only someone who runs this band can answer that" }));
    await wait(120);
    w.__peek('go("chats")'); await wait(160);
    w.document.querySelector("[data-bq-yes]").click(); await wait(220);
    const t = w.document.querySelector("#toast");
    ok(t && /only someone who runs/i.test(t.textContent), "the reason is shown");
    ok(/Wants to join your band/i.test(w.document.querySelector("#chats").textContent),
       "and the request is still there");
  }

  /* ----------------------------------------------------------
     43. THE FEED. Until now the first screen anyone opened was
     sixteen invented posts by eight invented musicians — shown to
     real signed-in people, not only in the demo.
     ---------------------------------------------------------- */
  const FEED = [
    { id: "f1", author_id: "u5", body: "Looking for a drummer. Tuesdays, Brighton.",
      tag: "looking", track_id: null, media_path: null,
      fields: { instrument: "Drums", when: "Tue evenings", where: "Brighton" },
      created_at: new Date(Date.now() - 36e5).toISOString(),
      like_count: 3, comment_count: 1, author_name: "Rue Delacroix",
      author_handle: "rue", author_city: "Boston", author_photo: null,
      liked_by_me: false, mine: false },
    { id: "f2", author_id: "u1", body: "New pedalboard",
      tag: "note", track_id: null, media_path: "u1/posts/board.jpg", fields: {},
      created_at: new Date(Date.now() - 72e5).toISOString(),
      like_count: 0, comment_count: 0, author_name: "Stella Saleh",
      author_handle: "stella", author_city: "Boston", author_photo: null,
      liked_by_me: false, mine: true },
  ];

  console.log("\n43. A SIGNED-IN FEED is only what people actually posted");
  {
    const { w, api } = await boot(true, signedIn({ feed: FEED }));
    await wait(200);
    ok(api._log.some((l) => l.startsWith("feedPage")), "the feed is fetched from the server");

    const txt = w.document.querySelector("#feed").textContent;
    ok(/Rue Delacroix/.test(txt), "a real post is on it");
    ok(/Brighton/.test(txt), "with the fields that make it useful, not just the prose");

    /* the invented ones, by name */
    ok(!/Kitchen Demo/.test(txt), "and nothing from the demo");
    ok(w.__peek("LIVEPOSTS.length") === 2, "the feed is exactly what the server sent");
    ok(w.__peek("allPosts().length") === 2, "and nothing is mixed in beside it");
    ok(w.__peek("SEED_POSTS.length > 0") === true,
       "(the demo posts still exist, for the signed-out demo)");
    ok(w.__peek("allStories().length") === 0, "and no invented stories either");
    /*  Stella: "the comments say that there are 0 comments when really
        there is one under the post by The Flamingos". The card counted
        only comments kept on this phone, never the server's number. */
    const cmN = [...w.document.querySelectorAll("#feed .post [data-cm]")].map((b) => b.textContent.trim());
    ok(cmN[0] === "1" && cmN[1] === "0", "each post shows how many comments it really has", JSON.stringify(cmN));
  }

  console.log("\n43b. SIGNED OUT, the demo is still the demo");
  {
    const { w } = await boot(false);
    await wait(160);
    ok(w.__peek("allPosts().length") > 0,
       `the signed-out demo still has its feed (${w.__peek("allPosts().length")} posts)`);
    ok(w.__peek("allStories().length > 0") === true, "and its stories");
  }

  console.log("\n43c. AN EMPTY FEED says so rather than looking broken");
  {
    const { w } = await boot(true, signedIn({ feed: [] }));
    await wait(200);
    const txt = w.document.querySelector("#feed").textContent;
    ok(/no |nothing|be the first/i.test(txt), "an empty feed explains itself");
    ok(w.__peek("LIVEPOSTS.length") === 0, "and has nothing invented in it");
  }

  console.log("\n44. LIKING moves the heart AND the number");
  {
    const { w, api } = await boot(true, signedIn({ feed: FEED }));
    await wait(200);
    const before = w.__peek('LIVEPOSTS.find(p=>p.id==="f1").likes');
    const btn = w.document.querySelector('[data-like="f1"]');
    ok(!!btn, "a post has a like button");
    btn.click(); await wait(160);
    const after = w.__peek('LIVEPOSTS.find(p=>p.id==="f1").likes');
    ok(after === before + 1, `the count moves with the heart (${before} -> ${after})`);
    ok(api._log.some((l) => l.indexOf("toggle_like") > -1 || l.indexOf("like") > -1),
       "and it reaches the server");
  }

  console.log("\n45. DELETING YOUR POST has to reach the server");
  {
    const { w, api } = await boot(true, signedIn({ feed: FEED }));
    await wait(200);
    w.__peek('(function(){ var b=document.querySelector(\'[data-post="f2"]\'); return !!b })');
    /* go through the app, not the DOM, since the menu lives in a sheet */
    w.__peek('openPostMenu && openPostMenu("f2")');
    await wait(120);
    const del = [...w.document.querySelectorAll("[data-a]")].find((b) => b.dataset.a === "delete");
    if (del) {
      del.click(); await wait(200);
      ok(api._log.some((l) => l === "deletePost:f2"), "deleting a post tells the database");
      ok(w.__peek("LIVEPOSTS.length") === 1, "and it leaves the feed");
    } else {
      ok(false, "could not reach the delete action");
    }
  }

  console.log("\n46. DELETE MY ACCOUNT is real, and asks in the page");
  {
    const { w, api } = await boot(true, signedIn({}));
    await wait(160);
    w.__peek("openDeleteAccount()"); await wait(140);

    const body = w.document.querySelector("#sheetbody").textContent;
    ok(/cannot be undone/i.test(body), "it says plainly that it cannot be undone");
    ok(/sent/i.test(body), "and what happens to messages you already sent");
    ok(!!w.document.querySelector("#da-word"), "and makes you type the word");

    /* pressing it without the word must do nothing at all */
    w.document.querySelector("#da-go").click(); await wait(140);
    ok(!api._log.some((l) => l.startsWith("deleteAccount")),
       "pressing delete without typing the word does not delete anything");

    w.document.querySelector("#da-word").value = "delete";
    w.document.querySelector("#da-go").click(); await wait(220);
    ok(api._log.some((l) => l === "deleteAccount:delete"), "typing it deletes for real");
  }

  console.log("\n46b. DOWNLOAD MY DATA, which the privacy policy promises");
  {
    const { w, api } = await boot(true, signedIn({}));
    await wait(160);
    w.__peek("exportMyData()"); await wait(220);
    ok(api._log.includes("exportMyData"), "it asks the server for everything it holds");
  }

  /* ----------------------------------------------------------
     47. THE CHART. It used to be invented tracks with invented
     play counts, under a banner reading "2,140 LISTENING" to a
     real signed-in person when the true number was nobody.
     ---------------------------------------------------------- */
  const CHART = [{
    track_id: "t1", title: "Kitchen Floor", key: "Am", bpm: 96,
    audio_path: "u5/t1.mp3", owner_id: "u5", artist_name: "Rue Delacroix",
    artist_handle: "rue", artist_photo: null, plays: 11, listeners: 4,
    last_week_rank: 3, rank: 1, is_new: false, move: 2, mine: false,
  }];

  console.log("\n47. THE CHART counts real plays and says who is really listening");
  {
    const { w, api } = await boot(true, signedIn({ chart: CHART, listeners: 2 }));
    await wait(220);
    w.__peek('go("radio")'); await wait(200);

    ok(api._log.includes("rpc:weekly_chart"), "the chart is fetched from the server");
    ok(api._log.includes("rpc:listening_now"), "and so is the number listening");

    const txt = w.document.querySelector("#radio").textContent;
    ok(/Kitchen Floor/.test(txt), "a real track is on it");
    ok(/Rue Delacroix/.test(txt), "with who made it");
    ok(/2 LISTENING/.test(txt), "and the true number listening");
    ok(!/2,140/.test(txt), "not the made-up one");
  }

  console.log("\n47b. ONE listener reads as one, not '1 listenings'");
  {
    const { w } = await boot(true, signedIn({ chart: CHART, listeners: 1 }));
    await wait(220);
    w.__peek('go("radio")'); await wait(200);
    ok(/1 LISTENING/.test(w.document.querySelector("#radio").textContent),
       "one person listening says so");
  }

  console.log("\n47c. AN EMPTY CHART says so instead of inventing one");
  {
    const { w } = await boot(true, signedIn({ chart: [], listeners: 0 }));
    await wait(220);
    w.__peek('go("radio")'); await wait(200);
    const txt = w.document.querySelector("#radio").textContent;
    ok(/Nothing on the chart yet/i.test(txt), "an empty chart explains itself");
    ok(!/2,140|LISTENING/.test(txt), "with no invented numbers anywhere on it");
    ok(w.__peek("chartData().length") === 0, "and nothing invented behind it");
  }

  console.log("\n47d. SIGNED OUT, the demo chart is still the demo");
  {
    const { w } = await boot(false);
    await wait(180);
    ok(w.__peek("chartData().length") > 0, "the signed-out demo still has a chart");
    ok(w.__peek(`(()=>{const b=ALLBANDS()[0];if(!b)return true;b.tracks=(b.tracks||[]).concat([{title:"ZZ Band Take",vis:"public",plays:9e9}]);
      lbTab="all";return !chartData().some(r=>r.track.title==="ZZ Band Take")})()`) === true,
       "and a public band recording is not on the radio - only tracks people put there");
  }

  /* ----------------------------------------------------------
     48. JAM CLIPS. A clip used to be kept on the phone that made
     it and answered by an invented reply — in a real conversation,
     a message from somebody who never sent it.
     ---------------------------------------------------------- */
  console.log("\n48. A JAM CLIP goes to the other person, and nobody answers for them");
  {
    const { w, api } = await boot(true, signedIn({
      convos: [{ id: "c1", kind: "dm", other_id: "u5", other_name: "Rue Delacroix",
                 other_handle: "rue", other_photo: null, last_body: "hi",
                 last_at: new Date().toISOString(), unread: 0, messages: [] }] }));
    await wait(200);
    w.__peek('chatId="c1"');

    const before = api._log.length;
    w.__peek(`sendClip(new Blob(["x"],{type:"audio/webm"}), 4, "Jam clip")`);
    await wait(300);

    const after = api._log.slice(before);
    ok(after.some((l) => l.startsWith("sendClip:c1")), "the clip is sent to the conversation");

    /* the invented replies, by their actual words */
    const thread = JSON.stringify(w.__peek("S.threads") || {});
    ok(!/that tone is filthy|Your time is good/.test(thread),
       "and nothing replies on the other person's behalf");
    ok(w.__peek("(S.threads.c1||[]).length") === 0,
       "and the clip is not quietly kept on this phone instead");
  }

  console.log("\n48b. AND A CLIP THAT FAILS TO SEND says so");
  {
    const { w } = await boot(true, signedIn({
      clipFails: "Upload failed",
      convos: [{ id: "c1", kind: "dm", other_id: "u5", other_name: "Rue",
                 other_handle: "rue", other_photo: null, last_body: "hi",
                 last_at: new Date().toISOString(), unread: 0, messages: [] }] }));
    await wait(200);
    w.__peek('chatId="c1"');
    w.__peek(`sendClip(new Blob(["x"],{type:"audio/webm"}), 4, "Jam clip")`);
    await wait(400);

    /*  This used to look for a toast. A toast is the wrong place for
        this: it is gone in three seconds, and Stella's report was
        that the clip "disappeared the second i hit the send button"
        — a message that vanishes is exactly what made a failure
        indistinguishable from a success.

        A failed clip now stays in the thread, the way a failed text
        message always has, carrying the reason and offering to try
        again. The full path — record, send, fail, retry — is driven
        in a real browser in clip.browser.js; this checks the state
        the app keeps. */
    const thread = w.__peek(`JSON.stringify((S.threads["c1"]||[]).map(m=>
      ({kind:m.kind,failed:!!m.failed,sending:!!m.sending,why:m.why||""})))`);
    const msgs = JSON.parse(thread || "[]");
    ok(msgs.length === 1 && msgs[0].kind === "audio",
       "the clip stays in the thread rather than vanishing",
       "thread: " + thread);
    ok(msgs[0] && msgs[0].failed && !msgs[0].sending,
       "marked as not sent");
    ok(msgs[0] && /upload failed/i.test(msgs[0].why || ""),
       "with the reason the server gave, kept where you can still read it",
       "why: " + (msgs[0] && msgs[0].why));
  }

  /* ----------------------------------------------------------
     49. THE RADIO. Uploading threw the audio file away, pressing
     play synthesised a tune from the key and tempo instead of
     opening the recording, and plays were counted on your own
     phone only — so the chart could never fill.
     ---------------------------------------------------------- */
  console.log("\n49. UPLOADING A TRACK keeps the file");
  {
    const { w, api } = await boot(true, signedIn({}));
    await wait(200);
    w.__peek("openUpload()"); await wait(140);

    ok(!!w.document.querySelector("#up-f"), "the sheet asks for an audio file");

    /* press Publish with no file chosen */
    w.document.querySelector("#up-t").value = "Kitchen Demo 2";
    w.document.querySelector("#up-go").click(); await wait(200);
    ok(!api._log.some((l) => l.startsWith("uploadTrack")),
       "publishing without a file does not pretend to publish");
    const t1 = w.document.querySelector("#toast");
    ok(t1 && /add a recording/i.test(t1.textContent), "it asks for one instead", t1 && t1.textContent);
  }

  console.log("\n48c. NO BAND CALLED \"BAND\"");
  {
    /*  Sophia had one sitting in her messages. There was no band:
        a band row had been deleted and nothing in the database
        connected it to its conversation, so the chat survived with
        everyone still in it. my_conversations() left joins bands,
        got null for the name, and the list printed its fallback:

            <b>${r.band_name || "Band"}</b>

        A band called "Band" — impossible to leave, because "Leave
        this band" lives on a band page that no longer existed.

        35_ghost_band_chats.sql clears them and adds the missing
        foreign key. This is the other half: the screen should not
        need a migration to stop naming something after a word in
        the source code. */
    const { w } = await boot(true, signedIn({
      convos: [
        { conversation_id: "c1", kind: "band", band_id: "b1", band_name: "The Flamingos",
          last_body: "see you Tuesday", unread: 0, last_at: new Date().toISOString() },
        { conversation_id: "c2", kind: "band", band_id: "bGONE", band_name: null,
          last_body: "", unread: 0, last_at: new Date().toISOString() },
      ],
    }));
    await wait(320);
    w.__peek("renderChats()");
    await wait(80);

    /*  Read the NAMES, not the panel's text. A first attempt matched
        /\bBand\b/ against textContent and passed with the bug still
        in, because the name runs straight into the next line —
        "BandNo messages yet" — and there is no word boundary
        between "d" and "N". A test that cannot fail is worse than
        no test. */
    const names = [...w.document.querySelectorAll("#chats .crow .t b")]
                    .map((n) => n.textContent.trim());
    ok(names.includes("The Flamingos"), "a real band chat is listed",
       "names: " + JSON.stringify(names));
    ok(!names.includes("Band"),
       "and a chat whose band no longer exists is not listed as \"Band\"",
       "names: " + JSON.stringify(names));
    ok(names.length === 1,
       "it is gone from the list entirely, not just renamed",
       "names: " + JSON.stringify(names));
  }

  console.log("\n48d. NOBODY GETS A MODERATOR'S CONSOLE");
  {
    /*  Stella: "i see ad requests is at the bottom of hey and
        hasan's profiles. what does that do? I thought that only me
        stella saleh on my own backend should be controlling what
        ads go up."

        The database already agreed with her — 05_ads.sql puts
        ad_requests behind is_staff() for both select and update, so
        only staff can read or approve one. The app never spoke to
        any of it. It kept its own queue in localStorage, showed the
        row to every account, and let whoever held the phone approve
        an ad into their own feed.

        Nobody could reach anybody else's app with it. What it could
        do was hand a tester a console that was not theirs and put
        an invented sponsored post in the feed during a test where
        nothing invented is meant to be left. */
    const { w } = await boot(true, signedIn({}));
    await wait(260);
    w.__peek("renderYou()");
    await wait(80);

    const rows = [...w.document.querySelectorAll("#you .crow b")]
                   .map((n) => n.textContent.trim());
    ok(!rows.some((t) => /^ad requests$/i.test(t)),
       "Settings does not offer an ad review queue",
       "rows: " + JSON.stringify(rows));
    ok(typeof w.__peek("typeof openAdReview") === "string" &&
       w.__peek("typeof openAdReview") === "undefined",
       "and the review screen does not exist to be reached another way");

    /*  And no ad can be conjured on the phone. liveAds() used to
        concatenate anything in S.adRequests marked "live". */
    const conjured = w.__peek(`(function(){
       S.adRequests=[{id:"x1",status:"live",business:"Fake Venue",
         kind:"venue",headline:"h",body:"b",cta:"c",url:"u"}];
       return liveAds().length;
     })()`);
    ok(conjured === 0,
       "and an ad planted in this phone's own storage reaches no feed",
       `liveAds() returned ${conjured} — local approval still works`);

    /*  The server half, read from the migration. */
    const sqlDir = APP.replace(/www\/index\.html$/, "backend/");
    const ads = fs.readFileSync(sqlDir + "05_ads.sql", "utf8");
    ok(/for select to authenticated[\s\S]{0,40}is_staff\(\)/.test(ads),
       "only staff can read ad requests on the server");
    ok(/for update to authenticated[\s\S]{0,40}is_staff\(\)/.test(ads),
       "and only staff can approve one");
  }

  console.log("\n48e. AND THE ADVERTISE FORM DOES NOT LIE ABOUT SENDING");
  {
    /*  The in-app form said "Request sent — we'll reply within two
        days" and wrote the request to localStorage. Nothing was
        sent; Stella never saw it. A venue would have waited two
        days for a reply to a message that existed only in their own
        browser.

        advertise.html does it properly — it POSTs to the ad-request
        edge function and falls back to email — so the app hands
        over that link instead of keeping a second, broken copy of
        the form. */
    const src = fs.readFileSync(APP, "utf8");
    const sheet = (src.match(/function openAdvertise\(\)[\s\S]{0,2200}/) || [""])[0];
    ok(!/Request sent/.test(sheet),
       "nothing claims a request was sent");
    ok(!/ad-biz|ad-email|ad-head/.test(sheet),
       "there is no second copy of the form in the app",
       "the in-app form is back");
    ok(/advertise\.html/.test(sheet),
       "it points at the page that really submits");

    const page = fs.readFileSync(APP.replace(/index\.html$/, "advertise.html"), "utf8");
    ok(/sb\.rpc\("submit_ad_request"/.test(page),
       "and that page saves a copy to the ad desk on the server");
    ok(/mailto/.test(page),
       "with an email fallback if the keys are not set");
  }

  console.log("\n49b. THREE WAYS IN, AND WHAT LANDS IS ALWAYS AUDIO");
  {
    /*  This test used to assert the opposite — that the picker
        REFUSED video. That was an over-correction of mine. Stella
        asked for audio on the radio and I read it as "reject
        anything filmed", which left her unable to put up the thing
        a phone actually produces:

            "upload a video from my camera roll that will only have
             its audio available to listen to for the radio"

        So video is offered, and its sound is taken out before
        anything is uploaded (extractAudio). The rule that matters
        did not change and is checked below: the radio never
        receives a video file. What jsdom cannot do is decode an
        mp4 — it has no AudioContext — so the decoding itself is
        proved against real files in upload.browser.js. */
    const { w } = await boot(true, signedIn({}));
    await wait(200);
    w.__peek("openUpload()"); await wait(140);

    const accept = w.document.querySelector("#up-f").getAttribute("accept") || "";
    ok(/audio\//.test(accept) && /video\//.test(accept),
       "the picker offers audio and video, because a phone films",
       `accept: ${accept.slice(0, 50)}…`);
    ok(/\.m4a/.test(accept),
       "including m4a, which is what an iPhone voice memo is");
    ok(!!w.document.querySelector("#up-rec"),
       "and you can record one here instead of leaving for another app");

    /*  The rule, read from the source: everything picked here goes
        through prepareClip with the radio's rule, whose output is
        sound, and what comes back is what gets published. If that is
        ever bypassed, a .mov reaches the radio as a .mov - or a
        seven-minute song reaches storage whole. */
    /*  Since 26 Dec the sheet uses the jam card's recording box
        (recPicker), which sends EVERY file through prepareClip with
        the place's rule and always:true - Choose the part opens every
        time, as it does for a story - and what the box hands back is
        what is published. */
    const src = fs.readFileSync(APP, "utf8");
    const upload = (src.match(/function openUpload\(\)\{[\s\S]{0,3200}/) || [""])[0];
    const picker = (src.match(/function recPicker\(host,opts\)\{[\s\S]{0,6000}/) || [""])[0];
    ok(/recPicker\(\$\("#up-rp"\),\{key:"radio"/.test(upload)
       && /prepareClip\(file,opts\.key,\{always:true/.test(picker),
       "a file picked here goes through Choose the part, with the radio's rule, every time",
       "without this the radio receives the video itself, or a whole long file");
    ok(/upBlob=st\.file/.test(upload),
       "and what is published is what came out of it");
    const rules = (src.match(/const CLIP_RULES=\{[\s\S]{0,900}?\n\};/) || [""])[0];
    ok(/radio:\s*\{out:"audio"/.test(rules),
       "the radio's rule keeps sound only - a video gives up its picture");
    ok(/card:\s*\{out:"audio", max:60/.test(rules) && /post:\s*\{out:"video", max:60/.test(rules),
       "a jam card takes a minute of sound, a post a minute of video");
    ok(!/(ceiling:\s*)(4[89]|[5-9]\d)e6/.test(rules),
       "and nothing is allowed over what the storage plan accepts (50 MB on the free plan)");
    const nosound = (src.match(/async function prepareClip[\s\S]{0,1400}/) || [""])[0];
    ok(/no sound in that file/i.test(nosound),
       "and a video with no audio lane is refused, with a reason");
  }

  console.log("\n50. PLAYING a real recording opens the file, not a synthesiser");
  {
    const TRACKS = [{ id: "t1", title: "Kitchen Demo 2", key: "A minor", bpm: 104,
                      audio_path: "u1/tracks/abc.mp3", plays: 0 }];
    const { w, api } = await boot(true, signedIn({ myTracks: TRACKS }));
    await wait(260);

    ok(w.__peek("S.me.tracks.length") === 1, "your recordings load from the server");
    ok(w.__peek("S.me.tracks[0].path") === "u1/tracks/abc.mp3",
       "and each one knows where its file is");

    /* play it, and watch what the app reaches for */
    w.__peek('play(S.me.tracks[0], {id:"u1", name:"Stella Saleh"})');
    await wait(200);
    ok(w.__peek("realAudio !== null"), "pressing play opens the actual recording");
    ok(w.__peek("nowPlaying !== null"), "and the player starts");
  }

  console.log("\n50b. A PLAY IS REPORTED, so the chart can fill");
  {
    const TRACKS = [{ id: "t1", title: "Kitchen Demo 2", key: "A minor", bpm: 104,
                      audio_path: "u1/tracks/abc.mp3", plays: 0 }];
    const { w, api } = await boot(true, signedIn({ myTracks: TRACKS }));
    await wait(260);
    w.__peek('play(S.me.tracks[0], {id:"u1", name:"Stella Saleh"})');
    await wait(120);

    /* under thirty seconds is not a play — otherwise the chart is climbed
       by tapping play */
    w.__peek("realPlayedFor = 12; reportPlay()");
    ok(!api._log.some((l) => l.startsWith("logPlay")), "twelve seconds is not a play");

    w.__peek("realPlayedFor = 31; reportPlay()");
    await wait(140);
    ok(api._log.some((l) => l.startsWith("logPlay:t1")), "thirty-one seconds is");

    const n = api._log.filter((l) => l.startsWith("logPlay")).length;
    w.__peek("reportPlay(); reportPlay()");
    await wait(140);
    ok(api._log.filter((l) => l.startsWith("logPlay")).length === n,
       "and one listen is reported once, not once a second");
  }

  /* ----------------------------------------------------------
     51. VIDEO CALLING, removed on request. It opened your own
     camera, drew the others as artwork and reported a made-up
     round-trip time, while contacting nobody.
     ---------------------------------------------------------- */
  console.log("\n51. THE VIDEO CALL is gone, and cannot come back by accident");
  {
    const { w } = await boot(true, signedIn({}));
    await wait(200);
    ok(w.__peek('typeof openCallWith') === "undefined", "there is no call function left");
    ok(!w.document.querySelector("#ch-call"), "no call button in a conversation");
    ok(!w.document.querySelector("#call"), "and no call screen in the page");

    /* the exact string the screen used to print, not the word in the
       comment that records why it was removed */
    const html = fs.readFileSync(APP, "utf8");
    ok(!/Round trip <b>/.test(html), "and the invented round-trip readout is gone with it");
    ok(!/cl-grid|cl-video|startCam/.test(html), "with none of the call screen left behind");
  }

  /* ----------------------------------------------------------
     52. A PLAY COUNTS AT FIFTEEN SECONDS, not thirty.
     ---------------------------------------------------------- */
  console.log("\n52. FIFTEEN SECONDS counts as a play");
  {
    const TRACKS = [{ id: "t1", title: "Kitchen Demo 2", key: "A minor", bpm: 104,
                      audio_path: "u1/tracks/abc.mp3", plays: 0 }];
    const { w, api } = await boot(true, signedIn({ myTracks: TRACKS }));
    await wait(260);
    w.__peek('play(S.me.tracks[0], {id:"u1", name:"Stella Saleh"})');
    await wait(120);

    ok(w.__peek("PLAY_COUNTS_AT") === 15, "the app's threshold is fifteen seconds");

    w.__peek("realPlayedFor = 14; reportPlay()");
    ok(!api._log.some((l) => l.startsWith("logPlay")), "fourteen seconds is not a play");

    w.__peek("realPlayedFor = 15; reportPlay()");
    await wait(140);
    ok(api._log.some((l) => l.startsWith("logPlay:t1")), "fifteen is");
  }

  console.log("\n52a. FIFTEEN SECONDS HEARD IS SENT AS FIFTEEN, NOT 14");
  {
    /*  Ragtime Kid, 28 Dec: 20 seconds of his song, never counted.
        The player starts a moment after play is pressed, so it stood
        at 14.2 seconds when fifteen had been heard - and "14" was
        sent, and the server threw it away. */
    const TRACKS = [{ id: "t1", title: "Christmas Time Is Here", key: "", bpm: 0,
                      audio_path: "u1/tracks/x.mp3", plays: 0 }];
    const { w, api } = await boot(true, signedIn({ myTracks: TRACKS }));
    await wait(260);
    w.__peek('play(S.me.tracks[0], {id:"u1", name:"Ragtime Kid"})');
    await wait(120);
    w.__peek('Object.defineProperty(realAudio,"currentTime",{configurable:true,get:()=>14.2}); realPlayedFor = 15.1; reportPlay()');
    await wait(140);
    const sent = api._log.filter((l) => l.startsWith("logPlay:t1:")).map((l) => Number(l.split(":")[2]));
    ok(sent.length === 1 && sent[0] >= 15, "a fifteen-second listen is reported as at least 15 seconds", JSON.stringify(sent));
    ok(/const dt=t-realLastT/.test(fs.readFileSync(APP, "utf8")), "and the seconds are counted by the song's own clock, not a timer");
  }

  console.log("\n52b. AND ONLY THE DATABASE DECIDES WHAT COUNTS");
  {
    /* Two copies of one rule is how they drift apart, and this rule
       grew a second half: a track SHORTER than fifteen seconds counts
       when you hear all of it. Judging that needs the track's
       duration, which the database has and api.js does not.

       So api.js must hold no threshold at all. It reports what was
       actually heard and lets roll_up_play() decide. A `seconds < 15`
       put back into api.js would look harmless and would quietly
       throw away every short-take play before the server ever saw it
       — exactly the bug Stella reported, back again and invisible.

       The app keeps PLAY_COUNTS_AT, but only to know WHEN to report;
       it also reports on `finished`, whatever the clock reached. */
    const appSrc = fs.readFileSync(APP, "utf8");
    const apiSrc = fs.readFileSync(APP.replace(/index\.html$/, "api.js"), "utf8");
    const sqlDir = APP.replace(/www\/index\.html$/, "backend/");
    const sql = fs.readdirSync(sqlDir).filter(f => /^\d\d_.*\.sql$/.test(f))
                  .map(f => fs.readFileSync(sqlDir + f, "utf8")).join("\n");

    const fromSql = [...sql.matchAll(/new\.seconds < (\d+)/g)].map(m => +m[1]).pop();
    const fromApp = +(appSrc.match(/PLAY_COUNTS_AT\s*=\s*(\d+)/) || [])[1];

    ok(fromSql === 15, `the database counts a play at ${fromSql}s`);

    const apiCut = apiSrc.match(/seconds\s*<\s*(\d+)/);
    ok(!apiCut,
       apiCut ? `api.js is dropping plays under ${apiCut[1]}s before the server sees them`
              : "api.js keeps no threshold of its own — it reports, the server judges");

    ok(fromApp === fromSql, `and the app starts reporting at ${fromApp}s`);

    /* ...and hearing a short one to the end reports it anyway. That
       is the whole point of the change. */
    const reportSrc = (appSrc.match(/function reportPlay\([\s\S]{0,1200}/) || [""])[0];
    ok(/!finished\s*&&\s*realPlayedFor\s*<\s*PLAY_COUNTS_AT/.test(reportSrc),
       "finishing a short track still reports it, below fifteen seconds");
  }

  console.log("\n52c. AND THE DATABASE LETS A SHORT ONE THROUGH");
  {
    /* The server half of the same rule, read from the migration that
       made it. Without the duration clause, 33 is just the old bug
       with a new filename. */
    const sqlDir = APP.replace(/www\/index\.html$/, "backend/");
    const roll = fs.readFileSync(sqlDir + "33_short_tracks_count.sql", "utf8");

    ok(/duration_ms/.test(roll),
       "roll_up_play() looks up how long the track actually is");
    ok(/dur_s\s*<\s*15[\s\S]{0,120}new\.seconds\s*>=\s*dur_s\s*\*\s*0\.9/.test(roll),
       "a track under fifteen seconds counts when nearly all of it was heard");
    ok(/play_dedupe/.test(roll),
       "and one play per person per track per day still holds the chart together");
  }

  console.log("\n49c. THE EDIT FACADE AND THE SERVER AGREE");
  {
    /*  The browser test proves the app calls JammyAPI.feed.edit and
        that the feed shows the result. It cannot prove api.js then
        sends the right RPC, because it replaces api.js with a fake.
        This reads the real source.

        And the rules about what an edit may NOT touch live in the
        migration, so they are checked where they are written. */
    const apiSrc = fs.readFileSync(APP.replace(/index\.html$/, "api.js"), "utf8");
    const sqlDir = APP.replace(/www\/index\.html$/, "backend/");
    const mig = fs.readFileSync(sqlDir + "36_edit_post.sql", "utf8");

    const call = (apiSrc.match(/edit:\s*\(postId[\s\S]{0,420}/) || [""])[0];
    ok(/sb\.rpc\("edit_post"/.test(call),
       "api.js edits through the edit_post function, not a bare table update");
    ["p_id", "p_body", "p_fields", "p_track_id"].forEach((a) =>
      ok(call.includes(a), `and passes ${a}`));

    ok(/create or replace function edit_post/.test(mig),
       "the server has an edit_post to call");
    ok(/owner <> me/.test(mig),
       "which refuses to edit somebody else's post");
    /*  The update statement must not mention any of these. A post
        that can swap its own picture after people have replied is a
        different post wearing the same comments. */
    const upd = (mig.match(/update posts[\s\S]*?where id = p_id;/) || [""])[0];
    ["author_id", "media_path", "band_id", "created_at"].forEach((c) =>
      ok(!upd.includes(c), `and cannot change a post's ${c}`));
  }

  console.log("\n52d. HOW BIG A FILE MAY BE, SAID ONCE");
  {
    /*  The app said 40MB. The bucket was set to 25. So every file
        between the two was accepted by the app, uploaded, and thrown
        out by the server with a storage error instead of a sentence
        anybody could act on — and three minutes of phone video is
        bigger than both. Two numbers for one rule, drifted apart,
        with the smaller one invisible.

        The app's number must never exceed the bucket's. */
    const apiSrc = fs.readFileSync(APP.replace(/index\.html$/, "api.js"), "utf8");
    const sqlDir = APP.replace(/www\/index\.html$/, "backend/");
    const sql = fs.readdirSync(sqlDir).filter((f) => /^\d\d_.*\.sql$/.test(f)).sort()
                  .map((f) => fs.readFileSync(sqlDir + f, "utf8")).join("\n");

    const appMax = +(apiSrc.match(/MAX_UPLOAD\s*=\s*(\d+)\s*\*\s*1024\s*\*\s*1024/) || [])[1];
    /*  Not "the app allows a three minute video" any more: the free
        storage plan refuses anything over 50 MB for the whole project,
        so promising 200 meant a refusal nobody could act on. Long and
        big files are cut to fit by Choose the part before they get
        here (test/trim.browser.js). */
    ok(appMax === 50,
       `the app's limit is the storage plan's real one (${appMax}MB)`);
    const appSrc = fs.readFileSync(APP, "utf8");
    ok(/const CLIP_RULES=/.test(appSrc) && !/ceiling:\s*(5\d|[6-9]\d|\d{3,})e6/.test(appSrc),
       "and everything Choose the part makes is under it");

    /* the last word on jammy-media's size, whichever migration said it */
    const limits = [...sql.matchAll(/file_size_limit\s*=?\s*,?\s*(\d{6,})/g)].map((m) => +m[1]);
    const bucketMax = Math.max(...limits) / 1048576;
    ok(appMax <= bucketMax,
       `and never promises more than the bucket holds (bucket ${bucketMax}MB)`);

    /*  And the bucket for music has to accept music. It listed images
        and video and no audio type at all, so an mp3 was refused by a
        rule nothing in the app could see. */
    const mig = fs.readFileSync(sqlDir + "34_bigger_uploads.sql", "utf8");
    ok(/'audio\/mpeg'/.test(mig), "the media bucket accepts mp3");
    ok(/'audio\/mp4'/.test(mig), "and m4a, which is what a phone records");
  }

  /* ----------------------------------------------------------
     53. THE TOP THREE, and somebody new.
     ---------------------------------------------------------- */
  const BIGCHART = [1,2,3,4,5].map(n => ({
    track_id: "t" + n, title: "Track " + n, key: "Am", bpm: 100,
    audio_path: "u5/t" + n + ".mp3", owner_id: "u" + n,
    artist_name: "Artist " + n, artist_handle: "a" + n, artist_photo: null,
    plays: 20 - n, listeners: 10 - n, last_week_rank: n + 1, rank: n,
    is_new: false, move: 1, mine: false,
  }));

  console.log("\n53. THE TOP THREE are set apart from the rest of the chart");
  {
    const { w } = await boot(true, signedIn({ chart: BIGCHART, listeners: 3 }));
    await wait(240);
    w.__peek('go("radio")'); await wait(220);

    const radio = w.document.querySelector("#radio");
    ok(radio.querySelectorAll(".podrow").length === 3, "three of them, on their own");
    ok(!!radio.querySelector(".podrow.p1"), "first is marked as first");
    ok(/1st/.test(radio.querySelector(".podrow.p1").textContent), "and says so in words");
    ok(/Track 1/.test(radio.querySelector(".podrow.p1").textContent), "with the right track");
    ok(radio.querySelectorAll(".lbrow").length === 2, "and the rest are an ordinary list");
    ok(/4 to 5/.test(radio.textContent), "numbered on from four");
  }

  console.log("\n53b. A SHORT CHART does not pretend to have three");
  {
    const { w } = await boot(true, signedIn({ chart: BIGCHART.slice(0, 2), listeners: 1 }));
    await wait(240);
    w.__peek('go("radio")'); await wait(220);
    const radio = w.document.querySelector("#radio");
    ok(radio.querySelectorAll(".podrow").length === 2, "two tracks make a top two");
    ok(/Top 2 this week/.test(radio.textContent), "and it says top 2, not top 3");
    ok(radio.querySelectorAll(".lbrow").length === 0, "with no empty list under it");
  }

  const RISING = [{
    track_id: "tr9", title: "First Take", key: "C", bpm: 92,
    audio_path: "u9/tracks/first.mp3", duration_ms: 95000, plays: 0,
    artist_id: "u9", artist_name: "Bo Kerrigan", artist_handle: "bo",
    artist_photo: null, artist_city: "Boston", artist_bio: "Just moved here, looking for people.",
    artist_instruments: ["Drums"], artist_genres: ["Indie"],
    shared_genres: ["Indie"], miles: 2.4, uploaded_days_ago: 0,
  }];

  console.log("\n54. DISCOVER A NEW ARTIST shows one up-and-coming track and who made it");
  {
    const { w, api } = await boot(true, signedIn({ chart: BIGCHART, rising: RISING }));
    await wait(260);
    w.__peek('go("radio")'); await wait(240);

    ok(api._log.includes("rpc:rising_track"), "the radio asks for somebody new");
    const card = w.document.querySelector(".newartist");
    ok(!!card, "and shows them");
    const txt = card.textContent;
    ok(/Bo Kerrigan/.test(txt), "with their name");
    ok(/First Take/.test(txt), "the track");
    ok(/Boston/.test(txt), "where they are");
    ok(/Just moved here/.test(txt), "and something about them");
    ok(/Indie/.test(txt), "and what you both play");
    ok(/added today/.test(txt), "and how new it is");
    ok(/Not played yet/.test(w.document.querySelector("#radio").textContent),
       "and says plainly that nobody has played it");
  }

  console.log("\n54b. AND BOTH ITS BUTTONS DO SOMETHING");
  {
    const { w } = await boot(true, signedIn({ chart: BIGCHART, rising: RISING }));
    await wait(260);
    w.__peek('go("radio")'); await wait(240);

    w.document.querySelector("[data-naplay]").click();
    await wait(200);
    ok(w.__peek("nowPlaying") === "t:tr9" && w.__peek("realTrackId") === "tr9",
       "play starts their track");
    ok(w.__peek('document.querySelector("[data-naplay]").dataset.play') === w.__peek("nowPlaying"),
       "and the button knows it, so its icon can flip to pause");

    /*  Since 27 Dec there is no "See X's profile" button: the card
        itself opens the profile (Stella: "no extra button necessary"). */
    ok(!w.document.querySelector("[data-naprofile]"), "there is no separate profile button");
    w.document.querySelector(".newartist .na-who").click();
    await wait(200);
    ok(/Bo Kerrigan/.test(w.document.querySelector("#sheetbody").textContent),
       "and tapping the card opens their profile");
  }

  console.log("\n54c. WITH NOBODY NEW, it shows nothing rather than an empty box");
  {
    const { w } = await boot(true, signedIn({ chart: BIGCHART, rising: [] }));
    await wait(300);
    w.__peek('go("radio")'); await wait(240);
    ok(!w.document.querySelector(".newartist"), "no card at all");
    ok(!/Discover a new artist/.test(w.document.querySelector("#radio").textContent),
       "and no heading for it either");
  }

  /* ----------------------------------------------------------
     55. TAKING A RECORDING DOWN. Stella asked whether a track can
     be removed later. It could not: the API function existed and
     nothing called it, so an upload was permanent.
     ---------------------------------------------------------- */
  const MYTRACKS = [{ id: "t1", title: "Kitchen Demo 2", key: "A minor", bpm: 104,
                      audio_path: "u1/tracks/abc.mp3", plays: 3 }];

  console.log("\n55. YOU CAN TAKE YOUR OWN RECORDING DOWN");
  {
    const { w, api } = await boot(true, signedIn({ myTracks: MYTRACKS }));
    await wait(280);
    w.__peek('go("you")'); await wait(220);

    const btn = w.document.querySelector("[data-rmtrack]");
    ok(!!btn, "there is a way to remove it");

    btn.click(); await wait(160);
    const row = w.document.querySelector(".trow");
    ok(/off your profile and the radio/i.test(row.textContent), "it asks first, in the row");
    ok(/can't be undone/i.test(row.textContent), "and says it cannot be undone");
    ok(!api._log.some((l) => l.startsWith("removeTrack")), "and has not removed anything yet");

    w.document.querySelector("[data-rmtrack-yes]").click(); await wait(260);
    ok(api._log.some((l) => l === "removeTrack:t1"), "confirming removes it for real");
  }

  /* ------------------------------------------------------------
     LEAVING A CONNECTION

     The first person to use Jammy found there was no way out of
     one. Blocking existed, but blocking is for somebody who
     frightens you; most people who want out played together once
     and it didn't work. Forcing them to block a person to do that
     is a bad choice to put in front of anyone.
     ------------------------------------------------------------ */
  /* click a menu row by what it says, not where it sits — the order
     changes as the menu grows and an index silently points elsewhere */
  const menuRow = (w, re) => {
    const rows = [...w.document.querySelectorAll("[data-row]")];
    const hit = rows.find((r) => re.test(r.textContent));
    if (!hit) throw new Error("no menu row matching " + re + " — menu says: " +
      rows.map((r) => r.textContent.trim().split("\n")[0]).join(" | "));
    hit.click();
  };

  const DISC_CONVOS = [
    { conversation_id: "dc1", kind: "dm", band_id: null, other_id: "p1",
      other_name: "Mina Okafor", other_handle: "minabass", other_city: "Jamaica Plain",
      other_photo: null, band_name: null, last_body: "bring the trumpet",
      last_clip_label: null, last_duration_ms: null, last_sender_id: "p1",
      last_at: "2026-11-18T11:00:00Z", unread: 0 },
  ];

  console.log("\n55a2. DISCONNECTING, without having to block anybody");
  {
    const { w, api } = await boot(true, signedIn({ convos: DISC_CONVOS }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);

    const other = w.__peek("LIVECONVOS[0] && LIVECONVOS[0].other_id");
    ok(other === "p1", "there is somebody to disconnect from");

    w.__peek('openProfile("p1")'); await wait(200);

    /* The relationship is the button. Before this, Disconnect was one of
       four identical grey buttons at the bottom of the sheet and the
       first person to use Jammy said it wasn't clear how to remove
       somebody — nothing on screen said they WERE connected. */
    const state = w.document.querySelector("#pf-state");
    ok(!!state, "a connected person's profile says so, as a button");
    if (!state) throw new Error("no #pf-state — the relationship is not a button");
    ok(/Connected/i.test(state.textContent), "and the button names the relationship");

    state.click(); await wait(200);
    const menu = w.document.querySelector("#sheetbody").textContent;
    ok(/Remove connection/i.test(menu), "tapping it is where removing them lives");
    ok(/Message/i.test(menu), "alongside the things you do with a connection");
    ok(/Block/i.test(menu), "and blocking, in the same menu rather than another one");

    menuRow(w, /Remove connection/i); await wait(200);
    const warn = w.document.querySelector("#sheetbody").textContent;
    ok(/Keep the connection/i.test(warn), "and asks before doing it");
    /* "aren't told" could be read as "they will never know", which is
       not true — the connection visibly disappears. The copy says we
       don't notify them, and is clear they may notice. */
    ok(/don't notify/i.test(warn), "saying we don't notify them");
    ok(/notice/i.test(warn), "while being straight that they may notice anyway");
    ok(/disappears for both/i.test(warn),
       "and is honest that the conversation goes too");
    ok(/can't be undone/i.test(warn), "and that it cannot be undone");

    w.document.querySelector("#dc-yes").click(); await wait(400);
    ok(api._log.some(l => l.startsWith("disconnect:")),
       "confirming actually tells the server");
    ok(!(w.__peek("S.connections") || []).includes(other),
       "and they stop being a connection here too");
  }

  console.log("\n55a3. CHANGING YOUR MIND about disconnecting");
  {
    const { w, api } = await boot(true, signedIn({ convos: DISC_CONVOS }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);
    const other = "p1";
    w.__peek('openProfile("p1")'); await wait(200);
    w.document.querySelector("#pf-state").click(); await wait(200);
    menuRow(w, /Remove connection/i); await wait(200);
    w.document.querySelector("#dc-no").click(); await wait(200);
    ok(!api._log.some(l => l.startsWith("disconnect:")),
       "backing out tells the server nothing");
    ok((w.__peek("S.connections") || []).includes(other),
       "and they are still a connection");
  }

  console.log("\n55a4. BLOCKING, from the same place Facebook keeps it");
  {
    const { w, api } = await boot(true, signedIn({ convos: DISC_CONVOS }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);
    w.__peek('openProfile("p1")'); await wait(200);

    /* Blocking and parting ways are different acts, so they are not
       side by side looking identical. Blocking is behind the "..."
       button, the way it is everywhere else. */
    const more = w.document.querySelector("#pf-more");
    ok(!!more, "every profile has a more menu");
    more.click(); await wait(200);
    const m = w.document.querySelector("#sheetbody").textContent;
    ok(/Block/i.test(m), "which is where blocking lives");
    ok(/Report/i.test(m), "and reporting");
    ok(/Remove connection/i.test(m), "and removing them, in the same place");

    menuRow(w, /^\s*Block/i); await wait(200);
    const warn = w.document.querySelector("#sheetbody").textContent;
    ok(/Block/i.test(warn), "blocking asks first");
    ok(/don't notify/i.test(warn), "and says we don't notify them");

    w.document.querySelector("#bl-yes").click(); await wait(400);
    ok(api._log.some((l) => l.startsWith("block:")), "and then actually blocks them");
  }

  console.log("\n55a5. CHANGING YOUR MIND about blocking");
  {
    const { w, api } = await boot(true, signedIn({ convos: DISC_CONVOS }));
    await wait(200);
    w.__peek('openProfile("p1")'); await wait(200);
    w.document.querySelector("#pf-more").click(); await wait(200);
    menuRow(w, /^\s*Block/i); await wait(200);
    w.document.querySelector("#bl-no").click(); await wait(200);
    ok(!api._log.some((l) => l.startsWith("block:")), "backing out blocks nobody");
  }

  /* ------------------------------------------------------------
     THE LIST OF WHO YOU ARE CONNECTED TO

     There wasn't one. Tapping "Connections" on your own profile
     dropped you on Messages — which is a list of CONVERSATIONS,
     not of people. Somebody you connected with and never messaged
     appeared nowhere at all, so there was no way to remove them
     short of finding them again in Discover.
     ------------------------------------------------------------ */
  console.log("\n55a6. YOUR CONNECTIONS, as an actual list");
  {
    const { w, api } = await boot(true, signedIn({ convos: DISC_CONVOS }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);   /* loads connections */
    w.__peek('go("you")'); await wait(300);

    w.document.querySelector('[data-s="conn"]').click(); await wait(300);
    const list = w.document.querySelector("#sheetbody").textContent;
    ok(/Your connections/i.test(list), "the Connections stat opens a list of people");
    ok(/Mina Okafor/.test(list), "with the people you're connected to on it");

    const rows = w.document.querySelectorAll(".cxrow");
    ok(rows.length === 1, "one row per person", "rows: " + rows.length);

    w.document.querySelector(".cxmore").click(); await wait(250);
    const menu = w.document.querySelector("#sheetbody").textContent;
    ok(/Remove connection/i.test(menu), "and each one can be removed from there");
    ok(/Block/i.test(menu), "or blocked");

    menuRow(w, /Remove connection/i); await wait(200);
    w.document.querySelector("#dc-yes").click(); await wait(400);
    ok(api._log.some((l) => l.startsWith("disconnect:")),
       "and removing them from the list really removes them");
  }

  console.log("\n55a7. AND THE SAME OPTIONS ON A MESSAGE ROW");
  {
    const { w, api } = await boot(true, signedIn({ convos: DISC_CONVOS }));
    await wait(200);
    w.__peek('go("chats")'); await wait(300);

    const more = w.document.querySelector(".crmore");
    ok(!!more, "every conversation row has a more button");
    more.click(); await wait(250);
    const menu = w.document.querySelector("#sheetbody").textContent;
    ok(/Remove connection/i.test(menu), "holding the same Remove connection");
    ok(/Block/i.test(menu), "and the same Block");
    ok(/View profile/i.test(menu), "and a way through to their profile");

    menuRow(w, /^\s*Block/i); await wait(250);
    w.document.querySelector("#bl-yes").click(); await wait(400);
    ok(api._log.some((l) => l.startsWith("block:")),
       "and blocking from Messages really blocks");
  }

  /* ------------------------------------------------------------
     THE OTHER END OF A REMOVAL

     She removed a connection and the other person still saw it,
     still had the messages. The server was right — it drops the
     conversation for both — but this app kept its own copy in
     S.threads and went on showing it. Nothing here ever threw
     anything away, and nothing re-asked the server.
     ------------------------------------------------------------ */
  console.log("\n55a8. WHEN SOMEBODY ELSE REMOVES YOU");
  {
    /* hold the fake's options so the test can change what the server
       says mid-flight, the way a real server would after the other
       person removed you */
    const opts = signedIn({ convos: DISC_CONVOS.slice(), messages: [
      { id: "m1", sender_id: "p1", body: "see you Thursday",
        created_at: "2026-11-18T11:00:00Z", clip_path: null },
    ] });
    const { w } = await boot(true, opts);
    await wait(200);
    w.__peek('go("chats")'); await wait(250);
    w.__peek('openChat("p1")'); await wait(350);

    ok((w.__peek("S.connections") || []).includes("p1"), "you start out connected");
    ok((w.__peek("Object.keys(S.threads)") || []).includes("p1"),
       "with their messages on this device");

    /* the other person removes you: the server simply stops listing it */
    opts.convos = [];
    w.__peek("refreshConvos(true)"); await wait(450);

    ok(!(w.__peek("S.connections") || []).includes("p1"),
       "after a refresh they are no longer a connection");
    ok(!(w.__peek("Object.keys(S.threads)") || []).includes("p1"),
       "and their messages are gone from this device too");
    ok(w.__peek("chatId") === null,
       "and you are taken out of the conversation rather than left typing into it");
  }

  console.log("\n55a9. COMING BACK TO A TAB LEFT OPEN");
  {
    const { w, api } = await boot(true, signedIn({ convos: DISC_CONVOS }));
    await wait(200);
    w.__peek('go("chats")'); await wait(300);
    const before = api._log.filter((l) => l === "convoList").length;
    w.__peek('lastConvoCheck = 0');
    w.__peek('document.dispatchEvent(new Event("visibilitychange"))');
    await wait(400);
    const after = api._log.filter((l) => l === "convoList").length;
    ok(after > before, "coming back to the app re-asks who you are connected to",
       `convos calls before ${before}, after ${after}`);
  }

  /* ------------------------------------------------------------
     SOMEBODY ELSE POSTS

     Hasan posted and nothing appeared on hey's phone. Two
     reasons: `posts` was never in Supabase's realtime
     publication (post_likes and post_comments were, from back in
     04, but not the table they hang off), and the feed only ever
     loaded once — the condition guarding it fired while
     LIVEPOSTS was empty, so coming back to Feed did nothing.
     ------------------------------------------------------------ */
  /* ------------------------------------------------------------
     A BLOCK THAT ONLY EXISTED ON ONE PHONE

     S.blocks was written by this phone and never read back from
     anywhere. The feed, Discover and the chat list all hide
     people using it. So an entry left there after the block was
     lifted on the server hid somebody's posts for ever, with
     nothing on screen to say why.
     ------------------------------------------------------------ */
  console.log("\n55a10. THE BLOCKED LIST AGREES WITH THE SERVER");
  {
    /* The server answers properly and names somebody else. A list with
       anything in it is trusted exactly, which is how unblocking on
       another device reaches this one. */
    const { w, api } = await boot(true, signedIn({
      serverBlocks: [{ blocked_id: "p8", created_at: "2026-11-02T10:00:00Z",
                       display_name: "Dana", handle: "dana", city: "Boston" }],
    }));
    await wait(350);
    ok(api._log.includes("blocked"), "the app asks the server who is blocked");

    /* Put this phone in the state the bug leaves it in: a block in local
       storage that the server does not have. boot() takes no starting
       state, so set it directly — otherwise S.blocks is empty and the
       check below passes without testing anything. */
    w.__peek('S.blocks = [{id:"p9",reason:null,note:"",at:"2026-11-01T10:00:00Z"}]');
    await wait(30);
    ok((w.__peek("S.blocks") || []).some((b) => b.id === "p9"),
       "this phone thinks somebody is blocked");

    w.__peek("loadBlocks()"); await wait(400);
    const ids = (w.__peek("S.blocks") || []).map((b) => b.id);
    ok(!ids.includes("p9"),
       "a block the server has dropped is dropped here too",
       "a block lifted elsewhere used to hide that person's posts for ever");
    ok(ids.includes("p8"), "and the one the server does have is kept");
  }

  /* ------------------------------------------------------------
     AN EMPTY ANSWER IS NOT AN ANSWER

     loadBlocks() runs on every tab focus, and it used to treat
     whatever came back as the whole truth. While the old my_blocks()
     returned nothing to everybody, that meant: block somebody, switch
     apps, come back, and the block was silently gone. Stella hit this
     — she blocked a tester and Blocked accounts was empty.

     The two mistakes are not equally bad. Keeping a block that was
     lifted elsewhere leaves a stale row you can clear in one tap.
     Dropping a block that is real puts somebody you blocked back in
     front of you. So an empty reply now means "the server could not
     tell me", and the phone keeps what it has.
     ------------------------------------------------------------ */
  console.log("\n55a10b. AN EMPTY REPLY NEVER UN-BLOCKS ANYBODY");
  {
    const { w } = await boot(true, signedIn({ serverBlocks: [] }));
    await wait(350);
    w.__peek('S.blocks = [{id:"p9",reason:null,note:"",at:"2026-11-01T10:00:00Z",name:"Hasan"}]');
    await wait(30);

    w.__peek("loadBlocks()"); await wait(400);
    ok((w.__peek("S.blocks") || []).some((b) => b.id === "p9"),
       "a block survives a server that says you have blocked nobody",
       "this is the bug that emptied Stella's Blocked accounts screen");

    /* and the screen still draws it, so she can clear it herself */
    w.__peek("openBlocked()"); await wait(200);
    const txt = w.document.querySelector("#sheetbody").textContent;
    ok(/Hasan/.test(txt), "and it is still listed, with an Unblock button");
  }

  /* ------------------------------------------------------------
     UNBLOCKING SAYS WHERE THE PERSON WENT

     Stella blocked Hasan, unblocked him, went looking in Discover,
     could not find him, and reported the app broken. The database
     said otherwise: 0 blocks, and Ragtime Kid still connected to
     Hasan Oro since the 24th. He was in Messages the whole time.

     Discover was right to skip him — it hides anyone you have
     already swiped on, because it is for finding NEW people. Every
     part of this worked, and the person who built the app still
     could not find her friend. "Unblocked Hasan" is a true sentence
     that answers the wrong question.
     ------------------------------------------------------------ */
  console.log("\n55a10c. UNBLOCKING SAYS WHERE THEY WENT");
  {
    /* Still connected afterwards — the real case, since blocking never
       deletes the connection, it only hides the conversation. The
       conversation has to be in the fake, or S.connections comes back
       empty from loadConvos() and this passes for the wrong reason. */
    const { w } = await boot(true, signedIn({
      convos: [{ conversation_id: "ch", kind: "dm", band_id: null, other_id: "hasan-1",
                 other_name: "Hasan Oro", other_handle: "hasanoro", other_city: "Boston",
                 other_photo: null, band_name: null, last_body: "sunday?",
                 last_clip_label: null, last_duration_ms: null, last_sender_id: "p1",
                 last_at: "2026-11-25T11:00:00Z", unread: 0 }],
      serverBlocks: [{ blocked_id: "hasan-1", created_at: "2026-11-24T10:00:00Z",
                       display_name: "Hasan Oro", handle: "hasanoro", city: "Boston" }],
    }));
    await wait(400);
    w.__peek("openBlocked()"); await wait(200);
    ok(/Hasan/.test(w.document.querySelector("#sheetbody").textContent),
       "Hasan is listed as blocked");

    [...w.document.querySelectorAll("#sheetbody .minibtn")]
      .find((b) => /Unblock/i.test(b.textContent)).click();
    await wait(600);

    const t = w.document.querySelector("#toast").textContent;
    ok(/back in Messages/i.test(t),
       "and unblocking points you at Messages, where they actually are",
       "toast said: " + t);
    ok(!/Discover/i.test(t),
       "not at Discover, which will never show somebody you know");
  }

  console.log("\n55a10d. AND SAYS DISCOVER when you are NOT connected");
  {
    const { w } = await boot(true, signedIn({
      convos: [],
      serverBlocks: [{ blocked_id: "zz-stranger", created_at: "2026-11-24T10:00:00Z",
                       display_name: "A Stranger", handle: "stranger", city: "Boston" }],
    }));
    await wait(400);
    w.__peek("openBlocked()"); await wait(200);
    [...w.document.querySelectorAll("#sheetbody .minibtn")]
      .find((b) => /Unblock/i.test(b.textContent)).click();
    await wait(600);

    const t = w.document.querySelector("#toast").textContent;
    ok(/Discover/i.test(t),
       "somebody you were never connected to goes back in the deck",
       "toast said: " + t);
  }

  console.log("\n55a11. AND LEARNS ABOUT ONE MADE ELSEWHERE");
  {
    const { w, api } = await boot(true, signedIn({
      /* my_blocks() returns the name on the row itself — joining
         profiles never worked, because the block hides the profile */
      serverBlocks: [{ blocked_id: "p9", created_at: "2026-11-02T10:00:00Z",
                       display_name: "Hasan", handle: "hasan", city: "Boston" }],
    }));
    await wait(400);
    ok((w.__peek("S.blocks") || []).some((b) => b.id === "p9"),
       "a block made on another device shows up here too");
  }

  /* ------------------------------------------------------------
     BLOCK SOMEBODY, THEN TRY TO UNBLOCK THEM

     The Blocked accounts list skipped any row whose person the app
     could not identify — and blocking is exactly what makes it
     forget them, since they drop out of the deck and the
     conversation list. So the person blocked most recently was the
     least likely to be listed, and with no row there was no
     Unblock button. You could block somebody and then have no way
     to undo it.
     ------------------------------------------------------------ */
  console.log("\n55a12. UNBLOCKING SOMEBODY THE APP HAS FORGOTTEN");
  {
    const { w, api } = await boot(true, signedIn({
      serverBlocks: [{ blocked_id: "zz-unknown", created_at: "2026-11-24T10:00:00Z",
                       display_name: "Hasan Rahimi", handle: "hasan", city: "Boston" }],
    }));
    await wait(400);
    ok((w.__peek("S.blocks") || []).some((b) => b.id === "zz-unknown"),
       "the block is known about");

    w.__peek("openBlocked()"); await wait(250);
    const sheet = w.document.querySelector("#sheetbody");
    ok(/Hasan Rahimi/.test(sheet.textContent),
       "somebody the app no longer knows still appears on the list",
       "their row used to be skipped, so there was nothing to press");

    const btn = [...sheet.querySelectorAll("button")].find((b) => /Unblock/i.test(b.textContent));
    ok(!!btn, "and there is an Unblock button");
    btn.click(); await wait(400);
    ok(api._log.some((l) => l.startsWith("unblock:")), "which actually unblocks them");
    ok(!(w.__peek("S.blocks") || []).some((b) => b.id === "zz-unknown"),
       "and they come off the list");
  }

  console.log("\n55b0. A POST SOMEBODY ELSE MADE");
  {
    const opts = signedIn({ feed: [] });
    const { w, api } = await boot(true, opts);
    await wait(250);
    w.__peek('go("feed")'); await wait(300);

    ok(api._log.includes("watchPosts"),
       "the app listens for posts other people make");

    const first = api._log.filter((l) => l.startsWith("feedPage")).length;

    /* Hasan posts. The server now has it; this phone does not. */
    opts.feed = [{ id: "np1", author_id: "p9", body: "drummer needed Thursday",
      tag: "looking", created_at: new Date().toISOString(), like_count: 0,
      comment_count: 0, author_name: "Hasan", author_handle: "hasan",
      author_city: "Boston", author_photo: null, liked_by_me: false, mine: false }];

    w.__peek("lastFeedCheck = 0");
    api._onNewPost && api._onNewPost({ id: "np1", author_id: "p9" });
    await wait(500);

    ok(api._log.filter((l) => l.startsWith("feedPage")).length > first,
       "and refetches when one arrives");
    ok(/drummer needed Thursday/.test(w.document.querySelector("#feed").textContent),
       "so the post actually shows up");
  }

  console.log("\n55b1. COMING BACK TO THE FEED");
  {
    /* the feed must already have something in it, or the old
       load-once guard ("only if LIVEPOSTS is empty") fires anyway and
       this test passes against the very bug it is here to catch */
    const opts = signedIn({ feed: [{ id: "old1", author_id: "p9",
      body: "bass player here", tag: "looking",
      created_at: "2026-11-20T10:00:00Z", like_count: 0, comment_count: 0,
      author_name: "Hasan", author_handle: "hasan", author_city: "Boston",
      author_photo: null, liked_by_me: false, mine: false }] });
    const { w, api } = await boot(true, opts);
    await wait(250);
    w.__peek('go("feed")'); await wait(300);
    w.__peek('go("you")'); await wait(150);

    const before = api._log.filter((l) => l.startsWith("feedPage")).length;
    w.__peek("lastFeedCheck = 0");
    w.__peek('go("feed")'); await wait(400);
    ok(api._log.filter((l) => l.startsWith("feedPage")).length > before,
       "opening Feed again re-asks the server",
       "it used to load once and never again");
  }

  console.log("\n55b2. COMING BACK TO THE APP");
  {
    const opts = signedIn({ feed: [] });
    const { w, api } = await boot(true, opts);
    await wait(250);
    w.__peek('go("feed")'); await wait(300);
    const before = api._log.filter((l) => l.startsWith("feedPage")).length;
    w.__peek("lastFeedCheck = 0");
    w.__peek('document.dispatchEvent(new Event("visibilitychange"))');
    await wait(400);
    ok(api._log.filter((l) => l.startsWith("feedPage")).length > before,
       "returning to the app checks for posts too");
  }

  console.log("\n55b. CHANGING YOUR MIND leaves it alone");
  {
    const { w, api } = await boot(true, signedIn({ myTracks: MYTRACKS }));
    await wait(280);
    w.__peek('go("you")'); await wait(220);
    w.document.querySelector("[data-rmtrack]").click(); await wait(160);

    const keep = [...w.document.querySelectorAll(".trow button")]
      .find((b) => /keep it/i.test(b.textContent));
    ok(!!keep, "there is a way out of it");
    keep.click(); await wait(200);
    ok(!api._log.some((l) => l.startsWith("removeTrack")), "and nothing is removed");
    ok(/Kitchen Demo 2/.test(w.document.querySelector("#you").textContent),
       "and the recording is still there");
  }

  console.log("\n55c. A REFUSED REMOVAL says why, and keeps the track");
  {
    const { w } = await boot(true, signedIn({
      myTracks: MYTRACKS, removeTrackFails: "that recording isn't yours" }));
    await wait(280);
    w.__peek('go("you")'); await wait(220);
    w.document.querySelector("[data-rmtrack]").click(); await wait(160);
    w.document.querySelector("[data-rmtrack-yes]").click(); await wait(300);
    const t = w.document.querySelector("#toast");
    ok(t && /isn't yours/i.test(t.textContent), "the reason is shown");
    ok(/Kitchen Demo 2/.test(w.document.querySelector("#you").textContent),
       "and the recording stays");
  }

  console.log("\n55d. AND THE PLAY BUTTON ON YOUR PROFILE knows what is playing");
  {
    /* Same bug as the chart had: the button carried "me:"+title while the
       player keys on the track's id, so the icon never changed to pause. */
    const { w } = await boot(true, signedIn({ myTracks: MYTRACKS }));
    await wait(280);
    w.__peek('go("you")'); await wait(220);
    const playBtn = w.document.querySelector(".trow [data-play]");
    w.__peek('play(S.me.tracks[0], S.me)'); await wait(200);
    ok(playBtn.dataset.play === w.__peek("nowPlaying"),
       "the button and the player agree on what is playing");
  }


  /* ------------------------------------------------------------
     THE SWEEP — people this phone cannot name

     Hasan blocked hey; hey could then no longer see Hasan's posts,
     and when she went to UNBLOCK him his row had no name on it,
     because the "read profiles" rule hides anyone blocked either
     way — including from the person who did the blocking.

     That was the third bug of the same shape in a row: the database
     rule was right, and the screen around it could not live with it.
     So every screen that did `const p = A(id); if (!p) return;` was
     swept. Five of them: Messages, Your connections, View profile,
     Report, and the Connect button. Each one silently did NOTHING
     when the person was not cached on this phone — no row, no sheet,
     no request — which reads as a broken app rather than a missing
     name.

     These tests use an id the app has never seen a profile for, the
     way the server leaves it after a block, a ban, a deletion, or a
     reload on a deep link. Every one of them fails if the old
     `if (!p) return;` is put back.
     ------------------------------------------------------------ */
  console.log("\n56. SOMEBODY THIS PHONE CANNOT NAME is still handled");

  /* a connection whose profile the server will not hand over */
  const ghost = (w) => w.__peek(
    'S.connections=["ghost9"];' +
    'S.threads["ghost9"]=[{f:"them",t:"are you around sunday?"}];' +
    'save();renderChats();renderYou();'
  );

  console.log("\n56a. THE MESSAGES LIST keeps the conversation");
  {
    const { w } = await boot(true, signedIn({ convos: [] }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);
    ghost(w); await wait(200);

    ok(w.__peek('A("ghost9")') === null, "the app really has no profile for them");
    const rows = [...w.document.querySelectorAll("#chats .crow")];
    ok(rows.length === 1, "the conversation is still listed", "rows: " + rows.length);
    const txt = rows.map((r) => r.textContent).join(" ");
    ok(/are you around sunday/i.test(txt), "with the last message still readable");
    ok(/Someone on Jammy/.test(txt), "under a plain stand-in name");
    ok(!/undefined/.test(txt), "and no 'undefined' printed at the reader");
  }

  console.log("\n56b. AND THE ROW STILL OPENS THE MENU");
  {
    const { w, api } = await boot(true, signedIn({ convos: [] }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);
    ghost(w); await wait(200);

    const more = w.document.querySelector("#chats .crmore");
    ok(!!more, "the more button is there on a nameless row");
    more.click(); await wait(250);
    const menu = w.document.querySelector("#sheetbody").textContent;
    ok(/Remove connection/i.test(menu), "and offers Remove connection");
    menuRow(w, /Remove connection/i); await wait(200);
    w.document.querySelector("#dc-yes").click(); await wait(400);
    ok(api._log.includes("disconnect:ghost9"),
       "so you can get rid of somebody you cannot even see");
  }

  console.log("\n56c. YOUR CONNECTIONS lists them too");
  {
    const { w } = await boot(true, signedIn({ convos: [] }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);
    ghost(w);
    w.__peek('go("you")'); await wait(300);
    w.document.querySelector('[data-s="conn"]').click(); await wait(300);

    const rows = w.document.querySelectorAll(".cxrow");
    ok(rows.length === 1, "the row is drawn, not skipped", "rows: " + rows.length);
    const txt = w.document.querySelector("#sheetbody").textContent;
    ok(!/undefined/.test(txt), "with nothing broken-looking on it");
    ok(!!w.document.querySelector(".cxmore"), "and it has its own menu button");
  }

  console.log("\n56d. VIEW PROFILE opens instead of doing nothing");
  {
    const { w } = await boot(true, signedIn({ convos: [] }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);
    ghost(w);
    w.__peek('openProfile("ghost9")'); await wait(250);

    ok(w.document.querySelector("#sheet").classList.contains("on"),
       "the sheet opens");
    const txt = w.document.querySelector("#sheetbody").textContent;
    ok(/can't load this person's details/i.test(txt),
       "and says plainly why there is nothing on it");
    ok(!/undefined/.test(txt), "rather than printing 'undefined' at them");
  }

  console.log("\n56e. REPORTING THEM still works");
  {
    const { w, api } = await boot(true, signedIn({ convos: [] }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);
    ghost(w);
    w.__peek('openReport("ghost9")'); await wait(250);

    const sb = w.document.querySelector("#sheetbody");
    ok(/Why are you reporting/i.test(sb.textContent), "the report form opens");
    sb.querySelector("[data-r]").click(); await wait(80);
    w.document.querySelector("#rp-send").click(); await wait(400);
    ok(api._log.some((l) => l.startsWith("report:")),
       "and the report reaches the server — it only ever needed the id");
  }

  /* ------------------------------------------------------------
     THE BUILD STAMP

     Phones cache this file hard. A tester can be looking at a copy
     from days ago while swearing a fixed bug is still there, and
     from the outside there was no way to tell. That cost a full
     round of "is it fixed?" / "no" / "are you sure you refreshed?".
     Now it is on screen and they can read it out.
     ------------------------------------------------------------ */
  /* ------------------------------------------------------------
     POSTING AS A BAND

     Stella's example: Sophia is in The Flamingos and wants to post
     "come to our gig" under the band's name and picture, and so
     should anyone else in the band — but nobody outside it.

     The server enforces that twice (the policy on posts, and a
     check inside add_post(), which is definer and so is NOT
     covered by the policy). These tests are about the app: that
     the picker only appears when there are bands, that choosing
     one sends it, and that choosing nothing sends nothing — the
     last one matters because a database without migration 30 has
     no p_band_id at all, and naming a parameter that does not
     exist fails the whole call.
     ------------------------------------------------------------ */
  console.log("\n55y. POSTING AS ONE OF YOUR BANDS");
  {
    const { w, api } = await boot(true, signedIn({
      bands: [{ id: "b1", name: "The Flamingos", avatar_path: null, city: "Boston" }],
    }));
    await wait(250);
    w.__peek('openComposer();composerForm("note")'); await wait(400);

    const chips = [...w.document.querySelectorAll("[data-as]")];
    ok(chips.length === 2, "you and your one band are offered",
       "chips: " + chips.map((c) => c.textContent.trim()).join(" | "));
    ok(chips[0].classList.contains("on"), "and posting as yourself is the default");

    w.__peek('document.querySelector("#cp-text").value="come to our gig";'
           + 'document.querySelector("#cp-text").dispatchEvent(new Event("input"))');
    await wait(100);
    chips[1].click(); await wait(150);
    ok(chips[1].classList.contains("on"), "choosing the band selects it");

    const card = w.document.querySelector("#cp-preview");
    ok(/Flamingos/.test(card.textContent),
       "and the preview shows the band, not you",
       card.textContent.slice(0, 80));

    w.document.querySelector("#cp-go").click(); await wait(500);
    ok(api._log.some((l) => l === "add_post:b1"),
       "the band is sent with the post",
       "log: " + api._log.filter((l) => l.startsWith("add_post")).join(", "));
  }

  console.log("\n55y2. AND AS YOURSELF, THE BAND IS NOT SENT AT ALL");
  {
    const { w, api } = await boot(true, signedIn({
      bands: [{ id: "b1", name: "The Flamingos", avatar_path: null, city: "Boston" }],
    }));
    await wait(250);
    w.__peek('openComposer();composerForm("note")'); await wait(400);
    w.__peek('document.querySelector("#cp-text").value="just me";'
           + 'document.querySelector("#cp-text").dispatchEvent(new Event("input"))');
    await wait(100);
    w.document.querySelector("#cp-go").click(); await wait(500);
    ok(api._log.some((l) => l === "add_post:"),
       "no band is named when posting as yourself",
       "a database without migration 30 has no p_band_id, and naming it fails the call");
  }

  console.log("\n55y3. NO BANDS, NO PICKER");
  {
    const { w } = await boot(true, signedIn({ bands: [] }));
    await wait(250);
    w.__peek('openComposer();composerForm("note")'); await wait(400);
    ok(!w.document.querySelector("[data-as]"),
       "somebody in no bands is not asked who they are posting as");
  }

  console.log("\n55z. THE VERSION IS ON SCREEN so a tester can read it out");
  {
    const { w } = await boot(true, signedIn({ convos: [] }));
    await wait(250);
    w.__peek('go("you")'); await wait(300);
    const txt = w.document.querySelector("#you").textContent;
    const build = w.__peek("BUILD");
    ok(typeof build === "string" && build.length > 3, "the app knows its build", String(build));
    ok(txt.includes("Version " + build),
       "and prints it at the bottom of Settings",
       "without it, nobody can tell a stale cache from an unfixed bug");
  }

  console.log("\n56f. THE BELL still tells you about their message");
  {
    const { w } = await boot(true, signedIn({ convos: [] }));
    await wait(200);
    w.__peek('go("chats")'); await wait(200);
    ghost(w);
    w.__peek('S.unread["ghost9"]=1;save();');
    const alerts = w.__peek("buildAlerts()");
    const mine = alerts.filter((a) => a.kind === "msg");
    ok(mine.length === 1, "an unread message from a nameless person is still an alert",
       "alerts: " + JSON.stringify(alerts.map((a) => a.kind)));
    ok(/sent you a message/.test(mine[0] && mine[0].title),
       "and it says what happened");
    ok(!/undefined/.test(mine[0] && mine[0].title), "without the word undefined in it");
  }

  console.log("\n56g. AND THE CONNECT BUTTON is not dead");
  {
    const { w, api } = await boot(true, signedIn({ convos: [] }));
    await wait(250);
    await w.__peek('connect("ghost7")'); await wait(400);
    ok(api._log.includes("swipe:yes:ghost7"),
       "pressing Connect on a card we have no profile for still asks them");
  }

  console.log("\n41. GOOGLE SIGN-IN is Jammy's own button, and cannot fail in silence");
  {
    /*  Jammy used to load Google's script and let Google draw this
        button. It bought a route needing no client secret and cost
        far more: Google decided how it looked, and when exactly one
        Google account was signed in it quietly became "Continue as
        <name>" with a photo, auto-picking that account. Stella spent
        an afternoon signed in as a test persona without being asked,
        and could not see the ad desk because of it.

        Now it is an ordinary button that leaves for Google and comes
        back. The thing to guard is the failure: Supabase returns you
        to the Site URL with NO error when the setup is wrong, so you
        simply arrive back where you started. That silence is the loop
        that cost a month. */
    const { w, errors } = await boot(true,
      { providers:{ google:true, apple:false, email:true, phone:true } });
    click(w, "#ob-next"); await wait(30);

    const btn = w.document.querySelector('[data-m="google"]');
    ok(!!btn, "the Google button is Jammy's own element, not Google's iframe",
       "no [data-m=google] button on the sign-in screen");

    const src = fs.readFileSync(APP, "utf8");
    ok(!/accounts\.google\.com\/gsi\/client/.test(src),
       "and Google's own script is no longer loaded at all",
       "the rendered-button script is back, and with it Google's styling "+
       "and its silent account auto-pick");

    /*  Leaving must be written down, or the return cannot be judged. */
    const trip = w.__peek("googleLeaving");
    const ret  = w.__peek("googleReturned");
    ok(typeof trip === "function" && typeof ret === "function",
       "leaving for Google is recorded, and the return is checked");

    trip();
    let stamped = null;
    try { stamped = w.sessionStorage.getItem("jammy:gtrip") } catch(e) {}
    ok(!!stamped, "pressing it records the trip",
       "without this, a silent return is indistinguishable from a normal load");

    /*  Back with no session and no error: the person must be told.
        __NOSESSION makes the fake answer the way Supabase does when
        nobody was signed in. */
    w.__NOSESSION = true;
    await ret(); await wait(120);
    const sheet = w.document.querySelector("#sheet");
    ok(sheet && sheet.classList.contains("on"),
       "and coming back with nothing to show says so out loud",
       "a silent return drops you at Get started with no explanation - "+
       "this is the loop that cost a month");
    ok(/email instead/i.test(sheet ? sheet.textContent : ""),
       "offering the route that works");

    ok(errors.length === 0, "and none of it throws", errors.join(" | "));
  }

  console.log("\n42. RECORDINGS actually leave the device");
  {
    /*  Two bugs lived here for the whole life of the project, and both
        were invisible because nothing errored.

        One: the "Add a recording or clip" form had a file picker whose
        value was never read. The title and key went into localStorage
        and the audio was dropped on the floor. The person left
        believing their rehearsal was uploaded.

        Two: band_media and its reader have existed since the first
        schema, and the app never called either. So even the row went
        nowhere but one browser - invisible to the rest of the band,
        gone with the site data.

        Together they are why pressing play on a clip did nothing:
        there was never a file to play. A rendering test cannot catch
        either, because the broken version renders perfectly. Both are
        enforced on the source. */
    const src = fs.readFileSync(APP, "utf8");

    const handler = (src.match(/\$\("#am-go"\)\.onclick[\s\S]{0,2600}/) || [""])[0];
    ok(/am-file/.test(handler),
       "the chosen file is read when the recording is saved",
       "the add-media handler never looks at #am-file, so the file is discarded");
    ok(/addBandMedia|bands\.addMedia/.test(handler),
       "and it is uploaded rather than kept on this device");

    ok(/bandMediaSrv\(|bands\.media\(/.test(src),
       "the band's recordings are loaded from the server",
       "band_media has a reader that nothing calls: recordings stay on one device");

    /*  And the play triangle must not promise something that is not
        there. A clip with no file gets no triangle. */
    /*  Anchored on the clip card specifically. The first version of
        this matched the nearest card.innerHTML in the file, which was
        the ad desk's, and failed on correct code - a test wrong about
        what it was even looking at. */
    const card = (src.match(/el\("button","clipcard"\)[\s\S]{0,520}/) || [""])[0];
    ok(/c\.path\?/.test(card),
       "a clip with no file shows no play triangle",
       "the card draws a triangle unconditionally, which is what made "+
       "pressing it feel broken");
  }

  console.log("\n43. JAM CARDS read what musicians actually type");
  {
    /*  The card prints the key, the length and the people exactly as
        somebody typed them into a phone, so the parsers get the
        spellings people really use. And the rail is built from two
        shapes of row that disagree about what photo_path means. */
    const { w } = await boot(true, {});
    const P = (x) => w.__peek(x);
    const key = (t) => JSON.stringify(P(`cardKeyParts(${JSON.stringify(t)})`));
    ok(key("Bb minor") === '[{"t":"B"},{"acc":"flat"},{"t":"min","u":1}]', "Bb minor is B, flat, minor", key("Bb minor"));
    ok(key("B\u266d min") === key("Bb minor"), "and B\u266d min is the same key");
    ok(key("F# m") === '[{"t":"F"},{"acc":"sharp"},{"t":"min","u":1}]', "F# m is F sharp minor", key("F# m"));
    ok(key("C major") === '[{"t":"C"},{"t":"maj","u":1}]', "C major is C major", key("C major"));
    ok(key("D dorian") === '[{"t":"D"},{"t":"dorian","u":1}]', "a mode keeps its whole name", key("D dorian"));
    ok(key("B blues") === '[{"t":"B"},{"t":"blues","u":1}]', "and the b of blues is not a flat", key("B blues"));
    ok(P(`cardKeyParts("")`) === null, "no key, nothing on the card");

    const len = (t) => P(`cardParseLen(${JSON.stringify(t)})`);
    ok(len("4:32") === 272 && len("1:12:00") === 4320, "lengths typed as clock times", `${len("4:32")} ${len("1:12:00")}`);
    ok(len("90") === 5400 && len("90m") === 5400 && len("1h 20m") === 4800 && len("2h") === 7200,
       "and as minutes or hours", `${len("90")} ${len("90m")} ${len("1h 20m")} ${len("2h")}`);
    ok(len("a while") === null, "and nonsense is ignored rather than guessed at");

    const stats = (c) => P(`cardStats(${JSON.stringify(c)}, ${JSON.stringify(c.people||[])}).map(s=>s.label).join()`);
    ok(stats({ lengthS: 60, key: "C", bpm: 90 }) === "Length,Key,Tempo", "a full card shows length, key and tempo");
    ok(stats({ people: ["a", "b"] }) === "Players", "a bare card with two people shows how many played");
    ok(stats({ people: ["a"] }) === "", "and one person on their own is not a statistic");

    /*  jam_cards_recent puts the author's face in photo_path and the
        card's picture in card_photo; a row read straight from the
        table has only photo_path, and it is the card's. */
    P(`S.me.id="me1"`);
    const rail = P(`JSON.stringify(rowToCard({id:"x",author:"o1",display_name:"Mina",handle:"mina",photo_path:"o1/face.jpg",card_photo:"o1/cards/p.jpg",tint:"orange",created_at:"2026-12-20T00:00:00Z"}))`);
    const mine = P(`JSON.stringify(rowToCard({id:"y",author:"me1",photo_path:"me1/cards/p.jpg",tint:"plum",created_at:"2026-12-20T00:00:00Z"}))`);
    const r = JSON.parse(rail), m = JSON.parse(mine);
    ok(/o1\/cards\/p\.jpg/.test(r.photoUrl || "") && r.avatarPath === "o1/face.jpg" && r.color === "orange",
       "a rail row: the card's picture is card_photo, the face is photo_path", rail);
    ok(/me1\/cards\/p\.jpg/.test(m.photoUrl || "") && m.own && m.color === "berry",
       "a row of your own: photo_path is the card's picture, and an old colour becomes berry", mine);

    /*  The rail: yours first, then anyone with something new. */
    P(`CARDS=[{id:"a",author:"o1",own:false,createdAt:"2026-12-26T10:00:00Z"},
              {id:"b",author:"o2",own:false,createdAt:"2026-12-26T12:00:00Z"},
              {id:"c",author:"me1",own:true,createdAt:"2026-12-20T10:00:00Z"}]; S.seenCards={b:1}`);
    const order = P(`cardGroups().map(g=>g[0].author).join()`);
    ok(order === "me1,o1,o2", "yours leads, then unseen, then seen - whatever is newest", order);

    const src = fs.readFileSync(APP, "utf8");
    ok(!/data-play[^>]*cv-|cv-play/.test(src), "the story has no play button: its sound starts by itself");
    ok(/fonts\.googleapis\.com[^"]*JetBrains\+Mono/.test(src), "and the page loads JetBrains Mono, which the card's small labels are set in",
       "without it every label on every card silently falls back to the phone's monospace");

    /*  Move & zoom: whatever the numbers, the photo covers the card.
        A frame that would leave a gap is pulled back, not obeyed. */
    const rect = (w, h, f) => JSON.parse(P(`JSON.stringify(cardPhotoRect({width:${w},height:${h}},${JSON.stringify(f)}))`));
    const covers = (r) => r.x <= 0.01 && r.y <= 0.01 && r.x + r.w >= 1079.99 && r.y + r.h >= 1919.99;
    ok(covers(rect(4032, 3024, { z: 1, x: 0.5, y: 0.5 })) && covers(rect(3024, 4032, { z: 1, x: 0, y: 0 })),
       "a landscape or a portrait photo covers the card, even pushed to a corner");
    ok(covers(rect(3024, 4032, { z: 0.2, x: 5, y: -3 })), "and nonsense numbers are pulled back until it does");
    const far = rect(3024, 4032, { z: 9, x: 0.5, y: 0.5 });
    ok(Math.abs(far.z - 4) < 1e-9, "zoom stops at 4x");
    const story = JSON.parse(P(`JSON.stringify(cardDefaultFrame({width:1080,height:1920}))`));
    ok(story.z === 1 && story.x === 0.5 && story.y === 0.5,
       "a story-shaped photo - a posted, framed one - is drawn exactly as it is", JSON.stringify(story));
    const land = JSON.parse(P(`JSON.stringify(cardDefaultFrame({width:4032,height:3024}))`));
    ok(land.y === 0.4 && land.z > 1, "any other photo starts lifted, so a face is not where the colour begins", JSON.stringify(land));
    ok(/cardBakePhoto\(CM\.photoImg,CM\.frame\)/.test(src),
       "and what is posted is the photo with the framing baked in");
  }

  console.log("\n44a. NO TWO DB METHODS SHARE A NAME");
  {
    /*  In an object literal the LAST of two same-named methods wins,
        silently. On 27 Dec a new DB.myPosts (every post of yours,
        from the table) was shadowed by an old unused one calling a
        server function from before band posts and locations, and the
        You page quietly showed nothing. */
    const src = fs.readFileSync(APP, "utf8");
    const i = src.indexOf("const DB = {");
    const body = src.slice(i, src.indexOf("\n};", i));
    const keys = [...body.matchAll(/^  ([A-Za-z_$][\w$]*)\s*\(/gm)].map(m => m[1]);
    const dup = keys.filter((k, j) => keys.indexOf(k) !== j);
    ok(keys.length > 50 && dup.length === 0, "every DB method name is used once", "duplicates: " + dup.join(", "));
  }

  console.log("\n44. THE STYLESHEET HOLDS TOGETHER");
  {
    /*  One stray closing brace - the leftover tail of a rule that was
        deleted - silently threw away the rule after it, and the sign-in
        buttons went out as bare text. Nothing errors when CSS breaks;
        the browser just skips what it cannot read. So: braces balance,
        and the rules the first screen depends on are really there. */
    const src = fs.readFileSync(APP, "utf8");
    const css = src.slice(src.indexOf("<style>") + 7, src.indexOf("</style>")).replace(/\/\*[\s\S]*?\*\//g, "");
    const open = (css.match(/\{/g) || []).length, close = (css.match(/\}/g) || []).length;
    ok(open === close, "every { in the stylesheet has its }", `${open} open, ${close} close`);
    let depth = 0, worst = 0, at = -1;
    for (let i = 0; i < css.length; i++) { if (css[i] === "{") depth++; else if (css[i] === "}") { depth--; if (depth < worst) { worst = depth; at = i } } }
    ok(worst >= 0, "and none closes before it was opened",
       at >= 0 ? "near: " + css.slice(Math.max(0, at - 80), at + 1).replace(/\s+/g, " ") : "");
    for (const sel of [".authbtn", ".btn", ".post", ".sheetbody", "nav button"])
      ok(new RegExp("(^|\\})\\s*" + sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\{", "m").test(css),
         `the ${sel} rule is in the stylesheet`);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
