/*  Recording a jam clip and actually sending it.

    Stella: "I tried to record and send a jam clip to sophia and it
    didn't work. it just said it was recording then disappeared the
    second i hit the send button."

    It disappeared because sendClip() handed the server chatId —
    which is the PERSON you are looking at, not the conversation.
    sendMsg has always resolved it first with convoIdFor(). So the
    clip was uploaded to clips/<the other person's id>/… and the
    storage policy in 07_storage.sql asks
    in_conversation(second folder), which that id is not. The upload
    was refused, and a failed clip left nothing on screen at all.

    jsdom cannot test this: no MediaRecorder, no getUserMedia, no
    AudioContext. This runs the real recorder in a real browser with
    a synthetic microphone, and watches WHAT ID reaches the server.
*/
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const PORT = 8171;

let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); }
                          else { fail++; console.log("  ✗ " + w + (e ? "\n      " + e : "")); } };

/*  Sophia is a PERSON (u5). Her conversation is a different id
    entirely (c-sophia). Everything below turns on which one the
    server is handed. */
const FAKE = `
window.__calls=[]; window.__sent={}; window.__clipFails=null;
const ok=(d)=>Promise.resolve({data:d,error:null});
const me={id:"u1",display_name:"Stella Saleh",handle:"stella",city:"Boston",
  instruments:["Guitar"],genres:["Indie"],looking_for:"",bio:"",photo_path:null,
  rehearsal_days:[],has_location:true,remote_ok:true,is_banned:false,
  terms_agreed_at:new Date().toISOString()};
const sophia={id:"u5",display_name:"Sophia Saleh",handle:"sophia",city:"Boston",
  instruments:["Bass"],genres:["Indie"],bio:"",photo_path:null};
window.__api={
  sb:{ rpc:(n,a)=>{ window.__calls.push("rpc:"+n); return ok([]); },
       functions:{invoke:()=>ok(null)} },
  auth:{ session:()=>ok({session:{access_token:"x"}}), signOut:()=>ok({}), onChange:()=>{},
         sendEmailCode:()=>ok({}), verifyEmail:()=>ok({}) },
  profile:{ mine:()=>ok(me), get:()=>ok(sophia), create:()=>ok(me),
            update:(p)=>ok(Object.assign({},me,p)), setLocation:()=>ok({}),
            photoUrl:p=>p?"/_m/"+p:null, setPhoto:()=>ok({photo_path:null}),
            clearPhoto:()=>ok({photo_path:null}), setBandPhoto:()=>ok({}), clearBandPhoto:()=>ok({}) },
  discover:{ find:()=>ok([]), swipe:()=>ok([{matched:false}]),
             connections:()=>ok([{id:"u5",display_name:"Sophia Saleh",handle:"sophia",
               city:"Boston",instruments:["Bass"],genres:["Indie"],photo_path:null}]),
             requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok([]) },
  chat:{ list:()=>ok([]), messages:()=>ok([]), send:()=>ok({id:"m1"}),
         /*  THE WHOLE POINT. dmWith takes a person and answers with
             their CONVERSATION. A clip sent to "u5" is a clip sent to
             an id that is not a conversation at all. */
         dmWith:(personId)=>{ window.__calls.push("dmWith:"+personId); return ok("c-sophia"); },
         bandConversation:()=>ok("c-band"),
         subscribe:()=>({}), unsubscribe:()=>{}, watchPosts:()=>({}),
         markRead:()=>ok({}), people:()=>ok([]) },
  feed:{ posts:()=>ok([]), upload:()=>ok("p"), mediaUrl:p=>p?"/_m/"+p:null,
         comments:()=>ok([]), comment:()=>ok({}), deleteComment:()=>ok({}),
         subscribeComments:()=>({}), like:()=>ok([]), likers:()=>ok([]),
         post:()=>ok({}), remove:()=>ok(null), edit:()=>ok(true) },
  bands:{ mine:()=>ok([]), roster:()=>ok([]), schedule:()=>ok([]), create:()=>ok("b1"),
          join:()=>ok(true), leave:()=>ok(true), addEvent:()=>ok("e1"), cancelEvent:()=>ok(true),
          schedule_mine:()=>ok([]), gigsNearMe:()=>ok([]), page:()=>ok([]), askToJoin:()=>ok("s"),
          requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok(true),
          removeMember:()=>ok(true), media:()=>ok([]), invites:()=>ok([]), inviteCount:()=>ok(0) },
  clips:{
    /*  Records the id it was given. The real one builds a storage
        path from it — clips/<this>/… — which the policy then checks
        with in_conversation(). Hand it a person and the upload is
        refused. */
    send:(conversationId,blob,meta)=>{
      window.__sent.clip={cid:conversationId,size:blob&&blob.size,type:blob&&blob.type,
                          durationMs:meta&&meta.durationMs,label:meta&&meta.label};
      window.__calls.push("clips.send:"+conversationId);
      if(window.__clipFails)
        return Promise.resolve({data:null,error:{message:window.__clipFails}});
      return ok({id:"msg-clip-1"});
    },
    url:p=>ok({signedUrl:"/_m/"+p}) },
  find:{ people:()=>ok([]), bands:()=>ok([]) },
  radio:{ chart:()=>ok([]), logPlay:()=>ok(null), upload:()=>ok({id:"t"}),
          url:p=>p?"/_m/"+p:null, mine:()=>ok([]), of:()=>ok([]), removeTrack:()=>ok(true) },
  account:{ export:()=>ok({}), remove:()=>ok({}) },
  safety:{ block:()=>ok({}), unblock:()=>ok({}), report:()=>ok({}), disconnect:()=>ok({}), blocked:()=>ok([]) },
};
window.JammyAPI=window.__api;
window.JAMMY_LIVE=true;
`;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

