/*  THE RECORDING PICKER, on posts and the radio, with real files.

    Stella, 26 Dec: "go to the posts feature and add that same video
    cropping tool for the videos and audio tracks that people upload.
    do the same for the radio. this is so that all tracks can respect
    the upload limit for file size. give it the same interface as for
    the 'stories' feature. bias for quality not speed."

    So every check here is about one of three promises:

      THE SAME INTERFACE  - the radio and a track post use the jam
        card's own recording box (.cm-rec, .cm-recrow, .cm-play,
        Change, "Choose a different part"), and "Choose the part"
        opens EVERY time a file is picked, as it does for a story.

      THE LIMITS HOLD     - what comes out is never longer than the
        place allows and never bigger than storage takes.

      QUALITY             - keeping all of a file that already fits
        sends the ORIGINAL, byte for byte, with no re-encoding; and a
        different part is always cut from the original, never from a
        cut of a cut.

    Signed in (a fake server that records what it is sent), because
    the post has to carry the track's id to the server - which, until
    now, it never did.

    SHOTS=/folder saves screenshots. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const FIX = path.join(__dirname, "fixtures");
const PORT = 8171;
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
        if(n==="listening_now")return ok(0);
        return ok([]); },
       functions:{invoke:()=>ok(null)} },
  auth:{ session:()=>ok({session:{access_token:"x"}}), signOut:()=>ok({}), onChange:()=>{},
         sendEmailCode:()=>ok({}), verifyEmail:()=>ok({}), oauthReturn:()=>location.href },
  profile:{ mine:()=>ok(me), get:()=>ok(null), create:()=>ok(me), update:(p)=>ok(Object.assign({},me,p)),
            setLocation:()=>ok({}), photoUrl:p=>p?"/_m/"+p:null,
            setPhoto:()=>ok({photo_path:null}), clearPhoto:()=>ok({photo_path:null}),
            setBandPhoto:()=>ok({}), clearBandPhoto:()=>ok({}) },
  discover:{ find:()=>ok([]), swipe:()=>ok([{matched:false}]), connections:()=>ok([]),
             requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok([]) },
  chat:{ list:()=>ok([]), messages:()=>ok([]), send:()=>ok({}), dmWith:()=>ok("c1"),
         bandConversation:()=>ok("c2"), subscribe:()=>({}), unsubscribe:()=>{},
         watchPosts:()=>({}), markRead:()=>ok({}), people:()=>ok([]) },
  feed:{ posts:()=>ok(window.__feedRows||[]), upload:(b,k)=>{ window.__sent.media=(window.__sent.media||[]).concat([{type:b&&b.type,size:b&&b.size,kind:k}]); return ok("u1/posts/a."+(k==="video"?"mp4":"jpg")) },
         mediaUrl:p=>p?"/_m/"+p:null,
         comments:()=>ok([]), comment:()=>ok({}), deleteComment:()=>ok({}),
         subscribeComments:()=>({}), like:()=>ok([{like_count:1}]), likers:()=>ok([]),
         post:()=>ok({}), remove:()=>ok(null), edit:()=>ok(true) },
  bands:{ mine:()=>ok([]), roster:()=>ok([]), schedule:()=>ok([]), create:()=>ok("b1"),
          join:()=>ok(true), leave:()=>ok(true), addEvent:()=>ok("e1"), cancelEvent:()=>ok(true),
          schedule_mine:()=>ok([]), gigsNearMe:()=>ok([]), page:()=>ok([]), askToJoin:()=>ok("s"),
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

  /* ================================================================ */
  console.log("\n1. JAMMY RADIO: THE JAM CARD'S BOX");
  {
    await p.evaluate(() => openUpload()); await p.waitForTimeout(350);
    const ui = await p.evaluate(() => ({
      box: !!document.querySelector("#up-rp .cm-rec"),
      add: (document.querySelector("#up-add") || {}).textContent,
      rec: !!document.querySelector("#up-rec"),
      note: (document.querySelector("#up-rp .cm-note") || {}).textContent || "",
      oldInput: !!document.querySelector("label[for=up-f]"),
      key: document.querySelector("#up-k").value, bpm: document.querySelector("#up-b").value,
      lab: (document.querySelector("#sheetbody .cm-lab") || {}).textContent }));
    ok(ui.box && /Add a recording or a video/.test(ui.add || ""), "the radio's sheet has the jam card's recording box and button", JSON.stringify(ui));
    ok(ui.rec, "and still lets you record one there and then");
    ok(/6 minutes/.test(ui.note), "the note says how much the radio takes", ui.note);
    ok(ui.key === "" && ui.bpm === "", "key and tempo are no longer filled in with somebody else's answer", JSON.stringify(ui));
    await shot("01-radio-empty");

    console.log("   a song that fits");
    await p.setInputFiles("#up-f", path.join(FIX, "song-2min.mp3"));
    await waitTrim(true);
    await p.waitForTimeout(700);
    let rd = await read();
    ok(!rd.closed && /keep all of it/.test(rd.say), "\"Choose the part\" opens even though it fits, as it does for a story", JSON.stringify(rd));
    await shot("02-radio-trimmer");
    await p.click("#tr-use");
    await waitTrim(false, 20000);
    await p.waitForFunction(() => !!upBlob, null, { timeout: 8000 }).catch(() => {});
    const kept = await p.evaluate(() => ({ type: upBlob && upBlob.type, size: upBlob && upBlob.size, dur: upDuration,
      row: (document.querySelector("#up-have") || {}).textContent || "", title: document.querySelector("#up-t").value,
      play: !!document.querySelector("#up-play.cm-play"), change: !!document.querySelector("#up-change"),
      part: (document.querySelector("#up-part") || {}).textContent }));
    ok(kept.type === "audio/mpeg" && kept.size === size("song-2min.mp3"),
       "keeping all of it sends the original, byte for byte - no re-encoding", JSON.stringify(kept));
    ok(Math.abs(kept.dur - 120000) < 1500, "with its real length", JSON.stringify(kept));
    ok(kept.play && kept.change && /Choose a different part/.test(kept.part || ""),
       "then the card's row: Listen, Change, and Choose a different part", JSON.stringify(kept));
    ok(/song-2min/.test(kept.row) && /2:00 plays/.test(kept.row), "the row names the file and how long it plays", kept.row);
    ok(kept.title === "song-2min", "and the title starts as the file's name, ready to edit", kept.title);
    await shot("03-radio-chosen");

    console.log("   a different part, from the original");
    await p.click("#up-part");
    await waitTrim(true);
    await p.waitForTimeout(600);
    rd = await read();
    ok(!rd.closed && Math.abs(rd.dur - 120) < 1, "Choose a different part opens the WHOLE original again", JSON.stringify(rd));
    await lengthTo(30);
    await p.click("#tr-use");
    await waitTrim(false, 30000);
    await p.waitForTimeout(400);
    const cut = await measure("upBlob");
    const row2 = await p.evaluate(() => document.querySelector("#up-have").textContent);
    ok(cut && Math.abs(cut.dur - 30) < 0.7 && /^audio\//.test(cut.type), "and what is kept is exactly the 30 seconds chosen", JSON.stringify(cut));
    ok(/0:00\u20130:30/.test(row2) && /0:30 plays/.test(row2), "the row says which part", row2);
    ok(await p.evaluate(() => document.querySelector("#up-t").value === "song-2min"), "a title somebody already has is left alone");

    console.log("   longer than the radio takes");
    await p.setInputFiles("#up-f", path.join(FIX, "song-7min.m4a"));
    await waitTrim(true);
    await p.waitForTimeout(800);
    rd = await read();
    ok(!rd.closed && /6:00 of 6:00/.test(rd.len) && /6 minutes/.test(rd.say), "a 7-minute song: up to 6 minutes for Jammy Radio", JSON.stringify(rd));
    await p.click("#tr-use");
    await waitTrim(false, 30000);
    await p.waitForTimeout(300);
    const six = await measure("upBlob");
    ok(six && Math.abs(six.dur - 360) < 1 && six.size < 46e6, "and the radio gets 6 minutes, inside the size limit", JSON.stringify(six));

    console.log("   a video: just its sound");
    await p.setInputFiles("#up-f", path.join(FIX, "withsound.mp4"));
    await waitTrim(true);
    await p.waitForTimeout(600);
    rd = await read();
    ok(!rd.closed && /just the sound/i.test(rd.say), "a video opens the chooser too, saying only the sound is kept", JSON.stringify(rd));
    await p.click("#tr-use");
    await waitTrim(false, 20000);
    await p.waitForTimeout(400);
    const snd = await measure("upBlob");
    const row3 = await p.evaluate(() => document.querySelector("#up-have").textContent);
    ok(snd && /^audio\//.test(snd.type) && !snd.w, "what the radio gets from a video is sound only", JSON.stringify(snd));
    ok(/Sound from withsound\.mp4/.test(row3), "and the row says where the sound came from", row3);

    console.log("   publishing");
    await p.fill("#up-t", "Porch take");
    await p.click("#up-go");
    await p.waitForTimeout(1500);
    const sent = await p.evaluate(() => window.__sent.tracks.slice(-1)[0] || null);
    ok(sent && /^audio\//.test(sent.type) && sent.title === "Porch take" && sent.durationMs > 2500 && sent.durationMs < 3500,
       "the radio receives the sound, the title and the length", JSON.stringify(sent));

    console.log("   recording one now");
    await p.evaluate(() => openUpload()); await p.waitForTimeout(300);
    await p.click("#up-rec");
    await p.waitForTimeout(1800);
    const during = await p.evaluate(() => ({ bar: document.querySelector("#up-recbar").style.display,
      t: document.querySelector("#up-rectime").textContent }));
    ok(during.bar === "flex" && /0:0[1-2]/.test(during.t), "Record shows the running clock", JSON.stringify(during));
    await shot("04-radio-recording");
    await p.click("#up-recstop");
    await p.waitForTimeout(800);
    const took = await p.evaluate(() => ({ type: upBlob && upBlob.type, dur: upDuration,
      row: (document.querySelector("#up-have") || {}).textContent || "" }));
    ok(/^audio\//.test(took.type || "") && took.dur > 1000, "a recording comes back as audio, timed by the clock", JSON.stringify(took));
    ok(/Recorded just now/.test(took.row), "in the same row as a file", took.row);
    await p.click("#up-part");
    await p.waitForTimeout(2500);
    const tr = await trimOpen();
    const why = await toastText();
    ok(tr, "and its count-in can be cut off with Choose a different part", "toast: " + why);
    if (tr) { await p.click("#tr-cancel"); await waitTrim(false); }
    const stillThere = await p.evaluate(() => !!upBlob && /Recorded just now/.test(document.querySelector("#up-have").textContent));
    ok(stillThere, "Cancel keeps the recording you had");
    await p.evaluate(() => document.querySelector("#sheet").classList.remove("on"));
  }

  /* ================================================================ */
  console.log("\n2. SHARE A TRACK: RECORDED HERE, ON THE PROFILE AND THE RADIO");
  {
    await p.evaluate(() => { window.__mine.length = 0; S.me.tracks = []; save(); composerForm("track", null) });
    await p.waitForTimeout(350);
    const ui = await p.evaluate(() => ({ box: !!document.querySelector("#cp-rp .cm-rec"),
      dead: /from your profile first/.test(document.querySelector("#sheetbody").textContent),
      sw: !!document.querySelector(".cp-trksrc"), go: document.querySelector("#cp-go").disabled }));
    ok(ui.box && !ui.dead, "no more \"add one from your profile first\": the recording is added right here", JSON.stringify(ui));
    ok(!ui.sw, "with nothing on the profile yet, there is no choice to make");
    await p.setInputFiles("#cp-rp-f", path.join(FIX, "song-2min.mp3"));
    await waitTrim(true);
    await p.waitForTimeout(600);
    const rd = await read();
    ok(!rd.closed && /a track|keep all/.test(rd.say), "Choose the part opens", JSON.stringify(rd));
    await lengthTo(45);
    await p.click("#tr-use");
    await waitTrim(false, 30000);
    await p.waitForTimeout(500);
    const st = await p.evaluate(() => ({ row: (document.querySelector("#cp-rp-have") || {}).textContent || "",
      title: document.querySelector("#cp-ttitle").value,
      prev: (document.querySelector("#cp-preview .media .t b") || {}).textContent || "",
      go: document.querySelector("#cp-go").disabled }));
    ok(/0:00\u20130:45/.test(st.row), "the box shows the part chosen", st.row);
    ok(st.title === "song-2min" && st.prev === "song-2min", "the title fills in, and How it will look shows the track", JSON.stringify(st));
    ok(st.go === false, "a track needs no words to be posted", JSON.stringify(st));
    await p.fill("#cp-ttitle", "Tuesday Groove");
    await p.fill("#cp-tkey", "E minor");
    await p.fill("#cp-tbpm", "96");
    await p.waitForTimeout(150);
    ok(await p.evaluate(() => /Tuesday Groove/.test(document.querySelector("#cp-preview").textContent)
                          && /E minor/.test(document.querySelector("#cp-preview").textContent)), "the preview follows what you type");
    await shot("05-track-post");
    await p.click("#cp-go");
    await p.waitForFunction(() => window.__sent.posts.length > 0, null, { timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(400);
    const sent = await p.evaluate(() => ({ track: window.__sent.tracks.slice(-1)[0], post: window.__sent.posts.slice(-1)[0] }));
    ok(sent.track && sent.track.title === "Tuesday Groove" && sent.track.key === "E minor" && sent.track.bpm === 96,
       "the track is uploaded with its title, key and tempo", JSON.stringify(sent.track));
    ok(sent.track && Math.abs(sent.track.durationMs - 45000) < 900 && sent.track.size < 46e6,
       "45 seconds of it, inside the size limit", JSON.stringify(sent.track));
    ok(sent.post && sent.post.p_tag === "track" && sent.post.p_track_id === sent.track.id,
       "and the post carries THAT track's id - before, every track post sent none", JSON.stringify(sent.post));
    ok(sent.post && sent.post.p_body === "", "with no stand-in \"\u2026\" as its words", JSON.stringify(sent.post && sent.post.p_body));
  }

  /* ================================================================ */
  console.log("\n3. A RECORDING PICKED FOR ANY OTHER POST BECOMES A TRACK POST");
  {
    await p.evaluate(() => composerForm("note", null)); await p.waitForTimeout(300);
    await p.fill("#cp-text", "New one from last night");
    await p.setInputFiles("#cp-file", path.join(FIX, "tone.mp3"));
    await waitTrim(true);
    await p.waitForTimeout(500);
    const now = await p.evaluate(() => ({ h: document.querySelector("#sheetbody h2").textContent,
      txt: document.querySelector("#cp-text").value, trim: !!document.querySelector("#trimmer"),
      sw: !!document.querySelector(".cp-trksrc") }));
    ok(/Share a track/.test(now.h) && now.txt === "New one from last night" && now.trim,
       "it turns into Share a track, keeps the words, and opens Choose the part", JSON.stringify(now));
    ok(now.sw, "and with a track already on the profile, New recording / One of yours appears");
    await p.click("#tr-use");
    await waitTrim(false, 20000);
    await p.waitForTimeout(300);
    const kept = await p.evaluate(() => (document.querySelector("#cp-rp-have") || {}).textContent || "");
    ok(/tone\.mp3/.test(kept), "the recording is in the box", kept);
    await p.click(".cp-trksrc [data-src=mine]");
    await p.waitForTimeout(150);
    const mine = await p.evaluate(() => ({ newHidden: document.querySelector("#cp-newtrk").hidden,
      sel: !document.querySelector("#cp-mytrk").hidden, opt: document.querySelector("#cp-trk option").textContent }));
    ok(mine.newHidden && mine.sel && mine.opt === "Tuesday Groove", "One of yours shows the tracks already up", JSON.stringify(mine));
    await p.click("#cp-go");
    await p.waitForTimeout(1200);
    const sent = await p.evaluate(() => ({ n: window.__sent.tracks.length, post: window.__sent.posts.slice(-1)[0] }));
    ok(sent.n === 2 && sent.post.p_track_id === "t10", "sharing one of yours uploads nothing new and points at it", JSON.stringify(sent));

    /*  On "One of yours", a recording dropped in the photo box must
        not vanish into the hidden New recording section. */
    await p.evaluate(() => composerForm("track", null)); await p.waitForTimeout(300);
    await p.click(".cp-trksrc [data-src=mine]");
    await p.setInputFiles("#cp-file", path.join(FIX, "tone.mp3"));
    await waitTrim(true);
    const back = await p.evaluate(() => ({ trim: !!document.querySelector("#trimmer"),
      newShown: !document.querySelector("#cp-newtrk").hidden,
      on: (document.querySelector(".cp-trksrc .on") || {}).dataset.src }));
    ok(back.trim && back.newShown && back.on === "new", "a recording picked while on One of yours switches to New recording", JSON.stringify(back));
    await p.click("#tr-cancel"); await waitTrim(false);
  }

  /* ================================================================ */
  console.log("\n4. A VIDEO POST: CHOOSE THE PART EVERY TIME");
  {
    await p.evaluate(() => composerForm("note", null)); await p.waitForTimeout(300);
    await p.setInputFiles("#cp-file", path.join(FIX, "withsound.mp4"));
    await waitTrim(true);
    await p.waitForTimeout(600);
    const rd = await read();
    ok(!rd.closed && rd.video, "even a 3-second video opens Choose the part, with its picture", JSON.stringify(rd));
    await shot("06-video-trimmer");
    await p.click("#tr-use");
    await waitTrim(false, 20000);
    await p.waitForFunction(() => !!document.querySelector("#cp-mediaprev .attached"), null, { timeout: 15000 }).catch(() => {});
    const att = await p.evaluate(() => { const f = [...ATTACHED.values()].pop(); return { size: f && f.size, type: f && f.type,
      again: (document.querySelector("#cp-trim") || {}).textContent || "" } });
    ok(att.size === size("withsound.mp4"), "keeping all of a video that fits attaches the original, untouched", JSON.stringify(att));
    ok(/Choose a different part/.test(att.again), "and offers Choose a different part, as a story does", JSON.stringify(att));
    await shot("07-video-attached");

    console.log("   a longer video, cut");
    await p.setInputFiles("#cp-file", path.join(FIX, "portrait-90s.mp4"));
    await waitTrim(true);
    await p.waitForTimeout(700);
    await lengthTo(20);
    await p.click("#tr-use");
    await waitTrim(false, 90000);
    await p.waitForFunction(() => /0:00\u20130:20/.test((document.querySelector("#cp-mediaprev") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
    const v = await measure("[...ATTACHED.values()].pop()");
    const info = await p.evaluate(() => document.querySelector("#cp-mediaprev").textContent);
    ok(v && v.type === "video/mp4" && Math.abs(v.dur - 20) < 0.8 && v.h > v.w, "20 seconds, still upright, as an MP4", JSON.stringify(v));
    ok(/0:00\u20130:20/.test(info), "and the attachment says which part", info.replace(/\s+/g, " "));
    await p.evaluate(() => document.querySelector("#sheet").classList.remove("on"));
  }

  /* ================================================================ */
  console.log("\n5. A TRACK POST IN THE FEED PLAYS ITS OWN TRACK");
  {
    await p.evaluate(async () => {
      window.__feedRows = [{ id: "px", author_id: "u7", author_name: "Ravi Menon", author_handle: "ravi",
        author_city: "Boston", body: "Second take is the one", tag: "track", fields: {}, track_id: "tB",
        created_at: new Date().toISOString(), like_count: 0, comment_count: 0 }];
      feedTab = "all"; go("feed");
      feedCursor = null; feedCursorId = null; feedEnd = false; feedLoading = false;
      await loadFeed();
    });
    const first = await p.evaluate(() => (document.querySelector("#feed .post .media .t b") || {}).textContent || "");
    ok(/Finding the track/.test(first) || /Basement Waltz/.test(first), "while it is being looked up, the space is held", first);
    await p.waitForTimeout(700);
    const after = await p.evaluate(() => ({ t: (document.querySelector("#feed .post .media .t") || {}).textContent || "",
      btn: (document.querySelector("#feed .post .pbtn[data-track]") || {}).getAttribute ? document.querySelector("#feed .post .pbtn[data-track]").getAttribute("data-track") : null }));
    ok(/Basement Waltz/.test(after.t) && !/Porch Song/.test(after.t),
       "it shows the track it was posted with - not the author's first one", JSON.stringify(after));
    ok(after.btn === "u7|1", "and its play button plays that one", JSON.stringify(after));
    /*  The feed is rebuilt from fresh rows on every refresh, which
        replaces each author's stored copy. The track must survive. */
    await p.evaluate(async () => { feedCursor = null; feedCursorId = null; feedEnd = false; feedLoading = false; await loadFeed(); });
    await p.waitForTimeout(500);
    const again = await p.evaluate(() => (document.querySelector("#feed .post .media .t") || {}).textContent || "");
    ok(/Basement Waltz/.test(again), "and still does after the feed refreshes", again);
    await shot("08-feed-track");
  }

  ok(errors.length === 0, "no errors anywhere along the way" + (errors[0] ? " \u2014 " + errors.join(" | ") : ""));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
