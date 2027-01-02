/*  The whole trip a new musician takes from the Instagram post, tapped
    through screen by screen the way a person would: jammy.social/join,
    pick an @name, Claim, then every sign-up screen in the app, into the
    feed. Once in an ordinary phone browser and once inside Instagram's
    own browser, which is where "Link in bio" actually opens.

    Stella, 2 Jan 2027: "are you confident that the join feature works
    and what happens when someone goes through it? Do they access the
    web app? Test it thoroughly before I post"

    Nothing here reaches the real database: supabase.co and Cloudflare
    are answered inside the test. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const REPO = [path.join(__dirname, ".."), "/home/claude/jammy"].find(d => fs.existsSync(path.join(d, "join", "index.html"))) || "";
const SITE = REPO || path.join(__dirname, "..", "site");
const APP = fs.existsSync(path.join(SITE, "app", "index.html")) ? path.join(SITE, "app") : path.join(__dirname, "..", "www");
const PORT = 8171;
const SHOTS = process.env.SHOTS || "";
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); }
                          else { fail++; console.log("  ✗ " + w + (e ? "\n      " + String(e).slice(0, 500) : "")); } };

/*  The pretend server is the one the join test already uses, with a
    brand-new person in it: no session and no profile until they type
    the right code. */
const src = fs.readFileSync(path.join(__dirname, "prelaunch.browser.js"), "utf8");
const FAKE = src.slice(src.indexOf("const FAKE = `") + 14, src.indexOf("`;\nconst TYPES"));
const NEWBIE = `
(function(){
  const ok=d=>Promise.resolve({data:d,error:null});
  const A=window.__api;
  window.__session=null; window.__profile=null; window.__emails=[]; window.__tokens=[];
  A.auth.session=()=>ok({session:window.__session});
  A.auth.user=()=>ok({user:window.__session&&window.__session.user});
  A.auth.providers=()=>Promise.resolve({email:true,phone:false,google:true,apple:false});
  A.auth.sendEmailCode=(e,t)=>{ window.__emails.push(e); window.__tokens.push(t); return ok({}) };
  A.auth.verifyEmail=(e,code,t)=>{
    window.__tokens.push(t);
    if(code!=="123456")return Promise.resolve({data:null,error:{message:"Token has expired or is invalid"}});
    window.__session={access_token:"x",user:{id:"new1",email:e,app_metadata:{provider:"email"}}};
    return ok({session:window.__session,user:window.__session.user}) };
  A.profile.mine=()=>ok(window.__profile);
  A.profile.create=(p)=>{ window.__created=p;
    window.__profile={id:"new1",display_name:p.name,handle:p.handle,city:p.city,instruments:p.instruments,genres:p.genres,
      looking_for:"",bio:"",photo_path:null,rehearsal_days:[],has_location:false,remote_ok:true,is_banned:false,
      terms_agreed_at:new Date().toISOString(),founding_member:true};
    return ok(window.__profile) };
})();`;
const TURNSTILE = `window.turnstile={render:(el,o)=>{window.__ts=o;return 1},reset:()=>{},
  execute:()=>setTimeout(()=>window.__ts.callback("human-ok"),50)};`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml" };

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const ANDROID_IG = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 361.0.0.35.82 Android (34/14; 420dpi; 1080x2205; Google/google; Pixel 8; shiba; shiba; en_US; 672123456)";
const INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22C152 Instagram 361.0.0.35.82 (iPhone15,3; iOS 18_2; en_US; en; scale=3.00; 1290x2796; 672123456)";

