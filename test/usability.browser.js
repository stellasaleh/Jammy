/*  A usability sweep over the whole app.

    Stella: "run significant tests on the app for usability and
    everything. clean up anything you can and make it as polished as
    possible."

    This is the machine half: it walks every screen and sheet in both
    themes on a small phone and measures the things a person feels but
    cannot name — buttons too small to hit with a thumb, text that runs
    off its box or under another box, grey on cream nobody can read,
    the page sliding sideways, controls a screen reader cannot name.
    Everything it reports is a measurement, not an opinion.              */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..", "www");
const SHOTS = process.env.SHOTS || require("os").tmpdir() + "/jammy-shots";
try { fs.mkdirSync(SHOTS, { recursive: true }) } catch (e) {}
const T = { ".html":"text/html", ".js":"text/javascript", ".png":"image/png",
            ".webmanifest":"application/manifest+json" };
const src = fs.readFileSync(path.join(__dirname, "fixtures.js"), "utf8");
const FAKE = src.match(/const FAKE_API = `([\s\S]*?)\n`;/)[1];
const PRIME = src.match(/const PRIME = `([\s\S]*?)`;/)[1];

/* WCAG relative luminance + contrast, so "hard to read" is a number. */
const AUDIT = `
window.__audit = () => {
  /*  Colours arrive in two notations. rgb()/rgba() carry 0-255
      channels; color(srgb r g b / a) carries 0-1. Reading an srgb
      0.97 as if it were 255-scale makes near-white look near-black,
      which is what reported the whole bottom nav as unreadable. */
  const chans = (c) => {
    const m = (c||"").match(/[\\d.]+/g); if (!m) return null;
    const srgb = /color\\(\\s*srgb/i.test(c);
    const v = m.map(Number);
    const a = v.length > 3 ? v[3] : 1;
    return srgb ? [v[0]*255, v[1]*255, v[2]*255, a] : [v[0], v[1], v[2], a];
  };
  const lum = (c) => {
    const m = chans(c); if (!m) return null;
    const [r,g,b] = m;
    const a = [r,g,b].map(v => { v = v/255; return v <= .03928 ? v/12.92 : Math.pow((v+.055)/1.055, 2.4) });
    return .2126*a[0] + .7152*a[1] + .0722*a[2];
  };
  /*  Composite the stack instead of skipping translucent layers.
      Skipping them reported white-on-dark-pill as 1.02:1, because
      it measured the text against the bright card BEHIND the pill. */
  const rgba = (c) => chans(c);
  const bgOf = (el) => {
    const stack = [];
    let n = el;
    while (n && n !== document.documentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c && c[3] > 0) { stack.push(c); if (c[3] >= .99) break }
      n = n.parentElement;
    }
    const base = rgba(getComputedStyle(document.body).backgroundColor) || [255,255,255,1];
    if (!stack.length || stack[stack.length-1][3] < .99) stack.push(base);
    let out = stack.pop().slice(0,3);
    while (stack.length) {
      const t = stack.pop();
      out = [0,1,2].map(i => t[i]*t[3] + out[i]*(1-t[3]));
    }
    return "rgb(" + out.map(Math.round).join(",") + ")";
  };
  const vis = (el) => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > .05
      && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight + 400;
  };
  const name = (el) => {
    const id = el.id ? "#" + el.id : "";
    const cl = (el.className && el.className.baseVal === undefined && typeof el.className === "string")
      ? "." + el.className.trim().split(/\\s+/).slice(0,2).join(".") : "";
    return (el.tagName.toLowerCase() + id + cl).slice(0, 60);
  };
  const out = { small: [], contrast: [], clipped: [], unnamed: [], overlap: [] };

  /* 1 — anything you tap must be big enough to hit with a thumb. */
  document.querySelectorAll("button,a[href],input,select,textarea,[role=button],[tabindex]")
    .forEach(el => {
      if (!vis(el)) return;
      const r = el.getBoundingClientRect();
      if (r.width < 28 || r.height < 28)
        out.small.push({ el: name(el), w: Math.round(r.width), h: Math.round(r.height),
                         txt: (el.textContent||el.getAttribute("aria-label")||"").trim().slice(0,28) });
    });

  /* 2 — text you can actually read against what is behind it. */
  document.querySelectorAll("p,span,div,li,td,th,h1,h2,h3,h4,button,a,label,small,b,strong")
    .forEach(el => {
      if (!vis(el)) return;
      const t = [...el.childNodes].filter(n => n.nodeType === 3)
        .map(n => n.textContent.trim()).join(" ").trim();
      if (t.length < 2) return;
      const s = getComputedStyle(el);
      /*  Text painted by a gradient (background-clip:text) has a
          transparent 'color', so measuring it is meaningless — that
          is what reported the Jammy wordmark at 1.07:1. */
      if (/text/.test(s.webkitBackgroundClip || s.backgroundClip || "")) return;
      if (rgba(s.color) && rgba(s.color)[3] < .5) return;
      const f = lum(s.color), b = lum(bgOf(el));
      if (f === null || b === null) return;
      const ratio = (Math.max(f,b) + .05) / (Math.min(f,b) + .05);
      const px = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700;
      const need = (px >= 24 || (px >= 18.66 && bold)) ? 3 : 4.5;
      if (ratio < need)
        out.contrast.push({ el: name(el), txt: t.slice(0,34), px: Math.round(px),
                            ratio: Math.round(ratio*100)/100, need });
    });

  /* 3 — text cut off by its own box. */
  document.querySelectorAll("*").forEach(el => {
    if (!vis(el) || !el.children.length === false) {}
    if (!vis(el)) return;
    if (el.children.length) return;
    const t = (el.textContent||"").trim();
    if (t.length < 2) return;
    const s = getComputedStyle(el);
    if (s.overflow === "visible" && s.overflowX === "visible") return;
    if (s.textOverflow === "ellipsis" || s.overflow === "auto" || s.overflowX === "auto") return;
    if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2)
      out.clipped.push({ el: name(el), txt: t.slice(0,34),
                         sw: el.scrollWidth, cw: el.clientWidth,
                         sh: el.scrollHeight, ch: el.clientHeight });
  });

  /* 4 — a control with no name is a control a screen reader cannot announce. */
  document.querySelectorAll("button,a[href],input,select,textarea,[role=button]").forEach(el => {
    if (!vis(el)) return;
    const t = (el.textContent||"").trim() || el.getAttribute("aria-label")
      || el.getAttribute("title") || el.getAttribute("placeholder")
      || (el.labels && el.labels.length ? "labelled" : "")
      || (el.getAttribute("aria-labelledby") ? "labelledby" : "");
    if (!t) out.unnamed.push({ el: name(el), html: el.outerHTML.slice(0,70) });
  });

  /*  5 — the header must stay one row. When its context line wraps,
      the whole bar grows and every screen loses vertical space. */
  const top = document.querySelector("header.top");
  if (top && top.getBoundingClientRect().height > 60)
    out.tallheader = Math.round(top.getBoundingClientRect().height);

  /*  6 — nothing you can tap may be covered by something else.

      Comparing every pair of rectangles was the obvious way and the
      wrong one: it does not know about layers, so it reported the
      page's own buttons as "overlapping" the fixed nav and the sheet
      on top of them, hundreds of times. What matters is not whether
      two boxes intersect — it is which element the TAP actually
      reaches. So: sample a grid of points inside each control and
      ask the browser what is on top at each one. */
  /*  Only ask about controls that are ON SCREEN, and only in the
      topmost layer. elementFromPoint answers about the viewport, so
      a control scrolled out of sight returns whatever happens to sit
      at those coordinates, and everything behind an open sheet is
      covered on purpose — both produced piles of nonsense. */
  /*  An element can also be hidden by its own SCROLLER rather than
      by anything on top of it. "Edit profile" sat at y=780 inside a
      list that stops at 786, so a third of it was simply scrolled
      past — and asking the browser what is at those coordinates
      answered "the tab bar", which looked like the tab bar was
      covering it. It was not. Clip against every scrolling ancestor
      before asking. */
  const visibleIn = (el, r) => {
    if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) return false;
    let n = el.parentElement;
    while (n && n !== document.documentElement) {
      const s = getComputedStyle(n);
      if (/auto|scroll|hidden/.test(s.overflow + s.overflowY + s.overflowX)) {
        const b = n.getBoundingClientRect();
        if (r.top < b.top - 1 || r.bottom > b.bottom + 1 ||
            r.left < b.left - 1 || r.right > b.right + 1) return false;
      }
      n = n.parentElement;
    }
    return true;
  };
  const layer = document.querySelector("#sheet.on, #chat.on, #bandview.on, #bandlist.on") || document;
  const tappable = [...layer.querySelectorAll("button,a[href],[role=button]")]
    .filter(vis).map(el => ({ el, r: el.getBoundingClientRect() }))
    .filter(x => x.r.width > 20 && x.r.height > 20 && visibleIn(x.el, x.r));
  const inside = (el, hit) => hit && (hit === el || el.contains(hit) || hit.contains(el));
  tappable.forEach(({ el, r }) => {
    let blocked = 0, by = null;
    /*  Sample the EDGES too, not just the middle. A floating button
        parked in the right-hand end of a wide one covers none of its
        centre points, so a grid that stops short of the edges called
        a covered button clean. */
    for (let gx = 0; gx <= 5; gx++)
      for (let gy = 1; gy <= 3; gy++) {
        const x = r.left + 3 + (r.width - 6) * gx / 5, y = r.top + r.height * gy / 4;
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
        const hit = document.elementFromPoint(x, y);
        if (!inside(el, hit)) { blocked++; by = by || hit }
      }
    if (blocked >= 2)
      out.overlap.push({ el: name(el),
        txt: (el.textContent||el.getAttribute("aria-label")||"").trim().slice(0,24),
        covered: blocked + "/18 points, by " + (by ? name(by) : "?"),
        byChain: (() => { let n = by, o = []; while (n && o.length < 4) { o.push(name(n)); n = n.parentElement } return o.join(" < ") })() });
  });

  out.scrollX = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
  out.docW = document.documentElement.scrollWidth;
  out.winW = innerWidth;
  return out;
};
`;

