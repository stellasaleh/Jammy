/*  Pre-registration, in the browser: the jammy.social/join page and
    the app's half (the @name checked as you type and taken on
    Continue, the invite link, the Founding member mark).
    53_prelaunch.sql is tested on a real Postgres in prelaunch.pg.js.

    Stella, 1 Jan 2027: "make sure that two people can't take the same
    handle" */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const REPO = [path.join(__dirname, ".."), "/home/claude/jammy"].find(d => fs.existsSync(path.join(d, "join", "index.html"))) || "";
const SITE = REPO || path.join(__dirname, "..", "site");
const APP = process.env.APP ? path.dirname(process.env.APP) : (fs.existsSync(path.join(SITE, "app", "index.html")) ? path.join(SITE, "app") : path.join(__dirname, "..", "www"));
const PORT = 8167;
const SHOTS = process.env.SHOTS || "";
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); }
                          else { fail++; console.log("  ✗ " + w + (e ? "\n      " + String(e).slice(0, 500) : "")); } };
const FAKE = `
window.__calls=[]; window.__sent={reports:[],appeals:[],decide:[],appealDecide:[],lift:[],notes:[],resources:[]};
const ok=(d)=>Promise.resolve({data:d,error:null});
const me={id:"u1",display_name:"Stella Saleh",handle:"stella",city:"Boston",
  instruments:["Trumpet"],genres:["Indie"],looking_for:"",bio:"hi",photo_path:null,
  rehearsal_days:[],has_location:true,remote_ok:true,is_banned:false,
  terms_agreed_at:new Date().toISOString()};
window.__status={state:"ok",unread:2};
window.__staff=false;
const ago=(m)=>new Date(Date.now()-m*60000).toISOString();
window.__notices=[
  {id:"n1",kind:"report_outcome",title:"We reviewed your report",body:"We looked at the post you reported and found it doesn't go against our community guidelines.",
   created_at:ago(30),read_at:null,action_id:"act-dismiss",can_appeal:true,appeal_status:null},
  {id:"n2",kind:"report_received",title:"We got your report",body:"Thanks for telling us.",created_at:ago(90),read_at:null,action_id:null,can_appeal:false,appeal_status:null}];
window.__queue=[
  {id:"c-threat",target_kind:"message",label:"I know where you live",reasons:["threat"],priority:1,reports:1,reporters:1,created_at:ago(5),
   last_report_at:ago(5),status:"open",owner_handle:"mal",owner_name:"Mal",owner_strikes:1,resolved_at:null,outcome:null,reopened:false,opened_by_staff:false},
  {id:"c-spam",target_kind:"post",label:"buy followers here",reasons:["spam","scam"],priority:3,reports:3,reporters:3,created_at:ago(200),
   last_report_at:ago(20),status:"open",owner_handle:"amy",owner_name:"Amy",owner_strikes:0,resolved_at:null,outcome:null,reopened:false,opened_by_staff:false}];
window.__detail={
  "c-threat":{case:{id:"c-threat",target_kind:"message",target_id:"m3",status:"open",priority:1,reasons:["threat"],created_at:ago(5),target_owner:"u9",
     evidence:{kind:"message",row:{id:"m3",body:"I know where you live",sender_id:"u9"},context:[
       {id:"m1",from:"mal",body:"hey",at:ago(9)},{id:"m2",from:"stella",body:"please stop",at:ago(7)},{id:"m3",from:"mal",body:"I know where you live",at:ago(5)}]}},
   still_up:false,media:[],owner:{id:"u9",handle:"mal",name:"Mal",photo_path:null,created_at:ago(60*24*30),birth_date:"1990-05-01",city:"Boston",is_banned:false,restriction:null},
   reports:[{id:"r1",reason:"threat",reason_label:"violence or threats",note:"scared",at:ago(5),status:"open",reporter:"stella"}],
   history:[{id:"h1",action:"warn",rule:"harassment",at:ago(60*24*10),by:"stella",reversed:false}],past_cases:1,reported_by_owner:0},
  "c-spam":{case:{id:"c-spam",target_kind:"post",target_id:"p9",status:"open",priority:3,reasons:["spam","scam"],created_at:ago(200),target_owner:"u8",
     evidence:{kind:"post",row:{id:"p9",body:"buy followers here",media_path:"u8/p.jpg"}}},
   still_up:true,media:["u8/p.jpg"],owner:{id:"u8",handle:"amy",name:"Amy",photo_path:null,created_at:ago(9000),birth_date:"2001-01-01",city:"Boston",is_banned:false,restriction:null},
   reports:[{id:"r2",reason:"spam",reason_label:"spam",note:null,at:ago(200),status:"open",reporter:"ben"}],history:[],past_cases:0,reported_by_owner:0}};
window.__appeals=[{id:"ap1",side:"owner",reason:"It was a joke",status:"open",created_at:ago(40),handle:"amy",action:"suspend",rule:"spam",
  target_kind:"post",label:"buy followers here",case_id:"c-spam",decided_at:null,until:null,snapshot:{kind:"post",row:{body:"buy followers here"}},user_message:null,decided_by:"stella"}];
window.__api={
  sb:{ rpc:(n,a)=>{ window.__calls.push("rpc:"+n);
        if(n==="feed_page")return ok(window.__feedRows||[]);
        if(n==="listening_now")return ok(0);
        return ok([]); },
       functions:{invoke:()=>ok(null)} },
  auth:{ session:()=>ok({session:{access_token:"x",user:{app_metadata:{provider:"email"}}}}), signOut:()=>ok({}), onChange:()=>{},
         sendEmailCode:()=>ok({}), verifyEmail:()=>ok({}), oauthReturn:()=>location.href },
  profile:{ mine:()=>ok(Object.assign({founding_member:true},me)),
            handleStatus:(h)=>{ window.__checked=(window.__checked||[]).concat([h]);
              const taken=["drummerdan","support"];
              if(taken.includes(h))return ok({handle:h,available:false,reason:h==="support"?"reserved":"taken",
                message:h==="support"?"That one is kept for Jammy itself.":"Somebody already has @"+h+".",
                suggestions:[h+"music",h+"_music",h+"plays"]});
              return ok({handle:h,available:true,reason:null,message:"@"+h+" is free.",suggestions:[]}); },
            claimHandle:(h)=>{ window.__claims=(window.__claims||[]).concat([h]);
              if(h==="raced")return ok({claimed:false,available:false,reason:"taken",handle:h,message:"Somebody already has @raced.",suggestions:["racedmusic"]});
              return ok({claimed:true,available:true,handle:h,message:"@"+h+" is yours."}); },
            setInviter:(h)=>{ window.__inviter=h; return ok(true) },
            invites:()=>ok(window.__invites||[]),
            founding:(id)=>ok(id==="99999999-9999-9999-9999-999999999999"), get:()=>ok(null), create:()=>ok(me), update:(p)=>ok(Object.assign({},me,p)),
            setLocation:()=>ok({}), photoUrl:p=>p?"/_m/"+p:null, setPhoto:()=>ok({photo_path:null}), clearPhoto:()=>ok({photo_path:null}),
            setBandPhoto:()=>ok({}), clearBandPhoto:()=>ok({}) },
  discover:{ find:()=>ok([]), swipe:()=>ok([{matched:false}]), connections:()=>ok([]),
             requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok([]) },
  chat:{ list:()=>ok([]), messages:()=>ok([]), send:()=>ok({}), dmWith:()=>ok("c1"),
         bandConversation:()=>ok("c2"), subscribe:()=>({}), unsubscribe:()=>{},
         watchPosts:()=>({}), markRead:()=>ok({}), people:()=>ok([]), deleteMessage:()=>ok(true) },
  feed:{ posts:()=>ok(window.__feedRows||[]), mine:()=>ok([]), setPin:()=>ok(null), upload:()=>ok("x"),
         mediaUrl:p=>p?"/_m/"+p:null,
         comments:()=>ok(window.__comments||[]), comment:()=>ok({}), deleteComment:()=>ok({}),
         subscribeComments:()=>({}), like:()=>ok([{like_count:1}]), likers:()=>ok([]),
         post:()=>ok({}), remove:()=>ok(null), edit:()=>ok(true) },
  bands:{ mine:()=>ok([]), roster:()=>ok([]), schedule:()=>ok([]), create:()=>ok("b1"), join:()=>ok(true), leave:()=>ok(true),
          schedule_mine:()=>ok([]), gigsNearMe:()=>ok([]), page:()=>ok([]), askToJoin:()=>ok("s"),
          requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok(true),
          removeMember:()=>ok(true), media:()=>ok([]), invites:()=>ok([]), inviteCount:()=>ok(0), recentSetlists:()=>ok([]) },
  clips:{ send:()=>ok({id:"m1"}), url:p=>ok({signedUrl:"/_m/"+p}) },
  find:{ people:()=>ok([]), bands:()=>ok([]) },
  radio:{ chart:()=>ok([]), logPlay:()=>ok(null), url:p=>p?"/_m/"+p:null, mine:()=>ok([]), of:()=>ok([]), removeTrack:()=>ok(true) },
  account:{ export:()=>ok({}), remove:()=>ok({}) },
  map:{ nearby:()=>ok([]), search:()=>ok([]), reverse:()=>ok({}) },
  ads:{ amStaff:()=>ok(window.__staff), queue:()=>ok([]), waiting:()=>ok(0) },
  safety:{ block:(id)=>{window.__sent.blocked=(window.__sent.blocked||[]).concat([id]);return ok({})}, unblock:()=>ok({}), disconnect:()=>ok({}), blocked:()=>ok([]),
    report:(p)=>{ window.__sent.reports.push(p);
      if(window.__reportAlready)return ok({case_id:"c1",already:true,urgent:false});
      return ok({case_id:"c1",already:false,urgent:["threat","self_harm","child_safety"].includes(p.reason)}); },
    myReports:()=>ok([{id:"r1",created_at:ago(300),reason:"spam",reason_label:"spam",target_kind:"post",label:"buy followers here",
      status:"dismissed",decided_at:ago(30),dismiss_action:"act-dismiss",can_appeal:true}]),
    notices:()=>ok(window.__notices),
    markNoticesRead:()=>{ window.__sent.read=true; return ok(null) },
    status:()=>ok(window.__status),
    appeal:(a,r)=>{ window.__sent.appeals.push({a,r}); return ok("ap-new") } },
  mod:{ counts:()=>ok({open:2,urgent:1,appeals:1}), queue:(s)=>ok(s==="open"?window.__queue:[]),
    detail:(id)=>ok(window.__detail[id]),
    decide:(id,d)=>{ window.__sent.decide.push({id,d}); return ok({status:d.decision==="dismiss"?"dismissed":"actioned"}) },
    openCase:()=>ok("c-spam"), note:(c,t,k)=>{window.__sent.notes.push({c,t,k});return ok(null)},
    sendResources:(c)=>{window.__sent.resources.push(c);return ok(null)},
    lift:(u,n)=>{window.__sent.lift.push(u);return ok(null)},
    appeals:()=>ok(window.__appeals),
    decideAppeal:(id,o,m,n)=>{ window.__sent.appealDecide.push({id,o,m,n}); return ok({status:o?"overturned":"upheld",restored:true}) },
    findUser:()=>ok([{id:"u9",handle:"mal",display_name:"Mal",is_banned:true,created_at:ago(9000),restriction:"banned",until:null,strikes:2}]),
    mediaUrl:(p,clip)=>Promise.resolve("/_m/"+p) },
};
window.JammyAPI=window.__api;
window.JAMMY_LIVE=true;
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png" };

(async () => {
  const srv = http.createServer((req, res) => {
    let u = decodeURIComponent(req.url.split("?")[0]);
    if (u === "/app/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE); return; }
    if (u.endsWith("/")) u += "index.html";
    const f = u.startsWith("/app/") ? path.join(APP, u.slice(5)) : path.join(SITE, u);
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));
  const browser = await chromium.launch();
  const errors = [];
  const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, n + ".png"), fullPage: false }); };

  /*  THE JOIN PAGE, with the database answered here. Nothing reaches
      the real one. */
  const rpcs = [];
  let members = 7;
  const joinPage = async (q, opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route(/supabase\.co/, async (route) => {
      const url = route.request().url();
      if (opts.down) return route.abort();
      const body = route.request().postDataJSON ? (() => { try { return route.request().postDataJSON(); } catch (e) { return {}; } })() : {};
      rpcs.push(url.split("/rpc/")[1] + ":" + JSON.stringify(body));
      if (/rpc\/handle_status/.test(url)) {
        const h = body.p_handle;
        const taken = h === "drummerdan";
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(taken
          ? { handle: h, available: false, reason: "taken", message: "Somebody already has @" + h + ".", suggestions: ["drummerdanmusic", "drummerdan_music", "drummerdanplays"] }
          : { handle: h, available: true, reason: null, message: "@" + h + " is free.", suggestions: [] }) });
      }
      if (/rpc\/prelaunch_stats/.test(url))
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ members, founding: members, launch_at: null }) });
      return route.fulfill({ status: 404, body: "{}" });
    });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push("join: " + e.message));
    await p.goto(`http://localhost:${PORT}/join/${q || ""}`);
    await p.waitForTimeout(500);
    return p;
  };

  console.log("\nTHE JOIN PAGE");
  let p = await joinPage();
  ok(/Claim your/.test(await p.textContent("h1")), "it opens on one job: claim your @name");
  ok((await p.getAttribute("#go", "aria-disabled")) === "true", "the button waits until there's a name to claim");
  await p.type("#h", "Drummer Dan!");
  await p.waitForTimeout(600);
  ok((await p.inputValue("#h")) === "drummerdan", "only letters, numbers and _ can be typed, in lower case", await p.inputValue("#h"));
  let st = await p.textContent("#status");
  ok(/already has @drummerdan/.test(st), "a taken name says so, as you type", st);
  ok((await p.getAttribute("#go", "aria-disabled")) === "true", "and can't be claimed");
  const sugs = await p.$$eval("#sugs button", bs => bs.map(b => b.textContent));
  ok(sugs.length === 3 && sugs[0] === "@drummerdanmusic", "three free alternatives are offered", JSON.stringify(sugs));
  await shot(p, "join-taken");
  await p.click("#sugs button");
  await p.waitForTimeout(600);
  st = await p.textContent("#status");
  ok(/✓ @drummerdanmusic is free/.test(st), "tapping one checks it", st);
  const href = await p.getAttribute("#go", "href");
  ok(/app\/\?handle=drummerdanmusic/.test(href) && (await p.textContent("#go")) === "Claim @drummerdanmusic", "and the button takes it into sign-up", href);
  ok(/It's yours the moment you confirm your email/.test(await p.textContent(".claim")), "the page is honest that it's taken at sign-up, not here");
  ok(await p.isHidden("#count"), "with only 7 members, no counter is shown (it would read as empty)");
  const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  ok(w[0] <= w[1], "nothing spills off the side of a phone", JSON.stringify(w));
  await shot(p, "join-free");
  ok(rpcs.some(r => /^handle_status/.test(r)) && !rpcs.some(r => /claim_handle/.test(r)), "it only ever asks whether a name is free; it can't take one");

  members = 99;
  p = await joinPage();
  await p.waitForTimeout(300);
  ok(await p.isHidden("#count"), "at 99 musicians, still no counter");
  members = 100;
  p = await joinPage();
  await p.waitForTimeout(300);
  ok(/^100 musicians have joined Jammy so far/.test(await p.textContent("#count")), "at 100, it switches on", await p.textContent("#count"));
  members = 240;
  p = await joinPage("?from=Ann_Fiddle&handle=cellist");
  ok(/@ann_fiddle invited you/.test(await p.textContent("#invited")), "an invite link says who invited you");
  await p.waitForTimeout(500);
  ok((await p.inputValue("#h")) === "cellist" && /from=ann_fiddle/.test(await p.getAttribute("#go", "href")), "a name in the link is filled in, and the invite is passed on");
  ok(/240 musicians have joined Jammy so far/.test(await p.textContent("#count")), "it counts ALL musicians");
  ok(rpcs.filter(r => /^prelaunch_stats/.test(r)).every(r => !/Boston|p_city":"/.test(r)), "and it never asks for one city", JSON.stringify(rpcs.filter(r => /^prelaunch_stats/.test(r))));

  p = await joinPage("", { down: true });
  await p.type("#h", "bassline");
  await p.waitForTimeout(700);
  ok((await p.getAttribute("#go", "aria-disabled")) === "false" && /check on the next screen/.test(await p.textContent("#status")),
     "if the database can't be reached, nobody is stuck: the next screen checks", await p.textContent("#status"));

  console.log("\nSIGNING UP FROM THE LINK");
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const a = await ctx.newPage();
  a.on("pageerror", (e) => errors.push("app: " + e.message));
  await a.goto(`http://localhost:${PORT}/app/?handle=fiddler&from=ann_fiddle&src=join`);
  await a.waitForTimeout(1200);
  ok(await a.evaluate(() => JSON.parse(localStorage.getItem("jammy:join")).from === "ann_fiddle"), "the app keeps the invite through the email step");
  await a.evaluate(() => { document.querySelector("#onb").classList.add("on"); obDraft = { instruments: [], genres: [], goals: [], goal: null, agreed: false, method: "email" }; obGo(4); });
  await a.waitForTimeout(500);
  ok((await a.inputValue("#ob-handle")) === "@fiddler", "the name screen has the @name they picked on the join page");
  ok(/✓ @fiddler is free/.test(await a.textContent("#ob-hstat")), "checked straight away");
  await a.fill("#ob-handle", "drummerdan"); await a.dispatchEvent("#ob-handle", "input");
  await a.waitForTimeout(500);
  ok(/already has @drummerdan/.test(await a.textContent("#ob-hstat")) && (await a.$$("#ob-hsugs button")).length === 3, "a taken one says so, with alternatives");
  await a.fill("#ob-handle", "support"); await a.dispatchEvent("#ob-handle", "input");
  await a.waitForTimeout(500);
  ok(/kept for Jammy/.test(await a.textContent("#ob-hstat")), "a reserved one says so");
  await a.fill("#ob-name", "Stella"); await a.fill("#ob-city", "Boston"); await a.dispatchEvent("#ob-city", "input");
  await a.fill("#ob-handle", "raced"); await a.dispatchEvent("#ob-handle", "input");
  await a.waitForTimeout(500);
  await a.click("#ob-next"); await a.waitForTimeout(400);
  ok((await a.evaluate(() => obStep)) === 4 && /Somebody already has @raced/.test(await a.textContent("#ob-hstat")),
     "somebody took it a moment earlier: Continue says so and stays put", await a.textContent("#ob-hstat"));
  await shot(a, "app-name-taken");
  await a.click("#ob-hsugs button"); await a.waitForTimeout(500);
  await a.click("#ob-next"); await a.waitForTimeout(400);
  ok((await a.evaluate(() => window.__claims.slice(-1)[0])) === "racedmusic" && (await a.evaluate(() => obStep)) === 5,
     "picking another claims it and moves on", await a.evaluate(() => JSON.stringify([window.__claims, obStep])));
  await a.evaluate(async () => { obDraft.dob = "1995-01-01"; obDraft.instruments = ["Trumpet"]; obDraft.genres = ["Jazz"]; await finishOnboarding(); });
  await a.waitForTimeout(400);
  ok((await a.evaluate(() => window.__inviter)) === "ann_fiddle", "once the account exists, Ann is recorded as having invited her");
  ok(await a.evaluate(() => localStorage.getItem("jammy:join") === null), "and the link is forgotten after that");

  console.log("\nFOUNDING MEMBERS AND INVITES");
  const b = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await b.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false}))}catch(e){}`);
  await b.addInitScript(`window.__invitesInit=true;`);
  b.on("pageerror", (e) => errors.push("app2: " + e.message));
  await b.goto(`http://localhost:${PORT}/app/`);
  await b.waitForTimeout(1300);
  await b.evaluate(() => { window.__invites = [{ handle: "ivy_keys", display_name: "Ivy", photo_path: null, joined_at: new Date().toISOString() }]; go("you"); });
  await b.waitForTimeout(400);
  ok(await b.evaluate(() => !!document.querySelector(".youhead .founding")), "your profile shows Founding member");
  await shot(b, "app-you-founding");
  await b.evaluate(() => openProfile("99999999-9999-9999-9999-999999999999"));
  await b.waitForTimeout(400);
  ok(await b.evaluate(() => /Founding member/.test(document.querySelector("#pf-founding").textContent)), "so does somebody else's who joined early");
  await b.evaluate(() => openProfile("88888888-8888-8888-8888-888888888888"));
  await b.waitForTimeout(400);
  ok(await b.evaluate(() => document.querySelector("#pf-founding").textContent === ""), "and not someone who didn't");
  await b.evaluate(() => openInvite()); await b.waitForTimeout(500);
  const inv = await b.evaluate(() => document.querySelector("#sheetbody").innerText);
  ok(/jammy\.social\/join\/\?from=stella/.test(inv), "Invite musicians gives your own link", inv.slice(0, 200));
  ok(/Ivy/.test(inv) && /@ivy_keys/.test(inv), "and shows who joined with it");
  await shot(b, "app-invite");
  await b.evaluate(() => { document.querySelector("#sheet").classList.remove("on"); renderYou(); });
  ok(await b.evaluate(() => [...document.querySelectorAll(".crow")].some(r => /Invite musicians/.test(r.innerText) && /1 joined with your link/.test(r.innerText))),
     "Settings counts them");

  ok(errors.length === 0, "no errors on any page", errors.join(" | "));
  await browser.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
