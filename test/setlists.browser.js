/*  Setlists on a band's practices and gigs: adding, pasting a list,
    reordering, copying an old one, two people saving at once, stage
    view - and nobody outside the band ever sees one.

    Stella, 29 Dec: "make it possible for a band to add a setlist
    feature to their gig and practice scheduling. setlists should be
    private visible to members only even for the gig part though
    other gig details can be public"

    The database half (who can read and write) runs on a real Postgres
    in setlists.pg.js. This is the app's half. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const PORT = 8151;
const SHOTS = process.env.SHOTS || "";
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
          addEvent:(b,ev)=>{ window.__sent.add=(window.__sent.add||[]).concat([{b,ev}]);
            window.__schedule=(window.__schedule||[]).concat([{id:"e-new",kind:ev.kind,starts_at:ev.startsAt,ends_at:null,place:ev.place,
              address:ev.address,note:ev.note,visibility:ev.visibility,mine:true,lat:null,lng:null,setlist:null,setlist_at:null,setlist_by:null}]);
            return ok("e-new"); },
          saveSetlist:(id,songs,base,force)=>{ window.__sent.setlist=(window.__sent.setlist||[]).concat([{id,songs,base,force}]);
            if(window.__conflictOnce){ window.__conflictOnce=false;
              return Promise.resolve({data:null,error:{message:"Someone in the band changed this setlist while you were editing it. Press Save again to replace their version with yours.",code:"P0409"}}); }
            const at=songs.length?"2026-12-30T10:00:00.123456+00:00":null;
            (window.__schedule||[]).forEach(r=>{ if(r.id===id){ r.setlist=songs.length?songs:null; r.setlist_at=at; r.setlist_by=songs.length?"Stella Saleh":null; } });
            return ok([{song_count:songs.length,saved_at:at}]); },
          recentSetlists:(b)=>{ window.__calls.push("recentSetlists"); return ok([
            {event_id:"old1",kind:"gig",starts_at:"2026-11-14T02:00:00Z",place:"Great Scott",
             songs:[{t:"Old Opener",k:"E"},{t:"Second One"},{t:"Closer",n:"big ending"}]}]); },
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
  await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false,joined:["b1"]}))}catch(e){}`);
  const SCHED = JSON.stringify([
    { id: "e1", kind: "practice", starts_at: inDays(1, 19), ends_at: null, place: "Kai's basement", address: "Kai's basement",
      note: null, visibility: "members", mine: true, lat: null, lng: null, setlist: null, setlist_at: null, setlist_by: null },
    { id: "e2", kind: "gig", starts_at: inDays(3, 21), ends_at: null, place: "Lizard Lounge", address: null,
      note: null, visibility: "public", mine: true, lat: 42.3807, lng: -71.1197,
      setlist: [{ t: "Night Bus", k: "F", n: "count in x4" }, { t: "Porch Song" }, { t: "Basement Waltz", k: "D minor" }],
      setlist_at: "2026-12-29T18:00:00.654321+00:00", setlist_by: "Kai" },
  ]);
  await ctx.addInitScript(`window.__schedule=${SCHED};`);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`http://localhost:${PORT}/index.html`);
  await p.waitForTimeout(1500);
  await p.evaluate(`window.__schedule=${SCHED}`);

  const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + ".png") }); };
  const openBandPage = async () => { await p.evaluate(() => { bandDetailLoaded = {}; viewingBand = null; openBand("b1"); }); await p.waitForTimeout(700); };
  const tapRow = async (re) => { await p.evaluate((src) => [...document.querySelectorAll("#bandview .evrow")].find(r => new RegExp(src).test(r.innerText)).click(), re); await p.waitForTimeout(300); };
  const titles = () => p.evaluate(() => [...document.querySelectorAll("#sl-list .sl-t")].map(i => i.value));

  console.log("\n1. THE BAND PAGE");
  await openBandPage();
  const page1 = await p.evaluate(() => ({
    rows: [...document.querySelectorAll("#bandview .evrow")].map(r => r.innerText.replace(/\s+/g, " ")),
    priv: [...document.querySelectorAll("#bandview .privnote")].map(x => x.innerText).join(" ") }));
  ok(page1.rows.some(r => /Lizard/.test(r) && /3 songs/.test(r)), "a date with a setlist says how many songs", JSON.stringify(page1.rows));
  ok(page1.rows.some(r => /basement/.test(r) && !/songs/.test(r)), "a date without one says nothing about it", JSON.stringify(page1.rows));
  ok(/setlists/.test(page1.priv), "the privacy line says setlists stay in the band", page1.priv);

  console.log("\n2. A GIG'S SHEET SHOWS ITS SETLIST");
  await tapRow("Lizard");
  const gs = await p.evaluate(() => ({
    songs: [...document.querySelectorAll(".setpeek li")].map(l => l.innerText.replace(/\s+/g, " ")),
    head: (document.querySelector(".sethead") || {}).innerText || "",
    by: (document.querySelector(".setby") || {}).innerText || "",
    edit: (document.querySelector("#ev-setlist") || {}).textContent, stage: !!document.querySelector("#ev-stage"),
    pub: /Public/.test(document.querySelector("#sheetbody").innerText) }));
  ok(gs.songs.length === 3 && /Night Bus/.test(gs.songs[0]) && /F$/.test(gs.songs[0]) && /count in x4/.test(gs.songs[0]),
     "every song is listed in order, with its key and note", JSON.stringify(gs.songs));
  ok(/Band only/i.test(gs.head) && gs.pub, "it's marked band-only on a gig that is public", gs.head);
  ok(/Saved by Kai/.test(gs.by), "and says who saved it", gs.by);
  ok(gs.edit === "Edit setlist" && gs.stage, "with Edit setlist and Stage view", JSON.stringify(gs));
  await shot("1-gig-sheet");

  console.log("\n3. EDITING: TYPE, PASTE, REORDER, REMOVE");
  await p.click("#ev-setlist"); await p.waitForTimeout(250);
  ok(JSON.stringify(await titles()) === '["Night Bus","Porch Song","Basement Waltz"]', "the editor opens with the songs as they are", JSON.stringify(await titles()));
  ok(/even though the gig is public/.test(await p.evaluate(() => document.querySelector(".sl-priv").innerText)), "and reminds you only the band sees it");
  await p.fill("#sl-new", "Lagos Bus Stop"); await p.press("#sl-new", "Enter"); await p.waitForTimeout(100);
  ok((await titles()).slice(-1)[0] === "Lagos Bus Stop" && await p.evaluate(() => document.querySelector("#sl-new").value === ""),
     "typing a song and pressing Enter adds it and clears the box");
  await p.evaluate(() => { const t = document.querySelector("#sl-new"); t.value = "1. Sunday Shoes\n2) 99 Problems\n- Encore Jam\n\n"; t.dispatchEvent(new Event("input", { bubbles: true })); });
  await p.waitForTimeout(100);
  const pasted = await titles();
  ok(JSON.stringify(pasted.slice(-3)) === '["Sunday Shoes","99 Problems","Encore Jam"]', "pasting a numbered list adds one song per line, numbers taken off (but not a 99 in a title)", JSON.stringify(pasted));
  // move Encore Jam up twice
  await p.evaluate(() => [...document.querySelectorAll("#sl-list .sl-row")].slice(-1)[0].querySelector(".sl-up").click());
  await p.waitForTimeout(60);
  ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains("sl-up")), "after moving, focus stays on the move button so you can keep going");
  await p.evaluate(() => document.activeElement.click()); await p.waitForTimeout(60);
  const moved = await titles();
  ok(moved.indexOf("Encore Jam") === 4 && moved.indexOf("Sunday Shoes") === 5, "the arrows move a song up the list", JSON.stringify(moved));
  // key on the moved song, then remove Porch Song
  await p.evaluate(() => { const k = document.querySelectorAll("#sl-list .sl-k")[4]; k.value = "A"; k.dispatchEvent(new Event("input", { bubbles: true })); });
  await p.evaluate(() => document.querySelectorAll("#sl-list .sl-x")[1].click()); await p.waitForTimeout(60);
  const now = await titles();
  ok(!now.includes("Porch Song") && now.length === 6, "× takes a song out", JSON.stringify(now));
  ok(/6 songs/.test(await p.evaluate(() => document.querySelector("#sl-count").innerText)), "the count keeps up");
  const wide = await p.evaluate(() => { const s = document.querySelector("#sheetbody"); return [s.scrollWidth, s.clientWidth]; });
  ok(wide[0] <= wide[1] + 1, "nothing in the editor runs off the side of a phone", JSON.stringify(wide));
  await shot("2-editor");
  // a song typed but not added still counts on Save
  await p.fill("#sl-new", "Last Call");
  await p.click("#sl-save"); await p.waitForTimeout(500);
  const sent = await p.evaluate(() => window.__sent.setlist && window.__sent.setlist[0]);
  ok(sent && sent.id === "e2" && sent.base === "2026-12-29T18:00:00.654321+00:00" && sent.force === false,
     "Save sends that gig's setlist, with the version it started from", JSON.stringify(sent && { id: sent.id, base: sent.base, force: sent.force }));
  ok(sent && JSON.stringify(sent.songs) === JSON.stringify([{ t: "Night Bus", k: "F", n: "count in x4" }, { t: "Basement Waltz", k: "D minor" },
     { t: "Lagos Bus Stop" }, { t: "Encore Jam", k: "A" }, { t: "Sunday Shoes" }, { t: "99 Problems" }, { t: "Last Call" }]),
     "in the new order, with keys and notes, and the song still in the box", JSON.stringify(sent && sent.songs));
  const back = await p.evaluate(() => ({ songs: document.querySelectorAll(".setpeek li").length, edit: !!document.querySelector("#ev-setlist"),
    row: [...document.querySelectorAll("#bandview .evrow")].map(r => r.innerText.replace(/\s+/g, " ")).find(r => /Lizard/.test(r)) }));
  ok(back.songs === 7 && back.edit, "afterwards you're back on the gig, showing the new setlist", JSON.stringify(back));
  ok(/7 songs/.test(back.row || ""), "and the band page underneath is up to date", back.row);

  console.log("\n4. TWO PEOPLE SAVING AT ONCE");
  await p.click("#ev-setlist"); await p.waitForTimeout(200);
  await p.evaluate(() => { window.__conflictOnce = true; });
  await p.fill("#sl-new", "Extra"); await p.press("#sl-new", "Enter");
  await p.click("#sl-save"); await p.waitForTimeout(300);
  const c1 = await p.evaluate(() => ({ warn: document.querySelector("#sl-warn").hidden ? "" : document.querySelector("#sl-warn").innerText,
    btn: document.querySelector("#sl-save").textContent, open: !!document.querySelector("#sl-list"), last: window.__sent.setlist.slice(-1)[0] }));
  ok(/Someone else in the band saved this setlist/.test(c1.warn) && c1.open, "if a bandmate saved in between, you're told and nothing of yours is lost", c1.warn);
  ok(c1.last.base === "2026-12-30T10:00:00.123456+00:00", "(it sent the version from your last save, not the old one)", c1.last.base);
  ok(c1.btn === "Save mine instead", "the button says what pressing it again will do", c1.btn);
  await p.click("#sl-save"); await p.waitForTimeout(400);
  const c2 = await p.evaluate(() => window.__sent.setlist.slice(-1)[0]);
  ok(c2.force === true && c2.songs.slice(-1)[0].t === "Extra", "pressing it again saves yours on purpose", JSON.stringify({ force: c2.force }));

  console.log("\n5. STAGE VIEW");
  await p.click("#ev-stage"); await p.waitForTimeout(200);
  const sv = await p.evaluate(() => {
    const o = document.querySelector("#stageview"); if (!o) return null;
    const t = o.querySelector(".sv-t"); const r = o.getBoundingClientRect();
    return { n: o.querySelectorAll(".sv-song").length, size: parseFloat(getComputedStyle(t).fontSize),
      key: (o.querySelector(".sv-k") || {}).textContent, full: r.width >= 389 && r.height >= 843 };
  });
  ok(sv && sv.n === 8 && sv.full, "the whole setlist fills the screen", JSON.stringify(sv));
  ok(sv && sv.size >= 24 && sv.key === "F", "in big type, keys alongside", JSON.stringify(sv));
  await shot("3-stage");
  await p.evaluate(() => document.querySelector("#stageview .sv-song").click());
  ok(await p.evaluate(() => document.querySelector("#stageview .sv-song").classList.contains("played")
    && document.querySelector("#stageview .sv-song").getAttribute("aria-pressed") === "true"), "tapping a song marks it played");
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !document.querySelector("#stageview") && !!document.querySelector("#ev-stage")), "Escape closes it, back to the gig");

  console.log("\n6. A PRACTICE: START FROM A SETLIST YOU'VE USED");
  await openBandPage();
  await tapRow("basement");
  ok(await p.evaluate(() => document.querySelector("#ev-setlist").textContent === "Add a setlist" && !document.querySelector("#ev-stage")
    && /No setlist yet/.test(document.querySelector(".setbox").innerText)), "a date without one offers Add a setlist");
  await p.click("#ev-setlist"); await p.waitForTimeout(400);
  const from = await p.evaluate(() => ({ shown: !document.querySelector("#sl-fromwrap").hidden,
    opts: [...document.querySelectorAll("#sl-from option")].map(o => o.textContent), btn: !!document.querySelector("#sl-from-jp"),
    focus: document.activeElement && document.activeElement.id }));
  ok(from.shown && from.opts.some(o => /Lizard Lounge \(8 songs\)/.test(o)) && from.opts.some(o => /Great Scott \(3 songs\)/.test(o)),
     "it offers the band's other setlists, including past gigs", JSON.stringify(from.opts));
  ok(from.btn, "as one of Jammy's own dropdowns, not the phone's", JSON.stringify(from));
  ok(from.focus === "sl-new", "with the cursor ready in the song box");
  await p.evaluate(() => { const s = document.querySelector("#sl-from"); const i = [...s.options].findIndex(o => /Great Scott/.test(o.textContent)); s._jpSet ? s._jpSet(String(i - 1)) : (s.value = String(i - 1), s.dispatchEvent(new Event("change"))); });
  await p.waitForTimeout(150);
  ok(JSON.stringify(await titles()) === '["Old Opener","Second One","Closer"]', "picking one copies its songs in", JSON.stringify(await titles()));
  ok(await p.evaluate(() => document.querySelectorAll("#sl-list .sl-no")[2].value === "big ending"), "notes and all");
  // Back with changes asks first
  await p.click("#sl-back"); await p.waitForTimeout(80);
  ok(await p.evaluate(() => !!document.querySelector("#sl-list") && /aren't saved/.test(document.querySelector("#sl-warn").innerText)),
     "Back with unsaved changes warns once instead of throwing them away");
  await p.click("#sl-back"); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !!document.querySelector("#ev-setlist") && !document.querySelector("#sl-list")), "a second Back leaves without saving");
  ok(await p.evaluate(() => !(window.__sent.setlist || []).some(x => x.id === "e1")), "and nothing was sent");

  console.log("\n7. REMOVING A SETLIST");
  await openBandPage();
  await tapRow("Lizard");
  await p.click("#ev-setlist"); await p.waitForTimeout(200);
  await p.click("#sl-del"); await p.waitForTimeout(80);
  ok(await p.evaluate(() => /for everyone in the band/.test(document.querySelector("#sl-delbox").innerText)), "Remove asks first");
  await p.click("#sl-del-yes"); await p.waitForTimeout(400);
  const rm = await p.evaluate(() => ({ last: window.__sent.setlist.slice(-1)[0], add: (document.querySelector("#ev-setlist") || {}).textContent }));
  ok(rm.last.id === "e2" && rm.last.songs.length === 0, "and then sends an empty list, which removes it", JSON.stringify(rm.last));
  ok(rm.add === "Add a setlist", "the gig is back to having none", rm.add);

  console.log("\n8. ADDING A DATE, THEN WRITING ITS SETLIST");
  await p.evaluate(() => openAddEvent("b1")); await p.waitForTimeout(200);
  ok(await p.evaluate(() => /Only the band sees a setlist, even on a public gig/.test(document.querySelector("#sheetbody").innerText)), "the add sheet offers a setlist and says who sees it");
  await p.selectOption("#ne-type", "practice");
  await p.fill("#ne-place", "Sound Museum");
  await p.click("#ne-slnext");
  ok(await p.evaluate(() => document.querySelector("#ne-slnext").getAttribute("aria-pressed") === "true"), "Write the setlist after adding switches on");
  await p.click("#ne-go"); await p.waitForTimeout(900);
  const after = await p.evaluate(() => ({ h: (document.querySelector("#sheetbody h2") || {}).textContent, list: !!document.querySelector("#sl-list"),
    sub: (document.querySelector("#sheetbody .dimtext") || {}).innerText || "" }));
  ok(after.h === "Setlist" && after.list && /Sound Museum/.test(after.sub), "adding the practice goes straight to its setlist", JSON.stringify(after));
  await p.fill("#sl-new", "Scales"); await p.press("#sl-new", "Enter");
  await p.click("#sl-save"); await p.waitForTimeout(400);
  const newSl = await p.evaluate(() => window.__sent.setlist.slice(-1)[0]);
  ok(newSl.id === "e-new" && newSl.base === null && newSl.songs[0].t === "Scales", "and saves it to the new date", JSON.stringify(newSl));

  console.log("\n9. SOMEONE OUTSIDE THE BAND");
  await p.evaluate(`window.__schedule=${SCHED}`);
  await p.evaluate(() => { S.joined = []; save(); });
  await openBandPage();
  const out = await p.evaluate(() => ({ text: document.querySelector("#bandview").innerText,
    rows: [...document.querySelectorAll("#bandview .evrow")].map(r => r.tagName + ":" + r.innerText.replace(/\s+/g, " ")) }));
  ok(out.rows.length === 1 && /Lizard/.test(out.rows[0]) && /^A:/.test(out.rows[0]), "they see the public gig (as directions), not the practice", JSON.stringify(out.rows));
  ok(!/Night Bus|Porch Song|Basement Waltz|songs|SETLIST/i.test(out.text), "and not one word of its setlist, even if it reached the phone", out.text.slice(0, 300));
  await p.evaluate(() => { S.joined = ["b1"]; save(); });

  console.log("\n10. THE SIGNED-OUT TOUR");
  ok(await p.evaluate(() => { const b = BANDS.find(x => x.id === "b2"); return evSetlist(b.events.find(e => e.id === "e3")).length === 6; }),
     "the demo band's Lilypad gig has a setlist to show");

  ok(errors.length === 0, "no errors on the page", errors.join(" | "));
  await browser.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
