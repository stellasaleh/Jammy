/*  A BRAND-NEW PERSON, ON A PHONE, START TO FINISH.

    28 Dec: Stella's friend opened the link she texted him, switched
    back to Messages and returned, and the welcome screen said
    "permission denied for function feed_ranked". He never got as far
    as asking for a code.

    Every other test runs against a fake server that says yes to
    everything, which is why none of them saw it: the real server
    refuses an account's feed, messages and bands to somebody who has
    no account yet, and the app printed the refusal word for word.

    So this fake plays the real server's rules:

      - signed out, you may sign in and ask which ways in exist, and
        nothing that belongs to an account;
      - a session exists only once the emailed code is verified;
      - and, like supabase.js, it announces SIGNED_IN again every
        time the page becomes visible.

    Then it walks the whole sign-up the way a person on an iPhone
    does it: leaving for another app and coming back at every step,
    and having the page thrown away while they fetch the code.      */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");

const ROOT = path.join(__dirname, "..", "www");
const src = fs.readFileSync(path.join(__dirname, "fixtures.js"), "utf8");
const FAKE = src.match(/const FAKE_API = `([\s\S]*?)\n`;/)[1];

let pass = 0, fail = 0;
const ok = (c, msg, why) => { if (c) { pass++; console.log("  ✓ " + msg) }
  else { fail++; console.log("  ✗ " + msg); if (why) console.log("      " + why) } };

/*  Runs before the app, on every load (a reload included). */
const SERVER_RULES = `
(() => {
  const signedIn = () => { try { return sessionStorage.getItem("t:ses") === "1" } catch (e) { return false } };
  window.__NOSESSION = !signedIn();
  window.__refused = []; window.__shown = [];
  /*  What a signed-out visitor may ask the real server for. */
  const OPEN = ["auth", "ads.amStaff", "radio.chart", "feed.mediaUrl"];
  const open = p => OPEN.some(o => p === o || p.startsWith(o + "."));
  const guard = (obj, pfx) => {
    for (const k of Object.keys(obj)) {
      const p = pfx ? pfx + "." + k : k, v = obj[k];
      if (open(p)) continue;
      if (typeof v === "function") obj[k] = function (...a) {
        if (!signedIn()) { window.__refused.push(p);
          return Promise.resolve({ data: null, error: { code: "42501",
            message: "permission denied for function " + p.replace(/\\./g, "_") } }) }
        return v.apply(this, a) };
      else if (v && typeof v === "object" && !Array.isArray(v)) guard(v, p);
    }
  };
  const announce = () => (window.__authCbs || []).forEach(cb => {
    try { cb({ access_token: "x", user: { id: "u-new" } }, "SIGNED_IN") } catch (e) {} });
  let api;
  Object.defineProperty(window, "JammyAPI", { configurable: true, get() { return api }, set(v) {
    /*  No account until the code is checked, no profile until one is made. */
    v.auth.session = () => Promise.resolve({ data: { session: signedIn() ? { access_token: "x" } : null }, error: null });
    v.auth.providers = () => Promise.resolve({ email: true, google: true, apple: false, phone: false });
    v.auth.sendEmailCode = () => { window.__sent = (window.__sent || 0) + 1; return Promise.resolve({ data: {}, error: null }) };
    v.auth.verifyEmail = () => { sessionStorage.setItem("t:ses", "1"); window.__NOSESSION = false;
      setTimeout(announce, 0); return Promise.resolve({ data: {}, error: null }) };
    const made = () => { try { return JSON.parse(sessionStorage.getItem("t:profile") || "null") } catch (e) { return null } };
    v.profile.mine = () => Promise.resolve({ data: made(), error: null });
    v.profile.create = (f) => { const row = Object.assign({ id: "u-new", handle: "alexmoreno", display_name: "Alex Moreno",
        city: "Boston", instruments: ["Bass"], genres: ["Jazz"], bio: "" }, f || {});
      sessionStorage.setItem("t:profile", JSON.stringify(row)); return Promise.resolve({ data: row, error: null }) };
    guard(v, "");
    api = v;
  } });
  /*  supabase.js: coming back to a page with a session says SIGNED_IN. */
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && signedIn()) setTimeout(announce, 0) });
  document.addEventListener("DOMContentLoaded", () => {
    const t = document.getElementById("toast");
    if (t) new MutationObserver(() => { if (t.textContent) window.__shown.push(t.textContent) })
      .observe(t, { childList: true, characterData: true, subtree: true });
  });
})();
`;

