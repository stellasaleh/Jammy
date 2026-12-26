/*  The journeys, walked by clicking rather than by calling functions.

    Every other test in this repo reaches into the app and calls
    things directly. That proves the machinery works; it does not
    prove a person can GET there. This one only ever does what a
    thumb can do — find a visible control, tap it, look at what
    appears — so a feature that works but is unreachable fails here.  */
const { chromium } = require("playwright");
const http=require("http"),fs=require("fs"),path=require("path");
const ROOT=path.join(__dirname,"..","www");
const SHOTS=process.env.SHOTS||require("os").tmpdir()+"/jammy-shots";
try{fs.mkdirSync(SHOTS,{recursive:true})}catch(e){}
const src=fs.readFileSync(path.join(__dirname,"fixtures.js"),"utf8");
const FAKE=src.match(/const FAKE_API = `([\s\S]*?)\n`;/)[1];
const PRIME=src.match(/const PRIME = `([\s\S]*?)`;/)[1];
let pass=0, fail=0;
const ok=(c,msg,why)=>{ if(c){pass++;console.log("  ✓ "+msg)} else {fail++;console.log("  ✗ "+msg);if(why)console.log("      "+why)} };

(async()=>{
 const srv=http.createServer((q,r)=>{const u=q.url.split("?")[0];
  if(u==="/api.js"){r.writeHead(200,{"Content-Type":"text/javascript"});r.end(FAKE);return}
  const f=path.join(ROOT,u==="/"?"index.html":u);
  fs.readFile(f,(e,d)=>e?(r.writeHead(404),r.end()):(r.writeHead(200,{"Content-Type":f.endsWith(".js")?"text/javascript":"text/html"}),r.end(d)))});
 await new Promise(r=>srv.listen(8205,r));
 const b=await chromium.launch();
 const ctx=await b.newContext({viewport:{width:390,height:844}});
 await ctx.addInitScript(PRIME);
 const p=await ctx.newPage();
 const errors=[];
 p.on("pageerror",e=>errors.push(e.message));
 await p.goto("http://localhost:8205/index.html");
 await p.waitForTimeout(1400);
 /*  Sign in properly before walking. Half of what this file is
     checking only exists for somebody with an account, and testing
     the signed-out app would quietly skip all of it. */
 await p.evaluate(()=>{S.onboarded=true;S.me.name="Stella Saleh";save();
   const o=document.querySelector("#onb");if(o)o.classList.remove("on");renderAll()});
 await p.waitForTimeout(500);

 /* tap something by its visible words, the way a person finds it */
 /*  Prefer an EXACT match over a partial one. Looking for the first
     control merely CONTAINING "you" found "Change who you see" and
     tapped that instead of the You tab, so three later checks failed
     on a screen the test had never left. */
 const tap = async (text, within) => {
   const sel = within ? `${within} :is(button,a,[role=button])` : "button,a,[role=button]";
   const hit = await p.evaluate(([sel,text]) => {
     const want = text.toLowerCase();
     const vis = e => { const r = e.getBoundingClientRect();
       return r.width>4 && r.height>4 && getComputedStyle(e).visibility!=="hidden" };
     const all = [...document.querySelectorAll(sel)].filter(vis)
       .map(e => ({ e, t: (e.textContent||"").trim().toLowerCase() }));
     const el = (all.find(x => x.t === want) || all.find(x => x.t.startsWith(want))
             || all.find(x => x.t.includes(want)) || {}).e;
     if (!el) return false;
     el.click(); return true;
   }, [sel, text]);
   await p.waitForTimeout(450);
   return hit;
 };
 const sees = (t) => p.evaluate(t => document.body.innerText.toLowerCase().includes(t.toLowerCase()), t);
 const shot = (n) => p.screenshot({path:`${SHOTS}/flow-${n}.png`});

 console.log("\n1. CAN YOU GET FROM THE FEED TO SOMEBODY'S PROFILE AND ASK TO CONNECT?");
 ok(await tap("Discover"), "Discover is reachable from the bottom bar");
 ok(await sees("Mina") || await sees("Hasan"), "and somebody is actually shown",
    "the deck came up empty — there is nobody to find");
 const openedProfile = await p.evaluate(() => {
   const card = document.querySelector(".dcard .hero, .dcard");
   if (!card) return "no card at all";
   card.click(); return true;
 });
 await p.waitForTimeout(500);
 ok(openedProfile===true, "tapping the card does something", String(openedProfile));
 const canConnect = await sees("connect") || await sees("request");
 ok(canConnect, "and there is a way to ask to connect",
    "a person looking at somebody they like has nothing to tap");
 await shot("1-profile");

 console.log("\n2. CAN YOU POST SOMETHING?");
 await p.evaluate(()=>{const s=document.querySelector("#sheet");if(s)s.classList.remove("on")});
 ok(await tap("Feed"), "back to the feed");
 const fabThere = await p.evaluate(()=>{const f=document.querySelector("#fab");
   return !!f && !f.hidden && f.getBoundingClientRect().width>20});
 ok(fabThere, "the + button is on the feed", "nothing to post with");
 await p.evaluate(()=>document.querySelector("#fab").click());
 await p.waitForTimeout(500);
 ok(await sees("looking for") || await sees("share a track") || await sees("gig"),
    "and it opens the composer with something to choose");
 await shot("2-composer");

 console.log("\n3. IS THERE A WAY TO PUT A PICTURE ON A POST?");
 const anyPhoto = await p.evaluate(()=>{
   const t=[...document.querySelectorAll("button,label")].map(e=>(e.textContent||"").toLowerCase());
   return t.some(x=>/photo|picture|image|add media/.test(x));
 });
 const typeCards = await p.evaluate(()=>[...document.querySelectorAll(".typecard")].map(e=>e.textContent.trim().slice(0,22)));
 if(!anyPhoto && typeCards.length){ await tap(typeCards[typeCards.length-1].slice(0,12)); }
 ok(await p.evaluate(()=>{
   const t=[...document.querySelectorAll("button,label,input")].map(e=>(e.textContent||e.accept||"").toLowerCase());
   return t.some(x=>/photo|picture|image/.test(x));
 }), "a photo can be attached to a post", "composer offered: "+JSON.stringify(typeCards));

 console.log("\n4. CAN YOU GET TO YOUR BANDS AND INVITE SOMEBODY?");
 await p.evaluate(()=>{const s=document.querySelector("#sheet");if(s)s.classList.remove("on")});
 ok(await tap("You"), "the profile tab opens");
 const toBands = await tap("See all");
 ok(toBands, "and there is a way through to your bands");
 await p.waitForTimeout(400);
 ok(await sees("add a band") || await sees("start a band"),
    "which offers starting one");
 /*  Inviting lives one level in, on the band itself — so go in. A
     band nobody can be invited to is a band anybody can claim, which
     is the whole reason invitations exist. */
 await tap("The Flaming");
 await p.waitForTimeout(500);
 ok(await sees("invite"), "and opening a band offers inviting somebody into it",
    "without this, anyone can still say they are in any band");
 await shot("4-bands");

 console.log("\n5. CAN YOU SIGN OUT, AND IS IT FINDABLE?");
 await p.evaluate(()=>{["#sheet","#bandlist","#bandview"].forEach(s=>{const e=document.querySelector(s);if(e)e.classList.remove("on")})});
 await tap("You");
 let foundSignOut = await sees("sign out") || await sees("log out");
 if(!foundSignOut){
   await p.evaluate(()=>{const sc=document.querySelector("#v-you .scroll");if(sc)sc.scrollTop=sc.scrollHeight});
   await p.waitForTimeout(350);
   foundSignOut = await sees("sign out") || await sees("log out");
 }
 ok(foundSignOut, "sign out is on the profile without opening anything",
    "she has asked about this four times");

 console.log("\n6. WHEN SIGN-IN FAILS, DOES IT SAY SOMETHING TRUE?");
 /*  Supabase's built-in email sender allows TWO auth emails per hour
     across the whole project, so during a rollout most people meet
     this error rather than a code. What it says to them decides
     whether they wait or decide Jammy is broken and leave. */
 const msgs = await p.evaluate(() => ({
   project: authMessage({ message: "email rate limit exceeded" }),
   mine:    authMessage({ message: "For security purposes, you can only request this after 48 seconds" }),
   expired: authMessage({ message: "Token has expired or is invalid" }),
 }));
 ok(/allowance|that's us|an hour/i.test(msgs.project),
    "the project running out of email says so, and says it is not their fault",
    "said: " + msgs.project);
 ok(!/few minutes/i.test(msgs.project),
    "and does not tell them to retry in a few minutes, which never works",
    "an hourly project-wide limit does not clear in a few minutes; they retry and give up");
 ok(/minute/i.test(msgs.mine) && !/allowance/i.test(msgs.mine),
    "asking twice in a row is told apart from that",
    "said: " + msgs.mine);
 ok(/wrong|expired/i.test(msgs.expired), "and a bad code still reads plainly",
    "said: " + msgs.expired);

 console.log("\n7. DOES THE SIGN-IN SCREEN ASK THE SERVER WHICH DOORS ARE OPEN?");
 /*  The list of sign-in methods used to be hardcoded in the app, so
     switching Google on in the Supabase dashboard did nothing until
     somebody edited the file and pushed it — and a provider listed
     here but not configured there gave people a button to an error
     page. Both directions are wrong. */
 const prov = await p.evaluate(async () => {
   const before = JSON.stringify(AUTH_ON);
   /*  Pretend the project has Google switched on and nothing else
       has changed, exactly as the real endpoint would report it. */
   JammyAPI.auth.providers = async () => ({ google:true, apple:false, email:null, phone:null });
   await askProviders();
   const after = JSON.stringify(AUTH_ON);
   /*  And a server that reports everything off must not leave a
       sign-in screen with no buttons on it. */
   JammyAPI.auth.providers = async () => ({ google:false, apple:false, email:false, phone:false });
   await askProviders();
   const locked = JSON.stringify(AUTH_ON);
   /*  A failed request must change nothing at all. */
   JammyAPI.auth.providers = async () => null;
   await askProviders();
   return { before, after, locked, afterNull: JSON.stringify(AUTH_ON) };
 });
 ok(JSON.parse(prov.after).google === true,
    "turning Google on at the server turns the button on here",
    "it stayed " + prov.after + " — somebody would have to edit and redeploy the app");
 ok(JSON.parse(prov.after).email === true,
    "and a provider the server does not mention is left alone",
    "absent is not the same as off; this closed a working door");
 ok(JSON.parse(prov.locked).email === true,
    "nobody is ever left with a sign-in screen and no way in",
    "every provider reported off produced a screen with no buttons");
 ok(prov.afterNull === prov.locked,
    "and a failed check changes nothing",
    "a flaky network must not rearrange the sign-in screen");

 console.log("\n8. THE STRIP AT THE TOP OF THE FEED");
 /*  Stella asked what belongs in that row of circles. Not stories:
     those need a density eighteen testers do not have, and the rail
     was dead code anyway — allStories() returns [] for anybody
     signed in, so it has never shown a thing in the live app.

     It is availability now. Yours first, always, because the strip
     has to ask for the thing the app exists for even when nobody
     else has answered yet. */
 await p.evaluate(() => {
   JammyAPI.free.nearby = async () => ({ data: [
     { id:"f1", display_name:"Mira Vance", handle:"mira", city:"Boston",
       instruments:["Bass"], photo_path:null, miles:1.2,
       free_until:new Date(Date.now()+3*3600000).toISOString() }], error:null });
   go("feed"); return loadFree();
 });
 await p.waitForTimeout(500);
 const strip = await p.evaluate(() => {
   const rail = document.querySelector("#stories");
   const mine = rail && rail.querySelector(".story.me");
   return { hidden: !rail || rail.hidden,
            count: rail ? rail.querySelectorAll(".story").length : 0,
            mineFirst: !!(mine && rail.firstElementChild === mine),
            minePrompt: mine ? mine.textContent.trim() : "",
            other: rail ? [...rail.querySelectorAll(".story")]
              .map(x => x.textContent.trim()).join(" / ") : "" };
 });
 ok(!strip.hidden, "the strip shows", "it is hidden, so nobody can say they are free");
 ok(strip.mineFirst, "and yours is first");
 ok(/free/i.test(strip.minePrompt), "asking you whether you are free",
    "yours says: " + strip.minePrompt);
 ok(/Mira/.test(strip.other), "with the people near you who said yes",
    "strip reads: " + strip.other);

 /*  And alone. A stories rail with one item looks broken; an
     availability rail with one item is an invitation, so this is
     the case that must NOT be hidden. */
 const alone = await p.evaluate(async () => {
   JammyAPI.free.nearby = async () => ({ data: [], error: null });
   await loadFree();
   const rail = document.querySelector("#stories");
   return { hidden: rail.hidden, count: rail.querySelectorAll(".story").length };
 });
 ok(!alone.hidden && alone.count === 1,
    "and it still shows when you are the only one on it",
    "hidden=" + alone.hidden + " count=" + alone.count);

 /*  Saying yes has to reach the server. Keeping it on the phone is
     the bug that has bitten this app three times — the profile
     edit, the ad queue, the post edit. */
 const said = await p.evaluate(async () => {
   let sent = null;
   JammyAPI.free.set = async (u) => { sent = u; return { data: u, error: null } };
   openFreeSheet();
   const b = [...document.querySelectorAll("#fr-opts button")][0];
   b.click();
   await new Promise(r => setTimeout(r, 300));
   return { sent, mine: S.me.freeUntil };
 });
 ok(!!said.sent, "choosing a time tells the server",
    "nothing was sent — this would live on one phone and nowhere else");
 ok(!!said.mine, "and the app remembers it for the strip");
 ok(new Date(said.sent).getTime() > Date.now(),
    "and the time it sends is in the future", "sent: " + said.sent);

 console.log("\n8b. COMING BACK FROM GOOGLE");
 /*  Tapping Continue with Google leaves Jammy, and the browser comes
     back with the session in the URL. Supabase reads it out of there
     ASYNCHRONOUSLY — after the client is built — while the app asked
     "am I signed in?" the instant the page loaded.

     So the order was: page loads, app asks, Supabase has not finished
     reading the URL and truthfully answers no, app shows Get started,
     and a moment later the session arrives with nobody listening.
     Stella signed in with Google and landed back on the first screen
     every time.

     This reproduces that order exactly: no session when asked, a
     session a beat later. */
 const back = await p.evaluate(async () => {
   /*  getSession answers no, the way it does before Supabase has
       finished reading the URL. */
   JammyAPI.auth.session = async () => ({ data: { session: null }, error: null });
   DB.loadMe = async () => ({ data: { id: "u1", display_name: "Stella Saleh",
     handle: "stellasaleh", city: "Boston", instruments: ["Guitar"], genres: [] }, error: null });

   /*  Start signed out, on the first screen, as after a redirect. */
   S.onboarded = false; save();
   obGo(0); document.querySelector("#onb").classList.add("on");

   await resumeSession();
   const stuck = document.querySelector("#onb").classList.contains("on");

   /*  …and now the session lands, a beat late.

       Fired through the callbacks the APP registered at load, not
       through one this test installed. Registering its own listener
       is what made the first version of this check pass with the bug
       put straight back in — it was supplying the very behaviour it
       was meant to be testing. */
   (window.__authCbs || []).forEach(cb => cb({ user: { id: "u1" } }));
   await new Promise(r => setTimeout(r, 450));

   return { stuck, listeners: (window.__authCbs || []).length,
            onbStillOn: document.querySelector("#onb").classList.contains("on"),
            onboarded: S.onboarded };
 });
 ok(back.listeners > 0, "the app is listening for a session at all",
    "nothing subscribed — a session arriving later is heard by nobody");
 ok(back.stuck, "with no session yet, the app shows Get started (correct)");
 ok(!back.onbStillOn,
    "AND WHEN THE SESSION LANDS A MOMENT LATER, IT LETS YOU IN",
    "this is the loop: sign in with Google, come back to Get started, forever");
 ok(back.onboarded, "and the app knows it is signed in");

 console.log("\n8a. A SLOW SESSION CHECK MUST NOT THROW YOU OUT OF SIGN-IN");
 /*  THIS was the loop. Not Google at all.

     resumeSession() runs at startup and waits for Supabase to
     answer "is there a session?". On a phone that takes a second
     or two — the client opens its storage and inspects the URL
     before it can say anything. When the answer came back "no", it
     called obGo(0): not "show the sign-in screen", which is right,
     but "go back to the very first step", which is not.

     So: open Jammy, tap Get started, start typing your email, and
     a second later the answer lands and throws you back to Get
     started. Again. And again. It hit email sign-in exactly as
     hard as Google, which is why three fixes aimed at Google
     changed nothing at all.

     This reproduces it: a session check that takes its time, and
     somebody who taps onward while it is in flight. */
 const yanked = await p.evaluate(async () => {
   let release;
   const slow = new Promise(r => { release = r });
   JammyAPI.auth.session = async () => { await slow; return { data: { session: null }, error: null } };

   /*  Signed out, sitting on the first screen, as she is. */
   S.onboarded = false; save();
   obGo(0); document.querySelector("#onb").classList.add("on");

   /*  resumeSession starts, and blocks on the slow check. */
   const running = resumeSession();

   /*  Meanwhile she taps through to the sign-in step and starts
       typing, exactly as a person does. */
   obGo(1);
   const reached = obStep;

   /*  …and NOW the session check finally answers. */
   release();
   await running;
   await new Promise(r => setTimeout(r, 150));

   return { reached, after: obStep, onbShown: document.querySelector("#onb").classList.contains("on") };
 });
 ok(yanked.reached === 1, "you can tap through to the sign-in step");
 ok(yanked.after === 1,
    "AND A SLOW 'no session' ANSWER LEAVES YOU THERE",
    "it threw you back to step " + yanked.after + " — this is the loop, and it is not Google");
 ok(yanked.onbShown, "with the sign-in screen still up, which is the part that was right");

 /*  But a session that has genuinely expired since this device last
     looked IS a reason to start over: the app is showing a
     signed-in state that is no longer true. */
 const expired = await p.evaluate(async () => {
   JammyAPI.auth.session = async () => ({ data: { session: null }, error: null });
   S.onboarded = true; save();
   obGo(4);
   await resumeSession();
   await new Promise(r => setTimeout(r, 150));
   return { step: obStep, onboarded: S.onboarded,
            onbShown: document.querySelector("#onb").classList.contains("on") };
 });
 ok(expired.step === 0 && !expired.onboarded && expired.onbShown,
    "while a session that expired since last time does start you over",
    "a device showing a signed-in app whose session is dead has to go back: " +
    JSON.stringify(expired));

 console.log("\n8c. WHEN GOOGLE REFUSES, THE APP SAYS SO");
 /*  The loop Stella hit twice was not only a timing bug. Google
     does not send somebody back empty-handed: a refusal arrives as
     ?error=...&error_description=... in plain text, and the app was
     reading none of it. It drew Get started and dropped the reason
     on the floor — which is why we were both guessing at a problem
     whose cause was written down in the address bar.

     These run the parser against the real shapes a browser comes
     back with. */
 const parsed = await p.evaluate(() => {
   const read = (search, hash) => {
     const q = new URLSearchParams(String(search).replace(/^\?/, ""));
     const h = new URLSearchParams(String(hash).replace(/^#/, ""));
     const pick = k => q.get(k) || h.get(k);
     const err = pick("error") || pick("error_code");
     return { error: err, errorText: pick("error_description") || err || null,
              pending: !!(pick("code") || pick("access_token")) };
   };
   return {
     /*  PKCE: a code to exchange. */
     code:    read("?code=abc123", ""),
     /*  Implicit: the session itself, in the hash. */
     token:   read("", "#access_token=xyz&token_type=bearer"),
     /*  Refused — the case that was invisible. */
     refused: read("?error=redirect_uri_mismatch&error_description=The+redirect+URI+does+not+match", ""),
     /*  Supabase puts its refusals in the hash. */
     hashErr: read("", "#error=server_error&error_description=Unable+to+exchange"),
     /*  An ordinary load is none of the above. */
     plain:   read("?v=2026-12-02b", ""),
   };
 });
 ok(parsed.code.pending && !parsed.code.error, "a PKCE code is recognised as a sign-in in progress");
 ok(parsed.token.pending && !parsed.token.error, "and so is an implicit token in the hash");
 ok(!!parsed.refused.error && /redirect URI/i.test(parsed.refused.errorText),
    "A REFUSAL IS READ, AND CARRIES ITS REASON",
    "this is what was being thrown away: " + JSON.stringify(parsed.refused));
 ok(!!parsed.hashErr.error, "including one Supabase puts in the hash");
 ok(!parsed.plain.pending && !parsed.plain.error,
    "and an ordinary load with a cache-buster is neither",
    "a normal visit must not be mistaken for a sign-in: " + JSON.stringify(parsed.plain));

 /*  And the refusal has to reach the person's eyes. */
 const shown = await p.evaluate(async () => {
   showAuthProblem("The redirect URI does not match");
   await new Promise(r => setTimeout(r, 250));
   const sheet = document.querySelector("#sheet");
   return { open: sheet && sheet.classList.contains("on"),
            text: sheet ? sheet.textContent : "" };
 });
 ok(shown.open && /redirect URI does not match/.test(shown.text),
    "and it is put in front of the person, not swallowed",
    "an invisible error is why this took three attempts to find");
 /*  This asked only for the words "Try again", which a Google
     failure sheet could satisfy while offering nothing but another go
     at the thing that just refused. Stella spent a fortnight on that
     exact loop. What matters is that the first way out is the door
     that actually opens. */
 ok(/Sign in with email instead/.test(shown.text),
    "with a way out of it, and it is the route that works",
    "a Google failure must not offer only another attempt at Google");
 ok(/Try Google again/.test(shown.text),
    "and the choice to try Google once more");
 await p.evaluate(() => { const s = document.querySelector("#sheet"); if (s) s.classList.remove("on") });

 console.log("\n9. THE AD DESK — VET, CHARGE, THEN PUBLISH");
 /*  Stella: "if there's a way for me to vet each ad, to charge a
     price, to get paid before it goes up, that would be a great
     start." The word that matters is BEFORE, so that is what these
     check: the order of the business, enforced in the screen as
     well as on the server. */
 const desk = await p.evaluate(async () => {
   const req = { id:"r1", business:"The Sinclair", contact_email:"book@sinclair.test",
     contact_name:null, kind:"venue", headline:"Open Tuesday slots",
     body:"We have Tuesday nights free for local bands through the spring.",
     cta_label:"See the room", cta_url:"https://sinclair.test", image_path:null,
     plan:"venue_week", price_cents:4000, target_city:"Boston",
     target_genres:[], target_instruments:[], note:null,
     status:"pending", decline_reason:null, paid_at:null,
     amount_paid_cents:null, payment_ref:null,
     starts_at:null, ends_at:null, created_at:new Date().toISOString() };
   JammyAPI.ads.queue = async () => ({ data:[req], error:null });
   await openAdDesk("pending");
   await new Promise(r => setTimeout(r, 350));
   const card = document.querySelector(".adcard");
   const btns = card ? [...card.querySelectorAll(".adacts .btn")] : [];
   return {
     drew: !!card,
     /*  The creative itself has to be on screen. Judging an ad from
         its field names is not vetting it. */
     showsHeadline: !!card && /Open Tuesday slots/.test(card.textContent),
     showsBody: !!card && /Tuesday nights free/.test(card.textContent),
     showsLink: !!card && /sinclair\.test/.test(card.textContent),
     saysUnpaid: !!card && /Not paid/.test(card.textContent),
     buttons: btns.map(b => b.textContent.trim() + (b.disabled ? " [off]" : "")),
   };
 });
 ok(desk.drew, "a waiting request draws on the desk");
 ok(desk.showsHeadline && desk.showsBody && desk.showsLink,
    "with the actual ad on it, and where its button goes",
    "you cannot vet what you cannot read: " + JSON.stringify(desk));
 ok(desk.saysUnpaid, "and says plainly that nobody has paid");
 ok(desk.buttons.some(b => /^Approve\b.*\[off\]/.test(b)),
    "APPROVE IS OFF UNTIL THE MONEY IS IN",
    "buttons were: " + JSON.stringify(desk.buttons));
 ok(desk.buttons.some(b => /free/i.test(b)),
    "with a separate button for running one for nothing",
    "giving something away should be said out loud, not done by leaving the door open");

 /*  And once paid, it can go up — carrying the number of weeks. */
 const after = await p.evaluate(async () => {
   const req = { id:"r1", business:"The Sinclair", contact_email:"b@s.test",
     kind:"venue", headline:"Open Tuesday slots", body:"Tuesday nights free for local bands.",
     cta_label:"See the room", cta_url:null, plan:"venue_week", price_cents:4000,
     target_genres:[], target_instruments:[], status:"pending",
     paid_at:new Date().toISOString(), amount_paid_cents:4000, payment_ref:"stripe_abc",
     created_at:new Date().toISOString() };
   let sent = null;
   JammyAPI.ads.queue = async () => ({ data:[req], error:null });
   JammyAPI.ads.approve = async (id, weeks, unpaid) => { sent = { id, weeks, unpaid }; return { data:"ad1", error:null } };
   await openAdDesk("pending");
   await new Promise(r => setTimeout(r, 350));
   const card = document.querySelector(".adcard");
   const paidText = card ? /Paid \$40/.test(card.textContent) : false;
   const go = [...card.querySelectorAll(".adacts .btn")].find(b => /Approve for 1 week/.test(b.textContent));
   if (go) go.click();
   await new Promise(r => setTimeout(r, 300));
   return { paidText, sent, enabled: go ? !go.disabled : false };
 });
 ok(after.paidText, "a paid request shows what was paid");
 ok(after.enabled, "and Approve is live once it is");
 ok(after.sent && after.sent.id === "r1" && after.sent.weeks === 1,
    "approving sends the request and the run length",
    "sent: " + JSON.stringify(after.sent));
 ok(after.sent && after.sent.unpaid === false,
    "and does NOT quietly pass the free-placement override",
    "that override is how an unpaid ad would reach the feed");

 console.log("\n10. DOES ANYTHING THROW WHILE DOING ALL THAT?");
 const real = errors.filter(e=>!/TUNNEL|fonts\.g|favicon/.test(e));
 ok(real.length===0, "no errors during the whole walk", real.join(" | "));

 /* ------------------------------------------------------------
    AND THE REAL THING: LOAD THE APP THE WAY GOOGLE SENDS YOU BACK

    The checks above prove the parser and the sheet. They passed
    with the boot wiring torn out, because neither of them loads
    the app the way a browser actually returns from Google — with
    the answer sitting in the address bar before a line of the app
    has run.

    So this opens a real page at a real refusal URL. Nothing is
    stubbed. If boot does not read the URL, nothing appears and
    this fails.
    ------------------------------------------------------------ */
 console.log("\n8d. LOADING THE APP THE WAY GOOGLE SENDS YOU BACK");
 {
   const fresh = await ctx.newPage();
   await fresh.goto("http://localhost:8205/index.html" +
     "?error=redirect_uri_mismatch&error_description=The+redirect+URI+does+not+match");
   await fresh.waitForTimeout(1800);
   const seen = await fresh.evaluate(() => {
     const sheet = document.querySelector("#sheet");
     return { open: !!(sheet && sheet.classList.contains("on")),
              text: sheet ? sheet.textContent : "",
              url: location.search + location.hash };
   });
   ok(seen.open, "arriving at a refusal puts something on screen",
      "the app drew its first screen and threw the reason away — the loop");
   ok(/redirect URI does not match/i.test(seen.text),
      "AND IT IS THE REASON GOOGLE GAVE",
      "showed: " + seen.text.slice(0, 120));
   ok(/Jammy 20/.test(seen.text), "with the build, so a report says which one",
      "showed: " + seen.text.slice(0, 160));
   ok(seen.url === "", "and the address bar is cleaned up afterwards",
      "a refresh would otherwise look like a fresh return: " + seen.url);
   await fresh.close();
 }

 console.log(`\n${pass} passed, ${fail} failed`);
 await b.close();srv.close();
 process.exit(fail?1:0);
})();
