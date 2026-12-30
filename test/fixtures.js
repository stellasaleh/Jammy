/* CLICK EVERYTHING.
   Opens the real app in a real browser, signed in, with a fake server
   underneath, and clicks every primary control — checking that something
   actually happens. A button that renders and does nothing passes every
   unit test ever written about the function behind it. Two have now
   shipped that way. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");

const ROOT = "/home/claude/jammy/app";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png",
                ".webmanifest": "application/manifest+json" };

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  ✓ " + m)) : (fail++, console.log("  ✗ " + m)); };

const FAKE_API = `
/* stands in for api.js so the real app talks to a server we control */
const rows = {
  profile: {id:"u1",handle:"stella",display_name:"Stella Saleh",city:"Boston",
            instruments:["Trumpet"],genres:["Jazz"],looking_for:"Form a band",
            rehearsal_days:["Wed"],location:"POINT(-71 42)",bio:""},
  people: [{id:"p1",display_name:"Mina Okafor",handle:"minabass",city:"Boston",
            instruments:["Bass"],genres:["Jazz"],looking_for:"A band",bio:"",
            photo_path:null,miles:2.4,shared_genres:["Jazz"],they_need_me:["Trumpet"],
            is_remote:false,fit:82}],
  bands: [{id:"band1",name:"The Flaming Weirdos",city:"Boston",genres:["Jazz"],
           about:"",avatar_path:null,my_role:"Horns",i_am_admin:true,member_count:1,
           next_kind:null,next_at:null,next_place:null}],
  roster: [{user_id:"u1",display_name:"Stella Saleh",handle:"stella",photo_path:null,
            instruments:["Trumpet"],role_label:"Horns",is_admin:true,on_jammy:true}],
  schedule: [],
  convos: [], requests: [], messages: [], freeNearby: [], staff: false, adQueue: [], jams: [], places: [], invites: []
};
window.__calls = [];
const okr = (d) => Promise.resolve({ data: d, error: null });
window.JammyAPI = {
  sb: { rpc: (n,a) => { window.__calls.push("rpc:"+n); return okr([]); },
        functions: { invoke: () => okr(null) } },
  auth: { /*  Signed in, unless a test says otherwise BEFORE the page
              loads. window.__NOSESSION exists for the one thing a
              test cannot otherwise arrange: being signed out across
              a RELOAD. Anything patched after load is gone the
              moment the page comes back, which is exactly the
              moment the sign-up loop had to be reproduced in. */
          session: () => okr({ session: window.__NOSESSION ? null : { access_token: "x" } }),
          signOut: () => okr({}),
          /*  Keep the callbacks, so a test can make a session arrive
              LATE — which is what happens coming back from Google,
              and is the whole bug: Supabase reads the session out of
              the URL asynchronously, so the app's one look at startup
              finds nothing and Get started is all you ever see.

              Recording them means a test fires the APP's listener,
              not one it registered itself. A test that supplies the
              behaviour it is checking passes with the bug put back,
              which is exactly what this one did first time. */
          onChange: (cb) => { (window.__authCbs = window.__authCbs || []).push(cb);
                              return { data: { subscription: { unsubscribe(){} } } } },
          sendEmailCode: () => okr({}), verifyEmail: () => okr({}),
          /*  The real api.js normalises the folder form of the
              address so Google and the emailed link always ask to
              come back to one string. The fake has to carry it
              too: the failure sheet reads it to tell somebody the
              exact address to allowlist, and a fake that is missing
              a function the app calls hides a crash. */
          /*  The secret-free Google route. The app calls this with the
              token Google signs in the page. */
          googleIdToken: async (t) => { window.__calls.push("googleIdToken:"+String(t).slice(0,6)); return { data:{}, error:null } },
          oauthReturn: () => { let q = location.pathname;
            if (q.endsWith("/")) q += "index.html";
            return location.origin + q; } },
  profile: { mine: () => okr(rows.profile), setLocation: () => { window.__calls.push("setLocation"); return okr({}); },
             update: (p) => { window.__calls.push("profile.update"); return okr(p); },
             create: (f) => okr(rows.profile), get: () => okr(null) },
  discover: { find: () => { window.__calls.push("discover"); return okr(rows.people); },
              swipe: (id,d) => { window.__calls.push("swipe:"+d); return okr([{matched:false}]); },
              connections: () => okr([]),
              requests: () => { window.__calls.push("requests"); return okr(rows.requests); },
              requestCount: () => okr(0) },
  chat: { list: () => okr(rows.convos), dmWith: () => okr("c1"),
          bandConversation: () => okr("cb1"), people: () => okr([]),
          conversations: () => okr([]), messages: () => okr(rows.messages),
          send: (c,b) => { window.__calls.push("send"); return okr({id:"m1"}); },
          subscribe: () => ({}), unsubscribe: () => {}, markRead: () => okr({}) },
  bands: { mine: () => { window.__calls.push("bands.mine"); return okr(rows.bands); },
           roster: () => okr(rows.roster), schedule: () => okr(rows.schedule),
           create: (f) => { window.__calls.push("bands.create:"+f.name); return okr("band2"); },
           join: () => { window.__calls.push("bands.join"); return okr(true); },
           leave: () => { window.__calls.push("bands.leave"); return okr(true); },
           addEvent: (b,e) => { window.__calls.push("bands.addEvent:"+e.kind); return okr("ev1"); },
           cancelEvent: () => okr(true), schedule_mine: () => okr([]),
           saveSetlist: () => okr([{ song_count: 0, saved_at: null }]), recentSetlists: () => okr([]),
           gigsNearMe: () => okr([]), media: () => okr([]),
           /*  band_media took inserts since the first schema and
               nothing ever sent one; the upload form discarded the
               file. Both are wired now, so the fake has to know. */
           addMedia: (id,blob,meta) => { window.__calls.push("bands.addMedia");
             return okr({ id:"bm-srv", band_id:id, media:(meta&&meta.media)||"clip",
               title:(meta&&meta.title)||"Untitled", storage_path:"p/x.mp4",
               visibility:(meta&&meta.visibility)||"members" }) },
           removeMedia: (id) => { window.__calls.push("bands.removeMedia"); return okr(null) },
           requests: () => okr([]),
           /*  Band invitations: a band is only exclusive if somebody
               already in it has to ask you. */
           invite: (b,who) => { window.__calls.push("bands.invite:"+who); return okr(true); },
           invites: () => okr(rows.invites||[]),
           inviteCount: () => okr((rows.invites||[]).length),
           answerInvite: (inv,yes) => { window.__calls.push("bands.answerInvite:"+inv+":"+yes); return okr(true); },
           withdrawInvite: (inv) => { window.__calls.push("bands.withdrawInvite:"+inv); return okr(true); } },
  feed: { posts: () => okr([]), comments: () => okr([]), comment: () => okr({}),
          mediaUrl: (p) => p ? "/_m/" + p : null,
          deleteComment: () => okr({}), subscribeComments: () => ({}), unsubscribe: () => {},
          like: () => okr({}), likers: () => okr([]), post: () => okr({}) },
  clips: { send: () => okr({}), url: () => okr("") },
  radio: { chart: () => okr([]), logPlay: () => okr({}), mine: () => okr([]) },
  /*  The privacy policy promises both of these in as many words, and
      the fake had neither — so "Download my data" and "Delete my
      account" threw against every suite that uses this file. The real
      server has them (20_account.sql); only the stand-in was missing,
      which looks exactly like a broken button. */
  /*  Free to jam — the strip at the top of the feed. */
  free: {
    set: (until) => { window.__calls.push("free.set:"+until); return okr(until); },
    nearby: () => okr(rows.freeNearby||[]),
  },
  /*  Jam cards - the only thing in the rail above the feed. */
  cards: {
    recent: () => okr(rows.cards||[]),
    mine: () => okr((rows.cards||[]).filter(c => c.author === "me")),
    create: (photo, audio, meta) => { window.__calls.push("cards.create:"+JSON.stringify(meta||{}));
      const row = { id:"card-new", author:"me", photo_path: photo ? "me/cards/p.jpg" : null,
        audio_path: audio ? "me/cards/a.m4a" : null, tint:(meta&&meta.tint)||"berry",
        title:(meta&&meta.title)||"Untitled jam", song_key:meta&&meta.key, bpm:meta&&meta.bpm,
        length_s:meta&&meta.lengthS, people:(meta&&meta.people)||[], place:meta&&meta.place,
        played_on:meta&&meta.playedOn, visibility:(meta&&meta.visibility)||"public",
        wave:meta&&meta.wave, created_at:new Date().toISOString() };
      rows.cards = [row].concat(rows.cards||[]); return okr(row); },
    remove: (id) => { window.__calls.push("cards.remove:"+id);
      rows.cards = (rows.cards||[]).filter(c => c.id !== id); return okr(null); },
  },
  /*  The ad desk. amStaff answers false by default — a musician is
      not a moderator, and the row must not appear for one. */
  /*  Where the jam is. No Google Maps key anywhere in Jammy —
      directions are a link to whatever maps app the phone has, the
      map is OpenStreetMap tiles, and the geocoder is Nominatim. */
  map: { nearby: () => okr(rows.jams||[]),
         search: (q) => okr(rows.places||[]) },
  ads: {
    amStaff: () => okr(!!rows.staff),
    queue: () => okr(rows.adQueue||[]),
    waiting: () => okr((rows.adQueue||[]).filter(a=>a.status==="pending").length),
    markPaid: (req,cents,ref) => { window.__calls.push("ads.markPaid:"+req+":"+cents); return okr(new Date().toISOString()); },
    unmarkPaid: (req) => okr(null),
    approve: (req,weeks,unpaid) => { window.__calls.push("ads.approve:"+req+":"+weeks+":"+unpaid); return okr("ad1"); },
    decline: (req,reason) => { window.__calls.push("ads.decline:"+req); return okr(null); },
    end: (req) => { window.__calls.push("ads.end:"+req); return okr(null); },
    submit: (f) => okr("req1"),
  },
  account: {
    export: () => okr({ profile:{}, posts:[], messages:[], tracks:[] }),
    remove: (confirm) => { window.__calls.push("account.remove:"+confirm); return okr(true); },
  },
  safety: { blocked: () => okr([]), block: (id) => { window.__calls.push("block"); return okr({}); },
            unblock: () => okr({}), report: () => { window.__calls.push("report"); return okr({}); } },
};
`;

/* only this needs to run before the page does */
const PRIME = `try { localStorage.setItem("jammy:v1", JSON.stringify({ onboarded: true, firstRun: false })); } catch (e) {}`;

(async () => {
  const srv = http.createServer((req, res) => {
    const u = req.url.split("?")[0];
    if (u === "/api.js") {               // serve the fake in place of the real one
      res.writeHead(200, { "Content-Type": "text/javascript" });
      res.end(FAKE_API);
      return;
    }
    const f = path.join(ROOT, u === "/" ? "index.html" : u);
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "text/plain" });
      res.end(d);
    });
  });
  await new Promise((r) => srv.listen(8111, r));

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
  await ctx.addInitScript(PRIME);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => { if (!/TUNNEL|fonts\.g/.test(e.message)) errors.push(e.message); });
  page.on("console", (m) => { if (m.type() === "error" && !/TUNNEL|fonts\.g/.test(m.text())) errors.push(m.text()); });

  await page.goto("http://localhost:8111/index.html");
  await page.waitForTimeout(1200);

  const calls = () => page.evaluate(() => window.__calls.slice());
  const clear = () => page.evaluate(() => { window.__calls.length = 0; });
  /* A control that cannot be clicked is the failure we are hunting, so it
     must read as one line of output, not an exception that ends the walk. */
  const clickIt = async (sel, what) => {
    try {
      await page.click(sel, { timeout: 2500 });
      return true;
    } catch (e) {
      fail++;
      const why = /intercepts pointer events/.test(e.message)
        ? (e.message.match(/<[^>]*>/) || ["something"])[0] + " is on top of it"
        : "could not be clicked";
      console.log(`  ✗ ${what} — ${why}`);
      return false;
    }
  };

  const visible = (sel) => page.evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
  }, sel);

  console.log("\n-- the app opens --");
  ok(errors.length === 0, "no errors on load" + (errors.length ? " — " + errors[0] : ""));
  ok(await page.evaluate(() => window.JAMMY_LIVE === true), "running in live mode");
  ok((await calls()).includes("discover"), "it asks the server for people");

  console.log("\n-- the profile is the person's own, not a demo --");
  /* read what is drawn, not the app's own source */
  const shown = await page.evaluate(() => {
    let t = "";
    document.querySelectorAll("body *").forEach((e) => {
      if (e.tagName === "SCRIPT" || e.tagName === "STYLE") return;
      if (e.children.length === 0) t += " " + (e.textContent || "");
    });
    return t;
  });
  ok(!/Kitchen Demo/.test(shown), "no invented recording on the profile");
  ok(!/412/.test(shown), "no invented play count");
  ok((await page.evaluate(() => (window.S && S.me && S.me.tracks || []).length)) === 0,
     "a new account starts with no recordings at all");

  console.log("\n-- every tab opens --");
  for (const [tab, marker] of [["disc", "#deck"], ["feed", "#feed"], ["chats", "#chats"], ["radio", "#radio"], ["you", "#you"]]) {
    await page.evaluate((t) => go(t), tab).catch(() => {});
    await page.waitForTimeout(250);
    ok(await visible(marker), `${tab} opens`);
  }

  console.log("\n-- bands --");
  await page.evaluate(() => { go("you"); }); await page.waitForTimeout(300);
  await page.evaluate(() => openBandList()); await page.waitForTimeout(400);
  ok(await visible("#bandlist"), "the band list opens");

  clear();
  ok(!!(await page.$("#bl-add")), "there is an Add band button in the header");
  if (await clickIt("#bl-add", "the Add band button can be pressed")) {
    pass++; console.log("  ✓ the Add band button can be pressed");
    await page.waitForTimeout(400);
    ok(await visible("#sheet"), "it opens the Add band sheet");
    ok(!!(await page.$("#nb-name")), "with a name field");
  }

  if (await page.$("#nb-name")) {
    await page.fill("#nb-name", "The Buttheads");
    await page.fill("#nb-city", "Allston");
    clear();
    if (await clickIt("#nb-go", "the Add band button inside the sheet can be pressed")) {
      pass++; console.log("  ✓ the Add band button inside the sheet can be pressed");
      await page.waitForTimeout(600);
      ok((await calls()).some((x) => x.startsWith("bands.create")), "and it creates the band");
    }
  }

  console.log("\n-- discover --");
  await page.evaluate(() => go("disc")); await page.waitForTimeout(400);
  ok((await page.$$(".dcard")).length > 0, "there are cards to swipe");
  clear();
  if (await clickIt("#d-yes", "the yes button can be pressed")) {
    pass++; console.log("  ✓ the yes button can be pressed");
    await page.waitForTimeout(500);
    ok((await calls()).some((x) => x.startsWith("swipe:")), "and it records a swipe");
  }

  console.log("\n-- anything that renders but does nothing --");
  /* Click it and watch. A button wired by a shared handler has no onclick of
     its own, so the only honest test is whether pressing it changes anything. */
  const dead = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const label = (b) => (b.textContent || "").trim().slice(0, 28) || b.className || "button";
    const out = [];
    const seen = new Set();
    for (let i = 0; i < 40; i++) {
      const b = [...document.querySelectorAll("button:not([disabled])")].find((x) => {
        const r = x.getBoundingClientRect();
        return r.width > 4 && r.height > 4 && getComputedStyle(x).visibility !== "hidden" &&
               !seen.has(x) && !/sign out|delete|block|report|leave/i.test(label(x));
      });
      if (!b) break;
      seen.add(b);
      let changed = false;
      const obs = new MutationObserver(() => { changed = true; });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      const before = window.__calls.length;
      try { b.click(); } catch (e) { changed = true; }
      await sleep(90);
      obs.disconnect();
      if (!changed && window.__calls.length === before) out.push(label(b));
    }
    return out;
  });
  ok(dead.length === 0, dead.length ? `pressing these changed nothing: ${dead.join(" | ")}` : "every button does something when pressed");


  console.log("\n-- a wider walk: open every screen and press what is on it --");
  /* Each entry: a name, how to get there, and what should be visible when
     you arrive. Then every button on that screen gets pressed. */
  const screens = [
    ["your profile",        () => go("you"),                      "#you"],
    ["edit profile",        () => editProfile && editProfile(),    "#sheet"],
    ["the composer",        () => openComposer(),                  "#sheet"],
    ["filters",             () => { go("disc"); openFilters(); },  "#sheet"],
    ["a person's profile",  () => openProfile("p1"),               "#sheet"],
    ["the band list",       () => openBandList(),                  "#bandlist"],
    ["a band page",         () => openBand("band1"),               "#bandview"],
    ["add a date",          () => openAddEvent("band1"),           "#sheet"],
    ["settings",            () => openSettings && openSettings(),  "#sheet"],
    ["notifications",       () => openAlerts && openAlerts(),      "#sheet"],
  ];

  for (const [name, open, marker] of screens) {
    await page.evaluate(() => {
      ["#sheet", "#chat", "#call", "#bandview", "#bandlist"].forEach((s) => {
        const e = document.querySelector(s); if (e) e.classList.remove("on");
      });
    });
    let threw = null;
    try { await page.evaluate(open); } catch (e) { threw = e.message; }
    await page.waitForTimeout(350);
    if (threw && /is not (a function|defined)/.test(threw)) continue;   // screen not in this build
    ok(!threw, `${name} opens without throwing` + (threw ? " — " + threw.slice(0, 70) : ""));
    ok(await visible(marker), `${name} is actually on screen`);

    const dud = await page.evaluate(async (sel) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const root = document.querySelector(sel);
      if (!root) return [];
      const label = (b) => (b.textContent || "").trim().slice(0, 24) || b.className || "button";
      const out = [];
      /* Re-read the page every time. Pressing one control often re-renders
         the screen, and every button captured beforehand is then a stale
         node that is no longer in the document — clicking it does nothing,
         which looks exactly like a dead button and is not one. */
      const seen = new Set();
      for (let i = 0; i < 25; i++) {
        const live = document.querySelector(sel);
        if (!live || !live.classList.contains("on")) break;   // the screen closed
        const b = [...live.querySelectorAll("button:not([disabled])")].find((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 4 && r.height > 4 && !seen.has(x) &&
                 !/sign out|delete|block|report|leave|unmatch|back|close/i.test(label(x));
        });
        if (!b) break;
        seen.add(b);
        let changed = false;
        const obs = new MutationObserver(() => { changed = true; });
        obs.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
        const before = window.__calls.length;
        try { b.click(); } catch (e) { changed = true; }
        await sleep(70);
        obs.disconnect();
        if (!changed && window.__calls.length === before) out.push(label(b));
      }
      return out;
    }, marker);
    ok(dud.length === 0, dud.length ? `${name}: nothing happens on — ${dud.join(" | ")}` : `${name}: every button responds`);
  }

  ok(errors.length === 0, "no errors during the whole walk" + (errors.length ? " — " + errors.slice(0, 2).join(" / ") : ""));

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  srv.close();
  process.exit(fail ? 1 : 0);
})();
