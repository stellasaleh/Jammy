/*  Chats: the list, the counts, the grey line, links, and a few words.

    Stella, 28 Dec: "chats says 2 unread but then it has only one unread
    message listed. the most recent text conversation should be at the
    top of the list always. the amount of unread messages should be
    correct ... the grey conversation text should be the last sent
    message. when you send texts in the app you should be able to select
    text from it ... when someone sends a link it should populate a
    little video or tile just like in imessage ... 'complementary
    players only' change players to 'musicians'. instead of 'must play
    one of these' replace it with 'select at least one:' ... upcoming
    gigs ... should show the day of the week but also the date with year
    included. remove the dot before 'bainbridge island'"

    Uses the same fake backend as bandevents.browser.js. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const PORT = 8147;
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); }
                          else { fail++; console.log("  ✗ " + w + (e ? "\n      " + e : "")); } };

const base = fs.readFileSync(path.join(__dirname, "bandevents.browser.js"), "utf8").match(/const FAKE = `([\s\S]*?)`;\n/)[1];
const ago = m => new Date(Date.now() - m * 60000).toISOString();
const CONVOS = [
  /* deliberately NOT newest first - the server stopped sorting */
  { conversation_id: "c8", kind: "dm", other_id: "u8", other_name: "Ragtime Kid", other_handle: "rk", other_city: "Bainbridge Island",
    last_body: "Yikes", last_sender_id: "u1", last_at: ago(300), unread: 0 },
  { conversation_id: "c9", kind: "dm", other_id: "u9", other_name: "Kai Moreno", other_handle: "kai", other_city: "Allston",
    last_body: null, last_at: null, unread: 0 },
  { conversation_id: "c7", kind: "dm", other_id: "u7", other_name: "Sophia Saleh", other_handle: "sophia", other_city: "Bainbridge Island",
    last_body: "see you at 8 then", last_sender_id: "u7", last_at: ago(2), unread: 2 },
  { conversation_id: "c2", kind: "band", band_id: "b1", band_name: "The Flamingos",
    last_body: "who has the PA", last_sender_id: "u7", last_at: ago(60), unread: 1 },
];
const MSGS = [   /* newest first, as messages_page returns them */
  { id: "m3", sender_id: "u7", body: "see you at 8 then", created_at: ago(2) },
  { id: "m2", sender_id: "u7", body: "this is the one https://youtu.be/dQw4w9WgXcQ and the room is www.example.com/rooms/4.", created_at: ago(3) },
  { id: "m1", sender_id: "u1", body: "already happ', idk what to tell you", created_at: ago(600) },
];
const MSGS_NEWEST = () => MSGS[0].created_at;
const FAKE = base + `
window.__api.chat.list=()=>Promise.resolve({data:${JSON.stringify(CONVOS)},error:null});
window.__api.chat.messages=(cid)=>Promise.resolve({data:cid==="c7"?${JSON.stringify(MSGS)}:cid==="c9"?[{id:"k1",sender_id:"u9",body:"win a prize at www.spam.example/win",created_at:${JSON.stringify(ago(1))}}]:[],error:null});
window.__api.profile.createdAt=(v)=>Promise.resolve({data:{created_at:v==="u9"?${JSON.stringify(ago(60))}:${JSON.stringify(ago(60*24*40))}},error:null});
window.__api.chat.dmWith=(id)=>Promise.resolve({data:"c"+String(id).slice(1),error:null});
window.__api.auth.onChange=(cb)=>{ window.__authCb=cb };
window.__api.auth.session=()=>Promise.resolve({data:window.__noSession?{session:null}:{session:{access_token:"x"}},error:null});
window.__api.profile.update=(p)=>{ window.__upd=p; return Promise.resolve({data:Object.assign({id:"u1",display_name:"Stella Saleh",handle:"stella",city:"Boston",instruments:["Trumpet"],genres:[]},p),error:null}) };
window.__api.chat.deleteMessage=(id)=>{ window.__deleted=(window.__deleted||[]).concat([id]); return Promise.resolve({data:{conversation_id:"c7",clip_path:null},error:null}) };
window.__api.chat.subscribe=(cid,onMsg,onDel)=>{ window.__sub={cid,onMsg,onDel}; return {} };
window.__api.chat.markRead=(cid,upTo)=>{ window.__read=(window.__read||[]).concat([{cid,upTo}]); return Promise.resolve({data:{},error:null}) };
`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const inDays = (d, h) => { const t = new Date(); t.setDate(t.getDate() + d); t.setHours(h, 0, 0, 0); return t.toISOString(); };

