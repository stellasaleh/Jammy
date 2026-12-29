/*  SIGNING IN, ON A SLOW CONNECTION.

    Stella could not sign in at all, by any route, for three days.
    The cause was startup: the app asked Supabase "is there a
    session?", and when the answer came back "no" — a second or two
    later on a phone — it sent whoever was using it back to the
    very first step, wherever they had walked to in the meantime.

    Every existing test missed it because every existing test
    answered instantly. A fake that replies in zero milliseconds
    cannot reproduce a race that needs a slow reply, and there was
    no test that walked the whole sign-in while anything was still
    in flight.

    So this file does one thing: it signs in, by every route, with
    EVERY call deliberately slow, and insists that nothing moves
    the person except the person.                                   */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");

const ROOT = path.join(__dirname, "..", "www");
const src = fs.readFileSync(path.join(__dirname, "fixtures.js"), "utf8");
const FAKE = src.match(/const FAKE_API = `([\s\S]*?)\n`;/)[1];
const PRIME = src.match(/const PRIME = `([\s\S]*?)`;/)[1];

let pass = 0, fail = 0;
const ok = (c, msg, why) => { if (c) { pass++; console.log("  ✓ " + msg) }
  else { fail++; console.log("  ✗ " + msg); if (why) console.log("      " + why) } };

/*  Every auth call takes this long, the way it does on a phone on
    mobile data. The number is the whole point of the file. */
const LAG = 700;

