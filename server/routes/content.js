import { resolveSound } from "./sounds.js";
import { streamPostVideos, deleteStreamVideos } from "../stream.js";
import {
  json, fail, uid, now, one, all, run, allIn, mediaUrl, publicUser, emitEvent, notify, learn,
  extractHashtags, extractMentions, topicsFor,
} from "../util.js";
import { hydratePosts, rankedFeed, pickAds, interleaveAds, visibilitySql, userSignals } from "../posts.js";
import { ensureDm, sendMessage } from "./messages.js";

const TYPES = {
  "image/jpeg": ["jpg", "image"], "image/png": ["png", "image"], "image/webp": ["webp", "image"], "image/gif": ["gif", "image"],
  "video/mp4": ["mp4", "video"], "video/webm": ["webm", "video"], "video/quicktime": ["mov", "video"],
  "audio/webm": ["weba", "audio"], "audio/ogg": ["ogg", "audio"], "audio/mp4": ["m4a", "audio"], "audio/mpeg": ["mp3", "audio"], "audio/aac": ["aac", "audio"], "audio/x-m4a": ["m4a", "audio"],
};

// Shoppable product tags: [{ name, price, currency, url }]
export function cleanProducts(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const x of list.slice(0, 5)) {
    const name = String(x?.name || "").trim().slice(0, 80);
    if (!name) continue;
    let url = String(x?.url || "").trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    try { url = url ? new URL(url).href : ""; } catch { url = ""; }
    if (url && !/^https?:/i.test(url)) url = "";
    const price = Math.max(0, Math.round((Number(String(x?.price ?? "").replace(/[^0-9.]/g, "")) || 0) * 100) / 100);
    const currency = /^[A-Z]{3}$/.test(String(x?.currency || "")) ? x.currency : "INR";
    out.push({ name, price, currency, url });
  }
  return out;
}
const MAX_BYTES = 100 * 1024 * 1024;

async function getPost(env, id) {
  const p = await one(env, "SELECT * FROM posts WHERE id = ?", id);
  if (!p) fail(404, "Post not found");
  return p;
}

async function canSee(env, me, p) {
  if (me && (p.user_id === me.id || me.is_admin)) return true;
  const u = await one(env, "SELECT is_private, banned FROM users WHERE id = ?", p.user_id);
  if (!u || u.banned) return false;
  if (me && (await one(env, "SELECT 1 FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)", me.id, p.user_id, p.user_id, me.id))) return false;
  if (p.type === "story" && p.close_friends) {
    return !!(me && (await one(env, "SELECT 1 FROM close_friends WHERE user_id = ? AND friend_id = ?", p.user_id, me.id)));
  }
  if (!u.is_private) return true;
  return !!(me && (await one(env, "SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? AND status = 'accepted'", me.id, p.user_id)));
}

async function deletePostFully(env, p) {
  const media = await all(env, "SELECT media_key, thumb_key, stream_uid FROM post_media WHERE post_id = ?", p.id);
  await deleteStreamVideos(env, media.map((m) => m.stream_uid));
  const keys = [...media.flatMap((m) => [m.media_key, m.thumb_key]), p.media_key, p.thumb_key].filter((k) => k && !/^https?:/.test(k));
  await Promise.all([...new Set(keys)].map((k) => env.BUCKET.delete(k).catch(() => {})));
  const q = (sql) => env.DB.prepare(sql).bind(p.id);
  await env.DB.batch([
    q("DELETE FROM post_media WHERE post_id = ?"),
    q("DELETE FROM post_tags WHERE post_id = ?"),
    q("DELETE FROM post_hashtags WHERE post_id = ?"),
    q("DELETE FROM likes WHERE post_id = ?"),
    q("DELETE FROM saves WHERE post_id = ?"),
    q("DELETE FROM comment_likes WHERE comment_id IN (SELECT id FROM comments WHERE post_id = ?)"),
    q("DELETE FROM comments WHERE post_id = ?"),
    q("DELETE FROM story_views WHERE story_id = ?"),
    q("DELETE FROM highlight_items WHERE story_id = ?"),
    q("DELETE FROM notifications WHERE post_id = ?"),
    q("DELETE FROM post_views WHERE post_id = ?"),
    q("UPDATE ads SET status = 'completed' WHERE post_id = ? AND status IN ('pending','approved','paused')"),
    q("DELETE FROM posts WHERE id = ?"),
  ]);
  if (env.RECOMMENDER_VECTOR) await env.RECOMMENDER_VECTOR.deleteByIds([p.id]).catch(() => {});
}

async function indexHashtags(env, postId, caption) {
  const tags = extractHashtags(caption);
  await run(env, "DELETE FROM post_hashtags WHERE post_id = ?", postId);
  if (tags.length) await env.DB.batch(tags.map((t) => env.DB.prepare("INSERT OR IGNORE INTO post_hashtags (post_id, tag) VALUES (?, ?)").bind(postId, t)));
  return tags;
}

async function notifyMentions(env, me, postId, text, type = "mention") {
  const names = extractMentions(text);
  if (!names.length) return;
  const users = await allIn(env, "SELECT id FROM users WHERE username IN (?)", names);
  for (const u of users) await notify(env, u.id, me.id, type, postId, text.slice(0, 120));
}

const pageOf = (url) => Math.max(0, Number(url.searchParams.get("page") || 0) | 0);

