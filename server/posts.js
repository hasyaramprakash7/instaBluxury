// Post hydration, visibility rules, the ranking algorithm and ad delivery.
import { all, allIn, one, run, mediaUrl, publicUser, now, topicsFor } from "./util.js";

// ---------------- Hydration ----------------
export async function hydratePosts(env, me, rows, opts = {}) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const userIds = rows.flatMap((r) => [r.user_id, r.collab_user_id]).filter(Boolean);

  const soundIds = [...new Set(rows.map((r) => r.sound_id).filter(Boolean))];
  const [users, media, liked, saved, following, tags, previews, sounds] = await Promise.all([
    allIn(env, "SELECT id, username, full_name, avatar_key, verified, is_private FROM users WHERE id IN (?)", userIds),
    allIn(env, "SELECT * FROM post_media WHERE post_id IN (?) ORDER BY idx ASC", ids),
    me ? allIn(env, "SELECT post_id FROM likes WHERE post_id IN (?) AND user_id = ?", ids, me.id) : [],
    me ? allIn(env, "SELECT post_id FROM saves WHERE post_id IN (?) AND user_id = ?", ids, me.id) : [],
    me ? all(env, "SELECT following_id FROM follows WHERE follower_id = ? AND COALESCE(status,'accepted') = 'accepted'", me.id) : [],
    allIn(
      env,
      "SELECT t.post_id, u.id, u.username, u.full_name, u.avatar_key, u.verified FROM post_tags t JOIN users u ON u.id = t.user_id WHERE t.post_id IN (?)",
      ids
    ),
    opts.comments === false
      ? []
      : allIn(
          env,
          "SELECT c.id, c.post_id, c.text, c.created, u.username FROM comments c JOIN users u ON u.id = c.user_id WHERE c.post_id IN (?) AND c.parent_id IS NULL ORDER BY c.created DESC",
          ids
        ),
    soundIds.length
      ? allIn(env, "SELECT s.id, s.title, s.audio_key, s.cover_key, s.source_post_id, s.use_count, u.username, u.avatar_key FROM sounds s JOIN users u ON u.id = s.user_id WHERE s.id IN (?)", soundIds)
      : [],
  ]);
  const soundMap = Object.fromEntries(
    sounds.map((s) => [s.id, { id: s.id, title: s.title, audio_url: mediaUrl(s.audio_key), cover_url: mediaUrl(s.cover_key) || mediaUrl(s.avatar_key), username: s.username, source_post_id: s.source_post_id, use_count: s.use_count }])
  );

  const uMap = Object.fromEntries(users.map((u) => [u.id, u]));
  const likedSet = new Set(liked.map((r) => r.post_id));
  const savedSet = new Set(saved.map((r) => r.post_id));
  const followSet = new Set(following.map((r) => r.following_id));
  const mediaMap = {};
  for (const m of media) (mediaMap[m.post_id] ||= []).push(m);
  const tagMap = {};
  for (const t of tags) (tagMap[t.post_id] ||= []).push(publicUser(t));
  const prevMap = {};
  for (const c of previews) {
    const arr = (prevMap[c.post_id] ||= []);
    if (arr.length < 2) arr.push(c);
  }

  return rows.map((p) => {
    const m = mediaMap[p.id] || [{ media_key: p.media_key, media_type: p.media_type, thumb_key: p.thumb_key }];
    const mine = me && (p.user_id === me.id || p.collab_user_id === me.id);
    return {
      id: p.id,
      type: p.type,
      user: publicUser(uMap[p.user_id]),
      collab: p.collab_user_id && (p.collab_status === "accepted" || mine) ? { ...publicUser(uMap[p.collab_user_id]), status: p.collab_status } : null,
      media: m.map((x) => ({
        url: mediaUrl(x.media_key),
        type: x.media_type,
        hls_url: x.stream_status === "ready" && x.stream_hls ? x.stream_hls : null,
        thumb_url: mediaUrl(x.thumb_key),
        width: x.width,
        height: x.height,
        duration: x.duration,
      })),
      caption: p.caption || "",
      location: p.location || "",
      alt_text: p.alt_text || "",
      music: p.music || "",
      sound: (p.sound_id && soundMap[p.sound_id]) || null,
      sound_start: p.sound_start || 0,
      original_sound_id: p.original_sound_id || null,
      products: p.products ? safeJson(p.products) || [] : [],
      hashtags: String(p.hashtags || "").split(" ").filter(Boolean),
      created: p.created,
      expires: p.expires,
      like_count: p.like_count || 0,
      comment_count: p.comment_count || 0,
      share_count: p.share_count || 0,
      save_count: p.save_count || 0,
      view_count: p.view_count || 0,
      hide_likes: !!p.hide_likes,
      comments_off: !!p.comments_off,
      archived: !!p.archived,
      pinned: !!p.pinned,
      close_friends: !!p.close_friends,
      edited: !!p.edited,
      story_meta: p.story_meta ? safeJson(p.story_meta) : null,
      liked: likedSet.has(p.id),
      saved: savedSet.has(p.id),
      following: followSet.has(p.user_id),
      is_mine: !!mine,
      tags: tagMap[p.id] || [],
      comments_preview: (prevMap[p.id] || []).reverse(),
      suggested: !!p._suggested,
      sponsored: p._ad || null,
      score: p._score,
    };
  });
}

