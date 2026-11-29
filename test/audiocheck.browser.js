const {chromium}=require("playwright");const http=require("http"),fs=require("fs"),path=require("path");
const ROOT=process.env.APP?path.dirname(process.env.APP):path.join(__dirname,"..","www");
const FIX=path.join(__dirname,"fixtures");
let pass=0,fail=0;
const ok=(c,w,e)=>{if(c){pass++;console.log("  ✓ "+w)}else{fail++;console.log("  ✗ "+w+(e?"\n      "+e:""))}};
(async()=>{
 const T={".html":"text/html",".js":"text/javascript",".mp4":"video/mp4"};
 const srv=http.createServer((q,r)=>{const u=q.url.split("?")[0];
  const base=/\.mp4$/.test(u)?FIX:ROOT;
  fs.readFile(path.join(base,u==="/"?"index.html":u),(e,d)=>{
   if(e){r.writeHead(404);r.end("no");return}
   r.writeHead(200,{"Content-Type":T[path.extname(u)]||"text/plain"});r.end(d)})});
 await new Promise(r=>srv.listen(8125,r));
 const b=await chromium.launch();const p=await b.newPage();
 p.on("pageerror",e=>console.log("PAGEERR:",e.message));
 await p.goto("http://localhost:8125/index.html");
 await p.waitForTimeout(900);

 console.log("\n1. A FILE WITH SOUND IS ACCEPTED");
 const withS=await p.evaluate(async()=>{
   const r=await fetch("withsound.mp4"); const b=await r.blob();
   const f=new File([b],"withsound.mp4",{type:"video/mp4"});
   return await hasAudioTrack(f);
 });
 ok(withS===true,"a video carrying a tone passes the check","got: "+withS);

 console.log("\n2. A FILE WITH NO SOUND IS REFUSED");
 const noS=await p.evaluate(async()=>{
   const r=await fetch("nosound.mp4"); const b=await r.blob();
   const f=new File([b],"nosound.mp4",{type:"video/mp4"});
   return await hasAudioTrack(f);
 });
 ok(noS===false,"a video with no audio track is caught BEFORE it is published",
    "got: "+noS+" — this is the file Stella uploaded");

 console.log(`\n${pass} passed, ${fail} failed`);
 await b.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
