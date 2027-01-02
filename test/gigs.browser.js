/*  27 DECEMBER: A SIMPLER FEED, AND GIGS THAT REACH THE MAP.

    Stella asked for:
      - four feed filters, not eight (no Tracks, Spaces, Saved, Yours)
      - no "I'll be there" / "Still available?" / "Ask about it" pills
      - Radio's new artist opens their profile by tapping them
      - to know why some people never come up in Discover
      - a gig's location dropped while posting it, landing on the map

    Each check here is one of those, done with a signed-in fake server
    that records what it is sent. SHOTS=/folder saves screenshots. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const FIX = path.join(__dirname, "fixtures");
const PORT = 8173;
const SHOTS = process.env.SHOTS || "";
if (SHOTS) try { fs.mkdirSync(SHOTS, { recursive: true }) } catch (e) {}
const THEME = process.env.THEME || "dark";

let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  \u2713 " + w); }
                          else { fail++; console.log("  \u2717 " + w + (e ? "\n      " + e : "")); } };
const size = (f) => fs.statSync(path.join(FIX, f)).size;

const FAKE = `
window.__calls=[]; window.__sent={posts:[],tracks:[]};
const ok=(d)=>Promise.resolve({data:d,error:null});
const me={id:"u1",display_name:"Stella Saleh",handle:"stella",city:"Boston",
  instruments:["Trumpet"],genres:["Indie"],looking_for:"",bio:"hi",photo_path:null,
  rehearsal_days:[],has_location:true,remote_ok:true,is_banned:false,
  terms_agreed_at:new Date().toISOString()};
window.__mine=[];
window.__api={
  sb:{ rpc:(n,a)=>{ window.__calls.push("rpc:"+n);
        if(n==="add_post"){ window.__sent.posts.push(a); return ok("p-new"); }
        if(n==="feed_page")return ok(window.__feedRows||[]);
        if(n==="discover")return ok([]);
        if(n==="listening_now")return ok(0);
        return ok([]); },
       functions:{invoke:()=>ok(null)} },
  auth:{ session:()=>ok({session:{access_token:"x"}}), signOut:()=>ok({}), onChange:()=>{},
         sendEmailCode:()=>ok({}), verifyEmail:()=>ok({}), oauthReturn:()=>location.href },
  profile:{ mine:()=>ok(me), get:()=>ok(null), create:()=>ok(me), update:(p)=>ok(Object.assign({},me,p)),
            setLocation:()=>ok({}), photoUrl:p=>p?"/_m/"+p:null,
            setPhoto:()=>ok({photo_path:null}), clearPhoto:()=>ok({photo_path:null}),
            setBandPhoto:()=>ok({}), clearBandPhoto:()=>ok({}) },
  discover:{ find:()=>ok([]), swipe:()=>ok([{matched:false}]),
             connections:()=>ok(window.__conns||[]),
             requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok([]) },
  chat:{ list:()=>ok([]), messages:()=>ok([]), send:()=>ok({}), dmWith:()=>ok("c1"),
         bandConversation:()=>ok("c2"), subscribe:()=>({}), unsubscribe:()=>{},
         watchPosts:()=>({}), markRead:()=>ok({}), people:()=>ok([]) },
  feed:{ posts:()=>ok(window.__feedRows||[]),
         mine:()=>{ window.__calls.push("feed.mine"); return ok(window.__minePosts||[]) },
         setPin:(id,pin)=>{ window.__sent.pins=(window.__sent.pins||[]).concat([{id,pin}]); return ok(null) }, upload:(b,k)=>{ window.__sent.media=(window.__sent.media||[]).concat([{type:b&&b.type,size:b&&b.size,kind:k}]); return ok("u1/posts/a."+(k==="video"?"mp4":"jpg")) },
         mediaUrl:p=>p?"/_m/"+p:null,
         comments:()=>ok([]), comment:()=>ok({}), deleteComment:()=>ok({}),
         subscribeComments:()=>({}), like:()=>ok([{like_count:1}]), likers:()=>ok([]),
         post:()=>ok({}), remove:()=>ok(null), edit:()=>ok(true) },
  bands:{ mine:()=>ok([]), roster:()=>ok([]), schedule:()=>ok([]), create:()=>ok("b1"),
          join:()=>ok(true), leave:()=>ok(true), addEvent:()=>ok("e1"), cancelEvent:()=>ok(true),
          schedule_mine:()=>ok([]), gigsNearMe:()=>ok(window.__bandGigs||[]), page:()=>ok([]), askToJoin:()=>ok("s"),
          requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok(true),
          removeMember:()=>ok(true), media:()=>ok([]), invites:()=>ok([]), inviteCount:()=>ok(0) },
  clips:{ send:()=>ok({id:"m1"}), url:p=>ok({signedUrl:"/_m/"+p}) },
  find:{ people:()=>ok([]), bands:()=>ok([]) },
  radio:{ chart:()=>ok([]), logPlay:()=>ok(null),
          upload:(blob,meta)=>{ const id="t"+(window.__sent.tracks.length+9);
            window.__sent.tracks.push({id,type:blob&&blob.type,size:blob&&blob.size,
              title:meta&&meta.title,key:meta&&meta.key,bpm:meta&&meta.bpm,durationMs:meta&&meta.durationMs});
            window.__mine.unshift({id,title:meta&&meta.title,key:meta&&meta.key,bpm:meta&&meta.bpm,plays:0,audio_path:"u1/tracks/"+id+".m4a"});
            return ok({id}); },
          url:p=>p?"/_m/"+p:null,
          mine:()=>ok(window.__mine.slice()),
          /* somebody else's tracks: the post below points at the SECOND */
          of:(who)=>ok(who==="u7"?[{id:"tA",title:"Porch Song",key:"G",bpm:90,plays:4,audio_path:"u7/tracks/a.mp3"},
                                    {id:"tB",title:"Basement Waltz",key:"D minor",bpm:72,plays:11,audio_path:"u7/tracks/b.mp3"}]:[]),
          removeTrack:()=>ok(true) },
  account:{ export:()=>ok({}), remove:()=>ok({}) },
  map:{ nearby:()=>ok(window.__jams||[]),
        search:(q,near)=>{ window.__sent.searches=(window.__sent.searches||[]).concat([{q,near}]);
          return ok(/lilypad/i.test(q)?[{lat:42.3732,lng:-71.1006,name:"The Lilypad",place:"The Lilypad, Cambridge",
            full:"The Lilypad, 1353 Cambridge Street, Inman Square, Cambridge, Massachusetts"}]
            :/^port townsend$/i.test(q)?[{lat:48.117,lng:-122.760,name:"Port Townsend",place:"Port Townsend",full:"Port Townsend, Washington"}]:[]) },
        reverse:(lat,lng)=>{ window.__sent.reverse=(window.__sent.reverse||0)+1; return ok({name:"Hampshire St",place:"Hampshire St, Cambridge"}) } },
  safety:{ block:()=>ok({}), unblock:()=>ok({}), report:()=>ok({}), disconnect:()=>ok({}), blocked:()=>ok([]) },
};
window.JammyAPI=window.__api;
window.JAMMY_LIVE=true;
`;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".css": "text/css" };

(async () => {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    if (u === "/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE); return; }
    if (u.startsWith("/_m/")) { res.writeHead(200, { "Content-Type": "audio/mpeg" });
                                res.end(fs.readFileSync(path.join(FIX, "tone.mp3"))); return; }
    if (u.startsWith("/fonts/")) {
      /* the brand fonts, from the local copies, so screenshots are true */
      const f = path.join("/home/claude/cardlab/node_modules/@fontsource-variable", u.slice(7));
      fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { "Content-Type": f.endsWith(".css") ? "text/css" : "font/woff2" }); res.end(d); });
      return;
    }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(u)] || "application/octet-stream" });
      res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));

  const browser = await chromium.launch({ args: [
    "--autoplay-policy=no-user-gesture-required",
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream" ] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    permissions: ["microphone"] });
  await ctx.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ status: 200, contentType: "text/css", body:
    ["bricolage-grotesque", "inter-tight", "jetbrains-mono"].map(n =>
      `@import url("http://localhost:${PORT}/fonts/${n}/index.css");`).join("\n") }));
  await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false}));
    localStorage.setItem("jammy:theme","${THEME}")}catch(e){}`);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => { if (!/TUNNEL|fonts\./.test(e.message)) errors.push(e.message); });
  const shot = async (n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, THEME + "-" + n + ".png") }); };

  await p.goto(`http://localhost:${PORT}/index.html`);
  await p.waitForTimeout(1500);
  ok(errors.length === 0, "the app opens with no errors" + (errors[0] ? " \u2014 " + errors[0] : ""));

  const measure = (expr) => p.evaluate(async (expr) => {
    const f = eval(expr); if (!f) return null;
    const u = URL.createObjectURL(f);
    const v = document.createElement("video"); v.muted = true; v.preload = "auto";
    const r = await new Promise(res => { v.onloadedmetadata = () => res({ dur: v.duration, w: v.videoWidth, h: v.videoHeight });
      v.onerror = () => res({ err: (v.error && v.error.code) || "?" }); setTimeout(() => res({ timeout: true }), 8000); v.src = u; });
    URL.revokeObjectURL(u);
    return Object.assign(r, { type: f.type, size: f.size, name: f.name });
  }, expr);
  const trimOpen = () => p.evaluate(() => !!document.querySelector("#trimmer"));
  const waitTrim = (on = true, ms = 10000) => p.waitForFunction((on) => !!document.querySelector("#trimmer") === on, on, { timeout: ms }).catch(() => {});
  const read = () => p.evaluate(() => !document.querySelector("#trimmer") ? { closed: true } : ({
    len: document.querySelector("#tr-len").textContent, say: document.querySelector("#tr-say").textContent,
    start: TR.start, end: TR.end, dur: TR.dur, video: !!document.querySelector("#tr-media video") }));
  const toastText = () => p.evaluate(() => (document.querySelector("#toast") || {}).textContent || "");
  /* make the chosen part a given length, from where it starts, with the keyboard */
  const lengthTo = async (secs) => {
    await p.focus("#tr-strip");
    const now = await p.evaluate(() => TR.end - TR.start);
    const steps = Math.round(now - secs);
    for (let i = 0; i < Math.abs(steps); i++) await p.keyboard.press(steps > 0 ? "Shift+ArrowLeft" : "Shift+ArrowRight");
  };


  const today = new Date(); const iso = (d) => d.toISOString().slice(0, 10);
  const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

  /* ================================================================ */
  console.log("\n1. THE FEED: FOUR FILTERS, NO ACTION PILLS");
  {
    await p.evaluate(async () => {
      window.__feedRows = [
        { id: "g1", author_id: "u7", author_name: "Ravi Menon", author_handle: "ravi", author_city: "Boston",
          body: "Come down", tag: "show", fields: { venue: "The Lilypad" }, created_at: new Date().toISOString(), like_count: 0, comment_count: 0 },
        { id: "s1", author_id: "u8", author_name: "Ana Ruiz", author_handle: "ana", author_city: "Boston",
          body: "Room free Tuesdays", tag: "space", fields: {}, created_at: new Date().toISOString(), like_count: 0, comment_count: 0 },
        { id: "r1", author_id: "u9", author_name: "Bo Kerrigan", author_handle: "bo", author_city: "Boston",
          body: "Fender for sale", tag: "gear", fields: {}, created_at: new Date().toISOString(), like_count: 0, comment_count: 0 }];
      go("feed"); feedCursor = null; feedCursorId = null; feedEnd = false; feedLoading = false; await loadFeed();
    });
    await p.waitForTimeout(300);
    const f = await p.evaluate(() => ({
      tabs: [...document.querySelectorAll("#feed .feedtabs .pill")].map(b => b.textContent.replace(/\d+/g, "").trim()),
      pills: document.querySelectorAll("#feed .pcta").length,
      words: /I'll be there|Still available\?|Ask about it/.test(document.querySelector("#feed").textContent) }));
    ok(JSON.stringify(f.tabs) === JSON.stringify(["All", "Looking for", "Gigs", "Gear"]), "four filters: All, Looking for, Gigs, Gear", JSON.stringify(f.tabs));
    ok(f.pills === 0 && !f.words, "no I'll be there, Still available? or Ask about it on any post", JSON.stringify(f));
    await shot("01-feed");
    /* the bookmark now leads somewhere */
    await p.click('#feed [data-save="s1"]');
    await p.waitForTimeout(200);
    ok(/You page/.test(await toastText()), "saving a post says where to find it", await toastText());
  }

  /* ================================================================ */
  console.log("\n2. YOUR POSTS AND YOUR SAVED POSTS, ON YOUR YOU PAGE");
  {
    await p.evaluate(async () => {
      window.__minePosts = [0, 1, 2, 3, 4].map(i => ({ id: "m" + i, author_id: "u1", body: "Mine number " + i, tag: "note",
        fields: {}, created_at: new Date(Date.now() - i * 86400e3 * 9).toISOString(), like_count: 0, comment_count: 0 }));
      MYPOSTS = null; go("you"); renderYou(); await loadMyPosts();
    });
    await p.waitForTimeout(300);
    const y = await p.evaluate(() => ({ calls: window.__calls.filter(c => c === "feed.mine").length,
      shown: [...document.querySelectorAll("#you .post .ptxt")].map(x => x.textContent),
      more: (document.querySelector("#you .loadmore") || {}).textContent || "",
      saved: [...document.querySelectorAll("#you .sechead h2")].map(h => h.textContent) }));
    ok(y.calls > 0 && y.shown.includes("Mine number 0"), "your posts come from the server, not from the feed's newest twenty", JSON.stringify(y));
    ok(/Show all 5/.test(y.more), "three at first, then Show all on the page itself", y.more);
    ok(y.saved.includes("Saved") && y.shown.includes("Room free Tuesdays"), "the post you saved is under Saved", JSON.stringify(y.saved));
    await p.click("#you .loadmore");
    await p.waitForTimeout(150);
    ok(await p.evaluate(() => [...document.querySelectorAll("#you .post .ptxt")].filter(x => /Mine number/.test(x.textContent)).length === 5),
       "Show all shows all five");
    await p.click('#you [data-more="m4"]');
    await p.waitForTimeout(250);
    ok(await p.evaluate(() => document.querySelector("#sheet").classList.contains("on")),
       "the menu works on a post of yours that isn't in the feed");
    await p.evaluate(() => document.querySelector("#sheet").classList.remove("on"));
    await shot("02-you");
  }

  /* ================================================================ */
  console.log("\n3. DISCOVER SAYS WHERE YOUR CONNECTIONS WENT");
  {
    await p.evaluate(() => {
      remember([rowToArtist({ id: "c1", display_name: "Sophia Saleh", handle: "sophia", city: "Bainbridge Island", instruments: ["Keys"], genres: [] }),
                rowToArtist({ id: "c2", display_name: "Ragtime Kid", handle: "ragtime", city: "Bainbridge Island", instruments: ["Guitar"], genres: [] }),
                rowToArtist({ id: "c3", display_name: "Stella Saleh", handle: "stella", city: "Boston", instruments: ["Trumpet"], genres: [] })]);
      S.connections = ["c1", "c2", "c3"]; S.me.loc = { lat: 42.37, lng: -71.11, label: "Cambridge" };
      srvLoc = true; LIVEPOOL = []; S.discMode = "people"; S.filters.view = "deck"; go("disc"); refreshDiscover();
    });
    await p.waitForTimeout(300);
    const d = await p.evaluate(() => ({ text: document.querySelector("#deck").textContent.replace(/\s+/g, " "),
      acts: getComputedStyle(document.querySelector(".dacts")).display,
      excl: S.filters.excludeSame }));
    ok(/Sophia, Ragtime and Stella are already connected with you/.test(d.text),
       "an empty deck names your connections", d.text.slice(0, 260));
    ok(d.acts === "none", "Skip and Connect are not shown over an empty deck", d.acts);
    ok(d.excl === false, "\"complementary players only\" is off unless you turn it on", String(d.excl));
    const rows = await p.evaluate(() => [...document.querySelectorAll("#deck .materow")].map(r => r.textContent.replace(/\s+/g, " ").trim()));
    ok(rows.length === 3 && /Sophia Saleh/.test(rows[0]), "and shows each of them, to tap", JSON.stringify(rows));
    await shot("03-discover-empty");
    await p.click("#deck .materow");
    await p.waitForTimeout(400);
    ok(await p.evaluate(() => /Sophia Saleh/.test(document.querySelector("#sheetbody").textContent)
                           && document.querySelector("#sheet").classList.contains("on")),
       "tapping one opens their profile");
    await p.evaluate(() => document.querySelector("#sheet").classList.remove("on"));
  }

  /* ================================================================ */
  console.log("\n4. A GIG GETS ITS VENUE");
  {
    await p.evaluate(() => { PIN = null; composerForm("show", null) });
    await p.waitForTimeout(300);
    const ui = await p.evaluate(() => ({ find: !!document.querySelector("#cp-find"), oldBtn: !!document.querySelector("#cp-pin"),
      note: (document.querySelector("#cp-place") || {}).textContent || "" }));
    ok(ui.find && !ui.oldBtn, "the Venue field has Find; the separate Add-the-location button is gone", JSON.stringify(ui));
    await p.fill("#cf-venue", "Lilypad");
    await p.fill("#cp-text", "Trio set, come early");
    await p.click("#cp-find");
    await p.waitForSelector("#cp-place .placehit", { timeout: 4000 }).catch(() => {});
    const s1 = await p.evaluate(() => ({ hits: document.querySelectorAll("#cp-place .placehit").length,
      near: (window.__sent.searches || []).slice(-1)[0] }));
    ok(s1.hits === 1, "Find looks the venue up and lists it", JSON.stringify(s1));
    ok(s1.near && s1.near.near && Math.abs(s1.near.near.lat - 42.37) < 0.01, "near where you are", JSON.stringify(s1.near));
    await shot("04-venue-results");
    await p.click("#cp-place .placehit");
    await p.waitForTimeout(400);
    const pinned = await p.evaluate(() => ({ pin: PIN, field: document.querySelector("#cf-venue").value,
      row: (document.querySelector("#cp-place .pst b") || {}).textContent, prev: !!document.querySelector("#cp-preview .pinrow"),
      sheetStill: !!document.querySelector("#cp-text") && document.querySelector("#cp-text").value }));
    ok(pinned.pin && Math.abs(pinned.pin.lat - 42.3732) < 1e-6 && pinned.pin.place === "The Lilypad, Cambridge",
       "picking it pins the gig there", JSON.stringify(pinned.pin));
    ok(pinned.field === "The Lilypad" && pinned.row === "The Lilypad, Cambridge", "and the venue reads as the venue's own name", JSON.stringify(pinned));
    ok(pinned.sheetStill === "Trio set, come early", "and what you wrote is still there - the old picker threw it away");
    ok(pinned.prev, "How it will look shows the location row");
    await shot("05-venue-pinned");
    await p.fill("#cf-when", inDays(5));
    await p.fill("#cf-time", "21:00");
    await p.click("#cp-go");
    await p.waitForFunction(() => window.__sent.posts.length > 0, null, { timeout: 8000 }).catch(() => {});
    const sent = await p.evaluate(() => window.__sent.posts.slice(-1)[0] || null);
    ok(sent && Math.abs(sent.p_lat - 42.3732) < 1e-6 && Math.abs(sent.p_lng + 71.1006) < 1e-6 && /Lilypad/.test(sent.p_place || ""),
       "the post goes up with its location", JSON.stringify(sent && { lat: sent.p_lat, lng: sent.p_lng, place: sent.p_place }));

    console.log("   posting a venue without picking it");
    await p.evaluate(() => { PIN = null; composerForm("show", null) });
    await p.waitForTimeout(250);
    await p.fill("#cf-venue", "The Lilypad, Cambridge");
    await p.fill("#cf-when", inDays(5));
    await p.fill("#cf-time", "21:00");
    const before = await p.evaluate(() => window.__sent.posts.length);
    await p.click("#cp-go");
    await p.waitForTimeout(1500);
    const nudged = await p.evaluate(() => ({ n: window.__sent.posts.length, hits: document.querySelectorAll("#cp-place .placehit").length }));
    ok(nudged.n === before && nudged.hits === 1, "Post once: it looks the venue up and asks you to pick it", JSON.stringify(nudged));
    ok(/press Post again/.test(await toastText()), "and says Post again skips it", await toastText());
    await p.click("#cp-go");
    await p.waitForTimeout(800);
    /*  Stella, 2 Jan: a typed venue left the gig placed at the poster's
        home in Discover. The second Post now takes the best match. */
    ok(await p.evaluate((b) => window.__sent.posts.length === b + 1 && Math.abs(window.__sent.posts.slice(-1)[0].p_lat - 42.3732) < 1e-6, before),
       "and the second Post places it at the best match for what was typed");

    console.log("   a venue the map doesn't know, in a town it does");
    await p.evaluate(() => { PIN = null; composerForm("show", null) });
    await p.waitForTimeout(250);
    await p.fill("#cf-venue", "Brigid's Loft, Port Townsend");
    await p.fill("#cf-when", inDays(1));
    await p.fill("#cf-time", "18:30");
    const before2 = await p.evaluate(() => window.__sent.posts.length);
    await p.click("#cp-go"); await p.waitForTimeout(1500);
    await p.click("#cp-go"); await p.waitForTimeout(1200);
    const bl = await p.evaluate(() => window.__sent.posts.slice(-1)[0]);
    ok(await p.evaluate((b) => window.__sent.posts.length === b + 1, before2) && Math.abs(bl.p_lat - 48.117) < 1e-6 && /Brigid's Loft, Port Townsend/.test(bl.p_place),
       "it's placed in Port Townsend, keeping the venue's name", JSON.stringify({ lat: bl.p_lat, place: bl.p_place }));

    console.log("   gig times carry their time zone");
    const tzs = await p.evaluate(() => ({ sent: window.__sent.posts.slice(-1)[0].p_fields.tz, local: LOCAL_TZ,
      la: zonedISO("2027-01-02", "18:30", "America/Los_Angeles"), ny: zonedISO("2027-07-04", "20:00", "America/New_York") }));
    ok(tzs.sent && tzs.sent === tzs.local, "a gig is sent with the poster's time zone", JSON.stringify(tzs));
    ok(tzs.la === "2027-01-03T02:30:00.000Z", "6:30 PM Pacific is worked out as 6:30 PM Pacific", tzs.la);
    ok(tzs.ny === "2027-07-05T00:00:00.000Z", "summer time too", tzs.ny);

    console.log("   no map in the composer");
    await p.evaluate(() => { PIN = null; composerForm("show", null) });
    await p.waitForTimeout(250);
    const cm = await p.evaluate(() => ({
      maps: document.querySelectorAll("#sheet .leaflet-container, #sheet .maplibregl-map, #cp-dropmap, .placemap").length,
      drop: !!document.querySelector("#cp-pdrop"), find: !!document.querySelector("#cp-find"), here: !!document.querySelector("#cp-phere") }));
    ok(cm.maps === 0 && !cm.drop, "posting a gig shows no map and no Drop a pin", JSON.stringify(cm));
    ok(cm.find && cm.here, "but Find and Use where I am are still there", JSON.stringify(cm));
    await shot("06-composer-no-map");
    await p.evaluate(() => document.querySelector("#sheet").classList.remove("on"));
  }

  /* ================================================================ */
  console.log("\n5. ANNOUNCED GIGS ARE IN DISCOVER'S GIGS LIST");
  {
    await p.evaluate(async (d5) => {
      window.__bandGigs = [{ event_id: "e1", band_id: "b9", band_name: "The Porchlights", band_genres: ["Folk"], starts_at: new Date(Date.now() + 9 * 86400e3).toISOString(), place: "Club Passim", city: "Cambridge", miles: 1.2, i_am_member: false }];
      window.__jams = [
        { id: "g1", author_id: "u7", author_name: "Ravi Menon", tag: "show", body: "Trio set, come early", fields: { venue: "The Lilypad", when: d5, time: "21:00", price: "$10" }, created_at: new Date().toISOString(), lat: 42.3732, lng: -71.1006, place: "The Lilypad, Cambridge", miles: 0.8 },
        { id: "g2", author_id: "u8", author_name: "Old News", tag: "show", body: "", fields: { when: "2020-01-01" }, created_at: new Date().toISOString(), lat: 42.36, lng: -71.1, place: "Gone", miles: 1 },
        { id: "j3", author_id: "u8", author_name: "Ana", tag: "space", body: "", fields: {}, created_at: new Date().toISOString(), lat: 42.36, lng: -71.1, place: "Room", miles: 1 }];
      S.discMode = "gigs"; LIVEGIGS = null; go("disc"); refreshDiscover(); await loadGigs();
    }, inDays(5));
    await p.waitForTimeout(300);
    const g = await p.evaluate(() => ({ rows: [...document.querySelectorAll("#gigs .evrow")].map(r => r.textContent.replace(/\s+/g, " ").trim()) }));
    ok(g.rows.length === 2 && /Ravi Menon/.test(g.rows[0]) && /Lilypad/.test(g.rows[0]) && /Porchlights/.test(g.rows[1]),
       "a gig announced in the feed sits with the band gigs, in date order", JSON.stringify(g.rows));
    ok(!g.rows.some(r => /Old News|Room/.test(r)), "past gigs and rooms are not in it");
    await shot("07-gigs-list");
    const links = await p.evaluate(() => [...document.querySelectorAll("#gigs .gigmain")].map(r => ({ tag: r.tagName, href: r.getAttribute("href") || "", target: r.getAttribute("target") || "", label: r.getAttribute("aria-label") || "" })));
    ok(links.length === 2 && links.every(l => l.tag === "A" && l.target === "_blank"), "each gig is a link that opens in a new tab", JSON.stringify(links));
    ok(links[0].href === "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent("42.3732,-71.1006") + "&dir_action=navigate",
       "a pinned gig goes straight to Google Maps directions to its exact spot", links[0].href);
    ok(/destination=Club%20Passim/.test(links[1].href) && /dir_action=navigate/.test(links[1].href),
       "a band gig goes to directions by the venue's name", links[1].href);
    ok(/Directions to/.test(links[0].label), "and says so to screen readers", links[0].label);
    const nomap = await p.evaluate(() => ({ gm: !!document.querySelector("#g-map"), jm: !!document.querySelector("#jammap"), bar: !!document.querySelector("#gigs-bar"),
      price: document.querySelector("#gigs .evrow").textContent.includes("$10") }));
    ok(!nomap.gm && !nomap.jm && !nomap.bar, "there is no map and no List/Map switch", JSON.stringify(nomap));
    ok(nomap.price, "the price shows on the row");
    const opened = await p.evaluate(() => { const a = document.querySelector("#gigs .gigmain"); const stop = e => e.preventDefault();
      document.addEventListener("click", stop, { once: true }); a.click(); return document.querySelector("#sheet").classList.contains("on") });
    ok(!opened, "tapping a gig goes to directions - no extra sheet pops up first");
    const who = await p.evaluate(() => [...document.querySelectorAll("#gigs .gigwho")].map(b => b.textContent.trim()));
    ok(who.length === 2 && who[0] === "Who" && who[1] === "Band", "and each row has a small button to see who is playing", JSON.stringify(who));
    await p.evaluate(() => [...document.querySelectorAll("#gigs .gigwho")][1].click());
    await p.waitForTimeout(500);
    ok(await p.evaluate(() => document.querySelector("#bandview").classList.contains("on")), "Band opens the band's page");
    await p.evaluate(() => { document.querySelector("#bandview").classList.remove("on"); go("disc") });
  }

  /* ================================================================ */
  console.log("\n5b. A GIG ANNOUNCED WITHOUT A MAP PIN STILL SHOWS");
  /*  Stella, 2 Jan: "discover gigs doesn't seem to be displaying gigs in
      the area like the flamingos gig happening today". The Flamingos typed
      the venue and never picked it from the map, so it had no pin, and the
      list only took gig posts that had one. 56_gig_posts.sql. */
  {
    await p.evaluate(async () => {
      const today = new Date(); const d = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
      const later = new Date(Date.now() + 2 * 3600e3); const hh = String(later.getHours()).padStart(2, "0") + ":" + String(later.getMinutes()).padStart(2, "0");
      window.__bandGigs = [];
      window.__jams = [];
      window.__api.bands.gigPostsNear = (miles, days) => { window.__gpn = { miles, days };
        return Promise.resolve({ data: [{ id: "fl1", author_id: "u7", author_name: "Sophia Saleh", band_id: "b9", band_name: "The Flamingos", tag: "show",
          body: "Come celebrate the new year", fields: { when: d, time: hh, venue: "Brigid's Loft, Port Townsend", price: "Free" },
          created_at: new Date().toISOString(), lat: null, lng: null, place: "Brigid's Loft, Port Townsend", miles: 0.4, pinned: false }], error: null }); };
      S.discMode = "gigs"; LIVEGIGS = null; go("disc"); refreshDiscover(); await loadGigs();
    });
    await p.waitForTimeout(300);
    const rows = await p.evaluate(() => [...document.querySelectorAll("#gigs .evrow")].map(r => r.textContent.replace(/\s+/g, " ").trim()));
    ok(rows.length === 1 && /The Flamingos/.test(rows[0]) && /Brigid's Loft, Port Townsend/.test(rows[0]) && /Free/.test(rows[0]),
       "tonight's Flamingos gig, with no pin, is in the list", JSON.stringify(rows));
    ok(await p.evaluate(() => /TODAY/i.test(document.querySelector("#gigs .bgroup").textContent)), "under Today");
    await shot("07b-unpinned-gig");
    const href = await p.evaluate(() => document.querySelector("#gigs .gigmain").getAttribute("href"));
    ok(/destination=Brigid/.test(href), "directions go by the venue's name", href);
    ok(await p.evaluate(() => document.querySelector("#gigs .gigwho").textContent.trim() === "Band"), "and Band opens The Flamingos");
    ok((await p.evaluate(() => window.__gpn.miles)) === (await p.evaluate(() => (S.filters && S.filters.radius != null) ? S.filters.radius : 25)),
       "it asks for the same distance Discover uses");
    await p.evaluate(() => { delete window.__api.bands.gigPostsNear; });
  }

  /* ================================================================ */
  console.log("\n6. EDITING A GIG'S LOCATION");
  {
    const ok2 = await p.evaluate(async () => {
      const post = { id: "srv1", server: true, who: "me", at: new Date().toISOString(), type: "show", txt: "Old words", fields: { venue: "Somewhere", when: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), time: "20:00" },
        pin: { lat: 42.30, lng: -71.20, place: "Somewhere, Newton" }, likes: 0 };
      LIVEPOSTS = [post].concat(LIVEPOSTS); openComposer(post);
      return true;
    });
    await p.waitForTimeout(400);
    ok(await p.evaluate(() => /Somewhere, Newton/.test(document.querySelector("#cp-place").textContent)), "an edited gig shows the location it has");
    await p.click("#cp-pchange");
    await p.fill("#cf-venue", "Lilypad");
    await p.click("#cp-find");
    await p.waitForSelector("#cp-place .placehit", { timeout: 4000 }).catch(() => {});
    await p.click("#cp-place .placehit");
    await p.click("#cp-go");
    await p.waitForTimeout(800);
    const pins = await p.evaluate(() => (window.__sent.pins || []).slice(-1)[0] || null);
    ok(pins && pins.id === "srv1" && /Lilypad/.test(pins.pin.place), "saving it moves the pin on the server", JSON.stringify(pins));
  }

  ok(errors.length === 0, "no errors anywhere along the way" + (errors[0] ? " \u2014 " + errors.join(" | ") : ""));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
