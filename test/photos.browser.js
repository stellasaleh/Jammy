/*  Profile photos: the framing screen shows exactly what people will
    see, a photo can be zoomed out, and pictures never flash pink.

    Ragtime Kid, 28 Dec: the framing screen's circle was much smaller
    than the real avatar, the photo could not be made any smaller than
    the square, and the head he framed came out cut off at the top.
    And every tap on a tab flashed every picture pink while it loaded. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..", "www");
const src = fs.readFileSync(path.join(__dirname, "fixtures.js"), "utf8");
const FAKE = src.match(/const FAKE_API = `([\s\S]*?)\n`;/)[1];
const PRIME = (src.match(/const PRIME = `([\s\S]*?)\n`;/) || [])[1];
let pass = 0, fail = 0;
const ok = (c, msg, why) => { if (c) { pass++; console.log("  ✓ " + msg) } else { fail++; console.log("  ✗ " + msg); if (why) console.log("      " + why) } };

(async () => {
  const srv = http.createServer((q, r) => {
    const u = q.url.split("?")[0];
    if (u === "/api.js") { r.writeHead(200, { "Content-Type": "text/javascript" }); r.end(FAKE); return }
    if (u === "/slow.jpg") return;                       /* never arrives */
    if (u === "/gone.jpg") { r.writeHead(404); r.end(); return }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => e ? (r.writeHead(404), r.end())
      : (r.writeHead(200, { "Content-Type": u.endsWith(".js") ? "text/javascript" : "text/html" }), r.end(d)));
  });
  await new Promise(r => srv.listen(8263, r));
  const b = await chromium.launch();
  const c = await b.newContext({ viewport: { width: 390, height: 844 } });
  if (PRIME) await c.addInitScript(PRIME);
  const p = await c.newPage();
  const errs = []; p.on("pageerror", e => errs.push(e.message));
  await p.goto("http://localhost:8263/index.html");
  await p.waitForTimeout(1200);

  console.log("\n1. THE FRAMING CIRCLE IS THE REAL AVATAR");
  /*  A tall photo with almost no room above the head - the kind that
      used to come out cut off. */
  await p.evaluate(async () => {
    const cv = document.createElement("canvas"); cv.width = 600; cv.height = 900;
    const x = cv.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 600, 900);
    x.fillStyle = "#000"; x.beginPath(); x.arc(300, 95, 90, 0, Math.PI * 2); x.fill();
    x.fillRect(140, 200, 320, 700);
    const blob = await new Promise(r => cv.toBlob(r, "image/png"));
    window.__crop = cropImage(new File([blob], "p.png", { type: "image/png" }), 400, 0.9);
  });
  await p.waitForTimeout(500);
  const ring = await p.evaluate(() => {
    const box = document.querySelector(".cropbox").getBoundingClientRect();
    const r = document.querySelector(".cropring").getBoundingClientRect();
    const m = getComputedStyle(document.querySelector(".cropmask"));
    return { box: Math.round(box.width), ring: Math.round(r.width),
      mask: (m.maskImage || m.webkitMaskImage || "") };
  });
  ok(ring.ring === ring.box, "the circle drawn is as wide as the box - the same circle every avatar shows", JSON.stringify(ring));
  ok(/closest-side/.test(ring.mask), "and the shading outside it stops at exactly that circle", ring.mask);
  const hint = await p.evaluate(() => getComputedStyle(document.querySelector(".crophint")).color);
  ok(/255, 255, 255/.test(hint), "the instructions are readable on the dark background", hint);

  console.log("\n2. A PHOTO CAN BE ZOOMED OUT");
  const min = await p.evaluate(() => +document.querySelector(".cropwrap input[type=range]").min);
  ok(min < 100, "the zoom goes below 'fills the square'", "min " + min);
  await p.evaluate(() => { const r = document.querySelector(".cropwrap input[type=range]"); r.value = r.min; r.dispatchEvent(new Event("input")) });
  await p.evaluate(() => document.querySelector('.cropwrap [data-c="use"]').click());
  const head = await p.evaluate(async () => {
    const o = await window.__crop;
    const im = new Image(); im.src = o.url; await im.decode();
    const cv = document.createElement("canvas"); cv.width = o.w; cv.height = o.h;
    const x = cv.getContext("2d"); x.drawImage(im, 0, 0);
    /*  The head is the black disc at the top. Find its top edge and
        check it is inside the circle the avatar shows. */
    const d = x.getImageData(0, 0, o.w, o.h).data;
    let top = -1;
    for (let y = 0; y < o.h && top < 0; y++) { const i = (y * o.w + o.w / 2) * 4; if (d[i] < 60) top = y }
    const R = o.w / 2, dy = R - top;
    return { size: o.w, top, inside: dy < R - 4 };
  });
  ok(head.size === 400 && head.top > 8 && head.inside, "zoomed out, the whole head is inside the circle with room above it", JSON.stringify(head));

  console.log("\n2b. THE CONTROLS PEOPLE EXPECT (29 Dec)");
  {
    /*  A wide test photo: left half red, right half blue. */
    await p.evaluate(async () => {
      const cv = document.createElement("canvas"); cv.width = 800; cv.height = 400;
      const x = cv.getContext("2d"); x.fillStyle = "#e00"; x.fillRect(0, 0, 400, 400); x.fillStyle = "#00e"; x.fillRect(400, 0, 400, 400);
      const blob = await new Promise(r => cv.toBlob(r, "image/png"));
      window.__crop2 = cropImage(new File([blob], "w.png", { type: "image/png" }), 400, 0.9);
    });
    await p.waitForTimeout(400);
    const z = () => p.evaluate(() => +document.querySelector(".cropwrap input[type=range]").value);
    const z0 = await z();
    await p.click('.cropwrap [data-z="in"]');
    const z1 = await z();
    ok(z1 > z0, "+ zooms in", z0 + " -> " + z1);
    await p.click('.cropwrap [data-z="out"]');
    ok(Math.abs(await z() - z0) <= 1, "and − zooms back out");
    /*  Scroll to zoom, centred on the pointer: zoom in over the right
        (blue) side and the right side stays under the pointer. */
    const box = await p.evaluate(() => { const r = document.querySelector(".cropbox").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width } });
    await p.mouse.move(box.x + box.w * 0.85, box.y + box.w / 2);
    for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(30) }
    ok(await z() > z0 + 20, "scrolling zooms in", "zoom " + await z());
    const blueUnder = await p.evaluate(async (pt) => {
      const c = document.querySelector(".cropprev canvas"); await new Promise(r => requestAnimationFrame(r));
      const d = c.getContext("2d").getImageData(Math.round(c.width * 0.85), Math.round(c.height / 2), 1, 1).data;
      return d[2] > 150 && d[0] < 80;
    }, null);
    ok(blueUnder, "and the part under the pointer stays under it");
    ok(await p.evaluate(() => !!document.querySelector(".cropprev canvas")), "a small live preview shows it at feed size");
    await p.click('.cropwrap [data-c="fit"]');
    const fit = await p.evaluate(() => { const b = document.querySelector(".cropbox").getBoundingClientRect(), i = document.querySelector(".cropbox img").getBoundingClientRect();
      return Math.round(i.width) <= Math.round(b.width) + 1 && Math.round(i.height) < Math.round(b.height) });
    ok(fit, "Whole photo shows all of it inside the frame");
    /* double tap flips back to filling the circle */
    const mid = { x: box.x + box.w / 2, y: box.y + box.w / 2 };
    await p.mouse.click(mid.x, mid.y); await p.waitForTimeout(60); await p.mouse.click(mid.x, mid.y);
    await p.waitForTimeout(100);
    ok(Math.abs(await z() - 100) <= 1, "double-tap goes back to filling the circle", "zoom " + await z());
    await p.click('.cropwrap [data-c="rotate"]');
    await p.waitForTimeout(250);
    const rot = await p.evaluate(() => { const i = document.querySelector(".cropbox img").getBoundingClientRect(); return i.height > i.width });
    ok(rot, "Rotate turns a wide photo into a tall one");
    await p.click('.cropwrap [data-c="reset"]');
    ok(Math.abs(await z() - 100) <= 1, "Reset goes back to the start");
    await p.keyboard.press("Escape");
    ok(await p.evaluate(async () => (await window.__crop2) === null && !document.querySelector(".cropwrap")), "Esc cancels");
  }

  console.log("\n2c. ADJUST THE PHOTO YOU ALREADY HAVE");
  {
    await p.evaluate(() => { S.me.photo = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#0a0"/></svg>'); save(); openEdit() });
    await p.waitForTimeout(300);
    ok(await p.evaluate(() => !!document.querySelector("#ed-photo-adjust")), "Edit profile has Adjust next to Change photo");
    await p.click("#ed-photo-adjust");
    await p.waitForSelector(".cropwrap", { timeout: 3000 }).catch(() => {});
    ok(await p.evaluate(() => !!document.querySelector(".cropwrap .cropbox img")), "Adjust opens your current photo in the framer, no picking needed");
    await p.keyboard.press("Escape");
  }

  console.log("\n3. NO PINK FLASH WHILE A PICTURE LOADS");
  const wait = await p.evaluate(() => {
    const host = document.createElement("div"); host.className = "av"; host.style.cssText = "width:60px;height:60px";
    host.innerHTML = photoOver("/slow.jpg", art(1, "RK", { k: "a" })); document.body.appendChild(host);
    const art0 = host.querySelector(".avstack > :not(img)");
    return { art: art0 ? getComputedStyle(art0).visibility : "none",
             bg: getComputedStyle(host.querySelector(".avstack")).backgroundColor };
  });
  ok(wait.art === "hidden", "the coloured artwork stays hidden while a photo is on its way", JSON.stringify(wait));
  await p.evaluate(() => {
    const host = document.createElement("div"); host.id = "gone"; host.className = "av"; host.style.cssText = "width:60px;height:60px";
    host.innerHTML = photoOver("/gone.jpg", art(2, "SS", { k: "a" })); document.body.appendChild(host);
  });
  await p.waitForTimeout(400);
  const gone = await p.evaluate(() => {
    const a = document.querySelector("#gone .avstack > :not(img)");
    return { img: !!document.querySelector("#gone img"), art: a ? getComputedStyle(a).visibility : "none" };
  });
  ok(!gone.img && gone.art === "visible", "a photo that fails to load still falls back to the artwork", JSON.stringify(gone));
  const again = await p.evaluate(async () => {
    const u = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#0a0"/></svg>');
    const h1 = document.createElement("div"); h1.className = "av"; h1.innerHTML = photoOver(u, art(3, "X", { k: "a" }));
    document.body.appendChild(h1);
    await new Promise(r => setTimeout(r, 300));
    const h2 = document.createElement("div"); h2.className = "av"; h2.innerHTML = photoOver(u, art(3, "X", { k: "a" }));
    return h2.querySelector(".avstack").classList.contains("ph-ok");
  });
  ok(again, "a photo this phone has already shown is drawn straight away when a tab is reopened");

  ok(errs.length === 0, "nothing threw", errs.join(" | "));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
