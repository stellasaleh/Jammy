/* ------------------------------------------------------------
   DOES IT LOOK RIGHT?

   Every other test in this suite checks BEHAVIOUR: did the button
   fire, did the call go out, did the row appear. Not one of them
   looks at the screen.

   So Stella found all of these herself, in one sitting:

     - the band's name sat on top of the band's logo, covering it
     - "SS" on her profile was bigger than the circle holding it
       and clipped on every side
     - initials everywhere rode low and off-centre
     - the band's chat icon showed initials, not the logo she had
       uploaded

   Every one was visible in the first screenshot ever taken of
   this app. None could fail any test that existed, because none
   of them is about behaviour.

   These tests measure geometry: where things actually are, in
   pixels, on a rendered page. They are deliberately blunt — does
   this overlap that, is this inside its circle, is this centred —
   because those are the questions that were never asked.
   ------------------------------------------------------------ */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");

const ROOT = process.env.APP
  ? path.dirname(process.env.APP)
  : path.join(__dirname, "..", "www");

let pass = 0, fail = 0;
const ok = (cond, what, extra) => {
  if (cond) { pass++; console.log("  ✓ " + what); }
  else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + extra : "")); }
};

/* Two rectangles overlap if they overlap on BOTH axes. Allowing a
   couple of pixels, because borders and antialiasing are not a bug. */
const overlaps = (a, b, slack = 2) =>
  a.left < b.right - slack && b.left < a.right - slack &&
  a.top < b.bottom - slack && b.top < a.bottom - slack;

