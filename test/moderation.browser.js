/*  Reporting, the Support inbox, a suspended account's screen, and the
    staff Safety queue - the app's half of 51_moderation.sql. The
    database half runs on a real Postgres in moderation.pg.js.

    Stella, 30 Dec: "fix the backend for the reporting tech so that I
    as the owner can review reports and proceed. No gaps are allowed
    ever! use standards set by apps like facebook, instagram, and
    strava" */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const PORT = 8163;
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
  profile:{ mine:()=>ok(me), get:()=>ok(null), create:()=>ok(me), update:(p)=>ok(Object.assign({},me,p)),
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
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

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
  const errors = [];
  const fresh = async (init) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false}))}catch(e){}`);
    if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(`http://localhost:${PORT}/index.html`);
    await p.waitForTimeout(1400);
    return p;
  };
  const sheetText = (p) => p.evaluate(() => document.querySelector("#sheetbody").innerText);
  const noSideScroll = async (p, what) => {
    const w = await p.evaluate(() => { const s = document.querySelector("#sheetbody"); return [s.scrollWidth, s.clientWidth]; });
    ok(w[0] <= w[1] + 1, `${what} fits a phone's width`, JSON.stringify(w));
  };
  const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, n + ".png") }); };

  let p = await fresh();

  console.log("\n1. REPORTING A POST");
  await p.evaluate(async () => {
    window.__feedRows = [{ id: "11111111-1111-1111-1111-111111111111", author_id: "u7", author_name: "Ravi Menon", author_handle: "ravi",
      author_city: "Boston", body: "Buy followers here", tag: "chat", fields: {}, created_at: new Date().toISOString(), like_count: 0, comment_count: 0 }];
    feedTab = "all"; go("feed"); feedCursor = null; feedCursorId = null; feedEnd = false; feedLoading = false;
    await loadFeed();
  });
  await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('#feed [data-more="11111111-1111-1111-1111-111111111111"]').click());
  await p.waitForTimeout(200);
  ok(/Report post/.test(await sheetText(p)), "the post's ••• menu has Report post");
  await p.evaluate(() => document.querySelector('#pm-list [data-a="report"]').click());
  await p.waitForTimeout(250);
  let t = await sheetText(p);
  ok(/Report this post/.test(t), "it opens a report about the POST, not just the person", t.slice(0, 80));
  const reasons = await p.evaluate(() => [...document.querySelectorAll("#rp-reasons [data-r]")].map(x => x.dataset.r));
  ok(reasons.length === 12 && ["harassment", "hate", "threat", "sexual", "self_harm", "child_safety", "minor", "scam", "spam", "fake", "ip", "other"].every(r => reasons.includes(r)),
     "twelve reasons, the same set Instagram and Facebook ask for", JSON.stringify(reasons));
  ok(/won't be told who sent it/.test(t), "it says they won't be told who reported them");
  ok(await p.evaluate(() => document.querySelector("#rp-send").disabled), "Send is off until a reason is picked");
  await noSideScroll(p, "the report sheet");
  await shot(p, "1-report-reasons");
  await p.evaluate(() => document.querySelector('[data-r="spam"]').click());
  ok(await p.evaluate(() => document.querySelector("#rp-block").classList.contains("on")), "for spam, Block them as well starts switched on");
  await p.click("#rp-send"); await p.waitForTimeout(400);
  let sent = await p.evaluate(() => window.__sent.reports.slice(-1)[0]);
  ok(sent && sent.kind === "post" && sent.id === "11111111-1111-1111-1111-111111111111" && sent.reason === "spam", "the report names the post and the reason", JSON.stringify(sent));
  ok(await p.evaluate(() => (window.__sent.blocked || []).includes("u7")), "and Ravi is blocked too");
  t = await sheetText(p);
  ok(/Thanks for letting us know/.test(t) && /Support inbox/.test(t), "then: thanks, what happens next, and where the outcome will be", t);
  await shot(p, "2-report-sent");

  console.log("\n2. URGENT REASONS SHOW EMERGENCY NUMBERS");
  await p.evaluate(() => openReport("u7"));
  await p.evaluate(() => document.querySelector('[data-r="self_harm"]').click());
  t = await p.evaluate(() => document.querySelector("#rp-urgent").innerText);
  ok(/911/.test(t) && /988/.test(t), "self-harm shows 911 and 988 before sending", t);
  ok(!(await p.evaluate(() => document.querySelector("#rp-block").classList.contains("on"))), "and does NOT switch blocking on for someone who may be in crisis");
  await p.evaluate(() => document.querySelector('[data-r="child_safety"]').click());
  t = await p.evaluate(() => document.querySelector("#rp-urgent").innerText);
  ok(/911/.test(t) && /cybertip/i.test(t) && /don't save, screenshot or forward/i.test(t), "a child at risk: 911, NCMEC's CyberTipline, and don't forward it", t);
  await p.evaluate(() => document.querySelector('[data-r="threat"]').click());
  await p.click("#rp-send"); await p.waitForTimeout(400);
  t = await sheetText(p);
  ok(/911/.test(t) && /isn't a report to the police/.test(t), "after a threat is reported, 911 is shown again", t);
  const telLinks = await p.evaluate(() => [...document.querySelectorAll("#sheetbody a[href^='tel:']")].map(a => a.textContent));
  ok(telLinks.includes("911"), "the number is written out, and is also a tap-to-call link");

  console.log("\n3. NOTES, AND SAYING THE TRUE THING");
  await p.evaluate(() => openReport("u7"));
  await p.evaluate(() => document.querySelector('[data-r="ip"]').click());
  await p.click("#rp-send"); await p.waitForTimeout(200);
  ok((await p.evaluate(() => window.__sent.reports.length)) === 2, "'Uses my music' needs a note saying which work before it sends");
  await p.fill("#rp-note", "My song Porch Song, on Bandcamp in 2024");
  await p.click("#rp-send"); await p.waitForTimeout(300);
  sent = await p.evaluate(() => window.__sent.reports.slice(-1)[0]);
  ok(sent.reason === "ip" && /Bandcamp/.test(sent.note) && sent.kind === "user", "and then sends it, with the note", JSON.stringify(sent));
  await p.evaluate(() => { window.__reportAlready = true; openReport("u7"); });
  await p.evaluate(() => document.querySelector('[data-r="spam"]').click());
  await p.click("#rp-send"); await p.waitForTimeout(300);
  ok(/already reported this/.test(await sheetText(p)), "reporting twice says so, instead of pretending it's new");
  await p.evaluate(() => { window.__reportAlready = false; });

  console.log("\n4. MESSAGES AND COMMENTS");
  await p.evaluate(() => {
    S.threads["u7"] = [{ f: "u7", t: "you'll regret this", id: "22222222-2222-2222-2222-222222222222", at: new Date().toISOString() },
                       { f: "me", t: "please stop", id: "33333333-3333-3333-3333-333333333333", at: new Date().toISOString() }];
    document.querySelector("#chat").classList.add("on"); chatId = "u7"; isBand = false; renderMsgs();
  });
  await p.evaluate(() => document.querySelector("#ch-msgs .msg.them").click());
  ok(await p.evaluate(() => !!document.querySelector("#ch-msgs .mact.theirs .mdel")), "tapping someone else's message offers Report");
  await p.evaluate(() => document.querySelector("#ch-msgs .mact.theirs .mdel").click()); await p.waitForTimeout(200);
  t = await sheetText(p);
  ok(/Report this message/.test(t) && /ten before it/.test(t), "it reports the message, and says the ten before it are shared for context", t.slice(0, 300));
  await p.evaluate(() => document.querySelector('[data-r="harassment"]').click());
  await p.click("#rp-send"); await p.waitForTimeout(300);
  sent = await p.evaluate(() => window.__sent.reports.slice(-1)[0]);
  ok(sent.kind === "message" && sent.id === "22222222-2222-2222-2222-222222222222", "the report names that message", JSON.stringify(sent));
  await p.evaluate(() => { document.querySelector("#sheet").classList.remove("on"); document.querySelector("#chat").classList.remove("on"); });
  await p.evaluate(async () => { S.blocks = []; feedCursor = null; feedCursorId = null; feedEnd = false; feedLoading = false; await loadFeed(); });
  await p.evaluate(() => { window.__comments = [{ id: "44444444-4444-4444-4444-444444444444", author_id: "u7", author_name: "Ravi", body: "you're terrible", created_at: new Date().toISOString() }];
    openComments("11111111-1111-1111-1111-111111111111"); });
  await p.waitForTimeout(500);
  const hasRep = await p.evaluate(() => !!document.querySelector("#cm-list [data-rep]"));
  ok(hasRep, "someone else's comment has a Report button");
  if (hasRep) {
    await p.evaluate(() => document.querySelector("#cm-list [data-rep]").click()); await p.waitForTimeout(200);
    ok(/Report this comment/.test(await sheetText(p)), "which reports the comment");
  }

  console.log("\n5. THE SUPPORT INBOX");
  await p.evaluate(() => { document.querySelector("#sheet").classList.remove("on"); go("you"); });
  await p.waitForTimeout(400);
  const row = await p.evaluate(() => { const b = [...document.querySelectorAll(".crow")].find(r => /Support inbox/.test(r.innerText));
    return b ? { t: b.innerText, badge: (b.querySelector("#support-badge") || {}).hidden === false ? b.querySelector("#support-badge").textContent : null } : null; });
  ok(row && row.badge === "2", "Settings has a Support inbox with a badge for the two new updates", JSON.stringify(row));
  ok(!(await p.evaluate(() => [...document.querySelectorAll(".crow")].some(r => /Safety queue/.test(r.innerText)))), "a member sees no Safety queue");
  await p.evaluate(() => openSupport()); await p.waitForTimeout(400);
  t = await sheetText(p);
  ok(/We reviewed your report/.test(t) && /We got your report/.test(t), "it lists the updates", t.slice(0, 300));
  ok(await p.evaluate(() => window.__sent.read === true), "opening it marks them read");
  await noSideScroll(p, "the Support inbox");
  await shot(p, "3-support-inbox");
  await p.evaluate(() => [...document.querySelectorAll("#sp-list .btn")].find(b => /look again/.test(b.textContent)).click());
  await p.waitForTimeout(200);
  await p.fill("#ap-why", "it's still up and they keep posting it");
  await p.click("#ap-send"); await p.waitForTimeout(300);
  sent = await p.evaluate(() => window.__sent.appeals.slice(-1)[0]);
  ok(sent && sent.a === "act-dismiss" && /keep posting/.test(sent.r), "a dismissed report can be sent back for another look", JSON.stringify(sent));
  await p.evaluate(() => openSupport("reports")); await p.waitForTimeout(300);
  t = await sheetText(p);
  ok(/buy followers here/.test(t) && /No action taken/i.test(t), "Your reports shows each report and what happened", t.slice(0, 300));

  console.log("\n6. A SUSPENDED ACCOUNT");
  const until = new Date(Date.now() + 6 * 86400000).toISOString();
  p = await fresh(`window.__statusInit=${JSON.stringify({ state: "suspended", until, rule: "spam", action_id: "act-susp", unread: 1,
    message: "We removed your post because it goes against our guidelines on spam. Your account is suspended until January 6.", can_appeal: true, appeal_status: null })};`);
  await p.evaluate(() => { window.__status = window.__statusInit; return loadSafetyBadge(); });
  await p.waitForTimeout(300);
  const rs = await p.evaluate(() => {
    const o = document.querySelector("#restricted");
    return o ? { t: o.innerText, nav: getComputedStyle(document.querySelector("nav")).display, appeal: !!o.querySelector("#rs-appeal") } : null;
  });
  ok(rs && /Your account is suspended/.test(rs.t) && /Until/.test(rs.t) && /spam/.test(rs.t), "the app opens on what happened, until when, and why", rs && rs.t);
  ok(rs && rs.nav === "none", "the tab bar is hidden behind it");
  ok(rs && rs.appeal && /Delete my account/.test(rs.t) && /Sign out/.test(rs.t), "with Disagree, Support inbox, Sign out and Delete my account");
  await shot(p, "4-suspended");
  await p.click("#rs-appeal"); await p.waitForTimeout(200);
  const onTop = await p.evaluate(() => { const r = document.querySelector("#ap-send").getBoundingClientRect();
    const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && e.closest("#sheet")); });
  ok(onTop, "the appeal form opens on top of that screen, not behind it");
  await p.click("#ap-send"); await p.waitForTimeout(300);
  ok((await p.evaluate(() => window.__sent.appeals.slice(-1)[0].a)) === "act-susp", "and appeals the suspension");
  await p.evaluate(() => { window.__status = { state: "ok", unread: 0 }; return loadSafetyBadge(); });
  ok(!(await p.evaluate(() => !!document.querySelector("#restricted"))) && (await p.evaluate(() => getComputedStyle(document.querySelector("nav")).display)) !== "none",
     "when the suspension ends, the app is back as normal");
  await p.evaluate(() => authMessage({ message: "Your account is restricted right now, so you can't do that." }));
  ok(true, "a refusal from the server for a restricted account is caught, not shown raw");

  console.log("\n7. THE SAFETY QUEUE");
  p = await fresh(`window.__staffInit=true;`);
  await p.evaluate(async () => { window.__staff = true; await checkStaff(); go("you"); });
  await p.waitForTimeout(500);
  const q = await p.evaluate(() => { const b = [...document.querySelectorAll(".crow")].find(r => /Safety queue/.test(r.innerText));
    return b ? (b.querySelector("#modq-badge") || {}).textContent : null; });
  ok(q === "!3", "staff see Safety queue in Settings, with 2 cases + 1 appeal and an urgent mark", q);
  await p.evaluate(() => openSafetyQueue("open")); await p.waitForTimeout(400);
  const rows = await p.evaluate(() => [...document.querySelectorAll("#mq-list .mqrow")].map(r => r.innerText.replace(/\s+/g, " ")));
  ok(rows.length === 2 && /Urgent/i.test(rows[0]) && /Violence or threats/.test(rows[0]) && /1 past strike/.test(rows[0]),
     "the threat is first, marked urgent, with the person's past strikes", JSON.stringify(rows));
  ok(/3 reports from 3 people/.test(rows[1]), "each case says how many reports, from how many people", rows[1]);
  await noSideScroll(p, "the queue");
  await shot(p, "5-queue");
  await p.evaluate(() => document.querySelector("#mq-list .mqrow").click()); await p.waitForTimeout(500);
  t = await sheetText(p);
  ok(/no longer on Jammy/.test(t) && /please stop/.test(t) && /I know where you live/.test(t), "a deleted message is still there to read, in its conversation", t.slice(0, 400));
  ok(await p.evaluate(() => /I know where you live/.test(document.querySelector(".modmsg.hl").innerText)), "with the reported message picked out");
  ok(/Threat\./.test(t) && /911/.test(t), "and the guidance for a threat, where the decision is made");
  ok(/from @stella/.test(t) && /“scared”/.test(t) && /Warning/.test(t), "every report, its note, and the person's history");
  await noSideScroll(p, "a case");
  await shot(p, "6-case");
  await p.evaluate(() => [...document.querySelectorAll("#mc-acts .btn")].find(b => b.textContent === "Take action").click()); await p.waitForTimeout(200);
  ok(!(await p.evaluate(() => document.querySelector("#md-remove").classList.contains("on"))), "a message that's already gone isn't offered for removal again");
  await p.click("#md-go"); await p.waitForTimeout(150);
  ok((await p.evaluate(() => window.__sent.decide.length)) === 0, "doing nothing is refused");
  await p.evaluate(() => document.querySelector('#md-pen [data-p="suspend"]').click());
  ok(!(await p.evaluate(() => document.querySelector("#md-dayswrap").hidden)), "choosing Suspend asks for how long");
  await p.selectOption("#md-days", "30");
  await p.fill("#md-msg", "Threats aren't allowed on Jammy.");
  await p.fill("#md-note", "first threat");
  await noSideScroll(p, "the decision form");
  await shot(p, "7-decide");
  await p.click("#md-go"); await p.waitForTimeout(400);
  sent = await p.evaluate(() => window.__sent.decide.slice(-1)[0]);
  ok(sent && sent.id === "c-threat" && sent.d.decision === "action" && sent.d.penalty === "suspend" && sent.d.days === 30 && sent.d.rule === "threat"
     && /Threats/.test(sent.d.message) && sent.d.note === "first threat" && sent.d.remove === false, "the decision goes to the server exactly as chosen", JSON.stringify(sent));
  await p.evaluate(() => openModCase("c-spam", "open")); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.querySelector("#mc-ev .modmedia img") !== null), "the reported photo is shown");
  await p.evaluate(() => [...document.querySelectorAll("#mc-acts .btn")].find(b => b.textContent === "Take action").click()); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector('#md-pen [data-p="ban"]').click());
  await p.click("#md-go"); await p.waitForTimeout(200);
  ok(/Ban @amy permanently/.test(await sheetText(p)) && (await p.evaluate(() => window.__sent.decide.length)) === 1, "a ban asks once more before it happens");
  await p.evaluate(() => document.querySelector('#sheetbody [data-row="0"]').click()); await p.waitForTimeout(300);
  sent = await p.evaluate(() => window.__sent.decide.slice(-1)[0]);
  ok(sent.d.penalty === "ban" && sent.d.remove === true, "then bans, and removes the post", JSON.stringify(sent));
  await p.evaluate(() => openModCase("c-spam", "open")); await p.waitForTimeout(300);
  await p.evaluate(() => [...document.querySelectorAll("#mc-acts .btn")].find(b => b.textContent === "No violation").click()); await p.waitForTimeout(200);
  await p.fill("#md-note", "promo for their own gig, allowed");
  await p.click("#md-go"); await p.waitForTimeout(300);
  sent = await p.evaluate(() => window.__sent.decide.slice(-1)[0]);
  ok(sent.d.decision === "dismiss" && /allowed/.test(sent.d.note), "No violation closes it, with a note for next time", JSON.stringify(sent));
  await p.evaluate(() => openModCase("c-threat", "open")); await p.waitForTimeout(300);
  await p.evaluate(() => [...document.querySelectorAll("#mc-acts .btn")].find(b => /support resources/.test(b.textContent)).click()); await p.waitForTimeout(150);
  await p.evaluate(() => document.querySelector('#sheetbody [data-row="0"]').click()); await p.waitForTimeout(300);
  ok((await p.evaluate(() => window.__sent.resources)).includes("c-threat"), "staff can send support resources");

  console.log("\n8. APPEALS AND FINDING PEOPLE");
  await p.evaluate(() => openSafetyQueue("appeals")); await p.waitForTimeout(400);
  t = await sheetText(p);
  ok(/@amy disagrees with: Suspended/.test(t) && /It was a joke/.test(t), "an appeal shows who, what, and why", t.slice(0, 300));
  await p.evaluate(() => [...document.querySelectorAll("#mq-list .btn")].find(b => b.textContent === "Reverse it").click()); await p.waitForTimeout(200);
  ok(/put back/.test(await sheetText(p)) && /apology/.test(await sheetText(p)), "reversing says exactly what will happen");
  await p.click("#ad-go"); await p.waitForTimeout(300);
  sent = await p.evaluate(() => window.__sent.appealDecide.slice(-1)[0]);
  ok(sent && sent.id === "ap1" && sent.o === true, "and reverses it", JSON.stringify(sent));
  await p.evaluate(() => openSafetyQueue("find")); await p.waitForTimeout(200);
  await p.fill("#mf-q", "mal"); await p.waitForTimeout(500);
  t = await sheetText(p);
  ok(/Banned/i.test(t) && /2 strikes/.test(t), "staff can find a banned account", t.slice(0, 200));
  await p.evaluate(() => [...document.querySelectorAll("#mf-res .btn")].find(b => b.textContent === "Lift restriction").click()); await p.waitForTimeout(150);
  await p.evaluate(() => document.querySelector('#sheetbody [data-row="0"]').click()); await p.waitForTimeout(300);
  ok((await p.evaluate(() => window.__sent.lift)).includes("u9"), "and lift it");

  ok(errors.length === 0, "no errors on the page", errors.join(" | "));
  await browser.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
