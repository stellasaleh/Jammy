/*  How a band's picture looks.

    Stella, first: "the flamingos logo is messed up and its icon is
    ruined, it should look good and not have other whitespace visible".
    Then: "im not a huge fan of the square logo things for bands.
    instead make them circular but with a border that is colored to a
    color from the jammy brand kit. this should also be reflected when
    bands post."

    So every band picture is a circle inside a ring of Jammy magenta,
    the same frame on its page, in your bands, in chats, in search and
    on its posts. People stay plain circles. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const SHOTS = process.env.SHOTS || "";
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w) } else { fail++; console.log("  ✗ " + w + (e ? "\n      " + e : "")) } };
(async () => {
  const srv = http.createServer((q, r) => { const u = q.url.split("?")[0];
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => { if (e) { r.writeHead(404); r.end(); return }
      r.writeHead(200, { "Content-Type": u.endsWith(".js") ? "text/javascript" : "text/html" }); r.end(d) }) });
  await new Promise(r => srv.listen(8199, r));
  const b = await chromium.launch();
  for (const theme of ["dark", "light"]) {
  const p = await b.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 2, colorScheme: theme });
  const errs = []; p.on("pageerror", e => errs.push(e.message));
  await p.goto("http://localhost:8199/index.html"); await p.waitForTimeout(800);
  console.log(`\nBAND PICTURES (${theme})`);
  const setup = await p.evaluate(async (theme) => {
    S.onboarded = true; applyTheme(theme);
    const o = document.querySelector("#onb"); if (o) o.classList.remove("on");
    const c = document.createElement("canvas"); c.width = c.height = 400; const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, 400, 400); x.fillStyle = "#e79aa6"; x.beginPath(); x.arc(200, 200, 196, 0, 7); x.fill();
    x.fillStyle = "#a8344f"; x.font = "bold 74px sans-serif"; x.textAlign = "center"; x.fillText("FLAM", 200, 226);
    window.__logo = c.toDataURL("image/png");
    const BB = [{ id: "bt2", name: "Monacle's Men", members: [], events: [], tracks: [], genres: [], city: "Boston" },
                { id: "bt1", name: "The Flamingos", members: [], events: [], tracks: [], genres: [], city: "Boston" }];
    if (LIVE) { LIVEBANDS = BB } else { S.myBands = BB } S.joined = ["bt2", "bt1"];
    S.bandPhotos = { bt1: window.__logo };
    go("you"); renderYou(); await new Promise(r => setTimeout(r, 700));
    return true;
  }, theme);
  const ring = (el) => { const cs = getComputedStyle(el); return { r: cs.borderTopLeftRadius, bw: parseFloat(cs.borderTopWidth), bc: cs.borderTopColor, w: el.getBoundingClientRect().width }; };
  const tiles = await p.evaluate(() => {
    const mag = getComputedStyle(document.documentElement).getPropertyValue("--mag").trim();
    const probe = document.createElement("i"); probe.style.color = mag; document.body.appendChild(probe);
    const magRGB = getComputedStyle(probe).color; probe.remove();
    return [...document.querySelectorAll(".ybart")].map(t => {
      const cs = getComputedStyle(t), inner = t.firstElementChild, ci = getComputedStyle(inner), R = e => e.getBoundingClientRect();
      const a = R(t), i = R(inner);
      return { round: cs.borderTopLeftRadius === "50%" || parseFloat(cs.borderTopLeftRadius) >= a.width / 2 - 1,
        ringW: parseFloat(cs.borderTopWidth), ringIsMag: cs.borderTopColor === magRGB, magRGB, ringC: cs.borderTopColor,
        innerRound: ci.borderTopLeftRadius === "50%" || parseFloat(ci.borderTopLeftRadius) >= i.width / 2 - 1,
        centred: Math.abs((a.left + a.right) / 2 - (i.left + i.right) / 2) < 0.6 && Math.abs((a.top + a.bottom) / 2 - (i.top + i.bottom) / 2) < 0.6,
        gap: i.left - a.left, size: Math.round(a.width), hasImg: !!t.querySelector("img") };
    });
  });
  ok(tiles.length === 2 && tiles.every(t => t.round && t.innerRound), "both bands in Your bands are circles now", JSON.stringify(tiles));
  ok(tiles.every(t => t.ringW >= 2 && t.ringIsMag), "each has a ring in Jammy magenta", JSON.stringify(tiles.map(t => [t.ringC, t.magRGB])));
  ok(tiles.every(t => t.centred && t.gap >= 4), "with the picture centred inside it and a little space between", JSON.stringify(tiles));
  ok(tiles.every(t => t.size === 72), "and the tiles are the same size as before, so nothing else moves", JSON.stringify(tiles.map(t => t.size)));
  /*  "these are not on the same line" - a name that wraps to two lines
      made its tile taller, and the button centred the shorter one. */
  const line = await p.evaluate(async () => {
    const names = { bt2: "Monacle's Men of the Long Name", bt1: "Flock" };
    (LIVE ? LIVEBANDS : S.myBands).forEach(b => b.name = names[b.id]);
    renderYou(); await new Promise(r => setTimeout(r, 400));
    const t = [...document.querySelectorAll(".ybtile")];
    const tops = t.map(x => Math.round(x.querySelector(".ybart").getBoundingClientRect().top));
    const labels = t.map(x => Math.round(x.querySelector(":scope>span").getBoundingClientRect().top));
    const lines = t.map(x => Math.round(x.querySelector(":scope>span").getBoundingClientRect().height));
    (LIVE ? LIVEBANDS : S.myBands).forEach(b => b.name = b.id === "bt1" ? "The Flamingos" : "Monacle's Men");
    renderYou(); await new Promise(r => setTimeout(r, 300));
    return { tops, labels, lines };
  });
  ok(line.lines[0] > line.lines[1], "(one name wraps to two lines, the other fits on one)", JSON.stringify(line));
  ok(line.tops[0] === line.tops[1], "every band's circle sits on the same line, however long its name", JSON.stringify(line));
  ok(line.labels[0] === line.labels[1], "and the names start on the same line too", JSON.stringify(line));
  if (SHOTS) { const bx = await (await p.$(".ybtiles")).boundingBox(); await p.screenshot({ path: `${SHOTS}/${theme}-yourbands.png`, clip: { x: bx.x - 12, y: bx.y - 12, width: 260, height: bx.height + 24 } }); }

  /*  A band's post and a person's post, side by side. */
  const posts = await p.evaluate(async () => {
    const f = document.querySelector("#feed");
    const base = { at: new Date().toISOString(), likes: 0, comments: 0, tag: "note", text: "Playing Friday" };
    const pid = (ARTISTS[0] || POOL()[0]).id;
    const bandPost = Object.assign({ id: "pb", who: pid, band: { id: "bt1", name: "The Flamingos", avatar: window.__logo } }, base);
    const personPost = Object.assign({ id: "pp", who: pid }, base);
    go("feed"); await new Promise(r => setTimeout(r, 600));
    const host = document.createElement("div"); host.id = "__posts"; f.prepend(host);
    const bp = postEl(bandPost), pp = postEl(personPost);
    host.appendChild(bp); host.appendChild(pp);
    host.scrollIntoView({ block: "start" });
    const bav = bp.querySelector(".pwho .av"), pav = pp.querySelector(".av");
    const cs = e => getComputedStyle(e);
    return { bandRing: bav && bav.classList.contains("bring") && parseFloat(cs(bav).borderTopWidth) >= 2,
             bandRound: bav && parseFloat(cs(bav).borderTopLeftRadius) >= 20,
             personPlain: pav && !pav.classList.contains("bring") && parseFloat(cs(pav).borderTopWidth) === 0 };
  });
  ok(posts.bandRing && posts.bandRound, "a band's post shows its picture in the same magenta ring", JSON.stringify(posts));
  ok(posts.personPlain, "a person's post keeps a plain circle, so the two never look alike", JSON.stringify(posts));
  if (SHOTS) { const bx = await (await p.$("#__posts")).boundingBox(); await p.screenshot({ path: `${SHOTS}/${theme}-posts.png`, clip: { x: bx.x, y: bx.y, width: bx.width, height: Math.min(330, bx.height) } }); }

  /*  The band's own page: the big picture has the same frame. */
  const page = await p.evaluate(async () => {
    document.querySelector("#__posts").remove();
    openBand("bt1"); await new Promise(r => setTimeout(r, 600));
    const av = document.querySelector("#bandview .bavbig");
    if (!av) return { none: true };
    const cs = getComputedStyle(av);
    return { ring: av.classList.contains("bring") && parseFloat(cs.borderTopWidth) >= 3, round: parseFloat(cs.borderTopLeftRadius) >= 50 || cs.borderTopLeftRadius === "50%" };
  });
  ok(page.ring && page.round, "and the band's own page uses the same frame", JSON.stringify(page));
  if (SHOTS) { const el = await p.$("#bandview .bavwrap"); if (el) { const bx = await el.boundingBox(); await p.screenshot({ path: `${SHOTS}/${theme}-bandpage.png`, clip: { x: 0, y: Math.max(0, bx.y - 70), width: 420, height: 230 } }); } }
  ok(errs.length === 0, "no errors", errs.join(" | "));
  await p.close();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