(async () => {
  const srv = http.createServer((req, res) => {
    let u = decodeURIComponent(req.url.split("?")[0]);
    if (u === "/app/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE + NEWBIE); return; }
    if (u.endsWith("/")) u += "index.html";
    const f = u.startsWith("/app/") ? path.join(APP, u.slice(5)) : path.join(SITE, u);
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));
  const browser = await chromium.launch();

  const journey = async (label, ua, q) => {
    console.log("\n" + label);
    const errors = [], live = [];
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: ua, isMobile: true, hasTouch: true });
    await ctx.route(/^https?:\/\/(?!localhost)/, async (route) => {
      const url = route.request().url();
      if (/challenges\.cloudflare\.com/.test(url)) return route.fulfill({ status: 200, contentType: "text/javascript", body: TURNSTILE });
      if (/supabase\.co/.test(url)) {
        live.push(url);
        let body = {}; try { body = route.request().postDataJSON() || {}; } catch (e) {}
        if (/rpc\/handle_status/.test(url)) return route.fulfill({ status: 200, contentType: "application/json",
          body: JSON.stringify({ handle: body.p_handle, available: true, reason: null, message: "@" + body.p_handle + " is free.", suggestions: [] }) });
        if (/rpc\/prelaunch_stats/.test(url)) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ members: 6, founding: 6, founding_left: 94 }) });
        return route.fulfill({ status: 404, body: "{}" });
      }
      return route.abort();   /* fonts, maps and the like: not needed, never real */
    });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    const shot = async (n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, n + ".png") }); };
    const step = () => p.evaluate(() => STEPS[obStep].id);
    const tag = ua === INSTAGRAM ? "ig-" : "web-";

    /* 1. The join page, from the link in bio */
    await p.goto(`http://localhost:${PORT}/join/${q}`);
    await p.waitForTimeout(500);
    await p.fill("#h", ""); await p.type("#h", "newplayer");
    await p.waitForTimeout(700);
    ok(/@newplayer is free/.test(await p.textContent("#status")), "the join page checks the @name as it's typed");
    await shot(tag + "1-join");
    await Promise.all([p.waitForNavigation(), p.click("#go")]);
    await p.waitForTimeout(1500);
    ok(/\/app\/\?handle=newplayer/.test(p.url()), "Claim opens the Jammy web app itself, carrying the @name", p.url());

    /* 2. Welcome */
    ok((await p.evaluate(() => document.querySelector("#onb").classList.contains("on"))) && (await step()) === "welcome",
       "a new person lands on the Jammy welcome screen", await step());
    await shot(tag + "2-welcome");
    await p.click("#ob-next"); await p.waitForTimeout(400);

    /* 3. How to sign in */
    const ways = await p.$$eval("#ob-body [data-m]", bs => bs.map(b => b.dataset.m));
    const hint = await p.$("#ob-inapp");
    await shot(tag + "3-signin");
    ok(ways[0] === "email" && ways.includes("google"), "email first, and Continue with Google is there too", JSON.stringify(ways));
    ok(!(await p.textContent("#ob-inapp")).trim(), "with nothing else in the way");
    if (ua === INSTAGRAM) {
      await p.evaluate(() => { window.__oauth = 0; const A = window.JammyAPI.auth;
        A.googleOAuth = A.googleIdToken = A.appleOAuth = () => { window.__oauth++; return Promise.resolve({ data: null, error: null }); }; });
      await p.click('#ob-body [data-m="google"]'); await p.waitForTimeout(400);
      const box = await p.textContent("#ob-inapp");
      ok(/doesn't work inside Instagram/.test(box) && /Open in external browser/.test(box),
         "inside Instagram, tapping Google says why it can't work there and exactly how to get out", box);
      ok(/Or use email/.test(box), "and that email works right where they are");
      const link = await p.textContent("#ob-inurl");
      ok(/jammy|localhost/.test(link) && /handle=newplayer/.test(link) && /from=ann_fiddle/.test(link),
         "the link to open elsewhere carries their @name and invite with it", link);
      ok((await p.evaluate(() => window.__oauth)) === 0, "and it never sends them to Google's error page");
      await shot(tag + "3b-google-inapp");
    }
    await p.click('#ob-body [data-m="email"]'); await p.waitForTimeout(400);

    /* 4. Email and code */
    ok((await step()) === "code", "email asks for the address");
    await p.fill("#ob-contact", "new.player@gmail.com"); await p.dispatchEvent("#ob-contact", "input");
    await p.click("#ob-next"); await p.waitForTimeout(700);
    ok((await p.evaluate(() => window.__emails.slice(-1)[0])) === "new.player@gmail.com", "Send code sends a code to that address");
    ok((await p.evaluate(() => window.__tokens[0])) === "human-ok", "after the are-you-a-person check passes");
    ok(await p.isVisible("#ob-code"), "and a box for the 6-digit code appears");
    await shot(tag + "4-code");
    await p.fill("#ob-code", "111111"); await p.dispatchEvent("#ob-code", "input");
    await p.click("#ob-next"); await p.waitForTimeout(600);
    ok((await step()) === "code" && (await p.inputValue("#ob-code")) === "", "a wrong code is turned away, and the box clears to try again");
    await p.fill("#ob-code", "123456"); await p.dispatchEvent("#ob-code", "input");
    await p.click("#ob-next"); await p.waitForTimeout(800);
    ok((await step()) === "age", "the right code signs them in and moves on", await step());

    /* 5. Age */
    await p.fill("#ob-dob", "2010-03-03"); await p.dispatchEvent("#ob-dob", "change");
    ok(await p.isDisabled("#ob-next") && /Come back at 18/.test(await p.textContent("#ob-agewarn")), "under 18 is stopped here");
    await p.fill("#ob-dob", "1998-03-03"); await p.dispatchEvent("#ob-dob", "change");
    await p.click("#ob-next"); await p.waitForTimeout(500);

    /* 6. Name: the @name from the join page is waiting */
    ok((await step()) === "name", "then their name");
    await p.waitForTimeout(500);
    ok((await p.inputValue("#ob-handle")) === "@newplayer", "the @name they picked on the join page is already filled in", await p.inputValue("#ob-handle"));
    ok(/@newplayer is free/.test(await p.textContent("#ob-hstat")), "and checked again");
    await p.fill("#ob-name", "New Player"); await p.dispatchEvent("#ob-name", "input");
    await p.fill("#ob-city", "Seattle"); await p.dispatchEvent("#ob-city", "input");
    await p.waitForTimeout(300);
    await shot(tag + "6-name");
    await p.click("#ob-next"); await p.waitForTimeout(600);
    ok((await p.evaluate(() => (window.__claims || []).slice(-1)[0])) === "newplayer", "Continue takes the @name for them");

    /* 7. Instruments, genres */
    ok((await step()) === "instruments", "then instruments", await step());
    await p.click("#ob-picker button:not([disabled])"); await p.waitForTimeout(200);
    if (await p.isDisabled("#ob-next")) { await p.click("#ob-picker .pick, #ob-picker [data-i], #ob-picker button >> nth=1"); await p.waitForTimeout(200); }
    await p.click("#ob-next"); await p.waitForTimeout(400);
    ok((await step()) === "genres", "then genres", await step());
    await p.click("#ob-body [data-p]"); await p.click("#ob-next"); await p.waitForTimeout(400);

    /* 8. Notifications, rules */
    ok((await step()) === "notifications", "then notifications (can be skipped)", await step());
    await p.click("#ob-later"); await p.waitForTimeout(400);
    ok((await step()) === "rules", "then the house rules");
    ok(await p.isDisabled("#ob-next"), "which have to be agreed to");
    await p.click("#ob-agree"); await p.click("#ob-next"); await p.waitForTimeout(1200);

    /* 9. In */
    const made = await p.evaluate(() => window.__created);
    ok(made && made.handle === "newplayer" && made.name === "New Player" && made.city === "Seattle" && made.birthDate === "1998-03-03",
       "their account is created with everything they entered", JSON.stringify(made));
    ok((await p.evaluate(() => window.__inviter || null)) === (q.includes("from=") ? "ann_fiddle" : null),
       q.includes("from=") ? "the friend whose invite link they used is credited" : "no inviter when nobody invited them");
    ok(await p.evaluate(() => localStorage.getItem("jammy:join") === null), "the join link is forgotten once they're in");
    await shot(tag + "9-done");
    const doneBtn = await p.$("#ob-next");
    if (doneBtn) { await doneBtn.click(); await p.waitForTimeout(800); }
    ok(await p.evaluate(() => !document.querySelector("#onb").classList.contains("on")), "and they're inside the app");
    await p.evaluate(() => go("you")); await p.waitForTimeout(500);
    const you = await p.evaluate(() => document.querySelector(".youhead") && document.querySelector(".youhead").innerText);
    ok(/New Player/.test(you || "") && /newplayer/.test(you || ""), "their profile shows their name and @name", you);
    ok(await p.evaluate(() => !!document.querySelector(".youhead .founding")), "with the Founding member star");
    await shot(tag + "10-profile");
    const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    ok(w[0] <= w[1], "nothing spills off the side of the phone", JSON.stringify(w));
    ok(!live.some(u => !/handle_status|prelaunch_stats/.test(u)), "the test never wrote to the real database", live.join(" "));
    ok(errors.length === 0, "no errors anywhere on the way", errors.join(" | "));
    await ctx.close();
  };

  await journey("A NEW MUSICIAN IN SAFARI ON AN IPHONE", IPHONE, "");
  await journey("THE SAME, INSIDE INSTAGRAM'S BROWSER (LINK IN BIO), WITH A FRIEND'S INVITE", INSTAGRAM, "?from=ann_fiddle");

  console.log("\nINSIDE INSTAGRAM ON ANDROID");
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: ANDROID_IG, isMobile: true });
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => /supabase\.co/.test(r.request().url()) ? r.fulfill({ status: 404, body: "{}" }) : r.abort());
    const p = await ctx.newPage();
    const errs = []; p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(`http://localhost:${PORT}/app/?handle=bassbot&src=join`); await p.waitForTimeout(1500);
    await p.click("#ob-next"); await p.waitForTimeout(400);
    await p.evaluate(() => { const A = window.JammyAPI.auth; window.__oauth = 0; A.googleOAuth = A.googleIdToken = () => { window.__oauth++; return Promise.resolve({}); }; });
    await p.click('#ob-body [data-m="google"]').catch(() => {}); await p.waitForTimeout(600);
    const out = await p.evaluate(() => window.__outside || "").catch(() => "");
    ok(/^intent:\/\/.*handle=bassbot.*package=com\.android\.chrome/.test(out), "tapping Google opens the same page in Chrome, @name and all", out);
    ok((await p.evaluate(() => window.__oauth).catch(() => 0)) === 0, "without trying Google inside Instagram");
    ok(/Open in Chrome/.test(await p.textContent("#ob-inapp").catch(() => "")), "and says what to do if Chrome doesn't open");
    ok(errs.length === 0, "no errors", errs.join(" | "));
    await ctx.close();
  }

  await browser.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
