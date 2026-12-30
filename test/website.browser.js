/*  THE WEBSITE: does every link go somewhere?

    Stella: "look into the website component, the homepage website
    for Jammy."

    What this found on its first run is the reason it exists. Every
    "Open Jammy" button on the homepage — the main call to action,
    four of them — pointed at app.html. There is no app.html. The
    app is app/index.html. So anybody who found jammy.social and
    tapped the big button got a GitHub 404 page.

    Nothing was testing the marketing site at all. The app had
    1,100 checks on it and the front door had none.                   */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");

const ROOT = path.join(__dirname, "..", "..", "..", "home", "claude", "jammy");
const SITE = fs.existsSync(path.join(ROOT, "index.html"))
  ? ROOT : path.join(__dirname, "..", "site");
const T = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css",
            ".png":"image/png", ".webmanifest":"application/manifest+json" };
const PAGES = ["index.html", "advertise.html", "privacy.html", "terms.html", "app.html"];

let pass = 0, fail = 0;
const ok = (c, msg, why) => { if (c) { pass++; console.log("  ✓ " + msg) }
  else { fail++; console.log("  ✗ " + msg); if (why) console.log("      " + why) } };

(async () => {
  const srv = http.createServer((q, r) => {
    let u = decodeURIComponent(q.url.split("?")[0].split("#")[0]);
    if (u.endsWith("/")) u += "index.html";
    const f = path.join(SITE, u);
    fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end("404"))
      : (r.writeHead(200, { "Content-Type": T[path.extname(f)] || "text/plain" }), r.end(d)));
  });
  await new Promise(r => srv.listen(8231, r));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  /*  The pages load config.js, so the advertising form would save its
      test request to the real ad desk. Nothing here may reach the
      live database. */
  await ctx.route(/supabase\.co/, r => r.abort());
  const p = await ctx.newPage();

  for (const page of PAGES) {
    console.log("\n" + page.toUpperCase());
    const errs = [];
    p.on("pageerror", e => { if (!/TUNNEL|fonts\.g|favicon/.test(e.message)) errs.push(e.message) });
    const res = await p.goto("http://localhost:8231/" + page);
    await p.waitForTimeout(500);
    ok(res && res.status() === 200, "the page itself loads",
       "status " + (res && res.status()));

    /*  Every internal link has to resolve. An external one is
        somebody else's to keep alive; a link to our own site is
        ours. */
    const links = await p.evaluate(() => [...document.querySelectorAll("a[href]")]
      .map(a => a.getAttribute("href"))
      .filter(h => h && !/^(https?:|mailto:|tel:|#)/.test(h)));
    const unique = [...new Set(links)];
    const broken = [];
    for (const href of unique) {
      const r = await p.request.get("http://localhost:8231/" +
        href.replace(/^\.?\//, "").replace(/#.*$/, ""));
      if (r.status() >= 400) broken.push(href + " → " + r.status());
    }
    ok(broken.length === 0,
       `all ${unique.length} internal links go somewhere`,
       "DEAD: " + broken.join(", "));

    /*  And an anchor that points at nothing scrolls nowhere, which
        reads as a broken button. */
    const deadAnchors = await p.evaluate(() =>
      [...document.querySelectorAll('a[href^="#"]')]
        .map(a => a.getAttribute("href"))
        .filter(h => h.length > 1 && !document.querySelector(h)));
    ok(deadAnchors.length === 0, "and every in-page anchor has something to scroll to",
       "nothing with these ids: " + deadAnchors.join(", "));

    const shape = await p.evaluate(() => ({
      title: document.title,
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      h1s: document.querySelectorAll("h1").length,
      imgsNoAlt: [...document.querySelectorAll("img")].filter(i => !i.hasAttribute("alt")).length,
    }));
    ok(!!shape.title, "it has a title");
    ok(!shape.sideways, "and does not scroll sideways on a phone");
    ok(shape.imgsNoAlt === 0, "and every picture has alt text",
       shape.imgsNoAlt + " without");
    ok(errs.length === 0, "and nothing throws", errs.join(" | "));
    p.removeAllListeners("pageerror");
  }

  /*  Stella, 30 Dec: "make the entire website mobile friendly because
      right now the borders are messed up." The top bar's own padding
      rule was wiping the page's side margins, so "Jammy" and its button
      sat flush against both edges of a phone. */
  console.log("\nON SMALL PHONES");
  for (const w of [320, 360, 390]) {
    await p.setViewportSize({ width: w, height: 760 });
    for (const page of ["index.html", "advertise.html", "privacy.html", "terms.html"]) {
      await p.goto("http://localhost:8231/" + page);
      await p.waitForTimeout(250);
      const m = await p.evaluate(() => {
        const nav = document.querySelector("nav");
        const items = [...nav.querySelectorAll("a, button")].filter(e => e.getBoundingClientRect().width > 0);
        const W = document.documentElement.clientWidth;
        return { sideways: document.documentElement.scrollWidth - W,
          left: Math.min(...items.map(e => e.getBoundingClientRect().left)),
          right: Math.min(...items.map(e => W - e.getBoundingClientRect().right)),
          footLeft: (() => { const f = document.querySelector("footer a"); return f ? f.getBoundingClientRect().left : 99; })() };
      });
      ok(m.sideways <= 1 && m.left >= 16 && m.right >= 16 && m.footLeft >= 16,
         `${page} at ${w}px: nothing runs off the side, and the top bar and footer keep their margins`,
         JSON.stringify(m));
    }
  }
  await p.setViewportSize({ width: 390, height: 844 });

  /*  The advertising page, rebuilt 30 Dec: three plans, a form that
      shows the ad as it will look, and an email that carries it all. */
  console.log("\nTHE ADVERTISING PAGE");
  await p.goto("http://localhost:8231/advertise.html");
  await p.waitForTimeout(400);
  const plans = await p.evaluate(() => [...document.querySelectorAll(".plan")].map(x => x.innerText.replace(/\s+/g, " ")));
  ok(plans.length === 3 && /One week \$40/.test(plans[0]) && /Four weeks Best value \$120 \$30 a week/.test(plans[1]) && /Brand campaign from\s?\$240/.test(plans[2]),
     "three plans: one week $40, four weeks $120, brand campaign from $240", JSON.stringify(plans));
  ok(await p.evaluate(() => document.querySelector("#plan-local_4wk").checked), "four weeks is picked to start with");
  await p.click('[data-plan="local_week"]');
  await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelector("#plan-local_week").checked), "choosing a plan on its card picks it in the form");
  await p.fill("#f-head", "Open mic every Tuesday");
  await p.fill("#f-cta", "Book a slot");
  ok(await p.evaluate(() => document.querySelector("#pv-head").textContent === "Open mic every Tuesday" && document.querySelector("#pv-cta").textContent === "Book a slot"),
     "the preview shows their ad as they type it");
  await p.click("#f-send");
  ok(await p.evaluate(() => document.querySelector("#f-err").classList.contains("on") && /business name/.test(document.querySelector("#f-err").textContent)),
     "sending with a box missing says which, instead of sending");
  await p.fill("#f-biz", "The Lilypad");
  await p.fill("#f-email", "booking@lilypad.example");
  await p.fill("#f-body", "Five-minute slots, sign up at the door from 7pm. Backline provided.");
  await p.fill("#f-url", "lilypad.example/openmic");
  await p.fill("#f-who", "Singer-songwriters");
  await p.click("#f-send");
  await p.waitForTimeout(500);
  const sent = await p.evaluate(() => ({ done: document.querySelector("#done").classList.contains("on"),
    mail: decodeURIComponent(document.querySelector("#done-mail").getAttribute("href")) }));
  ok(sent.done, "a complete request moves on to 'press send'");
  ok(/^mailto:contact@jammy\.social\?subject=Jammy ad request: The Lilypad/.test(sent.mail) && /Plan: One week \(\$40\)/.test(sent.mail),
     "the email goes to contact@jammy.social with the plan and price", sent.mail.slice(0, 160));
  ok(/Book a slot -> https:\/\/lilypad\.example\/openmic/.test(sent.mail) && /Who should see it: Singer-songwriters/.test(sent.mail),
     "a link typed without https:// is fixed, and who should see it is included", sent.mail);

  /*  The one that matters most: the button people press. */
  console.log("\nTHE FRONT DOOR");
  await p.goto("http://localhost:8231/index.html");
  await p.waitForTimeout(400);
  const opens = await p.evaluate(() => [...document.querySelectorAll("a")]
    .filter(a => /open jammy/i.test(a.textContent))
    .map(a => a.getAttribute("href")));
  ok(opens.length > 0, `the homepage has an "Open Jammy" button (${opens.length})`);
  const reached = [];
  for (const href of [...new Set(opens)]) {
    const r = await p.request.get("http://localhost:8231/" + href.replace(/^\.?\//, ""));
    reached.push(href + " → " + r.status());
  }
  ok(reached.every(x => / → 200$/.test(x)),
     "and every one of them opens the app",
     "THIS IS THE MAIN CALL TO ACTION: " + reached.join(", "));

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})();
