// Cloudflare Stream integration: adaptive HLS for post videos.
// Active only when the STREAM_API_TOKEN secret (Stream:Edit) and STREAM_ACCOUNT_ID var are set.
// Flow: video is uploaded to R2 as before (plays immediately) → Stream copies it from our public
// media URL and encodes an adaptive bitrate ladder → once ready, clients play the HLS manifest.
import { all, run, now } from "./util.js";

export const streamEnabled = (env) => !!(env.STREAM_API_TOKEN && env.STREAM_ACCOUNT_ID);

async function cf(env, method, path, body) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.STREAM_ACCOUNT_ID}/stream${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.STREAM_API_TOKEN}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) throw new Error(j.errors?.[0]?.message || `Stream API ${r.status}`);
  return j.result;
}

const stateOf = (v) => (v?.readyToStream ? "ready" : v?.status?.state === "error" ? "error" : "pending");

// Ask Stream to ingest one R2 video. origin = public site origin, e.g. https://rk-gram.pages.dev
export async function sendToStream(env, origin, postId, idx, mediaKey) {
  if (!streamEnabled(env) || !mediaKey || /^https?:/.test(mediaKey)) return null;
  const v = await cf(env, "POST", "/copy", {
    url: `${origin}/api/media/${mediaKey.split("/").map(encodeURIComponent).join("/")}`,
    meta: { name: `${postId}#${idx}` },
  });
  await run(
    env,
    "UPDATE post_media SET stream_uid = ?, stream_status = ?, stream_hls = ?, stream_checked = ? WHERE post_id = ? AND idx = ?",
    v.uid, stateOf(v), v.playback?.hls || null, now(), postId, idx
  );
  return v.uid;
}

// Ingest every video of a freshly created post (run in waitUntil).
export async function streamPostVideos(env, origin, postId) {
  if (!streamEnabled(env)) return;
  const rows = await all(env, "SELECT idx, media_key FROM post_media WHERE post_id = ? AND media_type = 'video' AND stream_uid IS NULL", postId);
  for (const r of rows) await sendToStream(env, origin, postId, r.idx, r.media_key).catch((e) => console.error("stream copy", e.message));
}

// Poll a few pending encodes; cheap and throttled (called opportunistically from GET requests).
export async function syncPendingStreams(env, limit = 5) {
  if (!streamEnabled(env)) return;
  const rows = await all(
    env,
    "SELECT post_id, idx, stream_uid FROM post_media WHERE stream_status = 'pending' AND COALESCE(stream_checked, 0) < ? LIMIT ?",
    now() - 15000, limit
  );
  for (const r of rows) {
    try {
      const v = await cf(env, "GET", `/${r.stream_uid}`);
      await run(env, "UPDATE post_media SET stream_status = ?, stream_hls = COALESCE(?, stream_hls), stream_checked = ? WHERE post_id = ? AND idx = ?",
        stateOf(v), v.playback?.hls || null, now(), r.post_id, r.idx);
    } catch (e) {
      const gone = /not found|10003/i.test(e.message);
      await run(env, "UPDATE post_media SET stream_status = ?, stream_checked = ? WHERE post_id = ? AND idx = ?", gone ? "error" : "pending", now(), r.post_id, r.idx);
    }
  }
}

export async function deleteStreamVideos(env, uids) {
  if (!streamEnabled(env)) return;
  await Promise.all([...new Set(uids.filter(Boolean))].map((u) => cf(env, "DELETE", `/${u}`).catch(() => {})));
}

// Admin: queue existing R2 videos that were never sent to Stream.
export async function backfillStream(env, origin, limit = 20) {
  if (!streamEnabled(env)) return { enabled: false, queued: 0 };
  const rows = await all(env, "SELECT post_id, idx, media_key FROM post_media WHERE media_type = 'video' AND stream_uid IS NULL LIMIT ?", limit);
  let queued = 0;
  const errors = [];
  for (const r of rows) {
    try {
      await sendToStream(env, origin, r.post_id, r.idx, r.media_key);
      queued++;
    } catch (e) {
      errors.push(e.message);
    }
  }
  const left = (await all(env, "SELECT COUNT(*) AS n FROM post_media WHERE media_type = 'video' AND stream_uid IS NULL"))[0]?.n || 0;
  return { enabled: true, queued, remaining: left, errors: errors.slice(0, 3) };
}

export async function streamStats(env) {
  const rows = await all(env, "SELECT COALESCE(stream_status, 'none') AS s, COUNT(*) AS n FROM post_media WHERE media_type = 'video' GROUP BY 1");
  return { enabled: streamEnabled(env), counts: Object.fromEntries(rows.map((r) => [r.s, r.n])) };
}
