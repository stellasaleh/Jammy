# Turning on "Continue with Google"

Twenty minutes. Free. This is the thing stopping you inviting your
eighteen testers.

**Why it matters:** email is currently the only way into Jammy, and
Supabase's built-in email sender allows **two sign-in emails per
hour across your entire project** — not per person. The third
person to try in any hour is turned away. Google sends no email, so
no limit applies, and almost every musician has a Gmail.

You will have two browser tabs open the whole time:

- **Tab A** — `console.cloud.google.com`
- **Tab B** — your Supabase dashboard

---

## FIRST, GET THE ONE ADDRESS YOU WILL NEED

**Tab B → Authentication → Sign In / Providers → Google.**

Switch it on. The panel shows a **Callback URL (for OAuth)**. It
will look like:

    https://hzkwfmudbefiktiptazo.supabase.co/auth/v1/callback

**Copy it.** Leave this tab open — you come back to it at the end.

This is the address people get bounced to after Google says yes.
It is a *Supabase* address, not jammy.social and not
stellasaleh.github.io. Getting this wrong is the single most common
way this goes wrong, and the error it produces — "redirect_uri
mismatch" — does not tell you that is what happened.

---

## TAB A — GOOGLE

### 1. Make a project

`console.cloud.google.com` → the project dropdown in the blue bar
at the top → **New project** → name it **Jammy** → Create.

When it finishes, **make sure that dropdown says Jammy**. If it
still says something else, click it and pick Jammy. Everything
below lands in whatever project that dropdown shows, and building
it all in the wrong project is a quiet half-hour wasted.

### 2. Google Auth Platform

Left menu → **Google Auth Platform**. (This used to be called "APIs
& Services → OAuth consent screen". Google renamed it. If you find
yourself on a page with that older name, you are in the right place
regardless.)

If it offers **Get started**, take it.

Fill in:

- **App name:** Jammy
- **User support email:** stellasaleh@college.harvard.edu
- **Audience:** **External**
- **Contact email:** the same one
- Agree, and Create.

### 3. Publish it — do not skip this

Still in **Google Auth Platform**, find **Audience**.

It will say **Testing**. While it says Testing, **only email
addresses you add by hand can sign in** — which is exactly the
problem you are trying to solve.

Press **Publish app** and confirm.

Google will warn about verification. That applies to apps asking
for sensitive data — calendars, contacts, Gmail. Jammy asks for a
name and an email address, which is the basic tier and needs no
review. Publish anyway.

### 4. Create the client

Left menu → **Clients** → **Create client**.

- **Application type:** **Web application**
- **Name:** Jammy web

**Authorised JavaScript origins** — press Add URI and enter, as its
own entry:

    https://stellasaleh.github.io

This is the *origin* only. No `/Jammy`, no `/app`, no trailing
slash. When jammy.social is live, come back and add
`https://jammy.social` here as a second entry.

**Authorised redirect URIs** — press Add URI and paste the callback
you copied at the start:

    https://hzkwfmudbefiktiptazo.supabase.co/auth/v1/callback

Those two boxes take different things and are next to each other.
The origin is where Jammy lives; the redirect is where Google
delivers people afterwards.

Press **Create**.

Google shows you a **Client ID** and a **Client secret**. Keep that
panel open — the secret is awkward to retrieve later.

---

## TAB B — SUPABASE

Back on **Authentication → Sign In / Providers → Google**:

- Paste the **Client ID**
- Paste the **Client secret**
- Make sure the provider is enabled
- **Save**

Then **Authentication → URL Configuration**, and make sure
**Redirect URLs** includes:

    https://stellasaleh.github.io/Jammy/app/index.html
    https://stellasaleh.github.io/Jammy/app/

Add `https://jammy.social/app/` too once the domain is live.

This list is what Supabase is willing to send people back to after
sign-in. An address that is not on it is silently ignored and
people land somewhere unexpected instead.

---

## THAT IS EVERYTHING

Open Jammy and reload. **The Google button is there.**

No code change, no deploy, nothing to wait on me for — the app asks
your Supabase project which sign-in methods are switched on every
time it loads, so flipping the switch is the whole job.

---

## IF IT DOES NOT WORK

**"Error 400: redirect_uri_mismatch"** — the redirect URI in
Google does not exactly match the callback from Supabase. Go back
to Clients → Jammy web and compare them character by character. A
trailing slash counts.

**"Access blocked: Jammy has not completed the Google
verification process"** — the app is still in Testing. Go back to
Audience and press Publish app.

**The button does not appear at all** — check the version at the
bottom of your profile. It should say `2026-12-04g` or later.
Force-close the app and reopen it; phones cache hard.

**It signs in but lands on a blank page** — the address is missing
from Redirect URLs in Supabase → Authentication → URL
Configuration.

Send me whatever it says and I will tell you which of these it is.
