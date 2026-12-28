/*  CHOOSING THE PART, with real files.

    Stella: "I want people to be able to select the clip of their
    audio or video that is a compatible length with our app before
    posting it, so it is clear which part of the song and how much of
    it can be played." And for jam cards: "upload a video or an audio
    clip, and for it to just take the audio from that."

    Every check here uses an actual media file from test/fixtures,
    run through the real cutter (Mediabunny, WebCodecs) in a real
    browser, and then opens what came out to measure it - its length,
    whether it has a picture, which way up the picture is. A trimmer
    that draws a lovely box and then posts the whole file would pass
    any test that only looked at the screen.

    Fixtures (made with ffmpeg, our own test tones and test pattern):
      portrait-90s.mp4  90 s, filmed upright (rotation 90), H.264 + AAC
      song-7min.m4a     7 min of AAC, longer than the radio takes
      song-2min.mp3     2 min MP3: cannot be copied, must be re-made
      hevc-20s.mov      an iPhone-style HEVC .mov this browser cannot decode
      withsound.mp4     3 s, fits everywhere
    SHOTS=/folder saves screenshots. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..", "www");
const FIX = path.join(__dirname, "fixtures");
const SHOTS = process.env.SHOTS || "";
if (SHOTS) try { fs.mkdirSync(SHOTS, { recursive: true }) } catch (e) {}
const src = fs.readFileSync(path.join(__dirname, "fixtures.js"), "utf8");
const FAKE = src.match(/const FAKE_API = `([\s\S]*?)\n`;/)[1];
const PRIME = src.match(/const PRIME = `([\s\S]*?)`;/)[1];
let pass = 0, fail = 0;
const ok = (c, msg, why) => { if (c) { pass++; console.log("  \u2713 " + msg) } else { fail++; console.log("  \u2717 " + msg); if (why) console.log("      " + why) } };
const TYPES = { ".js": "text/javascript", ".html": "text/html" };
const fs_size_mp3 = fs.statSync(path.join(FIX, "song-2min.mp3")).size;

(async () => {
  const srv = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split("?")[0]);
    if (u === "/api.js") { r.writeHead(200, { "Content-Type": "text/javascript" }); r.end(FAKE); return; }
    const f = path.join(ROOT, u === "/" ? "index.html" : u);
    fs.readFile(f, (e, d) => e ? (r.writeHead(404), r.end()) : (r.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }), r.end(d)));
  });
  await new Promise(r => srv.listen(8233, r));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(PRIME);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  const shot = async (n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, n + ".png") }); };
  await p.goto("http://localhost:8233/index.html");
  await p.waitForTimeout(1400);
  await p.evaluate(() => { S.onboarded = true; S.me.name = "Stella Saleh"; save();
    const o = document.querySelector("#onb"); if (o) o.classList.remove("on"); renderAll(); });

  /*  Measure a file the way a phone would play it. */
  const measure = (expr) => p.evaluate(async (expr) => {
    const f = eval(expr); if (!f) return null;
    const u = URL.createObjectURL(f);
    const v = document.createElement("video"); v.muted = true; v.preload = "auto";
    const r = await new Promise(res => { v.onloadedmetadata = () => res({ dur: v.duration, w: v.videoWidth, h: v.videoHeight });
      v.onerror = () => res({ err: (v.error && v.error.code) || "?" }); setTimeout(() => res({ timeout: true }), 8000); v.src = u; });
    URL.revokeObjectURL(u);
    return Object.assign(r, { type: f.type, size: f.size, name: f.name });
  }, expr);
  const trimOpen = () => p.evaluate(() => !!document.querySelector("#trimmer"));
  const waitTrim = (on = true, ms = 8000) => p.waitForFunction((on) => !!document.querySelector("#trimmer") === on, on, { timeout: ms }).catch(() => {});
  const box = () => p.evaluate(() => { const r = document.querySelector("#tr-strip").getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, ax: trX(TR.start), bx: trX(TR.end), pps: TR.pps } });
  const read = () => p.evaluate(() => !document.querySelector("#trimmer") ? { closed: true } : ({ a: document.querySelector("#tr-a").textContent, b: document.querySelector("#tr-b").textContent,
    len: document.querySelector("#tr-len").textContent, full: document.querySelector("#tr-len").classList.contains("full"),
    say: document.querySelector("#tr-say").textContent, start: TR.start, end: TR.end, dur: TR.dur,
    video: !!document.querySelector("#tr-media video"), over: !document.querySelector("#tr-over").hidden }));

  console.log("\n1. A JAM CARD FROM A VIDEO - JUST THE SOUND, JUST THE PART");
  await p.evaluate(() => openCardMaker());
  await p.waitForTimeout(500);
  await p.setInputFiles("#cm-audio", path.join(FIX, "portrait-90s.mp4"));
  await waitTrim(true);
  await p.waitForTimeout(1500);
  let rd = await read();
  ok(await trimOpen(), "picking a video for a jam card opens Choose the part");
  ok(rd.video, "showing the video you picked");
  ok(rd.a === "0:00" && rd.b === "1:00" && rd.full && /1:00 of 1:00/.test(rd.len),
     "it starts with the first minute chosen, and says that a minute is the most a card takes", JSON.stringify(rd));
  ok(/sound/i.test(rd.say), "and that only the sound is kept", rd.say);
  ok(rd.over, "with a map of the whole file underneath, because the file is longer than the strip");
  const peaks = await p.evaluate(() => !!TR.peaks && TR.peaks.length > 100);
  ok(peaks, "and the waveform of the whole file is drawn");
  await shot("01-card-from-video");

  /* drag the box 20 seconds to the right */
  let bx = await box();
  const mid = bx.x + (bx.ax + bx.bx) / 2, cy = bx.y + bx.h / 2;
  await p.mouse.move(mid, cy); await p.mouse.down();
  await p.mouse.move(mid + 20 * bx.pps, cy, { steps: 8 }); await p.mouse.up();
  await p.waitForTimeout(200);
  rd = await read();
  ok(Math.abs(rd.start - 20) <= 1 && Math.abs(rd.end - 80) <= 1, "dragging the box moves the part, keeping its length", JSON.stringify(rd));

  /* pull the right end in by 25 seconds */
  bx = await box();
  await p.mouse.move(bx.x + bx.bx, cy); await p.mouse.down();
  await p.mouse.move(bx.x + bx.bx - 25 * bx.pps, cy, { steps: 8 }); await p.mouse.up();
  await p.waitForTimeout(200);
  rd = await read();
  ok(Math.abs(rd.start - 20) <= 1 && Math.abs(rd.end - 55) <= 1 && !rd.full, "dragging its end makes it shorter", JSON.stringify(rd));

  /* and it cannot be made longer than the limit */
  bx = await box();
  await p.mouse.move(bx.x + bx.bx, cy); await p.mouse.down();
  await p.mouse.move(bx.x + bx.w - 2, cy, { steps: 8 }); await p.waitForTimeout(600); await p.mouse.up();
  await p.waitForTimeout(200);
  rd = await read();
  ok(rd.end - rd.start <= 60.05, "and it never gets longer than a card takes, however far you drag", JSON.stringify(rd));
  await p.focus("#tr-strip");
  for (let i = 0; i < 45; i++) await p.keyboard.press("Shift+ArrowRight");
  rd = await read();
  ok(rd.end - rd.start <= 60.05 && rd.end - rd.start >= 59.9, "or however many times you lengthen it from the keyboard: it stops at a minute", JSON.stringify(rd));
  await p.evaluate(() => { trSet(20, 50, "move"); trFollow(); trPaint() });

  /* the part plays on repeat */
  await p.click("#tr-play"); await p.waitForTimeout(1200);
  const playing = await p.evaluate(() => ({ playing: TR.playing, t: TR.media.currentTime, paused: TR.media.paused }));
  ok(playing.playing && !playing.paused && playing.t >= 20 && playing.t < 50, "Play plays the chosen part, from its start", JSON.stringify(playing));
  await p.evaluate(() => { TR.media.currentTime = 49.9 }); await p.waitForTimeout(700);
  const looped = await p.evaluate(() => TR.media.currentTime);
  ok(looped >= 20 && looped < 22, "and goes round again at its end, so you hear exactly what gets posted", "time: " + looped);
  await shot("02-card-playing");

  await p.click("#tr-use");
  await waitTrim(false, 20000);
  await p.waitForFunction(() => !!CM.audio, null, { timeout: 10000 }).catch(() => {});
  const cm = await p.evaluate(() => ({ text: document.querySelector("#cm-rec").textContent, wave: CM.wave && CM.wave.length, durS: CM.durS }));
  const out1 = await measure("CM.audio");
  ok(out1 && /^audio\//.test(out1.type) && !out1.w, "what the card gets is sound only, no picture", JSON.stringify(out1));
  ok(out1 && Math.abs(out1.dur - 30) < 0.6, "and exactly the 30 seconds that were chosen", "length: " + (out1 && out1.dur));
  ok(out1 && out1.size < 600000, "and small: copied out, not blown up into a WAV", (out1 && out1.size) + " bytes");
  ok(/0:20\u20130:50/.test(cm.text) && cm.wave === 72, "the card maker says which part, and draws its waveform", JSON.stringify(cm));
  await shot("03-card-after");
  await p.evaluate(() => closeCardMaker());

  console.log("\n2. A SONG LONGER THAN THE RADIO TAKES");
  await p.evaluate(() => openUpload()); await p.waitForTimeout(300);
  await p.setInputFiles("#up-f", path.join(FIX, "song-7min.m4a"));
  await waitTrim(true);
  await p.waitForTimeout(800);
  rd = await read();
  ok(await trimOpen() && !rd.video && /6:00 of 6:00/.test(rd.len) && /6 minutes/.test(rd.say),
     "a 7-minute song opens Choose the part, saying the radio takes 6 minutes", JSON.stringify(rd));
  await shot("04-radio-song");
  /* the map underneath jumps the box to the end */
  const ov = await p.evaluate(() => { const r = document.querySelector("#tr-over").getBoundingClientRect(); return { x: r.right - 2, y: r.top + r.height / 2 } });
  await p.mouse.click(ov.x, ov.y); await p.waitForTimeout(200);
  rd = await read();
  ok(Math.abs(rd.end - 420) < 0.2 && Math.abs(rd.start - 60) < 0.2, "tapping the end of the map moves the part to the end of the song", JSON.stringify(rd));
  await p.click("#tr-use");
  await waitTrim(false, 20000);
  await p.waitForFunction(() => !!upBlob, null, { timeout: 10000 }).catch(() => {});
  const out2 = await measure("upBlob");
  const lab2 = await p.evaluate(() => ({ label: document.querySelector("#up-have").textContent, dur: upDuration }));
  ok(out2 && Math.abs(out2.dur - 360) < 1 && /audio\/mp4/.test(out2.type), "the radio gets 6 minutes, the last 6, as AAC", JSON.stringify(out2));
  ok(/1:00\u20137:00/.test(lab2.label) && Math.abs(lab2.dur - 360000) < 1000, "and the sheet says which part it is", JSON.stringify(lab2));
  await p.evaluate(() => document.querySelector("#sheet").classList.remove("on"));

  console.log("\n3. A SONG THAT FITS GOES UP AS IT IS");
  /*  Since 26 Dec "Choose the part" opens every time, as it does for
      a story. Keeping all of it must still send the very same file. */
  await p.evaluate(() => { openUpload(); upBlob = null });
  await p.waitForTimeout(200);
  await p.setInputFiles("#up-f", path.join(FIX, "song-2min.mp3"));
  await waitTrim(true);
  ok(await trimOpen(), "the chooser opens, as it does for a jam card");
  await p.click("#tr-use");
  await waitTrim(false, 10000);
  await p.waitForFunction(() => !!upBlob, null, { timeout: 10000 }).catch(() => {});
  const fits = await p.evaluate(() => ({ trim: !!document.querySelector("#trimmer"), type: upBlob && upBlob.type, size: upBlob && upBlob.size }));
  ok(!fits.trim && fits.type === "audio/mpeg" && fits.size === fs_size_mp3, "keeping all of it: no re-encoding, the same file", JSON.stringify(fits));
  await p.evaluate(() => document.querySelector("#sheet").classList.remove("on"));

  console.log("\n4. A VIDEO POST LONGER THAN A MINUTE");
  await p.evaluate(() => composerForm("note", null)); await p.waitForTimeout(250);
  await p.setInputFiles("#cp-file", path.join(FIX, "portrait-90s.mp4"));
  await waitTrim(true);
  await p.waitForTimeout(600);
  rd = await read();
  ok(rd.video && /1:00 of 1:00/.test(rd.len) && /a post/.test(rd.say), "opens Choose the part, a minute at most for a post", JSON.stringify(rd));
  await p.focus("#tr-strip");
  for (let i = 0; i < 10; i++) await p.keyboard.press("ArrowRight");
  for (let i = 0; i < 30; i++) await p.keyboard.press("Shift+ArrowLeft");
  rd = await read();
  ok(Math.abs(rd.start - 10) < 0.2 && Math.abs(rd.end - 40) < 0.2, "and works from the keyboard too: arrows move it, Shift+arrows size it", JSON.stringify(rd));
  await p.click("#tr-use");
  await p.waitForTimeout(400);
  await shot("05-post-busy");
  await waitTrim(false, 60000);
  await p.waitForFunction(() => !!document.querySelector("#cp-mediaprev .attached"), null, { timeout: 15000 }).catch(() => {});
  const att = await p.evaluate(() => [...ATTACHED.values()].pop() || null);
  const out4 = await measure("[...ATTACHED.values()].pop()");
  ok(out4 && out4.type === "video/mp4" && Math.abs(out4.dur - 30) < 0.6, "what gets attached is the 30 seconds chosen, as an MP4", JSON.stringify(out4));
  ok(out4 && out4.h > out4.w, "and still upright - filmed upright, posted upright", JSON.stringify(out4));
  const hasTrimBtn = await p.evaluate(() => !!document.querySelector("#cp-trim"));
  ok(hasTrimBtn, "and the attachment offers Choose the part again");
  await shot("06-post-attached");

  /* change the part, from the original, after attaching */
  await p.click("#cp-trim");
  await waitTrim(true);
  rd = await read();
  ok(rd.dur > 89, "Choose the part works from the original video, not the cut one, so it can be widened again", JSON.stringify(rd));
  await p.keyboard.press("Escape");
  await waitTrim(false);
  ok(!(await trimOpen()), "Escape backs out and keeps what was attached");
  await p.evaluate(() => document.querySelector("#sheet").classList.remove("on"));

  console.log("\n4b. ON AN IPHONE: THE PART IS PLAYED AND RECORDED");
  /*  Stella, 28 Dec: the phone sat on "Making your video ready to
      post, 0%" for three minutes. On an iPhone the redraw is skipped:
      the trimmer's own player plays the part and it is recorded
      (recordVideoPart). Here the browser is told it is an iPhone. */
  await p.evaluate(() => { window.__wk = webkitOnly; window.webkitOnly = () => true; composerForm("note", null) });
  await p.waitForTimeout(250);
  await p.setInputFiles("#cp-file", path.join(FIX, "portrait-90s.mp4"));
  await waitTrim(true);
  await p.waitForTimeout(600);
  await p.evaluate(() => { trSet(10, 18, "move"); trFollow(); trPaint() });
  await p.click("#tr-use");
  await p.waitForTimeout(1500);
  const busy = await p.evaluate(() => ({ msg: (document.querySelector("#tr-bmsg") || {}).textContent || "", pct: (document.querySelector("#tr-bpct") || {}).style ? document.querySelector("#tr-bpct").style.width : "" }));
  ok(/keep Jammy open/.test(busy.msg) && parseFloat(busy.pct) > 2, "it starts straight away, moves, and says to keep Jammy open", JSON.stringify(busy));
  await waitTrim(false, 40000);
  await p.waitForFunction(() => !!document.querySelector("#cp-mediaprev .attached"), null, { timeout: 15000 }).catch(() => {});
  const out4b = await p.evaluate(async () => {
    const f = [...ATTACHED.values()].pop(); if (!f) return null;
    const v = document.createElement("video"); v.muted = true; v.preload = "auto"; v.src = URL.createObjectURL(f);
    await new Promise(r => { v.onloadedmetadata = r; setTimeout(r, 6000) });
    let dur = v.duration;
    if (!isFinite(dur)) { v.currentTime = 1e6; await new Promise(r => { v.ondurationchange = r; setTimeout(r, 3000) }); dur = v.duration }
    return { type: f.type, size: f.size, dur, w: v.videoWidth, h: v.videoHeight };
  });
  ok(out4b && /^video\//.test(out4b.type) && Math.abs(out4b.dur - 8) < 1, "what gets attached is the 8 seconds chosen, as a video", JSON.stringify(out4b));
  ok(out4b && out4b.h > out4b.w, "upright, as filmed", JSON.stringify(out4b));
  await p.evaluate(() => { window.webkitOnly = window.__wk; document.querySelector("#sheet").classList.remove("on") });

  console.log("\n5. TOO BIG, EVEN THOUGH SHORT ENOUGH");
  /*  A 4K phone video of 40 seconds is short enough for a post and
      far too big for the storage plan. Rather than make a 50 MB
      fixture, the plan's limit is lowered for this check. */
  await p.evaluate(() => { window.__ceil = CLIP_RULES.post.ceiling; CLIP_RULES.post.ceiling = 30000 });
  await p.evaluate(() => composerForm("note", null)); await p.waitForTimeout(250);
  await p.setInputFiles("#cp-file", path.join(FIX, "withsound.mp4"));
  await waitTrim(true);
  rd = await read();
  ok(/MB/.test(rd.say) && /smaller/.test(rd.say), "it opens anyway, and says Jammy will make it smaller to post", rd.say);
  await p.keyboard.press("Escape"); await waitTrim(false);
  await p.evaluate(() => { CLIP_RULES.post.ceiling = window.__ceil; document.querySelector("#sheet").classList.remove("on") });

  console.log("\n6. AN MP3 PART, WHICH CANNOT BE COPIED");
  await p.evaluate(() => openCardMaker()); await p.waitForTimeout(400);
  await p.setInputFiles("#cm-audio", path.join(FIX, "song-2min.mp3"));
  await waitTrim(true); await p.waitForTimeout(600);
  await p.evaluate(() => { trSet(30, 45, "move"); trFollow(); trPaint() });
  await p.click("#tr-use");
  await waitTrim(false, 20000);
  await p.waitForFunction(() => !!CM.audio, null, { timeout: 10000 }).catch(() => {});
  const out6 = await measure("CM.audio");
  ok(out6 && /^audio\//.test(out6.type) && Math.abs(out6.dur - 15) < 0.6,
     "it is re-made as sound every phone plays, the 15 seconds chosen", JSON.stringify(out6));
  await p.evaluate(() => closeCardMaker());

  console.log("\n7. A VIDEO THIS PHONE CANNOT REDRAW");
  /*  An iPhone's HEVC .mov on a phone without an HEVC decoder. It
      cannot be redrawn at 720p, so it is cut at the nearest key
      frames instead - still the part chosen, still a video. */
  const hevcFile = path.join(FIX, "hevc-20s.mov");
  await p.evaluate(() => composerForm("note", null)); await p.waitForTimeout(250);
  await p.setInputFiles("#cp-file", hevcFile);
  await waitTrim(true, 15000);
  ok(await trimOpen(), "a 20-second video that fits still opens Choose the part, as a story does");
  await p.evaluate(() => { trSet(4, 12, "move"); trFollow(); trPaint() });
  await p.click("#tr-use");
  await waitTrim(false, 30000);
  await p.waitForTimeout(800);
  const out7 = await p.evaluate(async () => {
    const f = [...ATTACHED.values()].pop();
    const M = await loadMediabunny();
    const i = new M.Input({ source: new M.BlobSource(f), formats: M.ALL_FORMATS });
    const v = await i.getPrimaryVideoTrack();
    return { type: f.type, dur: await i.computeDuration(), codec: v && v.codec };
  });
  ok(out7.type === "video/mp4" && out7.codec === "hevc" && out7.dur > 7 && out7.dur < 13,
     "it is cut without redrawing: the chosen part, give or take a key frame", JSON.stringify(out7));
  await p.evaluate(() => document.querySelector("#sheet").classList.remove("on"));

  console.log("\n8. EVERY OTHER WAY IN");
  const src2 = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const chat = (src2.match(/\$\("#ch-attach"\)\.onclick[\s\S]{0,4000}?\n\};/) || [""])[0];
  ok(/prepareClip\(f,kind==="video"\?"chatVideo":"chatAudio"/.test(chat) && !/toast\("That file is over 50 MB/.test(chat),
     "a message: a minute of video, three of sound, through the same chooser");
  const band = (src2.match(/\$\("#am-go"\)\.onclick[\s\S]{0,1800}/) || [""])[0];
  ok(/prepareClip\(file,media==="track"\?"bandTrack":"bandClip"\)/.test(band) && /got\.file/.test(band),
     "a band recording or clip: through the chooser, and what is uploaded is what came out of it");
  ok(!/toast\(["'`]That (video|file) is over \d+ MB/.test(src2), "and nothing anywhere still says a video is too big and stops there");


  ok(errors.length === 0, "no errors in the page", errors.join(" | "));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close();
  process.exit(fail ? 1 : 0);
})();