const safeJson = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};

// Visibility filter shared by every listing query (blocked, banned, private accounts, archive).
export function visibilitySql(me, alias = "p") {
  if (!me) {
    return { sql: `COALESCE(u.banned,0) = 0 AND COALESCE(u.is_private,0) = 0 AND COALESCE(${alias}.archived,0) = 0`, args: [] };
  }
  return {
    sql: `COALESCE(u.banned,0) = 0 AND COALESCE(${alias}.archived,0) = 0
      AND ${alias}.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?)
      AND ${alias}.user_id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?)
      AND (COALESCE(u.is_private,0) = 0 OR ${alias}.user_id = ?
           OR ${alias}.user_id IN (SELECT following_id FROM follows WHERE follower_id = ? AND COALESCE(status,'accepted') = 'accepted'))`,
    args: [me.id, me.id, me.id, me.id],
  };
}

// ---------------- Ranking algorithm ----------------
// Mirrors the publicly described structure of large social feeds:
//   1. candidate generation (followed accounts + interest-matched + popular content)
//   2. per-candidate scoring from predicted interest:
//        affinity (relationship with author), interest (topic graph + vector similarity),
//        engagement (likes, comments, saves, shares, views), recency decay, watch history
//   3. re-ranking for diversity (no author back-to-back), then ad insertion.
const SURFACES = {
  home: { types: ["post", "reel"], halfLifeH: 24, decayPow: 1.2, wAff: 3, wInt: 1.5, wEng: 0.8, seenPenalty: 0.25 },
  reels: { types: ["reel"], halfLifeH: 72, decayPow: 0.8, wAff: 1, wInt: 2.5, wEng: 1.5, seenPenalty: 0.2 },
  explore: { types: ["post", "reel"], halfLifeH: 168, decayPow: 0.6, wAff: 0.5, wInt: 2.5, wEng: 1.5, seenPenalty: 0.3 },
};