(async () => {
  const srv = http.createServer((q, r) => {
    const u = q.url.split("?")[0];
    if (u === "/api.js") { r.writeHead(200, {"Content-Type":"text/javascript"}); r.end(FAKE); return }
    const f = path.join(ROOT, u === "/" ? "index.html" : u);
    const ct = f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : "text/html";
    fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end())
      : (r.writeHead(200, { "Content-Type": ct }), r.end(d)));
  });
  await new Promise(r => srv.listen(8240, r));
  const b = await chromium.launch();

  /*  A fresh page every time. Signing in is a thing you do once, so
      a test that reuses a page is not testing signing in. */
  const fresh = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(PRIME);
    await ctx.addInitScript(`window.__LAG = ${LAG};`);
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", e => { if (!/TUNNEL|fonts\.g|favicon/.test(e.message)) errs.push(e.message) });
    await p.goto("http://localhost:8240/index.html");
    /*  Make every auth answer slow, BEFORE the app gets going. */
    await p.evaluate(() => {
      const slow = (fn) => async (...a) => {
        await new Promise(r => setTimeout(r, window.__LAG));
        return fn(...a);
      };
      const A = JammyAPI.auth;
      ["sendEmailCode", "verifyEmail", "providers", "googleOAuth"]
        .forEach(k => { if (A[k]) A[k] = slow(A[k].bind(A)) });
      /*  And SIGNED OUT, slowly.

          The shared fixture answers with a live session, because
          almost every other test wants to be signed in. Slowing
          that down only produced a slow, correct sign-in — the app
          hid the sign-in screen because it was genuinely signed
          in, and the check that noticed was reading a real answer
          as a bug. The case being reproduced here is somebody who
          is NOT signed in, waiting on a slow no. */
      A.session = slow(async () => ({ data: { session: null }, error: null }));

      /*  And have the server report a DIFFERENT set of sign-in
          methods from the app's starting guess — Google on, which
          is exactly what happens the moment Stella switches it on
          in her dashboard.

          Without this the list matches, askProviders() has nothing
          to redraw, and the check below passes whether or not the
          redraw is guarded. A difference is what makes it fire. */
      A.providers = slow(async () => ({ google: true, apple: false, email: null, phone: null }));
      /*  Signed out, as somebody opening Jammy for the first time. */
      S.onboarded = false; S.account = null; save();
      obGo(0); document.querySelector("#onb").classList.add("on");
      /*  And start the thing that was doing the damage. */
      resumeSession();
    });
    return { ctx, p, errs };
  };

  const step = (p) => p.evaluate(() => obStep);
  const onbUp = (p) => p.evaluate(() => {
    const o = document.querySelector("#onb"); return !!(o && o.classList.contains("on")) });

  /* ---------------------------------------------------------- */
  console.log("\n1. TAPPING THROUGH WHILE THE SESSION CHECK IS STILL IN FLIGHT");
  {
    const { ctx, p, errs } = await fresh();
    /*  She taps Get started immediately — faster than the network. */
    await p.evaluate(() => obGo(1));
    ok(await step(p) === 1, "you reach the sign-in step");

    /*  Now wait past the point where the session check answers. */
    await p.waitForTimeout(LAG + 600);
    ok(await step(p) === 1,
       "AND YOU ARE STILL THERE AFTER THE SESSION CHECK ANSWERS",
       "thrown back to step " + (await step(p)) + " — this is the loop Stella hit");
    ok(await onbUp(p), "with the sign-in screen still up");
    ok(errs.length === 0, "and nothing threw", errs.join(" | "));
    await ctx.close();
  }

  /* ---------------------------------------------------------- */
  console.log("\n2. TYPING AN EMAIL WHILE EVERYTHING IS STILL LOADING");
  {
    const { ctx, p } = await fresh();
    await p.evaluate(() => obGo(1));
    /*  Pick email, type an address, the way a person does — before
        any of the startup calls have come back. */
    await p.evaluate(() => {
      const btn = [...document.querySelectorAll("#onb [data-m]")]
        .find(b => b.dataset.m === "email");
      if (btn) btn.click();
    });
    await p.waitForTimeout(120);
    await p.evaluate(() => {
      const f = document.querySelector("#ob-contact");
      if (f) { f.value = "stellasaleh@college.harvard.edu"; f.dispatchEvent(new Event("input", { bubbles: true })) }
    });
    const typed = await p.evaluate(() => {
      const f = document.querySelector("#ob-contact"); return f ? f.value : null });
    ok(typed === "stellasaleh@college.harvard.edu", "you can type your address");

    /*  Let the session check land, and then make the PROVIDER list
        answer late — which is the real sequence. askProviders()
        runs once at startup, and on a slow connection its answer
        can easily arrive after somebody has picked email and begun
        typing. It used to call renderStep() on whatever was on
        screen, rebuilding the field from scratch with the address
        half-entered.

        Called explicitly here because the startup one has already
        been and gone by the time a test can reach into the page. */
    await p.waitForTimeout(LAG + 400);
    await p.evaluate(async () => {
      /*  Google switched on at the server — a different answer from
          the app's starting guess, so there is something to redraw. */
      JammyAPI.auth.providers = async () => ({ google: true, apple: false, email: null, phone: null });
      await askProviders();
      await new Promise(r => setTimeout(r, 200));
    });
    const after = await p.evaluate(() => {
      const f = document.querySelector("#ob-contact");
      return { step: obStep, value: f ? f.value : null };
    });
    ok(after.step === 2, "and you are still on the email step",
       "moved to step " + after.step);
    ok(after.value === "stellasaleh@college.harvard.edu",
       "WITH WHAT YOU TYPED STILL IN THE BOX",
       "the field was rebuilt underneath you and now holds " + JSON.stringify(after.value));
    await ctx.close();
  }

  /* ---------------------------------------------------------- */
  console.log("\n3. THE WHOLE WAY IN, SLOWLY");
  {
    const { ctx, p, errs } = await fresh();
    const got = await p.evaluate(async () => {
      /*  A server that is slow AND that signs you in properly. */
      let session = null;
      JammyAPI.auth.session = async () => {
        await new Promise(r => setTimeout(r, window.__LAG));
        return { data: { session }, error: null };
      };
      JammyAPI.auth.sendEmailCode = async () => {
        await new Promise(r => setTimeout(r, window.__LAG));
        return { data: {}, error: null };
      };
      JammyAPI.auth.verifyEmail = async () => {
        await new Promise(r => setTimeout(r, window.__LAG));
        session = { user: { id: "u1" } };
        return { data: { session }, error: null };
      };
      DB.loadMe = async () => ({ data: { id: "u1", display_name: "Stella Saleh",
        handle: "stellasaleh", city: "Boston", instruments: ["Guitar"], genres: [] }, error: null });

      obGo(1);
      const em = [...document.querySelectorAll("#onb [data-m]")].find(b => b.dataset.m === "email");
      if (em) em.click();
      await new Promise(r => setTimeout(r, 150));
      const f = document.querySelector("#ob-contact");
      if (f) { f.value = "stellasaleh@college.harvard.edu"; f.dispatchEvent(new Event("input", { bubbles: true })) }

      /*  Whatever the forward button is on this step. */
      const go = document.querySelector("#onb .obnext, #onb .btn.primary, #ob-send");
      if (go) go.click();
      await new Promise(r => setTimeout(r, window.__LAG + 500));

      return { step: obStep, codeBoxShown: !!document.querySelector("#ob-codewrap") };
    });
    ok(got.step >= 2, "asking for a code keeps you moving forward, not backward",
       "ended on step " + got.step);
    ok(errs.length === 0, "and nothing throws on the way", errs.join(" | "));
    await ctx.close();
  }

  /* ---------------------------------------------------------- */
  console.log("\n4. A SESSION THAT EXPIRED SINCE LAST TIME STILL STARTS YOU OVER");
  {
    /*  The one case where resetting IS right: this device thinks it
        is signed in and the session is dead. Carrying on would show
        a full app where every request fails. */
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(PRIME);
    const p = await ctx.newPage();
    await p.goto("http://localhost:8240/index.html");
    await p.waitForTimeout(900);
    const out = await p.evaluate(async () => {
      JammyAPI.auth.session = async () => ({ data: { session: null }, error: null });
      S.onboarded = true; save();
      obGo(4);
      await resumeSession();
      await new Promise(r => setTimeout(r, 200));
      return { step: obStep, onboarded: S.onboarded,
               up: document.querySelector("#onb").classList.contains("on") };
    });
    ok(out.step === 0 && !out.onboarded && out.up,
       "a dead session sends you back to the start, which is correct",
       JSON.stringify(out));
    await ctx.close();
  }

  /* ---------------------------------------------------------- */
  console.log("\n5. LEAVING TO GO AND READ THE CODE, AND COMING BACK");
  {
    /*  THE LOOP. Not a race, not a redirect — a reload.

        Signing in by email means leaving Jammy. You type your
        address, switch to your mail app to read the six digits,
        and come back. On a phone that very often reloads the page
        from scratch: iOS discards backgrounded tabs under memory
        pressure as a matter of routine, and a web app added to the
        home screen is discarded the same way.

        obStep and obDraft lived in memory. The reload wiped both.
        So Stella came back holding a code, and Jammy had forgotten
        her address, forgotten she had asked for one, and was
        showing Get started. Type it again, go and read the next
        code, come back, Get started. Over and over — and with
        Supabase limited to two sign-in emails an hour, the third
        lap could not even send one.

        This reproduces it honestly: walk to the code step, ask for
        a code, then RELOAD THE PAGE, which is what her phone was
        doing to her. */
    /*  No PRIME here, deliberately.

        PRIME writes {onboarded:true} into storage on EVERY page
        load, which is right for the suites that want to start
        signed in — and fatal for this one, because a reload is the
        thing being tested and PRIME runs again on the way back,
        wiping the progress the app had just written down. The
        first version of this check failed for that reason and not
        because of the app. */
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    /*  Signed out, and STAYS signed out across the reload. Patching
        JammyAPI after load cannot survive the page coming back, and
        the page coming back is the whole thing being tested. */
    await ctx.addInitScript("window.__NOSESSION = true;");
    const p = await ctx.newPage();
    await p.goto("http://localhost:8240/index.html");
    await p.waitForTimeout(900);

    await p.evaluate(async () => {
      S.onboarded = false; S.account = null; S.ob = null; save();
      obGo(0); document.querySelector("#onb").classList.add("on");
      obGo(1);
      const em = [...document.querySelectorAll("#onb [data-m]")].find(x => x.dataset.m === "email");
      if (em) em.click();
      await new Promise(r => setTimeout(r, 150));
      const f = document.querySelector("#ob-contact");
      f.value = "stellasaleh@college.harvard.edu";
      f.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector("#ob-next").click();      /* Send code */
      await new Promise(r => setTimeout(r, 400));
    });

    const before = await p.evaluate(() => ({
      step: obStep,
      codeBoxUp: document.querySelector("#ob-codewrap").style.display !== "none",
    }));
    ok(before.step === 2 && before.codeBoxUp,
       "you ask for a code and the code box appears");

    /*  …and now her phone throws the page away while she is in her
        mail app. */
    await p.reload();
    await p.waitForTimeout(1200);

    const after = await p.evaluate(() => {
      const f = document.querySelector("#ob-contact");
      const w = document.querySelector("#ob-codewrap");
      return { step: obStep,
               email: f ? f.value : null,
               codeBoxUp: !!(w && w.style.display !== "none"),
               onbUp: document.querySelector("#onb").classList.contains("on") };
    });
    ok(after.step === 2,
       "COMING BACK LANDS YOU WHERE YOU LEFT, NOT ON GET STARTED",
       "came back to step " + after.step + " — this is the loop, every lap of it");
    ok(after.email === "stellasaleh@college.harvard.edu",
       "with your address still in the box",
       "it held " + JSON.stringify(after.email) + ", so you retype it — and on two " +
       "sign-in emails an hour, retyping means asking for a code that cannot be sent");
    ok(after.codeBoxUp,
       "and somewhere to type the code you went and fetched",
       "you are holding a six-digit code and there is no box for it");
    ok(after.onbUp, "with the sign-in screen still up");

    /*  And once in, the half-finished sign-up is not left lying
        around with an email address in it. */
    const cleared = await p.evaluate(() => {
      S.onboarded = true; S.ob = null; save();
      /*  The key is jammy:v1. Reading "jammy" returned null and
          the check passed without looking at anything. */
      const raw = JSON.parse(localStorage.getItem("jammy:v1") || "{}");
      return raw.ob == null;
    });
    ok(cleared, "and it is forgotten once you are in");
    await ctx.close();
  }

  console.log("\n9. THE \u201cARE YOU A PERSON\u201d CHECK (Turnstile)");
  {
    const { ctx, p, errs } = await fresh();
    const got = await p.evaluate(async () => {
      const A = JammyAPI.auth, seen = [];
      A.sendEmailCode = async (e, tok) => { seen.push(["send", e, tok]); return { data: {}, error: null } };
      A.verifyEmail = async (e, c, tok) => { seen.push(["verify", e, c, tok]); return { data: {}, error: null } };
      /* off: no key, no check, nothing loaded */
      window.JAMMY_CONFIG.turnstileSiteKey = "";
      const off = await DB.signInSend("email", "a@b.co");
      const loadedOff = !!document.querySelector('script[src*="challenges.cloudflare.com"]');
      /* on: a fake Turnstile that hands out numbered passes */
      let n = 0, opts = null;
      window.turnstile = { render: (box, o) => { opts = o; return "w1" }, reset: () => {}, execute: () => setTimeout(() => opts.callback("tok-" + (++n)), 30) };
      window.JAMMY_CONFIG.turnstileSiteKey = "1x00000000000000000000AA";
      await DB.signInSend("email", "a@b.co");
      await DB.signInVerify("email", "a@b.co", "123456");
      /* a failed check is said in words, and nothing is sent */
      window.turnstile.execute = () => setTimeout(() => opts["error-callback"](), 30);
      const before = seen.length;
      const bad = await DB.signInSend("email", "a@b.co");
      window.JAMMY_CONFIG.turnstileSiteKey = "";
      return { seen, off: !off.error, loadedOff, bad: bad.error && bad.error.message, sentAfterFail: seen.length - before };
    });
    ok(got.off && got.seen[0][2] == null && !got.loadedOff, "with no site key there is no check and nothing extra is loaded", JSON.stringify(got.seen[0]));
    ok(got.seen[1] && got.seen[1][2] === "tok-1", "with a key, sending the code carries a one-time pass", JSON.stringify(got.seen[1]));
    ok(got.seen[2] && got.seen[2][3] === "tok-2", "and checking the code carries a fresh one", JSON.stringify(got.seen[2]));
    ok(/couldn't confirm you're a person/i.test(got.bad || "") && got.sentAfterFail === 0, "a failed check says so and sends nothing", JSON.stringify(got));
    ok(errs.length === 0, "and nothing threw", errs.join(" | "));
    await ctx.close();
  }

  /* ---------------------------------------------------------- */
  console.log("\n10. SIGNED OUT, SWITCHING AWAY AND BACK (the friend's phone)");
  {
    /*  He opened the link from Messages, went back to Messages, came
        back - and the welcome screen said "permission denied for
        function feed_ranked". Coming back asked the server for an
        account's feed, messages, blocks and bands with no account. */
    const { ctx, p, errs } = await fresh();
    await p.waitForTimeout(LAG + 400);
    const got = await p.evaluate(async () => {
      const asked = [];
      const spy = (k) => { const f = DB[k]; DB[k] = (...a) => { asked.push(k); return f.apply(DB, a) } };
      ["feedRanked", "feedPage", "feedAds", "convos", "blocked", "myBands", "cardsRecent"].forEach(k => { if (DB[k]) spy(k) });
      const shown = [];
      const t = document.querySelector("#toast");
      new MutationObserver(() => shown.push(t.textContent)).observe(t, { childList: true, characterData: true, subtree: true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
      await new Promise(r => setTimeout(r, 400));
      return { asked, shown, onb: document.querySelector("#onb").classList.contains("on"), step: obStep };
    });
    ok(got.asked.length === 0, "nothing that needs an account is asked for", got.asked.join(", "));
    ok(!got.shown.some(x => /permission|denied|function/i.test(x)), "and no server error appears on the welcome screen", got.shown.join(" | "));
    ok(got.onb && got.step === 0, "the welcome screen stays where it was");
    /*  And if the server ever does say it, a person reads English. */
    const said = await p.evaluate(() => authMessage({ message: "permission denied for function feed_ranked" }));
    ok(!/feed_ranked|function/i.test(said) && /sign/i.test(said), "a refusal is put into plain words", said);
    ok(errs.length === 0, "and nothing threw", errs.join(" | "));
    await ctx.close();
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
