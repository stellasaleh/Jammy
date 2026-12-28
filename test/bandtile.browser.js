/*  "the flamingos logo is messed up and its icon is ruined, it should
    look good and not have other whitespace visible" - Stella.

    Two things were wrong. The tile's label style (.ybtile span) also
    caught the photo layer inside the tile, which is a span, and pushed
    it 8px down: the top showed a gap and the bottom was cut flat. And
    a round logo saved on a white square showed white corners in a
    rounded-square tile. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w) } else { fail++; console.log("  ✗ " + w + (e ? "\n      " + e : "")) } };
(async () => {
  const srv = http.createServer((q, r) => { const u = q.url.split("?")[0];
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => { if (e) { r.writeHead(404); r.end(); return }
      r.writeHead(200, { "Content-Type": u.endsWith(".js") ? "text/javascript" : "text/html" }); r.end(d) }) });
  await new Promise(r => srv.listen(8199, r));
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 420, height: 900 } });
  const errs = []; p.on("pageerror", e => errs.push(e.message));
  await p.goto("http://localhost:8199/index.html"); await p.waitForTimeout(800);
  console.log("\nA BAND LOGO IN ITS TILE");
  const run = (kind) => p.evaluate(async (kind) => {
    S.onboarded = true; const o = document.querySelector("#onb"); if (o) o.classList.remove("on");
    const c = document.createElement("canvas"); c.width = c.height = 400; const x = c.getContext("2d");
    if (kind === "logo") { x.fillStyle = "#fff"; x.fillRect(0, 0, 400, 400); x.fillStyle = "#e79aa6"; x.beginPath(); x.arc(200, 200, 196, 0, 7); x.fill(); }
    else { const g = x.createLinearGradient(0, 0, 400, 400); g.addColorStop(0, "#334"); g.addColorStop(1, "#c96"); x.fillStyle = g; x.fillRect(0, 0, 400, 400); }
    const BB = [{ id: "bt2", name: "Monacle's Men", members: [], events: [], tracks: [], genres: [], city: "Boston" },
                { id: "bt1", name: "The Flamingos", members: [], events: [], tracks: [], genres: [], city: "Boston" }];
    if (LIVE) { LIVEBANDS = BB } else { S.myBands = BB } S.joined = ["bt2", "bt1"];
    S.bandPhotos = { bt1: c.toDataURL("image/png") };
    go("you"); renderYou(); await new Promise(r => setTimeout(r, 700));
    const tiles = [...document.querySelectorAll(".ybart")], a = tiles.find(t => t.querySelector("img")), plain = tiles.find(t => !t.querySelector("img"));
    const s = a.querySelector(".avstack"), i = a.querySelector("img"), R = e => e.getBoundingClientRect();
    return { aligned: Math.abs(R(a).top - R(s).top) < 1 && Math.abs(R(a).height - R(s).height) < 1 && Math.abs(R(a).width - R(s).width) < 1,
             sameRow: Math.abs(R(a).top - R(plain).top) < 1, fill: i.classList.contains("logofill") };
  }, kind);
  const L = await run("logo");
  ok(L.aligned, "the photo fills its tile exactly, not pushed down inside it", JSON.stringify(L));
  ok(L.sameRow, "and sits level with the other bands' tiles", JSON.stringify(L));
  ok(L.fill, "a round logo on a white square is enlarged so no white corners show", JSON.stringify(L));
  const P = await run("photo");
  ok(P.aligned && !P.fill, "an ordinary photo is left as it is", JSON.stringify(P));
  ok(errs.length === 0, "no errors", errs.join(" | "));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
