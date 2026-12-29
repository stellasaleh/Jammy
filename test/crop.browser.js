/* ------------------------------------------------------------
   THE PROFILE PICTURE CROPPER, in a real browser.

   This one cannot be tested in jsdom: it is pointer events, CSS
   transforms and a canvas readback, none of which jsdom has. And it
   is exactly the kind of code that silently lies — the preview shows
   one framing, the saved file has another, and nobody notices until
   somebody's face is half out of the circle on their profile.

   So the test does the only thing worth doing: drives the cropper
   like a finger would, then reads the saved PIXELS back and checks
   they are the part of the picture that was inside the circle.

   The fixture is a 400x200 image, left half pure red, right half
   pure blue. Centred and zoomed out it is a square cut from the
   middle, so both colours appear. Dragged fully right, only red can
   be in frame. Dragged fully left, only blue. A cropper that ignores
   the drag, or applies it backwards, or forgets the zoom, fails.
   ------------------------------------------------------------ */
const path = require("path");
const { chromium } = require("playwright");

const APP = process.env.APP ||
  path.join(__dirname, "..", "www", "index.html");

let pass = 0, fail = 0;
const ok = (cond, what, extra) => {
  if (cond) { pass++; console.log("  ✓ " + what); }
  else { fail++; console.log("  ✗ " + what + (extra ? "\n      " + extra : "")); }
};

/* a 400x200 PNG: left half red, right half blue */

/* Build the file inside the page, so no image library is needed here.
   DataTransfer is how a real <input type=file> receives a drop. */
const makeFile = `(async () => {
  const c = document.createElement("canvas");
  c.width = 400; c.height = 200;
  const x = c.getContext("2d");
  x.fillStyle = "#ff0000"; x.fillRect(0, 0, 200, 200);
  x.fillStyle = "#0000ff"; x.fillRect(200, 0, 200, 200);
  /* a small green square dead centre. Zooming in at the centre keeps
     the red/blue seam in the middle whatever the zoom, so those two
     colours cannot detect zoom at all — this can: the square fills a
     small part of the frame zoomed out and most of it zoomed in. */
  x.fillStyle = "#00ff00"; x.fillRect(170, 70, 60, 60);
  const blob = await new Promise(r => c.toBlob(r, "image/png"));
  const file = new File([blob], "half.png", { type: "image/png" });
  const dt = new DataTransfer();
  dt.items.add(file);
  /*  The picker's input is created by pickMyPhoto() the moment it
      runs and removed again afterwards, so it is found by id rather
      than being a fixed element in the markup. The separate "Your
      photo" sheet that used to hold #av-file is gone — it had become
      a whole screen wrapped around one button. */
  const input = document.querySelector("#photopick");
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
})()`;

/* Read the saved avatar back and report what colours are in it.
   S.me.photo is a data: URL, so this is the real saved image. */
const readSaved = `(async () => {
  /* S is a top-level let: a bare binding, NOT a window property */
  const url = (typeof S !== "undefined" && S.me && S.me.photo) || null;
  if (!url) return { error: "no photo saved" };
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  c.getContext("2d").drawImage(img, 0, 0);
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let red = 0, blue = 0, green = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 1] > 140 && d[i] < 110 && d[i + 2] < 110) green++;
    else if (d[i] > 140 && d[i + 2] < 110) red++;
    else if (d[i + 2] > 140 && d[i] < 110) blue++;
  }
  const total = (d.length / 4);
  return { w: img.width, h: img.height,
           red: red / total, blue: blue / total, green: green / total };
})()`;

/* The page runs in live mode with no server behind it, so a real
   DB.setMyPhoto() fails and take() correctly rolls the picture back
   — which is the fix working, not a bug. Stand in for the upload so
   these tests can get at the FRAMING, and record the calls so the
   upload itself is still asserted. */
const stubUpload = `(() => {
  window.__uploads = [];
  DB.setMyPhoto = async (blob) => {
    window.__uploads.push({ size: blob && blob.size, type: blob && blob.type });
    return { data: {}, error: null };
  };
  DB.clearMyPhoto = async () => ({ data: {}, error: null });
})()`;

