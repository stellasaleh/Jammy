/*  "What do you play?" at sign-up (Stella, 29 Dec):
      - a "More instruments" list, by family, with oboe, French horn,
        tuba, harp and the rest, plus search and add-your-own;
      - "I'm just here to listen" moves on, instead of asking "Do you
        play anything?";
      - no subheading under the question;
      - the text on the sign-up screens can be selected. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..", "www");
const src = fs.readFileSync(path.join(__dirname, "fixtures.js"), "utf8");
const FAKE = src.match(/const FAKE_API = `([\s\S]*?)\n`;/)[1];
let pass = 0, fail = 0;
const ok = (c, msg, why) => { if (c) { pass++; console.log("  ✓ " + msg) } else { fail++; console.log("  ✗ " + msg); if (why) console.log("      " + why) } };
const SHOTS = process.env.SHOTS;

(async () => {
  const srv = http.createServer((q, r) => {
    const u = q.url.split("?")[0];
    if (u === "/api.js") { r.writeHead(200, { "Content-Type": "text/javascript" }); r.end(FAKE); return }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => e ? (r.writeHead(404), r.end())
      : (r.writeHead(200, { "Content-Type": u.endsWith(".js") ? "text/javascript" : "text/html" }), r.end(d)));
  });
  await new Promise(r => srv.listen(8265, r));
  const b = await chromium.launch();
  const c = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await c.newPage();
  const errs = []; p.on("pageerror", e => errs.push(e.message));
  await p.goto("http://localhost:8265/index.html");
  await p.waitForTimeout(1200);
  const stepAt = id => p.evaluate(id => { obGo(STEPS.findIndex(s => s.id === id)); $("#onb").classList.add("on") }, id);
  const step = () => p.evaluate(() => STEPS[obStep].id);
  const picked = () => p.evaluate(() => obDraft.instruments.slice());

  console.log("\n1. THE QUESTION, AND NOTHING UNDER IT");
  await p.evaluate(() => { obDraft.instruments = []; setObGoals([]) });
  await stepAt("instruments");
  await p.waitForTimeout(200);
  const top = await p.evaluate(() => ({ h1: $("#ob-body h1").textContent, sub: !!$("#ob-body .sub") }));
  ok(top.h1 === "Instruments or skills" && !top.sub, "it asks for \"Instruments or skills\" with no subheading", JSON.stringify(top));
  ok(await p.evaluate(() => $("#ob-next").disabled), "Continue waits until something is picked");

  console.log("\n2. MORE INSTRUMENTS");
  ok(await p.evaluate(() => $("#ob-morepanel").hidden), "the longer list starts folded away");
  await p.click("#ob-more");
  const fams = await p.evaluate(() => [...document.querySelectorAll(".morecat h3")].map(h => h.textContent));
  ok(fams.length >= 6 && fams.includes("Brass") && fams.includes("Woodwinds"), "\"More instruments\" opens a list by family", fams.join(", "));
  const has = await p.evaluate(() => ["Oboe", "French horn", "Tuba", "Harp"].map(x => !!document.querySelector(`#ob-morepanel [data-p="${x}"]`)));
  ok(has.every(Boolean), "with oboe, French horn, tuba and harp in it", JSON.stringify(has));
  const order = await p.evaluate(() => [...document.querySelectorAll('.morecat[data-cat="Brass"] [data-p]')].map(x => x.dataset.p));
  ok(order.join() === order.slice().sort((a, b) => a.localeCompare(b)).join(), "A to Z inside each family", order.join(", "));
  /*  Stella, 29 Dec: "move the instruments oud and tabla to the dropdown
      and add the instrument 'bone flute and associated percussion'" */
  const moved = await p.evaluate(() => ({
    mainOud: !!document.querySelector('#ob-main [data-p="Oud"]'), mainTabla: !!document.querySelector('#ob-main [data-p="Tabla"]'),
    folk: [...document.querySelectorAll('.morecat[data-cat="Folk and world"] [data-p]')].map(x => x.dataset.p) }));
  ok(!moved.mainOud && !moved.mainTabla, "Oud and Tabla are no longer in the main list", JSON.stringify(moved).slice(0, 120));
  ok(["Oud", "Tabla", "Bone flute and associated percussion"].every(x => moved.folk.includes(x)),
     "they're under More instruments, Folk and world, with Bone flute and associated percussion", moved.folk.join(", "));
  ok(moved.folk.join() === moved.folk.slice().sort((a, b) => a.localeCompare(b)).join(), "still A to Z there", moved.folk.join(", "));
  if (SHOTS) await p.screenshot({ path: SHOTS + "/more.png" });
  await p.click('#ob-morepanel [data-p="Oboe"]');
  ok(JSON.stringify(await picked()) === '["Oboe"]', "tapping Oboe picks it");
  ok(await p.evaluate(() => !!document.querySelector('#ob-main [data-p="Oboe"].on')), "and it joins the main list, picked, where you can see it");
  ok(await p.evaluate(() => $("#ob-next").textContent === "Continue · 1" && !$("#ob-next").disabled), "Continue counts it");
  await p.click('#ob-main [data-p="Oboe"]');
  ok(JSON.stringify(await picked()) === "[]", "tapping it again in the main list un-picks it everywhere");
  ok(await p.evaluate(() => !document.querySelector('#ob-morepanel [data-p="Oboe"]').classList.contains("on")), "(the one in More too)");

  /* somebody who already plays Oud still sees it picked, up front */
  await p.evaluate(() => { obDraft.instruments.length = 0; obDraft.instruments.push("Oud"); });
  await stepAt("instruments"); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !!document.querySelector('#ob-main [data-p="Oud"].on')), "someone who already picked Oud still sees it, picked, in the main list");
  await p.evaluate(() => { obDraft.instruments.length = 0; });
  await stepAt("instruments"); await p.waitForTimeout(200);
  if (await p.evaluate(() => $("#ob-morepanel").hidden)) await p.click("#ob-more");

  console.log("\n3. SEARCH, AND ADD YOUR OWN");
  await p.fill("#ob-moresearch", "horn");
  const shown = await p.evaluate(() => [...document.querySelectorAll("#ob-morepanel [data-p]")].filter(b => !b.hidden && !b.closest(".morecat").hidden).map(b => b.dataset.p));
  ok(shown.includes("French horn") && shown.includes("English horn") && !shown.includes("Tuba"), "searching narrows the list", shown.join(", "));
  await p.fill("#ob-moresearch", "nyckelharpa");
  ok(await p.evaluate(() => /Add “nyckelharpa”/.test(($("#ob-addinst") || {}).textContent || "")), "something not listed can be added as typed");
  await p.click("#ob-addinst");
  ok(JSON.stringify(await picked()) === '["Nyckelharpa"]', "and it is picked, capitalised", JSON.stringify(await picked()));
  ok(await p.evaluate(() => !!document.querySelector('#ob-main [data-p="Nyckelharpa"].on')), "and shown with the rest");
  await p.fill("#ob-moresearch", "oboe");
  ok(await p.evaluate(() => !$("#ob-addinst")), "nothing to add when it is already in the list");

  console.log("\n4. THE GENRES STEP IS NOT AFFECTED BY THESE TAPS");
  await p.click("#ob-next");
  await p.waitForTimeout(200);
  ok(await step() === "genres", "Continue goes on to genres");
  await p.evaluate(() => document.querySelector('#ob-body [data-p="Jazz"]').click());
  ok(JSON.stringify(await picked()) === '["Nyckelharpa"]' && await p.evaluate(() => obDraft.genres.includes("Jazz")),
     "a genre tapped there is a genre, not an instrument", JSON.stringify(await picked()));

  console.log("\n5. JUST HERE TO LISTEN");
  await p.evaluate(() => { obDraft.genres = []; obDraft.instruments = []; setObGoals([]) });
  await stepAt("instruments");
  await p.waitForTimeout(200);
  await p.click("#ob-listen");
  await p.waitForTimeout(250);
  ok(await step() === "genres", "it moves straight on - no \"Do you play anything?\"", "at: " + await step());
  ok(!/Do you play anything/.test(await p.evaluate(() => $("#onb").textContent)), "that question is gone from the app");
  ok(await p.evaluate(() => $("#ob-body h1").textContent) === "What do you like to listen to?", "and a listener is asked what they listen to");
  ok(await p.evaluate(() => listensOnly(obGoals()) && !obDraft.instruments.length), "they are saved as a listener who plays nothing");
  await p.evaluate(() => obGo(obStep - 1));
  await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector('#ob-main [data-p="Guitar"]').click());
  ok(await p.evaluate(() => !listensOnly(obGoals())), "going back and picking an instrument makes them a player again");

  console.log("\n6. THE WORDS CAN BE SELECTED");
  const sel = await p.evaluate(() => ({ h1: getComputedStyle($("#ob-body h1")).userSelect || getComputedStyle($("#ob-body h1")).webkitUserSelect,
    pick: getComputedStyle(document.querySelector("#ob-body .pick")).userSelect }));
  ok(sel.h1 === "text", "headings and text on the sign-up screens can be selected", JSON.stringify(sel));
  ok(sel.pick === "none", "(the buttons still don't highlight when pressed)");

  ok(errs.length === 0, "nothing threw", errs.join(" | "));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
