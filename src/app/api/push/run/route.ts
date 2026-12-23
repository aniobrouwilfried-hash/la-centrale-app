import webpush from "web-push";

/**
 * Envoi des notifications (appelé chaque minute par la tâche planifiée de Supabase).
 * Protégé par le secret partagé PUSH_CRON_SECRET, envoyé dans l'en-tête x-cron-key.
 */
export async function POST(request: Request) {
  const secret = process.env.PUSH_CRON_SECRET;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/rest\/v1\/?$/, "").replace(/\/$/, "");
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!secret || !pub || !priv || !url || !anon) {
    // Noms seulement, jamais les valeurs : aide à repérer une variable oubliée dans Vercel.
    const manquantes = Object.entries({ PUSH_CRON_SECRET: secret, NEXT_PUBLIC_VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: anon })
      .filter(([, v]) => !v).map(([k]) => k);
    return Response.json({ error: "configuration incomplète", manquantes }, { status: 500 });
  }
  if (request.headers.get("x-cron-key") !== secret) return Response.json({ error: "non autorisé" }, { status: 401 });

  const rpc = (fn: string, body: object) =>
    fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });

  const res = await rpc("push_due", { p_secret: secret });
  if (!res.ok) return Response.json({ error: await res.text() }, { status: 502 });
  const due = (await res.json()) as { id: number; endpoint: string; p256dh: string; auth: string; title: string; body: string; url: string; tag: string }[];

  webpush.setVapidDetails("https://la-centrale-app.vercel.app", pub, priv);
  let sent = 0;
  await Promise.all(due.map(async (n) => {
    try {
      await webpush.sendNotification(
        { endpoint: n.endpoint, keys: { p256dh: n.p256dh, auth: n.auth } },
        JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.tag }),
        { TTL: 1800, urgency: "high" },
      );
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await rpc("push_forget", { p_secret: secret, p_endpoint: n.endpoint });
    }
  }));
  return Response.json({ due: due.length, sent });
}
