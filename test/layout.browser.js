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

  /* ------------------------------------------------------------
     THE DISCOVER RINGS

     Stella: "make the Discover section look prettier and, overall,
     just the aesthetics to look prettier, less clunky. Right now,
     the Discover ring is kind of ugly."

     It was, and every reason was geometry nobody had measured:

       - the rings were thin dashed outlines, so the screen read as
         an unfinished technical drawing
       - the distance labels were all pinned to the same vertical
         line above the circles, so "100mi" and "30mi" printed on
         top of each other
       - people were 4px dots, and their names, drawn only for the
         better matches, overlapped each other
       - a three-item colour legend sat underneath asking you to
         decode which dot meant what

     These checks measure the new one. Six people are seeded close
     together on purpose — a clump is what broke the old layout.
     ------------------------------------------------------------ */
  console.log("\n22. THE DISCOVER RINGS ARE NOT A WIREFRAME");
  await page.evaluate(() => {
    go("disc");
    /*  With no server behind the page LIVEPOOL is empty, so the six
        people are built from a demo profile — the real shape the
        app draws from — and pushed into whichever pool is live. */
    const base = POOL()[0] || ARTISTS[0];
    const into = (typeof LIVE !== "undefined" && LIVE) ? LIVEPOOL : ARTISTS;
    [["z1","Theo Marsh",42.378,-71.11],["z2","Rosa Kim",42.391,-71.10],
     ["z3","Dev Patel",42.252,-71.00],["z4","Ana Luz",42.337,-71.21],
     ["z5","Jon Pike",41.820,-71.41],["z6","Mira Vance",42.362,-71.06]]
      .forEach(([id,name,lat,lng]) => {
        into.push(Object.assign({}, base,
          { id, name, lat, lng, photo:null, photo_path:null }));
      });
    S.filters.view = "radar";
    S.filters.radius = 0;          /* any distance, so nobody is filtered out */
    S.seen = {};
    save();
    refreshDiscover();
  });
  await page.waitForTimeout(500);

  const radar = await page.evaluate(() => {
    const wrap = document.querySelector(".rwrap");
    if (!wrap) return { missing: true };
    const svg = wrap.querySelector("svg");
    const r = (e) => { const b = e.getBoundingClientRect();
      return { left:b.left, right:b.right, top:b.top, bottom:b.bottom, w:b.width, h:b.height }; };
    return {
      dashed: svg.innerHTML.includes("stroke-dasharray"),
      mono: /JetBrains|monospace/.test(svg.innerHTML),
      legend: !!document.querySelector(".rleg"),
      labels: [...svg.querySelectorAll("text")]
        .filter(t => /mi$/.test(t.textContent.trim()))
        .map(t => ({ txt: t.textContent.trim(), ...r(t) })),
      pins: [...wrap.querySelectorAll(".rdot")].map(d => ({
        id: d.dataset.id,
        hasFace: !!d.querySelector(".av svg, .av img"),
        /*  Measure the FACE, not the whole pin. The pin's box takes
            its width from the name plate underneath, so a pin whose
            picture had shrunk back to a dot still measured wide
            enough to tap — and the check passed with the bug in. */
        face: (() => { const a = d.querySelector(".av"); return a ? r(a) : null })(),
        box: r(d) })),
      youLabel: (() => { const t = [...svg.querySelectorAll("text")]
        .find(t => t.textContent.trim() === "you"); return t ? r(t) : null })(),
      wrap: r(wrap),
    };
  });

  ok(!radar.missing, "the rings view draws");
  ok(!radar.missing && !radar.dashed,
     "no dashed wireframe circles",
     "the rings were dashed outlines, which is what made it read as a diagram");
  ok(!radar.missing && !radar.mono,
     "and no monospace numerals in it");
  ok(!radar.missing && !radar.legend,
     "and no colour legend to decode underneath");

  let labelClash = null;
  if (!radar.missing) {
    for (let i = 0; i < radar.labels.length; i++)
      for (let j = i + 1; j < radar.labels.length; j++)
        if (overlaps(radar.labels[i], radar.labels[j]))
          labelClash = radar.labels[i].txt + " on " + radar.labels[j].txt;
  }
  ok(!radar.missing && radar.labels.length > 0, "the distance labels are drawn",
     JSON.stringify(radar.labels.map(l => l.txt)));
  ok(!labelClash, "and no two distance labels sit on top of each other",
     "100mi used to print on top of 30mi: " + labelClash);

  /*  And again with EVERYBODY NEARBY, which is the case that
      actually produced the collision and the case Stella is in:
      twelve testers in one city. With nobody far away the outer
      rings have nothing to spread them apart, 30mi and 100mi land
      a few pixels from each other, and their labels print on top
      of one another. A pool that happens to contain somebody in
      Providence hides the whole bug. */
  const nearLabels = await page.evaluate(() => {
    const into = (typeof LIVE !== "undefined" && LIVE) ? LIVEPOOL : ARTISTS;
    for (let i = into.length - 1; i >= 0; i--)
      if (into[i].id === "z5") into.splice(i, 1);     /* the one far away */
    refreshDiscover();
    const svg = document.querySelector(".rwrap svg");
    const r = (e) => { const b = e.getBoundingClientRect();
      return { left:b.left, right:b.right, top:b.top, bottom:b.bottom }; };
    return [...svg.querySelectorAll("text")]
      .filter(t => /mi$/.test(t.textContent.trim()))
      .map(t => ({ txt: t.textContent.trim(), ...r(t) }));
  });
  let nearClash = null;
  for (let i = 0; i < nearLabels.length; i++)
    for (let j = i + 1; j < nearLabels.length; j++)
      if (overlaps(nearLabels[i], nearLabels[j]))
        nearClash = nearLabels[i].txt + " on " + nearLabels[j].txt;
  ok(nearLabels.length > 0 && !nearClash,
     "including when everyone is in the same city",
     "with nobody far away the outer rings bunch up: " + nearClash +
     " — labels drawn " + JSON.stringify(nearLabels.map(l => l.txt)));

  ok(!radar.missing && radar.pins.length >= 5,
     "everybody in range gets a pin (" + (radar.pins || []).length + ")");
  ok(!radar.missing && radar.pins.every(p => p.hasFace),
     "and each pin is a face, not a dot",
     "a 4px dot is not a person, and you could not tell who was who");
  ok(!radar.missing && radar.pins.every(p => p.face && p.face.w >= 24 && p.face.h >= 24),
     "and the face itself is big enough to see and to tap",
     "they used to be 4px dots: " +
       JSON.stringify((radar.pins || []).map(p => p.face && Math.round(p.face.w))));

  let pinClash = null;
  if (!radar.missing) {
    for (let i = 0; i < radar.pins.length; i++)
      for (let j = i + 1; j < radar.pins.length; j++)
        if (overlaps(radar.pins[i].box, radar.pins[j].box, 4))
          pinClash = radar.pins[i].id + " on " + radar.pins[j].id;
  }
  ok(!pinClash, "and no two people are drawn on top of each other",
     "six people a few streets apart used to land on the same pixel: " + pinClash);

  ok(!radar.missing && radar.youLabel &&
     radar.pins.every(p => !overlaps(p.box, radar.youLabel, 2)),
     'and nobody is standing on the "you" marker');

  ok(!radar.missing && radar.pins.every(p =>
       p.box.left >= radar.wrap.left - 24 && p.box.right <= radar.wrap.right + 24),
     "and everybody is inside the picture",
     "somebody far away used to be drawn off the edge of it");

  /* ------------------------------------------------------------
     THE PLACEHOLDER PICTURE

     Stella: "the colors are a little bleak... i really like the
     colors for the main logo."

     The palette already WAS the logo. What dimmed it was a
     near-black rectangle under the gradient, a black wave painted
     across one avatar in four, and a salmon stop forced into the
     middle of every palette. She picked the flat treatment, so a
     person's picture is now one sweep of two logo colours with
     cream initials and nothing else on top.
     ------------------------------------------------------------ */
  console.log("\n23. THE PLACEHOLDER PICTURE IS THE LOGO'S COLOURS");
  const avArt = await page.evaluate(() => {
    const seeds = [0,1,2,3,4,5,6,7];
    return {
      people: seeds.map(n => art(n, "SS")),
      covers: seeds.map(n => art(n, "")),
    };
  });

  const anyPerson = (re) => avArt.people.some(a => re.test(a));
  ok(!anyPerson(/#1A1012/i), "no near-black layer under the colour",
     "a #1A1012 rectangle under a gradient at .92 mixed every colour 8% toward black");
  ok(!anyPerson(/opacity="\.92"/), "and the gradient is not dimmed to 92%");
  ok(!anyPerson(/fill="#000"/i), "and no black wave painted across the bottom",
     "one picture in four got a #000 wave — that is the one Stella sent me");
  /*  #F2553F is a legitimate END of three of the seven palettes, so
      looking for the colour at all was the wrong test — it failed on
      a palette that was always meant to finish there. What was wrong
      was a THIRD stop at offset .52 forcing that salmon into the
      middle of all seven, which is why every picture converged on
      the same colour and the vivid ends only survived in the
      corners. So: every gradient has exactly two stops. */
  ok(!anyPerson(/offset="\.52"/), "and no third stop forced into the middle of every palette",
     "a hardcoded #F2553F at offset .52 made all seven palettes converge on one colour");
  ok(avArt.people.every(a => (a.match(/<stop /g) || []).length === 2),
     "every picture is a straight run between two logo colours",
     "stops found: " + JSON.stringify(avArt.people.map(a => (a.match(/<stop /g) || []).length)));
  ok(avArt.people.every(a => /#F7F0E4/.test(a)), "the initials are the logo's cream",
     "they were white at .9 opacity, which on a warm ground reads as a dirty white");
  ok(avArt.people.every(a => !/<path|<circle|<rect x=/.test(a.split("<text")[0].replace(/<rect width="400"[^>]*>/g, ""))),
     "and a person's picture is flat — one sweep of colour, nothing on top",
     "this is the treatment she chose");

  /*  The same function draws track covers, now-playing art and
      leaderboard thumbnails, and those have NO initials. Flat with
      nothing in it is a coloured square, and ten of them in a chart
      are indistinguishable, so those keep a texture. */
  ok(avArt.covers.every(c => /<path|<circle|<rect x=/.test(c)),
     "a cover with no initials still has a texture in it",
     "with the letters gone AND the pattern gone, a track cover is a blank coloured square");
  ok(!avArt.covers.some(c => /#1A1012|fill="#000"/i.test(c)),
     "and the covers lost the mud along with everybody else");

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
