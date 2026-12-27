/*  Three ways onto Jammy Radio, and the radio keeps the sound.

    Stella: "i want to be able to upload a recorded AUDIO ONLY
    snippet, upload an audio file, or upload a video from my camera
    roll that will only have its audio available to listen to for
    the radio."

    So: three routes in, one kind of thing out. A real browser with
    real files, because the thing being tested is a browser decoding
    an mp4's audio lane — jsdom has no AudioContext and would prove
    nothing at all.

    It also checks the way IN is reachable. The upload button used to
    exist only inside the radio's empty state, so the moment anybody
    got one track onto the chart the way to add another disappeared
    from the screen. That is how Stella ended up with no option to
    upload at all.
*/
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const FIX = path.join(__dirname, "fixtures");
const PORT = 8163;

/*  upBlob and upDuration are read as BARE names, never as
    window.upBlob. A top-level `let` in a classic script is a lexical
    binding, not a property of window — reading it through window
    gives undefined, and the first version of this file failed four
    assertions that way while the app was working correctly. */
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); }
                          else { fail++; console.log("  ✗ " + w + (e ? "\n      " + e : "")); } };

const CHART = `[
  {"track_id":"t1","title":"Kitchen Demo","owner_id":"u5","key":"A minor","bpm":104,
   "plays":3,"listeners":2,"score":3.3,"owner_name":"Ragtime Kid","owner_handle":"ragtime",
   "owner_city":"Boston","audio_path":"u5/tracks/a.mp3","duration_ms":9000}
]`;

const FAKE = `
window.__calls=[]; window.__sent={};
const ok=(d)=>Promise.resolve({data:d,error:null});
const me={id:"u1",display_name:"Sophia Saleh",handle:"sophia",city:"Boston",
  instruments:["Guitar"],genres:["Indie"],looking_for:"",bio:"hi",photo_path:null,
  rehearsal_days:[],has_location:true,remote_ok:true,is_banned:false,
  terms_agreed_at:new Date().toISOString()};
window.__api={
  /*  The chart comes through sb.rpc("weekly_chart"), NOT through
      radio.chart — DB.weeklyChart calls the RPC directly. A fake
      that answered radio.chart and returned [] here left the radio
      in its empty state, where the OLD upload button still lives,
      so the regression test passed while testing nothing. */
  sb:{ rpc:(n,a)=>{ window.__calls.push("rpc:"+n);
        if(n==="weekly_chart")return ok(${CHART});
        if(n==="listening_now")return ok(2);
        return ok([]); },
       functions:{invoke:()=>ok(null)} },
  auth:{ session:()=>ok({session:{access_token:"x"}}), signOut:()=>ok({}), onChange:()=>{},
         sendEmailCode:()=>ok({}), verifyEmail:()=>ok({}) },
  profile:{ mine:()=>ok(me), get:()=>ok(null), create:()=>ok(me), update:(p)=>ok(Object.assign({},me,p)),
            setLocation:()=>ok({}), photoUrl:p=>p?"/_m/"+p:null,
            setPhoto:()=>ok({photo_path:null}), clearPhoto:()=>ok({photo_path:null}),
            setBandPhoto:()=>ok({}), clearBandPhoto:()=>ok({}) },
  discover:{ find:()=>ok([]), swipe:()=>ok([{matched:false}]), connections:()=>ok([]),
             requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok([]) },
  chat:{ list:()=>ok([]), messages:()=>ok([]), send:()=>ok({}), dmWith:()=>ok("c1"),
         bandConversation:()=>ok("c2"), subscribe:()=>({}), unsubscribe:()=>{},
         watchPosts:()=>({}), markRead:()=>ok({}), people:()=>ok([]) },
  feed:{ posts:()=>ok([]), upload:()=>ok("u1/posts/a.jpg"), mediaUrl:p=>p?"/_m/"+p:null,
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
  radio:{ chart:()=>ok(${CHART}), logPlay:()=>ok(null),
          /*  The real uploadTrack takes the blob. Recording what it is
              handed is the whole point: the radio must never receive
              something whose content type says video. */
          upload:(blob,meta)=>{ window.__sent.track={type:blob&&blob.type,size:blob&&blob.size,
              title:meta&&meta.title,durationMs:meta&&meta.durationMs};
            window.__calls.push("uploadTrack:"+(blob&&blob.type));
            return ok({id:"t9"}); },
          url:p=>p?"/_m/"+p:null, mine:()=>ok([]), of:()=>ok([]), removeTrack:()=>ok(true) },
  account:{ export:()=>ok({}), remove:()=>ok({}) },
  safety:{ block:()=>ok({}), unblock:()=>ok({}), report:()=>ok({}), disconnect:()=>ok({}), blocked:()=>ok([]) },
};
window.JammyAPI=window.__api;
window.JAMMY_LIVE=true;
`;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png",
                ".css": "text/css", ".mp3": "audio/mpeg", ".mp4": "video/mp4" };

