// Audio library: every reel/video's original audio becomes a reusable "sound".
// Other users can browse it, save it, and use it on their own posts, reels and stories.
import { json, fail, uid, now, one, all, run, allIn, mediaUrl, publicUser } from "../util.js";
import { hydratePosts, visibilitySql } from "../posts.js";

export async function hydrateSounds(env, me, rows) {
  if (!rows.length) return [];
  const [users, saved] = await Promise.all([
    allIn(env, "SELECT id, username, full_name, avatar_key, verified FROM users WHERE id IN (?)", rows.map((r) => r.user_id)),
    me ? allIn(env, "SELECT sound_id FROM saved_sounds WHERE sound_id IN (?) AND user_id = ?", rows.map((r) => r.id), me.id) : [],
  ]);
  const uMap = Object.fromEntries(users.map((u) => [u.id, publicUser(u)]));
  const savedSet = new Set(saved.map((s) => s.sound_id));
  return rows.map((s) => ({
    id: s.id,
    title: s.title,
    user: uMap[s.user_id] || null,
    audio_url: mediaUrl(s.audio_key),
    cover_url: mediaUrl(s.cover_key) || uMap[s.user_id]?.avatar_url || null,
    duration: s.duration,
    use_count: s.use_count || 0,
    source_post_id: s.source_post_id,
    saved: savedSet.has(s.id),
  }));
}

// Called from post creation. The video's original audio is ALWAYS stored as its own sound
// (posts.original_sound_id). The sound that plays (posts.sound_id) is the chosen library sound
// if the creator added one, otherwise the original audio.
export async function resolveSound(env, me, b, postId, firstMedia) {
  let chosen = null;
  if (b.sound_id) {
    const s = await one(env, "SELECT id FROM sounds WHERE id = ?", String(b.sound_id));
    if (s) {
      await run(env, "UPDATE sounds SET use_count = use_count + 1 WHERE id = ?", s.id);
      chosen = s.id;
    }
  }
  let original = null;
  const oa = b.original_audio;
  const key = oa && typeof oa.key === "string" && oa.key.startsWith(`media/${me.id}/`) ? oa.key : null;
  if (key) {
    original = uid("s_");
    const label = chosen ? "" : String(b.music || "").trim().slice(0, 100);
    await run(
      env,
      "INSERT INTO sounds (id, title, user_id, audio_key, source_post_id, cover_key, duration, use_count, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      original, label || "Original audio", me.id, key, postId, firstMedia?.thumb_key || null, Number(oa.duration) || null, chosen ? 0 : 1, now()
    );
  }
  return { soundId: chosen || original, originalId: original };
}

export function register(add) {
  // Trending / search
  add("GET", "/api/sounds", async ({ env, me, url }) => {
    const q = String(url.searchParams.get("q") || "").trim().toLowerCase();
    const rows = q
      ? await all(
          env,
          `SELECT s.* FROM sounds s JOIN users u ON u.id = s.user_id
           WHERE (LOWER(s.title) LIKE ? OR u.username LIKE ?) AND COALESCE(u.banned,0) = 0
           ORDER BY s.use_count DESC, s.created DESC LIMIT 30`,
          `%${q}%`, `%${q}%`
        )
      : await all(
          env,
          `SELECT s.* FROM sounds s JOIN users u ON u.id = s.user_id WHERE COALESCE(u.banned,0) = 0
           ORDER BY s.use_count DESC, s.created DESC LIMIT 30`
        );
    return json({ sounds: await hydrateSounds(env, me, rows) });
  }, { auth: false });

  add("GET", "/api/sounds/saved", async ({ env, me }) => {
    const rows = await all(env, "SELECT s.* FROM saved_sounds x JOIN sounds s ON s.id = x.sound_id WHERE x.user_id = ? ORDER BY x.created DESC LIMIT 100", me.id);
    return json({ sounds: await hydrateSounds(env, me, rows) });
  });

  // Audio page: the sound and every post/reel using it
  add("GET", "/api/sounds/:id", async ({ env, me, params, url }) => {
    const s = await one(env, "SELECT * FROM sounds WHERE id = ?", params.id);
    if (!s) fail(404, "Audio not found");
    const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
    const vis = visibilitySql(me);
    const rows = await all(
      env,
      `SELECT p.* FROM posts p JOIN users u ON u.id = p.user_id
       WHERE p.sound_id = ? AND p.type IN ('post','reel') AND ${vis.sql}
       ORDER BY (p.id = ?) DESC, p.like_count + p.view_count / 10 DESC, p.created DESC LIMIT 25 OFFSET ?`,
      s.id, ...vis.args, s.source_post_id || "", page * 24
    );
    const [sound] = await hydrateSounds(env, me, [s]);
    const total = await one(env, "SELECT COUNT(*) AS n FROM posts WHERE sound_id = ? AND type IN ('post','reel') AND COALESCE(archived,0) = 0", s.id);
    return json({
      sound: { ...sound, post_count: total?.n || 0 },
      items: await hydratePosts(env, me, rows.slice(0, 24), { comments: false }),
      has_more: rows.length > 24,
      page,
    });
  }, { auth: false });

  add("POST", "/api/sounds/:id/save", async ({ env, me, params }) => {
    const s = await one(env, "SELECT id FROM sounds WHERE id = ?", params.id);
    if (!s) fail(404, "Audio not found");
    const had = await one(env, "SELECT 1 AS x FROM saved_sounds WHERE user_id = ? AND sound_id = ?", me.id, s.id);
    if (had) await run(env, "DELETE FROM saved_sounds WHERE user_id = ? AND sound_id = ?", me.id, s.id);
    else await run(env, "INSERT INTO saved_sounds (user_id, sound_id, created) VALUES (?, ?, ?)", me.id, s.id, now());
    return json({ saved: !had });
  });

  // Creator can rename their original audio
  add("PATCH", "/api/sounds/:id", async ({ env, me, params, body }) => {
    const s = await one(env, "SELECT * FROM sounds WHERE id = ?", params.id);
    if (!s) fail(404, "Audio not found");
    if (s.user_id !== me.id && !me.is_admin) fail(403, "Only the creator can rename this audio");
    const b = await body();
    const title = String(b.title || "").trim().slice(0, 100);
    if (!title) fail(400, "Title required");
    await run(env, "UPDATE sounds SET title = ? WHERE id = ?", title, s.id);
    return json({ ok: true, title });
  });
}
