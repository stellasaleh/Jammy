# Getting jammy.social open to more than two people an hour

Not code. The things that have to happen outside the app, in order.
All of it is free — you already bought the domain.

Correction to what I told you yesterday: I said "buy a domain." You
already had. `contact@jammy.social` is written through your privacy
policy, your terms, the landing page and the advertise page. I was
wrong and this file is rewritten around what you actually have.

---

## WHERE THINGS ACTUALLY STAND

**The domain is bought and is not serving the app.** Jammy is still
at `stellasaleh.github.io/Jammy/app/index.html`. The repository had
no `CNAME` file and never has had one — that file is how GitHub
Pages knows to answer for a custom domain, and without it the domain
points nowhere even if the DNS is set. I have added it; it says
`jammy.social`. The rest of that is DNS, which only you can do.

**Email is still the only way in, and it is capped at two an hour.**
`AUTH_ON` had Google, Apple and phone switched off because nothing
is configured behind them. Supabase's built-in sender allows two
auth emails per hour across the whole project — not per person — so
the third person to try in any hour is turned away.

**The app no longer decides which doors exist.** It now asks the
server, on every load, through the public `/auth/v1/settings`
endpoint. The moment you switch Google on in the Supabase dashboard,
the button appears. No code change, no push, no waiting for me.

---

## STEP 1 — FINISH THE DOMAIN (free, 10 minutes + waiting)

**1a.** At whichever registrar you bought `jammy.social` from, add
these five records. The four A records are GitHub's Pages servers
and are the same for everybody:

    Type   Name    Value
    A      @       185.199.108.153
    A      @       185.199.109.153
    A      @       185.199.110.153
    A      @       185.199.111.153
    CNAME  www     stellasaleh.github.io

**1b.** GitHub → your Jammy repository → **Settings** → **Pages** →
**Custom domain** → type `jammy.social` → **Save**. It will check
the DNS; that can take anywhere from ten minutes to a few hours.

**1c.** Once the check passes, tick **Enforce HTTPS** on that same
page. Do not skip it — without it people get a browser warning on
the page where they type their email.

**1d.** Then Jammy lives at:

    jammy.social/app/          <- the app
    jammy.social/              <- the landing page

**1e.** Tell Supabase the address changed: **Authentication** →
**URL Configuration**.

    Site URL:       https://jammy.social/app/
    Redirect URLs:  https://jammy.social/app/
                    https://jammy.social/app/index.html
                    https://stellasaleh.github.io/Jammy/app/index.html

Keep the github.io one in the list until you are sure nobody is
still using an old link.

---

## STEP 2 — TURN ON CONTINUE WITH GOOGLE (free, ~20 minutes)

This is what makes signing up easy. It sends no email, so no limit
applies, and most musicians have a Gmail.

**2a. Make a Google OAuth client**

1. `console.cloud.google.com`, sign in.
2. Project dropdown → **New project** → call it Jammy → Create, and
   make sure it is selected afterwards.
3. **APIs & Services** → **OAuth consent screen**:
   - User type **External**, Create.
   - App name: Jammy. Support email: yours. Developer contact:
     yours. Save and continue.
   - Skip scopes, skip test users, continue.
   - **App domain** (if it asks): `jammy.social`, privacy policy
     `https://jammy.social/privacy.html`, terms
     `https://jammy.social/terms.html`. You already have both pages.
   - Press **Publish app**. While it sits in Testing mode, only
     addresses you list by hand can sign in — which is precisely
     what you do not want. An app asking only for name and email
     does not need Google's review to publish.
4. **Credentials** → **Create credentials** → **OAuth client ID**:
   - Type: **Web application**. Name: Jammy web.
   - **Authorised redirect URI** — one entry, exactly:

         https://hzkwfmudbefiktiptazo.supabase.co/auth/v1/callback

     (That is your project, read out of `app/config.js`. It is the
     Supabase address, not jammy.social — this is the step people
     get wrong.)
   - Create. Keep the **Client ID** and **Client secret** on screen.

**2b. Give them to Supabase**

Dashboard → **Authentication** → **Sign In / Providers** → **Google**
→ switch on → paste both → Save.

**2c. Nothing else.** Reload Jammy and the button is there. The app
asks the server what is switched on, so this is the whole step.

---

## STEP 3 — YOUR OWN EMAIL SENDER (free, ~20 minutes + waiting)

Google covers most people. This covers everybody else, and it is
what lifts two-an-hour.

**3a.** Sign up at `resend.com`. Free tier is 3,000 emails a month.

**3b.** Add `jammy.social` as a domain there. Resend gives you three
DNS records — a TXT for DKIM, an MX and a TXT for the return path.
Add them at the same registrar as step 1a. They live alongside the A
records; nothing conflicts.

**3c.** **Turn link tracking OFF** in Resend. It rewrites URLs, and
a rewritten sign-in link does not work. Supabase calls this out by
name.

**3d.** Resend → API Keys → create one. Then Supabase →
**Authentication** → **Emails** → **SMTP Settings**:

    Host:        smtp.resend.com
    Port:        465
    Username:    resend
    Password:    the Resend API key
    Sender email: hello@jammy.social
    Sender name:  Jammy

**3e.** Supabase → **Authentication** → **Rate Limits**. With your
own SMTP connected, the email limit becomes editable — it was not
before. The default becomes 30 an hour. Raise it if you want.

---

## STEP 4 — LOCK UP BEFORE STRANGERS ARRIVE (free, 15 minutes)

- **Two-factor on your Supabase account.** Every account, message
  and photo in Jammy is behind that one password right now.
- **CAPTCHA** on sign-up and sign-in: **Authentication** → **Attack
  Protection**. Supabase's own production checklist asks for this
  before a public launch.
- **The storage ceiling.** **Settings** → **Storage**. Migration 34
  sets the bucket to 200MB but the PROJECT has its own cap — 50MB on
  the free plan — and the smaller wins. Tell me the number.
- **Confirm you are staff**, or the moderation queue is invisible to
  you. Job 1 in `MODERATOR.sql`.

---

## STEP 5 — THE ONE REAL BUG STILL OPEN

Sophia's band post. `CHECK_sophia_band_post.sql`, seven read-only
queries, paste into the SQL editor and send me what it prints. I
cannot reproduce it — 52 browser checks walk that exact path and
pass — so the difference is in your data.

---

## STEP 6 — THEN INVITE PEOPLE

Waves of four or five, not eighteen at once. The first wave finds
what nobody thought of; fix that before the rest arrive.

Worth having ready:
- Somewhere for them to report a problem that is not a text you
  lose. A Google Form is enough.
- Better questions than "does it work?" — that gets "yeah, cool."
  "Did you find anyone you'd actually play with?" gets the truth.

---

## THE ORDER MATTERS

Step 2 alone unblocks the rollout and costs nothing. Step 1 makes
the link something a person will type. Step 3 catches everybody
without a Gmail. If you only have twenty minutes today, do step 2.
