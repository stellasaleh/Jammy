/* Does the diagnostic page itself work? It is useless if it is broken,
   and worse than useless if it is broken in a way that looks like an
   answer. Serves the real file, real library, offline. */
const { chromium } = require("playwright");
const http=require("http"), fs=require("fs"), path=require("path");
const ROOT="/mnt/user-data/outputs/jammy/www";
let pass=0,fail=0;
const ok=(c,m,why)=>{c?(pass++,console.log("  ✓ "+m)):(fail++,console.log("  ✗ "+m),why&&console.log("      "+why))};
(async()=>{
  const srv=http.createServer((q,r)=>{
    const f=path.join(ROOT,q.url.split("?")[0]);
    const ct=f.endsWith(".js")?"text/javascript":f.endsWith(".css")?"text/css":"text/html";
    fs.readFile(f,(e,d)=>e?(r.writeHead(404),r.end()):(r.writeHead(200,{"Content-Type":ct}),r.end(d)));
  }).listen(8899);
  const b=await chromium.launch(), pg=await b.newPage();
  const errs=[];
  pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto("http://localhost:8899/diag.html");
  await pg.waitForTimeout(2500);

  ok(errs.length===0,"the page runs without a script error",errs.join(" | "));
  ok(await pg.locator("#send").count()===1,"the Send button is there");
  ok(await pg.locator("#check").count()===1,"the Check button is there");

  // the library must actually have started, or every button is dead
  const hasClient=await pg.evaluate(()=>!!(window.supabase&&window.supabase.createClient));
  ok(hasClient,"the Supabase library loaded");

  // pressing Send with nothing typed must say so, not fail silently
  await pg.click("#send"); await pg.waitForTimeout(300);
  const t1=await pg.locator("#log").innerText();
  ok(/type your email first/i.test(t1),"empty email is caught and said out loud",JSON.stringify(t1));

  // and with an address it must reach the REAL call path and report the
  // failure rather than hanging. Offline here, so an error is the pass.
  await pg.fill("#em","stella@example.com");
  await pg.click("#send"); await pg.waitForTimeout(6000);
  const t2=await pg.locator("#log").innerText();
  ok(/sending to stella@example\.com/.test(t2),"it reports what it is doing");
  ok(/Server said|threw|accepted/i.test(t2),"and it reports an answer rather than hanging",JSON.stringify(t2.slice(0,300)));

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); srv.close(); process.exit(fail?1:0);
})();
