import { json, fail, uid, now, one, all, run, allIn, mediaUrl, publicUser, emitEvent } from "../util.js";

export const dmId = (a, b) => (a < b ? `dm:${a}:${b}` : `dm:${b}:${a}`);

export async function ensureDm(env, meId, otherId) {
  const id = dmId(meId, otherId);
  const t = now();
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO conversations (id, is_group, created, last_message_at) VALUES (?, 0, ?, 0)").bind(id, t),
    env.DB.prepare("INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, joined, last_read) VALUES (?, ?, ?, ?)").bind(id, meId, t, t),
    env.DB.prepare("INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, joined, last_read) VALUES (?, ?, ?, 0)").bind(id, otherId, t),
  ]);
  return id;
}

async function assertMember(env, convId, userId) {
  const m = await one(env, "SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?", convId, userId);
  if (!m) fail(403, "You're not in this chat");
  return m;
}

export async function sendMessage(env, me, convId, { text = "", kind = "text", ref_id = null, media_key = null, reply_to = null }) {
  await assertMember(env, convId, me.id);
  const conv = await one(env, "SELECT * FROM conversations WHERE id = ?", convId);
  if (!conv.is_group) {
    const other = convId.split(":").slice(1).find((x) => x !== me.id) || me.id;
    if (await one(env, "SELECT 1 FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)", me.id, other, other, me.id))
      fail(403, "You can't message this account");
  }
  const id = uid("m_");
  const created = now();
  const msg = {
    id, conversation_id: convId, sender_id: me.id, receiver_id: convId, text: String(text).slice(0, 2000), kind, ref_id, media_key, reply_to, created,
  };
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO messages (id, sender_id, receiver_id, text, seen, created, conversation_id, kind, ref_id, media_key, reply_to) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)"
    ).bind(id, me.id, convId, msg.text, created, convId, kind, ref_id, media_key, reply_to),
    env.DB.prepare("UPDATE conversations SET last_message_at = ? WHERE id = ?").bind(created, convId),
    env.DB.prepare("UPDATE conversation_members SET last_read = ? WHERE conversation_id = ? AND user_id = ?").bind(created, convId, me.id),
  ]);
  const members = await all(env, "SELECT user_id FROM conversation_members WHERE conversation_id = ?", convId);
  for (const m of members) await emitEvent(env, "message", { conversation_id: convId, id, sender_id: me.id }, m.user_id);
  return msg;
}

async function hydrateConversations(env, me, convs) {
  if (!convs.length) return [];
  const ids = convs.map((c) => c.id);
  const [members, lasts, unread] = await Promise.all([
    allIn(
      env,
      "SELECT cm.conversation_id, cm.role, u.id, u.username, u.full_name, u.avatar_key, u.verified, u.last_active FROM conversation_members cm JOIN users u ON u.id = cm.user_id WHERE cm.conversation_id IN (?)",
      ids
    ),
    allIn(
      env,
      `SELECT m.conversation_id, m.text, m.kind, m.sender_id, m.created, m.unsent FROM messages m
       WHERE m.conversation_id IN (?) AND m.created = (SELECT MAX(created) FROM messages x WHERE x.conversation_id = m.conversation_id)`,
      ids
    ),
    allIn(
      env,
      `SELECT m.conversation_id, COUNT(*) AS c FROM messages m JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
       WHERE m.conversation_id IN (?) AND cm.user_id = ? AND m.sender_id != ? AND m.created > cm.last_read AND COALESCE(m.unsent,0) = 0
       GROUP BY m.conversation_id`,
      ids,
      me.id,
      me.id
    ),
  ]);
  const memMap = {};
  for (const m of members) (memMap[m.conversation_id] ||= []).push(m);
  const lastMap = Object.fromEntries(lasts.map((l) => [l.conversation_id, l]));
  const unreadMap = Object.fromEntries(unread.map((u) => [u.conversation_id, u.c]));
  return convs.map((c) => {
    const mem = memMap[c.id] || [];
    const others = mem.filter((m) => m.id !== me.id);
    const last = lastMap[c.id];
    return {
      id: c.id,
      is_group: !!c.is_group,
      name: c.is_group ? c.name || others.map((o) => o.username).slice(0, 3).join(", ") : others[0]?.username || me.username,
      avatar_url: mediaUrl(c.avatar_key),
      members: mem.map((m) => ({ ...publicUser(m), role: m.role, active_recently: now() - (m.last_active || 0) < 5 * 60000 })),
      others: others.map(publicUser),
      my_role: mem.find((m) => m.id === me.id)?.role || "member",
      muted: !!c.muted,
      last_message: last
        ? {
            text: last.unsent ? "Unsent a message" : last.kind === "post" ? "Shared a post" : last.kind === "story_reply" ? "Replied to a story" : last.kind === "image" ? "Sent a photo" : last.text,
            mine: last.sender_id === me.id,
            created: last.created,
          }
        : null,
      unread: unreadMap[c.id] || 0,
      last_message_at: c.last_message_at,
    };
  });
}

