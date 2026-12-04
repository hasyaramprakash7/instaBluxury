// BLuxury API — Cloudflare Pages Functions entry point.
// Storage: D1 (relational data), R2 (media with HTTP range streaming), Workers AI + Vectorize (recommendations).
import { json, HttpError, one, run, now } from "../../server/util.js";
import { createRouter } from "../../server/router.js";
import { streamEnabled, syncPendingStreams } from "../../server/stream.js";
import { register as registerUsers } from "../../server/routes/users.js";
import { register as registerContent } from "../../server/routes/content.js";
import { register as registerMessages } from "../../server/routes/messages.js";
import { register as registerAds } from "../../server/routes/ads.js";
import { register as registerSounds } from "../../server/routes/sounds.js";
import { register as registerCalls } from "../../server/routes/calls.js";

const router = createRouter();
registerAds(router.add); // ads first so /api/ads/:id/click (public) wins
registerUsers(router.add);
registerContent(router.add);
registerMessages(router.add);
registerSounds(router.add);
registerCalls(router.add);

const tokenFrom = (req, url) =>
  (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim() || url.searchParams.get("token") || "";

async function currentUser(env, token) {
  if (!token) return null;
  const u = await one(env, "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?", token);
  if (!u || u.banned) return null;
  if (!u.last_active || now() - u.last_active > 120000) {
    await run(env, "UPDATE users SET last_active = ? WHERE id = ?", now(), u.id).catch(() => {});
  }
  return u;
}

async function serveMedia(req, env, path) {
  const key = decodeURIComponent(path.replace("/api/media/", ""));
  const range = req.headers.get("Range");
  if (range) {
    const head = await env.BUCKET.head(key);
    if (!head) return new Response("Not found", { status: 404 });
    const size = head.size;
    const m = range.match(/bytes=(\d*)-(\d*)/);
    let start = m && m[1] ? Number(m[1]) : 0;
    let end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (m && !m[1] && m[2]) {
      start = Math.max(0, size - Number(m[2]));
      end = size - 1;
    }
    if (start >= size) return new Response("Range not satisfiable", { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const obj = await env.BUCKET.get(key, { range: { offset: start, length: end - start + 1 } });
    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Content-Length", String(end - start + 1));
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
    headers.set("ETag", head.httpEtag);
    return new Response(obj.body, { status: 206, headers });
  }
  const obj = await env.BUCKET.get(key, { onlyIf: req.headers });
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("Accept-Ranges", "bytes");
  headers.set("ETag", obj.httpEtag);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers });
  headers.set("Content-Length", String(obj.size));
  return new Response(obj.body, { status: 200, headers });
}

// Server-Sent Events: public "sync/like/comment" events + events targeted at the signed-in user.
async function eventStream(req, env, me) {
  const enc = new TextEncoder();
  const last = await one(env, "SELECT MAX(seq) AS s FROM events").catch(() => ({ s: 0 }));
  let cursor = last?.s || 0;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event, data) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      send("connected", { seq: cursor });
      let ticks = 0;
      let closed = false;
      const stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(iv);
        try { controller.close(); } catch {}
      };
      const iv = setInterval(async () => {
        ticks++;
        try {
          const rows = (
            await env.DB.prepare("SELECT seq, kind, payload, target FROM events WHERE seq > ? AND (target IS NULL OR target = ?) ORDER BY seq ASC LIMIT 50")
              .bind(cursor, me?.id || "-")
              .all()
          ).results;
          if (rows.length) cursor = rows[rows.length - 1].seq;
          else {
            const mx = await one(env, "SELECT MAX(seq) AS s FROM events");
            if (mx?.s > cursor + 200) cursor = mx.s; // skip other users' private events
          }
          for (const r of rows) send(r.kind, JSON.parse(r.payload));
          if (ticks % 10 === 0) controller.enqueue(enc.encode(": ping\n\n"));
          if (ticks >= 40) stop();
        } catch {
          stop();
        }
      }, 1500);
      req.signal?.addEventListener("abort", stop);
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" } });
}

export async function onRequest(context) {
  const { request: req, env } = context;
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, "");
  try {
    if (req.method === "GET" && path.startsWith("/api/media/")) return await serveMedia(req, env, path);
    const token = tokenFrom(req, url);
    const me = await currentUser(env, token);
    if (req.method === "GET" && path === "/api/events") return await eventStream(req, env, me);
    // Call signaling: authenticated WebSocket handed to the CallHub Durable Object
    if (path === "/api/calls/ws") {
      if (!me) return json({ error: "Please log in to continue" }, 401);
      if (!env.CALLS) return json({ error: "Calls are not configured" }, 503);
      if (req.headers.get("Upgrade") !== "websocket") return json({ error: "Expected WebSocket" }, 426);
      const headers = new Headers(req.headers);
      headers.delete("X-BL-User");
      headers.set("X-BL-User", me.id);
      const info = { id: me.id, username: me.username, full_name: me.full_name, verified: !!me.verified, avatar_url: me.avatar_key ? (/^https?:/.test(me.avatar_key) ? me.avatar_key : `/api/media/${me.avatar_key}`) : null };
      headers.set("X-BL-Info", encodeURIComponent(JSON.stringify(info)));
      const stub = env.CALLS.get(env.CALLS.idFromName("hub"));
      return stub.fetch(new Request(req.url, { method: "GET", headers }));
    }
    if (path === "/api/health") return json({ ok: true, time: now() });

    // Poll Stream encodes in the background on a fraction of reads (no cron needed)
    if (req.method === "GET" && streamEnabled(env) && Math.random() < 0.3) context.waitUntil(syncPendingStreams(env).catch(() => {}));

    const hit = router.match(req.method, path);
    if (!hit) return json({ error: "Not found" }, 404);
    if (hit.route.auth && !me) return json({ error: "Please log in to continue" }, 401);
    if (hit.route.admin && !me?.is_admin) return json({ error: "Admin access only" }, 403);

    let bodyCache;
    const body = async () => {
      if (bodyCache === undefined) bodyCache = await req.json().catch(() => ({}));
      return bodyCache;
    };
    return await hit.route.handler({ req, env, url, params: hit.params, me, token, body, ctx: context });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: e.message || "Internal server error" }, 500);
  }
}
