/*  Discover > People, and the Connect button once you've asked.

    Stella, 2 Jan 2027: "Under Discover, when new people come on, it
    should show them on the People tab, and you should be able to
    connect with them. And ... if you've already sent a request,
    rather than the red button that says Connect with so-and-so, it
    should say Already Asked ... But instead, you can just click on it
    as many times as you want, and it still looks like it's the
    available feature."

    The server half (58_sent_requests.sql) is tested in
    sentrequests.pg.js. Nothing here reaches the real database. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const REPO = [path.join(__dirname, ".."), "/home/claude/jammy"].find(d => fs.existsSync(path.join(d, "join", "index.html"))) || "";
const SITE = REPO || path.join(__dirname, "..", "site");
const APP = fs.existsSync(path.join(SITE, "app", "index.html")) ? path.join(SITE, "app") : path.join(__dirname, "..", "www");
const PORT = 8173;
const SHOTS = process.env.SHOTS || "";
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); }
                          else { fail++; console.log("  ✗ " + w + (e ? "\n      " + String(e).slice(0, 500) : "")); } };

const src = fs.readFileSync(path.join(__dirname, "prelaunch.browser.js"), "utf8");
const FAKE = src.slice(src.indexOf("const FAKE = `") + 14, src.indexOf("`;\nconst TYPES"));
const PEOPLE = `
(function(){
  const ok=d=>Promise.resolve({data:d,error:null});
  const A=window.__api;
  const person=(id,name,handle,inst)=>({id,display_name:name,handle,city:"Bainbridge Island",instruments:inst,genres:["Jazz"],
    looking_for:"Join a band",bio:"hi",photo_path:null,miles:2.1,shared_genres:["Jazz"],they_need_me:[],is_remote:false,fit:70});
  window.__people={
    lauren:person("11111111-1111-1111-1111-111111111111","Lauren Blakemore","laurenblakemore",["Vocals"]),
    kalman:person("22222222-2222-2222-2222-222222222222","Kalman Levitin","kalmanlevitin",["Bass"]),
    nina:person("33333333-3333-3333-3333-333333333333","Nina Park","ninapark",["Drums"]),
    omar:person("44444444-4444-4444-4444-444444444444","Omar Reyes","omarreyes",["Guitar"])};
  const P=window.__people;
  window.__deck=[P.lauren,P.nina];           /* Discover's answer: people not asked yet */
  /* the pretend server's memory outlives a reload, as the real one does */
  window.__sentIds=JSON.parse(sessionStorage.getItem("__sent")||JSON.stringify([P.kalman.id]));  /* Kalman: asked on another phone, yesterday */
  const keep=()=>sessionStorage.setItem("__sent",JSON.stringify(window.__sentIds));
  window.__swipes=[]; window.__cancels=[]; window.__finds=0;
  A.discover.find=()=>{ window.__finds++; return ok(window.__deck.filter(p=>!window.__sentIds.includes(p.id))) };
  A.discover.swipe=(id,dir)=>{ window.__swipes.push(id+":"+dir);
    if(dir==="yes"&&!window.__sentIds.includes(id)){window.__sentIds.push(id);keep()}
    return ok([{matched:false}]) };
  A.discover.sent=()=>ok(Object.values(P).filter(p=>window.__sentIds.includes(p.id)));
  A.discover.cancelRequest=(id)=>{ window.__cancels.push(id); window.__sentIds=window.__sentIds.filter(x=>x!==id); keep(); return ok(true) };
  A.discover.connections=()=>ok([]);
})();`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml" };

(async () => {
  const srv = http.createServer((req, res) => {
    let u = decodeURIComponent(req.url.split("?")[0]);
    if (u === "/app/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE + PEOPLE); return; }
    if (u.endsWith("/")) u += "index.html";
    const f = u.startsWith("/app/") ? path.join(APP, u.slice(5)) : path.join(SITE, u);
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const p = await ctx.newPage();
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false,filters:{view:"deck"}}))}catch(e){}`);
  const shot = async (n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, n + ".png") }); };
  const ids = () => p.evaluate(() => window.__people);
  await p.goto(`http://localhost:${PORT}/app/`);
  await p.waitForTimeout(1500);
  const P = await ids();
  await p.evaluate(() => go("disc")); await p.waitForTimeout(800);

  console.log("\nTHE PEOPLE TAB");
  const cards = () => p.$$eval("#deck .dcard", cs => cs.map(c => c.dataset.id));
  let c = await cards();
  ok(c.includes(P.lauren.id) && c.includes(P.nina.id), "people you haven't asked are on it", JSON.stringify(c));
  ok(!c.includes(P.kalman.id), "someone you already asked (from another phone) isn't offered again");

  console.log("\nCONNECTING FROM A PROFILE");
  await p.evaluate((id) => openProfile(id), P.lauren.id); await p.waitForTimeout(300);
  ok(/Connect with Lauren/.test(await p.textContent("#pf-conn")), "Lauren's profile: Connect with Lauren");
  await shot("req-1-connect");
  await p.click("#pf-conn"); await p.waitForTimeout(600);
  ok((await p.evaluate(() => window.__swipes.length)) === 1, "tapping it sends the request");
  ok(!(await cards()).includes(P.lauren.id), "and her card leaves the deck, like a right swipe");
  await p.evaluate((id) => openProfile(id), P.lauren.id); await p.waitForTimeout(300);
  ok(!(await p.$("#pf-conn")), "opening her profile again: no Connect button");
  ok(/Request sent/.test(await p.textContent("#pf-state")), "it says Request sent instead", await p.textContent(".pfrow"));
  ok(await p.evaluate(() => !document.querySelector("#pf-state").classList.contains("btn") || document.querySelector("#pf-state").classList.contains("ghost")),
     "in the quiet outline style, not the red one");
  if (SHOTS) { await p.waitForTimeout(4000); await shot("req-2-sent"); }
  for (let i = 0; i < 4; i++) { await p.click("#pf-state").catch(() => {}); await p.waitForTimeout(150); await p.evaluate((id) => openProfile(id), P.lauren.id); await p.waitForTimeout(150); }
  ok((await p.evaluate(() => window.__swipes.length)) === 1, "tapping it again and again sends nothing more");
  await p.click("#pf-state"); await p.waitForTimeout(300);
  const menu = await p.textContent("#sheetbody");
  ok(/Request sent/.test(menu) && /can see it in Messages/.test(menu) && /Take back my request/.test(menu),
     "it opens a note on what happens next, with a way to take it back", menu.replace(/\s+/g, " ").slice(0, 200));
  await shot("req-3-menu");
  await p.click("#menu-cancel");

  console.log("\nON ANOTHER PHONE, OR AFTER A RELOAD");
  await p.evaluate((id) => openProfile(id), P.kalman.id); await p.waitForTimeout(300);
  ok(/Request sent/.test(await p.textContent(".pfrow")), "Kalman, asked yesterday on another phone, also reads Request sent");
  await p.reload(); await p.waitForTimeout(1500);
  await p.evaluate((id) => openProfile(id), P.lauren.id); await p.waitForTimeout(300);
  ok(/Request sent/.test(await p.textContent(".pfrow")), "after a reload, Lauren still reads Request sent");
  await p.evaluate(() => { localStorage.clear(); });
  await p.reload(); await p.waitForTimeout(1500);
  await p.evaluate(() => { S.onboarded = true; });
  await p.evaluate((id) => openProfile(id), P.lauren.id); await p.waitForTimeout(300);
  ok(/Request sent/.test(await p.textContent(".pfrow")), "even with this phone's memory wiped, the server remembers");
  await p.click("#menu-cancel").catch(() => {});
  await p.evaluate(() => $("#sheet").classList.remove("on"));

  console.log("\nTAKING IT BACK");
  await p.evaluate((id) => openProfile(id), P.kalman.id); await p.waitForTimeout(300);
  await p.click("#pf-state"); await p.waitForTimeout(300);
  await p.click("#sheetbody [data-row='0']"); await p.waitForTimeout(700);
  ok((await p.evaluate(() => window.__cancels)).includes(P.kalman.id), "Take back my request removes it on the server");
  await p.evaluate((id) => openProfile(id), P.kalman.id); await p.waitForTimeout(300);
  ok(/Connect with Kalman/.test(await p.textContent(".pfrow")), "and Kalman's button is Connect again");
  await p.evaluate(() => $("#sheet").classList.remove("on"));

  console.log("\nSOMEBODY NEW JOINS");
  await p.evaluate(() => go("disc")); await p.waitForTimeout(600);
  const before = await p.evaluate(() => window.__finds);
  await p.evaluate(() => { window.__deck.push(window.__people.omar); });
  await p.evaluate(() => { go("feed"); }); await p.waitForTimeout(300);
  await p.evaluate(() => { lastDeckLoad = Date.now() - 25000; go("disc"); }); await p.waitForTimeout(800);
  ok((await p.evaluate(() => window.__finds)) > before, "coming back to Discover asks the server who's new");
  ok((await cards()).includes(P.omar.id) || (await p.evaluate((id) => queue().some(a => a.id === id), P.omar.id)),
     "and Omar, who just joined, is there without reloading the app");
  await p.evaluate(() => { go("feed"); go("disc"); }); await p.waitForTimeout(500);
  const n = await p.evaluate(() => window.__finds);
  await p.evaluate(() => { go("feed"); go("disc"); }); await p.waitForTimeout(500);
  ok((await p.evaluate(() => window.__finds)) === n, "but flicking between tabs doesn't hammer the server");

  console.log("\nWHEN YOU'VE SEEN EVERYONE");
  for (let i = 0; i < 6; i++) { const q = await p.evaluate(() => queue().map(a => a.id)); if (!q.length) break; await p.evaluate(() => swipe(queue()[0], "yes")); await p.waitForTimeout(700); }
  await p.evaluate(() => refreshDiscover()); await p.waitForTimeout(400);
  const empty = await p.textContent("#deck");
  ok(/Waiting to hear back from/.test(empty) && /Lauren Blakemore/.test(empty) && /Request sent/.test(empty),
     "the empty People screen lists who you're waiting on, marked Request sent", empty.replace(/\s+/g, " ").slice(0, 300));
  await shot("req-4-waiting");
  const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  ok(w[0] <= w[1], "nothing spills off the side", JSON.stringify(w));

  ok(errors.length === 0, "no errors anywhere", errors.join(" | "));
  await browser.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
