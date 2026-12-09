/* Tests api.js directly, with a fake Supabase underneath.
   The thing being proved: a request that never answers must not leave
   the app waiting forever. That is what froze sign-up. */
const fs=require("fs");
let pass=0,fail=0;
const ok=(c,m)=>{c?(pass++,console.log("  ✓ "+m)):(fail++,console.log("  ✗ "+m))};

function load(opts){
  const never=new Promise(()=>{});                 // answers never
  const calls=[];
  const q={
    insert(v){calls.push(["insert",v]);return this},
    update(v){calls.push(["update",v]);return this},
    select(){return this}, eq(){return this},
    single(){ return opts.hang?never:Promise.resolve({data:{id:"u1"},error:null}) },
    then(res,rej){ return (opts.hang?never:Promise.resolve({data:null,error:null})).then(res,rej) }
  };
  let getUserCalls=0;
  const sb={
    from(){return q},
    rpc(){return opts.hang?never:Promise.resolve({data:[],error:null})},
    auth:{
      getSession:async()=>({data:{session:{user:{id:"u1"}}}}),
      getUser:async()=>{getUserCalls++;return {data:{user:{id:"u1"}}}},
      onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}},
      signInWithOtp:async(args)=>{calls.push(["otp",args]);return {data:{},error:null}},
      verifyOtp:async()=>({data:{},error:null}),
      signOut:async()=>({error:null}),
    },
    channel(){return {on(){return this},subscribe(){return this}}},
    removeChannel(){},
  };
  const g={ JAMMY_LIVE:true,
            JAMMY_CONFIG:{url:"https://x.supabase.co",anonKey:"sb_publishable_x",timeoutMs:opts.timeoutMs||150},
            supabase:{createClient:(u,k,opts)=>{g.__clientOpts=opts;return sb}} };
  const src=fs.readFileSync("/mnt/user-data/outputs/jammy/www/api.js","utf8");
  new Function("window",src)(g);
  return {api:g.JammyAPI,calls,getUserCount:()=>getUserCalls,opts:()=>g.__clientOpts};
}