(async () => {
  const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
                  ".json": "application/json", ".svg": "image/svg+xml" };
  const srv = http.createServer((req, res) => {
    const u = req.url.split("?")[0];
    const f = path.join(ROOT, u === "/" ? "index.html" : u);
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "text/plain" });
      res.end(d);
    });
  });
  await new Promise((r) => srv.listen(8117, r));

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  await page.goto("http://localhost:8117/index.html");
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    S.onboarded = true; S.me.name = "Stella Saleh"; delete S.me.photo;
    save(); renderAll();
    const o = document.querySelector("#onb"); if (o) o.classList.remove("on");
  });
  await page.waitForTimeout(400);

  console.log("\n1. YOUR NAME DOES NOT SIT ON YOUR PICTURE");
  {
    await page.evaluate(() => go("you"));
    await page.waitForTimeout(500);
    const hit = await page.evaluate(() => {
      const av = document.querySelector("#you .av, #you .avbig");
      const name = document.querySelector("#you h1, #you h2");
      if (!av || !name) return { missing: true };
      const r = (e) => { const b = e.getBoundingClientRect();
        return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
      return { av: r(av), name: r(name) };
    });
    ok(!hit.missing, "the profile has a picture and a name on it");
    ok(!hit.missing && !overlaps(hit.av, hit.name),
       "and the name is clear of the picture",
       JSON.stringify(hit));
  }

  console.log("\n2. THE INITIALS FIT INSIDE THEIR CIRCLE");
  {
    /* The artwork is a 400x400 viewBox. The text must sit inside the
       circle inscribed in it — anything wider is clipped by the round
       mask, which is how "SS" ended up cut off on every side. */
    const m = await page.evaluate(() => {
      const t = document.querySelector("#you .av text, #you .avbig text");
      if (!t) return { missing: true };
      const b = t.getBBox();
      return { x: b.x, y: b.y, w: b.width, h: b.height,
               text: t.textContent, size: t.getAttribute("font-size") };
    });
    ok(!m.missing, "the initials are drawn", JSON.stringify(m));
    if (!m.missing) {
      /* inscribed square of a 400 circle is 283 across, centred */
      const halfW = m.w / 2, halfH = m.h / 2;
      const cx = m.x + halfW, cy = m.y + halfH;
      ok(m.w <= 283 && m.h <= 283,
         "they fit inside the circle rather than being clipped by it",
         JSON.stringify({ w: Math.round(m.w), h: Math.round(m.h), fontSize: m.size }));
      ok(Math.abs(cx - 200) <= 12,
         "centred left to right",
         "centre x = " + Math.round(cx) + ", should be about 200");
      ok(Math.abs(cy - 200) <= 18,
         "and centred top to bottom",
         "centre y = " + Math.round(cy) + ", should be about 200 — it was 170");
    }
  }

  console.log("\n3. A STORED PICTURE IS SHOWN, NOT THE INITIALS");
  {
    const shown = await page.evaluate(() => {
      /* a 1x1 transparent gif, so it really loads */
      S.me.photo = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
      save(); renderYou();
      const av = document.querySelector("#you .av, #you .avbig");
      return !!(av && av.querySelector("img"));
    });
    ok(shown, "your own photo is drawn when you have one");

    const other = await page.evaluate(() => {
      const html = avatarOf({ id: "x1", name: "Hasan Oro",
        photo: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" });
      return /<img/.test(html);
    });
    ok(other, "and so is somebody else's — for months this drew only initials");

    const band = await page.evaluate(() =>
      /<img/.test(bandAvatarHTML({ id: "b1", name: "The Flamingos", avatar_path: "b1/logo.jpg" })));
    ok(band, "and a band's logo, which the chat list used to ignore");
  }

  console.log("\n4. A BROKEN PICTURE FALLS BACK TO THE ARTWORK");
  {
    const safe = await page.evaluate(async () => {
      S.me.photo = "http://localhost:8117/definitely-not-here.jpg";
      save(); renderYou();
      await new Promise((r) => setTimeout(r, 600));
      const av = document.querySelector("#you .av, #you .avbig");
      return { img: !!(av && av.querySelector("img")), art: !!(av && av.querySelector("svg")) };
    });
    ok(!safe.img, "a picture that cannot load removes itself");
    ok(safe.art, "and the artwork underneath is what is seen, not a broken icon");
  }

  console.log("\n5. EVERY FILE INPUT CAN ACTUALLY BE OPENED");
  {
    /* display:none is the one thing that stops Safari opening a file
       picker from a label. Stella hit this twice: "Add photo" and
       attaching audio both did nothing at all. */
    /*  Scan each sheet WHILE IT IS OPEN.

        Two earlier versions of this test passed against a build
        with the bug still in it. The first scanned whatever inputs
        were in the base markup, and #av-file — the one Stella
        could not open — is built when the photos sheet opens. The
        second opened that sheet and then opened another, which
        replaced the sheet body and destroyed the input before the
        scan ran.

        Both were only ever noticed by putting the bug back and
        watching the test pass anyway. A test that cannot fail is
        worse than no test: it reports safety that is not there. */
    const scan = async (name, open) => {
      await page.evaluate(open);
      await page.waitForTimeout(300);
      return await page.evaluate((where) => {
        const out = [];
        document.querySelectorAll('input[type="file"]').forEach((i) => {
          const cs = getComputedStyle(i);
          if (i.hidden || cs.display === "none")
            out.push(where + ":" + (i.id || i.className || "unnamed"));
        });
        return { found: document.querySelectorAll('input[type="file"]').length, bad: out };
      }, name);
    };

    await page.evaluate(() => { delete S.me.photo; save(); renderAll(); go("you"); });
    await page.waitForTimeout(250);

    const sheets = [
      /*  openPhotos() is gone — it was a sheet built to hold a
          profile picture AND a cover photo, and the cover photo was
          removed, leaving a whole screen wrapped around one button.
          The picker it used to open is now reached directly, and its
          input is created on the fly, so this is where the
          display:none rule has to hold. Left in the list rather than
          dropped: a try/catch around a function that no longer
          exists silently tests nothing. */
      ["photo picker", () => { try { pickMyPhoto(); } catch (e) {} }],
      ["upload", () => { try { openUpload(); } catch (e) {} }],
      ["composer", () => { try { openComposer(); composerForm("note"); } catch (e) {} }],
    ];
    let bad = [], found = 0;
    for (const [name, open] of sheets) {
      page.once("filechooser", () => {});
      const r = await scan(name, open);
      found += r.found; bad = bad.concat(r.bad);
      /* the picker's input outlives its sheet, so clear it between
         rounds rather than counting it again on the next one */
      await page.evaluate(() => {
        const i = document.querySelector("#photopick"); if (i) i.remove();
      });
    }
    ok(found > 0, "there are file inputs on these screens to check", "found " + found);
    ok(bad.length === 0,
       "no file input is display:none, which Safari refuses to open",
       "unreachable: " + bad.join(", "));

    /*  Inputs BUILT IN JAVASCRIPT count too.

        The scan above walks the page, so it only ever sees inputs
        that live in the markup. pickBandPhoto() makes its own,
        appends it and clicks it — and it set .hidden, the very
        thing this test exists to forbid, written hours after the
        markup was fixed. Sophia pressed "Add band photo" and
        nothing happened.

        So: let it build the input, and look at what it built
        before it is clicked. */
    const made = await page.evaluate(() => {
      const found = [];
      const realAppend = document.body.appendChild.bind(document.body);
      const realClick = HTMLInputElement.prototype.click;
      /* stop the picker actually opening, and record what was made */
      HTMLInputElement.prototype.click = function () {
        if (this.type === "file") {
          const cs = getComputedStyle(this);
          found.push({ hidden: this.hidden, display: cs.display,
                       cls: this.className || "" });
          return;
        }
        return realClick.apply(this, arguments);
      };
      try {
        pickBandPhoto({ id: "band1", name: "The Flamingos" });
      } catch (e) {
        found.push({ threw: e.message });
      }
      HTMLInputElement.prototype.click = realClick;
      return found;
    });
    ok(made.length === 1, "the band photo button builds a file input",
       JSON.stringify(made));
    ok(made.length === 1 && !made[0].hidden && made[0].display !== "none",
       "and that one can be opened too",
       JSON.stringify(made[0]));
  }

  /* ------------------------------------------------------------
     RUNNING AN OLD COPY

     This is the bug behind several other bugs. index.html IS the
     app, and the manifest asks iPhones to install it to the home
     screen, where iOS serves a cached copy for days with no
     address bar and no pull-to-refresh.

     Sophia reported the band name covering the logo, and "Add
     photo" doing nothing, after both were fixed, tested, proved
     and pushed. She was looking at old code and neither of us
     could tell.

     So the app asks the server for its own file and compares the
     build it finds with the build it is running.
     ------------------------------------------------------------ */
  console.log("\n5b. THE APP NOTICES WHEN IT IS OUT OF DATE");
  {
    /* pretend the server has a newer file than this page */
    const saw = await page.evaluate(async () => {
      const realFetch = window.fetch;
      window.fetch = async (u, o) => {
        if (String(u).includes("index.html"))
          return { ok: true, text: async () => 'const BUILD="9999-01-01z";' };
        return realFetch(u, o);
      };
      await checkForUpdate();
      window.fetch = realFetch;
      const bar = document.getElementById("updbar");
      return { shown: !!bar, text: bar ? bar.textContent : "" };
    });
    ok(saw.shown, "a newer build on the server is noticed", saw.text);
    ok(/9999-01-01z/.test(saw.text), "and the bar names it", saw.text);

    /* The reload must go to a DIFFERENT url, or iOS serves the same
       cached file that caused the problem. Read where the button
       points rather than pressing it: location.replace cannot be
       stubbed, so clicking really navigates and the test learns
       nothing before the page is gone. */
    const target = await page.evaluate(() => {
      const b = document.querySelector("#updbar .updgo");
      return b ? b.dataset.href : null;
    });
    ok(target && /\?v=/.test(target),
       "and reloading asks for a url the cache has never seen",
       "went to: " + target);

    await page.evaluate(() => { const b = document.getElementById("updbar"); if (b) b.remove(); });
  }

  console.log("\n5c. AND SAYS NOTHING WHEN IT IS CURRENT");
  {
    const quiet = await page.evaluate(async () => {
      const realFetch = window.fetch;
      window.fetch = async (u, o) => {
        if (String(u).includes("index.html"))
          return { ok: true, text: async () => 'const BUILD="' + BUILD + '";' };
        return realFetch(u, o);
      };
      await checkForUpdate();
      window.fetch = realFetch;
      return !document.getElementById("updbar");
    });
    ok(quiet, "the same build raises nothing — no nagging on every launch");
  }

  console.log("\n6. THE BAND'S NAME DOES NOT COVER THE BAND'S PICTURE");
  {
    /* BANDS is a top-level const: a bare binding, NOT a window
       property. Reaching for window.BANDS finds nothing, which is
       the same trap that made an earlier test read window.S and
       quietly conclude no photo had been saved. */
    /* Bnd() only resolves bands you are IN, and openBand() gives up
       in demo mode when it cannot find one — so joining first is
       what makes this screen exist at all. */
    /* In live mode ALLBANDS() reads LIVEBANDS, which is empty with
       no server behind the page — so openBand() goes off to fetch
       and shows "Opening this band…" forever. Seed one the way the
       server would, through the app's own row mapper, so this is
       the real band screen and not a hand-built imitation. */
    await page.evaluate(() => {
      const row = { id: "band1", name: "The Flamingos", kind: "jammy",
        city: "Boston", genres: ["Soul"], about: "Loud.", avatar_path: null,
        my_role: "Bass", i_am_admin: true, member_count: 2,
        next_kind: null, next_at: null, next_place: null };
      const b = (typeof bandFromRow === "function") ? bandFromRow(row) : row;
      LIVEBANDS.length = 0; LIVEBANDS.push(b);
      S.joined = [b.id];
      save();
      openBand(b.id);
    });
    await page.waitForTimeout(600);
    const hit = await page.evaluate(() => {
      const av = document.querySelector(".bavbig");
      const name = document.querySelector(".bhead h2");
      if (!av || !name) return { missing: true };
      const r = (e) => { const b = e.getBoundingClientRect();
        return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
      return { av: r(av), name: r(name) };
    });
    ok(!hit.missing, "the band page has a picture and a name", JSON.stringify(hit));
    ok(!hit.missing && !overlaps(hit.av, hit.name),
       "and the name is clear of the picture",
       "the name used to sit on top of the logo and cover it: " + JSON.stringify(hit));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
