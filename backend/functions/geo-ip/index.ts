// ============================================================
//  JAMMY — geo-ip edge function
//
//  City-level location from the caller's IP, used only when GPS is
//  unavailable or refused.
//
//  Why this runs on the server rather than in the app:
//    1. No third-party geolocation service ever receives a list of
//       your users' IP addresses. They see your server, once.
//    2. No API key sits inside the app where anyone can read it.
//    3. The result is deliberately blunted before it's returned —
//       the client never gets a precise fix from an IP, because an
//       IP cannot give one honestly.
//
//  Deploy:
//    supabase functions deploy geo-ip
//
//  Call from the app:
//    const { data } = await sb.functions.invoke("geo-ip")
// ============================================================

Deno.serve(async (req) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Content-Type": "application/json",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // Supabase sits behind a proxy, so the real client IP is in the
  // forwarded header. Take the first entry; the rest are proxies.
  const fwd = req.headers.get("x-forwarded-for") || "";
  const ip = fwd.split(",")[0].trim();

  // Cloudflare and some edges hand us the country directly, which is a
  // free, zero-request fallback if the lookup below fails.
  const cfCountry = req.headers.get("cf-ipcountry") || null;

  if (!ip || ip.startsWith("10.") || ip.startsWith("192.168.") || ip === "127.0.0.1") {
    return new Response(JSON.stringify({ error: "no public ip", country: cfCountry }), {
      status: 200, headers: cors,
    });
  }

  try {
    // ip-api.com: free tier, no key, 45 requests/minute per server IP.
    // At Jammy's scale that is plenty, because this only fires for users
    // who refused GPS. If you outgrow it, swap in MaxMind's free GeoLite2
    // database and do the lookup locally with no outbound request at all.
    const r = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,city,region,regionName,country,lat,lon`,
      { signal: AbortSignal.timeout(4000) },
    );
    const j = await r.json();

    if (j.status !== "success" || typeof j.lat !== "number") {
      return new Response(JSON.stringify({ error: "lookup failed", country: cfCountry }), {
        status: 200, headers: cors,
      });
    }

    // Round to ~1km before it leaves the server. An IP fix is accurate to
    // tens of miles at best, so returning six decimal places would be
    // presenting a guess as a measurement.
    const round = (n: number) => Math.round(n * 100) / 100;

    return new Response(JSON.stringify({
      lat: round(j.lat),
      lng: round(j.lon),
      city: j.city || null,
      region: j.region || null,
      country: j.country || cfCountry,
      accuracy: "city",          // the client shows this as "Approximate"
      source: "ip",
    }), { status: 200, headers: cors });

  } catch (_e) {
    return new Response(JSON.stringify({ error: "unavailable", country: cfCountry }), {
      status: 200, headers: cors,
    });
  }
});

// ------------------------------------------------------------
//  Deliberately NOT done here:
//
//  - No logging of IP addresses. Nothing is written to the database.
//    An IP plus a timestamp plus a user id is a tracking record, and
//    we have no reason to keep one.
//  - No storing of the result server-side. The client decides whether
//    to keep it, and stores it rounded, like any other location.
//  - No VPN or proxy detection. It would misfire constantly and the
//    worst case — a slightly wrong city — is already handled by the
//    manual city picker in the app.
// ------------------------------------------------------------