const SCREENS = [
  ["feed",   "Feed",            null],
  ["disc",   "Discover deck",   () => { S.filters.view = "deck"; refreshDiscover(); }],
  ["disc",   "Discover rings",  () => { S.filters.view = "radar"; refreshDiscover(); }],
  ["radio",  "Radio",           null],
  ["chats",  "Chats",           null],
  ["you",    "You",             null],
];
const SHEETS = [
  ["Search",      () => openSearch()],
  ["Composer",    () => openComposer()],
  ["Filters",     () => openFilters()],
  ["Alerts",      () => openAlerts()],
  ["Edit profile",() => openEdit()],
  ["Bands",       () => openBandList()],
];

(async () => {
  const srv = http.createServer((q, r) => {
    const u = q.url.split("?")[0];
    if (u === "/api.js") { r.writeHead(200, {"Content-Type":"text/javascript"}); r.end(FAKE); return }
    const f = path.join(ROOT, u === "/" ? "index.html" : u);
    fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end())
      : (r.writeHead(200, {"Content-Type": T[path.extname(f)]||"text/plain"}), r.end(d)));
  });
  await new Promise(r => srv.listen(8201, r));
  const b = await chromium.launch();
  const findings = [];
  const note = (theme, screen, kind, rows) =>
    rows.forEach(r => findings.push({ theme, screen, kind, ...r }));

  for (const theme of ["light", "dark"]) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(PRIME);
    await ctx.addInitScript(AUDIT);
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", e => errs.push(theme + ": " + e.message));
    await p.goto("http://localhost:8201/index.html");
    await p.waitForTimeout(1300);
    await p.evaluate(t => { document.documentElement.setAttribute("data-theme", t);
                            S.theme = t; try { save() } catch(e){} }, theme);
    await p.waitForTimeout(250);

    for (const [tab, label, after] of SCREENS) {
      await p.evaluate(t => go(t), tab);
      if (after) await p.evaluate(`(${after.toString()})()`);
      await p.waitForTimeout(650);
      const a = await p.evaluate(() => window.__audit());
      note(theme, label, "small", a.small);
      note(theme, label, "contrast", a.contrast);
      note(theme, label, "clipped", a.clipped);
      note(theme, label, "unnamed", a.unnamed);
      note(theme, label, "overlap", a.overlap);
      if (a.tallheader) findings.push({ theme, screen: label, kind: "tallheader",
        el: "header", txt: a.tallheader + "px — the context line wrapped" });
      if (a.scrollX) findings.push({ theme, screen: label, kind: "scrollX",
        el: "document", txt: `page is ${a.docW}px wide in a ${a.winW}px window` });
      await p.screenshot({ path: `${SHOTS}/${theme}-${label.replace(/\s+/g,"-")}.png`,
                           fullPage: true });
    }
    for (const [label, open] of SHEETS) {
      await p.evaluate(t => go(t), "you");
      await p.waitForTimeout(200);
      const opened = await p.evaluate(`(() => { try { (${open.toString()})(); return true } catch(e) { return "ERR "+e.message } })()`);
      if (opened !== true) { findings.push({ theme, screen: label, kind: "broken", txt: String(opened) }); continue }
      await p.waitForTimeout(650);
      const a = await p.evaluate(() => window.__audit());
      note(theme, label, "small", a.small);
      note(theme, label, "contrast", a.contrast);
      note(theme, label, "clipped", a.clipped);
      note(theme, label, "unnamed", a.unnamed);
      note(theme, label, "overlap", a.overlap);
      await p.screenshot({ path: `${SHOTS}/${theme}-sheet-${label.replace(/\s+/g,"-")}.png` });
      await p.evaluate(() => { const s = document.querySelector("#sheet"); if (s) s.classList.remove("on") });
    }
    if (errs.length) errs.forEach(e => findings.push({ theme, screen: "-", kind: "jserror", txt: e }));
    await ctx.close();
  }
  await b.close(); srv.close();
  fs.writeFileSync(path.join(SHOTS, "findings.json"), JSON.stringify(findings, null, 1));

  if (!findings.length) {
    console.log("\n0 findings — every screen in both themes:");
    console.log("  · nothing you tap is smaller than 28px");
    console.log("  · every piece of text clears the contrast a reader needs");
    console.log("  · no text is cut off by its own box");
    console.log("  · every control has a name a screen reader can say");
    console.log("  · nothing you can tap is covered by anything else");
    console.log("  · the header stays one row and no page scrolls sideways");
    process.exit(0);
  }
  const by = {};
  findings.forEach(f => { const k = f.kind; (by[k] = by[k] || []).push(f) });
  console.log("=== " + findings.length + " findings ===");
  process.exitCode = 1;
  Object.keys(by).sort().forEach(k => {
    console.log("\n## " + k + " (" + by[k].length + ")");
    const seen = new Set();
    by[k].slice(0, 400).forEach(f => {
      const sig = k + "|" + (f.el||"") + "|" + (f.txt||"");
      if (seen.has(sig)) return; seen.add(sig);
      console.log("  [" + f.theme + " " + f.screen + "] " + (f.el||"") + " " +
        JSON.stringify(Object.fromEntries(Object.entries(f).filter(([x]) =>
          !["theme","screen","kind","el"].includes(x)))));
    });
  });
})();
