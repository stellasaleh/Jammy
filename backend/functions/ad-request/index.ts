// ============================================================
//  JAMMY — ad-request edge function
//
//  Receives a placement request from advertise.html and writes it
//  to the review queue.
//
//  This runs server-side because the people filling in the form
//  are venue bookers with no Jammy account — there's no signed-in
//  user to attach the write to, so the table stays closed to the
//  public and only this function can insert.
//
//  Deploy:  supabase functions deploy ad-request --no-verify-jwt
//  (--no-verify-jwt because the caller is anonymous by design)
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey",
  "Content-Type": "application/json",
};

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "POST only" }), { status: 405, headers: cors });
  }

  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "bad json" }), { status: 400, headers: cors });
  }

  const business = clean(b.business, 120);
  const email = clean(b.contact_email, 160);
  const headline = clean(b.headline, 100);
  const body = clean(b.body, 400);
  const kind = b.kind === "brand" ? "brand" : "venue";

  // Validate here as well as in the page. A form that only validates in
  // the browser validates nothing — anyone can POST straight to this URL.
  if (!business) return bad("business name required");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad("valid email required");
  if (!headline) return bad("headline required");
  if (body.length < 20) return bad("more detail required");

  // Crude spam filter. A real one isn't worth building until spam exists,
  // but these two patterns are what every public form gets within a week.
  const blob = (business + " " + headline + " " + body).toLowerCase();
  if (/(https?:\/\/\S+){3,}/.test(blob)) return bad("too many links");
  if (/\b(crypto|forex|casino|viagra|seo services|backlinks)\b/.test(blob)) {
    // accept quietly so the sender doesn't learn the filter, but flag it
    b.note = "[AUTO-FLAGGED: spam keywords] " + clean(b.note, 300);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,   // server only, never in the app
  );

  // One request per email per hour, so a bored person can't fill the queue.
  const { count } = await admin
    .from("ad_requests")
    .select("id", { count: "exact", head: true })
    .eq("contact_email", email)
    .gte("created_at", new Date(Date.now() - 3600_000).toISOString());

  if ((count ?? 0) >= 3) {
    return new Response(
      JSON.stringify({ error: "We've already got a few from this address — we'll reply to those first." }),
      { status: 429, headers: cors },
    );
  }

  const { error } = await admin.from("ad_requests").insert({
    business,
    contact_email: email,
    kind,
    headline,
    body,
    cta_label: clean(b.cta_label, 24) || (kind === "venue" ? "Apply to play" : "Learn more"),
    cta_url: clean(b.cta_url, 300),
    plan: clean(b.plan, 40),
    price_cents: Math.max(0, Math.round(Number(b.price) || 0) * 100),
    target_city: clean(b.city, 80),
    note: clean(b.note, 300),
    status: "pending",
  });

  if (error) {
    console.error("ad-request insert failed", error);
    return new Response(JSON.stringify({ error: "could not save" }), { status: 500, headers: cors });
  }

  // Tell yourself about it. Without this you'll find out a venue wanted to
  // pay you when you happen to open the app next week.
  const hook = Deno.env.get("OWNER_NOTIFY_WEBHOOK");
  if (hook) {
    try {
      await fetch(hook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `New Jammy placement request\n${business} (${email})\n${headline}\nPlan: ${clean(b.plan, 40)}`,
        }),
      });
    } catch { /* never fail the request because a notification failed */ }
  }

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: cors });

  function bad(msg: string) {
    return new Response(JSON.stringify({ error: msg }), { status: 400, headers: cors });
  }
});