(async () => {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]);
    if (u === "/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE); return; }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(u)] || "application/octet-stream" }); res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  /* this device last opened Sophia's thread long ago: its cached copy ends on an old message */
  await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false,joined:["b1"],
    threads:{u7:[{f:"me",t:"already happ', idk what to tell you",at:${JSON.stringify(ago(600))},id:"m1"}]}}))}catch(e){}`);
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  /* YouTube's picture, served locally (the test has no internet) */
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await ctx.route(/i\.ytimg\.com/, r => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`http://localhost:${PORT}/index.html`);
  await p.waitForTimeout(1500);
  await p.evaluate(`window.__schedule=${JSON.stringify([
    { id: "e2", kind: "gig", starts_at: inDays(4, 21), ends_at: null, place: "Lizard Lounge", address: null, note: null,
      visibility: "public", mine: true, lat: 42.3807, lng: -71.1197 }])}`);

  console.log("\n1. THE LIST: NEWEST FIRST, THE REAL LAST MESSAGE, THE RIGHT COUNTS");
  await p.evaluate(async () => { await loadConvos(); go("chats"); });
  await p.waitForTimeout(500);
  const list = await p.evaluate(() => [...document.querySelectorAll("#chats .crow")].map(r => ({
    name: r.querySelector(".t b").textContent, grey: r.querySelector(".t span").textContent,
    n: (r.querySelector(".u") || {}).textContent || "" })));
  ok(list.map(r => r.name).join("|") === "Sophia Saleh|The Flamingos|Ragtime Kid|Kai Moreno",
     "the most recent conversation is at the top, bands and people in one list", JSON.stringify(list.map(r => r.name)));
  ok(list[0] && list[0].grey === "see you at 8 then", "the grey line is the last message sent, not this phone's old copy", list[0] && list[0].grey);
  ok(list[1] && /^Sophia: who has the PA$/.test(list[1].grey), "a band's grey line says who sent it", list[1] && list[1].grey);
  ok(list[2] && list[2].grey === "You: Yikes", "your own last message says You:", list[2] && list[2].grey);
  ok(list[0].n === "2" && list[1].n === "1", "each row shows its own number of unread messages", JSON.stringify(list.map(r => r.n)));
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/chats-list.png" });
  const badge = await p.evaluate(() => { const b = document.querySelector("#nb"); return b.hidden ? "" : b.textContent; });
  ok(badge === "3", "and the Chats tab adds them up: 2 + 1 = 3, the same numbers", "badge " + badge);
  const heads = await p.evaluate(() => [...document.querySelectorAll("#chats .sechead h2")].map(h => h.textContent));
  ok(!heads.includes("Direct messages") && !heads.includes("Bands"), "no separate Bands / Direct messages sections pinning anything to the top", JSON.stringify(heads));

  console.log("\n2. OPENING IT: READ UP TO THE NEWEST MESSAGE, ON THE SERVER'S CLOCK");
  await p.evaluate(() => openChat("u7"));
  await p.waitForTimeout(700);
  const read = await p.evaluate(() => window.__read || []);
  ok(read.length && read[read.length - 1].cid === "c7" && read[read.length - 1].upTo === MSGS_NEWEST(),
     "it marks the conversation read up to the newest message's own timestamp", JSON.stringify(read));
  const badge2 = await p.evaluate(() => { const b = document.querySelector("#nb"); return b.hidden ? "0" : b.textContent; });
  ok(badge2 === "1", "and the tab drops by Sophia's 2, leaving the band's 1", "badge " + badge2);
  const sub = await p.evaluate(() => document.querySelector("#ch-sub").textContent);
  ok(sub === "Bainbridge Island", "no dot hanging in front of her town", JSON.stringify(sub));

  console.log("\n3. MESSAGES: SELECTABLE, LINKS THAT WORK, A VIDEO THAT PLAYS HERE");
  const msg = await p.evaluate(() => {
    const t = [...document.querySelectorAll("#ch-msgs .msg")].find(m => /youtu\.be/.test(m.innerText));
    if (!t) return null;
    const span = t.querySelector(".mtext");
    return { sel: span && getComputedStyle(span).userSelect, links: [...t.querySelectorAll("a.mlink")].map(a => ({ href: a.href, text: a.textContent, target: a.target })),
             tile: !!t.querySelector(".ltile-youtube"), thumb: (t.querySelector(".ltile-youtube img") || {}).src || "",
             text: span && span.textContent };
  });
  ok(msg && /text|auto/.test(msg.sel), "message text can be selected and copied", msg && msg.sel);
  ok(msg && msg.text === "this is the one https://youtu.be/dQw4w9WgXcQ and the room is www.example.com/rooms/4.", "the words are exactly what was sent", msg && msg.text);
  ok(msg && msg.links.length === 2 && msg.links[0].href === "https://youtu.be/dQw4w9WgXcQ" && msg.links[0].target === "_blank",
     "both links are real links that open in the browser", JSON.stringify(msg && msg.links));
  ok(msg && msg.links[1] && msg.links[1].href === "https://www.example.com/rooms/4" && msg.links[1].text === "www.example.com/rooms/4",
     "a www. link works too, without swallowing the full stop after it", JSON.stringify(msg && msg.links[1]));
  ok(msg && msg.tile && /i\.ytimg\.com\/vi\/dQw4w9WgXcQ\//.test(msg.thumb), "a YouTube link shows the video's picture, like iMessage", msg && msg.thumb);
  if (process.env.SHOTS) { await p.emulateMedia({ colorScheme: "light" }); await p.waitForTimeout(150); await p.screenshot({ path: process.env.SHOTS + "/chat-links.png" }); await p.emulateMedia({ colorScheme: "dark" }); }
  await p.evaluate(() => document.querySelector("#ch-msgs .ltile-youtube .lface").click());
  await p.waitForTimeout(200);
  const ifr = await p.evaluate(() => (document.querySelector("#ch-msgs .ltile-youtube iframe") || {}).src || "");
  ok(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?autoplay=1/.test(ifr), "and tapping it plays the video right inside the chat", ifr);

  /* the kinds of link people actually send */
  const kinds = await p.evaluate(() => ["https://www.youtube.com/watch?v=abcdefghijk&t=30s", "https://youtube.com/shorts/abcdefghijk",
    "https://vimeo.com/123456789", "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=x", "https://soundcloud.com/artist/song",
    "https://www.tiktok.com/@someone/video/7234567890123456789", "https://bandcamp.com/album/x", "javascript:alert(1)"]
    .map(u => { const k = linkKind(u); return k ? k.k + (k.id ? ":" + k.id : "") : "none"; }));
  ok(kinds.join(",") === "youtube:abcdefghijk,youtube:abcdefghijk,vimeo:123456789,spotify:4uLU6hMCjMI75M1A2tKUQC,soundcloud,tiktok:7234567890123456789,web,none",
     "YouTube, Shorts, Vimeo, Spotify, SoundCloud and TikTok each get their own player; anything else a plain tile", kinds.join(","));
  const xss = await p.evaluate(() => linkify('<img src=x onerror=alert(1)> https://a.co/"><b>x</b>'));
  ok(!/<img|<b>/.test(xss), "a message can't smuggle HTML in through a link", xss);
  const web = await p.evaluate(() => { const t = linkTile("https://www.example.com/rooms/4"); return t && t.querySelector("a.lweb") ? t.querySelector("a.lweb").href : ""; });
  ok(web === "https://www.example.com/rooms/4", "an ordinary link is a tile that opens the page", web);

  console.log("\n3b. LINKS FROM A BRAND-NEW ACCOUNT");
  await p.evaluate(() => { $("#chat").classList.remove("on"); chatId = null; openChat("u9"); });
  await p.waitForTimeout(700);
  const gate = await p.evaluate(() => { const m = [...document.querySelectorAll("#ch-msgs .msg")].find(x => /spam\.example/.test(x.innerText));
    return m ? { links: m.querySelectorAll("a").length, tile: !!m.querySelector(".ltile"), note: (m.querySelector(".mgate") || {}).textContent || "" } : null; });
  ok(gate && gate.links === 0 && !gate.tile && /open once you reply/.test(gate.note),
     "a link from an account in its first three days is plain text until you reply, and says so", JSON.stringify(gate));
  const sophia = await p.evaluate(() => NEWACCT.u7);
  ok(sophia === false, "(an older account's links work as normal)", String(sophia));

  console.log("\n4. WORDS AND DATES");
  await p.evaluate(() => { $("#chat").classList.remove("on"); chatId = null; go("disc"); openFilters(); });
  await p.waitForTimeout(300);
  const filt = await p.evaluate(() => document.querySelector("#sheetbody").textContent);
  ok(/Complementary musicians only/.test(filt) && !/Complementary players only/.test(filt), '"Complementary musicians only"');
  ok(/Select at least one:/.test(filt) && !/Must play one of these/.test(filt), '"Select at least one:"');
  await p.evaluate(() => { $("#sheet").classList.remove("on"); bandDetailLoaded = {}; viewingBand = null; openBand("b1"); });
  await p.waitForTimeout(800);
  const when = await p.evaluate(() => { const w = document.querySelector("#bandview .evrow .evdate"); return w ? w.textContent : ""; });
  const d = new Date(); d.setDate(d.getDate() + 4);
  const want = d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  ok(when.startsWith(want) && /PM|AM/.test(when), "an upcoming gig shows the weekday and the full date with the year, then the time", when + " / want " + want);
  const align = await p.evaluate(() => { const w = document.querySelector("#bandview .evrow .evdate"); return { a: w ? getComputedStyle(w).textAlign : "", col: !!document.querySelector("#bandview .evrow .when") }; });
  ok(!/center/.test(align.a) && !align.col, "on one line, read left to right, not a centred column", JSON.stringify(align));
  if (process.env.SHOTS) { await p.evaluate(() => document.querySelector("#bandview .evrow").scrollIntoView({block:"center"})); await p.waitForTimeout(150); await p.screenshot({ path: process.env.SHOTS + "/band-dates.png" }); }
  const wrap = await p.evaluate(() => { const s = document.querySelector("#bandview .evrow .evdate"); return s ? s.scrollWidth <= s.clientWidth + 1 : false; });
  ok(wrap, "and the whole date fits on the row");

  console.log("\n5. GENRES WITHOUT COMMAS");
  await p.evaluate(() => { $("#sheet").classList.remove("on"); go("you"); openEdit(); });
  await p.waitForTimeout(300);
  await p.fill("#ed-genres", "jazz funk hip hop indie rock");
  await p.waitForTimeout(100);
  const pend = await p.evaluate(() => [...document.querySelectorAll("#ed-genres-chips .gchip.pend")].map(x => x.textContent));
  ok(pend.join("|") === "Jazz|Funk|Hip hop|Indie rock", "typing them with spaces shows the bubbles they'll become", pend.join("|"));
  await p.press("#ed-genres", "Enter");
  await p.fill("#ed-genres", "R&B and drum n bass");
  await p.evaluate(() => document.querySelector("#ed-save").click());
  await p.waitForTimeout(400);
  const saved = await p.evaluate(() => window.__upd && window.__upd.genres);
  ok(Array.isArray(saved) && saved.join("|") === "Indie|Jazz|Funk|Hip hop|Indie rock|R&B|Drum and bass",
     "and they're saved as separate genres, keeping the ones you had", JSON.stringify(saved));

  console.log("\n5b. NO MORE 'LOOKING FOR'");
  const lf = await p.evaluate(() => { openEdit(); const field = !!document.querySelector("#ed-want");
    $("#sheet").classList.remove("on"); S.me.want = "Find session players"; renderYou();
    const you = document.querySelector("#v-you") ? document.querySelector("#v-you").textContent : document.body.textContent;
    obStep = 6; obGo(7); const fwd = STEPS[obStep].id; obGo(7); const back = STEPS[obStep].id;
    return { field, shown: /Find session players/.test(you) || /Looking for\s*Find/.test(you), lfAt: (you.match(/.{0,40}Looking for.{0,40}/) || [""])[0], fwd, back }; });
  ok(!lf.field && !lf.shown, "no 'looking for' field in Edit profile, and nothing about it on your profile", JSON.stringify(lf));
  ok(lf.fwd === "notifications" && lf.back === "genres", "sign-up steps over 'What are you here for?' both ways", JSON.stringify(lf));
  await p.evaluate(() => { $("#onb").classList.remove("on"); });

  console.log("\n5c. A COVER PICTURE FOR A TRACK");
  await p.evaluate(() => { $("#sheet").classList.remove("on"); window.hasAudioTrack = async () => true;
    window.__api.radio.upload = (b, m) => { window.__upMeta = m; return Promise.resolve({ data: { id: "tNew" }, error: null }) };
    openUpload(); });
  await p.waitForTimeout(250);
  const [chooser] = await Promise.all([p.waitForEvent("filechooser"), p.click("#up-cov")]);
  await chooser.setFiles(require("path").join(__dirname, "fixtures", "cover.jpg"));
  await p.waitForSelector(".cropwrap.square", { timeout: 5000 }).catch(() => {});
  const sq = await p.evaluate(() => !!document.querySelector(".cropwrap.square") && /square is exactly the cover/.test(document.querySelector(".cropwrap").textContent));
  ok(sq, "choosing a picture opens the framer, square this time - a cover is square");
  await p.evaluate(() => document.querySelector('.cropwrap [data-c="use"]').click());
  await p.waitForTimeout(600);
  const prev = await p.evaluate(() => ({ img: !!document.querySelector("#up-cov img"), rm: !document.querySelector("#up-covrm").hidden }));
  ok(prev.img && prev.rm, "the sheet shows the cover, with Remove", JSON.stringify(prev));
  await p.evaluate(() => { upBlob = new Blob([new Uint8Array(2000)], { type: "audio/mpeg" }); upDuration = 30000; document.querySelector("#up-t").value = "Porch Song"; document.querySelector("#up-go").click(); });
  await p.waitForTimeout(800);
  const meta = await p.evaluate(() => window.__upMeta ? { title: window.__upMeta.title, type: window.__upMeta.cover && window.__upMeta.cover.type, size: window.__upMeta.cover && window.__upMeta.cover.size } : null);
  ok(meta && meta.title === "Porch Song" && meta.type === "image/jpeg" && meta.size > 500, "and publishing sends the cover with the track", JSON.stringify(meta));
  const shown = await p.evaluate(() => {
    LIVECHART = [{ uid: "t:x1", track: { id: "x1", title: "Porch Song", key: "G", bpm: 90, path: "a/t.m4a", cover: "u1/covers/c.jpg" },
      artist: { id: "u1", name: "Stella Saleh" }, plays: 3, listeners: 1, move: 0, isNew: false, me: true }];
    renderRadio();
    const r = document.querySelector("#radio .podrow .cov img");
    S.me.tracks = [{ id: "x1", title: "Porch Song", key: "G", bpm: 90, path: "a/t.m4a", plays: 3, cover: "u1/covers/c.jpg" }];
    renderYou();
    const y = document.querySelector("#v-you .trow .covpick img");
    return { radio: r && r.getAttribute("src"), you: y && y.getAttribute("src"), cam: !!document.querySelector("#v-you .trow .covpick .covcam") };
  });
  ok(/covers\/c\.jpg/.test(shown.radio || ""), "Jammy Radio shows the cover instead of the colour swatch", JSON.stringify(shown));
  ok(/covers\/c\.jpg/.test(shown.you || "") && shown.cam, "and so does your list of tracks, where tapping it changes it", JSON.stringify(shown));

  console.log("\n6. SIGNED OUT WHILE THE APP WAS OPEN");
  await p.evaluate(() => { window.__noSession = true; window.__authCb(null, "SIGNED_OUT"); });
  await p.waitForTimeout(2000);
  const out = await p.evaluate(() => ({ onb: document.querySelector("#onb").classList.contains("on"), signedIn: S.onboarded,
    toast: (document.querySelector("#toast") || {}).textContent || "" }));
  ok(out.onb && !out.signedIn, "it puts the sign-in screen up instead of pretending you're still in", JSON.stringify(out));
  ok(/signed out/i.test(out.toast), "and says why", out.toast);

  console.log("\n7. THE WORDMARK GOES HOME");
  await p.evaluate(() => { window.__noSession = false; S.onboarded = true; $("#onb").classList.remove("on"); go("chats"); openChat("u7"); });
  await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelector("#b-home").click());
  await p.waitForTimeout(300);
  const home = await p.evaluate(() => ({ chat: document.querySelector("#chat").classList.contains("on"),
    feedTab: document.querySelector('nav button[data-v="feed"]').classList.contains("on") }));
  ok(!home.chat && home.feedTab, "tapping Jammy in the top corner closes what's open and shows the feed", JSON.stringify(home));

  console.log("\n8. DELETING A MESSAGE YOU SENT");
  await p.evaluate(() => { document.querySelector("#ch-back") && document.querySelector("#chat").classList.contains("on") && document.querySelector("#ch-back").click(); go("chats"); openChat("u7"); });
  await p.waitForTimeout(700);
  const bubbles = () => p.evaluate(() => [...document.querySelectorAll("#ch-msgs .msg .mtext")].map(x => x.textContent));
  ok((await bubbles()).some(t => /already happ/.test(t)), "(your message is on screen)", (await bubbles()).join(" | "));
  /*  Somebody else's message offers nothing. */
  await p.evaluate(() => [...document.querySelectorAll("#ch-msgs .msg.them")].pop().click());
  /*  ...except Report (51_moderation.sql): never Delete. */
  ok(await p.evaluate(() => { const m = document.querySelector("#ch-msgs .mact"); return !m || (!/Delete/.test(m.textContent) && /Report/.test(m.textContent)); }),
     "tapping THEIR message offers Report, never delete");
  await p.evaluate(() => [...document.querySelectorAll("#ch-msgs .msg.them")].pop().click());
  /*  Yours does. */
  await p.evaluate(() => document.querySelector("#ch-msgs .msg.me .mtext").click());
  ok(await p.evaluate(() => !!document.querySelector("#ch-msgs .mact .mdel")), "tapping YOUR message shows Delete under it");
  await p.evaluate(() => document.querySelector("#ch-msgs .mact .mdel").click());
  const ask = await p.evaluate(() => document.querySelector("#ch-msgs .mact").textContent.replace(/\s+/g, " ").trim());
  ok(/Delete for everyone\?/.test(ask) && /Cancel/.test(ask), "it asks first, on the spot: Delete for everyone?", ask);
  ok(!(await p.evaluate(() => window.__deleted || [])).length, "and nothing is deleted yet");
  await p.evaluate(() => document.querySelector("#ch-msgs .mact .mno").click());
  ok(await p.evaluate(() => !document.querySelector("#ch-msgs .mact")) && (await bubbles()).some(t => /already happ/.test(t)),
     "Cancel leaves it alone");
  await p.evaluate(() => document.querySelector("#ch-msgs .msg.me .mtext").click());
  await p.evaluate(() => document.querySelector("#ch-msgs .mact .mdel").click());
  await p.evaluate(() => document.querySelector("#ch-msgs .mact .myes").click());
  await p.waitForTimeout(400);
  ok(JSON.stringify(await p.evaluate(() => window.__deleted)) === '["m1"]', "Delete removes exactly that message on the server",
     JSON.stringify(await p.evaluate(() => window.__deleted)));
  ok(!(await bubbles()).some(t => /already happ/.test(t)), "and it is gone from the conversation", (await bubbles()).join(" | "));
  ok(!(await p.evaluate(() => (S.threads["u7"] || []).some(m => m.id === "m1"))), "and from what this phone keeps");
  /*  A link in your own message still opens - a tap on it is not a
      tap on the bubble. */
  await p.evaluate(() => { S.threads["u7"].push({ f: "me", t: "look www.example.com/x", at: new Date().toISOString(), id: "m9" }); renderMsgs(); });
  await p.evaluate(() => { const a = [...document.querySelectorAll("#ch-msgs .msg.me a")].pop(); a.addEventListener("click", e => e.preventDefault()); a.click(); });
  ok(await p.evaluate(() => !document.querySelector("#ch-msgs .mact")), "tapping a link in your message opens the link, not Delete");
  /*  The other person deletes one of theirs while you are looking. */
  await p.evaluate(() => window.__sub && window.__sub.onDel && window.__sub.onDel("m3"));
  await p.waitForTimeout(300);
  ok(!(await bubbles()).some(t => /see you at 8 then/.test(t)), "a message the other person deletes disappears from your screen too",
     (await bubbles()).join(" | "));

  ok(errors.length === 0, "nothing threw", errors.join(" | "));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})();