(async()=>{
  console.log("\n1. A HUNG request gives up instead of waiting forever");
  {
    const {api}=load({hang:true,timeoutMs:150});
    const started=Date.now();
    const r=await api.profile.create({handle:"stella",name:"Stella",city:"Boston",
      instruments:["Trumpet"],genres:["Jazz"],birthDate:"2004-03-01"});
    const took=Date.now()-started;
    ok(r && r.error, "comes back with an error rather than never coming back");
    ok(took<1000, `gives up quickly (${took}ms)`);
    ok(/didn't answer in time/i.test(r.error.message), "says the server didn't answer");
  }

  console.log("\n2. WRITES no longer make a network call just to learn who you are");
  {
    const {api,getUserCount}=load({});
    await api.profile.create({handle:"stella",name:"Stella",city:"Boston",
      instruments:["Trumpet"],genres:["Jazz"],birthDate:"2004-03-01"});
    await api.profile.update({bio:"hi"});
    ok(getUserCount()===0,"getUser() — the call that could deadlock — is never used on a write");
  }

  console.log("\n3. THE PROFILE it writes matches what the database requires");
  {
    const {api,calls}=load({});
    await api.profile.create({handle:"@Stella",name:"Stella Saleh",city:"Boston",
      instruments:["Trumpet"],genres:["Jazz"],lookingFor:"Form a band",
      birthDate:"2004-03-01",days:["Wed"]});
    const row=calls.find(c=>c[0]==="insert")[1];
    ok(row.id==="u1","uses your own account id, which row-level security requires");
    ok(row.handle==="stella","strips the @ and lowercases the handle");
    ok(row.display_name==="Stella Saleh","sends a display name");
    ok(row.birth_date==="2004-03-01","sends the date of birth the table insists on");
    ok(Array.isArray(row.instruments)&&row.instruments.length===1,"sends instruments as a list");
    ok(typeof row.terms_agreed_at==="string","records when the terms were agreed");
  }


  console.log("\n4. AUTOMATIC location never renames your city");
  {
    const {api,calls}=load({});
    await api.profile.setLocation(42.36,-71.06,"Ulanbataar");          // a launch-time guess
    const auto=calls.filter(c=>c[0]==="update").pop()[1];
    ok(auto.city===undefined,"a detected location writes coordinates only");
    ok(typeof auto.location==="string","and still writes the coordinates");

    await api.profile.setLocation(42.36,-71.06,"Boston",true);          // the person chose it
    const manual=calls.filter(c=>c[0]==="update").pop()[1];
    ok(manual.city==="Boston","a location the person picked may set the city");

    await api.profile.setLocation(42.36,-71.06,"your area",true);
    const vague=calls.filter(c=>c[0]==="update").pop()[1];
    ok(vague.city===undefined,'"your area" is never written as a city');
  }

  console.log("\n5. COORDINATES are blunted before they leave the device");
  {
    const {api,calls}=load({});
    await api.profile.setLocation(42.360812345,-71.058912345,"Boston");
    const row=calls.filter(c=>c[0]==="update").pop()[1];
    ok(/POINT\(-71\.06 42\.36\)/.test(row.location),
       "rounded to about a kilometre, so no one's exact address is stored");
  }

  console.log("\n6. HOW THE CLIENT IS BUILT, because sign-in turned on it");
  {
    /*  Stella signed in with Google and landed back on Get started,
        twice. The second cause was the auth flow.

        PKCE stores a secret before leaving for Google and needs it
        back on return. That holds on a laptop. It does not hold on
        a phone with Jammy added to the home screen: the app has its
        own storage, Continue with Google opens Safari, and Safari
        comes back without the secret the app put away. The exchange
        fails, no session exists, and the app draws its first screen
        again — a loop with nothing written down anywhere.

        Implicit carries the session itself in the URL fragment:
        nothing to remember, nothing to lose between leaving and
        coming back. For a static page with no server, that is the
        right trade — and it is the kind of decision that must not
        sit in a default where nobody can see it. */
    const {opts}=load({});
    const a=(opts()||{}).auth||{};
    ok(a.flowType==="implicit",
       "the auth flow is implicit, and says so out loud",
       "flowType was "+JSON.stringify(a.flowType)+
       " — PKCE loses its secret when the return lands outside the app's storage");
    ok(a.detectSessionInUrl===true,
       "and the session is read out of the URL on the way back",
       "without this, coming back from Google does nothing at all");
    ok(a.persistSession===true,"and kept, so nobody signs in twice a day");
  }

  console.log("\n9. The EMAILED LINK comes back to the page you left");
  {
    /*  THE TEST THAT SHOULD HAVE EXISTED DAYS AGO.

        Stella's loop was one missing option on one line. She typed
        her email, the email arrived, and she was back at Get
        started — over and over, on a Mac, on a phone, with Google
        on, with Google off. I shipped four fixes for it. All four
        were real bugs. None of them were this one, because no test
        ever looked at what we actually ASK Supabase to send.

        A magic link with no emailRedirectTo lands on the project's
        Site URL instead of the page the person left. They end up
        somewhere else, walk back, and the app is at its first
        screen with nothing saved. That is the entire loop.

        Proved by reinstating it: drop the options argument from
        sendEmailCode and this fails on the first assertion. */
    /*  api.js reads location to work out where to come back to.
        Node has no page, so stand one up. */
    globalThis.location={origin:"https://stellasaleh.github.io",
                        pathname:"/Jammy/app/index.html"};
    const {api,calls}=load({});
    calls.length=0;
    await api.auth.sendEmailCode("stella@example.com");
    const sent=(calls.find(c=>c[0]==="otp")||[])[1];
    ok(sent && sent.options && sent.options.emailRedirectTo,
       "the link is told where to come back to",
       "no emailRedirectTo was sent — the link goes to the Site URL "+
       "and strands whoever clicks it: "+JSON.stringify(sent));
    ok(sent && sent.email==="stella@example.com",
       "and it still sends the address the person typed");

    /*  It must be the page they were standing on, not a guess.
        oauthReturn() is origin + pathname, so Google and the
        emailed link return to the same address — which means one
        entry on the Supabase redirect allowlist covers both. If
        these two ever drift apart, one of them starts looping and
        the other keeps working, which is the worst way to find a
        bug. */
    const back=sent&&sent.options&&sent.options.emailRedirectTo;
    ok(back===api.auth.oauthReturn(),
       "and it is the same address Google returns to, so one allowlist entry covers both",
       "email goes to "+JSON.stringify(back)+
       " but Google goes to "+JSON.stringify(api.auth.oauthReturn()));
  }

  console.log("\n10. The RETURN ADDRESS is the same string however Jammy was opened");
  {
    /*  Supabase compares the return address to its allow list and,
        on no match, throws it away and uses the Site URL without a
        word. So the address has to be ONE string, always.

        It used to be whatever URL the app was opened at. Opened at
        /Jammy/app/index.html it was one thing; opened at
        /Jammy/app/ -- a bookmark, a home-screen icon -- it was
        another, and only one of them was on Stella's allow list.
        Sign-in then worked or looped depending on how she arrived,
        which is the cruellest version of this bug: it looks random
        and it looks like something she did.

        Proved by reinstating it: drop the trailing-slash
        normalisation and the folder case fails here. */
    const CANON="https://stellasaleh.github.io/Jammy/app/index.html";

    globalThis.location={origin:"https://stellasaleh.github.io",
                        pathname:"/Jammy/app/index.html"};
    ok(load({}).api.auth.oauthReturn()===CANON,
       "opened at the file, it is the canonical address");

    globalThis.location={origin:"https://stellasaleh.github.io",
                        pathname:"/Jammy/app/"};
    const folder=load({}).api.auth.oauthReturn();
    ok(folder===CANON,
       "opened at the folder, it is the SAME address",
       "got "+JSON.stringify(folder)+" - a second address to allowlist, "+
       "and whichever one is missing loops in silence");

    /*  And the emailed link must travel to that same place, or one
        route starts working while the other loops. */
    globalThis.location={origin:"https://stellasaleh.github.io",
                        pathname:"/Jammy/app/"};
    const {api,calls}=load({}); calls.length=0;
    await api.auth.sendEmailCode("stella@example.com");
    const sent=(calls.find(c=>c[0]==="otp")||[])[1];
    ok(sent&&sent.options&&sent.options.emailRedirectTo===CANON,
       "and the emailed link goes to that same address too",
       "email goes to "+JSON.stringify(sent&&sent.options&&sent.options.emailRedirectTo));
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})();
