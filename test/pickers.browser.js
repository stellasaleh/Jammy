/*  Every dropdown, date and time looks and works the same (Stella,
    29 Dec: "the dropdown menus for scheduling practices or gigs look
    junky for choosing the time ... make all the dropdowns across the
    site look attractive and cohesive").

    And Edit profile uses the same instrument picker as sign-up. */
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
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => e ? (r.writeHead(404), r.end())
      : (r.writeHead(200, { "Content-Type": u.endsWith(".js") ? "text/javascript" : "text/html" }), r.end(d)));
  });
  await new Promise(r => srv.listen(8271, r));
  const b = await chromium.launch();

  for (const [w, h, label] of [[1280, 860, "COMPUTER"], [390, 844, "PHONE"]]) {
    const c = await b.newContext({ viewport: { width: w, height: h } });
    if (PRIME) await c.addInitScript(PRIME);
    const p = await c.newPage();
    const errs = []; p.on("pageerror", e => errs.push(e.message));
    await p.goto("http://localhost:8271/index.html");
    await p.waitForTimeout(1200);

    console.log(`\n${label}: ADDING A PRACTICE OR GIG TO A BAND`);
    await p.evaluate(() => openAddEvent((S.bands || [])[0] ? S.bands[0].id : "band1"));
    await p.waitForTimeout(400);
    const kinds = await p.evaluate(() => ["#ne-type", "#ne-date", "#ne-time"].map(s => {
      const n = document.querySelector(s), bt = document.querySelector(s + "-jp");
      return { hidden: !!n && n.classList.contains("jpnative"), btn: !!bt, text: bt && bt.textContent.trim() } }));
    ok(kinds.every(k => k.hidden && k.btn), "the type, date and time are all Jammy's own controls", JSON.stringify(kinds));
    ok(/Practice/.test(kinds[0].text) && /\d{4}/.test(kinds[1].text) && /(AM|PM)/.test(kinds[2].text),
       "reading in plain words: Practice, a full date, 7:00 PM", kinds.map(k => k.text).join(" | "));
    ok(await p.evaluate(() => getComputedStyle(document.querySelector("#ne-time-jp")).height === getComputedStyle(document.querySelector("#ne-place")).height
       || Math.abs(document.querySelector("#ne-time-jp").offsetHeight - document.querySelector("#ne-place").offsetHeight) <= 2),
       "and they line up with the other fields");

    /* the time */
    await p.click("#ne-time-jp");
    await p.waitForTimeout(200);
    const sheet = await p.evaluate(() => !!document.querySelector(".jppop.sheet"));
    ok(label === "PHONE" ? sheet : !sheet, label === "PHONE" ? "on a phone it comes up from the bottom" : "on a computer it opens beside the field");
    const count = await p.evaluate(() => document.querySelectorAll(".jppop .jpopt").length);
    ok(count >= 96, "times every quarter hour", count + " times");
    await p.click('.jppop .jpopt[data-t="20:30"]');
    await p.waitForTimeout(150);
    ok(await p.evaluate(() => $("#ne-time").value === "20:30" && /8:30 PM/.test($("#ne-time-jp").textContent) && !document.querySelector(".jppop")),
       "picking 8:30 PM sets it and closes");
    await p.click("#ne-time-jp");
    await p.fill(".jppop .jptype input", "7:45 pm");
    await p.keyboard.press("Enter");
    await p.waitForTimeout(150);
    ok(await p.evaluate(() => $("#ne-time").value === "19:45"), "or type any time, like 7:45 pm",
       await p.evaluate(() => $("#ne-time").value));

    /* the date */
    await p.click("#ne-date-jp");
    await p.waitForTimeout(200);
    ok(await p.evaluate(() => document.querySelectorAll(".jppop .jpday").length >= 28), "the date opens a calendar");
    ok(await p.evaluate(() => { const t = new Date(); t.setDate(t.getDate() - 1);
      const iso = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
      const d = document.querySelector(`.jppop .jpday[data-d="${iso}"]`); return !d || d.disabled }),
       "days already past can't be picked");
    await p.click('.jppop [data-nav="1"]');
    const nextIso = await p.evaluate(() => document.querySelectorAll(".jppop .jpday")[14].dataset.d);
    await p.click(`.jppop .jpday[data-d="${nextIso}"]`);
    await p.waitForTimeout(150);
    ok(await p.evaluate(iso => $("#ne-date").value === iso, nextIso), "next month, the 15th: set", nextIso);

    /* the dropdown, and its change event still running the form's own code */
    await p.click("#ne-type-jp");
    await p.waitForTimeout(150);
    ok(await p.evaluate(() => [...document.querySelectorAll(".jppop .jpopt")].map(x => x.textContent.trim()).join(",")) === "Practice,Gig,Video call",
       "What is it lists its choices");
    await p.click('.jppop .jpopt:nth-child(2)');
    await p.waitForTimeout(150);
    ok(await p.evaluate(() => $("#ne-type").value === "gig" && $("#ne-pub").style.display !== "none"),
       "choosing Gig changes the form the way it always did (Public appears)");
    await p.click("#ne-type-jp");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(100);
    ok(await p.evaluate(() => !document.querySelector(".jppop") && $("#ne-type").value === "gig"), "Esc closes without changing anything");

    console.log(`\n${label}: ANNOUNCING A GIG`);
    await p.evaluate(() => { $("#sheet").classList.remove("on"); composerForm("show", null) });
    await p.waitForTimeout(400);
    ok(await p.evaluate(() => /Choose a date/.test($("#cf-when-jp").textContent) && /Choose a time/.test($("#cf-time-jp").textContent)),
       "an empty date and time say so");
    await p.click("#cf-time-jp");
    await p.waitForTimeout(200);
    const scrolled = await p.evaluate(() => { const l = document.querySelector(".jppop .jplist"), o = document.querySelector('.jppop .jpopt[data-t="19:00"]');
      return o.offsetTop >= l.scrollTop && o.offsetTop <= l.scrollTop + l.clientHeight });
    ok(scrolled, "with nothing chosen, the times open at the evening, not midnight");
    await p.keyboard.press("Escape");

    if (label === "PHONE") {
      console.log("\nDATE OF BIRTH AT SIGN-UP");
      await p.evaluate(() => { obGo(STEPS.findIndex(s => s.id === "age")); $("#onb").classList.add("on") });
      await p.waitForTimeout(300);
      await p.click("#ob-dob-jp");
      await p.waitForTimeout(200);
      ok(await p.evaluate(() => !!document.querySelector(".jppop .jpyears")), "a birthday starts by picking the year, not paging back month by month");
      ok(await p.evaluate(() => { const ys = document.querySelector(".jppop .jpyears"), y = document.querySelector(".jppop .jpyear.on");
        return y && y.offsetTop - ys.offsetTop >= ys.scrollTop && y.offsetTop - ys.offsetTop <= ys.scrollTop + ys.clientHeight }),
         "opened at a likely year, not at this year");
      await p.click('.jppop .jpyear[data-y="1999"]');
      await p.click('.jppop .jpmonth[data-m="3"]');
      await p.click('.jppop .jpday[data-d="1999-04-02"]');
      await p.waitForTimeout(150);
      ok(await p.evaluate(() => $("#ob-dob").value === "1999-04-02" && !$("#ob-next").disabled),
         "1999 → April → 2nd, and Continue lights up");
      await p.evaluate(() => $("#onb").classList.remove("on"));

      console.log("\nEDIT PROFILE: THE SAME INSTRUMENT PICKER");
      await p.evaluate(() => openEdit());
      await p.waitForTimeout(300);
      ok(await p.evaluate(() => !!$("#ed-main") && !!$("#ed-more") && !$("#ed-role")), "What you play is the picker, not a text box");
      await p.click("#ed-more");
      await p.click('#ed-morepanel [data-p="Tuba"]');
      ok(await p.evaluate(() => !!document.querySelector('#ed-main [data-p="Tuba"].on')), "Tuba from More joins the picked list");
    }
    ok(errs.length === 0, "nothing threw", errs.join(" | "));
    await c.close();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