(async () => {
  const srv = http.createServer((q, r) => {
    const u = q.url.split("?")[0];
    if (u === "/api.js") { r.writeHead(200, { "Content-Type": "text/javascript" }); r.end(FAKE); return }
    const f = path.join(ROOT, u === "/" ? "index.html" : u);
    const ct = f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : "text/html";
    fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end())
      : (r.writeHead(200, { "Content-Type": ct }), r.end(d)));
  });
  await new Promise(r => srv.listen(8247, r));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1" });
  await ctx.addInitScript(SERVER_RULES);
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", e => { if (!/TUNNEL|fonts\.g|favicon/.test(e.message)) errs.push(e.message) });

  const wait = ms => p.waitForTimeout(ms);
  const step = () => p.evaluate(() => STEPS[obStep].id);
  const onb = () => p.evaluate(() => document.querySelector("#onb").classList.contains("on"));
  /*  Switch to Messages and back. */
  const awayAndBack = async () => {
    await p.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("blur"));
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await wait(450);
  };
  const raw = () => p.evaluate(() => (window.__shown || []).filter(t =>
    /permission|denied|function|42501|jwt|PGRST|rpc/i.test(t)));

  await p.goto("http://localhost:8247/index.html");
  await wait(1500);

  console.log("\n1. OPENING THE LINK");
  ok(await onb() && await step() === "welcome", "a new person sees Get started");
  await awayAndBack(); await awayAndBack();
  ok((await raw()).length === 0, "switching to Messages and back shows no server error", (await raw()).join(" | "));
  ok((await p.evaluate(() => window.__refused)).length === 0,
     "and nothing is asked of the server that needs an account",
     (await p.evaluate(() => window.__refused)).join(", "));

  console.log("\n2. GET STARTED, EMAIL, SEND THE CODE");
  await p.tap("#ob-next");
  await wait(300);
  ok(await step() === "auth", "Get started opens sign-in");
  await awayAndBack();
  await p.tap('#onb [data-m="email"]');
  await wait(300);
  ok(await step() === "code", "Continue with email asks for the address");
  await p.fill("#ob-contact", "alex@example.com");
  await awayAndBack();
  await p.tap("#ob-next");
  await wait(600);
  ok(await p.evaluate(() => window.__sent === 1), "Send code sends one code");
  ok(await p.evaluate(() => getComputedStyle(document.querySelector("#ob-codewrap")).display !== "none"),
     "and the code box appears");

  console.log("\n3. GOING TO THE MAIL APP FOR THE CODE (the page is thrown away)");
  await awayAndBack();
  await p.reload();
  await wait(1500);
  ok(await step() === "code" && await p.evaluate(() => document.querySelector("#ob-contact").value) === "alex@example.com",
     "coming back lands on the code box with the address still there");
  await awayAndBack();
  await p.fill("#ob-code", "123456");
  await p.tap("#ob-next");
  await wait(900);
  ok(await step() === "age", "the right code goes on to the profile", "at: " + await step());

  console.log("\n4. FILLING IN THE PROFILE, LEAVING THE APP BETWEEN STEPS");
  await p.fill("#ob-dob", "1999-04-02");
  await p.dispatchEvent("#ob-dob", "change");
  await p.tap("#ob-next");
  await wait(400);
  ok(await step() === "name", "date of birth, then name");
  await p.fill("#ob-name", "Alex Moreno");
  await p.fill("#ob-city", "Boston");
  /*  Answering a text half-way through. supabase.js says SIGNED_IN on
      the way back, and the app used to answer that by sending the
      person back to "When were you born?". */
  await awayAndBack();
  ok(await step() === "name", "COMING BACK FROM ANOTHER APP KEEPS YOU ON YOUR STEP", "thrown back to: " + await step());
  ok(await p.evaluate(() => (document.querySelector("#ob-name") || {}).value) === "Alex Moreno",
     "with what you typed still there");
  await p.tap("#ob-next");
  await wait(400);

  let guard = 0, last = "";
  while (await onb() && guard++ < 14) {
    const id = await step();
    if (id === "done") {
      await p.tap("#ob-next").catch(() => {});
      await wait(700);
      break;
    }
    if (id === last) await awayAndBack();
    last = id;
    await awayAndBack();
    ok(await step() === id, "still on '" + id + "' after leaving and coming back", "now at: " + await step());
    if (id === "instruments") {
      const pick = await p.$("#ob-body button.pick, #ob-body [data-i]");
      if (pick) await pick.tap();
    }
    if (id === "genres") {
      /*  And the page thrown away mid-profile, the way iOS does. */
      await p.reload();
      await wait(1500);
      ok(await step() === "genres", "a reload mid-profile comes back to the same step", "now at: " + await step());

      const g = await p.$("#ob-body input");
      if (g) { await g.fill("Jazz Funk"); await g.press("Enter").catch(() => {}) }
      const pick = await p.$("#ob-body button.pick");
      if (pick) await pick.tap().catch(() => {});
    }
    if (id === "notifications") { await p.tap("#ob-later"); await wait(400); continue }
    if (id === "rules") await p.tap("#ob-agree");
    await wait(200);
    const can = await p.evaluate(() => { const n = document.querySelector("#ob-next"); return !!n && !n.disabled });
    if (!can) { ok(false, "can move on from '" + id + "'", "the Continue button stays greyed out"); break }
    await p.tap("#ob-next");
    await wait(700);
  }

  console.log("\n5. IN");
  ok(!(await onb()), "a brand-new person gets all the way into Jammy", "stuck at: " + await step());
  await awayAndBack();
  ok((await raw()).length === 0, "and at no point did a server error appear on screen", (await raw()).join(" | "));
  ok((await p.evaluate(() => window.__refused)).length === 0,
     "nothing that needs an account was asked for before there was one",
     (await p.evaluate(() => window.__refused)).join(", "));
  ok(errs.length === 0, "and nothing threw", errs.join(" | "));

  /* ---------------------------------------------------------- */
  console.log("\n6. A TESTER STILL HOLDING AN OLDER COPY OF THE PAGE");
  {
    /*  Somebody who opened the link before a fix went out keeps that
        copy until they reload. On the way in, Jammy now loads the new
        one by itself - once, so it can never loop. */
    const c2 = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await c2.addInitScript(SERVER_RULES);
    await c2.route(/index\.html\?c=/, r => r.fulfill({ contentType: "text/html",
      body: '<script>const BUILD = "2099-01-01a";</script>' }));
    const q = await c2.newPage();
    await q.goto("http://localhost:8247/index.html");
    await q.waitForTimeout(3600);
    ok(/v=2099-01-01a/.test(q.url()), "on Get started, a newer Jammy is loaded straight away", q.url());
    await q.waitForTimeout(3600);
    ok(/v=2099-01-01a/.test(q.url()) && await q.evaluate(() => !!document.getElementById("updbar")),
       "and only once: a copy that still looks old gets the Reload bar, not a loop", q.url());
    await c2.close();
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
