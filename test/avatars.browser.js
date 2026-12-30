const FAKE = `
window.__calls=[]; window.__sent={posts:[],tracks:[]};
const ok=(d)=>Promise.resolve({data:d,error:null});
const me={id:"u1",display_name:"Stella Saleh",handle:"stella",city:"Boston",
  instruments:["Trumpet"],genres:["Indie"],looking_for:"",bio:"hi",photo_path:null,
  rehearsal_days:[],has_location:true,remote_ok:true,is_banned:false,photo_path:"u1/me.jpg",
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
  discover:{ find:()=>ok([{id:"u7",display_name:"Sophia Reyes",handle:"sophia",city:"Cambridge",instruments:["Drums"],genres:["Indie","Soul"],
            looking_for:"A horn section",bio:"Drummer, twelve years. Looking for horns for a soul project.",is_remote:false,photo_path:"u7/them.jpg",miles:2.4,fit:88,shared_genres:["Indie"],they_need_me:["Trumpet"]}]), swipe:()=>ok([{matched:false}]),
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
          requests:()=>ok([{request_id:"q1",band_id:"b1",band_name:"The Flamingos",user_id:"u7",display_name:"Sophia Reyes",handle:"sophia",photo_path:"u7/them.jpg",instruments:["Drums"],role_label:"Drums",note:"Saw your gig at the Lilypad",asked_at:new Date().toISOString()}]), requestCount:()=>ok(1), answerRequest:()=>ok(true),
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

/*  PROFILE PICTURES, EVERYWHERE THEY APPEAR.

    Stella, 29 Dec, with a screenshot of the "Your card" circle: "this is
    completely wrong. this is not how a profile picture is supposed to
    look. fix this IMMEDIATELY. ive asked multiple times."

    The circle drew your photo shrunk inside a dashed empty-slot ring.
    Checking every other place a photo should be found two more: Discover
    never showed anyone's photo (initials only), and people asking to
    join your band showed as small initials although their photo is sent.
    This test signs in as somebody with a photo, meets somebody else with
    one, and looks at each place. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const PORT = 8163;
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); } else { fail++; console.log("  ✗ " + w + (e ? "\n      " + e : "")); } };
/* a tiny square "photo" so nothing depends on a file */
const PHOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAGklEQVR4nGP4z8BAEsI/DQYGBgYGBgYGBgAAMoYB/wVWDeMAAAAASUVORK5CYII=", "base64");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
(async () => {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    if (u === "/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE); return; }
    if (u.startsWith("/_m/")) { res.writeHead(200, { "Content-Type": "image/png" }); res.end(PHOTO); return; }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(u)] || "application/octet-stream" }); res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/supabase\.co|fonts\.g/, r => r.abort());
  await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false,joined:["b1"]}))}catch(e){}`);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`http://localhost:${PORT}/index.html`);
  await p.waitForTimeout(1500);

  /*  Every photo on the screen, measured: it must sit exactly in its
      circle - same position, same size - and the picture must fill it.
      A stray style that shifts or shrinks one shows up here. */
  const misplaced = () => p.evaluate(() => [...document.querySelectorAll(".avstack")].filter(s => s.getBoundingClientRect().width > 0).map(s => {
    const par = s.parentElement, pr = par.getBoundingClientRect(), cs = getComputedStyle(par), r = s.getBoundingClientRect();
    const bl = parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), bt = parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
    const W = pr.width - bl - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight), H = pr.height - bt - parseFloat(cs.borderBottomWidth) - parseFloat(cs.paddingBottom);
    const img = s.querySelector("img"), ir = img && img.getBoundingClientRect();
    const off = Math.max(Math.abs(r.left - pr.left - bl), Math.abs(r.top - pr.top - bt), Math.abs(r.width - W), Math.abs(r.height - H),
      ir ? Math.max(Math.abs(ir.left - r.left), Math.abs(ir.top - r.top), Math.abs(ir.width - r.width), Math.abs(ir.height - r.height)) : 0);
    return off > 1 ? { in: (par.closest("[id]") || {}).id, cls: String(par.className), off: Math.round(off * 10) / 10 } : null;
  }).filter(Boolean));
  console.log("\n1. YOUR CARD, BEFORE YOU HAVE ONE");
  await p.evaluate(() => { go("feed"); CARDS = []; renderStories(); });
  await p.waitForTimeout(500);
  const me = await p.evaluate(() => {
    const st = document.querySelector("#stories .story.me"), ring = st.querySelector(".ring"), av = ring.querySelector(".av");
    const img = av.querySelector("img"), cs = getComputedStyle(ring), r = ring.getBoundingClientRect(), a = av.getBoundingClientRect();
    const other = document.createElement("div");
    return { border: cs.borderTopStyle + " " + cs.borderTopWidth, bg: cs.backgroundImage, img: !!img && /me\.jpg/.test(img.getAttribute("src")),
      loaded: !!img && img.complete && img.naturalWidth > 0, avSize: Math.round(a.width), ringSize: Math.round(r.width),
      plus: !!st.querySelector(".plus"), label: st.querySelector(":scope > span").textContent };
  });
  ok(me.img && me.loaded, "your circle shows your photo", JSON.stringify(me));
  ok(/^none/.test(me.border) && me.bg === "none", "with no dashed outline and no ring around it", JSON.stringify(me));
  ok(me.plus && me.label === "Your card", "and the + to make a card", JSON.stringify(me));
  const off1 = await misplaced();
  ok(off1.length === 0, "the photo sits exactly in its circle, not pushed down or shrunk", JSON.stringify(off1));

  console.log("\n2. YOUR CARD, ONCE YOU HAVE ONE, NEXT TO SOMEBODY ELSE'S");
  await p.evaluate(() => { CARDS = [{ id: "c1", author: "u1", own: true, name: "Stella Saleh", createdAt: new Date().toISOString(), avatarPath: "u1/me.jpg" },
    { id: "c2", author: "u7", own: false, name: "Sophia Reyes", createdAt: new Date().toISOString(), avatarPath: "u7/them.jpg" }]; renderStories(); });
  await p.waitForTimeout(500);
  const both = await p.evaluate(() => [...document.querySelectorAll("#stories .story")].map(st => {
    const ring = st.querySelector(".ring"), a = ring.querySelector(".av").getBoundingClientRect();
    return { ring: getComputedStyle(ring).backgroundImage !== "none", av: Math.round(a.width), img: !!ring.querySelector("img") }; }));
  ok(both.length === 2 && both.every(x => x.ring && x.img), "both have the coloured ring, around their photos", JSON.stringify(both));
  ok(both[0].av === both[1].av && both[0].av === me.avSize, "and every photo in the row is the same size, yours included", JSON.stringify({ both, before: me.avSize }));
  const off2 = await misplaced();
  ok(off2.length === 0, "and every photo in the row sits exactly in its ring", JSON.stringify(off2));
  await p.evaluate(() => { CARDS = []; renderStories(); });

  console.log("\n3. DISCOVER SHOWS THEIR PHOTO");
  await p.evaluate(() => go("disc"));
  await p.waitForTimeout(1300);
  const d = await p.evaluate(() => {
    const h = document.querySelector("#deck .dcard .hero"), fg = h && h.querySelector(".hfg"), ph = h && h.querySelector(".hphoto");
    const info = document.querySelector("#deck .dcard .info");
    const pr = ph && ph.getBoundingClientRect(), ir = info && info.getBoundingClientRect();
    return { photo: !!fg && /them\.jpg/.test(fg.getAttribute("src")), fit: fg && getComputedStyle(fg).objectFit,
      initialsHidden: !!h && getComputedStyle(h.querySelector("svg")).visibility === "hidden",
      photoEnds: pr && Math.round(pr.bottom), infoStarts: ir && Math.round(ir.top) };
  });
  ok(d.photo, "the card shows the person's photo, not their initials", JSON.stringify(d));
  ok(d.fit === "contain" && d.photoEnds <= d.infoStarts + 1, "the whole photo, nothing cut off and nothing under the name panel", JSON.stringify(d));
  ok(d.initialsHidden, "the initials stay hidden while it loads, so nothing flashes", JSON.stringify(d));
  await p.evaluate(() => { const i = document.querySelector("#deck .dcard .hfg"); i.dispatchEvent(new Event("error")); });
  ok(await p.evaluate(() => { const h = document.querySelector("#deck .dcard .hero"); return !h.querySelector(".hphoto") && getComputedStyle(h.querySelector("svg")).visibility === "visible"; }),
     "a photo that fails to load falls back to the initials, never a broken image");

  console.log("\n4. SOMEBODY ASKING TO JOIN YOUR BAND");
  await p.evaluate(() => go("chats"));
  await p.waitForTimeout(1300);
  const q = await p.evaluate(() => { const r = document.querySelector(".reqrow"); const i = r && r.querySelector(".av img"); return { row: !!r, img: !!i && /them\.jpg/.test(i.getAttribute("src")) }; });
  ok(q.row && q.img, "their photo is shown, not small initials", JSON.stringify(q));
  const off4 = await misplaced();
  ok(off4.length === 0, "every photo on the Chats screen sits exactly in its circle", JSON.stringify(off4));

  console.log("\n5. YOUR PROFILE");
  await p.evaluate(() => go("you"));
  await p.waitForTimeout(800);
  const y = await p.evaluate(() => { const a = document.querySelector("#me-av"), cs = getComputedStyle(a), img = a.querySelector("img");
    const ar = a.getBoundingClientRect(), ir = img && img.getBoundingClientRect();
    return { border: cs.borderTopWidth, img: !!img, gap: ir ? Math.round(ir.left - ar.left) : null }; });
  ok(y.img && y.border === "0px" && y.gap === 0, "your photo fills its circle: no gap and no second ring", JSON.stringify(y));
  const off5 = await misplaced();
  ok(off5.length === 0, "every photo on your profile sits exactly in its circle", JSON.stringify(off5));
  await p.evaluate(() => openProfile("u7"));
  await p.waitForTimeout(900);
  const off6 = await misplaced();
  ok(off6.length === 0 && await p.evaluate(() => !!document.querySelector("#sheetbody .avstack img")),
     "and on somebody else's profile", JSON.stringify(off6));

  ok(errors.length === 0, "no errors on the page", errors.join(" | "));
  await browser.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