export async function userSignals(env, me) {
  if (!me) return { following: new Set(), affinity: {}, interests: {}, seen: {}, muted: new Set() };
  const [following, aff, ints, seen, muted, profile] = await Promise.all([
    all(env, "SELECT following_id FROM follows WHERE follower_id = ? AND COALESCE(status,'accepted') = 'accepted'", me.id),
    all(env, "SELECT author_id, score FROM affinity WHERE user_id = ? ORDER BY score DESC LIMIT 200", me.id),
    all(env, "SELECT tag, score FROM user_interests WHERE user_id = ? ORDER BY score DESC LIMIT 60", me.id),
    all(env, "SELECT post_id, watch_ms FROM post_views WHERE user_id = ? AND created > ?", me.id, now() - 14 * 864e5),
    all(env, "SELECT muted_id FROM mutes WHERE user_id = ?", me.id),
    one(env, "SELECT interests FROM users WHERE id = ?", me.id),
  ]);
  const interests = Object.fromEntries(ints.map((r) => [r.tag, r.score]));
  for (const t of String(profile?.interests || "").toLowerCase().split(/[,\s]+/).filter(Boolean)) {
    interests[t] = (interests[t] || 0) + 3;
  }
  return {
    following: new Set(following.map((r) => r.following_id)),
    affinity: Object.fromEntries(aff.map((r) => [r.author_id, r.score])),
    interests,
    seen: Object.fromEntries(seen.map((r) => [r.post_id, r.watch_ms])),
    muted: new Set(muted.map((r) => r.muted_id)),
  };
}

async function vectorMatches(env, interests) {
  const top = Object.entries(interests)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([t]) => t);
  if (!top.length || !env.AI || !env.RECOMMENDER_VECTOR) return {};
  try {
    const emb = await env.AI.run("@cf/baai/bge-base-en-v1.5", { text: [top.join(" ")] });
    const vec = emb?.data?.[0];
    if (!vec) return {};
    const res = await env.RECOMMENDER_VECTOR.query(vec, { topK: 50 });
    return Object.fromEntries((res.matches || []).map((m) => [m.id, m.score]));
  } catch {
    return {};
  }
}

export async function rankedFeed(env, me, surface = "home", page = 0, pageSize = 12) {
  const cfg = SURFACES[surface] || SURFACES.home;
  const vis = visibilitySql(me);
  const typeSql = cfg.types.map(() => "?").join(",");
  const candidates = await all(
    env,
    `SELECT p.* FROM posts p JOIN users u ON u.id = p.user_id
     WHERE p.type IN (${typeSql}) AND ${vis.sql}
     ORDER BY p.created DESC LIMIT 500`,
    ...cfg.types,
    ...vis.args
  );

  const sig = await userSignals(env, me);
  const vec = await vectorMatches(env, sig.interests);
  const maxInt = Math.max(1, ...Object.values(sig.interests));
  const t = now();

  const scored = [];
  for (const p of candidates) {
    if (sig.muted.has(p.user_id) && surface === "home") continue;
    const mine = me && p.user_id === me.id;
    const following = sig.following.has(p.user_id) || (p.collab_user_id && sig.following.has(p.collab_user_id));
    if (surface === "explore" && (mine || following)) continue;

    const ageH = Math.max(0, (t - p.created) / 3.6e6);
    const recency = 1 / Math.pow(1 + ageH / cfg.halfLifeH, cfg.decayPow);

    const engagement = Math.log1p(
      (p.like_count || 0) + 2 * (p.comment_count || 0) + 3 * (p.save_count || 0) + 4 * (p.share_count || 0) + 0.05 * (p.view_count || 0)
    );
    let affinity = (following ? 2 : 0) + Math.log1p(sig.affinity[p.user_id] || 0);
    if (mine) affinity += ageH < 2 ? 4 : 0.5; // your own fresh posts surface at the top

    let interest = 0;
    for (const tag of topicsFor(p)) interest += (sig.interests[tag] || 0) / maxInt;
    interest = Math.min(3, interest) + 2 * (vec[p.id] || 0);

    let score = (1 + cfg.wAff * affinity + cfg.wInt * interest + cfg.wEng * engagement) * (0.15 + recency);
    if (sig.seen[p.id] !== undefined) score *= cfg.seenPenalty;
    score *= 0.9 + Math.random() * 0.2; // exploration jitter
    p._score = Math.round(score * 1000) / 1000;
    p._suggested = !!me && !mine && !following && surface === "home";
    scored.push(p);
  }
  scored.sort((a, b) => b._score - a._score);

  // Diversity re-rank: avoid the same author twice in a row.
  const out = [];
  const pool = [...scored];
  while (pool.length) {
    const last = out[out.length - 1];
    let idx = pool.findIndex((x) => !last || x.user_id !== last.user_id);
    if (idx < 0) idx = 0;
    out.push(pool.splice(idx, 1)[0]);
  }
  const slice = out.slice(page * pageSize, page * pageSize + pageSize);
  return { rows: slice, hasMore: out.length > (page + 1) * pageSize, signals: sig };
}

