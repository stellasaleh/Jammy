/* ============================================================
   JAMMY — config.js

   THIS IS THE ONLY FILE YOU EVER NEED TO EDIT.

   These two values connect the app to your Supabase project.
   They are filled in and working. You should not need to touch
   this file again unless you move to a different project.

   Both of these are meant to be public — they ship inside every
   copy of the app. The database is protected by its own security
   rules, not by hiding these.

   NEVER paste the key labelled "service_role" or "Secret key"
   here. That one
   bypasses every security rule in your database.
   ============================================================ */

window.JAMMY_CONFIG = {

  url: "https://hzkwfmudbefiktiptazo.supabase.co",

  anonKey: "sb_publishable_T6Lo5S69d_KKYnTtEDj4BQ_cmMTFpeS",

  /*  Cloudflare Turnstile, the "are you a person" check on sign-in.
      This is the SITE key, which is public: Cloudflare puts it in the
      page for everyone. Empty means no check. NEVER put the Turnstile
      SECRET key here - that one goes only into Supabase
      (Authentication -> Attack Protection). */
  turnstileSiteKey: "0x4AAAAAAHGfGQOMVZCjJwQ1",

  /*  Google sign-in, the short way round.

      Paste the Client ID of your Google "Web application" client
      here. It is the long one ending in .apps.googleusercontent.com,
      and it is PUBLIC - Google puts it in the page for everyone to
      see. It is not the Client Secret, and the secret must never
      come anywhere near this file.

      Why this exists: the ordinary Google button sends people to
      Google, then to Supabase, then back, and Supabase has to trade
      a code with Google using the secret. Every one of those steps
      has to be configured correctly, any of them can fail silently,
      and ours has been failing for a week.

      With this filled in, Jammy uses Google's own button instead.
      Google hands the browser a signed token, Jammy passes it
      straight to Supabase, and Supabase checks Google's signature
      against this Client ID. No secret, no redirect, no return
      address, no allow list. Four things that can break become
      none.

      Leave it empty and nothing changes: the old button stays. */
  googleClientId: "45965051575-u3kt1sbasebl5ded1q8kq4e5taosv8d5.apps.googleusercontent.com",

};

/* ------------------------------------------------------------
   Until those two lines are filled in, Jammy runs in DEMO mode:
   the sixteen fictional Boston musicians, scripted replies,
   everything saved only on this device.

   Once they're filled in, Jammy runs in LIVE mode: real accounts,
   real people, real messages. You'll see "LIVE" in the top bar
   so you always know which one you're looking at.
   ------------------------------------------------------------ */
window.JAMMY_LIVE = (function () {
  var c = window.JAMMY_CONFIG || {};
  return !!(c.url && c.anonKey &&
    c.url.indexOf("PASTE_") !== 0 &&
    c.anonKey.indexOf("PASTE_") !== 0 &&
    c.url.indexOf("supabase.co") > -1);
})();
