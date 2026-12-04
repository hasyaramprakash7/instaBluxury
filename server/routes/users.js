import { deleteStreamVideos } from "../stream.js";
import {
  json, fail, uid, now, one, all, run, allIn, mediaUrl, publicUser, hashPassword, verifyPassword,
  emitEvent, notify, learn,
} from "../util.js";

const ALLOWED_IMG = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

export async function counts(env, me) {
  const [n, m, r] = await Promise.all([
    one(env, "SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read = 0", me.id),
    one(
      env,
      `SELECT COUNT(DISTINCT m.conversation_id) AS c FROM messages m
       JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
       WHERE m.sender_id != ? AND m.created > cm.last_read AND COALESCE(m.unsent,0) = 0`,
      me.id,
      me.id
    ),
    one(env, "SELECT COUNT(*) AS c FROM follows WHERE following_id = ? AND status = 'pending'", me.id),
  ]);
  return { unread_notifications: n?.c || 0, unread_messages: m?.c || 0, pending_requests: r?.c || 0 };
}

export function selfUser(u) {
  return {
    ...publicUser(u),
    email: u.email,
    phone: u.phone || "",
    bio: u.bio || "",
    website: u.website || "",
    category: u.category || "",
    interests: u.interests || "",
    is_admin: !!u.is_admin,
  };
}

async function newSession(env, userId) {
  const token = uid("tok_") + uid("") + uid("");
  await run(env, "INSERT INTO sessions (token, user_id, created) VALUES (?, ?, ?)", token, userId, now());
  return token;
}

const normPhone = (p) => String(p || "").replace(/[^\d]/g, "").slice(-12);

async function relationship(env, me, targetId) {
  if (!me || me.id === targetId) return {};
  const [f, fb, b, bb, cf, mu] = await Promise.all([
    one(env, "SELECT status FROM follows WHERE follower_id = ? AND following_id = ?", me.id, targetId),
    one(env, "SELECT status FROM follows WHERE follower_id = ? AND following_id = ?", targetId, me.id),
    one(env, "SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?", me.id, targetId),
    one(env, "SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?", targetId, me.id),
    one(env, "SELECT 1 FROM close_friends WHERE user_id = ? AND friend_id = ?", me.id, targetId),
    one(env, "SELECT 1 FROM mutes WHERE user_id = ? AND muted_id = ?", me.id, targetId),
  ]);
  return {
    following: f?.status === "accepted" || (f && !f.status),
    requested: f?.status === "pending",
    follows_you: fb?.status === "accepted" || (fb && !fb.status),
    blocked: !!b,
    blocked_you: !!bb,
    close_friend: !!cf,
    muted: !!mu,
  };
}