async function openCropper(page) {
  await page.evaluate(() => go("you"));
  await page.waitForTimeout(200);
  await page.evaluate(stubUpload);
  /*  pickMyPhoto() calls input.click(), which raises a file chooser.
      Playwright cancels an unhandled one, and that leaves the input
      in place — so the file is put there directly afterwards, which
      is what a real pick does. */
  page.once("filechooser", () => {});
  await page.evaluate(() => pickMyPhoto());
  await page.waitForSelector("#photopick", { timeout: 3000 });
  await page.evaluate(makeFile);
  await page.waitForSelector(".cropwrap", { timeout: 4000 });
}

/* drag inside the crop box, in CSS pixels */
async function drag(page, dx, dy) {
  const box = await page.locator(".cropbox").boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  /* several steps, because one jump can be read as a click */
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(cx + (dx * i) / 8, cy + (dy * i) / 8);
  }
  await page.mouse.up();
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  page.on("pageerror", (e) => { fail++; console.log("  ✗ page error: " + e.message); });

  await page.goto("file://" + APP);
  await page.waitForTimeout(600);
  await page.evaluate(() => { S.onboarded = true; save(); renderAll();
    const onb = document.querySelector("#onb"); if (onb) onb.classList.remove("on"); });
  await page.waitForTimeout(300);

  console.log("\n1. THE CROPPER OPENS when you choose a photo");
  {
    await openCropper(page);
    ok(await page.locator(".cropbox").isVisible(), "the framing box is shown");
    ok(await page.locator(".cropzoom input").isVisible(), "with a zoom control");
    ok(await page.locator('[data-c="use"]').isVisible(), "and a way to accept it");
  }

  console.log("\n2. CANCELLING CHANGES NOTHING");
  {
    const before = await page.evaluate(() => (S.me && S.me.photo) || null);
    await page.locator('[data-c="cancel"]').click();
    await page.waitForTimeout(250);
    ok(!(await page.locator(".cropwrap").count()), "the cropper closes");
    const after = await page.evaluate(() => (S.me && S.me.photo) || null);
    ok(before === after, "and the old picture is untouched");
  }

  console.log("\n3. THE SAVED FILE IS WHAT WAS IN THE CIRCLE");
  {
    /* centred: the middle square of a 400x200 image spans both halves */
    await openCropper(page);
    await page.locator('[data-c="use"]').click();
    await page.waitForTimeout(500);
    const mid = await page.evaluate(readSaved);
    ok(!mid.error, "a picture was saved", mid.error);
    ok(mid.w === 400 && mid.h === 400, "square, at the size asked for",
       JSON.stringify({ w: mid.w, h: mid.h }));
    ok(mid.red > 0.2 && mid.blue > 0.2,
       "centred, it keeps both halves of the picture",
       JSON.stringify({ red: mid.red, blue: mid.blue }));

    /* the bug Stella reported: the picture never left the browser, so
       it "reverted to the default" on the next load */
    const sent = await page.evaluate(() => window.__uploads || []);
    ok(sent.length === 1, "and it is sent to the server to be kept",
       JSON.stringify(sent));
    ok(sent[0] && sent[0].size > 0 && /^image\//.test(sent[0].type || ""),
       "as a real image file, not a data: URL in local storage",
       JSON.stringify(sent[0]));
  }

  console.log("\n4. DRAGGING MOVES WHAT GETS SAVED");
  {
    /* drag the picture to the RIGHT: the left half (red) comes into
       frame, so the saved square should be overwhelmingly red */
    await openCropper(page);
    await drag(page, 400, 0);
    await page.locator('[data-c="use"]').click();
    await page.waitForTimeout(500);
    const r = await page.evaluate(readSaved);
    ok(r.red > 0.8, "drag right and the left of the photo is what is kept",
       JSON.stringify({ red: r.red, blue: r.blue }));

    await openCropper(page);
    await drag(page, -400, 0);
    await page.locator('[data-c="use"]').click();
    await page.waitForTimeout(500);
    const l = await page.evaluate(readSaved);
    ok(l.blue > 0.8, "and drag left for the right of it",
       JSON.stringify({ red: l.red, blue: l.blue }));
  }

  console.log("\n5. ZOOM IS APPLIED TO THE SAVED FILE TOO");
  {
    /* zoomed in at the centre, the seam between the halves is still in
       frame, but less of each — what matters is that the file changes
       at all, because a cropper that previews zoom without saving it
       is the exact silent failure this test exists for */
    await openCropper(page);
    await page.locator('[data-c="use"]').click();
    await page.waitForTimeout(500);
    const plain = await page.evaluate(readSaved);

    await openCropper(page);
    /*  Wait for the ZOOM TO HAVE HAPPENED, not for a guess at how
        long it takes. fill() sets the value and fires input, but the
        redraw that follows is what this test is about — and a fixed
        150ms wait failed about one run in five, which is worse than
        a test that always fails: it teaches you to shrug at red. */
    const before = await page.evaluate(() =>
      document.querySelector(".cropbox img").getBoundingClientRect().width);
    await page.locator(".cropzoom input").fill("300");
    await page.waitForFunction(
      (w) => document.querySelector(".cropbox img").getBoundingClientRect().width > w * 2,
      before, { timeout: 4000 });
    await page.locator('[data-c="use"]').click();
    await page.waitForTimeout(500);
    const zoomed = await page.evaluate(readSaved);

    /* the centre square should fill much more of the frame once
       zoomed in. If zoom were previewed but not applied when saving,
       these two numbers would be identical. */
    ok(zoomed.green > plain.green * 2,
       "zooming in saves a closer crop, not just a closer preview",
       JSON.stringify({ zoomedOut: plain.green, zoomedIn: zoomed.green }));
    ok(zoomed.w === 400, "and it is still saved at full size");
  }

  console.log("\n6. THE CIRCLE NEVER SHOWS A GAP");
  {
    /* zoom is floored at 1, which is "just covers the box". If it were
       allowed below that, the photo would shrink inside the circle and
       leave bare background around it. */
    await openCropper(page);
    await page.locator(".cropzoom input").fill("100");
    await page.waitForTimeout(100);
    const fits = await page.evaluate(`(() => {
      const box = document.querySelector(".cropbox").getBoundingClientRect();
      const img = document.querySelector(".cropbox img").getBoundingClientRect();
      return img.width >= box.width - 1 && img.height >= box.height - 1
          && img.left <= box.left + 1 && img.top <= box.top + 1
          && img.right >= box.right - 1 && img.bottom >= box.bottom - 1;
    })()`);
    ok(fits, "at the smallest zoom the photo still covers the whole circle");
    await page.locator('[data-c="cancel"]').click();
  }

  console.log("\n7. TWO WAYS IN, AND NO THIRD");
  {
    /*  Stella: "its weird that you can change your profile photo by
        editing your profile or by hitting the change photo button.
        you should be able to change your profile photo either by
        clicking edit profile or by clicking on the photo itself."

        There were three routes and one of them was a sheet of its
        own — built to hold a profile picture AND a cover photo, and
        the cover photo went days ago. What was left was a screen
        wrapped around a single button that also appeared inside
        Edit profile pointing back at it. */
    await page.evaluate(() => { const w = document.querySelector(".cropwrap");
      if (w) w.remove();
      document.querySelector("#sheet").classList.remove("on");
      go("you"); });
    await page.waitForTimeout(400);

    const profileButtons = await page.evaluate(() =>
      [...document.querySelectorAll("#you button")].map((b) => b.textContent.trim()));
    ok(!profileButtons.some((t) => /change photo/i.test(t)),
       "the standalone Change photos button is gone",
       "buttons: " + JSON.stringify(profileButtons.slice(0, 8)));
    ok(profileButtons.some((t) => /edit profile/i.test(t)),
       "Edit profile is still there");

    /* route one: tap your own photo */
    page.once("filechooser", () => {});
    await page.evaluate(() => document.querySelector("#me-av").click());
    await page.waitForTimeout(250);
    ok(await page.locator("#photopick").count() > 0,
       "tapping your own photo opens the picker straight away",
       "no file input appeared — the tap led somewhere else");
    await page.evaluate(() => { const i = document.querySelector("#photopick"); if (i) i.remove(); });

    /* route two: Edit profile, where the photo itself is the button */
    await page.evaluate(() => openEdit());
    await page.waitForTimeout(300);
    ok(await page.locator("#ed-pick").count() > 0,
       "Edit profile shows your photo as something you can press");
    ok(await page.locator("#ed-photo-change").count() > 0,
       "with a Change photo button beside it");

    page.once("filechooser", () => {});
    await page.evaluate(() => document.querySelector("#ed-pick").click());
    await page.waitForTimeout(250);
    ok(await page.locator("#photopick").count() > 0,
       "and pressing the photo there opens the same picker",
       "no file input appeared");
    await page.evaluate(() => { const i = document.querySelector("#photopick"); if (i) i.remove();
      document.querySelector("#sheet").classList.remove("on"); });
  }

  console.log("\n8. THE CROP MATCHES THE BOX ON A NARROW PHONE");
  {
    /*  The maths used a hardcoded 264px while the stylesheet caps the
        box at 80vw — so on anything under 330px wide the box is
        SMALLER than the number the crop was calculated from, and
        what got cut out did not match what was framed. An iPhone SE
        is 320px. The box is measured now.

        320px viewport: 80vw = 256px. */
    await page.setViewportSize({ width: 320, height: 700 });
    await page.waitForTimeout(300);
    await openCropper(page);

    const seen = await page.evaluate(() => {
      const b = document.querySelector(".cropbox").getBoundingClientRect();
      const i = document.querySelector(".cropbox img").getBoundingClientRect();
      return { box: Math.round(b.width), imgW: Math.round(i.width), imgH: Math.round(i.height) };
    });
    /* the box is at most 320px; on a 320px phone it is 84% of the width */
    ok(seen.box < 320, `the box really is narrower here (${seen.box}px)`);
    /*  The photo must still COVER that box at rest. With the old
        hardcoded 264 the image was sized for a bigger box, so it
        overhung — and the saved crop was taken from the wrong place. */
    /*  EXACTLY, not merely "at least". At rest the photo is scaled to
        cover the box, so its SHORTER side should equal the box —
        no more. A first version of this check asked only that the
        photo was big enough, and it passed with the bug reinstated:
        sized for a 264px box inside a 256px one, the photo overhangs
        by 8px, which is "covered" and is also precisely the error —
        the crop is then taken from the wrong place. */
    const shorter = Math.min(seen.imgW, seen.imgH);
    ok(Math.abs(shorter - seen.box) <= 1,
       "and the photo is sized to THIS box, not to one 264px wide",
       `box ${seen.box}, photo ${seen.imgW}x${seen.imgH} — overhang ${shorter - seen.box}px`);

    /*  The fixture is 400x200 — twice as wide as it is tall — so at
        rest it has room to move left and right and none up and down.
        That is the movement Stella asked about. */
    const before = await page.evaluate(readSaved).catch(() => null);
    await drag(page, 70, 0);
    const moved = await page.evaluate(() => {
      const i = document.querySelector(".cropbox img");
      return Math.round(i.getBoundingClientRect().left);
    });
    await drag(page, -140, 0);
    const back = await page.evaluate(() => {
      const i = document.querySelector(".cropbox img");
      return Math.round(i.getBoundingClientRect().left);
    });
    ok(moved > back, "and it slides left and right inside the frame",
       `left edge ${moved} then ${back}`);

    await page.evaluate(() => { const w = document.querySelector(".cropwrap"); if (w) w.remove(); });
    await page.setViewportSize({ width: 400, height: 860 });
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
