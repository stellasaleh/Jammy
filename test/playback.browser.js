/* Does a video track actually PLAY, with its audio decoded?
   Chromium counts decoded audio bytes, so this can tell the
   difference between "playing with sound" and "running silently" —
   which is the thing nobody could see on Ragtime Kid's phone. */
const {chromium}=require("playwright");const http=require("http"),fs=require("fs"),path=require("path");
const ROOT=process.env.APP?require("path").dirname(process.env.APP)
  :require("path").join(__dirname,"..","www");
const FIXTURES=require("path").join(__dirname,"fixtures");
let pass=0,fail=0;
const ok=(c,w,e)=>{if(c){pass++;console.log("  ✓ "+w)}else{fail++;console.log("  ✗ "+w+(e?"\n      "+e:""))}};
(async()=>{
 const T={".html":"text/html",".js":"text/javascript",".mp4":"video/mp4",".mp3":"audio/mpeg"};
 const srv=http.createServer((q,r)=>{const u=q.url.split("?")[0];
  /* the test videos live in test/fixtures, not beside the app, so
     they are never deployed with it */
  const base=/\.mp4$/.test(u)?FIXTURES:ROOT;
  fs.readFile(path.join(base,u==="/"?"index.html":u),(e,d)=>{
   if(e){r.writeHead(404);r.end("no");return}
   r.writeHead(200,{"Content-Type":T[path.extname(u)]||"text/plain"});r.end(d)})});
 await new Promise(r=>srv.listen(8123,r));
 const b=await chromium.launch({args:["--autoplay-policy=no-user-gesture-required"]});
 const p=await b.newPage({viewport:{width:420,height:900}});
 p.on("pageerror",e=>console.log("PAGEERR:",e.message));
 await p.goto("http://localhost:8123/index.html");
 await p.waitForTimeout(900);
 await p.evaluate(()=>{S.onboarded=true;save();renderAll();
   const o=document.querySelector("#onb");if(o)o.classList.remove("on")});
 await p.waitForTimeout(300);
 /* trackUrl() builds a Supabase URL; here the files are served
    beside the page, so point it at them. Everything else — the
    element choice, the mounting, the decoding — is the real code. */
 await p.evaluate(()=>{ DB.trackUrl=(path)=>path; });

 console.log("\n1. A VIDEO TRACK PLAYS, WITH ITS SOUND");
 const r1=await p.evaluate(async()=>{
   play({id:"t1",title:"Bedroom Take",path:"withsound.mp4",key:"",bpm:0,plays:0},
        {id:"a1",name:"Ragtime Kid"});
   await new Promise(r=>setTimeout(r,2200));
   const el=document.querySelector("#mp-cov video");
   return {mounted:!!el, tag:el&&el.tagName, t:el?el.currentTime:-1,
           decoded:el?el.webkitAudioDecodedByteCount:null,
           visible:el?(el.getBoundingClientRect().width>8):false};
 });
 ok(r1.mounted,"a video track mounts a real <video> in the player",JSON.stringify(r1));
 ok(r1.visible,"and it is big enough that iOS will play it",JSON.stringify(r1));
 ok(r1.t>0,"the media clock actually advances — not just our own timer",JSON.stringify(r1));
 ok(typeof r1.decoded==="number"&&r1.decoded>0,
    "and audio bytes are being decoded: there IS sound",JSON.stringify(r1));

 console.log("\n1b. YOU CAN DRAG TO REWIND, AND PAUSE KEEPS YOUR PLACE");
 /* Stella: "you cannot rewind any clips easily, make it so that you
    can drag and rewind audio tracks." */
 const rs=await p.evaluate(async()=>{
   const row=document.querySelector("#mp-seekrow"),bar=document.querySelector("#mp-seek");
   const a=document.querySelector("#mp-cov video");
   const before=a.currentTime;
   bar.value=0; bar.dispatchEvent(new Event("input")); bar.dispatchEvent(new Event("change"));
   await new Promise(r=>setTimeout(r,300));
   const rewound=a.currentTime;
   document.querySelector("#mp-btn").click();
   await new Promise(r=>setTimeout(r,500));
   const paused=a.paused, still=document.querySelector("#mini").classList.contains("on"), at=a.currentTime;
   await new Promise(r=>setTimeout(r,600));
   const held=Math.abs(a.currentTime-at)<0.05;
   document.querySelector("#mp-btn").click();
   await new Promise(r=>setTimeout(r,600));
   return {shown:!row.hidden, dur:document.querySelector("#mp-dur").textContent, before, rewound, paused, still, held, resumed:!a.paused&&a.currentTime>at};
 });
 ok(rs.shown&&/^\d+:\d\d$/.test(rs.dur),"the player shows a bar with the track's length",JSON.stringify(rs));
 ok(rs.before>1&&rs.rewound<0.8,"dragging it back to the start rewinds the track",JSON.stringify(rs));
 ok(rs.paused&&rs.still&&rs.held,"pause stops it where it is and the player stays open",JSON.stringify(rs));
 ok(rs.resumed,"and play carries on from the same place",JSON.stringify(rs));
 await p.evaluate(()=>document.querySelector("#mp-x").click());
 ok(await p.evaluate(()=>!document.querySelector("#mini").classList.contains("on")),"the x closes the player");

 console.log("\n2. A FILE WITH NO SOUND SAYS SO");
 const r2=await p.evaluate(async()=>{
   stopAudio();
   await new Promise(r=>setTimeout(r,200));
   play({id:"t2",title:"Silent Clip",path:"nosound.mp4",key:"",bpm:0,plays:0},
        {id:"a1",name:"Ragtime Kid"});
   await new Promise(r=>setTimeout(r,2200));
   const el=document.querySelector("#mp-cov video");
   return {t:el?el.currentTime:-1, decoded:el?el.webkitAudioDecodedByteCount:null,
           toast:(document.querySelector("#toast")||{}).textContent||""};
 });
 ok(r2.t>0,"it plays",JSON.stringify(r2));
 ok(/no sound/i.test(r2.toast),
    "and the app says the file has no sound instead of leaving you guessing",
    "toast was: "+r2.toast);

 console.log(`\n${pass} passed, ${fail} failed`);
 await b.close();srv.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
