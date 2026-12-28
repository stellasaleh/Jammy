/*  Ranked feed and paid promotions, in the app.

    Stella, 28 Dec: "do those adjustments to the feed, also adding in
    paid promotion advertisements which will take some form of
    priority without ruining or dominating the feed".

    The ranking itself is the database's job and is checked against a
    real Postgres in feedrank.pg.js. This checks the app's half: it
    asks for the ranked feed and keeps the server's order, pages with
    the server's cursor, falls back cleanly on a database that has not
    been updated, and places promotions by the rules. */
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.APP ? path.dirname(process.env.APP) : path.join(__dirname, "..", "www");
const PORT = 8141;
let pass = 0, fail = 0;
const ok = (c, w, e) => { if (c) { pass++; console.log("  ✓ " + w); }
                          else { fail++; console.log("  ✗ " + w + (e ? "\n      " + e : "")); } };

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
  feed:{ posts:(before,n,beforeId)=>{ window.__calls.push("feed.posts"); return ok(window.__feed); },
         ranked:(asOf,score,id,n,miles)=>{
           window.__calls.push("feed.ranked:"+JSON.stringify([asOf,score,id,n,miles]));
           if(window.__noRanked)return Promise.resolve({data:null,error:{code:"PGRST202",message:"Could not find the function public.feed_ranked"}});
           const rows=window.__ranked||[];
           let start=0;
           if(score!=null){ start=rows.findIndex(r=>r.id===id)+1; }
           return ok(rows.slice(start,start+(n||20)));
         },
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
  ads:{ amStaff:()=>ok(false), forFeed:(n)=>{ window.__calls.push("ads.forFeed:"+n); return ok(window.__ads||[]); },
        log:(id,kind)=>{ window.__calls.push("ads.log:"+kind+":"+id); return ok(true); } },
  safety:{ block:()=>ok({}), unblock:()=>ok({}), report:()=>ok({}), disconnect:()=>ok({}), blocked:()=>ok([]) },
};
window.JammyAPI=window.__api;
window.JAMMY_LIVE=true;
`;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webmanifest": "application/manifest+json" };

(async () => {
  const srv = http.createServer((req, res) => {
    const u = req.url.split("?")[0];
    if (u === "/api.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(FAKE); return; }
    fs.readFile(path.join(ROOT, u === "/" ? "index.html" : u), (e, d) => {
      if (e) { res.writeHead(404); res.end("no"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(u)] || "text/plain" }); res.end(d);
    });
  });
  await new Promise((r) => srv.listen(PORT, r));
  const browser = await chromium.launch();

  /*  30 posts in an order no clock would produce - the server's
      ranking - with times that would sort them differently. */
  const ROWS = `Array.from({length:30},(_,i)=>({id:"p"+String(i).padStart(2,"0"),author_id:"u"+(i%5+2),
    body:"post "+i, tag:i===4?"show":"note", track_id:null, media_path:null,
    fields:i===4?{venue:"The Middle East",when:"2027-01-11"}:{},
    created_at:new Date(Date.UTC(2027,0,10,12)-((i*37)%30)*3600e3).toISOString(),
    like_count:0, comment_count:0, author_name:"Person "+(i%5), author_handle:"p"+(i%5),
    author_city:"Boston", author_photo:null, liked_by_me:false, mine:false,
    band_id:null, band_name:null, band_avatar:null, edited_at:null, poster_path:null,
    lat:null, lng:null, place:null, miles:i%3===0?2.5:null, score:2000000000-i*1000, as_of:"2027-01-10T18:00:00Z"}))`;
  const ADS = `[
    {id:"ad-venue",headline:"Rooms by the hour",body:"Two rooms, full backline.",cta_label:"Book a room",cta_url:"https://example.com/book",image_path:null,sponsor:"Sound Museum",kind:"venue",shown_today:0},
    {id:"ad-brand",headline:"Strings, half price",body:"This week only.",cta_label:"Shop",cta_url:"https://example.com/shop",image_path:null,sponsor:"Guitar Shop",kind:"brand",shown_today:3},
    {id:"ad-bad",headline:"Bad link",body:"Should show without a button.",cta_label:"Click",cta_url:"javascript:alert(1)",image_path:null,sponsor:"Nobody",kind:"brand",shown_today:9}]`;

  const open = async (setup) => {
    const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
    await ctx.addInitScript(`try{localStorage.setItem("jammy:v1",JSON.stringify({onboarded:true,firstRun:false,filters:{radius:10}}))}catch(e){}`);
    await ctx.addInitScript(setup);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/index.html`);
    await page.waitForTimeout(1300);
    return { ctx, page, errors };
  };

  console.log("\n1. THE APP ASKS FOR THE RANKED FEED AND KEEPS ITS ORDER");
  let { ctx, page, errors } = await open(`window.__ranked=${ROWS};window.__ads=${ADS};`);
  await page.evaluate(() => { go("feed"); feedShown = 40; renderFeed(); });
  await page.waitForTimeout(400);
  const first = await page.evaluate(() => ({
    calls: window.__calls.filter(c => /^feed\.|^ads\./.test(c)),
    order: [...document.querySelectorAll("#feed .post:not(.ad) .ptxt")].map(p => p.textContent.trim()).slice(0, 20),
  }));
  const rankedCall = first.calls.find(c => c.startsWith("feed.ranked:"));
  ok(!!rankedCall, "the feed comes from the ranked function", JSON.stringify(first.calls));
  ok(rankedCall && JSON.parse(rankedCall.slice(12))[4] === 10, "with 'near' set to your Discover distance (10 miles here)", rankedCall);
  ok(!first.calls.includes("feed.posts"), "and not the old newest-first one");
  ok(first.order.slice(0, 20).join("|") === Array.from({ length: 20 }, (_, i) => "post " + i).join("|"),
     "posts appear in exactly the server's order, not re-sorted by time", first.order.join(", "));

  console.log("\n2. THE NEXT PAGE CARRIES THE SAME 'NOW' AND THE LAST SCORE");
  await page.evaluate(() => loadFeed(true));
  await page.waitForTimeout(300);
  const more = await page.evaluate(() => window.__calls.filter(c => c.startsWith("feed.ranked:")).map(c => JSON.parse(c.slice(12))));
  const p2 = more.find(c => c[1] != null);
  ok(p2 && p2[0] === "2027-01-10T18:00:00Z" && p2[1] === 2000000000 - 19 * 1000 && p2[2] === "p19",
     "page two asks from where page one ended, as of the same moment", JSON.stringify(more));
  const n = await page.evaluate(() => LIVEPOSTS.length);
  ok(n === 30, "and every post arrives once (30 of 30)", String(n));

  console.log("\n3. WHERE THE PAID PROMOTIONS GO");
  await page.evaluate(() => { feedShown = 40; renderFeed(); });
  await page.waitForTimeout(300);
  const layout = await page.evaluate(() => [...document.querySelectorAll("#feed > .post")].map(p =>
    p.classList.contains("ad") ? "AD:" + p.dataset.adid : "P"));
  const adAt = layout.map((x, i) => x.startsWith("AD") ? i : -1).filter(i => i >= 0);
  const postsBefore = adAt.map(i => layout.slice(0, i).filter(x => x === "P").length);
  console.log("      " + layout.map(x => x === "P" ? "·" : "A").join(""));
  ok(adAt.length > 0, "paid promotions appear in the feed", JSON.stringify(layout));
  ok(postsBefore[0] === 3, "the first one is guaranteed a high place: right after the third post", JSON.stringify(postsBefore));
  ok(postsBefore.every((n, i) => i === 0 || n - postsBefore[i - 1] >= 8), "after that, at most one per eight posts", JSON.stringify(postsBefore));
  ok(!layout.some((x, i) => x !== "P" && layout[i + 1] && layout[i + 1] !== "P"), "never two in a row");
  ok(layout[0] === "P" && layout[layout.length - 1] === "P", "never at the very top, never the last thing");
  const ads = layout.filter(x => x !== "P").length, posts = layout.filter(x => x === "P").length;
  ok(ads / (ads + posts) <= 0.12, `ads are a small share of the feed (${ads} of ${ads + posts})`);
  const seq = layout.filter(x => x !== "P");
  ok(seq[0] === "AD:ad-venue", "the least-shown ad today goes first", JSON.stringify(seq));
  const gaps = {}; let dup = false;
  layout.forEach((x, i) => { if (x === "P") return; const cnt = layout.slice(0, i).filter(y => y === "P").length;
    if (gaps[x] != null && cnt - gaps[x] < 16) dup = true; gaps[x] = cnt; });
  ok(!dup, "the same ad never comes back within sixteen posts", JSON.stringify(layout));

  const card = await page.evaluate(() => {
    const a = document.querySelector('#feed .ad[data-adid="ad-venue"]');
    const link = a.querySelector("a[data-ad]");
    return { label: a.querySelector(".adlabel").textContent.replace(/\s+/g, " ").trim(),
      href: link && link.getAttribute("href"), target: link && link.target, rel: link && link.rel,
      hide: !!a.querySelector("[data-adhide]") };
  });
  ok(/VENUE · PROMOTED/.test(card.label) && card.hide, "each one is labelled as paid and can be hidden", JSON.stringify(card));
  ok(card.href === "https://example.com/book" && card.target === "_blank" && /sponsored/.test(card.rel) && /noopener/.test(card.rel),
     "its button is a real link, opened in a new tab and marked as sponsored", JSON.stringify(card));
  const bad = await page.evaluate(() => {
    const a = document.querySelector('#feed .ad[data-adid="ad-bad"]');
    return a ? { link: !!a.querySelector("a[data-ad]"), html: a.innerHTML.includes("javascript:") } : null;
  });
  ok(!bad || (!bad.link && !bad.html), "an ad whose link is not a web address shows with no button at all", JSON.stringify(bad));

  console.log("\n4. COUNTING VIEWS AND TAPS");
  const before = await page.evaluate(() => window.__calls.filter(c => c.startsWith("ads.log:impression")).length);
  ok(before === 0, "nothing is counted for ads that are drawn but not on screen yet", String(before));
  await page.evaluate(() => document.querySelector('#feed .ad[data-adid="ad-venue"]').scrollIntoView({ block: "center" }));
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.scrollBy(0, 4000); document.querySelector('#feed .ad[data-adid="ad-venue"]').scrollIntoView({ block: "center" }); });
  await page.waitForTimeout(500);
  const imps = await page.evaluate(() => window.__calls.filter(c => c === "ads.log:impression:ad-venue").length);
  ok(imps === 1, "an ad scrolled into view is counted once, even when it comes back into view", String(imps));
  await page.evaluate(() => {
    const a = document.querySelector('#feed .ad[data-adid="ad-venue"] a[data-ad]');
    a.addEventListener("click", e => e.preventDefault(), { once: true });
    a.click();
  });
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => window.__calls.includes("ads.log:click:ad-venue")), "tapping its button counts a tap");

  console.log("\n5. HIDE, AND THE FILTERS");
  await page.evaluate(() => document.querySelector('#feed .ad[data-adid="ad-venue"] [data-adhide]').click());
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ venue: document.querySelectorAll('#feed .ad[data-adid="ad-venue"]').length,
    others: document.querySelectorAll('#feed .ad').length, kept: !!(S.hiddenAds && S.hiddenAds["ad-venue"]) }));
  ok(after.venue === 0 && after.kept, "Hide removes that ad and remembers it", JSON.stringify(after));
  ok(after.others > 0, "other advertisers still get their slots", JSON.stringify(after));
  await page.evaluate(() => { feedTab = "show"; renderFeed(); });
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => document.querySelectorAll("#feed .ad").length === 0), "no ads inside the Gigs filter");
  await page.evaluate(() => { feedTab = "all"; renderFeed(); });
  ok(errors.length === 0, "no errors", errors.join(" | "));
  await ctx.close();

  console.log("\n6. A DATABASE THAT HASN'T BEEN UPDATED YET");
  ({ ctx, page, errors } = await open(`window.__noRanked=true;`));
  await page.evaluate(`window.__feed=${ROWS};go("feed");loadFeed()`);
  await page.waitForTimeout(500);
  const fb = await page.evaluate(() => ({ calls: window.__calls.filter(c => /^feed\./.test(c)).map(c => c.split(":")[0]),
    posts: document.querySelectorAll("#feed .post:not(.ad)").length, toast: (document.querySelector("#toast") || {}).textContent || "" }));
  ok(fb.calls.includes("feed.ranked") && fb.calls.includes("feed.posts"), "it tries the ranked feed, then quietly uses the old one", JSON.stringify(fb.calls));
  ok(fb.posts > 0, "and the feed still shows posts", JSON.stringify(fb));
  ok(!/find the function|PGRST/.test(fb.toast), "with no error on screen", fb.toast);
  await page.evaluate(() => loadFeed(true));
  await page.waitForTimeout(300);
  const fb2 = await page.evaluate(() => window.__calls.filter(c => /^feed\./.test(c)).map(c => c.split(":")[0]));
  ok(fb2.filter(c => c === "feed.ranked").length === 1, "and doesn't keep asking for the missing function", JSON.stringify(fb2));
  ok(errors.length === 0, "no errors", errors.join(" | "));
  await ctx.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
