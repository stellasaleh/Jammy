# Getting Jammy ready for more than two people an hour

Not code. This is the list of things that have to happen outside the
app before you invite anybody else, in the order they have to happen.

Everything here is free except step 2, which is about twelve dollars
a year.

---

## THE PROBLEM, IN ONE PARAGRAPH

Email is currently the only way into Jammy. In the app that is
`AUTH_ON={email:true, phone:false, google:false, apple:false}` — the
other three doors are switched off because nothing is configured
behind them. And Supabase's built-in email sender allows **two auth
emails per hour for the entire project**, not per person. So the
first two people to ask for a code in any given hour get one, and
everybody after them gets "email rate limit exceeded". With eighteen
testers that is sixteen people who think Jammy is broken.

Supabase documents this limit, and it is the one number on the page
that cannot be raised from the dashboard. The only way up is to send
the mail yourself.

---

## STEP 1 — TURN ON "CONTINUE WITH GOOGLE" (free, about 20 minutes)

This is the fastest way to unblock everybody, because it sends no
email at all, so no limit applies. Most musicians have a Gmail.

**1a. Make a Google OAuth client**

1. Go to `console.cloud.google.com` and sign in.
2. Top bar → the project dropdown → **New project**. Call it Jammy.
   Create it, then make sure it is selected in that dropdown.
3. Left menu → **APIs & Services** → **OAuth consent screen**.
   - User type: **External**. Create.
   - App name: Jammy. Support email: yours.
   - Developer contact: your email. Save and continue.
   - Scopes: skip, continue. Test users: skip, continue.
   - You can leave it in **Testing** mode for now. While it is in
     testing, ONLY email addresses you add under "Test users" can
     sign in — so add your eighteen testers there, or press
     **Publish app** to open it to anybody. Publishing an app that
     only asks for name and email does not need Google's review.
4. Left menu → **Credentials** → **Create credentials** →
   **OAuth client ID**.
   - Application type: **Web application**.
   - Name: Jammy web.
   - Under **Authorised redirect URIs**, add exactly this, with your
     own project reference in place of `YOUR-PROJECT-REF`:

         https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback

     Your project ref is the first part of your Supabase URL — it is
     in `app/config.js`, and in the Supabase dashboard under
     Settings → API.
   - Create. Google shows you a **Client ID** and a **Client secret**.
     Keep that tab open.

**1b. Give them to Supabase**

1. Supabase dashboard → **Authentication** → **Sign In / Providers**.
2. Find **Google**, switch it on.
3. Paste the Client ID and Client secret. Save.

**1c. Tell me it is done**

I flip `AUTH_ON.google` to true, push, and the button appears. Do
not flip it before 1a and 1b are finished — a button that opens a
Google error page is worse than no button.

---

## STEP 2 — A DOMAIN, AND YOUR OWN EMAIL SENDER (about $12/year)

Two problems, one fix.

The first is the link. Right now Jammy lives at

    stellasaleh.github.io/Jammy/app/index.html

Nobody types that, nobody remembers it, and it does not look like a
thing you can trust with your location and your photos. A domain
fixes that.

The second is email. Custom SMTP replaces the two-an-hour sender
with your own, and the limit becomes whatever your provider allows.

**2a. Buy a domain.** Namecheap, Cloudflare or Porkbun. Something
short: `jammy.fm`, `jammyapp.com`, `playjammy.com` — whatever is
free. Expect $10–15 for the year.

**2b. Point it at GitHub Pages.** In your repository: Settings →
Pages → Custom domain → type the domain → Save. GitHub then tells
you which DNS records to add at your registrar. Add them, tick
**Enforce HTTPS**, and wait — it can take an hour.

**2c. Sign up at resend.com.** Free tier is 3,000 emails a month,
100 a day, which is far beyond anything you need. Add your domain,
add the DNS records it gives you (same place as 2b), wait for it to
verify.

**2d. Create an SMTP credential in Resend** and put it into Supabase
under **Authentication → Emails → SMTP Settings**:

    Host:     smtp.resend.com
    Port:     465
    Username: resend
    Password: the API key Resend gives you
    Sender:   something like hello@yourdomain
    Name:     Jammy

**2e. Turn OFF link tracking in Resend.** It rewrites the URLs in
your emails, and a rewritten sign-in link does not work. Supabase
calls this out specifically.

**2f. Raise the rate limit.** Supabase → Authentication → Rate
Limits. With custom SMTP connected, the email limit becomes editable
and defaults to 30 new users an hour. Set it where you want it.

---

## STEP 3 — LOCK THE DOOR BEHIND YOU (free, 15 minutes)

- **Two-factor on your Supabase account.** You have been meaning to
  do this. Everything — every account, every message, every photo —
  is behind that one password right now.
- **Turn on CAPTCHA** for sign-up and sign-in: Supabase →
  Authentication → Attack Protection. Supabase's own production
  checklist asks for this. It is the difference between a public app
  and a public app somebody writes a script against.
- **Check the upload ceiling.** Supabase → Settings → Storage. The
  bucket is set to 200MB by migration 34, but the PROJECT has its
  own cap — 50MB on the free plan — and the smaller of the two wins.
  Tell me what it says.
- **Make yourself staff** so moderation works. That is job 1 in
  `MODERATOR.sql`, which you have already run — but confirm it took,
  because without it the report queue is invisible to you.

---

## STEP 4 — THE ONE REAL BUG STILL OPEN

Sophia's band post. `CHECK_sophia_band_post.sql` is seven read-only
queries; paste the whole thing into the Supabase SQL editor and send
back what it prints. I could not reproduce it — 52 browser checks
walk that exact path and pass — so the difference is in your data
and that file is how we find it rather than guessing a fourth time.

---

## STEP 5 — THEN INVITE PEOPLE

In waves, not all eighteen at once. Four or five, watch what breaks,
fix it, then the rest. The first wave are the ones who find the
thing nobody thought of.

Two things worth having ready before that message goes out:

- **A way for them to tell you something is wrong** that is not a
  text message you lose. Even a Google Form.
- **What you want to know.** "Does it work?" gets you "yeah, cool".
  "Did you find anyone you would actually play with?" gets you the
  truth.

---

## WHAT IS ALREADY DONE

- 1,112 automated checks across the app, the server and the database
- Row-level security on every table, re-proved on every migration run
- 18+ gate, privacy policy, terms, blocking, reporting, moderation
- Band invitations, so bands cannot be claimed by strangers
- A usability sweep: every screen in both themes, 0 findings