export function register(add) {
  // ---------- Media upload (client sends already-compressed files) ----------
  add("POST", "/api/upload", async ({ env, me, req }) => {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") fail(400, "No file");
    const info = TYPES[(file.type || "").split(";")[0]];
    if (!info) fail(400, "Unsupported format. Use JPG, PNG, WebP, GIF, MP4, WebM or MOV.");
    if (file.size > MAX_BYTES) fail(400, "File exceeds 100MB");
    const key = `media/${me.id}/${uid("")}.${info[0]}`;
    await env.BUCKET.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: file.type.split(";")[0], cacheControl: "public, max-age=31536000, immutable" },
    });
    return json({ key, url: mediaUrl(key), media_type: info[1], size: file.size }, 201);
  });

  // ---------- Create post / reel / story ----------
  add("POST", "/api/posts", async ({ env, me, body, ctx, url }) => {
    const b = await body();
    const type = ["post", "reel", "story"].includes(b.type) ? b.type : "post";
    const media = (b.media || []).filter((m) => m && typeof m.key === "string" && m.key.startsWith(`media/${me.id}/`)).slice(0, 10);
    if (!media.length) fail(400, "Add at least one photo or video");
    const caption = String(b.caption || "").slice(0, 2200);
    const tags = type === "story" ? [] : extractHashtags(caption);
    const id = uid("p_");
    const created = now();
    let collab = null;
    if (b.collab_username && type !== "story") {
      collab = await one(env, "SELECT id FROM users WHERE username = ?", String(b.collab_username).toLowerCase().replace(/^@/, ""));
      if (collab?.id === me.id) collab = null;
    }
    const first = media[0];
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO posts (id, user_id, type, media_key, media_type, caption, location, created, like_count, comment_count, save_count, share_count, view_count,
          hide_likes, comments_off, alt_text, hashtags, music, close_friends, expires, collab_user_id, collab_status, thumb_key, width, height, duration, story_meta, transcode_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready')`
      ).bind(
        id, me.id, type, first.key, first.media_type === "video" ? "video" : "image", caption, String(b.location || "").slice(0, 100), created,
        b.hide_likes ? 1 : 0, b.comments_off ? 1 : 0, String(b.alt_text || "").slice(0, 300), tags.join(" "), String(b.music || "").slice(0, 100),
        type === "story" && b.close_friends ? 1 : 0, type === "story" ? created + 864e5 : null,
        collab?.id || null, collab ? "pending" : null,
        typeof first.thumb_key === "string" && first.thumb_key.startsWith(`media/${me.id}/`) ? first.thumb_key : null,
        first.width || null, first.height || null, first.duration || null,
        b.story_meta ? JSON.stringify(b.story_meta).slice(0, 2000) : null
      ),
      ...media.map((m, i) =>
        env.DB.prepare("INSERT INTO post_media (post_id, idx, media_key, media_type, thumb_key, width, height, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(
          id, i, m.key, m.media_type === "video" ? "video" : "image",
          typeof m.thumb_key === "string" && m.thumb_key.startsWith(`media/${me.id}/`) ? m.thumb_key : null,
          m.width || null, m.height || null, m.duration || null
        )
      ),
      ...tags.map((t) => env.DB.prepare("INSERT OR IGNORE INTO post_hashtags (post_id, tag) VALUES (?, ?)").bind(id, t)),
    ]);

    // Audio: reuse a library sound, or register this video's extracted original audio
    const { soundId, originalId } = await resolveSound(env, me, b, id, first).catch((e) => (console.error("sound", e.message), {}));
    const products = type === "story" ? [] : cleanProducts(b.products);
    if (soundId || originalId || products.length) {
      await run(env, "UPDATE posts SET sound_id = ?, original_sound_id = ?, sound_start = ?, products = ? WHERE id = ?",
        soundId || null, originalId || null, Math.max(0, Number(b.sound_start) || 0), products.length ? JSON.stringify(products) : null, id);
    }

    // Tagged people
    const tagIds = [...new Set((b.tag_user_ids || []).map(String))].filter((x) => x !== me.id).slice(0, 20);
    if (tagIds.length && type !== "story") {
      await env.DB.batch(tagIds.map((u) => env.DB.prepare("INSERT OR IGNORE INTO post_tags (post_id, user_id) VALUES (?, ?)").bind(id, u)));
      for (const u of tagIds) await notify(env, u, me.id, "tag", id);
    }
    if (collab) await notify(env, collab.id, me.id, "collab_invite", id, caption.slice(0, 80));
    if (type !== "story") await notifyMentions(env, me, id, caption);

    // Semantic index for the recommender (Workers AI embeddings → Vectorize)
    if (env.AI && env.RECOMMENDER_VECTOR && type !== "story") {
      const text = [caption, tags.join(" "), b.location || ""].join(" ").trim() || `${type} by ${me.username}`;
      const job = (async () => {
        try {
          const emb = await env.AI.run("@cf/baai/bge-base-en-v1.5", { text: [text] });
          if (emb?.data?.[0]) await env.RECOMMENDER_VECTOR.upsert([{ id, values: emb.data[0], metadata: { type } }]);
        } catch {}
      })();
      ctx.waitUntil ? ctx.waitUntil(job) : await job;
    }
    // Adaptive HLS via Cloudflare Stream (no-op unless configured); R2 MP4 plays meanwhile
    if (type !== "story" && media.some((m) => m.media_type === "video")) {
      const sj = streamPostVideos(env, url.origin, id).catch((e) => console.error("stream", e.message));
      ctx.waitUntil ? ctx.waitUntil(sj) : await sj;
    }
    await emitEvent(env, "sync", { reason: "post_created", type });
    const [hydrated] = await hydratePosts(env, me, [await one(env, "SELECT * FROM posts WHERE id = ?", id)]);
    return json(hydrated, 201);
  });

  add("GET", "/api/posts/:id", async ({ env, me, params }) => {
    const p = await getPost(env, params.id);
    if (!(await canSee(env, me, p))) fail(404, "Sorry, this post isn't available.");
    const [h] = await hydratePosts(env, me, [p]);
    const ad = await one(env, "SELECT id, status, cta_label, cta_url FROM ads WHERE post_id = ? AND status = 'approved' LIMIT 1", p.id);
    if (ad) h.sponsored = { ad_id: ad.id, cta_label: ad.cta_label, cta_url: ad.cta_url };
    return json(h);
  }, { auth: false });

  add("PATCH", "/api/posts/:id", async ({ env, me, params, body }) => {
    const p = await getPost(env, params.id);
    if (p.user_id !== me.id && !me.is_admin) fail(403, "Forbidden");
    const b = await body();
    const set = [];
    const args = [];
    const flag = (k) => {
      if (b[k] !== undefined) {
        set.push(`${k} = ?`);
        args.push(b[k] ? 1 : 0);
      }
    };
    ["hide_likes", "comments_off", "archived", "pinned"].forEach(flag);
    if (b.caption !== undefined) {
      const caption = String(b.caption).slice(0, 2200);
      const tags = await indexHashtags(env, p.id, caption);
      set.push("caption = ?", "hashtags = ?", "edited = 1");
      args.push(caption, tags.join(" "));
    }
    if (b.location !== undefined) {
      set.push("location = ?");
      args.push(String(b.location).slice(0, 100));
    }
    if (b.alt_text !== undefined) {
      set.push("alt_text = ?");
      args.push(String(b.alt_text).slice(0, 300));
    }
    if (set.length) await run(env, `UPDATE posts SET ${set.join(", ")} WHERE id = ?`, ...args, p.id);
    const [h] = await hydratePosts(env, me, [await one(env, "SELECT * FROM posts WHERE id = ?", p.id)]);
    await emitEvent(env, "sync", { reason: "post_updated" });
    return json(h);
  });

  add("DELETE", "/api/posts/:id", async ({ env, me, params }) => {
    const p = await getPost(env, params.id);
    if (p.user_id !== me.id && !me.is_admin) fail(403, "Forbidden");
    await deletePostFully(env, p);
    await emitEvent(env, "sync", { reason: "post_deleted", post_id: p.id });
    return json({ ok: true });
  });

  // ---------- Collab ----------
  add("POST", "/api/posts/:id/collab/:action", async ({ env, me, params }) => {
    const p = await getPost(env, params.id);
    if (p.collab_user_id !== me.id) fail(403, "Not your invite");
    const status = params.action === "accept" ? "accepted" : "declined";
    await run(env, "UPDATE posts SET collab_status = ? WHERE id = ?", status, p.id);
    if (status === "accepted") await notify(env, p.user_id, me.id, "collab_accept", p.id);
    await emitEvent(env, "sync", { reason: "collab" });
    return json({ status });
  });

  // ---------- Interactions ----------
  add("POST", "/api/posts/:id/like", async ({ env, me, params }) => {
    const p = await getPost(env, params.id);
    if (!(await canSee(env, me, p))) fail(404, "Post not found");
    const ex = await one(env, "SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?", me.id, p.id);
    if (ex) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM likes WHERE user_id = ? AND post_id = ?").bind(me.id, p.id),
        env.DB.prepare("UPDATE posts SET like_count = MAX(0, like_count - 1) WHERE id = ?").bind(p.id),
      ]);
    } else {
      await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO likes (user_id, post_id, created) VALUES (?, ?, ?)").bind(me.id, p.id, now()),
        env.DB.prepare("UPDATE posts SET like_count = like_count + 1 WHERE id = ?").bind(p.id),
      ]);
      await learn(env, me.id, p, 1);
      if (p.type !== "story") await notify(env, p.user_id, me.id, "like", p.id);
      else await notify(env, p.user_id, me.id, "story_like", p.id);
    }
    const c = await one(env, "SELECT like_count FROM posts WHERE id = ?", p.id);
    await emitEvent(env, "like", { post_id: p.id, like_count: c.like_count });
    return json({ liked: !ex, like_count: c.like_count });
  });

  add("GET", "/api/posts/:id/likes", async ({ env, me, params }) => {
    const p = await getPost(env, params.id);
    if (p.hide_likes && p.user_id !== me.id) fail(403, "Likes are hidden");
    const rows = await all(env, "SELECT u.* FROM likes l JOIN users u ON u.id = l.user_id WHERE l.post_id = ? ORDER BY l.created DESC LIMIT 300", p.id);
    const mine = new Set((await all(env, "SELECT following_id FROM follows WHERE follower_id = ?", me.id)).map((r) => r.following_id));
    return json({ users: rows.map((r) => ({ ...publicUser(r), following: mine.has(r.id) })) });
  });

  add("POST", "/api/posts/:id/save", async ({ env, me, params, body }) => {
    const p = await getPost(env, params.id);
    const b = await body().catch(() => ({}));
    const ex = await one(env, "SELECT collection_id FROM saves WHERE user_id = ? AND post_id = ?", me.id, p.id);
    if (ex && b.collection_id === undefined) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM saves WHERE user_id = ? AND post_id = ?").bind(me.id, p.id),
        env.DB.prepare("UPDATE posts SET save_count = MAX(0, save_count - 1) WHERE id = ?").bind(p.id),
      ]);
      return json({ saved: false });
    }
    if (ex) {
      await run(env, "UPDATE saves SET collection_id = ? WHERE user_id = ? AND post_id = ?", b.collection_id || null, me.id, p.id);
    } else {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO saves (user_id, post_id, created, collection_id) VALUES (?, ?, ?, ?)").bind(me.id, p.id, now(), b.collection_id || null),
        env.DB.prepare("UPDATE posts SET save_count = save_count + 1 WHERE id = ?").bind(p.id),
      ]);
      await learn(env, me.id, p, 3);
    }
    return json({ saved: true, collection_id: b.collection_id || null });
  });

  // Share a post/reel/profile to friends & groups via DM
  add("POST", "/api/posts/:id/share", async ({ env, me, params, body }) => {
    const p = await getPost(env, params.id);
    if (!(await canSee(env, me, p))) fail(404, "Post not found");
    const b = await body();
    const convIds = new Set((b.conversation_ids || []).map(String));
    for (const u of (b.user_ids || []).slice(0, 30)) convIds.add(await ensureDm(env, me.id, String(u)));
    let sent = 0;
    for (const c of [...convIds].slice(0, 40)) {
      try {
        await sendMessage(env, me, c, { kind: "post", ref_id: p.id, text: "" });
        if (b.text) await sendMessage(env, me, c, { kind: "text", text: String(b.text) });
        sent++;
      } catch {}
    }
    if (sent) {
      await run(env, "UPDATE posts SET share_count = share_count + ? WHERE id = ?", sent, p.id);
      await learn(env, me.id, p, 3);
    }
    return json({ sent });
  });

  add("POST", "/api/posts/:id/share-external", async ({ env, me, params }) => {
    await run(env, "UPDATE posts SET share_count = share_count + 1 WHERE id = ?", params.id);
    return json({ ok: true });
  }, { auth: false });

  // View / watch-time signal (reels completion rate feeds the ranking)
  add("POST", "/api/posts/:id/view", async ({ env, me, params, body }) => {
    const b = await body().catch(() => ({}));
    const watch = Math.max(0, Math.min(10 * 60000, Number(b.watch_ms) || 0));
    const p = await one(env, "SELECT id, user_id, type, hashtags, caption, duration FROM posts WHERE id = ?", params.id);
    if (!p) return json({ ok: false });
    const prev = await one(env, "SELECT watch_ms FROM post_views WHERE post_id = ? AND user_id = ?", p.id, me.id);
    await run(
      env,
      "INSERT INTO post_views (post_id, user_id, watch_ms, created) VALUES (?, ?, ?, ?) ON CONFLICT(post_id, user_id) DO UPDATE SET watch_ms = MAX(watch_ms, excluded.watch_ms), created = excluded.created",
      p.id, me.id, watch, now()
    );
    if (!prev) await run(env, "UPDATE posts SET view_count = view_count + 1 WHERE id = ?", p.id);
    const completion = p.duration ? watch / (p.duration * 1000) : watch > 3000 ? 0.6 : 0.2;
    if (!prev || watch > (prev.watch_ms || 0) + 2000) await learn(env, me.id, p, completion >= 0.9 ? 1.2 : completion >= 0.5 ? 0.6 : 0.1);
    return json({ ok: true });
  });

  // ---------- Comments ----------
  add("GET", "/api/posts/:id/comments", async ({ env, me, params }) => {
    const p = await getPost(env, params.id);
    if (!(await canSee(env, me, p))) fail(404, "Post not found");
    const rows = await all(
      env,
      `SELECT c.*, u.username, u.avatar_key, u.verified FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ? ORDER BY c.pinned DESC, c.created ASC LIMIT 500`,
      p.id
    );
    const liked = me ? new Set((await allIn(env, "SELECT comment_id FROM comment_likes WHERE comment_id IN (?) AND user_id = ?", rows.map((r) => r.id), me.id)).map((r) => r.comment_id)) : new Set();
    const map = (c) => ({
      id: c.id, text: c.text, created: c.created, parent_id: c.parent_id, like_count: c.like_count || 0, pinned: !!c.pinned,
      liked: liked.has(c.id), user: { id: c.user_id, username: c.username, avatar_url: mediaUrl(c.avatar_key), verified: !!c.verified },
      by_author: c.user_id === p.user_id, can_delete: !!me && (me.id === c.user_id || me.id === p.user_id || me.is_admin),
    });
    const top = rows.filter((r) => !r.parent_id).map(map);
    const replies = rows.filter((r) => r.parent_id).map(map);
    for (const t of top) t.replies = replies.filter((r) => r.parent_id === t.id);
    return json({ comments: top, comments_off: !!p.comments_off, can_pin: !!me && me.id === p.user_id });
  }, { auth: false });

  add("POST", "/api/posts/:id/comments", async ({ env, me, params, body }) => {
    const p = await getPost(env, params.id);
    if (!(await canSee(env, me, p))) fail(404, "Post not found");
    if (p.comments_off && p.user_id !== me.id) fail(403, "Commenting has been turned off");
    const b = await body();
    const text = String(b.text || "").trim().slice(0, 2200);
    if (!text) fail(400, "Comment cannot be empty");
    let parent = null;
    if (b.parent_id) {
      parent = await one(env, "SELECT id, user_id, parent_id FROM comments WHERE id = ? AND post_id = ?", b.parent_id, p.id);
      if (parent?.parent_id) parent = await one(env, "SELECT id, user_id FROM comments WHERE id = ?", parent.parent_id);
    }
    const id = uid("c_");
    const created = now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO comments (id, post_id, user_id, text, created, parent_id, like_count, pinned) VALUES (?, ?, ?, ?, ?, ?, 0, 0)").bind(
        id, p.id, me.id, text, created, parent?.id || null
      ),
      env.DB.prepare("UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?").bind(p.id),
    ]);
    await learn(env, me.id, p, 2);
    await notify(env, p.user_id, me.id, "comment", p.id, text);
    if (parent && parent.user_id !== p.user_id) await notify(env, parent.user_id, me.id, "reply", p.id, text);
    await notifyMentions(env, me, p.id, text, "mention_comment");
    const comment = {
      id, text, created, parent_id: parent?.id || null, like_count: 0, pinned: false, liked: false, replies: [],
      user: { id: me.id, username: me.username, avatar_url: mediaUrl(me.avatar_key), verified: !!me.verified },
      by_author: me.id === p.user_id, can_delete: true,
    };
    await emitEvent(env, "comment", { post_id: p.id, comment_id: id });
    return json(comment, 201);
  });

  add("POST", "/api/comments/:id/like", async ({ env, me, params }) => {
    const c = await one(env, "SELECT * FROM comments WHERE id = ?", params.id);
    if (!c) fail(404, "Comment not found");
    const ex = await one(env, "SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?", c.id, me.id);
    if (ex) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?").bind(c.id, me.id),
        env.DB.prepare("UPDATE comments SET like_count = MAX(0, like_count - 1) WHERE id = ?").bind(c.id),
      ]);
    } else {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO comment_likes (comment_id, user_id, created) VALUES (?, ?, ?)").bind(c.id, me.id, now()),
        env.DB.prepare("UPDATE comments SET like_count = COALESCE(like_count,0) + 1 WHERE id = ?").bind(c.id),
      ]);
      await notify(env, c.user_id, me.id, "comment_like", c.post_id, c.text);
    }
    return json({ liked: !ex });
  });

  add("POST", "/api/comments/:id/pin", async ({ env, me, params }) => {
    const c = await one(env, "SELECT c.*, p.user_id AS owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?", params.id);
    if (!c || c.owner !== me.id) fail(403, "Only the post owner can pin comments");
    await run(env, "UPDATE comments SET pinned = CASE WHEN pinned = 1 THEN 0 ELSE 1 END WHERE id = ?", c.id);
    return json({ ok: true });
  });

  add("DELETE", "/api/comments/:id", async ({ env, me, params }) => {
    const c = await one(env, "SELECT c.*, p.user_id AS owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?", params.id);
    if (!c) fail(404, "Comment not found");
    if (c.user_id !== me.id && c.owner !== me.id && !me.is_admin) fail(403, "Forbidden");
    const n = await one(env, "SELECT COUNT(*) AS c FROM comments WHERE id = ? OR parent_id = ?", c.id, c.id);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM comments WHERE id = ? OR parent_id = ?").bind(c.id, c.id),
      env.DB.prepare("UPDATE posts SET comment_count = MAX(0, comment_count - ?) WHERE id = ?").bind(n.c, c.post_id),
    ]);
    return json({ ok: true });
  });

  // ---------- Ranked surfaces ----------
  add("GET", "/api/feed", async ({ env, me, url }) => {
    const page = pageOf(url);
    const { rows, hasMore, signals } = await rankedFeed(env, me, "home", page, 10);
    const ads = await pickAds(env, me, signals, Math.ceil(rows.length / 6), "home");
    return json({ items: await hydratePosts(env, me, interleaveAds(rows, ads, page === 0 ? 3 : 2, 6)), has_more: hasMore, page });
  }, { auth: false });

  add("GET", "/api/reels", async ({ env, me, url }) => {
    const page = pageOf(url);
    const { rows, hasMore, signals } = await rankedFeed(env, me, "reels", page, 8);
    const ads = await pickAds(env, me, signals, rows.length >= 4 ? 1 : 0, "reels");
    const start = url.searchParams.get("start");
    let items = interleaveAds(rows, ads, 4, 8);
    if (start && page === 0) {
      const s = await one(env, "SELECT * FROM posts WHERE id = ? AND type IN ('reel','post')", start);
      if (s && (await canSee(env, me, s))) items = [s, ...items.filter((x) => x.id !== s.id)];
    }
    return json({ items: await hydratePosts(env, me, items, { comments: false }), has_more: hasMore, page });
  }, { auth: false });

  add("GET", "/api/explore", async ({ env, me, url }) => {
    const page = pageOf(url);
    const { rows, hasMore } = await rankedFeed(env, me, "explore", page, 24);
    return json({ items: await hydratePosts(env, me, rows, { comments: false }), has_more: hasMore, page });
  }, { auth: false });

  add("GET", "/api/tags/:tag", async ({ env, me, params }) => {
    const tag = params.tag.toLowerCase().replace(/^#/, "");
    const vis = visibilitySql(me);
    const rows = await all(
      env,
      `SELECT p.* FROM post_hashtags h JOIN posts p ON p.id = h.post_id JOIN users u ON u.id = p.user_id
       WHERE h.tag = ? AND p.type IN ('post','reel') AND ${vis.sql}
       ORDER BY (p.like_count + 2 * p.comment_count + 3 * COALESCE(p.save_count,0)) DESC, p.created DESC LIMIT 90`,
      tag, ...vis.args
    );
    const count = await one(env, "SELECT COUNT(*) AS c FROM post_hashtags WHERE tag = ?", tag);
    return json({ tag, count: count.c, items: await hydratePosts(env, me, rows, { comments: false }) });
  }, { auth: false });

  add("GET", "/api/places", async ({ env, me, url }) => {
    const name = String(url.searchParams.get("name") || "");
    const vis = visibilitySql(me);
    const rows = await all(
      env,
      `SELECT p.* FROM posts p JOIN users u ON u.id = p.user_id WHERE p.location = ? AND p.type IN ('post','reel') AND ${vis.sql} ORDER BY p.created DESC LIMIT 90`,
      name, ...vis.args
    );
    return json({ name, items: await hydratePosts(env, me, rows, { comments: false }) });
  }, { auth: false });

  // ---------- Profile grids ----------
  add("GET", "/api/users/:id/posts", async ({ env, me, params, url }) => {
    const u = await one(env, "SELECT id, is_private FROM users WHERE id = ?", params.id);
    if (!u) fail(404, "User not found");
    const tab = url.searchParams.get("tab") || "posts";
    const isMe = me && me.id === u.id;
    if (u.is_private && !isMe && !(me && (await one(env, "SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? AND status = 'accepted'", me.id, u.id))))
      return json({ items: [], locked: true });
    let rows;
    if (tab === "reels") {
      rows = await all(env, "SELECT * FROM posts WHERE (user_id = ? OR (collab_user_id = ? AND collab_status = 'accepted')) AND type = 'reel' AND COALESCE(archived,0) = 0 ORDER BY pinned DESC, created DESC LIMIT 200", u.id, u.id);
    } else if (tab === "tagged") {
      rows = await all(env, "SELECT p.* FROM post_tags t JOIN posts p ON p.id = t.post_id WHERE t.user_id = ? AND COALESCE(p.archived,0) = 0 ORDER BY p.created DESC LIMIT 200", u.id);
    } else if (tab === "saved") {
      if (!isMe) fail(403, "Only you can see what you've saved");
      const coll = url.searchParams.get("collection");
      rows = coll
        ? await all(env, "SELECT p.* FROM saves s JOIN posts p ON p.id = s.post_id WHERE s.user_id = ? AND s.collection_id = ? ORDER BY s.created DESC", me.id, coll)
        : await all(env, "SELECT p.* FROM saves s JOIN posts p ON p.id = s.post_id WHERE s.user_id = ? ORDER BY s.created DESC LIMIT 300", me.id);
    } else if (tab === "archive") {
      if (!isMe) fail(403, "Forbidden");
      rows = await all(env, "SELECT * FROM posts WHERE user_id = ? AND (archived = 1 OR (type = 'story' AND expires < ?)) ORDER BY created DESC LIMIT 300", me.id, now());
    } else if (tab === "stories") {
      if (!isMe) fail(403, "Forbidden");
      rows = await all(env, "SELECT * FROM posts WHERE user_id = ? AND type = 'story' ORDER BY created DESC LIMIT 300", me.id);
    } else {
      rows = await all(
        env,
        "SELECT * FROM posts WHERE (user_id = ? OR (collab_user_id = ? AND collab_status = 'accepted')) AND type IN ('post','reel') AND COALESCE(archived,0) = 0 ORDER BY pinned DESC, created DESC LIMIT 300",
        u.id, u.id
      );
    }
    return json({ items: await hydratePosts(env, me, rows, { comments: false }) });
  }, { auth: false });

  // ---------- Collections ----------
  add("GET", "/api/collections", async ({ env, me }) => {
    const rows = await all(
      env,
      `SELECT c.*, (SELECT COUNT(*) FROM saves s WHERE s.collection_id = c.id) AS n,
        (SELECT COALESCE(pm.thumb_key, pm.media_key) FROM saves s JOIN post_media pm ON pm.post_id = s.post_id AND pm.idx = 0 WHERE s.collection_id = c.id ORDER BY s.created DESC LIMIT 1) AS cover
       FROM collections c WHERE c.user_id = ? ORDER BY c.created DESC`,
      me.id
    );
    return json({ collections: rows.map((r) => ({ id: r.id, name: r.name, count: r.n, cover_url: mediaUrl(r.cover) })) });
  });
  add("POST", "/api/collections", async ({ env, me, body }) => {
    const name = String((await body()).name || "").trim().slice(0, 50);
    if (!name) fail(400, "Name required");
    const id = uid("col_");
    await run(env, "INSERT INTO collections (id, user_id, name, created) VALUES (?, ?, ?, ?)", id, me.id, name, now());
    return json({ id, name, count: 0 }, 201);
  });
  add("DELETE", "/api/collections/:id", async ({ env, me, params }) => {
    await run(env, "UPDATE saves SET collection_id = NULL WHERE collection_id = ? AND user_id = ?", params.id, me.id);
    await run(env, "DELETE FROM collections WHERE id = ? AND user_id = ?", params.id, me.id);
    return json({ ok: true });
  });

  // ---------- Stories ----------
  add("GET", "/api/stories", async ({ env, me }) => {
    const t = now();
    const vis = visibilitySql(me);
    const rows = await all(
      env,
      `SELECT p.* FROM posts p JOIN users u ON u.id = p.user_id
       WHERE p.type = 'story' AND COALESCE(p.expires, p.created + 86400000) > ? AND ${vis.sql}
         ${me ? "AND (COALESCE(p.close_friends,0) = 0 OR p.user_id = ? OR EXISTS (SELECT 1 FROM close_friends cf WHERE cf.user_id = p.user_id AND cf.friend_id = ?))" : "AND COALESCE(p.close_friends,0) = 0"}
         ${me ? "AND p.user_id NOT IN (SELECT muted_id FROM mutes WHERE user_id = ?)" : ""}
       ORDER BY p.created ASC LIMIT 400`,
      t, ...vis.args, ...(me ? [me.id, me.id, me.id] : [])
    );
    const items = await hydratePosts(env, me, rows, { comments: false });
    const viewed = me ? new Set((await allIn(env, "SELECT story_id FROM story_views WHERE story_id IN (?) AND viewer_id = ?", rows.map((r) => r.id), me.id)).map((r) => r.story_id)) : new Set();
    const sig = await userSignals(env, me);
    const groups = {};
    for (const s of items) {
      s.seen = viewed.has(s.id);
      const g = (groups[s.user.id] ||= { user: s.user, items: [], latest: 0 });
      g.items.push(s);
      g.latest = Math.max(g.latest, s.created);
    }
    // Order: me first, then unseen, then by relationship strength + recency
    const list = Object.values(groups).map((g) => ({
      ...g,
      all_seen: g.items.every((s) => s.seen),
      has_close_friends: g.items.some((s) => s.close_friends),
      is_me: !!me && g.user.id === me.id,
      _rank: (sig.following.has(g.user.id) ? 5 : 0) + Math.log1p(sig.affinity[g.user.id] || 0) + g.latest / 1e13,
    }));
    list.sort((a, b) => b.is_me - a.is_me || a.all_seen - b.all_seen || b._rank - a._rank);
    return json({ groups: list });
  }, { auth: false });

  add("POST", "/api/stories/:id/view", async ({ env, me, params }) => {
    const s = await one(env, "SELECT user_id FROM posts WHERE id = ? AND type = 'story'", params.id);
    if (!s) return json({ ok: false });
    if (s.user_id !== me.id) {
      await run(env, "INSERT OR IGNORE INTO story_views (story_id, viewer_id, created) VALUES (?, ?, ?)", params.id, me.id, now());
      await run(env, "UPDATE posts SET view_count = (SELECT COUNT(*) FROM story_views WHERE story_id = ?) WHERE id = ?", params.id, params.id);
    }
    return json({ ok: true });
  });

  add("GET", "/api/stories/:id/viewers", async ({ env, me, params }) => {
    const s = await one(env, "SELECT user_id FROM posts WHERE id = ?", params.id);
    if (!s || s.user_id !== me.id) fail(403, "Only you can see your viewers");
    const rows = await all(
      env,
      `SELECT u.*, v.reaction, v.created AS viewed, (SELECT 1 FROM likes l WHERE l.post_id = v.story_id AND l.user_id = u.id) AS liked
       FROM story_views v JOIN users u ON u.id = v.viewer_id WHERE v.story_id = ? ORDER BY v.created DESC`,
      params.id
    );
    return json({ viewers: rows.map((r) => ({ ...publicUser(r), reaction: r.reaction, liked: !!r.liked, viewed: r.viewed })) });
  });

  // Reply / react to a story → lands in DMs
  add("POST", "/api/stories/:id/reply", async ({ env, me, params, body }) => {
    const s = await one(env, "SELECT * FROM posts WHERE id = ? AND type = 'story'", params.id);
    if (!s) fail(404, "Story not found");
    if (s.user_id === me.id) fail(400, "That's your story");
    const b = await body();
    const text = String(b.text || b.emoji || "").slice(0, 1000);
    if (!text) fail(400, "Empty reply");
    if (b.emoji) await run(env, "INSERT INTO story_views (story_id, viewer_id, reaction, created) VALUES (?, ?, ?, ?) ON CONFLICT(story_id, viewer_id) DO UPDATE SET reaction = excluded.reaction", s.id, me.id, b.emoji, now());
    const conv = await ensureDm(env, me.id, s.user_id);
    await sendMessage(env, me, conv, { kind: "story_reply", ref_id: s.id, text });
    await learn(env, me.id, s, 2);
    return json({ ok: true, conversation_id: conv });
  });

  // ---------- Highlights ----------
  add("GET", "/api/users/:id/highlights", async ({ env, me, params }) => {
    const hs = await all(env, "SELECT * FROM highlights WHERE user_id = ? ORDER BY created DESC", params.id);
    const items = await allIn(
      env,
      "SELECT hi.highlight_id, p.* FROM highlight_items hi JOIN posts p ON p.id = hi.story_id WHERE hi.highlight_id IN (?) ORDER BY p.created ASC",
      hs.map((h) => h.id)
    );
    const hydrated = await hydratePosts(env, me, items, { comments: false });
    const hmap = {};
    items.forEach((row, i) => (hmap[row.highlight_id] ||= []).push(hydrated[i]));
    return json({
      highlights: hs
        .map((h) => {
          const its = hmap[h.id] || [];
          return { id: h.id, title: h.title, cover_url: mediaUrl(h.cover_key) || its[0]?.media[0]?.thumb_url || (its[0]?.media[0]?.type === "image" ? its[0].media[0].url : null), items: its };
        })
        .filter((h) => h.items.length),
    });
  }, { auth: false });

  add("POST", "/api/highlights", async ({ env, me, body }) => {
    const b = await body();
    const title = String(b.title || "Highlights").slice(0, 30);
    const ids = (b.story_ids || []).map(String).slice(0, 100);
    const own = await allIn(env, "SELECT id FROM posts WHERE id IN (?) AND user_id = ? AND type = 'story'", ids, me.id);
    if (!own.length) fail(400, "Choose at least one of your stories");
    let id = b.highlight_id;
    if (id) {
      if (!(await one(env, "SELECT 1 FROM highlights WHERE id = ? AND user_id = ?", id, me.id))) fail(403, "Forbidden");
      await run(env, "UPDATE highlights SET title = ? WHERE id = ?", title, id);
    } else {
      id = uid("h_");
      await run(env, "INSERT INTO highlights (id, user_id, title, created) VALUES (?, ?, ?, ?)", id, me.id, title, now());
    }
    await env.DB.batch(own.map((s) => env.DB.prepare("INSERT OR IGNORE INTO highlight_items (highlight_id, story_id, created) VALUES (?, ?, ?)").bind(id, s.id, now())));
    return json({ id, title }, 201);
  });

  add("DELETE", "/api/highlights/:id", async ({ env, me, params }) => {
    if (!(await one(env, "SELECT 1 FROM highlights WHERE id = ? AND user_id = ?", params.id, me.id))) fail(403, "Forbidden");
    await env.DB.batch([
      env.DB.prepare("DELETE FROM highlight_items WHERE highlight_id = ?").bind(params.id),
      env.DB.prepare("DELETE FROM highlights WHERE id = ?").bind(params.id),
    ]);
    return json({ ok: true });
  });

  // ---------- Insights (professional dashboard) ----------
  add("GET", "/api/posts/:id/insights", async ({ env, me, params }) => {
    const p = await getPost(env, params.id);
    if (p.user_id !== me.id && !me.is_admin) fail(403, "Forbidden");
    const [reach, followersFrom, ads] = await Promise.all([
      one(env, "SELECT COUNT(*) AS c, AVG(watch_ms) AS w FROM post_views WHERE post_id = ?", p.id),
      one(env, "SELECT COUNT(*) AS c FROM post_views v JOIN follows f ON f.follower_id = v.user_id AND f.following_id = ? WHERE v.post_id = ?", p.user_id, p.id),
      all(env, "SELECT id, status, impressions, reach, clicks, spend, budget FROM ads WHERE post_id = ?", p.id),
    ]);
    return json({
      likes: p.like_count, comments: p.comment_count, saves: p.save_count || 0, shares: p.share_count || 0, views: p.view_count || 0,
      accounts_reached: reach.c, avg_watch_ms: Math.round(reach.w || 0), from_followers: followersFrom.c, non_followers: Math.max(0, reach.c - followersFrom.c),
      ads,
    });
  });

  add("GET", "/api/me/insights", async ({ env, me }) => {
    const since = now() - 30 * 864e5;
    const [posts, reach, newF, top] = await Promise.all([
      one(env, "SELECT COUNT(*) AS n, SUM(like_count) AS l, SUM(comment_count) AS c, SUM(COALESCE(save_count,0)) AS s, SUM(COALESCE(share_count,0)) AS sh, SUM(COALESCE(view_count,0)) AS v FROM posts WHERE user_id = ?", me.id),
      one(env, "SELECT COUNT(DISTINCT v.user_id) AS c FROM post_views v JOIN posts p ON p.id = v.post_id WHERE p.user_id = ? AND v.created > ?", me.id, since),
      one(env, "SELECT COUNT(*) AS c FROM follows WHERE following_id = ? AND created > ?", me.id, since),
      all(env, "SELECT * FROM posts WHERE user_id = ? AND type IN ('post','reel') ORDER BY (like_count + 2*comment_count + 3*COALESCE(save_count,0) + 4*COALESCE(share_count,0)) DESC LIMIT 6", me.id),
    ]);
    return json({
      posts: posts.n, likes: posts.l || 0, comments: posts.c || 0, saves: posts.s || 0, shares: posts.sh || 0, views: posts.v || 0,
      accounts_reached_30d: reach.c, new_followers_30d: newF.c,
      top_posts: await hydratePosts(env, me, top, { comments: false }),
    });
  });

  // Interests the recommender has learned (transparency: "Why am I seeing this")
  add("GET", "/api/me/interests", async ({ env, me }) => {
    const rows = await all(env, "SELECT tag, score FROM user_interests WHERE user_id = ? ORDER BY score DESC LIMIT 30", me.id);
    return json({ interests: rows });
  });
  add("DELETE", "/api/me/interests/:tag", async ({ env, me, params }) => {
    await run(env, "DELETE FROM user_interests WHERE user_id = ? AND tag = ?", me.id, params.tag);
    return json({ ok: true });
  });
  add("POST", "/api/posts/:id/not-interested", async ({ env, me, params }) => {
    const p = await getPost(env, params.id);
    await learn(env, me.id, p, -4);
    await run(env, "INSERT INTO post_views (post_id, user_id, watch_ms, created) VALUES (?, ?, 0, ?) ON CONFLICT DO NOTHING", p.id, me.id, now());
    return json({ ok: true });
  });
}

export { deletePostFully, topicsFor };
