# Jammy — where everything stands

Thursday 4 December 2026. Build `2026-12-04g`.

Every task from the last ten messages, with what actually happened.
**Nothing here is "done" because I wrote code — it is done because
there is a test that fails when it breaks.** Where something is
waiting on you, it says so and says exactly what.

**1,226 automated checks, all passing:** 430 app · 15 api · 383
browser · 398 SQL.

---

## ⚠ THE THREE THINGS THAT BLOCK A ROLLOUT

These are yours, not mine. Nothing else on this list matters until
they are done.

| # | What | Why it blocks |
|---|------|---------------|
| 1 | **Turn on Google sign-in** (free, ~20 min, steps in `ROLLOUT.md`) | Email is the only way into Jammy and Supabase's built-in sender allows **2 auth emails per hour for the whole project**. Your 18 testers cannot sign up. Two of them per hour can. |
| 2 | **Five DNS records for jammy.social** (`ROLLOUT.md`) | The domain has never served the app. The repo had no `CNAME` file — I added it; the DNS is yours. |
| 3 | **Run migrations 38–42** in the SQL editor | Video thumbnails, the "free to jam" strip, the ad desk, the jam map and video-in-chat are all inert until you do. |

Once Google is on, **the button appears by itself** — the app now
asks your Supabase project which sign-in methods are switched on
instead of carrying a hardcoded list. Nothing to wait on me for.

---

## ✅ DONE AND PUSHED

### Things you asked me to fix

| What you said | What was actually wrong | Status |
|---|---|---|
| "the Discover ring is kind of ugly" | Dashed wireframe circles; "100mi" printed on top of "30mi" whenever everyone was in the same city — which is all twelve testers | Rebuilt: soft bands, faces instead of 4px dots, labels that cannot collide, no legend. 13 checks |
| "the colors are a little bleak" | The palette already **was** your logo. A near-black layer under the gradient, a black wave on one avatar in four, and a salmon forced into every palette's middle were burying it | Flat treatment, option B. 8 checks |
| "make it as polished as possible" | 183 measured findings | **0 findings.** Every screen in both themes: tap targets, contrast, clipped text, unnamed controls, covered buttons, sideways scroll |
| "Every button is functional" | — | Clicked all **172 controls** across 16 screens. Nothing throws, nothing is dead |
| "bands are exclusive" | The invite system existed in the database and **nothing in the app ever called it** — anyone could claim any band | Wired up. A stranger is refused by the server |
| "Chats are functional" | — | Verified. Send, receive, retry a failed message, band chats, jam clips |
| "Videos sent over chat work well" | **They didn't.** Jammy stripped the picture off and sent the soundtrack. The clips bucket refused video outright | A video stays a video. 6 checks |
| "those circle icons at the top" | The rail returned **nothing** for anyone signed in — dead code since it was written | → see below |
| "the homepage website" | **All four "Open Jammy" buttons were 404s.** They pointed at `app.html`, which does not exist | Fixed, plus a redirect so old links work. 37 new checks |

### Things you asked me to build

**The circle bar → "Free to jam."** Not stories. Stories are a
density feature — they look right on Instagram because enough
people post daily that the rail is always full. With eighteen
testers it is empty, and an empty rail at the top of the screen is
the clearest signal an app is abandoned. LinkedIn shipped stories
in 2020 and killed them in 2021 for this. Instead: tap your face to
say you are free (next few hours / today / tomorrow / this
weekend), and the strip fills with musicians near you who said the
same. It expires by itself and the server caps it at a week.

**The ad desk.** A venue fills in the form, it lands in a queue
only you can see, you read the ad *as a musician will see it*, mark
the money in, and only then can you publish it. **The server
refuses to publish an unpaid placement.** Jammy sees no card and
stores none — take the money in Stripe, by transfer, or in cash,
and record it with a reference. There is a separate "Run it for
free" button, because giving something away should be said out loud
rather than done by leaving the payment door open.

**The jam map.** Deliberately **not** the Google Maps API: it needs
a key tied to a billing account, and a key inside a web page is one
anybody can read with your card behind it. Directions open whatever
maps app the person already has. The map is OpenStreetMap through
Leaflet, served from your own site. Finding an address is
OpenStreetMap's geocoder. Free, no key, nothing to switch on. A pin
only goes on an invitation — a gig, a jam, a room for hire — never
on a rehearsal, whose address the app already keeps to band
members, and the composer says the location is public before you
set it.

**Video thumbnails.** Every video on Jammy was a blank coloured
square to everyone except whoever posted it. The still frame was
generated on the phone and never uploaded. Now it is.

---

## ⏳ WAITING ON YOU

| What | What I need |
|---|---|
| **Sophia's vanished band post** | `CHECK_whats_installed.sql` — seven lines of output. I have now proved this path at every level I can reach: 12 SQL checks against real Postgres (a member posts as a band with a photo; a *stranger* reads it back with the photo on it) and 57 browser checks on the composer itself. All pass. So the difference is which version of the database your app is talking to — and I think that is the answer. The app sends `p_band_id` **only when a band is chosen**; a database still on the old `add_post()` rejects that call for exactly one case: posting as a band |
| **Storage ceiling** | Supabase → Settings → Storage. The bucket says 200MB; the project has its own cap (50MB on free) and the smaller wins |
| **2FA on Supabase** | Every account, message and photo in Jammy is behind one password right now |
| **CAPTCHA** | Authentication → Attack Protection. Supabase's own pre-launch checklist asks for it |
| **Be staff** | Job 1 in `MODERATOR.sql`, or the ad desk and the report queue are invisible to you |

---

## ◻ NOT STARTED — AND WHY

**Video at scale.** Uploading video works; thumbnails work; chat
video works. What is *not* built is browser-side compression, and
that is a decision, not a task. Your free plan refuses any single
file over 50MB and a 60-second 1080p iPhone video is 60–100MB. The
fix is a hard 60-second cap plus re-encoding to 720p before upload
(~8–12MB), which costs about a minute of real time per clip with a
progress bar. **Say the word and I will build it** — I did not want
to spend two days on it before you had seen the cheaper half
working.

**Apple sign-in.** $99/year for an Apple Developer account. Not
worth it before launch; Google covers most musicians.

---

## 📋 YOUR NON-CODE LIST, STILL OPEN

- Message your twelve testers (after step 1 above, not before)
- Business bank account
- Washington state business licence check
- A way for testers to report problems that is not a text you lose

---

## WHAT I WOULD DO NEXT, IN ORDER

1. **Google sign-in.** 20 minutes, free, unblocks everything.
2. **Run migrations 38–42.** Five pastes.
3. **Send me the `CHECK_whats_installed.sql` output.** Likely ends
   the Sophia question outright.
4. **DNS for jammy.social.**
5. **Invite four or five people.** Not eighteen. The first wave
   finds what nobody thought of.