export function register(add) {
  add("GET", "/api/conversations", async ({ env, me }) => {
    const convs = await all(
      env,
      `SELECT c.*, cm.muted FROM conversation_members cm JOIN conversations c ON c.id = cm.conversation_id
       WHERE cm.user_id = ? ORDER BY c.last_message_at DESC LIMIT 100`,
      me.id
    );
    return json({ conversations: await hydrateConversations(env, me, convs) });
  });

  // Create (or reuse) a DM / create a group
  add("POST", "/api/conversations", async ({ env, me, body }) => {
    const b = await body();
    const ids = [...new Set((b.user_ids || []).map(String))].filter((x) => x !== me.id).slice(0, 50);
    if (!ids.length) fail(400, "Pick at least one person");
    const exist = await allIn(env, "SELECT id FROM users WHERE id IN (?)", ids);
    if (exist.length !== ids.length) fail(400, "Unknown user");
    let id;
    if (ids.length === 1 && !b.group) {
      id = await ensureDm(env, me.id, ids[0]);
    } else {
      id = uid("g_");
      const t = now();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO conversations (id, is_group, name, created_by, created, last_message_at) VALUES (?, 1, ?, ?, ?, ?)").bind(
          id, String(b.name || "").slice(0, 60), me.id, t, t
        ),
        env.DB.prepare("INSERT INTO conversation_members (conversation_id, user_id, role, joined, last_read) VALUES (?, ?, 'admin', ?, ?)").bind(id, me.id, t, t),
        ...ids.map((u) => env.DB.prepare("INSERT INTO conversation_members (conversation_id, user_id, role, joined, last_read) VALUES (?, ?, 'member', ?, 0)").bind(id, u, t)),
      ]);
      await sendMessage(env, me, id, { kind: "system", text: `${me.username} created the group` });
    }
    const conv = await one(env, "SELECT * FROM conversations WHERE id = ?", id);
    return json({ conversation: (await hydrateConversations(env, me, [conv]))[0] });
  });

  add("GET", "/api/conversations/:id", async ({ env, me, params }) => {
    await assertMember(env, params.id, me.id);
    const conv = await one(env, "SELECT * FROM conversations WHERE id = ?", params.id);
    const rows = await all(
      env,
      "SELECT * FROM (SELECT * FROM messages WHERE conversation_id = ? ORDER BY created DESC LIMIT 150) ORDER BY created ASC",
      params.id
    );
    const ids = rows.map((r) => r.id);
    const refIds = rows.filter((r) => r.ref_id && r.kind !== "call").map((r) => r.ref_id);
    const [reactions, refs, members] = await Promise.all([
      allIn(env, "SELECT message_id, user_id, emoji FROM message_reactions WHERE message_id IN (?)", ids),
      allIn(
        env,
        `SELECT p.id, p.type, p.caption, p.media_key, p.media_type, p.thumb_key, p.expires, u.username, u.avatar_key, u.verified, u.is_private, p.user_id,
          (SELECT COALESCE(pm.thumb_key, pm.media_key) FROM post_media pm WHERE pm.post_id = p.id AND pm.idx = 0) AS cover,
          (SELECT pm.media_type FROM post_media pm WHERE pm.post_id = p.id AND pm.idx = 0) AS cover_type,
          (SELECT pm.thumb_key FROM post_media pm WHERE pm.post_id = p.id AND pm.idx = 0) AS cover_thumb
         FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id IN (?)`,
        refIds
      ),
      all(env, "SELECT user_id, last_read FROM conversation_members WHERE conversation_id = ?", params.id),
    ]);
    const reactMap = {};
    for (const r of reactions) (reactMap[r.message_id] ||= []).push({ user_id: r.user_id, emoji: r.emoji });
    const refMap = Object.fromEntries(
      refs.map((p) => [
        p.id,
        {
          id: p.id,
          type: p.type,
          caption: p.caption,
          username: p.username,
          avatar_url: mediaUrl(p.avatar_key),
          verified: !!p.verified,
          media_url: mediaUrl(p.cover || p.media_key),
          media_type: p.cover_thumb ? "image" : p.cover_type || p.media_type,
          expired: p.type === "story" && p.expires && p.expires < now(),
        },
      ])
    );
    const t = now();
    await run(env, "UPDATE conversation_members SET last_read = ? WHERE conversation_id = ? AND user_id = ?", t, params.id, me.id);
    await run(env, "UPDATE messages SET seen = 1 WHERE conversation_id = ? AND sender_id != ? AND seen = 0", params.id, me.id);
    const othersRead = Math.max(0, ...members.filter((m) => m.user_id !== me.id).map((m) => m.last_read || 0));
    const [hydrated] = await hydrateConversations(env, me, [conv]);
    return json({
      conversation: hydrated,
      seen_until: othersRead,
      messages: rows.map((m) => ({
        id: m.id,
        sender_id: m.sender_id,
        text: m.unsent ? "" : m.text,
        kind: m.kind || "text",
        unsent: !!m.unsent,
        created: m.created,
        media_url: mediaUrl(m.media_key),
        reply_to: m.reply_to,
        ref: m.kind === "call" ? null : m.ref_id ? refMap[m.ref_id] || { missing: true } : null,
        call: m.kind === "call" ? m.ref_id : undefined,
        reactions: reactMap[m.id] || [],
      })),
    });
  });

  add("POST", "/api/conversations/:id/messages", async ({ env, me, params, req }) => {
    let b;
    let mediaKey = null;
    if ((req.headers.get("Content-Type") || "").includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      b = { text: String(form.get("text") || ""), kind: "image" };
      if (file && typeof file !== "string" && /^image\/|^video\//.test(file.type)) {
        if (file.size > 30 * 1024 * 1024) fail(400, "File too large");
        mediaKey = `dm/${params.id.replace(/[:]/g, "_")}/${uid("")}.${file.type.split("/")[1].replace("quicktime", "mov").replace("jpeg", "jpg")}`;
        await env.BUCKET.put(mediaKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
        if (file.type.startsWith("video/")) b.kind = "video";
      }
    } else b = await req.json();
    if (!b.text && !mediaKey && b.kind !== "like") fail(400, "Message cannot be empty");
    const kind = ["text", "image", "video", "like", "post", "story_reply"].includes(b.kind) ? b.kind : "text";
    const msg = await sendMessage(env, me, params.id, { text: b.text || (kind === "like" ? "❤️" : ""), kind, media_key: mediaKey, reply_to: b.reply_to || null, ref_id: b.ref_id || null });
    return json({ ...msg, media_url: mediaUrl(mediaKey), reactions: [] }, 201);
  });

  add("PATCH", "/api/conversations/:id", async ({ env, me, params, body }) => {
    await assertMember(env, params.id, me.id);
    const conv = await one(env, "SELECT * FROM conversations WHERE id = ?", params.id);
    const b = await body();
    if (b.muted !== undefined) await run(env, "UPDATE conversation_members SET muted = ? WHERE conversation_id = ? AND user_id = ?", b.muted ? 1 : 0, params.id, me.id);
    if (conv.is_group) {
      if (b.name !== undefined) {
        await run(env, "UPDATE conversations SET name = ? WHERE id = ?", String(b.name).slice(0, 60), params.id);
        await sendMessage(env, me, params.id, { kind: "system", text: `${me.username} named the group "${String(b.name).slice(0, 60)}"` });
      }
      for (const u of (b.add_user_ids || []).slice(0, 30)) {
        const user = await one(env, "SELECT username FROM users WHERE id = ?", u);
        if (!user) continue;
        await run(env, "INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, joined, last_read) VALUES (?, ?, 'member', ?, 0)", params.id, u, now());
        await sendMessage(env, me, params.id, { kind: "system", text: `${me.username} added ${user.username}` });
      }
      if (b.remove_user_id) {
        const role = (await assertMember(env, params.id, me.id)).role;
        if (role !== "admin") fail(403, "Only admins can remove people");
        const user = await one(env, "SELECT username FROM users WHERE id = ?", b.remove_user_id);
        await run(env, "DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?", params.id, b.remove_user_id);
        await sendMessage(env, me, params.id, { kind: "system", text: `${me.username} removed ${user?.username || "a member"}` });
      }
    }
    return json({ ok: true });
  });

  add("POST", "/api/conversations/:id/leave", async ({ env, me, params }) => {
    const conv = await one(env, "SELECT is_group FROM conversations WHERE id = ?", params.id);
    if (conv?.is_group) await sendMessage(env, me, params.id, { kind: "system", text: `${me.username} left the group` });
    await run(env, "DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?", params.id, me.id);
    return json({ ok: true });
  });

  add("POST", "/api/messages/:id/react", async ({ env, me, params, body }) => {
    const m = await one(env, "SELECT conversation_id FROM messages WHERE id = ?", params.id);
    if (!m) fail(404, "Message not found");
    await assertMember(env, m.conversation_id, me.id);
    const emoji = String((await body()).emoji || "❤️").slice(0, 8);
    const ex = await one(env, "SELECT emoji FROM message_reactions WHERE message_id = ? AND user_id = ?", params.id, me.id);
    if (ex && ex.emoji === emoji) await run(env, "DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?", params.id, me.id);
    else await run(env, "INSERT OR REPLACE INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)", params.id, me.id, emoji);
    const members = await all(env, "SELECT user_id FROM conversation_members WHERE conversation_id = ?", m.conversation_id);
    for (const x of members) await emitEvent(env, "message", { conversation_id: m.conversation_id }, x.user_id);
    return json({ ok: true });
  });

  add("DELETE", "/api/messages/:id", async ({ env, me, params }) => {
    const m = await one(env, "SELECT * FROM messages WHERE id = ?", params.id);
    if (!m || m.sender_id !== me.id) fail(403, "You can only unsend your own messages");
    await run(env, "UPDATE messages SET unsent = 1, text = '' WHERE id = ?", params.id);
    if (m.media_key) await env.BUCKET.delete(m.media_key).catch(() => {});
    const members = await all(env, "SELECT user_id FROM conversation_members WHERE conversation_id = ?", m.conversation_id);
    for (const x of members) await emitEvent(env, "message", { conversation_id: m.conversation_id }, x.user_id);
    return json({ ok: true });
  });
}
