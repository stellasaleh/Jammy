/* ============================================================
   JAMMY — api.js
   The data layer. Swap localStorage calls for these, one at a time.

   Load it before index.html's own script:
     <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js"></script>
     <script src="api.js"></script>

   Your keys live in config.js — that's the only file you edit.
   The anon key is PUBLIC and safe to ship; row-level security is
   what protects your data, not key secrecy.
   ============================================================ */
(function () {
  "use strict";

  const cfg = window.JAMMY_CONFIG || {};
  const SUPABASE_URL = cfg.url;
  const SUPABASE_ANON_KEY = cfg.anonKey;

  /* no keys yet, or supabase-js blocked: stay in demo mode quietly */
  if (!window.JAMMY_LIVE) {
    window.JammyAPI = null;
    console.info("Jammy: demo mode. Add your keys to config.js to go live.");
    return;
  }
  if (!window.supabase) {
    console.error("Jammy: supabase-js didn't load — staying in demo mode.");
    window.JammyAPI = null;
    return;
  }
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,

      /*  Read the session out of the URL when somebody comes back
          from Google. This is the default, and it is written down
          because the whole sign-in loop turned on it: leaving a
          default implicit means nobody reading this knows whether
          it was a decision. */
      detectSessionInUrl: true,

      /*  IMPLICIT, NOT PKCE, AND ON PURPOSE.

          PKCE is the better flow when there is a server. Jammy has
          none: it is a static page on GitHub Pages, and the whole
          exchange happens in the browser.

          PKCE works by storing a secret before leaving for Google
          and needing that same secret back when the browser
          returns. That holds on a laptop. It does not hold on a
          phone where Jammy has been added to the home screen: the
          app runs in its own storage, tapping Continue with Google
          opens Safari, and Safari comes back WITHOUT the secret
          the app put away. The exchange fails, no session is
          created, and the app draws its first screen again — a
          loop with nothing written down anywhere.

          Implicit carries the session itself in the URL fragment.
          There is nothing to remember and nothing to lose between
          leaving and coming back, so it works wherever the return
          lands. For a client-only app with no server session to
          protect, that is the right trade. */
      flowType: "implicit",
    },
  });

  /* ------------------------------------------------------------------
     WHO AM I

     Every write used to begin with auth.getUser(), which is a network
     round trip to the auth server AND takes an internal lock on the
     session. Called from inside another auth-related operation it can
     wait on a lock that is never released, and then it waits forever —
     no error, no timeout, just a button that says "Creating your
     profile…" until the page is closed.

     getSession() reads what is already on the device. No network, no
     lock, no deadlock. We cache it and let the auth listener keep it
     current.
     ------------------------------------------------------------------ */
  let CURRENT_UID = null;
  async function uid() {
    if (CURRENT_UID) return CURRENT_UID;
    try {
      const { data } = await sb.auth.getSession();
      CURRENT_UID = data && data.session && data.session.user ? data.session.user.id : null;
    } catch (e) {
      CURRENT_UID = null;
    }
    return CURRENT_UID;
  }
  sb.auth.onAuthStateChange((_e, session) => {
    CURRENT_UID = session && session.user ? session.user.id : null;
  });

  /* ------------------------------------------------------------------
     NOTHING WAITS FOREVER

     A request that never answers is worse than one that fails: the app
     has no way to tell the person anything. Every call gets a ceiling.
     ------------------------------------------------------------------ */
  const CALL_TIMEOUT_MS = cfg.timeoutMs || 20000;
  function withTimeout(promise, ms) {
    let t;
    const limit = new Promise((_, reject) => {
      t = setTimeout(
        () => reject(new Error("The server didn't answer in time. Check your connection and try again.")),
        ms
      );
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(t));
  }

  /* every call returns {data, error} — never throws, so one failed
     request can't blank the app the way an exception would */
  const ok = (data) => ({ data, error: null });
  const fail = (error) => {
    console.error("Jammy API:", error);
    return { data: null, error };
  };
  async function call(fn) {
    try {
      const { data, error } = await withTimeout(
        Promise.resolve().then(fn),
        CALL_TIMEOUT_MS
      );
      return error ? fail(error) : ok(data);
    } catch (e) {
      return fail(e);
    }
  }

  /* ---------------- AUTH ---------------- */
  const auth = {
    /* step 1: send the code */
    sendPhoneCode: (phone) => call(() => sb.auth.signInWithOtp({ phone })),

    /*  THE SIGN-IN LOOP LIVED HERE.

        This used to be signInWithOtp({ email }) and nothing else,
        and that one missing option cost days.

        Supabase decides link-or-code in the EMAIL TEMPLATE, not
        here. Out of the box both templates send a link and no
        code at all. So Jammy's screen sat there asking for six
        digits that were never in the email. The only thing to
        click was the link — and a link with no emailRedirectTo
        goes to the project's Site URL, which is a different
        address from the one you were standing on. You land
        somewhere else, come back, and you're at Get started.
        That is the whole loop, and it never had anything to do
        with phones, tabs or Google.

        emailRedirectTo sends the link back to the exact page the
        person left, so clicking it signs them in instead of
        stranding them. The address has to be on the project's
        redirect allowlist (Authentication -> URL Configuration)
        or Supabase ignores it and uses the Site URL anyway —
        same allowlist Google needs, so one entry fixes both.

        Belt and braces on purpose: once the templates carry
        {{ .Token }}, the code works; if somebody clicks the link
        instead, that works too. Neither way dead-ends. */
    /*  captchaToken: Turnstile's one-time pass, when the project asks
        for one (Authentication -> Attack Protection). Left out, nothing
        changes. */
    sendEmailCode: (email, captchaToken) => call(() => sb.auth.signInWithOtp({
      email,
      options: captchaToken ? { emailRedirectTo: auth.oauthReturn(), captchaToken }
                            : { emailRedirectTo: auth.oauthReturn() },
    })),

    /*  step 2: verify it. this is where the session is created.

        A brand-new address does NOT get the magiclink template —
        it gets "Confirm sign up". Supabase accepts type "email"
        for both, so one call covers the new signup and the
        returning user. Both templates still need {{ .Token }}. */
    verifyPhone: (phone, token) =>
      call(() => sb.auth.verifyOtp({ phone, token, type: "sms" })),
    verifyEmail: (email, token, captchaToken) =>
      call(() => sb.auth.verifyOtp(captchaToken
        ? { email, token, type: "email", options: { captchaToken } }
        : { email, token, type: "email" })),

    /*  Where Google and Apple send somebody back to.

        Without redirectTo, Supabase returns them to the project's
        configured Site URL, which is a different address from the
        one they were standing on — so somebody who tapped Continue
        with Google on jammy.social could land back on a stale URL,
        or on nothing. Handing it the page they actually came from
        means they return exactly where they left.

        The address has to be on the project's redirect allowlist
        (Authentication -> URL Configuration), or Supabase refuses
        it and sends them to the Site URL instead. */
    oauthReturn: () => {
      /*  THIS ADDRESS HAS TO BE THE SAME STRING EVERY TIME.

          Supabase checks the return address against its allow
          list, and if it does not match EXACTLY it throws the
          address away and uses the Site URL instead. Silently.
          No error, no warning - the person just lands somewhere
          else and ends up back at Get started.

          The trap: this used to be whatever URL the app happened
          to be opened at. Open Jammy at /Jammy/app/index.html and
          the address is one thing; open the very same app at
          /Jammy/app/ - a bookmark, a home-screen icon, a typed
          address - and it is another. One of those is on the
          allow list and the other is not, so sign-in works or
          loops depending on how you arrived, which is exactly the
          kind of bug that looks like nothing you did.

          Folder form is normalised to index.html so there is one
          address, always, however Jammy was opened. */
      let path = location.pathname;
      if (path.endsWith("/")) path += "index.html";
      return location.origin + path;
    },

    /* Apple sign-in is REQUIRED by App Store rules if you offer Google */
    appleOAuth: () => call(() => sb.auth.signInWithOAuth({ provider: "apple",
      options: { redirectTo: auth.oauthReturn() } })),
    googleOAuth: () => call(() => sb.auth.signInWithOAuth({ provider: "google",
      options: { redirectTo: auth.oauthReturn() } })),

    /*  WHICH WAYS IN ARE ACTUALLY SWITCHED ON.

        The app used to carry a hardcoded list, which meant turning
        Google on in the Supabase dashboard did nothing until
        somebody edited the app, pushed it, and waited for the
        deploy. Worse, the list could be WRONG in the dangerous
        direction: a button for a provider with nothing behind it
        sends people to an error page.

        /auth/v1/settings is public and is the server's own answer
        to the question. Asking it means the sign-in screen can
        never disagree with the project. */
    /*  Sign in from a token Google handed the browser directly.

        signInWithOAuth sends the person away and relies on Supabase
        trading a code with Google using the client secret. This does
        not: Google signs a token in the page, and Supabase verifies
        that signature against the Client ID it has on file. There is
        no secret in the loop, so a wrong or stale secret cannot
        break it, and there is no redirect, so no allow list and no
        Site URL fallback either.

        The nonce is optional and deliberately not sent: Supabase
        only checks one if the token carries one, and adding it here
        would be one more thing to get wrong for no gain today. */
    /*  The nonce is the raw value whose SHA-256 was sent to Google.
        Supabase hashes it and compares. Left out when this device
        lost it on the way (a home-screen app that came back through
        Safari): the project has "Skip nonce checks" on, so the
        signature check alone decides. */
    googleIdToken: (token, nonce, captchaToken) =>
      call(() => sb.auth.signInWithIdToken(Object.assign(
        { provider: "google", token },
        nonce ? { nonce } : {},
        captchaToken ? { options: { captchaToken } } : {}))),

    providers: async () => {
      try {
        const r = await fetch(cfg.url + "/auth/v1/settings",
          { headers: { apikey: cfg.anonKey } });
        if (!r.ok) return null;
        const j = await r.json();
        const x = j.external || {};
        return {
          google: !!x.google,
          apple:  !!x.apple,
          /*  Older servers report these two in `external`, newer
              ones leave them out. Absent is not the same as off, so
              an absent key keeps whatever the app already assumed
              rather than silently closing a door that works. */
          email:  ("email" in x) ? !!x.email : null,
          phone:  ("phone" in x) ? !!x.phone : null,
        };
      } catch (e) { return null }
    },

    signOut: () => call(() => sb.auth.signOut()),
    session: () => call(() => sb.auth.getSession()),
    user: () => call(() => sb.auth.getUser()),
    onChange: (cb) => sb.auth.onAuthStateChange((e, s) => cb(s, e)),
  };

  /* ---------------- PROFILE ---------------- */
  /* Every column an ordinary member is allowed to read. select("*") used
     to be fine because the database handed out whole tables; since
     23_columns.sql it does not, and "*" is refused outright.

     `birth_date` and `location` are deliberately missing. Nobody reads
     those two through the table — not even about themselves. Your own
     date of birth comes back through export_my_data(), and has_location
     answers the only question the app ever asks about the coordinate:
     does the server have one yet. */
  /* A media type with its parameters stripped off.

     MediaRecorder hands back a blob whose type is "audio/webm;codecs=opus",
     and Supabase matches a bucket's allowed types as exact strings, so that
     does not match "audio/webm" and the upload is refused. Every recorded
     message failed this way, silently, and the first person to try to send
     one found it. A file picked from the phone usually has a clean type,
     which is why the file-upload paths appeared to work. */
  const baseType = (t) => String(t || "").split(";")[0].trim().toLowerCase();

  /*  How big a file may be, in one place.

      The jammy-media bucket says 200 MB (34_bigger_uploads.sql), but
      Supabase's FREE plan refuses any single file over 50 MB for the
      whole project, whatever a bucket says - and Jammy is on the free
      plan. So 200 here promised something storage then refused, with
      an error nobody could act on. That gap is what "the video is too
      long" really was.

      The fix is not a bigger number. Every recording and video now
      goes through "Choose the part" (prepareClip in index.html), which
      cuts and shrinks it to fit before it gets here; this is the last
      check behind that. On a paid plan the project limit can be
      raised in Settings -> Storage, and then this with it. */
  const MAX_UPLOAD = 50 * 1024 * 1024;

  const PROFILE_COLUMNS = [
    "id", "handle", "display_name", "bio", "city", "photo_path",
    "instruments", "instrument_keys", "genres",
    "looking_for", "looking_for_instruments", "influences",
    "rehearsal_days", "remote_ok",
    "verified_at", "is_banned", "terms_agreed_at", "created_at",
    "has_location", "founding_member",
    /*  Your own availability, for the strip at the top of the feed.
        Readable by everyone, writable only through set_free_until()
        — see 39_free_to_jam.sql, which grants exactly that. */
    "free_until"
  ].join(",");

  const profile = {
    /* call this once, right after the age gate and terms screen */
    async create(fields) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));
      return call(() =>
        sb.from("profiles").insert({
          id: me,
          handle: fields.handle.replace(/^@/, "").toLowerCase(),
          display_name: fields.name,
          city: fields.city,
          instruments: fields.instruments || [],
          genres: fields.genres || [],
          looking_for: fields.lookingFor || null,
          looking_for_instruments: fields.needs || [],
          rehearsal_days: fields.days || [],
          birth_date: fields.birthDate, // "1991-04-02"
          terms_agreed_at: new Date().toISOString(),
          remote_ok: fields.remoteOk !== false,
          /* birth_date may be WRITTEN once, here, at signup. It can
             never be read back or changed — see 23_columns.sql. */
        }).select(PROFILE_COLUMNS).single()
      );
    },

    mine: () =>
      call(async () => {
        const me = await uid();
        return sb.from("profiles").select(PROFILE_COLUMNS).eq("id", me).single();
      }),

    /*  PRE-REGISTRATION (53_prelaunch.sql).
        handleStatus: is this @name free? Works signed in or out.
        claimHandle: take it now and hold it for 24 hours while
          sign-up finishes, so nobody else can in the meantime.
        setInviter: who sent you (their handle), once, in your
          first day.
        invites: who joined through your link.
        founding: is this person a founding member? */
    handleStatus: (h) => call(() => sb.rpc("handle_status", { p_handle: h })),
    claimHandle: (h) => call(() => sb.rpc("claim_handle", { p_handle: h })),
    setInviter: (h) => call(() => sb.rpc("set_my_inviter", { p_handle: h })),
    invites: () => call(() => sb.rpc("my_invites")),
    founding: (id) =>
      call(async () => {
        const r = await sb.from("profiles").select("founding_member").eq("id", id).maybeSingle();
        return { data: !!(r.data && r.data.founding_member), error: r.error };
      }),

    get: (id) =>
      call(() => sb.from("profiles").select(PROFILE_COLUMNS).eq("id", id).single()),

    update: (patch) =>
      call(async () => {
        const me = await uid();
        return sb.from("profiles").update(patch).eq("id", me)
                 .select(PROFILE_COLUMNS).single();
      }),

    /*  Your profile picture, actually kept.

        There was no code here at all. The app wrote the cropped image
        into S.me.photo as a data: URL, which lives in this browser's
        local storage and nowhere else, so:

          - it vanished the moment the profile was reloaded from the
            server, which is what made it "revert to the default"
          - nobody else ever saw it, on any screen, ever
          - a 400px JPEG as base64 text was sitting in local storage

        The file goes to the same bucket as the recordings and the
        path goes in profiles.photo_path, which 23_columns.sql grants
        every member update on for their own row.

        The old file is removed AFTER the new path is safely stored.
        The other order risks deleting somebody's only picture and
        then failing to save the replacement. */
    async setPhoto(blob) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));

      const type = baseType(blob && blob.type) || "image/jpeg";
      const ext = ({ "image/jpeg": "jpg", "image/png": "png",
                     "image/webp": "webp" })[type] || "jpg";

      const was = await call(async () =>
        sb.from("profiles").select("photo_path").eq("id", me).single());

      const path = `${me}/avatar/${crypto.randomUUID()}.${ext}`;
      const up = await call(() =>
        sb.storage.from("jammy-media").upload(path, blob, { contentType: type, cacheControl: "3600" })
      );
      if (up.error) return up;

      const saved = await call(async () =>
        sb.from("profiles").update({ photo_path: path }).eq("id", me)
          .select(PROFILE_COLUMNS).single());
      if (saved.error) {
        /* tidy up the orphan rather than leaving it paid for and unused */
        await call(() => sb.storage.from("jammy-media").remove([path]));
        return saved;
      }

      const old = was.data && was.data.photo_path;
      if (old && old !== path) await call(() => sb.storage.from("jammy-media").remove([old]));
      return saved;
    },

    async clearPhoto() {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));
      const was = await call(async () =>
        sb.from("profiles").select("photo_path").eq("id", me).single());
      const done = await call(async () =>
        sb.from("profiles").update({ photo_path: null }).eq("id", me)
          .select(PROFILE_COLUMNS).single());
      if (done.error) return done;
      const old = was.data && was.data.photo_path;
      if (old) await call(() => sb.storage.from("jammy-media").remove([old]));
      return done;
    },

    /* The bucket is public to read, so turning a stored path into
       something an <img> can use needs no round trip. */
    photoUrl: (path) =>
      path ? sb.storage.from("jammy-media").getPublicUrl(path).data.publicUrl : null,

    /*  A band's picture, stored where everyone can see it.

        The app kept these in S.bandPhotos — one browser's local
        storage — so the member who set the picture was the only
        person on earth who ever saw it, and it vanished when they
        next opened Jammy somewhere else. bands.avatar_path has
        existed since the schema was written and nothing ever wrote
        to it.

        Who may do this is the server's business: the policy on
        bands allows an update only by a member, so a non-member's
        attempt fails on the update even though the upload would
        have succeeded. The old file is removed only after the new
        path is safely stored. */
    async clearBandPhoto(bandId) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));
      const was = await call(async () =>
        sb.from("bands").select("avatar_path").eq("id", bandId).single());
      const done = await call(async () =>
        sb.from("bands").update({ avatar_path: null }).eq("id", bandId)
          .select("id, name, avatar_path, city").single());
      if (done.error) return done;
      const old = was.data && was.data.avatar_path;
      if (old) await call(() => sb.storage.from("jammy-media").remove([old]));
      return done;
    },

    async setBandPhoto(bandId, blob) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));
      if (!bandId) return fail(new Error("which band?"));

      const type = baseType(blob && blob.type) || "image/jpeg";
      const ext = ({ "image/jpeg": "jpg", "image/png": "png",
                     "image/webp": "webp" })[type] || "jpg";

      const was = await call(async () =>
        sb.from("bands").select("avatar_path").eq("id", bandId).single());

      const path = `${me}/band/${bandId}/${crypto.randomUUID()}.${ext}`;
      const up = await call(() =>
        sb.storage.from("jammy-media").upload(path, blob, { contentType: type, cacheControl: "3600" })
      );
      if (up.error) return up;

      const saved = await call(async () =>
        sb.from("bands").update({ avatar_path: path }).eq("id", bandId)
          .select("id, name, avatar_path, city").single());
      if (saved.error) {
        await call(() => sb.storage.from("jammy-media").remove([path]));
        return saved;
      }

      const old = was.data && was.data.avatar_path;
      if (old && old !== path) await call(() => sb.storage.from("jammy-media").remove([old]));
      return saved;
    },

    /* Snap the location to ~1km before it ever leaves the device.
       Storing exact coordinates for a stranger-meeting app is a
       safety problem, not a precision tradeoff. */
    /* The city is the person's own words about where they play. Automatic
       location detection never touches it — it writes coordinates only.
       It used to write a guessed place name every launch, which meant a
       stale value on one device would overwrite a correction made
       anywhere else, on every single page load. Only a deliberate choice
       (the location picker, or editing the profile) passes writeCity. */
    /* when someone's profile was made: links from an account in its
       first three days stay plain text until you reply */
    createdAt: (id) =>
      call(() => sb.from("profiles").select("created_at").eq("id", id).maybeSingle()),

    async setLocation(lat, lng, label, writeCity) {
      const r = (n) => Math.round(n * 100) / 100; // ~1.1km
      return call(async () => {
        const me = await uid();
        const patch = { location: `SRID=4326;POINT(${r(lng)} ${r(lat)})` };
        const clean = (label || "").trim();
        if (writeCity && clean && clean.toLowerCase() !== "your area") patch.city = clean;
        return sb.from("profiles").update(patch).eq("id", me);
      });
    },
  };

  /* ---------------- DISCOVERY ---------------- */
  const discover = {
    /* filters shape matches the app's S.filters exactly */
    find: (f) =>
      call(() =>
        sb.rpc("discover", {
          radius_miles: f.radius || 0,
          exclude_same: f.excludeSame !== false,
          needs: f.needs || [],
          min_shared_genres: f.minGenres || 0,
          include_remote: !!f.remoteOk,
          max_results: 50,
        })
      ),

    /* Records the swipe AND says whether it became a match, in one trip.
       Writing the row on its own tells the app nothing useful — the
       connection is created by a trigger, server-side, and the client has
       no honest way to know that happened. */
    swipe: (toId, direction) =>
      call(() => sb.rpc("swipe_and_check", { to_user: toId, dir: direction })),

    /* everyone you've matched with, with enough to draw the row */
    connections: () => call(() => sb.rpc("my_connections")),

    /* People who have asked to play with you and are still waiting.
       Needs the server because you can only see your own swipes — which
       is precisely why nobody could tell they had been asked. */
    requests: () => call(() => sb.rpc("incoming_requests")),
    /* 58_sent_requests.sql: who I've asked and who hasn't answered yet,
       and taking one back. */
    sent: () => call(() => sb.rpc("my_sent_requests")),
    cancelRequest: (who) => call(() => sb.rpc("cancel_request", { who })),
    requestCount: () => call(() => sb.rpc("incoming_request_count")),
  };

  /* ---------------- CHAT ---------------- */
  const chat = {
    /* The message list in one request: who it's with, their photo, the
       last thing said, and how many you haven't read. Done row by row
       this was forty queries to draw ten conversations. */
    list: () => call(() => sb.rpc("my_conversations")),

    /* find (or open) the conversation with someone you've matched with */
    dmWith: (userId) => call(() => sb.rpc("dm_with", { other: userId })),

    /* a band's group chat, creating it on first use */
    bandConversation: (bandId) =>
      call(() => sb.rpc("band_conversation", { band: bandId })),

    /* everyone in a conversation, so a band thread can label who spoke */
    people: (conversationId) =>
      call(() => sb.rpc("conversation_people", { convo: conversationId })),

    conversations: () =>
      call(() =>
        sb.from("conversation_members")
          .select("conversation_id, last_read_at, conversations(id, kind, band_id)")
      ),

    /* keyset pagination. pass the created_at of the oldest message you
       already have as `before`. Never use .range()/offset here — at 5,000
       messages an offset query walks every row it skips. */
    messages: (conversationId, before = null, pageSize = 40) =>
      call(() =>
        sb.rpc("messages_page", {
          convo: conversationId,
          before: before,
          page_size: pageSize,
        })
      ),

    send: (conversationId, body) =>
      call(async () => {
        const me = await uid();
        return sb.from("messages").insert({
          conversation_id: conversationId,
          sender_id: me,
          body,
        }).select().single();
      }),

    /*  Delete a message you sent - for everybody, like Unsend.
        48_delete_messages.sql only ever deletes the caller's own
        message. A clip's file goes too: Storage, not SQL, removes
        files, and 07_storage.sql lets you delete your own clips. */
    deleteMessage: (messageId) =>
      call(async () => {
        const r = await sb.rpc("delete_my_message", { msg: messageId });
        if (r.error) return r;
        const row = (r.data || [])[0];
        if (row && row.clip_path) {
          try { await sb.storage.from("jam-clips").remove([row.clip_path]); } catch (e) {}
        }
        return { data: row || null, error: null };
      }),

    /* live updates. this is the moment the app stops being a demo */
    subscribe(conversationId, onMessage, onDelete) {
      const ch = sb
        .channel("convo:" + conversationId)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "messages",
            filter: "conversation_id=eq." + conversationId },
          (payload) => onMessage(payload.new)
        );
      /*  Supabase cannot filter deletes and sends only the deleted
          message's id - which is all the app needs: if that id is on
          screen, the bubble goes. */
      if (onDelete) ch.on(
          "postgres_changes",
          { event: "DELETE", schema: "public", table: "messages" },
          (payload) => { const id = payload.old && payload.old.id; if (id) onDelete(id); }
        );
      return ch.subscribe();
    },
    unsubscribe: (channel) => sb.removeChannel(channel),

    /* Somebody, anybody, posted.

       This hands back only the signal, not the row. A realtime payload
       carries the raw `posts` record, which lacks the author's name,
       handle and photo and the counts that feed_page assembles — so
       rendering straight from it would put a nameless post on screen.
       The app refetches page one instead: cheap, and always the right
       shape. */
    watchPosts(onNewPost) {
      return sb
        .channel("feed:new")
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "posts" },
          (payload) => onNewPost(payload.new)
        )
        .subscribe();
    },

    /*  Read up to `upTo` - the newest message's own created_at, which
        is the server's clock - or now, whichever is later. Using this
        device's clock alone left messages unread for good whenever it
        ran behind the server. The string is sent as the server wrote
        it, microseconds and all: rounding it to milliseconds would put
        last_read_at a hair BEFORE the message, still unread. */
    markRead: (conversationId, upTo) =>
      call(async () => {
        const me = await uid();
        const now = new Date();
        const t = upTo ? Date.parse(upTo) : NaN;
        const at = (!isNaN(t) && t >= now.getTime()) ? String(upTo) : now.toISOString();
        return sb.from("conversation_members")
          .update({ last_read_at: at })
          .eq("conversation_id", conversationId)
          .eq("user_id", me);
      }),
  };

  /* ---------------- JAM CLIPS ---------------- */
  const clips = {
    /* peaks are computed on the client at record time and stored on the row —
       decoding audio just to draw a waveform in a list is slow and drains battery */
    async send(conversationId, blob, { durationMs, peaks, label }) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));

      /*  A VIDEO SENT IN A MESSAGE STAYS A VIDEO.

          The extension used to be worked out from one question —
          "is this mp4?" — and everything became .m4a or .webm,
          because this path only ever carried audio. Sending a video
          meant having its picture stripped off first.

          A message is where somebody sends thirty seconds of
          themselves playing the riff they cannot describe, and the
          picture is most of the point. The radio is different and
          stays audio-only, deliberately. 42_chat_video.sql opens
          the bucket; this stops forcing the file into an audio
          shape on the way in. */
      const type = baseType(blob.type) || "audio/webm";
      const isVideo = type.startsWith("video/");
      const EXT = {
        "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
        "video/x-m4v": "m4v",
        "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/mpeg": "mp3",
        "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav",
        "audio/ogg": "ogg", "audio/opus": "opus", "audio/aac": "aac",
      };
      const ext = EXT[type] || (isVideo ? "mp4" : "webm");
      const id = crypto.randomUUID();
      const path = `clips/${conversationId}/${id}.${ext}`;

      const up = await call(() =>
        sb.storage.from("jam-clips").upload(path, blob, {
          contentType: type,
          cacheControl: "3600",
        })
      );
      if (up.error) return up;

      return call(() =>
        sb.from("messages").insert({
          conversation_id: conversationId,
          sender_id: me,
          clip_path: path,
          clip_mime: type,
          clip_duration_ms: Math.round(durationMs || 0),
          /*  Peaks draw a waveform, which a video does not have and
              does not need — it has a picture. */
          clip_peaks: isVideo ? [] : (peaks || []),
          clip_label: label || (isVideo ? "Video" : "Jam clip"),
        }).select().single()
      );
    },

    /* short-lived signed URL. If the sender is later blocked or leaves,
       a fresh URL simply isn't issued — which is why we never hand out
       permanent public links. */
    url: (path, seconds = 3600) =>
      call(() => sb.storage.from("jam-clips").createSignedUrl(path, seconds)),
  };

  /* ---------------- BANDS ---------------- */
  const bands = {
    /* Each of these answers a whole screen in one request. The older
       versions below fetched a band, then its roster, then its diary,
       then a profile per member — about a dozen round trips to draw one
       page, every time it opened. */
    mine: () => call(() => sb.rpc("my_bands")),
    roster: (bandId) => call(() => sb.rpc("band_roster", { b: bandId })),
    schedule: (bandId) => call(() => sb.rpc("band_schedule", { b: bandId })),

    /* Creating a band, joining it and opening its group chat are one act.
       Split across three calls, any one can fail and leave a band with
       nobody in it. */
    create: (f) =>
      call(() => sb.rpc("create_band", {
        p_name: f.name,
        p_city: f.city || null,
        p_genres: f.genres || [],
        p_about: f.about || null,
        p_my_instruments: f.myInstruments || [],
        p_my_role: f.myRole || null,
      })),

    join: (bandId, instruments, role) =>
      call(() => sb.rpc("join_band", {
        b: bandId, p_instruments: instruments || [], p_role: role || null,
      })),

    leave: (bandId) => call(() => sb.rpc("leave_band", { b: bandId })),

    /*  The venue's exact spot travels as p_lat / p_lng
        (45_band_events_edit.sql). They are only sent when there is
        one, and if the database has not had 45 run yet - so has no
        such arguments - the event is saved without the spot rather
        than not at all. */
    async addEvent(bandId, ev) {
      const args = {
        b: bandId,
        p_kind: ev.kind,
        p_starts_at: ev.startsAt,
        p_place: ev.place || null,
        p_address: ev.address || null,
        p_note: ev.note || null,
        p_ends_at: ev.endsAt || null,
        p_visibility: ev.visibility || null,
      };
      const pinned = ev.lat != null && ev.lng != null;
      if (pinned) { args.p_lat = ev.lat; args.p_lng = ev.lng; }
      const r = await call(() => sb.rpc("add_band_event", args));
      if (r.error && pinned && /PGRST202|42883/.test(String(r.error.code || "")) ) {
        delete args.p_lat; delete args.p_lng;
        return call(() => sb.rpc("add_band_event", args));
      }
      return r;
    },

    /*  The whole event as it should now be. A spot left out means
        "no spot" - the edit replaces, it does not merge. */
    editEvent: (eventId, ev) =>
      call(() => sb.rpc("edit_band_event", {
        e: eventId,
        p_kind: ev.kind,
        p_starts_at: ev.startsAt,
        p_place: ev.place || null,
        p_address: ev.address || null,
        p_note: ev.note || null,
        p_visibility: ev.visibility || null,
        p_lat: ev.lat != null ? ev.lat : null,
        p_lng: ev.lng != null ? ev.lng : null,
        p_ends_at: ev.endsAt || null,
      })),

    cancelEvent: (eventId) => call(() => sb.rpc("cancel_band_event", { e: eventId })),

    /*  A date's setlist (50_setlists.sql). Only the band can read or
        change one, even on a public gig. The whole list is sent as it
        should now be; an empty list removes it. base is the saved-at
        time the app loaded (null if there was none), so a second
        person's save is never wiped without them being told; force
        saves anyway once they have been. */
    saveSetlist: (eventId, songs, base, force) =>
      call(() => sb.rpc("save_event_setlist", {
        e: eventId,
        p_songs: songs || [],
        p_base: base || null,
        p_force: !!force,
      })),

    /* the band's recent setlists, past dates too, to start a new one from */
    recentSetlists: (bandId) =>
      call(() => sb.rpc("band_recent_setlists", { b: bandId, limit_n: 12 })),

    /* everything coming up across all your bands — what reminders read */
    schedule_mine: (days) => call(() => sb.rpc("my_schedule", { days: days || 30 })),

    /* for people who only want to listen */
    gigsNearMe: (miles, days) =>
      call(() => sb.rpc("gigs_near_me", { radius_miles: miles ?? 25, days: days || 30 })),
    /*  Gigs announced in the feed, pinned to the map or not
        (56_gig_posts.sql). */
    gigPostsNear: (miles, days) =>
      call(() => sb.rpc("gig_posts_near", { radius_miles: miles ?? 25, days: days || 60 })),

    /* The public half of a band, for anyone who is not in it: the
       name, the city, how many play in it, the next public gig, and
       where the person asking stands with it. */
    page: (bandId) => call(() => sb.rpc("band_page", { b: bandId })),

    /* Joining is asking. A member can read the rehearsal address,
       which is usually somebody's home. */
    askToJoin: (bandId, instruments, role, note) =>
      call(() =>
        sb.rpc("ask_to_join_band", {
          b: bandId,
          p_instruments: instruments || [],
          p_role: role || null,
          p_note: note || null,
        })),

    /* Taking somebody off the roster. Admin only, and it refuses to
       strand a band without an admin or to empty it. */
    removeMember: (bandId, userId) =>
      call(() => sb.rpc("remove_band_member", { b: bandId, who: userId })),

    /* everyone waiting on an answer from a band you run */
    requests: (bandId) => call(() => sb.rpc("band_requests", { b: bandId || null })),
    requestCount: () => call(() => sb.rpc("band_request_count")),
    answerRequest: (requestId, yes) =>
      call(() => sb.rpc("answer_band_request", { req: requestId, yes: !!yes })),

    /*  INVITING SOMEBODY IN — the other direction.
        
        Asking to join has existed since 17_gigs.sql: you ask, a
        member says yes. That stops anybody walking into a band
        uninvited. What was missing is the band reaching OUT, which
        is the half that makes a band feel like yours — you add the
        people you actually play with, rather than waiting for them
        to find you and ask.

        29_band_invites.sql has had all five of these since it was
        written. Nothing in the app ever called them. */
    invite: (bandId, userId, instruments, role, note) =>
      call(() =>
        sb.rpc("invite_to_band", {
          b: bandId,
          who: userId,
          p_instruments: instruments || [],
          p_role: role || null,
          p_note: note || null,
        })),

    /* invitations waiting for YOU */
    invites: () => call(() => sb.rpc("my_band_invites")),
    inviteCount: () => call(() => sb.rpc("my_band_invite_count")),
    answerInvite: (inviteId, yes) =>
      call(() => sb.rpc("answer_band_invite", { inv: inviteId, yes: !!yes })),

    /* taking one back, by whoever sent it */
    withdrawInvite: (inviteId) =>
      call(() => sb.rpc("withdraw_band_invite", { inv: inviteId })),

    media: (bandId) =>
      call(() =>
        sb.from("band_media").select("*").eq("band_id", bandId)
          .order("created_at", { ascending: false })
      ),

    /*  PUTTING THE RECORDING SOMEWHERE OTHER PEOPLE CAN HEAR IT.

        band_media has existed since the first schema, with a
        storage_path column and a policy letting members insert. The
        reader above has existed just as long. Nothing ever wrote to
        it, and nothing ever called the reader either.

        What the app did instead: the "Add a recording or clip" form
        asked for a file, put the title and the key in localStorage,
        and threw the file away without a word. The person believed
        they had uploaded a rehearsal video. It existed on that one
        phone, as a row with no audio behind it, which is why tapping
        play did nothing at all.

        Same bucket and the same shape as every other upload here, so
        the file is reachable by anyone allowed to see the row, and if
        the insert fails the uploaded file is removed rather than left
        orphaned in storage paying for itself forever. */
    async addMedia(bandId, blob, meta) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));
      if (!bandId) return fail(new Error("which band?"));
      if (!blob) return fail(new Error("no file chosen"));

      meta = meta || {};
      const type = baseType(blob.type) || "application/octet-stream";
      const EXT = { "audio/mpeg":"mp3", "audio/mp4":"m4a", "audio/aac":"aac",
                    "audio/wav":"wav", "audio/x-wav":"wav", "audio/aiff":"aiff",
                    "audio/flac":"flac", "audio/ogg":"ogg", "audio/opus":"opus",
                    "video/mp4":"mp4", "video/quicktime":"mov",
                    "video/webm":"webm", "video/x-m4v":"m4v" };
      /*  Fall back to the name the person's own file had rather than
          guessing: a phone can hand over a blob with no type at all,
          and an extension the bucket does not recognise means a file
          that downloads instead of playing. */
      const fromName = (blob.name || "").split(".").pop();
      const ext = EXT[type] || (/^[a-z0-9]{2,4}$/i.test(fromName) ? fromName.toLowerCase() : "bin");

      const path = `${me}/band/${bandId}/${crypto.randomUUID()}.${ext}`;
      const up = await call(() =>
        sb.storage.from("jammy-media").upload(path, blob, { contentType: type, cacheControl: "3600" })
      );
      if (up.error) return up;

      const row = {
        band_id: bandId,
        media: meta.media === "track" ? "track" : "clip",
        title: meta.title || "Untitled",
        storage_path: path,
        visibility: meta.visibility === "public" ? "public" : "members",
        uploaded_by: me,
      };
      if (row.media === "track") {
        if (meta.key) row.key = meta.key;
        /*  The column is checked 20..400 in the database. Sending
            something outside it throws the whole upload away after the
            file has already gone up, so it is clamped here too. */
        if (meta.bpm) row.bpm = Math.min(400, Math.max(20, Math.round(meta.bpm)));
      } else if (meta.clip_kind) {
        row.clip_kind = meta.clip_kind;
      }
      if (meta.duration_ms) row.duration_ms = Math.round(meta.duration_ms);
      if (meta.thumb_path) row.thumb_path = meta.thumb_path;

      const saved = await call(() =>
        sb.from("band_media").insert(row).select("*").single());
      if (saved.error) {
        await call(() => sb.storage.from("jammy-media").remove([path]));
        return saved;
      }
      return saved;
    },

    removeMedia: (id) =>
      call(() => sb.from("band_media").delete().eq("id", id)),
  };


  /* ---------------- FEED ---------------- */
  /*  Finding people, on the server.

      The app used to search the discovery deck it already had,
      which meant you could only find somebody the app had already
      chosen to show you — so Ragtime Kid on Bainbridge Island
      could not find Sophia in Boston however carefully he typed
      her name. These ask the database. */
  const find = {
    people: (q, lim) => call(() => sb.rpc("search_people", { q, lim: lim || 20 })),
    bands: (q, lim) => call(() => sb.rpc("search_bands", { q, lim: lim || 20 })),
  };

  const feed = {
    /* one query, counts already on the row, blocks filtered in the database.
       The old version pulled every like and comment row just to show a number. */
    /* The cursor is the last row's time AND its id. Time alone looked
       enough until two posts landed in the same second, and then the next
       page quietly skipped every post that shared the boundary — which is
       most likely exactly when the feed is busy. */
    posts: (before = null, pageSize = 20, beforeId = null) =>
      call(() => sb.rpc("feed_page", {
        before: before, page_size: pageSize, before_id: beforeId,
      })),

    /*  The ranked feed (44_feed_ranked.sql): nearby posts and gigs
        float up, fresh still wins overall. asOf comes back on every
        row of the first page and is passed back unchanged for the
        rest, so the order cannot shift under somebody scrolling.
        The cursor is the last row's score and id. */
    ranked: (asOf = null, afterScore = null, afterId = null, pageSize = 20, nearMiles = 25) =>
      call(() => sb.rpc("feed_ranked", {
        p_as_of: asOf, p_after_score: afterScore, p_after_id: afterId,
        page_size: pageSize, near_miles: nearMiles,
      })),

    /*  Everything you have posted, newest first, for your You page.

        Read straight from the table - the "read posts" policy already
        lets a signed-in person read posts - because the feed is the
        wrong source for this: it is a page of everybody's newest
        twenty, so your own post from last week was simply not in it,
        and the You page said "Nothing posted yet" to people who had.
        The columns are the ones feed_page() returns, so the app turns
        these rows into posts the same way. */
    mine: (limit = 60) =>
      call(async () => {
        const me = await uid();
        if (!me) return { data: [], error: null };
        return sb.from("posts")
          .select("id,author_id,body,tag,track_id,media_path,fields,created_at," +
                  "like_count,comment_count,band_id,edited_at,poster_path,lat,lng,place")
          .eq("author_id", me)
          .order("created_at", { ascending: false })
          .limit(limit);
      }),
    /*  bandId is the VOICE the post speaks in, never its author.

        author_id stays the person who wrote it, always. That is what
        keeps blocking, reporting and banning working: they act on a
        person who can answer for what was said, not on an abstraction
        four people share. 28_band_voice.sql has the full reasoning.

        band_id is left out of the insert entirely when no band was
        chosen, so this keeps working unchanged against a database
        that has not had migration 28 run on it yet. */
    post: (body, tag, trackId, mediaPath, bandId) =>
      call(async () => {
        const me = await uid();
        const row = {
          author_id: me, body, tag: tag || null, track_id: trackId || null,
          media_path: mediaPath || null,
        };
        if (bandId) row.band_id = bandId;
        return sb.from("posts").insert(row).select().single();
      }),

    /* A picture or a video on a post.

       Every file goes to <your user id>/… because the storage rule checks
       that the first folder is your own id — that is what stops one person
       writing over another's. The bucket is public to read, like every
       social app, so the URL can go straight in an <img> or <video>. */
    async upload(blob, kind) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));
      const type = baseType(blob.type) || (kind === "video" ? "video/mp4" : "image/jpeg");
      const ext = ({
        "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
        "image/gif": "gif", "video/mp4": "mp4", "video/webm": "webm",
        "video/quicktime": "mov",
      })[type] || (kind === "video" ? "mp4" : "jpg");

      /* one number, the same one the bucket holds */
      if (blob.size > MAX_UPLOAD)
        return fail(new Error(
          `That file is ${Math.round(blob.size / 1048576)}MB and the limit is ${MAX_UPLOAD / 1048576}MB. ` +
          `Choose a shorter part of it and try again.`));

      const path = `${me}/posts/${crypto.randomUUID()}.${ext}`;
      const up = await call(() =>
        sb.storage.from("jammy-media").upload(path, blob, {
          contentType: type, cacheControl: "3600",
        })
      );
      if (up.error) return up;
      return { data: path, error: null };
    },

    /* The bucket is public, so this needs no round trip and never expires. */
    mediaUrl: (path) =>
      path ? sb.storage.from("jammy-media").getPublicUrl(path).data.publicUrl : null,

    remove: (postId) =>
      call(() => sb.from("posts").delete().eq("id", postId)),

    /*  Changing a post you have already made.

        There was nothing here at all, and the composer's save
        wrote into the demo's local array instead — so editing a
        real post appeared to work and vanished on the next redraw.

        An RPC rather than an update through the table, because the
        rules about what an edit may touch (not the author, not the
        picture, not the band it speaks for) belong in one place on
        the server. See 36_edit_post.sql. */
    /*  Move, add or take off the location of your own post. edit_post()
        does not take one, and the "write own posts" policy already
        lets you update your own row, so this goes straight to it. Only
        ever called for a gig or a room - the kinds of post that are
        meant to be found. */
    setPin: (postId, pin) =>
      call(() => sb.from("posts").update(pin && isFinite(pin.lat) && isFinite(pin.lng)
        ? { lat: pin.lat, lng: pin.lng, place: pin.place ? String(pin.place).slice(0, 120) : null }
        : { lat: null, lng: null, place: null }).eq("id", postId)),
    edit: (postId, { body, fields, trackId } = {}) =>
      call(() => sb.rpc("edit_post", {
        p_id: postId,
        p_body: body || "",
        p_fields: fields || {},
        p_track_id: trackId || null,
      })),
    like: (postId, on) =>
      call(async () => {
        const me = await uid();
        return on
          ? sb.from("post_likes").upsert({ post_id: postId, user_id: me })
          : sb.from("post_likes").delete().eq("post_id", postId).eq("user_id", me);
      }),
    /* comments, paged by cursor like everything else */
    comments: (postId, before = null, pageSize = 30) =>
      call(() => sb.rpc("comments_page", {
        post: postId, before: before, page_size: pageSize,
      })),

    comment: (postId, body) =>
      call(async () => {
        const me = await uid();
        return sb.from("post_comments").insert({
          post_id: postId, author_id: me, body,
        }).select("id, body, created_at, author_id").single();
      }),

    deleteComment: (id) =>
      call(() => sb.from("post_comments").delete().eq("id", id)),

    /* live comments while the sheet is open, so two people reading the same
       post see each other type */
    subscribeComments(postId, onComment) {
      return sb.channel("post:" + postId)
        .on("postgres_changes",
          { event: "INSERT", schema: "public", table: "post_comments",
            filter: "post_id=eq." + postId },
          (payload) => onComment(payload.new))
        .subscribe();
    },
    unsubscribe: (channel) => sb.removeChannel(channel),

    /* who liked a post — used for the "x and 3 others" line */
    likers: (postId, limit = 12) =>
      call(() => sb.from("post_likes")
        .select("user_id, profiles(display_name, handle, photo_path)")
        .eq("post_id", postId).limit(limit)),
  };

  /* ---------------- YOUR ACCOUNT ---------------- */
  /*  "Free to jam" — the strip at the top of the feed.

      It replaced a stories rail that returned [] for every signed-in
      person, so it has never shown anything in the live app. The
      reasoning for choosing availability over stories is written out
      in 39_free_to_jam.sql. */
  const free = {
    /*  Until when, or null to clear. The server caps it at a week:
        availability somebody set and forgot sends people to a
        musician who is not there. */
    set: (until) => call(() => sb.rpc("set_free_until", { p_until: until })),
    nearby: (radiusMiles = 30, limit = 20) =>
      call(() => sb.rpc("free_nearby", { radius_miles: radiusMiles, max_results: limit })),
  };

  /*  THE AD DESK — Stella's side of the business.

      "build a place for me, as the moderator of this entire thing,
      to manage the ads... to vet each ad, to charge a price, to get
      paid before it goes up."

      Every one of these is security definer and checks is_staff()
      in its own body, so having them here is not a way in: an
      ordinary member calling ad_queue() gets nothing and calling
      approve_ad() gets "not authorised". 40_ad_desk.sql has the
      reasoning. */
  /*  WHERE THE JAM IS.

      Deliberately no Google Maps API. Its JavaScript library needs
      a key tied to a billing account, and a key that ships inside a
      web page is a key anybody can read — with Stella's card behind
      it. None of this needs one: navigation is a plain link to
      whatever maps app the person already has, the map is
      OpenStreetMap tiles, and finding an address is Nominatim,
      OpenStreetMap's own geocoder. All free, all keyless.
      41_jam_map.sql has the full reasoning. */
  const map = {
    nearby: (lat, lng, radiusMiles = 25, limit = 60) =>
      call(() => sb.rpc("jams_nearby", {
        p_lat: lat, p_lng: lng, radius_miles: radiusMiles, max_results: limit })),

    /*  Turn what somebody typed into a point.

        Nominatim (OpenStreetMap's free search) has three rules for
        apps that use its public server, and this keeps all three:

          - no search-as-you-type. The app only searches when somebody
            presses Find (or Enter) - never on each keystroke, which is
            what the first version did.
          - no more than one request a second for the WHOLE app. Calls
            here queue behind each other, a little over a second apart.
          - cache what you can. The same words asked twice are answered
            from memory.

        `near` ({lat,lng}) leans the results toward where the person is
        without fencing them in, so "The Lilypad" finds the one in
        Cambridge first, not one in another country. */
    async search(q, near) {
      if (!q || q.trim().length < 3) return { data: [], error: null };
      const key = q.trim().toLowerCase() + "|" + (near ? near.lat.toFixed(1) + "," + near.lng.toFixed(1) : "");
      if (PLACE_CACHE.has(key)) return { data: PLACE_CACHE.get(key), error: null };
      let url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&namedetails=1&q=" +
        encodeURIComponent(q.trim());
      if (near && isFinite(near.lat) && isFinite(near.lng)) {
        const d = 0.6;
        url += "&viewbox=" + [near.lng - d, near.lat + d, near.lng + d, near.lat - d].map(n => n.toFixed(4)).join(",") +
               "&bounded=0";
      }
      const r = await politeFetch(url);
      if (r.error) return r;
      const out = (r.data || []).map(x => {
        const parts = String(x.display_name || "").split(",").map(t => t.trim()).filter(Boolean);
        const name = (x.namedetails && (x.namedetails.name || x.namedetails["name:en"])) || x.name || parts[0] || "";
        const a = x.address || {};
        const town = a.city || a.town || a.village || a.suburb || a.county || "";
        return {
          lat: Number(x.lat), lng: Number(x.lon),
          /*  display_name is the whole postal hierarchy and far too
              long for a line in a post. The name people would say,
              and the town, are enough. */
          name,
          place: [name, town && town !== name ? town : ""].filter(Boolean).join(", "),
          full: x.display_name,
        };
      }).filter(x => isFinite(x.lat) && isFinite(x.lng));
      PLACE_CACHE.set(key, out);
      return { data: out, error: null };
    },

    /*  The name of the spot under a dropped pin. One request per pin
        dropped, through the same queue. */
    async reverse(lat, lng) {
      const r = await politeFetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&namedetails=1&lat=" +
        encodeURIComponent(lat) + "&lon=" + encodeURIComponent(lng));
      if (r.error) return r;
      const x = r.data || {};
      const a = x.address || {};
      const name = (x.namedetails && x.namedetails.name) || x.name ||
        [a.house_number, a.road].filter(Boolean).join(" ") || "";
      const town = a.city || a.town || a.village || a.suburb || "";
      /*  For "where are you": the town people would say, and the
          state or region code where there is one - "Bainbridge
          Island, WA" - rather than a street address. */
      const area = a.city || a.town || a.village || a.hamlet || a.suburb || a.municipality || a.county || "";
      const iso = String(a["ISO3166-2-lvl4"] || "");
      const region = /^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(iso) ? iso.split("-")[1] : (a.state || "");
      return { data: { name, place: [name, town && town !== name ? town : ""].filter(Boolean).join(", "),
                       town: area, label: [area, region].filter(Boolean).join(", ") }, error: null };
    },
  };

  /*  One request at a time to Nominatim, at least 1.1 seconds apart,
      whoever asks. */
  const PLACE_CACHE = new Map();
  let placeChain = Promise.resolve(), placeLast = 0;
  function politeFetch(url) {
    const run = async () => {
      const wait = placeLast + 1100 - Date.now();
      if (wait > 0) await new Promise(res => setTimeout(res, wait));
      placeLast = Date.now();
      try {
        const r = await fetch(url, { headers: { "Accept-Language": "en" } });
        if (!r.ok) return fail(new Error("Couldn't look that up just now"));
        return { data: await r.json(), error: null };
      } catch (e) { return fail(new Error("Couldn't look that up just now")); }
    };
    const p = placeChain.then(run, run);
    placeChain = p.catch(() => {});
    return p;
  }

  /*  THE SAFETY QUEUE — staff only.

      Every function here is security definer and checks is_staff()
      in its own body, exactly like the ad desk: a member who calls
      them is told "not authorised". backend/51_moderation.sql. */
  const mod = {
    counts: () => call(() => sb.rpc("mod_counts")),
    queue: (status = "open") => call(() => sb.rpc("mod_queue", { p_status: status, p_limit: 200 })),
    detail: (caseId) => call(() => sb.rpc("mod_case_detail", { p_case: caseId })),
    decide: (caseId, d) => call(() => sb.rpc("mod_decide", {
      p_case: caseId, p_decision: d.decision, p_remove: !!d.remove, p_penalty: d.penalty || "none",
      p_days: d.days ?? null, p_rule: d.rule || null, p_message: d.message || null, p_note: d.note || null,
    })),
    openCase: (kind, id, note) => call(() => sb.rpc("mod_open_case", { p_kind: kind, p_id: id, p_note: note || null })),
    note: (caseId, note, kind = "note") => call(() => sb.rpc("mod_add_note", { p_case: caseId, p_note: note, p_kind: kind })),
    sendResources: (caseId) => call(() => sb.rpc("mod_send_resources", { p_case: caseId })),
    lift: (userId, note) => call(() => sb.rpc("mod_lift", { p_user: userId, p_note: note || null })),
    appeals: (status = "open") => call(() => sb.rpc("mod_appeals", { p_status: status })),
    decideAppeal: (id, overturn, message, note) => call(() => sb.rpc("mod_decide_appeal", {
      p_appeal: id, p_overturn: !!overturn, p_message: message || null, p_note: note || null,
    })),
    findUser: (q) => call(() => sb.rpc("mod_find_user", { p_q: q })),
    /*  Reported files. Voice clips live in the private jam-clips
        bucket, and staff may open a clip only while it is held for a
        case ("staff read held media"); everything else is in the
        public media bucket. */
    mediaUrl: async (path, isClip) => {
      if (!path) return null;
      if (isClip) {
        const r = await sb.storage.from("jam-clips").createSignedUrl(path, 600);
        return r && r.data ? r.data.signedUrl : null;
      }
      return sb.storage.from("jammy-media").getPublicUrl(path).data.publicUrl;
    },
  };

  const ads = {
    /*  Whether this account can run the business. is_staff() takes
        no argument and answers about the caller, so it cannot be
        used to ask about anybody else. */
    amStaff: () => call(() => sb.rpc("is_staff")),
    queue: (status = "pending") => call(() => sb.rpc("ad_queue", { p_status: status })),
    waiting: () => call(() => sb.rpc("ad_queue_count")),
    markPaid: (req, cents, ref) =>
      call(() => sb.rpc("mark_ad_paid", { req, cents: cents ?? null, ref: ref || null })),
    unmarkPaid: (req) => call(() => sb.rpc("unmark_ad_paid", { req })),
    /*  allowUnpaid is deliberately a separate argument rather than
        something the caller can forget: the server refuses an
        unpaid placement unless it is explicitly told the placement
        is free. */
    approve: (req, weeks, allowUnpaid) =>
      call(() => sb.rpc("approve_ad",
        { req, weeks: weeks || 1, allow_unpaid: !!allowUnpaid })),
    decline: (req, reason) => call(() => sb.rpc("decline_ad", { req, reason: reason || null })),
    end: (req) => call(() => sb.rpc("end_ad", { req })),
    /*  The submission door, used by advertise.html, not by the app.
        It is the one call in this file a signed-out stranger may
        make, which is why the function validates everything itself
        and rate-limits. */
    submit: (fields) => call(() => sb.rpc("submit_ad_request", fields)),
    /*  The paid promotions this person may be shown, least-shown
        first. The server decides WHICH; the app decides WHERE. */
    forFeed: (max = 4) => call(() => sb.rpc("feed_ads", { max_ads: max })),
    /*  "impression" when one is actually on screen, "click" on its
        button. The server counts a repeat view within half an hour
        as one, so an advertiser's numbers stay honest. */
    log: (adId, kind) => call(() => sb.rpc("log_ad_event", { p_ad: adId, p_kind: kind })),
  };

  const account = {
    /* Everything Jammy holds about you, as one JSON document — the
       "Download my data" the privacy policy promises. Neither of these
       takes a user id, on purpose: a function that did would be one
       mistake away from handing out somebody else's life. */
    export: () => call(() => sb.rpc("export_my_data")),

    /* Permanent, and it needs the word "delete". Apple rejects apps that
       let you create an account and not remove it. */
    remove: (confirm) => call(() => sb.rpc("delete_my_account", { confirm })),
  };

  /* ---------------- RADIO ---------------- */
  const radio = {
    chart: () =>
      call(() =>
        sb.from("weekly_chart_v")
          .select("*, tracks(title, key, bpm, audio_path, profiles(display_name, handle))")
          .order("score", { ascending: false })
          .limit(10)
      ),
    /* Putting a recording on your profile.

       The sheet that asks for this used to read the title, the key and the
       tempo and throw the audio file away, then say "Published — you're in
       the rotation". The file goes to storage now and the row points at it,
       so pressing play opens the actual recording. */
    async upload(blob, { title, key, bpm, durationMs, cover } = {}) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));
      if (!blob || !blob.size) return fail(new Error("Pick an audio file first."));
      /*  MAX_UPLOAD matches the bucket (34_bigger_uploads.sql). It used
          to say 40MB while the bucket itself was set to 25, so files
          between the two were accepted here and thrown out by the
          server with a storage error instead of a sentence. Two numbers
          for one rule, and they disagreed. One number now, and the
          server is still the one that decides. */
      if (blob.size > MAX_UPLOAD)
        return fail(new Error(
          `That file is ${Math.round(blob.size / 1048576)}MB and the limit is ${MAX_UPLOAD / 1048576}MB. ` +
          `Choose a shorter part of it and try again.`));

      const type = baseType(blob.type) || "audio/mpeg";
      const ext = ({ "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
                     "audio/wav": "wav", "audio/x-wav": "wav", "audio/ogg": "ogg",
                     "audio/webm": "webm", "audio/flac": "flac" })[type]
                || (blob.name && blob.name.split(".").pop()) || "mp3";

      const path = `${me}/tracks/${crypto.randomUUID()}.${ext}`;
      const up = await call(() =>
        sb.storage.from("jammy-media").upload(path, blob, { contentType: type, cacheControl: "3600" })
      );
      if (up.error) return up;

      /*  The cover picture, if there is one. A cover that fails to
          upload does not cost anybody their track: it goes up without
          one, and coverFailed says so. */
      let cover_path = null, coverFailed = false;
      if (cover && cover.size) {
        const cp = `${me}/covers/${crypto.randomUUID()}.jpg`;
        const cu = await call(() =>
          sb.storage.from("jammy-media").upload(cp, cover, { contentType: "image/jpeg", cacheControl: "3600" }));
        if (cu.error) coverFailed = true; else cover_path = cp;
      }

      const r = await call(() =>
        sb.from("tracks").insert({
          owner_id: me,
          title: (title || "Untitled").slice(0, 120),
          audio_path: path,
          key: key || null,
          bpm: bpm || null,
          duration_ms: durationMs || null,
          cover_path,
        }).select().single()
      );
      if (!r.error && coverFailed && r.data) r.data.coverFailed = true;
      return r;
    },

    /*  Change (or, with null, remove) a track's cover picture. The new
        picture is in place before the old one is deleted, so a failure
        part-way leaves the track with a cover rather than a hole. */
    async setCover(trackId, blob) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));
      const old = await call(() => sb.from("tracks").select("cover_path").eq("id", trackId).single());
      if (old.error) return old;
      let cp = null;
      if (blob) {
        cp = `${me}/covers/${crypto.randomUUID()}.jpg`;
        const cu = await call(() =>
          sb.storage.from("jammy-media").upload(cp, blob, { contentType: "image/jpeg", cacheControl: "3600" }));
        if (cu.error) return cu;
      }
      const r = await call(() => sb.from("tracks").update({ cover_path: cp }).eq("id", trackId).select("id, cover_path").single());
      if (r.error) { if (cp) await call(() => sb.storage.from("jammy-media").remove([cp])); return r; }
      const was = old.data && old.data.cover_path;
      if (was && was !== cp) await call(() => sb.storage.from("jammy-media").remove([was]));
      return r;
    },

    /* The bucket is public to read, so this needs no round trip. */
    url: (path) =>
      path ? sb.storage.from("jammy-media").getPublicUrl(path).data.publicUrl : null,

    mine: () => call(async () => {
      const me = await uid();
      return sb.rpc("tracks_by", { who: me });
    }),

    /*  Somebody else's recordings.

        Until now nothing asked the server for these, so a profile had
        nothing real to show and the app invented a track instead —
        "Their track", A minor, 100 bpm, no file — on every profile it
        drew. Ragtime Kid had uploaded nothing and his profile still
        listed a song.

        tracks_by() already does the right thing for other people: it
        hides private tracks, banned accounts and anyone blocked in
        either direction. It only ever needed calling. */
    of: (who) => call(() => sb.rpc("tracks_by", { who })),

    /* Taking a recording down: off your profile, off the radio, and the
       file itself out of storage.

       The row goes first and the file second, deliberately. If the file
       went first and the row failed, you would be left with a track that
       plays nothing. This way round the worst case is a file nobody can
       reach any more, which costs a little space and breaks nothing —
       and the chart entry goes either way, because play_daily cascades
       from tracks. */
    async removeTrack(id) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));

      const found = await call(() =>
        sb.from("tracks").select("audio_path, owner_id").eq("id", id).single()
      );
      if (found.error) return found;
      if (found.data && found.data.owner_id !== me)
        return fail(new Error("that recording isn't yours"));

      const gone = await call(() => sb.from("tracks").delete().eq("id", id));
      if (gone.error) return gone;

      const path = found.data && found.data.audio_path;
      if (path) {
        /* Best effort. The recording is already off Jammy at this point,
           so a failure here is not worth telling anybody about. */
        try { await sb.storage.from("jammy-media").remove([path]); } catch (e) {}
      }
      return { data: true, error: null };
    },

    /* Fifteen seconds counts as a play. The real rule is the roll_up_play
       trigger in the database — this only avoids a round trip that the
       server would throw away, so the two numbers must agree. A play
       counts once per person per track per day however often it is
       played, which is what stops the chart being climbed by tapping. */
    /*  The LENGTH rule lives on the server, not here.

        This threw away anything under fifteen seconds before it
        left the phone, so finishing a nine-second drum take sent
        nothing at all and the track showed 0 plays however many
        times it was played to the end.

        roll_up_play() decides now: fifteen seconds, or all of
        something shorter. One rule, in one place, and the server
        is the place because it is the one that cannot be argued
        with. Short taps still cost a round trip, which the dedupe
        and the trigger discard. */
    logPlay: (trackId, seconds, source) =>
      seconds <= 0
        ? Promise.resolve(ok(null))
        : call(async () => {
            const me = await uid();
            return sb.from("plays").insert({
              track_id: trackId,
              user_id: me || null,
              seconds: Math.round(seconds),
              source: source || "radio",
            });
          }),
  };

  /* ---------------- SAFETY ---------------- */
  const safety = {
    /* Ending a connection without blocking anybody. Blocking is for
       someone who frightens you; this is for someone you played with
       once and it didn't work. The server clears the connection and
       both swipes, so each goes back into the other's Discover. */
    disconnect: (id) => call(() => sb.rpc("disconnect_from", { who: id })),

    block: (id) =>
      call(async () => {
        const me = await uid();
        return sb.from("blocks").upsert({ blocker_id: me, blocked_id: id });
      }),
    unblock: (id) =>
      call(async () => {
        const me = await uid();
        return sb.from("blocks").delete().eq("blocker_id", me).eq("blocked_id", id);
      }),
    /* Who I blocked, with their names.

       This used to read the blocks table and join profiles, and the
       join always came back empty: "read profiles" hides anyone blocked
       in either direction, so you cannot read the profile of the person
       you blocked BECAUSE you blocked them. The Blocked accounts screen
       ended up listing rows with no name on them — on the one screen
       whose whole job is choosing between people.

       my_blocks() runs with the definer's rights and returns only rows
       where blocker_id is you, so it tells you about your own actions
       and nothing about who has blocked you. */
    blocked: () => call(() => sb.rpc("my_blocks")),
    /*  Report anything: a person, post, comment, message, jam card,
        track or band. file_report() copies the thing at that moment,
        puts it into a case, and tells the reporter it arrived (see
        backend/51_moderation.sql). It answers { case_id, already,
        urgent }: already = you had reported this one; urgent = a
        child at risk, self-harm or a threat, for which the app shows
        emergency numbers straight away. */
    report: ({ kind, id, userId, postId, messageId, commentId, reason, note }) => {
      const k = kind || (messageId ? "message" : commentId ? "comment" : postId ? "post" : "user");
      const t = id || messageId || commentId || postId || userId;
      return call(() => sb.rpc("file_report", { p_kind: k, p_id: t, p_reason: reason, p_note: note || null }));
    },
    myReports: () => call(() => sb.rpc("my_reports")),
    notices: () => call(() => sb.rpc("my_safety_notices")),
    markNoticesRead: () => call(() => sb.rpc("mark_safety_notices_read")),
    /*  Whether this account can be used right now, and how many new
        notices are waiting. Also ends a suspension whose time is up. */
    status: () => call(() => sb.rpc("my_account_status")),
    appeal: (actionId, reason) => call(() => sb.rpc("file_appeal", { p_action: actionId, p_reason: reason || null })),
    registerDevice: (token, platform) =>
      call(async () => {
        const me = await uid();
        return sb.from("device_tokens").upsert({
          user_id: me, token, platform,
          updated_at: new Date().toISOString(),
        });
      }),
  };

  /* ============================================================
     JAM CARDS — the thing people post somewhere else

     A photo, with one of two brand colours fading in under the
     facts of the jam, and the recording of it behind. It is the
     only thing anybody posts as a story; its other home is
     Instagram. See backend/43_jam_cards.sql.
     ============================================================ */
  const CARD_AUDIO_LIMIT = 25 * 1024 * 1024;
  const CARD_PHOTO_LIMIT = 15 * 1024 * 1024;
  const cards = {
    /*  The rail. A definer function, because it joins profiles, and
        profiles grants a fixed column list rather than the table. */
    recent: (lim) => call(() => sb.rpc("jam_cards_recent", { lim: lim || 30 })),

    mine: async () => {
      const me = await uid();
      /*  Signed out is not an error here: the rail simply has nothing
          of yours in it yet, and an error would put a red message on
          a screen where nothing is wrong. */
      if (!me) return { data: [], error: null };
      return call(() =>
        sb.from("jam_cards").select("*").eq("author", me)
          .order("created_at", { ascending: false }));
    },

    /*  Both files go up before the row, and if the row fails both
        come back down. An orphaned photo in a public bucket is a
        picture of somebody's rehearsal that nothing points at and
        nobody can find to delete. */
    async create(photo, audio, meta) {
      const me = await uid();
      if (!me) return fail(new Error("not signed in"));
      meta = meta || {};
      /*  A story plays its recording to everyone who opens it, so a
          card takes a clip, not a whole two-hour session: 25 MB is
          twenty-odd minutes of phone audio. Said here, in words,
          before anything is uploaded. */
      if (audio && audio.size > CARD_AUDIO_LIMIT)
        return fail(new Error(`That recording is ${Math.round(audio.size / 1048576)}MB. ` +
          `A jam card takes up to ${CARD_AUDIO_LIMIT / 1048576}MB - trim it to the best few minutes.`));
      if (photo && photo.size > CARD_PHOTO_LIMIT)
        return fail(new Error(`That photo is ${Math.round(photo.size / 1048576)}MB, over the ${CARD_PHOTO_LIMIT / 1048576}MB limit.`));
      const put = async (blob, kind) => {
        if (!blob) return null;
        const type = baseType(blob.type) || "application/octet-stream";
        const EXT = { "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp",
                      "image/heic":"heic", "image/heif":"heif",
                      "audio/mpeg":"mp3", "audio/mp4":"m4a", "audio/aac":"aac",
                      "audio/wav":"wav", "audio/ogg":"ogg", "audio/opus":"opus",
                      "video/mp4":"mp4", "video/quicktime":"mov", "video/webm":"webm" };
        const tail = (blob.name || "").split(".").pop();
        const ext = EXT[type] || (/^[a-z0-9]{2,4}$/i.test(tail) ? tail.toLowerCase() : "bin");
        const path = `${me}/cards/${crypto.randomUUID()}.${ext}`;
        const up = await call(() =>
          sb.storage.from("jammy-media").upload(path, blob,
            { contentType: type, cacheControl: "3600" }));
        if (up.error) throw up.error;
        return { path, type };
      };

      let ph = null, au = null;
      try {
        ph = await put(photo, "photo");
        au = await put(audio, "audio");
      } catch (e) {
        const back = [ph && ph.path, au && au.path].filter(Boolean);
        if (back.length) await call(() => sb.storage.from("jammy-media").remove(back));
        return fail(e);
      }

      const row = {
        author: me,
        photo_path: ph ? ph.path : null,
        audio_path: au ? au.path : null,
        audio_mime: au ? au.type : null,
        /*  The colour that fades in under the words: berry (pink into
            purple) or orange. Anything else becomes berry rather than
            failing the database check after both files are up. */
        tint: meta.tint === "orange" ? "orange" : "berry",
        /*  The waveform, worked out on the phone that made the card,
            so nobody who views it has to decode the recording. */
        clip_s: typeof meta.clipS === "number" && isFinite(meta.clipS) && meta.clipS > 0
          ? Math.min(7200, Math.round(meta.clipS * 10) / 10) : null,
        wave: Array.isArray(meta.wave) && meta.wave.length >= 8
          ? meta.wave.slice(0, 128).map(v => Math.round(Math.min(1, Math.max(0, +v || 0)) * 1000) / 1000)
          : null,
        title: (meta.title || "Untitled jam").slice(0, 120),
        song_key: meta.key ? String(meta.key).slice(0, 24) : null,
        /*  Clamped here as well as in the database: the check
            constraint rejects the row AFTER both files are already
            up, and then the whole card is lost over a typo. */
        bpm: meta.bpm ? Math.min(400, Math.max(20, Math.round(meta.bpm))) : null,
        length_s: meta.lengthS ? Math.min(86400, Math.max(0, Math.round(meta.lengthS))) : null,
        people: Array.isArray(meta.people)
          ? meta.people.map(x => String(x).slice(0, 60)).filter(Boolean).slice(0, 12) : [],
        place: meta.place ? String(meta.place).slice(0, 80) : null,
        lat: typeof meta.lat === "number" ? meta.lat : null,
        lng: typeof meta.lng === "number" ? meta.lng : null,
        played_on: meta.playedOn || null,
        visibility: meta.visibility === "private" ? "private" : "public",
      };

      const saved = await call(() =>
        sb.from("jam_cards").insert(row).select("*").single());
      if (saved.error) {
        const back = [ph && ph.path, au && au.path].filter(Boolean);
        if (back.length) await call(() => sb.storage.from("jammy-media").remove(back));
      }
      return saved;
    },

    remove: (id) => call(() => sb.from("jam_cards").delete().eq("id", id)),
  };

  window.JammyAPI = { sb, auth, profile, discover, find, chat, clips, bands, feed, radio, safety, account, free, ads, map, cards, mod };
})();
