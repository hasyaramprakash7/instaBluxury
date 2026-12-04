// Shared helpers for the BLuxury API (Cloudflare Pages Functions + D1 + R2)

export const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders },
  });

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => {
  throw new HttpError(status, message);
};

export const uid = (prefix = "") => prefix + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
export const now = () => Date.now();

export const mediaUrl = (key) => (key ? (/^https?:\/\//i.test(key) ? key : `/api/media/${key}`) : null);

// ---------- D1 helpers ----------
export const one = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
export const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results || [];
export const run = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run();
export const placeholders = (n) => new Array(n).fill("?").join(",");

// Run "SELECT ... WHERE col IN (?)" in chunks to stay under D1's bound-parameter limit.
export async function allIn(env, sqlWithIn, ids, ...extra) {
  const out = [];
  const uniq = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < uniq.length; i += 80) {
    const chunk = uniq.slice(i, i + 80);
    const sql = sqlWithIn.replace("(?)", `(${placeholders(chunk.length)})`);
    out.push(...(await all(env, sql, ...chunk, ...extra)));
  }
  return out;
}

// ---------- Passwords (PBKDF2, with transparent upgrade of legacy SHA-256 hashes) ----------
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256(text) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

export async function hashPassword(pw, saltHex) {
  const salt = saltHex || hex(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 },
    key,
    256
  );
  return `pbkdf2$100000$${salt}$${hex(bits)}`;
}

export async function verifyPassword(pw, stored) {
  if (!stored) return false;
  if (stored.startsWith("pbkdf2$")) {
    const [, , salt] = stored.split("$");
    return (await hashPassword(pw, salt)) === stored;
  }
  return (await sha256(pw)) === stored; // legacy
}

// ---------- Text parsing ----------
export const extractHashtags = (text = "") =>
  [...new Set([...String(text).matchAll(/#([\p{L}\p{N}_]{2,40})/gu)].map((m) => m[1].toLowerCase()))].slice(0, 30);

export const extractMentions = (text = "") =>
  [...new Set([...String(text).matchAll(/@([a-z0-9._]{3,30})/gi)].map((m) => m[1].toLowerCase()))].slice(0, 20);

const STOP = new Set(
  "about above after again against these those their there where which while would could should with from have this that your yours what when into just like more most only other over same some such than then them they very will been being because before below between both each doing down during further here himself herself itself myself ourselves themselves through under until upon".split(
    " "
  )
);
// Topic keywords used by the recommender when a post has few hashtags
export function topicsFor(post) {
  const tags = String(post.hashtags || "").split(" ").filter(Boolean);
  if (tags.length >= 3) return tags;
  const words = String(post.caption || "")
    .toLowerCase()
    .replace(/[#@][\p{L}\p{N}_.]+/gu, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 4 && !STOP.has(w));
  return [...new Set([...tags, ...words.slice(0, 6)])];
}

export const publicUser = (u) =>
  u
    ? {
        id: u.id,
        username: u.username,
        full_name: u.full_name,
        avatar_url: mediaUrl(u.avatar_key),
        verified: !!u.verified,
        is_private: !!u.is_private,
      }
    : null;

// ---------- Realtime + notifications ----------
export async function emitEvent(env, kind, payload, target = null) {
  await run(env, "INSERT INTO events (kind, payload, created, target) VALUES (?, ?, ?, ?)", kind, JSON.stringify(payload), now(), target).catch(
    () => {}
  );
}

export async function notify(env, userId, actorId, type, postId = null, text = "") {
  if (!userId || userId === actorId) return;
  const blocked = await one(env, "SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?", userId, actorId || "");
  if (blocked) return;
  const id = uid("n_");
  await run(
    env,
    "INSERT INTO notifications (id, user_id, actor_id, type, post_id, text, read, created) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
    id,
    userId,
    actorId,
    type,
    postId,
    String(text).slice(0, 200),
    now()
  );
  await emitEvent(env, "notify", { id, type }, userId);
}

// ---------- Recommendation learning signals ----------
// Every interaction nudges the viewer's interest graph (topics) and author affinity.
export async function learn(env, userId, post, weight) {
  if (!userId || !post) return;
  const t = now();
  const stmts = [];
  if (post.user_id && post.user_id !== userId) {
    stmts.push(
      env.DB.prepare(
        "INSERT INTO affinity (user_id, author_id, score, updated) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, author_id) DO UPDATE SET score = MIN(200, score * 0.98 + excluded.score), updated = excluded.updated"
      ).bind(userId, post.user_id, weight, t)
    );
  }
  for (const tag of topicsFor(post).slice(0, 8)) {
    stmts.push(
      env.DB.prepare(
        "INSERT INTO user_interests (user_id, tag, score, updated) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, tag) DO UPDATE SET score = MIN(500, score * 0.99 + excluded.score), updated = excluded.updated"
      ).bind(userId, tag, weight, t)
    );
  }
  if (stmts.length) await env.DB.batch(stmts).catch(() => {});
}