export function register(add) {
  // ---------- Auth ----------
  add("POST", "/api/auth/register", async ({ env, body }) => {
    const b = await body();
    const username = String(b.username || "").trim().toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 30);
    const fullName = String(b.full_name || "").trim().slice(0, 80);
    const contact = String(b.contact || b.email || "").trim().toLowerCase().slice(0, 120);
    const password = String(b.password || "");
    const isEmail = /^\S+@\S+\.\S+$/.test(contact);
    const phone = isEmail ? null : normPhone(contact);
    if (username.length < 3) fail(400, "Username must be at least 3 characters");
    if (!fullName) fail(400, "Full name is required");
    if (!isEmail && (!phone || phone.length < 10)) fail(400, "Enter a valid email or mobile number");
    if (password.length < 6) fail(400, "Password must be at least 6 characters");
    const email = isEmail ? contact : `${phone}@phone.bluxury`;
    const exists = await one(env, "SELECT 1 FROM users WHERE username = ? OR email = ? OR (phone IS NOT NULL AND phone = ?)", username, email, phone || "-");
    if (exists) fail(409, "Username, email or phone already taken");
    const id = uid("u_");
    const interests = String(b.interests || "").toLowerCase().slice(0, 300);
    await run(
      env,
      "INSERT INTO users (id, username, full_name, email, phone, password_hash, bio, verified, interests, created, last_active) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
      id, username, fullName, email, phone, await hashPassword(password), "", interests, now(), now()
    );
    const token = await newSession(env, id);
    await emitEvent(env, "sync", { reason: "user_joined" });
    const u = await one(env, "SELECT * FROM users WHERE id = ?", id);
    return json({ token, user: { ...selfUser(u), unread_notifications: 0, unread_messages: 0, pending_requests: 0 } }, 201);
  }, { auth: false });

  add("POST", "/api/auth/login", async ({ env, body }) => {
    const b = await body();
    const login = String(b.login || "").trim().toLowerCase();
    const password = String(b.password || "");
    const phone = normPhone(login);
    const u = await one(
      env,
      "SELECT * FROM users WHERE username = ? OR email = ? OR (phone IS NOT NULL AND phone = ?)",
      login, login, phone.length >= 10 ? phone : "-"
    );
    if (!u || !(await verifyPassword(password, u.password_hash))) fail(401, "Incorrect username, phone, email or password");
    if (u.banned) fail(403, "This account has been suspended by BLuxury admin");
    if (!String(u.password_hash).startsWith("pbkdf2$")) {
      await run(env, "UPDATE users SET password_hash = ? WHERE id = ?", await hashPassword(password), u.id);
    }
    const token = await newSession(env, u.id);
    return json({ token, user: { ...selfUser(u), ...(await counts(env, u)) } });
  }, { auth: false });

  add("GET", "/api/auth/me", async ({ env, me }) => json({ ...selfUser(me), ...(await counts(env, me)) }));

  add("POST", "/api/auth/logout", async ({ env, token }) => {
    await run(env, "DELETE FROM sessions WHERE token = ?", token);
    return json({ ok: true });
  });

  add("POST", "/api/auth/password", async ({ env, me, body, token }) => {
    const b = await body();
    const u = await one(env, "SELECT password_hash FROM users WHERE id = ?", me.id);
    if (!(await verifyPassword(String(b.current || ""), u.password_hash))) fail(400, "Current password is incorrect");
    if (String(b.next || "").length < 6) fail(400, "New password must be at least 6 characters");
    await run(env, "UPDATE users SET password_hash = ? WHERE id = ?", await hashPassword(String(b.next)), me.id);
    await run(env, "DELETE FROM sessions WHERE user_id = ? AND token != ?", me.id, token);
    return json({ ok: true });
  });

  // ---------- Profile edit ----------
  add("POST", "/api/profile", async ({ env, me, req }) => {
    const form = await req.formData();
    const get = (k, d) => (form.has(k) ? String(form.get(k)) : d);
    const fullName = get("full_name", me.full_name).trim().slice(0, 80) || me.full_name;
    let username = get("username", me.username).trim().toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 30);
    if (username.length < 3) username = me.username;
    if (username !== me.username && (await one(env, "SELECT 1 FROM users WHERE username = ?", username))) fail(409, "Username is taken");
    const bio = get("bio", me.bio || "").slice(0, 300);
    let website = get("website", me.website || "").trim().slice(0, 200);
    if (website && !/^https?:\/\//i.test(website)) website = "https://" + website;
    const category = get("category", me.category || "").slice(0, 40);
    const interests = get("interests", me.interests || "").toLowerCase().slice(0, 300);
    const isPrivate = form.has("is_private") ? (get("is_private") === "1" ? 1 : 0) : me.is_private || 0;
    let avatarKey = me.avatar_key;
    const file = form.get("avatar");
    if (file && typeof file !== "string" && ALLOWED_IMG[file.type]) {
      const key = `avatars/${me.id}_${Date.now()}.${ALLOWED_IMG[file.type]}`;
      await env.BUCKET.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type, cacheControl: "public, max-age=31536000, immutable" } });
      if (avatarKey) await env.BUCKET.delete(avatarKey).catch(() => {});
      avatarKey = key;
    } else if (get("remove_avatar") === "1") {
      if (avatarKey) await env.BUCKET.delete(avatarKey).catch(() => {});
      avatarKey = null;
    }
    await run(
      env,
      "UPDATE users SET full_name = ?, username = ?, bio = ?, website = ?, category = ?, interests = ?, is_private = ?, avatar_key = ? WHERE id = ?",
      fullName, username, bio, website, category, interests, isPrivate, avatarKey, me.id
    );
    // Going public auto-accepts pending follow requests
    if (!isPrivate) await run(env, "UPDATE follows SET status = 'accepted' WHERE following_id = ? AND status = 'pending'", me.id);
    const u = await one(env, "SELECT * FROM users WHERE id = ?", me.id);
    await emitEvent(env, "sync", { reason: "profile_updated", user_id: me.id });
    return json({ ...selfUser(u), ...(await counts(env, u)) });
  });

  // ---------- Users ----------
  add("GET", "/api/users/:id", async ({ env, me, params }) => {
    const u = await one(env, "SELECT * FROM users WHERE id = ? OR username = ?", params.id, params.id.toLowerCase());
    if (!u || u.banned) fail(404, "Sorry, this page isn't available.");
    const rel = await relationship(env, me, u.id);
    if (rel.blocked_you) fail(404, "Sorry, this page isn't available.");
    const [followers, following, posts, mutual] = await Promise.all([
      one(env, "SELECT COUNT(*) AS c FROM follows WHERE following_id = ? AND COALESCE(status,'accepted') = 'accepted'", u.id),
      one(env, "SELECT COUNT(*) AS c FROM follows WHERE follower_id = ? AND COALESCE(status,'accepted') = 'accepted'", u.id),
      one(env, "SELECT COUNT(*) AS c FROM posts WHERE (user_id = ? OR (collab_user_id = ? AND collab_status = 'accepted')) AND type IN ('post','reel') AND COALESCE(archived,0) = 0", u.id, u.id),
      me && me.id !== u.id
        ? all(
            env,
            `SELECT u.username FROM follows a JOIN follows b ON b.follower_id = a.following_id JOIN users u ON u.id = a.following_id
             WHERE a.follower_id = ? AND b.following_id = ? LIMIT 3`,
            me.id, u.id
          )
        : [],
    ]);
    const isMe = me && me.id === u.id;
    if (me && !isMe) await learn(env, me.id, { user_id: u.id, hashtags: "" }, 0.3);
    return json({
      ...publicUser(u),
      bio: u.bio || "",
      website: u.website || "",
      category: u.category || "",
      followers_count: followers.c,
      following_count: following.c,
      posts_count: posts.c,
      is_me: !!isMe,
      locked: !!u.is_private && !isMe && !rel.following,
      mutual: mutual.map((m) => m.username),
      ...rel,
    });
  }, { auth: false });

  add("POST", "/api/users/:id/follow", async ({ env, me, params }) => {
    const target = await one(env, "SELECT id, is_private FROM users WHERE id = ?", params.id);
    if (!target || target.id === me.id) fail(400, "Cannot follow this account");
    if (await one(env, "SELECT 1 FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)", me.id, target.id, target.id, me.id))
      fail(403, "You can't follow this account");
    const existing = await one(env, "SELECT status FROM follows WHERE follower_id = ? AND following_id = ?", me.id, target.id);
    if (existing) {
      await run(env, "DELETE FROM follows WHERE follower_id = ? AND following_id = ?", me.id, target.id);
      await emitEvent(env, "sync", { reason: "follow" }, target.id);
      return json({ following: false, requested: false });
    }
    const status = target.is_private ? "pending" : "accepted";
    await run(env, "INSERT INTO follows (follower_id, following_id, created, status) VALUES (?, ?, ?, ?)", me.id, target.id, now(), status);
    await notify(env, target.id, me.id, status === "pending" ? "follow_request" : "follow");
    if (status === "accepted") await learn(env, me.id, { user_id: target.id, hashtags: "" }, 3);
    return json({ following: status === "accepted", requested: status === "pending" });
  });

  add("GET", "/api/follow-requests", async ({ env, me }) => {
    const rows = await all(
      env,
      "SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.following_id = ? AND f.status = 'pending' ORDER BY f.created DESC",
      me.id
    );
    return json({ users: rows.map(publicUser) });
  });

  add("POST", "/api/follow-requests/:id/:action", async ({ env, me, params }) => {
    if (params.action === "accept") {
      await run(env, "UPDATE follows SET status = 'accepted' WHERE follower_id = ? AND following_id = ?", params.id, me.id);
      await notify(env, params.id, me.id, "follow_accept");
    } else {
      await run(env, "DELETE FROM follows WHERE follower_id = ? AND following_id = ? AND status = 'pending'", params.id, me.id);
    }
    return json({ ok: true });
  });

  add("DELETE", "/api/followers/:id", async ({ env, me, params }) => {
    await run(env, "DELETE FROM follows WHERE follower_id = ? AND following_id = ?", params.id, me.id);
    return json({ ok: true });
  });

  const listFollows = (dir) => async ({ env, me, params }) => {
    const u = await one(env, "SELECT id, is_private FROM users WHERE id = ?", params.id);
    if (!u) fail(404, "User not found");
    if (u.is_private && (!me || me.id !== u.id)) {
      const ok = me && (await one(env, "SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? AND status = 'accepted'", me.id, u.id));
      if (!ok) fail(403, "This account is private");
    }
    const rows =
      dir === "followers"
        ? await all(env, "SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.following_id = ? AND COALESCE(f.status,'accepted') = 'accepted' ORDER BY f.created DESC LIMIT 500", u.id)
        : await all(env, "SELECT u.* FROM follows f JOIN users u ON u.id = f.following_id WHERE f.follower_id = ? AND COALESCE(f.status,'accepted') = 'accepted' ORDER BY f.created DESC LIMIT 500", u.id);
    const mine = me ? new Set((await all(env, "SELECT following_id FROM follows WHERE follower_id = ?", me.id)).map((r) => r.following_id)) : new Set();
    return json({ users: rows.map((r) => ({ ...publicUser(r), following: mine.has(r.id) })) });
  };
  add("GET", "/api/users/:id/followers", listFollows("followers"), { auth: false });
  add("GET", "/api/users/:id/following", listFollows("following"), { auth: false });

  const toggleRel = (table, col, onAdd) => async ({ env, me, params }) => {
    if (params.id === me.id) fail(400, "Not allowed");
    const exists = await one(env, `SELECT 1 FROM ${table} WHERE user_id = ? AND ${col} = ?`, me.id, params.id);
    if (exists) {
      await run(env, `DELETE FROM ${table} WHERE user_id = ? AND ${col} = ?`, me.id, params.id);
      return json({ on: false });
    }
    await run(env, `INSERT INTO ${table} (user_id, ${col}, created) VALUES (?, ?, ?)`, me.id, params.id, now());
    if (onAdd) await onAdd(env, me, params.id);
    return json({ on: true });
  };
  add("POST", "/api/users/:id/block", toggleRel("blocks", "blocked_id", async (env, me, id) => {
    await run(env, "DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)", me.id, id, id, me.id);
  }));
  add("POST", "/api/users/:id/mute", toggleRel("mutes", "muted_id"));
  add("POST", "/api/users/:id/close-friend", toggleRel("close_friends", "friend_id"));

  add("GET", "/api/me/blocked", async ({ env, me }) => {
    const rows = await all(env, "SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ?", me.id);
    return json({ users: rows.map(publicUser) });
  });
  add("GET", "/api/me/close-friends", async ({ env, me }) => {
    const rows = await all(env, "SELECT u.* FROM close_friends c JOIN users u ON u.id = c.friend_id WHERE c.user_id = ?", me.id);
    return json({ users: rows.map(publicUser) });
  });

  // People you may know: friends-of-friends + shared interests + popularity
  add("GET", "/api/suggestions", async ({ env, me }) => {
    const rows = me
      ? await all(
          env,
          `SELECT u.*,
             (SELECT COUNT(*) FROM follows a JOIN follows b ON b.follower_id = a.following_id WHERE a.follower_id = ? AND b.following_id = u.id) AS mutual,
             (SELECT COUNT(*) FROM follows WHERE following_id = u.id) AS fc,
             (SELECT 1 FROM follows WHERE follower_id = u.id AND following_id = ?) AS follows_you
           FROM users u
           WHERE u.id != ? AND COALESCE(u.banned,0) = 0
             AND u.id NOT IN (SELECT following_id FROM follows WHERE follower_id = ?)
             AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?)
           ORDER BY follows_you DESC, mutual DESC, fc DESC LIMIT 30`,
          me.id, me.id, me.id, me.id, me.id
        )
      : await all(env, "SELECT u.*, (SELECT COUNT(*) FROM follows WHERE following_id = u.id) AS fc FROM users u WHERE COALESCE(u.banned,0) = 0 ORDER BY fc DESC LIMIT 30");
    return json({
      users: rows.map((r) => ({
        ...publicUser(r),
        reason: r.follows_you ? "Follows you" : r.mutual ? `${r.mutual} mutual follower${r.mutual > 1 ? "s" : ""}` : r.fc > 2 ? "Popular" : "Suggested for you",
      })),
    });
  }, { auth: false });

  // ---------- Search ----------
  add("GET", "/api/search", async ({ env, me, url }) => {
    const q = String(url.searchParams.get("q") || "").trim().toLowerCase().replace(/^[#@]/, "");
    if (!q) return json({ users: [], tags: [], places: [], sounds: [] });
    const like = `%${q}%`;
    const [users, tags, places, sounds] = await Promise.all([
      all(
        env,
        `SELECT u.*, (SELECT COUNT(*) FROM follows WHERE following_id = u.id) AS fc FROM users u
         WHERE (u.username LIKE ? OR u.full_name LIKE ?) AND COALESCE(u.banned,0) = 0
         ${me ? "AND u.id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?)" : ""}
         ORDER BY (u.username = ?) DESC, u.verified DESC, fc DESC LIMIT 25`,
        ...(me ? [like, like, me.id, q] : [like, like, q])
      ),
      all(env, "SELECT tag, COUNT(*) AS c FROM post_hashtags WHERE tag LIKE ? GROUP BY tag ORDER BY c DESC LIMIT 10", `${q}%`),
      all(env, "SELECT location AS name, COUNT(*) AS c FROM posts WHERE location LIKE ? AND location != '' GROUP BY location ORDER BY c DESC LIMIT 8", like),
      all(env, "SELECT s.id, s.title, s.use_count, s.cover_key, u.username, u.avatar_key FROM sounds s JOIN users u ON u.id = s.user_id WHERE (LOWER(s.title) LIKE ? OR u.username LIKE ?) AND COALESCE(u.banned,0) = 0 ORDER BY s.use_count DESC LIMIT 6", like, like).catch(() => []),
    ]);
    return json({
      users: users.map((u) => ({ ...publicUser(u), followers: u.fc })),
      tags,
      places,
      sounds: sounds.map((s) => ({ id: s.id, title: s.title, username: s.username, use_count: s.use_count, cover_url: mediaUrl(s.cover_key) || mediaUrl(s.avatar_key) })),
    });
  }, { auth: false });

  // ---------- Notifications ----------
  add("GET", "/api/notifications", async ({ env, me }) => {
    const rows = await all(
      env,
      `SELECT n.*, u.username, u.full_name, u.avatar_key, u.verified,
         (SELECT COALESCE(pm.thumb_key, pm.media_key) FROM post_media pm WHERE pm.post_id = n.post_id ORDER BY idx LIMIT 1) AS thumb,
         (SELECT media_type FROM post_media pm WHERE pm.post_id = n.post_id ORDER BY idx LIMIT 1) AS thumb_type,
         (SELECT status FROM follows WHERE follower_id = ? AND following_id = n.actor_id) AS my_follow
       FROM notifications n LEFT JOIN users u ON u.id = n.actor_id
       WHERE n.user_id = ? ORDER BY n.created DESC LIMIT 100`,
      me.id, me.id
    );
    const reqs = await one(env, "SELECT COUNT(*) AS c FROM follows WHERE following_id = ? AND status = 'pending'", me.id);
    return json({
      pending_requests: reqs.c,
      items: rows.map((n) => ({
        id: n.id,
        type: n.type,
        text: n.text,
        read: !!n.read,
        created: n.created,
        post_id: n.post_id,
        thumb_url: mediaUrl(n.thumb),
        thumb_type: n.thumb_type,
        actor: n.actor_id ? { id: n.actor_id, username: n.username, avatar_url: mediaUrl(n.avatar_key), verified: !!n.verified } : null,
        following: n.my_follow === "accepted",
        requested: n.my_follow === "pending",
      })),
    });
  });

  add("POST", "/api/notifications/read", async ({ env, me }) => {
    await run(env, "UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0", me.id);
    return json({ ok: true });
  });

  // ---------- Reports ----------
  add("POST", "/api/reports", async ({ env, me, body }) => {
    const b = await body();
    const type = ["post", "user", "comment", "message"].includes(b.target_type) ? b.target_type : "post";
    await run(
      env,
      "INSERT INTO reports (id, reporter_id, target_type, target_id, reason, status, created) VALUES (?, ?, ?, ?, ?, 'open', ?)",
      uid("r_"), me.id, type, String(b.target_id || ""), String(b.reason || "Other").slice(0, 200), now()
    );
    return json({ ok: true });
  });

  // ---------- Delete account ----------
  add("DELETE", "/api/account", async ({ env, me }) => {
    const media = await all(env, "SELECT pm.media_key, pm.thumb_key, pm.stream_uid FROM post_media pm JOIN posts p ON p.id = pm.post_id WHERE p.user_id = ?", me.id);
    await deleteStreamVideos(env, media.map((m) => m.stream_uid));
    const keys = media.flatMap((m) => [m.media_key, m.thumb_key]).filter((k) => k && !/^https?:/.test(k));
    if (me.avatar_key) keys.push(me.avatar_key);
    for (const s of await all(env, "SELECT audio_key FROM sounds WHERE user_id = ?", me.id).catch(() => [])) if (s.audio_key && !/^https?:/.test(s.audio_key)) keys.push(s.audio_key);
    await Promise.all(keys.map((k) => env.BUCKET.delete(k).catch(() => {})));
    const id = me.id;
    const q = (sql) => env.DB.prepare(sql).bind(id);
    const qq = (sql) => env.DB.prepare(sql).bind(id, id);
    await env.DB.batch([
      q("DELETE FROM post_media WHERE post_id IN (SELECT id FROM posts WHERE user_id = ?)"),
      q("DELETE FROM likes WHERE post_id IN (SELECT id FROM posts WHERE user_id = ?)"),
      q("DELETE FROM comments WHERE post_id IN (SELECT id FROM posts WHERE user_id = ?)"),
      q("DELETE FROM ads WHERE user_id = ?"),
      q("DELETE FROM posts WHERE user_id = ?"),
      q("DELETE FROM likes WHERE user_id = ?"),
      q("DELETE FROM saves WHERE user_id = ?"),
      q("DELETE FROM comments WHERE user_id = ?"),
      qq("DELETE FROM follows WHERE follower_id = ? OR following_id = ?"),
      qq("DELETE FROM blocks WHERE user_id = ? OR blocked_id = ?"),
      q("DELETE FROM conversation_members WHERE user_id = ?"),
      q("DELETE FROM messages WHERE sender_id = ?"),
      qq("DELETE FROM notifications WHERE user_id = ? OR actor_id = ?"),
      q("DELETE FROM highlight_items WHERE highlight_id IN (SELECT id FROM highlights WHERE user_id = ?)"),
      q("DELETE FROM highlights WHERE user_id = ?"),
      q("DELETE FROM saved_sounds WHERE user_id = ?"),
      q("DELETE FROM saved_sounds WHERE sound_id IN (SELECT id FROM sounds WHERE user_id = ?)"),
      q("UPDATE posts SET sound_id = NULL WHERE sound_id IN (SELECT id FROM sounds WHERE user_id = ?)"),
      q("DELETE FROM sounds WHERE user_id = ?"),
      q("DELETE FROM collections WHERE user_id = ?"),
      qq("DELETE FROM close_friends WHERE user_id = ? OR friend_id = ?"),
      qq("DELETE FROM mutes WHERE user_id = ? OR muted_id = ?"),
      q("DELETE FROM user_interests WHERE user_id = ?"),
      qq("DELETE FROM affinity WHERE user_id = ? OR author_id = ?"),
      q("DELETE FROM post_views WHERE user_id = ?"),
      q("DELETE FROM story_views WHERE viewer_id = ?"),
      q("DELETE FROM comment_likes WHERE user_id = ?"),
      q("DELETE FROM message_reactions WHERE user_id = ?"),
      q("DELETE FROM post_tags WHERE user_id = ?"),
      q("DELETE FROM conversations WHERE id NOT IN (SELECT conversation_id FROM conversation_members WHERE user_id != ?)"),
      q("DELETE FROM sessions WHERE user_id = ?"),
      q("DELETE FROM users WHERE id = ?"),
    ]);
    await emitEvent(env, "sync", { reason: "user_deleted" });
    return json({ ok: true });
  });
}

export { relationship };