// ---------------- Ads delivery ----------------
const CPM = 60; // ₹ per 1000 impressions
export const CPC = 2; // ₹ per click

export async function closeFinishedAds(env) {
  await run(env, "UPDATE ads SET status = 'completed' WHERE status = 'approved' AND (end_at < ? OR spend >= budget)", now()).catch(() => {});
}

export async function pickAds(env, me, signals, count, surface) {
  if (count <= 0) return [];
  await closeFinishedAds(env);
  const t = now();
  const types = surface === "reels" ? "('reel')" : "('post','reel')";
  const ads = await all(
    env,
    `SELECT a.id AS ad_id, a.cta_label, a.cta_url, a.audience_interests, a.budget, a.spend, a.objective, p.*
     FROM ads a JOIN posts p ON p.id = a.post_id JOIN users u ON u.id = p.user_id
     WHERE a.status = 'approved' AND a.start_at <= ? AND a.end_at > ? AND a.spend < a.budget
       AND COALESCE(u.banned,0) = 0 AND p.type IN ${types}
     LIMIT 50`,
    t,
    t
  );
  const ints = signals?.interests || {};
  const ranked = ads
    .map((a) => {
      const aud = String(a.audience_interests || "").toLowerCase().split(/[,\s]+/).filter(Boolean);
      const match = aud.length ? aud.reduce((s, tag) => s + (ints[tag] ? 1 : 0), 0) / aud.length : 0.5;
      const bid = (a.budget - a.spend) / Math.max(1, a.budget);
      return { a, w: (0.3 + match * 2) * (0.5 + bid) * Math.random() };
    })
    .sort((x, y) => y.w - x.w)
    .slice(0, count)
    .map((x) => x.a);

  const stmts = [];
  for (const a of ranked) {
    stmts.push(env.DB.prepare("UPDATE ads SET impressions = impressions + 1, spend = MIN(budget, spend + ?) WHERE id = ?").bind(CPM / 1000, a.ad_id));
    if (me) {
      stmts.push(env.DB.prepare("INSERT OR IGNORE INTO ad_reach (ad_id, user_id) VALUES (?, ?)").bind(a.ad_id, me.id));
      stmts.push(
        env.DB.prepare("UPDATE ads SET reach = (SELECT COUNT(*) FROM ad_reach WHERE ad_id = ?) WHERE id = ?").bind(a.ad_id, a.ad_id)
      );
    }
  }
  if (stmts.length) await env.DB.batch(stmts).catch(() => {});

  return ranked.map((a) => ({
    ...a,
    id: a.id,
    _ad: { ad_id: a.ad_id, cta_label: a.cta_label || "Learn more", cta_url: a.cta_url || "", objective: a.objective },
  }));
}

// Interleave sponsored posts every `every` organic items (first at position 3, like large feeds).
export function interleaveAds(rows, ads, first = 3, every = 6) {
  if (!ads.length) return rows;
  const adIds = new Set(ads.map((a) => a.id));
  const organic = rows.filter((r) => !adIds.has(r.id)); // show the sponsored version instead of a duplicate
  const out = [];
  let ai = 0;
  organic.forEach((r, i) => {
    out.push(r);
    if (ai < ads.length && (i + 1 === first || (i + 1 > first && (i + 1 - first) % every === 0))) out.push(ads[ai++]);
  });
  if (ai === 0 && organic.length < first) out.push(ads[0]); // short feeds still get one ad at the end
  return out;
}