(async () => {
  const srv = http.createServer((req, res) => {
    const u = req.url.split("?")[0];
    if (u === "/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE); return; }
    if (u.startsWith("/_m/")) { res.writeHead(200, { "Content-Type": "audio/mpeg" });
                                res.end(fs.readFileSync(path.join(FIX, "tone.mp3"))); return; }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(u)] || "text/plain" });
      res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));

  const browser = await chromium.launch({ args: [
    "--autoplay-policy=no-user-gesture-required",
    /*  a synthetic microphone, so the Record button can actually be
        pressed rather than only inspected */
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ] });
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 },
    permissions: ["microphone"] });
  await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false}))}catch(e){}`);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => { if (!/TUNNEL|fonts\./.test(e.message)) errors.push(e.message); });

  /*  Since 26 Dec "Choose the part" opens for every file picked, as
      it does for a jam card. Keeping all of it is one tap. */
  const keepAll = async (ms = 15000) => {
    await page.waitForSelector("#trimmer", { timeout: ms }).catch(() => {});
    if (await page.$("#trimmer")) {
      await page.click("#tr-use");
      await page.waitForFunction(() => !document.querySelector("#trimmer"), null, { timeout: ms }).catch(() => {});
    }
  };
  await page.goto(`http://localhost:${PORT}/index.html`);
  await page.waitForTimeout(1200);
  ok(errors.length === 0, "the app opens with no errors" + (errors[0] ? " — " + errors[0] : ""));

  /* ---------------------------------------------------------- */
  console.log("\n1. THERE IS A WAY IN, EVEN WHEN THE CHART HAS SOMETHING ON IT");
  {
    /*  This is the regression Stella hit. The only button lived in
        the "Nothing on the chart yet" card, so one track on the
        chart and the way to add another was gone from the screen —
        leaving a button two thirds of the way down your own profile
        as the sole remaining route. */
    await page.evaluate(() => go("radio"));
    await page.waitForTimeout(700);

    const onRadio = await page.evaluate(() => ({
      hasChart: !!document.querySelector("#radio .podium, #radio .nowplaying, #radio .podrow"),
      /*  #radio can hold other empty cards (an empty "Near you"
          list, say), so look for the chart's OWN empty state by its
          words rather than for any .empty element. */
      empty: /Nothing on the chart yet/i.test(document.querySelector("#radio").textContent || ""),
      buttons: [...document.querySelectorAll("#radio button")].map((b) => b.textContent.trim()),
    }));
    ok(onRadio.hasChart && !onRadio.empty,
       "the chart has a track on it, so this is not the empty state",
       "chart:" + onRadio.hasChart + " empty:" + onRadio.empty);
    ok(onRadio.buttons.some((t) => /recording on the radio|upload a track/i.test(t)),
       "and there is still a way to put something on the radio",
       "buttons: " + JSON.stringify(onRadio.buttons));

    const onYou = await page.evaluate(() => { go("you");
      return new Promise((r) => setTimeout(() => r(
        [...document.querySelectorAll("#you button")].map((b) => b.textContent.trim())), 500)); });
    ok(onYou.some((t) => /upload a track/i.test(t)),
       "and one on your profile too");
  }

  /* ---------------------------------------------------------- */
  console.log("\n2. AN AUDIO FILE");
  {
    await page.evaluate(() => openUpload());
    await page.waitForTimeout(300);

    const accept = await page.evaluate(() =>
      document.querySelector("#up-f").getAttribute("accept") || "");
    ok(/audio\//.test(accept) && /video\//.test(accept),
       "the picker offers both audio and video",
       "accept: " + accept);

    await page.setInputFiles("#up-f", path.join(FIX, "tone.mp3"));
    await keepAll();
    await page.waitForFunction(() => !!upBlob, null, { timeout: 8000 }).catch(() => {});

    const got = await page.evaluate(() => ({
      type: upBlob && upBlob.type,
      label: (document.querySelector("#up-have") || {}).textContent || "",
      listen: !!document.querySelector("#up-play"),
    }));
    ok(/^audio\//.test(got.type || ""), `an mp3 is taken as it is (${got.type})`);
    ok(got.listen, "and you can hear it before publishing");
  }

  /* ---------------------------------------------------------- */
  console.log("\n3. A VIDEO FROM THE CAMERA ROLL — SOUND ONLY");
  {
    await page.evaluate(() => { upBlob = null; });
    await page.setInputFiles("#up-f", path.join(FIX, "withsound.mp4"));
    await keepAll();
    /* decoding an mp4's audio lane takes real time */
    await page.waitForFunction(() => !!upBlob, null, { timeout: 15000 }).catch(() => {});

    const got = await page.evaluate(() => ({
      type: upBlob && upBlob.type,
      size: upBlob && upBlob.size,
      dur: upDuration,
      label: document.querySelector("#up-have").textContent,
    }));
    ok(!!got.type, "a video from the camera roll is accepted",
       "nothing came back — label said: " + got.label);
    ok(/^audio\//.test(got.type || ""),
       `and what comes out is audio, not video (${got.type})`,
       "the radio would have received a video file");
    ok(got.size > 1000, `with real samples in it (${got.size} bytes)`);
    /* the fixture is three seconds */
    ok(got.dur > 2500 && got.dur < 3500,
       `and its length is right (${got.dur}ms, fixture is 3000ms)`,
       "a wrong length breaks the short-track listen rule");
    ok(/sound from/i.test(got.label || ""),
       "and it says what it did, rather than silently changing the file",
       "label: " + got.label);
  }

  /* ---------------------------------------------------------- */
  console.log("\n4. A VIDEO WITH NO SOUND IN IT");
  {
    await page.evaluate(() => { upBlob = null;
      document.querySelector("#toast").textContent = ""; });
    await page.setInputFiles("#up-f", path.join(FIX, "nosound.mp4"));
    await page.waitForTimeout(3000);

    const got = await page.evaluate(() => ({
      blob: !!upBlob,
      toast: document.querySelector("#toast").textContent || "",
    }));
    ok(!got.blob, "a silent video does not become a silent track");
    ok(/no sound/i.test(got.toast),
       "and it says so at the moment you pick it, not after publishing",
       "toast: " + got.toast);
  }

  /* ---------------------------------------------------------- */
  console.log("\n5. AND THE RADIO ONLY EVER RECEIVES AUDIO");
  {
    await page.evaluate(() => { upBlob = null; });
    await page.setInputFiles("#up-f", path.join(FIX, "withsound.mp4"));
    await keepAll();
    await page.waitForFunction(() => !!upBlob, null, { timeout: 15000 }).catch(() => {});

    await page.evaluate(() => { document.querySelector("#up-t").value = "Porch take"; });
    await page.click("#up-go");
    await page.waitForTimeout(1500);

    const sent = await page.evaluate(() => window.__sent.track || null);
    ok(!!sent, "publishing sends the track to the server",
       "nothing was sent");
    ok(sent && /^audio\//.test(sent.type || ""),
       `what reaches storage is audio (${sent && sent.type})`,
       "a video file was uploaded as a track");
    ok(sent && sent.title === "Porch take", "with the title you gave it");
    ok(sent && sent.durationMs > 2500 && sent.durationMs < 3500,
       `and the length that the short-track rule needs (${sent && sent.durationMs}ms)`);
  }

  /* ---------------------------------------------------------- */
  console.log("\n6. RECORDING ONE HERE");
  {
    /*  getUserMedia is granted with a synthetic device by the browser
        flags below, so this records real silence for a real second —
        enough to prove the button works, the timer runs, the clock
        sets the length, and a blob comes out. */
    await page.evaluate(() => { document.querySelector("#sheet").classList.remove("on"); });
    await page.evaluate(() => openUpload());
    await page.waitForTimeout(300);

    ok(await page.evaluate(() => !!document.querySelector("#up-rec")),
       "there is a Record button");

    await page.click("#up-rec");
    await page.waitForTimeout(1400);
    const during = await page.evaluate(() => ({
      bar: document.querySelector("#up-recbar").style.display,
      time: document.querySelector("#up-rectime").textContent,
    }));
    ok(during.bar === "flex", "pressing it starts recording and shows a timer",
       "the record bar never appeared — microphone refused?");

    await page.click("#up-recstop");
    await page.waitForTimeout(900);
    const after = await page.evaluate(() => ({
      type: upBlob && upBlob.type,
      dur: upDuration,
      label: document.querySelector("#up-have").textContent,
    }));
    ok(/^audio\//.test(after.type || ""), `and you get an audio clip (${after.type})`);
    /*  A webm from MediaRecorder carries no duration in its header, so
        this has to come from the clock. Without it the length is null
        and a short clip played to the end could never count as a
        listen — 33_short_tracks_count.sql undone by the back door. */
    ok(after.dur > 500,
       `with a length taken from the clock (${after.dur}ms)`,
       "no duration — a short recording could never count as a listen");
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