async function record(page, ms) {
  await page.evaluate(() => startRecording());
  await page.waitForFunction(() => !!rec.mr, null, { timeout: 5000 });
  await page.waitForTimeout(ms);
}

(async () => {
  const srv = http.createServer((req, res) => {
    const u = req.url.split("?")[0];
    if (u === "/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE); return; }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(u)] || "text/plain" });
      res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));

  const browser = await chromium.launch({ args: [
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required" ] });
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 },
    permissions: ["microphone"] });
  await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false}))}catch(e){}`);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => { if (!/TUNNEL|fonts\./.test(e.message)) errors.push(e.message); });

  await page.goto(`http://localhost:${PORT}/index.html`);
  await page.waitForTimeout(1200);
  ok(errors.length === 0, "the app opens with no errors" + (errors[0] ? " — " + errors[0] : ""));

  /* ---------------------------------------------------------- */
  console.log("\n1. RECORDING ONE");
  {
    await page.evaluate(() => { S.connections = ["u5"]; save(); renderChats(); openChat("u5"); });
    await page.waitForTimeout(400);
    ok(await page.evaluate(() => chatId === "u5"),
       "the chat is open on Sophia — chatId is the PERSON");

    await record(page, 1300);
    ok(await page.locator("#recbar.on").count() > 0,
       "the recording bar is showing");
    const t = await page.evaluate(() => document.querySelector("#rec-time").textContent);
    ok(t !== "0:00", `and the timer is running (${t})`);
  }

  /* ---------------------------------------------------------- */
  console.log("\n2. AND SENDING IT TO THE CONVERSATION, NOT THE PERSON");
  {
    await page.click("#rec-send");
    await page.waitForFunction(() => !!window.__sent.clip, null, { timeout: 8000 })
      .catch(() => {});

    const sent = await page.evaluate(() => window.__sent.clip || null);
    ok(!!sent, "the clip reaches the server at all",
       "nothing was sent — this is the bug, unchanged");
    ok(sent && sent.cid === "c-sophia",
       `it is sent to the conversation (${sent && sent.cid})`,
       "sent to the person's id, which the storage policy refuses — " +
       "clips/<person>/… is not a conversation, so the upload is rejected " +
       "and the clip vanishes");
    ok(sent && sent.size > 500, `with real audio in it (${sent && sent.size} bytes)`);
    ok(sent && sent.durationMs > 500,
       `and a length (${sent && sent.durationMs}ms)`,
       "a clip with no length cannot be shown or counted");

    const called = await page.evaluate(() => window.__calls.filter((c) => /dmWith|clips.send/.test(c)));
    ok(called.some((c) => c === "dmWith:u5"),
       "the person was looked up to find their conversation first",
       "calls: " + JSON.stringify(called));

    await page.waitForTimeout(500);
    ok(await page.evaluate(() => !document.querySelector("#recbar.on")),
       "the recorder closes once it is sent");
  }

  /* ---------------------------------------------------------- */
  console.log("\n3. A CLIP THAT FAILS STAYS ON SCREEN AND SAYS WHY");
  {
    /*  The clip vanishing is half the complaint. A text message that
        fails stays in the thread, marked, with the reason, and can be
        pressed to try again. A clip left nothing at all — so a
        failure and a success looked identical. */
    await page.evaluate(() => { window.__clipFails = "new row violates row-level security policy";
      window.__sent.clip = null; });
    await record(page, 1200);
    await page.click("#rec-send");
    await page.waitForTimeout(2500);

    const after = await page.evaluate(() => {
      const el = document.querySelector("#ch-msgs .clipmsg.failed");
      return { there: !!el, text: el ? el.textContent : "",
               label: el ? el.getAttribute("aria-label") : "",
               press: el ? (el.getAttribute("role") === "button") : false,
               keys: el ? el.getAttribute("tabindex") : null };
    });
    ok(after.there, "a clip that fails is still in the thread",
       "it vanished, which is exactly what Stella reported");
    ok(/not sent/i.test(after.text), "and it says it was not sent",
       "bubble reads: " + after.text.slice(0, 60));
    ok(/row-level security/i.test(after.label || ""),
       "with the reason the server gave",
       "aria-label: " + after.label);
    ok(after.press && after.keys === "0",
       "and it can be pressed — by finger or by keyboard — to try again");

    /*  The retry has to send the real recording. The audio cannot live
        on the message: S goes through JSON.stringify on every save and
        a Blob comes back as {}. */
    await page.evaluate(() => { window.__clipFails = null; window.__sent.clip = null; });
    await page.click("#ch-msgs .clipmsg.failed");
    await page.waitForFunction(() => !!window.__sent.clip, null, { timeout: 8000 })
      .catch(() => {});
    const retried = await page.evaluate(() => window.__sent.clip || null);
    ok(retried && retried.size > 500,
       `pressing it sends the real recording again (${retried && retried.size} bytes)`,
       "the retry sent nothing — the audio was not kept");
    ok(retried && retried.cid === "c-sophia", "to the conversation, again");
  }

  /* ---------------------------------------------------------- */
  console.log("\nA VIDEO SENT IN A MESSAGE STAYS A VIDEO");
  {
    /*  Stella: "Videos that are sent over chat, or anything like
        that, work well."

        They did not. Picking a video in a chat made Jammy say
        "Taking the sound out of that video…", strip the picture
        off and send the soundtrack. The person on the other end
        got an audio clip of a video they were sent. Saying what it
        was doing is not the same as asking.

        That is right for the RADIO, which Stella asked be audio
        only. A message is the opposite: it is where somebody sends
        thirty seconds of themselves playing, and the picture is
        most of the point. */
    const drawn = await page.evaluate(() => {
      /*  A row exactly as the server returns one for a video
          message — clip_mime has always been on the row, it was
          simply never read. */
      const m = dbRowToMsg({
        id: "m-vid", sender_id: "a2", created_at: new Date().toISOString(),
        clip_path: "clips/c1/abc.mp4", clip_mime: "video/mp4",
        clip_duration_ms: 18000, clip_peaks: [], clip_label: null });
      S.threads["c-sophia"] = [m];
      chatId = "c-sophia";
      renderMsgs();
      const bubble = document.querySelector("#ch-msgs .msg.vidmsg");
      return {
        mapped: m,
        bubble: !!bubble,
        hasVideo: !!(bubble && bubble.querySelector("video")),
        hasWave: !!(bubble && bubble.querySelector(".cwave")),
        label: bubble ? bubble.textContent.trim() : "",
      };
    });
    ok(drawn.mapped.video === true,
       "a video message is recognised as one",
       "clip_mime said video/mp4 and the app read it as " + JSON.stringify(drawn.mapped.video));
    ok(drawn.bubble && drawn.hasVideo,
       "and draws as something you can watch",
       "it drew as audio — the picture is gone again");
    ok(!drawn.hasWave,
       "not as a waveform",
       "a waveform is a picture of the soundtrack with the actual picture thrown away");
    ok(/Video/.test(drawn.label), "and says it is a video", "said: " + drawn.label);

    /*  And an ordinary jam clip must be untouched by all of that. */
    const audio = await page.evaluate(() => {
      const m = dbRowToMsg({
        id: "m-aud", sender_id: "a2", created_at: new Date().toISOString(),
        clip_path: "clips/c1/abc.webm", clip_mime: "audio/webm",
        clip_duration_ms: 9000, clip_peaks: [2,5,3], clip_label: "Jam clip" });
      S.threads["c-sophia"] = [m];
      renderMsgs();
      const b = document.querySelector("#ch-msgs .msg.clipmsg");
      return { video: m.video, wave: !!(b && b.querySelector(".cwave")),
               play: !!(b && b.querySelector(".cplay")) };
    });
    ok(audio.video === false, "a recorded jam clip is still audio");
    ok(audio.wave && audio.play, "and still draws a waveform you can play",
       "the recording feature must survive the video one");
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
