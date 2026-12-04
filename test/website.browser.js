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
