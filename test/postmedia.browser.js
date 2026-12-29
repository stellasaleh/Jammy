/*  A picture in a post, from the phone to the feed and back.

    Sophia attached a photo to a post and the picture did not come
    through. jsdom cannot answer this one — it has no canvas, no
    image decoding and no object URLs, so the whole attach pipeline
    (shrinkImage -> clipPut -> upload) is invisible to app.test.js.
    This runs the real thing in a real browser with a real PNG.

    It watches the two halves separately, because they fail
    differently:

      1. composing   — does the blob reach the server at all, and
                       does the path that comes back reach add_post?
      2. rendering   — does a post that HAS a media_path draw a
                       picture, with the server's URL?
*/
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const PORT = 8137;

let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); }
                          else { fail++; console.log("  ✗ " + w + (e ? "\n      " + e : "")); } };

/*  A real 8x8 red PNG. The app decodes it, draws it to a canvas and
    re-encodes it, so it has to be a picture a browser will actually
    accept — a handful of random bytes would fail for the wrong
    reason and the test would pass while the app was broken. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAHElEQVQoz2P8z8Dwn4GB" +
  "gYGRgYGBgYGBgYGBgQEAHgwD/2YQK9QAAAAASUVORK5CYII=", "base64");

const FAKE = `
window.__calls=[]; window.__sent={};
const ok=(d)=>Promise.resolve({data:d,error:null});
const me={id:"u1",display_name:"Sophia Saleh",handle:"sophia",city:"Boston",
  instruments:["Guitar"],genres:["Indie"],looking_for:"Form a band",bio:"hi",
  photo_path:null,rehearsal_days:[],has_location:true,remote_ok:true,is_banned:false,
  terms_agreed_at:new Date().toISOString()};
window.__feed=[];
window.__api={
  sb:{ rpc:(n,a)=>{ window.__calls.push("rpc:"+n);
        if(n==="add_post"){ window.__sent.addPost=a; return ok("newpost"); }
        if(n==="edit_post"){ window.__sent.editPost=a; return ok(true); }
        if(n==="my_posts"||n==="posts_by")return ok([]);
        return ok([]); }, functions:{invoke:()=>ok(null)} },
  auth:{ session:()=>ok({session:{access_token:"x"}}), signOut:()=>ok({}), onChange:()=>{},
         sendEmailCode:()=>ok({}), verifyEmail:()=>ok({}) },
  profile:{ mine:()=>ok(me), get:()=>ok(null), create:()=>ok(me), update:(p)=>ok(Object.assign({},me,p)),
            setLocation:()=>ok({}), photoUrl:p=>p?"/_m/"+p:null,
            setPhoto:()=>ok({photo_path:null}), clearPhoto:()=>ok({photo_path:null}),
            setBandPhoto:()=>ok({}), clearBandPhoto:()=>ok({}) },
  discover:{ find:()=>ok([]), swipe:()=>ok([{matched:false}]), connections:()=>ok([]),
             requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok([]) },
  chat:{ list:()=>ok([]), messages:()=>ok([]), send:()=>ok({}), dmWith:()=>ok("c1"),
         bandConversation:()=>ok("c2"), subscribe:()=>({}), unsubscribe:()=>{},
         watchPosts:()=>({}), markRead:()=>ok({}), people:()=>ok([]) },
  feed:{ posts:()=>ok(window.__feed),
         /*  The real one returns {data: path}. It must, or the app
             writes the wrong thing into the row. */
         upload:(blob,kind)=>{ window.__calls.push("upload:"+kind+":"+(blob&&blob.size));
           window.__sent.uploadType=blob&&blob.type;
           return ok("u1/posts/abc.jpg"); },
         mediaUrl:p=>p?"/_m/"+p:null,
         comments:()=>ok([]), comment:()=>ok({}), deleteComment:()=>ok({}),
         subscribeComments:()=>({}), like:()=>ok([{like_count:1}]), likers:()=>ok([]),
         post:()=>ok({}), remove:()=>ok(null),
         /*  Records what the APP hands the facade. api.js's own
             mapping onto the edit_post RPC is checked separately,
             against its source, so the two cannot drift apart
             without something failing. */
         edit:(id,patch)=>{ window.__calls.push("feed.edit:"+id);
           window.__sent.editPost={id:id,patch:patch};
           /*  A real edit_post() WRITES. A fake that takes the call
               and changes nothing would let the app reload the old
               wording and look broken for the wrong reason — and
               worse, would hide a reload that never happened. */
           const row=window.__feed.find(f=>f.id===id);
           if(row){ row.body=patch.body; row.fields=patch.fields||{};
                    row.edited_at=new Date().toISOString(); }
           return ok(true); } },
  bands:{ mine:()=>ok([{id:"b1",name:"The Flamingos",avatar_path:null,
            about:"",city:"Boston",member_count:3,is_member:true,role:"member",
            genres:["Indie"],instruments:[],photo_path:null,created_at:null,
            owner_id:"u1",slug:"the-flamingos"}]), roster:()=>ok([]), schedule:()=>ok([]), create:()=>ok("b1"),
          join:()=>ok(true), leave:()=>ok(true), addEvent:()=>ok("e1"), cancelEvent:()=>ok(true),
          schedule_mine:()=>ok([]), gigsNearMe:()=>ok([]), page:()=>ok([]), askToJoin:()=>ok("s"),
          requests:()=>ok([]), requestCount:()=>ok(0), answerRequest:()=>ok(true),
          removeMember:()=>ok(true), media:()=>ok([]),
          /*  The invite side. 29_band_invites.sql wrote these and
              nothing in the app ever called them, so a band could be
              asked to join but could never ask anybody. */
          invite:(b,who,inst,role,note)=>{ window.__sent.invite={band:b,who:who,note:note};
            window.__calls.push("invite:"+b+":"+who); return ok("invited"); },
          invites:()=>ok(window.__invites||[]),
          inviteCount:()=>ok((window.__invites||[]).length),
          answerInvite:(id,yes)=>{ window.__sent.answer={id:id,yes:yes};
            window.__calls.push("answerInvite:"+id+":"+yes);
            window.__invites=[]; return ok(true); },
          withdrawInvite:()=>ok(true) },
  clips:{ send:()=>ok({id:"m1"}), url:p=>ok({signedUrl:"/_m/"+p}) },
  find:{ people:(q)=>{ window.__calls.push("search:"+q);
           return ok([{id:"u9",display_name:"Hasan Oro",handle:"hasan",city:"Boston",
             instruments:["Bass"],genres:["Jazz"],looking_for:"",bio:"",photo_path:null}]); },
         bands:()=>ok([]) },
  radio:{ chart:()=>ok([]), logPlay:()=>ok(null), upload:()=>ok({id:"t9"}),
          url:p=>p?"/_m/"+p:null, mine:()=>ok([]), of:()=>ok([]), removeTrack:()=>ok(true) },
  account:{ export:()=>ok({}), remove:()=>ok({}) },
  safety:{ block:()=>ok({}), unblock:()=>ok({}), report:()=>ok({}), disconnect:()=>ok({}), blocked:()=>ok([]) },
};
window.JammyAPI=window.__api;
window.JAMMY_LIVE=true;
`;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png",
                ".css": "text/css", ".webmanifest": "application/manifest+json" };

(async () => {
  const srv = http.createServer((req, res) => {
    const u = req.url.split("?")[0];
    if (u === "/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE); return; }
    if (u.startsWith("/_m/") && u.endsWith(".mp4")) {
      fs.readFile(path.join(__dirname, "fixtures", "withsound.mp4"), (e, d) => {
        if (e) { res.writeHead(404); res.end("no"); return; }
        res.writeHead(200, { "Content-Type": "video/mp4" }); res.end(d);
      });
      return;
    }
    if (u === "/shot.png" || u.startsWith("/_m/")) {
      res.writeHead(200, { "Content-Type": "image/png" }); res.end(PNG); return;
    }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(u)] || "text/plain" });
      res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false}))}catch(e){}`);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => { if (!/TUNNEL|fonts\./.test(e.message)) errors.push(e.message); });

  await page.goto(`http://localhost:${PORT}/index.html`);
  await page.waitForTimeout(1100);
  ok(errors.length === 0, "the app opens with no errors" + (errors[0] ? " — " + errors[0] : ""));

  /* ---------------------------------------------------------- */
  console.log("\n1. ATTACHING A PHOTO");

  await page.evaluate(() => composerForm("note", null));
  await page.waitForTimeout(250);

  await page.setInputFiles("#cp-file", { name: "shot.png", mimeType: "image/png", buffer: PNG });
  /* shrinkImage decodes, draws and re-encodes — give it the time a
     real phone would take, but wait on the RESULT, not a guess. */
  await page.waitForFunction(
    () => !!document.querySelector("#cp-preview .pmedia"),
    null, { timeout: 6000 }).catch(() => {});

  const attached = await page.evaluate(() => {
    const prev = document.querySelector("#cp-preview .pmedia img");
    return { shown: !!prev, src: prev ? prev.getAttribute("src").slice(0, 12) : null };
  });
  ok(attached.shown, "the picture appears in 'How it will look'",
     "no <img> inside the preview card — the attach pipeline dropped it");

  /* ---------------------------------------------------------- */
  console.log("\n2. POSTING IT");

  await page.evaluate(() => { document.querySelector("#cp-text").value = "sound check";
    document.querySelector("#cp-text").dispatchEvent(new Event("input", { bubbles: true })); });
  await page.click("#cp-go");
  await page.waitForTimeout(900);

  const sent = await page.evaluate(() => ({
    calls: window.__calls.filter((c) => /upload|add_post/.test(c)),
    post: window.__sent.addPost || null,
    type: window.__sent.uploadType || null,
  }));

  ok(sent.calls.some((c) => c.startsWith("upload:photo:")),
     "the file is uploaded to storage first",
     "calls: " + JSON.stringify(sent.calls));
  ok(/^image\//.test(sent.type || ""),
     `it is uploaded as an image (${sent.type})`,
     "the bucket rejects anything whose content type is not on its list");
  ok(sent.post && sent.post.p_media_path === "u1/posts/abc.jpg",
     "and the stored path is written into the post row",
     "add_post got p_media_path = " + JSON.stringify(sent.post && sent.post.p_media_path));

  /* ---------------------------------------------------------- */
  console.log("\n2b. A PHOTO THAT ARRIVES WITH NO TYPE AT ALL");
  {
    /*  A File picked from the library on iOS, or handed over by a
        cloud drive, can arrive with type "". The old gate read only
        the type, matched neither "image/" nor "video/", and told
        somebody holding a photograph that it was not a photograph.

        This CANNOT be driven through the file input: Chromium fills
        the type in from the extension, so setInputFiles with an
        empty mimeType still produces image/heic and the test passes
        whether the bug is there or not. It was written that way
        first and proved nothing. attachFile is called directly with
        a File that really has no type. */
    const r = await page.evaluate(async () => {
      const bytes = await (await fetch("/shot.png")).arrayBuffer();
      const f = new File([bytes], "IMG_4021.HEIC", {});      /* type: "" */
      if (f.type !== "") return { skip: "browser assigned type " + f.type };
      document.querySelector("#toast").textContent = "";
      const m = await attachFile(f);
      return { kind: m && m.kind, toast: document.querySelector("#toast").textContent || "" };
    });
    ok(!r.skip && r.kind === "photo",
       "a photo with no content type is still taken as a photo",
       r.skip || ("attachFile returned " + JSON.stringify(r.kind) + "; toast: " + r.toast));
    ok(!r.skip && !/isn't a photo/i.test(r.toast),
       "and nobody is told their photograph is not a photograph",
       r.skip || ("toast: " + r.toast));
  }

  /* ---------------------------------------------------------- */
  console.log("\n3. AND IT COMES BACK");

  await page.evaluate(() => {
    window.__feed = [{ id: "f9", author_id: "u5", body: "sound check", tag: "note",
      track_id: null, media_path: "u1/posts/abc.jpg", fields: {},
      created_at: new Date().toISOString(), like_count: 0, comment_count: 0,
      author_name: "Sophia Saleh", author_handle: "sophia", author_city: "Boston",
      author_photo: null, liked_by_me: false, mine: true }];
    feedCursor = null; feedEnd = false; LIVEPOSTS = [];
    return loadFeed();
  });
  await page.waitForTimeout(700);

  const drawn = await page.evaluate(() => {
    const img = document.querySelector("#feed .pmedia img");
    if (!img) return { shown: false };
    return { shown: true, src: img.getAttribute("src"),
             loaded: img.complete && img.naturalWidth > 0 };
  });
  ok(drawn.shown, "a post with a picture draws one",
     "no <img> in the feed card, though the row carried a media_path");
  ok(drawn.src === "/_m/u1/posts/abc.jpg",
     "pointed at the stored file, so it is the same picture on every device",
     "src was " + drawn.src);
  ok(drawn.loaded === true, "and the picture actually loads",
     "the <img> is there but the browser could not fetch or decode it");

  /* ---------------------------------------------------------- */
  console.log("\n4. EDITING A POST THAT IS ALREADY UP");
  {
    /*  Stella: "you should have the option to edit posts and it
        immediately disappeared."

        The option was there and the edit was not. Save ran
        findIndex over S.posts — the signed-out demo's array — so a
        real post was never found, never written, never sent, and
        renderFeed() redrew the server's unchanged copy over the
        top. No error anywhere. */
    await page.evaluate(() => {
      const post = LIVEPOSTS.find(p => p.id === "f9");
      openComposer(post);
    });
    await page.waitForTimeout(350);

    const opened = await page.evaluate(() => {
      const t = document.querySelector("#cp-text");
      return { open: !!t, text: t ? t.value : null,
               button: (document.querySelector("#cp-go") || {}).textContent };
    });
    ok(opened.open && opened.text === "sound check",
       "Edit reopens the post with its own words in it",
       JSON.stringify(opened));
    ok(opened.button === "Save changes",
       "and the button says Save changes, not Post to the feed");

    await page.evaluate(() => {
      const t = document.querySelector("#cp-text");
      t.value = "sound check — moved to Thursday";
      t.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.click("#cp-go");
    await page.waitForTimeout(600);

    const after = await page.evaluate(() => ({
      sent: window.__sent.editPost || null,
      shown: (document.querySelector("#feed") || {}).textContent || "",
    }));

    ok(!!after.sent, "saving sends the edit to the database",
       "nothing reached the server — this is the bug, unchanged");
    ok(after.sent && after.sent.patch && after.sent.patch.body === "sound check — moved to Thursday",
       "with the new wording",
       "server got: " + JSON.stringify(after.sent && after.sent.patch));
    ok(after.sent && after.sent.id === "f9",
       "against the right post");
    ok(/moved to Thursday/.test(after.shown),
       "and the feed shows the change rather than reverting",
       "the feed still reads: " + after.shown.slice(0, 80));
  }

  /* ---------------------------------------------------------- */
  console.log("\n5. TAPPING A PROFILE PICTURE");
  {
    /*  Stella: "when you tap a profile picture it should enlarge a
        little like in instagram or linkedin so you can view it
        better."

        It must open ABOVE the profile, not inside the sheet the
        profile is already using — otherwise closing the photo
        leaves you nowhere. */
    await page.evaluate(() => {
      document.querySelector("#sheet").classList.remove("on");
      openProfile("u5");
    });
    await page.waitForTimeout(250);

    const noPhoto = await page.evaluate(() =>
      !!document.querySelector("#sheetbody .avzoom"));
    ok(noPhoto === false,
       "somebody with no photo has nothing to enlarge, so nothing pretends to");

    /* now one who does have a picture */
    await page.evaluate(() => {
      document.querySelector("#sheet").classList.remove("on");
      window.__person = { id: "u7", name: "Hasan Oro", handle: "@hasan", city: "Boston",
        role: "Bass", genres: ["Jazz"], bio: "Low end.", want: "", infl: "", avail: "",
        instruments: ["Bass"], photo: "u7/avatar/h.jpg", tracks: [], tracksLoaded: true };
      const was = window.personOr;
      window.personOr = () => window.__person;
      openProfile("u7");
      window.personOr = was;
    });
    await page.waitForTimeout(250);

    const btn = await page.evaluate(() => {
      const b = document.querySelector("#sheetbody .avzoom");
      return b ? { has: true, src: b.dataset.zoom } : { has: false };
    });
    ok(btn.has, "a profile picture is tappable when there is a real photo");

    await page.click("#sheetbody .avzoom");
    await page.waitForTimeout(220);

    const zoom = await page.evaluate(() => {
      const o = document.querySelector(".photozoom");
      if (!o) return { open: false };
      const img = o.querySelector("img");
      const r = img.getBoundingClientRect();
      return { open: true, w: Math.round(r.width),
               sheetStillThere: document.querySelector("#sheet").classList.contains("on") };
    });
    ok(zoom.open, "tapping it opens the photo larger");
    ok(zoom.w > 150, `and it is actually bigger (${zoom.w}px wide, from 64)`);
    ok(zoom.sheetStillThere,
       "with the profile still open underneath, so closing lands you back on it");

    await page.click(".photozoom");
    await page.waitForTimeout(200);
    ok(await page.evaluate(() => !document.querySelector(".photozoom")),
       "and a tap closes it again");
  }

  /* ---------------------------------------------------------- */
  console.log("\n6. A PHOTO POSTED ON BEHALF OF A BAND");
  {
    /*  Stella: "sophia tried to post a photo on behalf of the
        flamingos and the photo didn't post."

        Two things have to survive together here: the picture AND
        the band. Posting as a band redraws the "Post as" row while
        a photo is already attached, so this checks the attachment
        is still there afterwards and that BOTH reach the server on
        the same call. */
    await page.evaluate(() => {
      const w = document.querySelector(".photozoom"); if (w) w.remove();
      document.querySelector("#sheet").classList.remove("on");
      window.__sent.addPost = null; window.__calls.length = 0;
    });
    await page.evaluate(() => composerForm("note", null));
    await page.waitForTimeout(400);

    ok(await page.locator("#cp-asbox [data-as='b1']").count() > 0,
       "the composer offers posting as The Flamingos",
       "no band chip — myBands() never reached the picker");

    await page.setInputFiles("#cp-file", { name: "flyer.png", mimeType: "image/png", buffer: PNG });
    await page.waitForFunction(
      () => !!document.querySelector("#cp-preview .pmedia"),
      null, { timeout: 6000 }).catch(() => {});
    ok(await page.locator("#cp-mediaprev .attached").count() > 0,
       "the photo attaches");

    /* now choose the band, with the photo already on */
    await page.click("#cp-asbox [data-as='b1']");
    await page.waitForTimeout(300);
    ok(await page.locator("#cp-mediaprev .attached").count() > 0,
       "and it is STILL attached after choosing the band",
       "choosing the band threw the photo away");

    await page.evaluate(() => { const t = document.querySelector("#cp-text");
      t.value = "come to our gig"; t.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.click("#cp-go");
    await page.waitForTimeout(900);

    const sent = await page.evaluate(() => ({
      post: window.__sent.addPost || null,
      calls: window.__calls.filter((c) => /upload|add_post/.test(c)),
    }));
    ok(sent.post, "the post reaches the server",
       "calls: " + JSON.stringify(sent.calls));
    ok(sent.post && sent.post.p_band_id === "b1",
       "as the band",
       "p_band_id = " + JSON.stringify(sent.post && sent.post.p_band_id));
    ok(sent.post && sent.post.p_media_path === "u1/posts/abc.jpg",
       "WITH the photo on it",
       "p_media_path = " + JSON.stringify(sent.post && sent.post.p_media_path) +
       " — the band post went up without the picture");

    /*  AND IT COMES BACK.

        Everything above only watches what LEAVES the phone. Stella:
        "when she posted it as Flamingos Band, it disappeared" — so
        the half that matters is the round trip. The row is fed back
        exactly as feed_page() returns one for a band post, and the
        card has to survive being drawn from it. */
    await page.evaluate(() => {
      window.__feed = [{ id: "fb1", author_id: "u1", body: "come to our gig",
        tag: "note", track_id: null, media_path: "u1/posts/abc.jpg", fields: {},
        created_at: new Date().toISOString(), like_count: 0, comment_count: 0,
        author_name: "Sophia Saleh", author_handle: "sophia", author_city: "Boston",
        author_photo: null, liked_by_me: false, mine: true,
        band_id: "b1", band_name: "The Flamingos", band_avatar: null,
        edited_at: null }];
      feedCursor = null; feedEnd = false; LIVEPOSTS = [];
      return loadFeed();
    });
    await page.waitForTimeout(800);

    const back = await page.evaluate(() => {
      const card = document.querySelector("#feed .post");
      if (!card) return { card: false, feedText: (document.querySelector("#feed")||{}).textContent || "" };
      const img = card.querySelector(".pmedia img");
      return { card: true,
               says: card.textContent.slice(0, 80),
               band: /Flamingos/.test(card.textContent),
               img: !!img,
               src: img ? img.getAttribute("src") : null,
               loaded: img ? (img.complete && img.naturalWidth > 0) : false };
    });
    ok(back.card, "the band's post is in the feed when it comes back",
       "nothing rendered — feed reads: " + (back.feedText || "").slice(0, 100));
    ok(back.band, "under the band's name", "card says: " + back.says);
    ok(back.img, "and it still has the photo on it",
       "the card drew with no picture — this is what Sophia saw");
    ok(back.src === "/_m/u1/posts/abc.jpg",
       "pointed at the stored file", "src was " + back.src);
    ok(back.loaded === true, "and the picture loads");
  }

  /* ---------------------------------------------------------- */
  /* ---------------------------------------------------------- */
  console.log("\n6b. A VIDEO IN THE FEED, SEEN BY SOMEBODY ELSE");
  {
    /*  Posting a video worked. Watching one worked. SEEING one in
        the feed did not, unless you were the person who posted it.

        The poster frame was drawn onto a canvas and kept as a data:
        URL for the preview, and it never left the phone. The card
        then chose its thumbnail like this:

            m.poster || (m.kind !== "video" ? m.url : null)

        A photo falls back to its own URL. A video deliberately does
        not — you cannot point an <img> at an mp4 — so for every
        viewer who was not the author, both branches came back null
        and the card drew the generic gradient instead.

        Every video on Jammy was a blank coloured square to everyone
        else. This feeds back a row the way feed_page() now returns
        one, from somebody ELSE's point of view (mine: false), and
        the card has to show the real frame. */
    await page.evaluate(() => {
      window.__feed = [{ id: "fv1", author_id: "u9", body: "take a listen",
        tag: "note", track_id: null,
        media_path: "u9/posts/v.mp4", poster_path: "u9/posts/v.jpg",
        fields: {}, created_at: new Date().toISOString(),
        like_count: 0, comment_count: 0,
        author_name: "Hasan Oro", author_handle: "hasan", author_city: "Boston",
        author_photo: null, liked_by_me: false, mine: false,
        band_id: null, band_name: null, band_avatar: null, edited_at: null }];
      feedCursor = null; feedEnd = false; LIVEPOSTS = [];
      return loadFeed();
    });
    await page.waitForTimeout(800);

    const vid = await page.evaluate(() => {
      const card = document.querySelector("#feed .post");
      if (!card) return { card: false };
      const img = card.querySelector(".pmedia img");
      return { card: true,
               img: !!img,
               src: img ? img.getAttribute("src") : null,
               gradient: !!card.querySelector(".pmedia .noposter"),
               play: !!card.querySelector(".vplay") };
    });
    ok(vid.card, "somebody else's video post renders");
    ok(vid.img && !vid.gradient,
       "with a real still frame, not the gradient placeholder",
       "this is what every video looked like to everyone but its author");
    ok(vid.src === "/_m/u9/posts/v.jpg",
       "pointed at the uploaded frame", "src was " + vid.src);
    ok(vid.play, "and it still says it is a video");

    /*  Stella: "When someone posts a video and you click on it,
        instead of playing in its own frame it plays in a different
        popped up window." Tapping it now plays it right there. */
    const box0 = await page.evaluate(() => { const r = document.querySelector("#feed .pmedia").getBoundingClientRect(); return { w: r.width, h: r.height }; });
    await page.click("#feed .pmedia");
    await page.waitForFunction(() => { const v = document.querySelector("#feed .pmedia video"); return v && v.currentTime > 0.2; }, null, { timeout: 8000 }).catch(() => {});
    const inl = await page.evaluate(() => {
      const pm = document.querySelector("#feed .pmedia"), v = pm && pm.querySelector("video");
      const r = pm.getBoundingClientRect();
      return { video: !!v, playing: !!(v && !v.paused && v.currentTime > 0.2), inline: !!(v && v.hasAttribute("playsinline")),
               controls: !!(v && v.controls), sheet: document.querySelector("#sheet").classList.contains("on"),
               w: r.width, h: r.height, src: v ? v.getAttribute("src") : "", poster: v ? v.getAttribute("poster") : "" };
    });
    ok(inl.video && inl.playing, "tapping the video plays it inside the post", JSON.stringify(inl));
    ok(!inl.sheet, "with no pop-up window over the feed");
    ok(inl.inline && inl.controls, "in place on an iPhone too, with its own controls");
    ok(Math.abs(inl.w - box0.w) < 1 && Math.abs(inl.h - box0.h) < 1, "and the frame keeps its size", JSON.stringify({ before: box0, after: { w: inl.w, h: inl.h } }));
    ok(inl.src === "/_m/u9/posts/v.mp4" && inl.poster === "/_m/u9/posts/v.jpg", "playing the posted file, starting from its still frame", JSON.stringify(inl));

    /*  Tapping its controls must not start it over or open anything. */
    await page.click("#feed .pmedia video");
    await page.waitForTimeout(300);
    ok(await page.evaluate(() => document.querySelectorAll("#feed .pmedia video").length === 1 && !document.querySelector("#sheet").classList.contains("on")),
       "tapping the playing video doesn't open anything else");

    /*  Something else redrawing the feed - a like, a new post - must
        not cut the video off. */
    const t1 = await page.evaluate(async () => {
      const v = document.querySelector("#feed .pmedia video"); if (v.paused) await v.play().catch(() => {});
      const el = v; renderFeed();
      const again = document.querySelector("#feed .pmedia video");
      return { same: again === el, paused: again ? again.paused : true };
    });
    await page.waitForTimeout(300);
    ok(t1.same && !(await page.evaluate(() => document.querySelector("#feed .pmedia video").paused)), "and it keeps playing when the feed redraws", JSON.stringify(t1));

    /*  Scrolled away, it pauses instead of playing to nobody. */
    await page.evaluate(() => go("radio"));
    await page.waitForTimeout(600);
    ok(await page.evaluate(() => document.querySelector("#feed .pmedia video").paused), "leaving the feed pauses it");
    await page.evaluate(() => go("feed"));
    await page.waitForTimeout(300);

    /*  A photo still opens bigger, the way it did. */
    await page.evaluate(() => {
      window.__feed = [{ id: "fp1", author_id: "u9", body: "the room", tag: "note", track_id: null,
        media_path: "u9/posts/p.jpg", fields: {}, created_at: new Date().toISOString(), like_count: 0, comment_count: 0,
        author_name: "Hasan Oro", author_handle: "hasan", author_city: "Boston", author_photo: null, liked_by_me: false, mine: false,
        band_id: null, band_name: null, band_avatar: null, edited_at: null }];
      feedCursor = null; feedEnd = false; LIVEPOSTS = []; return loadFeed();
    });
    await page.waitForTimeout(700);
    await page.click("#feed .pmedia");
    await page.waitForTimeout(500);
    ok(await page.evaluate(() => document.querySelector("#sheet").classList.contains("on") && !!document.querySelector("#mv-stage img")),
       "a photo still opens bigger when you tap it");
    await page.evaluate(() => document.querySelector("#sheet").classList.remove("on"));

    /*  A post made before the poster existed must not break. Every
        video posted up to today has no poster_path at all. */
    await page.evaluate(() => {
      window.__feed = [{ id: "fv2", author_id: "u9", body: "older one",
        tag: "note", track_id: null, media_path: "u9/posts/old.mp4",
        fields: {}, created_at: new Date().toISOString(),
        like_count: 0, comment_count: 0,
        author_name: "Hasan Oro", author_handle: "hasan", author_city: "Boston",
        author_photo: null, liked_by_me: false, mine: false,
        band_id: null, band_name: null, band_avatar: null, edited_at: null }];
      feedCursor = null; feedEnd = false; LIVEPOSTS = [];
      return loadFeed();
    });
    await page.waitForTimeout(700);
    const old = await page.evaluate(() => {
      const card = document.querySelector("#feed .post");
      return { card: !!card, play: !!(card && card.querySelector(".vplay")) };
    });
    ok(old.card && old.play,
       "and a video posted before today still draws, frame or no frame",
       "older posts have no poster_path and must keep working");
  }

  console.log("\n7. A PHONE WHERE IndexedDB DOES NOT WORK");
  {
    /*  This is the one that cost Sophia her post.

        A photo lived only in IndexedDB between attaching it and
        pressing Post. clipPut() reports a failed write by returning
        false, and attachFile ignored it — so the preview appeared
        (its thumbnail is a data: URL held in memory, nothing to do
        with the database) and the post was refused at the very last
        step with "Couldn't read that file".

        IndexedDB fails for ordinary reasons on a phone: private
        browsing, storage pressure, Safari evicting site data. None
        of them should stop a photo reaching the server, because the
        file is going there anyway.

        Here the database is broken outright, the way it is for
        somebody in a private window. */
    await page.evaluate(() => {
      document.querySelector("#sheet").classList.remove("on");
      /*  idb() memoises its connection in idbP, so replacing
          window.indexedDB alone changes nothing once a connection
          has been opened — the first version of this check did
          exactly that and passed with the fix removed. The cached
          handle has to go too. */
      idbP = null;
      /*  window.indexedDB is a read-only accessor — a plain
          assignment to it silently does nothing, which is why an
          earlier version of this check still passed with the fix
          removed. It has to be redefined. */
      Object.defineProperty(window, "indexedDB", {
        configurable: true,
        get() { return { open() { throw new Error("no indexeddb here"); } }; },
      });
      window.__sent.addPost = null; window.__calls.length = 0;
    });
    await page.evaluate(() => composerForm("note", null));
    await page.waitForTimeout(400);

    await page.setInputFiles("#cp-file", { name: "flyer.png", mimeType: "image/png", buffer: PNG });
    await page.waitForFunction(
      () => !!document.querySelector("#cp-mediaprev .attached"),
      null, { timeout: 6000 }).catch(() => {});
    ok(await page.locator("#cp-mediaprev .attached").count() > 0,
       "the photo still attaches with no database to put it in");

    await page.evaluate(() => { const t = document.querySelector("#cp-text");
      t.value = "flyer for saturday"; t.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.click("#cp-go");
    await page.waitForTimeout(1000);

    const out = await page.evaluate(() => ({
      post: window.__sent.addPost || null,
      uploaded: window.__calls.some((c) => c.startsWith("upload:photo:")),
      toast: document.querySelector("#toast").textContent || "",
      sheetOpen: document.querySelector("#sheet").classList.contains("on"),
    }));
    ok(out.uploaded, "the file is still uploaded",
       "toast: " + out.toast);
    ok(out.post && out.post.p_media_path === "u1/posts/abc.jpg",
       "and the post goes up WITH the photo on it",
       "p_media_path = " + JSON.stringify(out.post && out.post.p_media_path) +
       " · toast: " + out.toast);
    /*  Matches the old wording AND the new one. Checking only for
        the exact old sentence let this pass while the post was being
        refused for the same reason under a different name. */
    ok(!/couldn't read|isn't available|attach it again/i.test(out.toast),
       "nobody is told their photo could not be read",
       "toast: " + out.toast);
    ok(!out.sheetOpen, "and the composer closes, because it worked");
  }

  /* ---------------------------------------------------------- */
  console.log("\n8. INVITING SOMEBODY TO A BAND");
  {
    /*  Stella: "make it possible for people to invite other people
        to bands so that bands are exclusive, and not anyone can
        just say that they are in a band."

        Asking to join was already gated — 17_gigs.sql made
        join_band() file a request instead of adding you — so nobody
        could walk in uninvited. The missing half was the band
        reaching OUT. 29_band_invites.sql had the whole server side
        and NOTHING in the app called any of it. */
    await page.evaluate(() => {
      document.querySelector("#sheet").classList.remove("on");
      window.__sent = {}; window.__calls.length = 0;
      BANDBY.b1 = { id: "b1", name: "The Flamingos", avatar_path: null, city: "Boston" };
      openBandInvite(BANDBY.b1);
    });
    await page.waitForTimeout(300);

    ok(await page.locator("#bi-q").count() > 0, "the invite sheet opens");
    ok(await page.evaluate(() => document.querySelector("#bi-go").disabled),
       "and will not send until somebody is picked");

    await page.fill("#bi-q", "has");
    await page.waitForFunction(
      () => document.querySelectorAll("#bi-list .crow").length > 0,
      null, { timeout: 4000 }).catch(() => {});
    ok(await page.locator("#bi-list .crow").count() > 0,
       "searching finds people",
       "nobody came back from search_people");

    await page.click("#bi-list .crow");
    await page.waitForTimeout(150);
    ok(!(await page.evaluate(() => document.querySelector("#bi-go").disabled)),
       "picking one arms the button");

    /* Stella, 29 Dec: the "Add a line (optional)" box is gone */
    ok(!(await page.locator("#bi-note").count()), "there is no extra line to fill in");
    await page.click("#bi-go");
    await page.waitForTimeout(500);

    const inv = await page.evaluate(() => window.__sent.invite || null);
    ok(!!inv, "the invitation is sent to the server",
       "nothing was sent");
    ok(inv && inv.band === "b1" && inv.who === "u9",
       "naming the band and the person",
       JSON.stringify(inv));
    ok(!(await page.evaluate(() => document.querySelector("#sheet").classList.contains("on"))),
       "and the sheet closes");
  }

  console.log("\n9. AND AN INVITATION YOU RECEIVE");
  {
    /*  An invitation is somebody asking for your time. It belongs
        where you go when you are thinking about bands, it has to say
        who asked, and saying no has to be as easy as saying yes. */
    await page.evaluate(() => {
      window.__invites = [{ invite_id: "iv1", band_id: "b1", band_name: "The Flamingos",
        band_avatar: null, band_city: "Boston", invited_by: "u5",
        inviter_name: "Sophia Saleh", instruments: [], role_label: null,
        note: "Thursdays at mine", created_at: new Date().toISOString() }];
      window.__sent = {};
      openBandList();
    });
    await page.waitForTimeout(600);

    const box = await page.evaluate(() => {
      const h = document.querySelector("#bl-invites");
      return { there: !!h, text: h ? h.textContent : "",
               join: !!(h && h.querySelector("[data-yes]")),
               no: !!(h && h.querySelector("[data-no]")) };
    });
    ok(box.there && /Flamingos/.test(box.text),
       "the invitation shows on the Bands screen",
       "invites box: " + (box.text || "(empty)").slice(0, 80));
    ok(/Sophia/.test(box.text), "saying who invited you");
    ok(/Thursdays at mine/.test(box.text), "and what they said");
    ok(box.join && box.no, "with both answers one tap away");

    await page.click("#bl-invites [data-yes]");
    await page.waitForTimeout(600);
    const ans = await page.evaluate(() => window.__sent.answer || null);
    ok(ans && ans.id === "iv1" && ans.yes === true,
       "Join answers the server",
       JSON.stringify(ans));
    ok(await page.evaluate(() =>
         !document.querySelector("#bl-invites [data-yes]")),
       "and the invitation clears once answered");
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
