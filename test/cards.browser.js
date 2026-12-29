/*  JAM CARDS, walked the way a thumb walks them.

    Stella: "When someone puts up a story it is the little jam share
    card thing... I only want the jam card." Then: "instead of
    clicking play to listen to it it should instead just
    automatically play in the background as a story."

    So this file checks, in a real browser, signed in, with a fake
    server underneath:
      - the rail holds jam cards and nothing else, yours first
      - tapping a circle opens the card and its recording PLAYS -
        no play button - and the waveform fills as it goes
      - tap right for the next card, left for the one before, hold
        to pause, Escape to leave, and the ring goes quiet once seen
      - sharing hands over a real PNG
      - making a card: photo, colour, recording, song, people -
        and what reaches the server is what was typed
      - deleting asks first
      - the signed-out demo has cards too, running on a timer

    Media is made here, not checked in: a photo (PNG) and a recording
    (WAV) built byte by byte, so the test needs nothing from outside.
    MEDIA_DIR=/some/folder serves real photos instead, for looking.
    SHOTS=/some/folder saves screenshots of every screen. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), zlib = require("zlib");
const ROOT = path.join(__dirname, "..", "www");
const SHOTS = process.env.SHOTS || "";
const MEDIA = process.env.MEDIA_DIR || "";
if (SHOTS) try { fs.mkdirSync(SHOTS, { recursive: true }) } catch (e) {}
const src = fs.readFileSync(path.join(__dirname, "fixtures.js"), "utf8");
const FAKE = src.match(/const FAKE_API = `([\s\S]*?)\n`;/)[1];
const PRIME = src.match(/const PRIME = `([\s\S]*?)`;/)[1];
let pass = 0, fail = 0;
const LIVE_CHECK = (d) => d.live;
const ok = (c, msg, why) => { if (c) { pass++; console.log("  \u2713 " + msg) } else { fail++; console.log("  \u2717 " + msg); if (why) console.log("      " + why) } };

/* ---- a photo: a warm, dim room with soft lights, as a PNG ---- */
function makePNG(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  const lights = [[.25,.3,.18],[.7,.22,.22],[.55,.55,.12],[.15,.7,.2],[.85,.65,.16]];
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      let r = 40 + 90 * (y / h), g = 26 + 40 * (y / h), b = 30 + 20 * (x / w);
      for (const [lx, ly, lr] of lights) {
        const d = Math.hypot(x / w - lx, (y / h - ly) * h / w) / lr;
        if (d < 1) { const k = (1 - d * d) * 0.8; r += 215 * k; g += 160 * k; b += 90 * k; }
      }
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = Math.min(255, r); raw[o + 1] = Math.min(255, g); raw[o + 2] = Math.min(255, b);
    }
  }
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
/* ---- a recording: 12 seconds that get louder, as a WAV ---- */
function makeWAV(sec) {
  const sr = 8000, n = sr * sec, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr, env = 0.1 + 0.85 * (t / sec) * (0.6 + 0.4 * Math.sin(t * 1.7));
    const v = env * (0.6 * Math.sin(2 * Math.PI * 233 * t) + 0.3 * Math.sin(2 * Math.PI * 58 * t));
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 30000), 44 + i * 2);
  }
  return b;
}
const PHOTO = makePNG(600, 800), WAV = makeWAV(12);
const TMP = require("os").tmpdir();
fs.writeFileSync(path.join(TMP, "jammy-photo.png"), PHOTO);
fs.writeFileSync(path.join(TMP, "jammy-jam.wav"), WAV);

function media(name) {
  if (MEDIA) {
    const f = path.join(MEDIA, path.basename(name));
    if (fs.existsSync(f)) return [fs.readFileSync(f), /\.wav$/.test(f) ? "audio/wav" : /\.png$/.test(f) ? "image/png" : "image/jpeg"];
  }
  if (/\.(wav|m4a)$/.test(name)) return [WAV, "audio/wav"];
  return [PHOTO, "image/png"];
}

