/*  A band's gigs and practices: edit, delete, and the venue's exact
    spot - plus "Use my exact location".

    Stella, 28 Dec: "make it so i can edit any gigs or practices i post
    to my band ... make it so that when they type a location to set
    their gig for their band, its just like the posting a gig feature
    and they can 'find' the right one from several choices ... you
    should also be able to delete or edit a practice. also the use my
    exact location for the distance ring thing isn't working ... it
    still says im in boston even though right now im on bainbridge
    island"

    The database half (edit_band_event, the pin, distances) runs on a
    real Postgres in bandevents.pg.js. This is the app's half. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const PORT = 8143;
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); }
                          else { fail++; console.log("  ✗ " + w + (e ? "\n      " + e : "")); } };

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
            setLocation:(lat,lng,label,rename)=>{ window.__sent.loc=(window.__sent.loc||[]).concat([{lat,lng,label,rename}]); return ok({}) }, photoUrl:p=>p?"/_m/"+p:null,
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
  bands:{ mine:()=>ok([{id:"b1",name:"The Flamingos",avatar_path:null,about:"",city:"Boston",member_count:2,
            is_member:true,role:"member",genres:["Indie"],instruments:[],photo_path:null,created_at:null,owner_id:"u1",slug:"the-flamingos"}]),
          roster:()=>ok([]), schedule:()=>ok(window.__schedule||[]), create:()=>ok("b1"),
          join:()=>ok(true), leave:()=>ok(true),
          addEvent:(b,ev)=>{ window.__sent.add=(window.__sent.add||[]).concat([{b,ev}]); return ok("e-new"); },
          editEvent:(id,ev)=>{ window.__sent.edit=(window.__sent.edit||[]).concat([{id,ev}]); return ok(true); },
          cancelEvent:(id)=>{ window.__sent.cancel=(window.__sent.cancel||[]).concat([id]); window.__schedule=(window.__schedule||[]).filter(r=>r.id!==id); return ok(true); },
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
          if(/crocodile/i.test(q))return ok([{lat:47.6136,lng:-122.3456,name:"The Crocodile",place:"The Crocodile, Seattle",
            full:"The Crocodile, 2505 1st Avenue, Belltown, Seattle, Washington"},
            {lat:42.3601,lng:-71.0589,name:"Crocodile Cafe",place:"Crocodile Cafe, Boston",full:"Crocodile Cafe, Boston, Massachusetts"}]);
          if(/bainbridge/i.test(q))return ok([{lat:47.6262,lng:-122.5212,name:"Bainbridge Island",place:"Bainbridge Island",
            full:"Bainbridge Island, Kitsap County, Washington, United States"}]);
          return ok([]) },
        reverse:(lat,lng)=>{ window.__sent.reverse=(window.__sent.reverse||0)+1;
          return ok({name:"Ferncliff Ave",place:"Ferncliff Ave, Bainbridge Island",town:"Bainbridge Island",label:"Bainbridge Island, WA"}) } },
  safety:{ block:()=>ok({}), unblock:()=>ok({}), report:()=>ok({}), disconnect:()=>ok({}), blocked:()=>ok([]) },
};
window.JammyAPI=window.__api;
window.JAMMY_LIVE=true;
`;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const inDays = (d, h) => { const t = new Date(); t.setDate(t.getDate() + d); t.setHours(h, 0, 0, 0); return t.toISOString(); };

(async () => {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    if (u === "/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE); return; }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(u)] || "application/octet-stream" }); res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false,joined:["b1"],
    eventVis:{e2:"members"}}))}catch(e){}`);
  const SCHED = JSON.stringify([
    { id: "e1", kind: "practice", starts_at: inDays(1, 19), ends_at: null, place: "Kai's basement", address: "Kai's basement",
      note: "Set in order \u2014 You: Bring the PA", visibility: "members", mine: true, lat: null, lng: null },
    { id: "e2", kind: "gig", starts_at: inDays(3, 21), ends_at: null, place: "Lizard Lounge", address: null,
      note: null, visibility: "public", mine: true, lat: 42.3807, lng: -71.1197 },
  ]);
  await ctx.addInitScript(`window.__schedule=${SCHED};`);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`http://localhost:${PORT}/index.html`);
  await p.waitForTimeout(1500);
  /* api.js resets window.__sent; the schedule was set before it ran */
  await p.evaluate(`window.__schedule=${SCHED}`);

  const sheetText = () => p.evaluate(() => document.querySelector("#sheetbody").innerText);
  const openBandPage = async () => { await p.evaluate(() => { bandDetailLoaded = {}; viewingBand = null; openBand("b1"); }); await p.waitForTimeout(700); };

  console.log("\n1. TAPPING A PRACTICE: DIRECTIONS, EDIT, DELETE");
  await openBandPage();
  const rows = await p.evaluate(() => [...document.querySelectorAll("#bandview .evrow")].map(r => ({ tag: r.tagName, text: r.innerText.replace(/\s+/g, " ").slice(0, 60) })));
  ok(rows.length === 2 && rows.every(r => r.tag === "BUTTON"), "a member's dates are buttons", JSON.stringify(rows));
  await p.evaluate(() => [...document.querySelectorAll("#bandview .evrow")].find(r => /basement/.test(r.innerText)).click());
  await p.waitForTimeout(300);
  const sh = await p.evaluate(() => ({ edit: !!document.querySelector("#ev-edit"), del: !!document.querySelector("#ne-del"),
    dir: (document.querySelector("#ev-dir") || {}).href || "", text: document.querySelector("#sheetbody").innerText }));
  ok(sh.edit && sh.del, "the sheet offers Edit and Delete", JSON.stringify(sh).slice(0, 200));
  ok(/destination=Kai's%20basement|destination=Kai%27s%20basement/.test(sh.dir) && !/Boston/.test(sh.dir),
     "directions go to the place as typed, with no band home town tacked on", sh.dir);
  ok(/Bring the PA/.test(sh.text) && /Members only/.test(sh.text), "it shows the job and who can see it");

  console.log("\n2. EDITING IT, AND FINDING THE NEW VENUE");
  await p.click("#ev-edit");
  await p.waitForTimeout(250);
  const pre = await p.evaluate(() => ({ title: document.querySelector("#sheetbody h2").textContent,
    type: document.querySelector("#ne-type").value, place: document.querySelector("#ne-place").value,
    note: document.querySelector("#ne-note").value, job: document.querySelector("#ne-job").value,
    time: document.querySelector("#ne-time").value, go: document.querySelector("#ne-go").textContent }));
  ok(pre.title === "Edit this practice" && pre.go === "Save changes", "it opens as an edit, not a new one", JSON.stringify(pre));
  ok(pre.type === "practice" && pre.place === "Kai's basement" && pre.time === "19:00", "with everything filled in as it was", JSON.stringify(pre));
  ok(pre.note === "Set in order" && pre.job === "Bring the PA", "the note and the job come back as two boxes, not one", JSON.stringify(pre));
  await p.fill("#ne-place", "Crocodile");
  await p.click("#ne-find");
  await p.waitForTimeout(400);
  const hits = await p.evaluate(() => [...document.querySelectorAll("#ne-placebox .placehit")].map(b => b.innerText.replace(/\s+/g, " ")));
  ok(hits.length === 2 && /Seattle/.test(hits[0]) && /Boston/.test(hits[1]), "Find offers several choices, with their towns, to pick from", JSON.stringify(hits));
  await p.evaluate(() => document.querySelector("#ne-placebox .placehit").click());
  await p.waitForTimeout(150);
  const picked = await p.evaluate(() => ({ field: document.querySelector("#ne-place").value, set: (document.querySelector("#ne-placebox .placeset") || {}).innerText || "" }));
  ok(picked.field === "The Crocodile" && /Crocodile, Seattle/.test(picked.set), "picking one pins it, and shows which", JSON.stringify(picked));
  await p.fill("#ne-time", "20:30");
  await p.click("#ne-go");
  await p.waitForTimeout(500);
  const edit = await p.evaluate(() => window.__sent.edit && window.__sent.edit[0]);
  ok(edit && edit.id === "e1", "Save sends an edit of that practice, not a new one", JSON.stringify(edit));
  ok(edit && edit.ev.lat === 47.6136 && edit.ev.lng === -122.3456 && edit.ev.place === "The Crocodile", "with the venue's exact spot", JSON.stringify(edit && edit.ev));
  ok(edit && edit.ev.note === "Set in order \u2014 You: Bring the PA", "and the note saved once, not doubled", JSON.stringify(edit && edit.ev.note));
  ok(edit && new Date(edit.ev.startsAt).getHours() === 20 && new Date(edit.ev.startsAt).getMinutes() === 30, "and the new time", edit && edit.ev.startsAt);
  ok(edit && edit.ev.visibility === "members", "a practice stays members only", JSON.stringify(edit && edit.ev.visibility));

  console.log("\n3. DELETING");
  await openBandPage();
  await p.evaluate(() => [...document.querySelectorAll("#bandview .evrow")].find(r => /Lizard/.test(r.innerText)).click());
  await p.waitForTimeout(250);
  const gigSheet = await p.evaluate(() => ({ dir: (document.querySelector("#ev-dir") || {}).href || "", text: document.querySelector("#sheetbody").innerText }));
  ok(/destination=42\.3807%2C-71\.1197/.test(gigSheet.dir), "a pinned gig's directions go to the exact spot", gigSheet.dir);
  ok(/Public/.test(gigSheet.text), "and it shows as public, as the band set it - not an old choice saved on this phone", gigSheet.text.slice(0, 160));
  await p.click("#ne-del");
  await p.waitForTimeout(150);
  ok(await p.evaluate(() => /can't be undone/.test(document.querySelector("#sheetbody").innerText) && !window.__sent.cancel), "Delete asks once first, and nothing is deleted yet");
  await p.click("#ev-del-no");
  await p.waitForTimeout(100);
  ok(await p.evaluate(() => !!document.querySelector("#ne-del") && !window.__sent.cancel), "Keep it backs out");
  await p.click("#ne-del"); await p.waitForTimeout(100);
  await p.click("#ev-del-yes"); await p.waitForTimeout(600);
  const after = await p.evaluate(() => ({ sent: window.__sent.cancel, rows: [...document.querySelectorAll("#bandview .evrow")].map(r => r.innerText.replace(/\s+/g, " ")) }));
  ok(JSON.stringify(after.sent) === '["e2"]', "Delete removes that gig", JSON.stringify(after.sent));
  ok(!after.rows.some(r => /Lizard/.test(r)), "and it's gone from the band page", JSON.stringify(after.rows));

  console.log("\n4. ADDING A GIG: A TYPED VENUE GETS LOOKED UP FIRST");
  await p.evaluate(() => openAddEvent("b1"));
  await p.waitForTimeout(200);
  await p.selectOption("#ne-type", "gig");
  await p.fill("#ne-place", "The Crocodile");
  await p.click("#ne-go");
  await p.waitForTimeout(500);
  const step1 = await p.evaluate(() => ({ added: (window.__sent.add || []).length, hits: document.querySelectorAll("#ne-placebox .placehit").length }));
  ok(step1.added === 0 && step1.hits === 2, "pressing Add with an unpicked venue shows the choices instead of saving", JSON.stringify(step1));
  await p.evaluate(() => document.querySelector("#ne-placebox .placehit").click());
  await p.click("#ne-go");
  await p.waitForTimeout(500);
  const add = await p.evaluate(() => (window.__sent.add || [])[0]);
  ok(add && add.ev.kind === "gig" && add.ev.lat === 47.6136 && add.ev.visibility === "public", "after picking, the gig is added with its exact spot", JSON.stringify(add && add.ev));

  console.log("\n5. SOMEONE NOT IN THE BAND");
  await p.evaluate(`window.__schedule=${SCHED}`);
  await p.evaluate(() => { S.joined = []; bandDetailLoaded = {}; viewingBand = null; openBand("b1"); });
  await p.waitForTimeout(700);
  const outsider = await p.evaluate(() => [...document.querySelectorAll("#bandview .evrow")].map(r => ({ tag: r.tagName, href: r.getAttribute("href") || "", text: r.innerText.replace(/\s+/g, " ") })));
  ok(outsider.length === 1 && /Lizard/.test(outsider[0].text), "sees the public gig only", JSON.stringify(outsider));
  ok(outsider[0] && outsider[0].tag === "A" && /42\.3807%2C-71\.1197/.test(outsider[0].href), "and tapping it goes straight to directions, to the exact spot", JSON.stringify(outsider[0]));
  await p.evaluate(() => { S.joined = ["b1"]; });

  console.log("\n6. THE GIGS LIST: A BOSTON BAND PLAYING SEATTLE");
  await p.evaluate(() => { window.__bandGigs = [{ event_id: "g1", band_id: "b1", band_name: "The Flamingos", band_genres: [], band_avatar: null,
    starts_at: new Date(Date.now() + 2 * 86400e3).toISOString(), place: "The Crocodile", city: null, miles: 9.1, i_am_member: true, lat: 47.6136, lng: -122.3456 }];
    $("#sheet").classList.remove("on"); go("disc"); S.discMode = "gigs"; LIVEGIGS = null; refreshDiscover(); });
  await p.waitForTimeout(600);
  const gl = await p.evaluate(() => [...document.querySelectorAll("#gigs .gigmain")].map(a => ({ href: a.getAttribute("href"), text: a.innerText.replace(/\s+/g, " ") })));
  ok(gl.length === 1 && /47\.6136%2C-122\.3456/.test(gl[0].href), "its directions go to the venue in Seattle", JSON.stringify(gl));
  ok(gl[0] && !/Boston/.test(gl[0].text), "and it doesn't say Boston", JSON.stringify(gl));

  console.log("\n7. 'USE MY EXACT LOCATION' WHEN THE BROWSER BLOCKS IT");
  await p.evaluate(() => {
    S.me.loc = { lat: 42.36, lng: -71.06, label: "Boston", source: "city", at: new Date().toISOString() }; S.me.city = "Boston"; save();
    navigator.permissions.query = () => Promise.resolve({ state: "denied" });
    navigator.geolocation.getCurrentPosition = (okf, errf) => setTimeout(() => errf({ code: 1 }), 10);
    openLocationPicker();
  });
  await p.waitForTimeout(200);
  await p.click("#lp-gps");
  await p.waitForTimeout(500);
  const blocked = await p.evaluate(() => ({ warn: (document.querySelector(".locwarn") || {}).innerText || "", loc: S.me.loc.label, open: document.querySelector("#sheet").classList.contains("on") }));
  ok(/Couldn't use your exact location/.test(blocked.warn) && /Site settings|Settings/.test(blocked.warn), "it says why, and exactly what to change", blocked.warn);
  ok(/localhost|Location to Allow|Location Services/.test(blocked.warn), "(for this browser)", blocked.warn);
  ok(blocked.loc === "Boston" && blocked.open, "and leaves your location alone instead of quietly resetting it", JSON.stringify(blocked));

  /*  The site allowed, but the Mac (or phone) itself saying no:
      a different fix, in a different place. */
  console.log("\n7b. THE SITE IS ALLOWED BUT THE MAC SAYS NO");
  await p.evaluate(() => {
    navigator.permissions.query = () => Promise.resolve({ state: "granted" });
    navigator.geolocation.getCurrentPosition = (okf, errf) => setTimeout(() => errf({ code: 1 }), 10);
  });
  await p.click("#lp-gps");
  await p.waitForTimeout(500);
  const dev = await p.evaluate(() => ((document.querySelector(".locwarn") || {}).innerText || ""));
  ok(/Location Services/.test(dev) && !/Site settings/.test(dev), "it points at the device's own location setting, not the site's", dev);
  const chromeTip = await p.evaluate(() => gpsFixText("denied"));
  ok(/chrome:\/\/settings\/content\/siteDetails\?site=https:\/\//.test(chromeTip) || !/Chrome\//.test(navigator.userAgent),
     "a blocked site in Chrome gets the exact settings address to paste", chromeTip);

  console.log("\n8. WHEN IT WORKS, ON BAINBRIDGE ISLAND");
  await p.evaluate(() => {
    window.__sent.loc = [];
    navigator.permissions.query = () => Promise.resolve({ state: "granted" });
    navigator.geolocation.getCurrentPosition = (okf) => setTimeout(() => okf({ coords: { latitude: 47.6262, longitude: -122.5212, accuracy: 30 } }), 10);
  });
  await p.click("#lp-gps");
  await p.waitForTimeout(700);
  const gps = await p.evaluate(() => ({ label: S.me.loc.label, src: S.me.loc.source, city: S.me.city, lat: S.me.loc.lat,
    sent: window.__sent.loc, open: document.querySelector("#sheet").classList.contains("on") }));
  ok(gps.label === "Bainbridge Island, WA" && gps.src === "gps", "it says Bainbridge Island, not Boston", JSON.stringify(gps));
  ok(Math.abs(gps.lat - 47.63) < 0.01, "distances are measured from there", JSON.stringify(gps));
  ok(gps.city === "Bainbridge Island, WA" && gps.sent.length && gps.sent[gps.sent.length - 1].rename === true,
     "pressing the button updates your town too, on the server", JSON.stringify(gps));
  ok(!gps.open, "and the sheet closes");

  console.log("\n9. OR TYPE ANY TOWN");
  await p.evaluate(() => { S.me.loc = { lat: 42.36, lng: -71.06, label: "Boston", source: "city", at: new Date().toISOString() }; openLocationPicker(); });
  await p.waitForTimeout(150);
  await p.fill("#lp-town", "Bainbridge");
  await p.click("#lp-find");
  await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelector("#lp-panel .placehit").click());
  await p.waitForTimeout(300);
  const typed = await p.evaluate(() => ({ label: S.me.loc.label, src: S.me.loc.source, lat: S.me.loc.lat }));
  ok(typed.label === "Bainbridge Island" && typed.src === "manual" && Math.abs(typed.lat - 47.63) < 0.01,
     "a town that isn't in the list can be found and picked", JSON.stringify(typed));

  ok(errors.length === 0, "no errors", errors.join(" | "));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