(async () => {
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split("?")[0]);
    if (u === "/api.js") { r.writeHead(200, { "Content-Type": "text/javascript" }); r.end(FAKE); return; }
    if (u.startsWith("/_m/")) {
      /*  Served the way storage serves it, with its size. "missing"
          is a recording that is no longer there. */
      if (/missing/.test(u)) { r.writeHead(404); r.end(); return; }
      const [d, t] = media(u);
      r.writeHead(200, { "Content-Type": t, "Access-Control-Allow-Origin": "*", "Content-Length": d.length });
      r.end(d); return;
    }
    const f = path.join(ROOT, u === "/" ? "index.html" : u);
    fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end()) : (r.writeHead(200, { "Content-Type": f.endsWith(".js") ? "text/javascript" : "text/html" }), r.end(d)));
  });
  await new Promise(r => srv.listen(8231, r));
  const b = await chromium.launch({ args: ["--autoplay-policy=user-gesture-required"] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
  await ctx.addInitScript(PRIME);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + ".png") }); };

  await p.goto("http://localhost:8231/index.html");
  await p.waitForTimeout(1400);
  await p.evaluate(() => { S.onboarded = true; S.me.name = "Stella Saleh"; save();
    const o = document.querySelector("#onb"); if (o) o.classList.remove("on"); renderAll(); });

  /* two people with cards, one with two */
  const now = Date.now();
  await p.evaluate((now) => {
    const at = h => new Date(now - h * 3600e3).toISOString();
    const people = ["Marcus Hale|bass", "Ani Okafor|drums", "Stella Saleh|trumpet"];
    const card = (id, author, name, handle, title, h, extra) => Object.assign({
      id, author, display_name: name, handle, photo_path: null, card_photo: "u/" + id + "/room.jpg",
      tint: "berry", wave: null, audio_path: "u/" + id + "/jam.wav", audio_mime: "audio/wav", title,
      song_key: "B\u266d minor", bpm: 92, length_s: 8040, people, place: "Allston, Boston",
      played_on: "2026-12-23", visibility: "public", created_at: at(h) }, extra || {});
    window.__cards = [
      card("c1", "p1", "Mina Okafor", "minabass", "Autumn Leaves", 5),
      card("c2", "p1", "Mina Okafor", "minabass", "So What", 2, { tint: "orange", song_key: "D dorian", audio_path: null }),
      card("c3", "p2", "Jonah Reyes", "jonah", "Garage set, take three", 3,
           { tint: "orange" }),
      /* its recording is gone from storage */
      card("c5", "p2", "Jonah Reyes", "jonah", "Lost take", 2.5, { audio_path: "u/c5/missing.m4a" }),
      /* a week and a half old: should not be in the rail */
      card("c4", "p3", "Old Timer", "old", "Ancient history", 260),
    ];
    JammyAPI.cards.recent = async () => ({ data: window.__cards.slice(), error: null });
    S.seenCards = {}; save();
    go("feed"); return loadCards();
  }, now);
  await p.waitForTimeout(500);

  console.log("\n1. THE RAIL IS JAM CARDS");
  const rail = await p.evaluate(() => {
    const r = document.querySelector("#stories");
    const items = [...r.querySelectorAll(".story")];
    return { hidden: r.hidden, n: items.length, first: items[0] && items[0].textContent.trim(),
             mineFirst: items[0] && items[0].classList.contains("me"),
             names: items.map(x => x.textContent.trim()), seen: items.map(x => x.classList.contains("seen")),
             free: /free/i.test(r.textContent) };
  });
  ok(!rail.hidden && rail.mineFirst && /your card/i.test(rail.first), "yours is first, and it says Your card", JSON.stringify(rail));
  ok(rail.n === 3, "one circle per person with a recent card (2 people + you), not one per card", "names: " + rail.names.join(" / "));
  ok(!rail.names.some(n => /Old/.test(n)), "a card older than a week has left the rail");
  ok(!rail.free, "the free-to-jam circles are gone from it", "rail reads: " + rail.names.join(" / "));
  ok(rail.seen.every(s => !s), "nothing is marked seen yet");
  await shot("01-rail");

  console.log("\n2. TAPPING A CIRCLE PLAYS THE CARD");
  await p.click("#stories .story:nth-child(2)");
  await p.waitForTimeout(1600);
  const open = await p.evaluate(() => {
    const v = document.querySelector("#cardview"), a = CV.audio;
    const cv = v && v.querySelector("canvas.cv-card");
    return { on: v && v.classList.contains("on"), canvas: !!cv, w: cv && cv.width, h: cv && cv.height,
             wave: !!v.querySelector("canvas.cv-wave"), name: v.querySelector("#cv-name").textContent,
             src: a && a.getAttribute("src"), playing: !!(a && !a.paused), t: a ? a.currentTime : 0,
             playBtn: !!v.querySelector("[aria-label*='Play' i]"), bars: v.querySelectorAll("#cv-bars i").length,
             title: CV.groups[CV.gi][CV.ci].title };
  });
  ok(open.on && open.canvas && open.w === 1080 && open.h === 1920, "the card opens full screen, drawn at story size",
     JSON.stringify(open));
  ok(/Mina/.test(open.name), "with whose card it is");
  ok(open.bars === 2, "and one progress bar per card of theirs", "bars: " + open.bars);
  ok(open.title === "Autumn Leaves", "starting with their oldest card, the way a story does", open.title);
  ok(/jam\.wav$/.test(open.src || "") && open.playing && open.t > 0.2,
     "and its recording is PLAYING, without anybody pressing play", `src=${open.src} playing=${open.playing} t=${open.t}`);
  ok(!open.playBtn, "there is no play button on it");
  /* give it a couple of seconds of sound, whatever the recording's length */
  await p.waitForFunction(() => CV.audio && CV.audio.currentTime >= 2, null, { timeout: 6000 }).catch(() => {});
  const lit = await p.evaluate(() => {
    const c = document.querySelector("canvas.cv-wave"), x = c.getContext("2d");
    const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    const bar = document.querySelectorAll("#cv-bars b")[0];
    return { n, bar: parseFloat(bar.style.width) || 0, ready: CV.ready, timed: CV.timed,
             dur: CV.audio.duration, t: CV.audio.currentTime, wave: (CV.overlay && CV.overlay.canvas.width) };
  });
  ok(lit.n > 20 && lit.bar > 0.5, "the waveform lights up and the bar fills as it plays", JSON.stringify(lit) + " errors: " + errors.join(" | "));
  await shot("02-story");

  /* hold to pause */
  const box = await p.$eval("#cv-stage", e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } });
  await p.mouse.move(box.x + box.w * 0.6, box.y + box.h * 0.5);
  await p.mouse.down(); await p.waitForTimeout(500);
  const held = await p.evaluate(() => ({ paused: CV.audio.paused, flag: CV.paused }));
  await p.mouse.up(); await p.waitForTimeout(300);
  const resumed = await p.evaluate(() => ({ paused: CV.audio.paused, card: CV.groups[CV.gi][CV.ci].title }));
  ok(held.paused && held.flag, "holding a finger on it pauses the sound", JSON.stringify(held));
  ok(!resumed.paused && resumed.card === "Autumn Leaves", "letting go carries on, on the same card", JSON.stringify(resumed));

  /* tap right: next card, which has no recording, runs on a timer */
  await p.mouse.click(box.x + box.w * 0.8, box.y + box.h * 0.5);
  await p.waitForTimeout(1200);
  const second = await p.evaluate(() => ({ title: CV.groups[CV.gi][CV.ci].title, timed: CV.timed,
    paused: CV.audio.paused, bar: parseFloat(document.querySelectorAll("#cv-bars b")[1].style.width) || 0,
    first: parseFloat(document.querySelectorAll("#cv-bars b")[0].style.width) || 0 }));
  ok(second.title === "So What", "tapping the right side moves to their next card", JSON.stringify(second));
  ok(second.timed && second.paused && second.bar > 5, "a card with no recording runs on a timer, silently");
  ok(second.first === 100, "and the bar for the one before shows it as done");
  await shot("03-story-orange-nosound");

  /* tap left: back */
  await p.mouse.click(box.x + box.w * 0.1, box.y + box.h * 0.5);
  await p.waitForTimeout(900);
  const back = await p.evaluate(() => ({ title: CV.groups[CV.gi][CV.ci].title, playing: !CV.audio.paused }));
  ok(back.title === "Autumn Leaves" && back.playing, "the left side goes back, and its sound plays again", JSON.stringify(back));

  /* keyboard: right twice crosses to the next person */
  await p.keyboard.press("ArrowRight"); await p.waitForTimeout(300);
  await p.keyboard.press("ArrowRight"); await p.waitForTimeout(1200);
  const nextPerson = await p.evaluate(() => ({ title: CV.groups[CV.gi][CV.ci].title, name: document.querySelector("#cv-name").textContent }));
  ok(/Jonah/.test(nextPerson.name), "after somebody's last card comes the next person's", JSON.stringify(nextPerson));
  await p.keyboard.press("ArrowRight"); await p.waitForTimeout(1500);
  const lost = await p.evaluate(() => ({ title: CV.groups[CV.gi][CV.ci].title, timed: CV.timed,
    hint: !document.querySelector("#cv-hint").hidden,
    bar: parseFloat(document.querySelectorAll("#cv-bars b")[CV.ci].style.width) || 0 }));
  ok(lost.title === "Lost take" && lost.timed && !lost.hint && lost.bar > 3,
     "a card whose recording cannot be found runs silently - it does not ask for a tap that cannot help", JSON.stringify(lost));

  /* mute */
  await p.click("#cv-mute"); await p.waitForTimeout(200);
  const muted = await p.evaluate(() => ({ m: CV.audio.muted, saved: S.cardMuted, label: document.querySelector("#cv-mute").getAttribute("aria-label") }));
  ok(muted.m && muted.saved && /sound on/i.test(muted.label), "the speaker button mutes, and says how to undo it", JSON.stringify(muted));
  await p.click("#cv-mute"); await p.waitForTimeout(100);

  console.log("\n3. SHARING HANDS OVER A PICTURE");
  /* back to a card with sound, so pausing has something to pause */
  await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(1200);
  await p.click("#cv-share");
  await p.waitForTimeout(2200);
  const sh = await p.evaluate(() => {
    const o = document.querySelector("#cardshare");
    const img = o && o.querySelector(".cs-prev img");
    return { on: o && o.classList.contains("on"), img: !!img, w: img && img.naturalWidth, h: img && img.naturalHeight,
             paused: CV.paused && CV.audio.paused, cvPaused: CV.paused, audioPaused: CV.audio.paused,
             title: CV.groups[CV.gi][CV.ci].title, timed: CV.timed, buttons: [...o.querySelectorAll("button")].map(b => b.textContent.trim()) };
  });
  ok(sh.on && sh.img && sh.w === 1080 && sh.h === 1920, "the share sheet shows the card as a full-size picture", JSON.stringify(sh));
  ok(sh.paused, "and the story waits while it is open", JSON.stringify(sh));
  ok(sh.buttons.some(t => /download|share/i.test(t)), "with a way to get it out of Jammy", sh.buttons.join(" / "));
  await shot("04-share");
  const dlBtn = await p.$("#cs-dl");
  if (dlBtn) {
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 4000 }).catch(() => null), dlBtn.click()]);
    ok(dl && /^Jammy - .+\.png$/.test(dl.suggestedFilename()), "Download saves a PNG named after the song",
       dl ? dl.suggestedFilename() : "no download started");
    if (dl) { const f = await dl.path(); const head = fs.readFileSync(f).slice(0, 8);
      ok(head[0] === 0x89 && head.toString("latin1", 1, 4) === "PNG", "and it really is a PNG"); }
  } else {
    ok(await p.$("#cs-share") !== null, "this browser shares through the phone's own menu instead");
  }
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  const after = await p.evaluate(() => ({ panel: document.querySelector("#cardshare").classList.contains("on"),
    story: CV.on, playing: !CV.paused && !CV.audio.paused, title: CV.groups[CV.gi][CV.ci].title }));
  ok(!after.panel && after.story && after.playing, "closing the sheet goes back to the story, still playing", JSON.stringify(after));

  await p.keyboard.press("Escape"); await p.waitForTimeout(400);
  const closed = await p.evaluate(() => ({ on: document.querySelector("#cardview").classList.contains("on"),
    playing: CV.audio && !CV.audio.paused,
    seen: [...document.querySelectorAll("#stories .story")].map(x => x.classList.contains("seen")) }));
  ok(!closed.on && !closed.playing, "Escape closes it, and the sound stops", JSON.stringify(closed));
  ok(closed.seen[1] === true || closed.seen[2] === true, "and a person whose cards you watched goes quiet in the rail", JSON.stringify(closed.seen));

  console.log("\n4. MAKING A CARD");
  await p.evaluate(() => window.__calls.length = 0);
  await p.click("#stories .story.me");
  await p.waitForTimeout(800);
  const mk = await p.evaluate(() => {
    const o = document.querySelector("#cardmake");
    return { on: o && o.classList.contains("on"), prev: !!o.querySelector("#cm-prev canvas"),
             me: o.querySelector(".cm-person .cm-pn").value, inst: o.querySelector(".cm-person .cm-pi").value,
             colours: [...o.querySelectorAll(".cm-sw")].map(b => b.textContent.trim()),
             post: o.querySelector("#cm-post").textContent.trim() };
  });
  ok(mk.on && mk.prev, "tapping Your card with none up opens the card maker, with a live preview", JSON.stringify(mk));
  ok(mk.me === "Stella Saleh", "you are already on it as a player", mk.me + " / " + mk.inst);
  ok(mk.colours.join() === "Berry,Orange", "and there are exactly two colours: berry and orange", mk.colours.join());
  await shot("05-maker-empty");

  await p.setInputFiles("#cm-photo", path.join(TMP, "jammy-photo.png"));

  console.log("\n4b. MOVE & ZOOM, THE WAY INSTAGRAM DOES IT");
  /*  Stella: "make crop and resize an option on stories like in
      instagram." Choosing a photo opens Move & zoom straight away:
      one finger moves it, two pinch it, the wheel and the slider and
      the keyboard zoom too, and the words stay put on top. */
  await p.waitForSelector("#cardframe", { timeout: 6000 }).catch(() => {});
  await p.waitForFunction(() => document.querySelector("#cf-real canvas") &&
    !document.querySelector("#cf-stage").classList.contains("live"), null, { timeout: 8000 }).catch(() => {});
  const fr0 = await p.evaluate(() => ({ open: !!document.querySelector("#cardframe"), f: Object.assign({}, CF.f),
    real: !!document.querySelector("#cf-real canvas"), over: !!document.querySelector("#cf-over canvas") }));
  ok(fr0.open, "choosing a photo opens Move & zoom straight away", JSON.stringify(fr0));
  ok(fr0.real && fr0.over, "showing the real card - colour, words, waveform - over the photo");
  await shot("05b-move-zoom");
  const sb = await p.$eval("#cf-stage", e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } });
  const covers = () => p.evaluate(() => { const r = cardPhotoRect(CF.img, CF.f);
    return r.x <= 0.5 && r.y <= 0.5 && r.x + r.w >= CARD_W - 0.5 && r.y + r.h >= CARD_H - 0.5 });

  await p.mouse.move(sb.x + sb.w / 2, sb.y + sb.h * 0.3);
  await p.mouse.wheel(0, -500); await p.waitForTimeout(250);
  const z1 = await p.evaluate(() => ({ z: CF.f.z, x: CF.f.x, y: CF.f.y, slider: +document.querySelector("#cf-z").value }));
  ok(z1.z > fr0.f.z * 1.4 && Math.abs(z1.slider - Math.round(z1.z * 100)) <= 1,
     "scrolling zooms in, and the zoom slider follows", JSON.stringify(z1));

  await p.mouse.move(sb.x + sb.w / 2, sb.y + sb.h / 2); await p.mouse.down();
  await p.mouse.move(sb.x + sb.w / 2 + 40, sb.y + sb.h / 2 + 30, { steps: 5 });
  const during = await p.evaluate(() => document.querySelector("#cf-stage").classList.contains("live"));
  await p.mouse.up(); await p.waitForTimeout(100);
  const moved = await p.evaluate(() => Object.assign({}, CF.f));
  ok(during, "while it is being moved, the quick layers keep up with the finger");
  ok(moved.x > z1.x && moved.y > z1.y, "dragging moves the photo with the finger", JSON.stringify({ before: z1, after: moved }));

  await p.mouse.move(sb.x + sb.w / 2, sb.y + sb.h / 2); await p.mouse.down();
  await p.mouse.move(sb.x + sb.w / 2 + 2000, sb.y + sb.h / 2 + 2000, { steps: 8 });
  await p.mouse.up();
  ok(await covers(), "and however far it is dragged, it never leaves a gap at an edge");

  /* two fingers: pinch apart to zoom in */
  const pinched = await p.evaluate(async () => {
    const st = document.querySelector("#cf-stage"), r = st.getBoundingClientRect();
    const fire = (type, id, x, y) => st.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: r.left + x, clientY: r.top + y,
      bubbles: true, cancelable: true, pointerType: "touch", isPrimary: id === 1 }));
    const z0 = CF.f.z, cx = r.width / 2, cy = r.height / 2;
    fire("pointerdown", 1, cx - 20, cy); fire("pointerdown", 2, cx + 20, cy);
    for (let i = 1; i <= 6; i++) { fire("pointermove", 1, cx - 20 - i * 8, cy); fire("pointermove", 2, cx + 20 + i * 8, cy) }
    fire("pointerup", 1, cx - 68, cy); fire("pointerup", 2, cx + 68, cy);
    return { z0, z1: CF.f.z };
  });
  ok(pinched.z1 > pinched.z0 * 1.3, "two fingers pinched apart zoom in", JSON.stringify(pinched));

  await p.$eval("#cf-z", e => { e.value = "100"; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")) });
  const out = await p.evaluate(() => CF.f.z);
  ok(out === 1 && await covers(), "and all the way out, the photo still covers the whole card", "z=" + out);

  await p.focus("#cf-stage");
  const k0 = await p.evaluate(() => Object.assign({}, CF.f));
  await p.keyboard.press("+"); await p.keyboard.press("+"); await p.keyboard.press("ArrowLeft");
  const k1 = await p.evaluate(() => Object.assign({}, CF.f));
  ok(k1.z > k0.z, "+ zooms in from the keyboard", JSON.stringify({ k0, k1 }));

  await p.click("#cf-reset"); await p.waitForTimeout(100);
  const rs = await p.evaluate(() => Object.assign({}, CF.f));
  ok(Math.abs(rs.z - fr0.f.z) < 0.01 && Math.abs(rs.y - fr0.f.y) < 0.01, "Reset puts it back where it started", JSON.stringify(rs));

  /* frame it on purpose, then Done */
  await p.mouse.move(sb.x + sb.w / 2, sb.y + sb.h * 0.3); await p.mouse.wheel(0, -350);
  await p.mouse.move(sb.x + sb.w / 2, sb.y + sb.h / 2); await p.mouse.down();
  await p.mouse.move(sb.x + sb.w / 2 - 30, sb.y + sb.h / 2 + 20, { steps: 4 }); await p.mouse.up();
  await p.waitForTimeout(500);
  await shot("05c-move-zoom-framed");
  const chosen = await p.evaluate(() => Object.assign({}, CF.f));
  await p.click("#cf-done"); await p.waitForTimeout(700);
  const kept = await p.evaluate(() => ({ open: !!document.querySelector("#cardframe"), frame: CM.frame,
    button: !!document.querySelector("#cm-frame-b") && getComputedStyle(document.querySelector("#cm-frame-b")).display !== "none" }));
  ok(!kept.open && kept.frame && Math.abs(kept.frame.z - chosen.z) < 1e-6 && Math.abs(kept.frame.x - chosen.x) < 1e-6,
     "Done keeps exactly that framing for the card", JSON.stringify(kept));
  ok(kept.button, "and Move & zoom stays on the preview, to change it again");
  await p.click("#cm-frame-b"); await p.waitForSelector("#cardframe", { timeout: 4000 }).catch(() => {});
  const again = await p.evaluate(() => Object.assign({}, CF.f));
  ok(Math.abs(again.z - chosen.z) < 1e-6, "which reopens where it was left", JSON.stringify(again));
  await p.mouse.move(sb.x + sb.w / 2, sb.y + sb.h * 0.3); await p.mouse.wheel(0, 600); await p.waitForTimeout(150);
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  const esc = await p.evaluate(() => ({ open: !!document.querySelector("#cardframe"), z: CM.frame && CM.frame.z }));
  ok(!esc.open && Math.abs(esc.z - chosen.z) < 1e-6, "Escape backs out without changing it", JSON.stringify(esc));

  await p.click(".cm-sw[data-c='orange']");
  await p.setInputFiles("#cm-audio", path.join(TMP, "jammy-jam.wav"));
  /*  Choosing a recording for a card always opens Choose the part
      (test/trim.browser.js covers that screen). This one is twelve
      seconds, so all of it is used. */
  await p.waitForSelector("#trimmer", { timeout: 8000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector("#trimmer")), "picking the recording opens Choose the part");
  await p.click("#tr-use");
  await p.waitForFunction(() => !!CM.audio, null, { timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(600);
  await p.fill("#cm-title", "Blue in Green");
  await p.fill("#cm-key", "D dorian");
  await p.fill("#cm-bpm", "60");
  await p.click("#cm-addp");
  const rows = await p.$$(".cm-person");
  await rows[1].$eval(".cm-pn", (e) => { e.value = "Marcus Hale"; e.dispatchEvent(new Event("input")) });
  await rows[1].$eval(".cm-pi", (e) => { e.value = "upright bass"; e.dispatchEvent(new Event("input")) });
  await p.fill("#cm-place", "Cambridge");
  await p.waitForTimeout(900);
  const filled = await p.evaluate(() => ({ rec: document.querySelector("#cm-rec").textContent,
    nophoto: document.querySelector("#cm-prev").classList.contains("nophoto"),
    lenPh: document.querySelector("#cm-len").placeholder, wave: CM.wave && CM.wave.length }));
  ok(!filled.nophoto, "the photo lands on the preview");
  ok(/0:12/.test(filled.rec) && filled.wave === 72, "the recording is read: its length, and its waveform worked out on the phone",
     JSON.stringify(filled));
  ok(filled.lenPh === "0:12", "and the length box offers the recording's length", filled.lenPh);
  await shot("06-maker-filled");
  await p.evaluate(() => document.querySelector(".cm-scroll").scrollTop = 9999);
  await shot("07-maker-bottom");

  /*  Watch what is uploaded: the photo should arrive already framed,
      story-sized, so every phone draws it exactly as it was placed. */
  await p.evaluate(() => {
    window.__frameUsed = { img: CM.photoImg, frame: Object.assign({}, CM.frame) };
    const orig = JammyAPI.cards.create;
    JammyAPI.cards.create = async (photo, audio, meta) => {
      try { const bm = await createImageBitmap(photo); window.__posted = { w: bm.width, h: bm.height, type: photo.type }; window.__postedBlob = photo }
      catch (e) { window.__posted = { err: e.message } }
      return orig(photo, audio, meta);
    };
  });
  await p.click("#cm-post");
  await p.waitForTimeout(2600);
  const posted = await p.evaluate(() => {
    const c = window.__calls.find(x => x.startsWith("cards.create:"));
    return { call: c ? JSON.parse(c.slice(13)) : null, maker: document.querySelector("#cardmake").classList.contains("on"),
             share: document.querySelector("#cardshare").classList.contains("on"),
             shareTitle: (document.querySelector("#cardshare .cs-h") || {}).textContent,
             mine: document.querySelector("#stories .story.me").classList.contains("on") };
  });
  const m = posted.call || {};
  ok(!!posted.call, "Post sends the card to the server", JSON.stringify(posted));
  ok(m.title === "Blue in Green" && m.key === "D dorian" && m.bpm === 60 && m.tint === "orange" && m.place === "Cambridge",
     "with what was typed, and the colour that was picked", JSON.stringify(m));
  ok(Array.isArray(m.people) && m.people[0] === "Stella Saleh|Trumpet" && m.people[1] === "Marcus Hale|upright bass",
     "and the people, each with what they played", JSON.stringify(m.people));
  ok(m.lengthS === 12 && Array.isArray(m.wave) && m.wave.length === 72, "and the length and the waveform", `len=${m.lengthS} wave=${m.wave && m.wave.length}`);
  ok(!posted.maker && posted.share && /posted/i.test(posted.shareTitle || ""), "then it offers to share what you just posted");
  ok(posted.mine, "and your circle in the rail lights up");
  const up = await p.evaluate(async () => {
    const info = window.__posted || {};
    if (!window.__postedBlob) return { info };
    const baked = await createImageBitmap(window.__postedBlob);
    const card = { id: "cmp", title: "Blue in Green", color: "orange" };
    const a = await jamCardToCanvas(Object.assign({}, card, { photoImg: window.__frameUsed.img, frame: window.__frameUsed.frame }), {});
    const b = await jamCardToCanvas(Object.assign({}, card, { photoImg: baked }), {});
    const da = a.getContext("2d").getImageData(0, 0, 1080, 600).data, db = b.getContext("2d").getImageData(0, 0, 1080, 600).data;
    let sum = 0; for (let i = 0; i < da.length; i += 4) sum += Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
    return { info, diff: sum / (da.length / 4) / 3 };
  });
  ok(up.info.w === 1080 && up.info.h === 1920 && up.info.type === "image/jpeg",
     "the photo that is posted is story-sized, with the framing already in it", JSON.stringify(up.info));
  ok(up.diff < 3, "and a card drawn from it looks exactly like the one that was framed", "mean difference " + up.diff);
  await shot("08-posted-share");
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);

  console.log("\n5. DELETING ASKS FIRST");
  await p.evaluate(() => { window.__calls.length = 0;
    /* the fake server answers the create, so the card is ours now */ });
  await p.click("#stories .story.me");
  await p.waitForTimeout(1500);
  const own = await p.evaluate(() => ({ name: document.querySelector("#cv-name").textContent,
    del: !document.querySelector("#cv-del").hidden, add: !document.querySelector("#cv-new").hidden }));
  ok(/your card/i.test(own.name) && own.del && own.add, "your own card has Delete and New card", JSON.stringify(own));
  const ownSound = await p.evaluate(() => ({ hint: !document.querySelector("#cv-hint").hidden, playing: !CV.audio.paused }));
  ok(!ownSound.hint && ownSound.playing, "and its recording plays too, with nothing asking for a tap", JSON.stringify(ownSound));
  await shot("09-own-story");
  await p.click("#cv-del"); await p.waitForTimeout(400);
  const asked = await p.evaluate(() => ({ panel: document.querySelector("#cardshare").classList.contains("on"),
    text: document.querySelector("#cardshare").textContent, gone: window.__calls.some(x => x.startsWith("cards.remove")) }));
  ok(asked.panel && /can't be undone/i.test(asked.text) && !asked.gone, "Delete asks before anything is removed", JSON.stringify(asked));
  await p.click("#cd-yes"); await p.waitForTimeout(900);
  const gone = await p.evaluate(() => ({ called: window.__calls.some(x => x.startsWith("cards.remove:card-new")),
    story: CV.on, mine: document.querySelector("#stories .story.me").classList.contains("on") }));
  ok(gone.called, "and Delete card removes it on the server", JSON.stringify(gone));
  ok(!gone.story && !gone.mine, "the story closes and your circle goes back to asking", JSON.stringify(gone));

  console.log("\n6. SIGNED OUT, THE DEMO HAS CARDS");
  /*  The demo is what Jammy is with no server configured, so this
      opens a second page whose config has no keys in it. */
  const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx2.route("**/config.js*", r => r.fulfill({ contentType: "text/javascript",
    body: "window.JAMMY_CONFIG={url:'PASTE_',anonKey:'PASTE_'};window.JAMMY_LIVE=false;" }));
  const d = await ctx2.newPage();
  d.on("pageerror", e => errors.push("demo: " + e.message));
  await d.goto("http://localhost:8231/index.html");
  await d.waitForTimeout(1400);
  await d.evaluate(() => { S.onboarded = true; save(); const o = document.querySelector("#onb");
    if (o) o.classList.remove("on"); renderAll(); go("feed"); });
  await d.waitForTimeout(400);
  const demo = await d.evaluate(async () => {
    const r = document.querySelector("#stories");
    const n = r.querySelectorAll(".story").length;
    r.querySelectorAll(".story")[1].click();
    await new Promise(x => setTimeout(x, 1500));
    const c = CV.groups[CV.gi][CV.ci];
    const res = { live: LIVE, n, on: CV.on, timed: CV.timed, title: c.title, photo: c.photoUrl,
                  bar: parseFloat(document.querySelectorAll("#cv-bars b")[CV.ci].style.width) || 0 };
    return res;
  });
  ok(!LIVE_CHECK(demo) && demo.n >= 3 && demo.on && demo.timed && demo.bar > 5,
     "the demo rail has cards, and they play on a timer", JSON.stringify(demo));
  if (SHOTS) await d.screenshot({ path: path.join(SHOTS, "10-demo-story.png") });
  await d.evaluate(() => cvClose());
  await ctx2.close();

  console.log("\n7. A RECORDING THAT DOESN'T KNOW ITS OWN LENGTH");
  /*  Some recordings report their length as Infinity until they have
      been played to the end - Safari does it with a phone's webm, a
      file streamed without its size does it too - so a bar driven
      only by the file would sit at zero the whole way. Today's
      Chrome happens to know the length of everything this test can
      make, so the player is told it does not, the way Safari would. */
  const webm = await p.evaluate(async () => {
    const card = rowToCard({ id: "rec1", author: "p7", display_name: "Rec Ording", handle: "rec", card_photo: null,
      tint: "berry", audio_path: "u/rec1/jam.wav", title: "Phone recording", people: [], visibility: "public",
      created_at: new Date().toISOString(), clip_s: 12 });
    Object.defineProperty(cvAudio(), "duration", { configurable: true, get: () => Infinity });
    openCards([[card]], 0, 0);
    await new Promise(r => setTimeout(r, 2600));
    const out = { dur: String(CV.audio.duration), t: CV.audio.currentTime,
                  bar: parseFloat(document.querySelectorAll("#cv-bars b")[0].style.width) || 0 };
    delete CV.audio.duration;
    return out;
  });
  ok(webm.dur === "Infinity" && webm.bar > 8, "it still fills its bar as it plays, from the length saved with the card", JSON.stringify(webm));
  await p.evaluate(() => cvClose());

  console.log("\n8. WHEN THE PHONE SAYS NO TO SOUND");
  /*  An iPhone refuses sound that does not come straight from a tap.
      A story opened any other way has to say so, in words, and one
      tap on that has to start it. A fresh page has had no taps. */
  const ctx3 = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx3.addInitScript(PRIME);
  /*  Headless Chrome is more forgiving than an iPhone, so the iPhone's
      rule is put in by hand: no sound unless a tap is happening now. */
  await ctx3.addInitScript(() => {
    /*  (navigator.userActivation cannot be used here: everything a
        test runs through page.evaluate counts as a tap to Chrome.) */
    let tapAt = 0;
    addEventListener("pointerdown", e => { if (e.isTrusted) tapAt = Date.now() }, true);
    addEventListener("click", e => { if (e.isTrusted) tapAt = Date.now() }, true);
    const real = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (Date.now() - tapAt > 1000)
        return Promise.reject(new DOMException("needs a tap", "NotAllowedError"));
      return real.call(this);
    };
  });
  const q = await ctx3.newPage();
  q.on("pageerror", e => errors.push("nosound: " + e.message));
  await q.goto("http://localhost:8231/index.html");
  await q.waitForTimeout(1400);
  const refused = await q.evaluate(async (now) => {
    S.onboarded = true; save(); const o = document.querySelector("#onb"); if (o) o.classList.remove("on"); renderAll();
    JammyAPI.cards.recent = async () => ({ data: [{ id: "n1", author: "p9", display_name: "Pat", handle: "pat",
      card_photo: null, tint: "berry", audio_path: "u/n1/jam.wav", title: "Untapped", people: [],
      visibility: "public", created_at: new Date(now - 3600e3).toISOString() }], error: null });
    await loadCards();
    openCards(cardGroups(), 0);
    await new Promise(r => setTimeout(r, 1500));
    return { hint: !document.querySelector("#cv-hint").hidden, text: document.querySelector("#cv-hint").textContent,
             paused: CV.audio.paused, timed: CV.timed };
  }, now);
  ok(refused.hint && /tap for sound/i.test(refused.text) && refused.paused,
     "a story the phone will not play aloud says Tap for sound", JSON.stringify(refused));
  await q.click("#cv-hint"); await q.waitForTimeout(800);
  const tapped = await q.evaluate(() => ({ hint: !document.querySelector("#cv-hint").hidden, playing: !CV.audio.paused, timed: CV.timed }));
  ok(!tapped.hint && tapped.playing && !tapped.timed, "and one tap on it starts the recording", JSON.stringify(tapped));
  await ctx3.close();

  ok(errors.length === 0, "no errors in the page", errors.join(" | "));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})();
