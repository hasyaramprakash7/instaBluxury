import { json, fail, uid, now, one, all, run, mediaUrl, publicUser, notify, emitEvent } from "../util.js";
import { hydratePosts, closeFinishedAds, CPC } from "../posts.js";
import { deletePostFully } from "./content.js";
import { streamStats, backfillStream, syncPendingStreams } from "../stream.js";

const OBJECTIVES = ["engagement", "profile_visits", "website", "messages", "reach"];
const MIN_DAILY = 100; // ₹

async function adsWithPosts(env, me, rows) {
  const posts = await hydratePosts(env, me, await Promise.all(rows.map((r) => one(env, "SELECT * FROM posts WHERE id = ?", r.post_id))).then((x) => x.filter(Boolean)), { comments: false });
  const pmap = Object.fromEntries(posts.map((p) => [p.id, p]));
  const owners = rows.length
    ? Object.fromEntries((await all(env, `SELECT * FROM users WHERE id IN (${rows.map(() => "?").join(",")})`, ...rows.map((r) => r.user_id))).map((u) => [u.id, u]))
    : {};
  return rows.map((a) => ({
    ...a,
    ctr: a.impressions ? Math.round((a.clicks / a.impressions) * 10000) / 100 : 0,
    post: pmap[a.post_id] || null,
    owner: publicUser(owners[a.user_id]),
  }));
}

export function register(add) {
  // ---------- Boost / create an ad (goes to admin review) ----------
  add("POST", "/api/ads", async ({ env, me, body }) => {
    const b = await body();
    const post = await one(env, "SELECT * FROM posts WHERE id = ?", String(b.post_id || ""));
    if (!post || post.user_id !== me.id) fail(400, "Choose one of your own posts or reels to promote");
    if (post.type === "story") fail(400, "Stories can't be boosted yet — pick a post or reel");
    const days = Math.max(1, Math.min(30, Number(b.duration_days) || 3));
    const daily = Math.max(MIN_DAILY, Math.min(100000, Number(b.daily_budget) || MIN_DAILY));
    const objective = OBJECTIVES.includes(b.objective) ? b.objective : "engagement";
    let cta = String(b.cta_url || "").trim().slice(0, 300);
    if (cta && !/^https?:\/\//i.test(cta)) cta = "https://" + cta;
    if (objective === "website" && !cta) fail(400, "Add a website link for this goal");
    const id = uid("ad_");
    await run(
      env,
      `INSERT INTO ads (id, user_id, post_id, kind, objective, cta_label, cta_url, budget, duration_days, audience_interests, audience_location, status, payment_ref, created)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      id, me.id, post.id, b.kind === "ad" ? "ad" : "boost", objective,
      String(b.cta_label || { profile_visits: "Visit profile", website: "Learn more", messages: "Send message", reach: "Learn more", engagement: "Learn more" }[objective]).slice(0, 30),
      cta, daily * days, days,
      String(b.audience_interests || post.hashtags || "").toLowerCase().slice(0, 300),
      String(b.audience_location || "").slice(0, 100),
      String(b.payment_ref || "").slice(0, 100),
      now()
    );
    const admins = await all(env, "SELECT id FROM users WHERE is_admin = 1");
    for (const a of admins) await notify(env, a.id, me.id, "ad_submitted", post.id, `New ${b.kind === "ad" ? "ad" : "boost"} awaiting review (₹${daily * days})`);
    return json({ id, status: "pending", budget: daily * days }, 201);
  });

  add("POST", "/api/ads/:id/click", async ({ env, params }) => {
    const ad = await one(env, "SELECT id, cta_url FROM ads WHERE id = ?", params.id);
    if (!ad) fail(404, "Ad not found");
    await run(env, "UPDATE ads SET clicks = clicks + 1, spend = MIN(budget, spend + ?) WHERE id = ?", CPC, ad.id);
    return json({ ok: true, url: ad.cta_url });
  }, { auth: false });

  add("GET", "/api/ads/mine", async ({ env, me }) => {
    await closeFinishedAds(env);
    const rows = await all(env, "SELECT * FROM ads WHERE user_id = ? ORDER BY created DESC LIMIT 100", me.id);
    return json({ ads: await adsWithPosts(env, me, rows) });
  });

  add("POST", "/api/ads/:id/:action", async ({ env, me, params }) => {
    const ad = await one(env, "SELECT * FROM ads WHERE id = ?", params.id);
    if (!ad) fail(404, "Ad not found");
    const action = params.action;
    if (ad.user_id !== me.id && !me.is_admin) fail(403, "Forbidden");
    if (action === "pause" && ad.status === "approved") await run(env, "UPDATE ads SET status = 'paused' WHERE id = ?", ad.id);
    else if (action === "resume" && ad.status === "paused") await run(env, "UPDATE ads SET status = 'approved' WHERE id = ?", ad.id);
    else if (action === "cancel" && ["pending", "paused", "approved"].includes(ad.status)) await run(env, "UPDATE ads SET status = 'cancelled' WHERE id = ?", ad.id);
    else fail(400, "That action isn't available for this ad");
    return json({ ok: true });
  });

  // ---------- Admin ----------
  // Cloudflare Stream (HLS) status + backfill of older R2 videos
  add("GET", "/api/admin/stream", async ({ env }) => {
    await syncPendingStreams(env, 10).catch(() => {});
    return json(await streamStats(env));
  }, { admin: true });
  add("POST", "/api/admin/stream/backfill", async ({ env, url }) => json(await backfillStream(env, url.origin)), { admin: true });

  add("GET", "/api/admin/stats", async ({ env }) => {
    await closeFinishedAds(env);
    const t = now();
    const q = (sql, ...a) => one(env, sql, ...a);
    const [users, posts, reels, stories, msgs, pending, active, revenue, reports, dau, signups, banned, totalSpendAll] = await Promise.all([
      q("SELECT COUNT(*) AS c FROM users"),
      q("SELECT COUNT(*) AS c FROM posts WHERE type = 'post'"),
      q("SELECT COUNT(*) AS c FROM posts WHERE type = 'reel'"),
      q("SELECT COUNT(*) AS c FROM posts WHERE type = 'story' AND expires > ?", t),
      q("SELECT COUNT(*) AS c FROM messages"),
      q("SELECT COUNT(*) AS c FROM ads WHERE status = 'pending'"),
      q("SELECT COUNT(*) AS c FROM ads WHERE status = 'approved'"),
      q("SELECT COALESCE(SUM(budget),0) AS c FROM ads WHERE status IN ('approved','completed','paused')"),
      q("SELECT COUNT(*) AS c FROM reports WHERE status = 'open'"),
      q("SELECT COUNT(*) AS c FROM users WHERE last_active > ?", t - 864e5),
      all(env, "SELECT (created / 86400000) AS d, COUNT(*) AS c FROM users WHERE created > ? GROUP BY d ORDER BY d", t - 14 * 864e5),
      q("SELECT COUNT(*) AS c FROM users WHERE banned = 1"),
      q("SELECT COALESCE(SUM(spend),0) AS c FROM ads"),
    ]);
    return json({
      users: users.c, posts: posts.c, reels: reels.c, active_stories: stories.c, messages: msgs.c,
      ads_pending: pending.c, ads_active: active.c, ad_revenue_booked: revenue.c, ad_spend_delivered: Math.round(totalSpendAll.c * 100) / 100,
      reports_open: reports.c, daily_active: dau.c, banned: banned.c,
      signups: signups.map((s) => ({ day: s.d * 864e5, count: s.c })),
    });
  }, { admin: true });

  add("GET", "/api/admin/ads", async ({ env, me, url }) => {
    await closeFinishedAds(env);
    const status = url.searchParams.get("status") || "pending";
    const rows =
      status === "all"
        ? await all(env, "SELECT * FROM ads ORDER BY created DESC LIMIT 200")
        : await all(env, "SELECT * FROM ads WHERE status = ? ORDER BY created DESC LIMIT 200", status);
    return json({ ads: await adsWithPosts(env, me, rows) });
  }, { admin: true });

  add("POST", "/api/admin/ads/:id/:action", async ({ env, me, params, body }) => {
    const ad = await one(env, "SELECT * FROM ads WHERE id = ?", params.id);
    if (!ad) fail(404, "Ad not found");
    const b = await body().catch(() => ({}));
    const t = now();
    if (params.action === "approve") {
      await run(
        env,
        "UPDATE ads SET status = 'approved', start_at = ?, end_at = ?, reviewed_by = ?, reviewed_at = ?, reject_reason = '' WHERE id = ?",
        t, t + ad.duration_days * 864e5, me.id, t, ad.id
      );
      await notify(env, ad.user_id, me.id, "ad_approved", ad.post_id, `Your ${ad.kind} is live for ${ad.duration_days} day(s)`);
    } else if (params.action === "reject") {
      const reason = String(b.reason || "Doesn't meet advertising guidelines").slice(0, 300);
      await run(env, "UPDATE ads SET status = 'rejected', reject_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?", reason, me.id, t, ad.id);
      await notify(env, ad.user_id, me.id, "ad_rejected", ad.post_id, reason);
    } else if (params.action === "pause") {
      await run(env, "UPDATE ads SET status = 'paused' WHERE id = ?", ad.id);
    } else if (params.action === "resume") {
      await run(env, "UPDATE ads SET status = 'approved' WHERE id = ?", ad.id);
    } else fail(400, "Unknown action");
    await emitEvent(env, "sync", { reason: "ads" });
    return json({ ok: true });
  }, { admin: true });

  add("GET", "/api/admin/users", async ({ env, url }) => {
    const q = `%${String(url.searchParams.get("q") || "").toLowerCase()}%`;
    const rows = await all(
      env,
      `SELECT u.*, (SELECT COUNT(*) FROM posts WHERE user_id = u.id) AS pc, (SELECT COUNT(*) FROM follows WHERE following_id = u.id) AS fc
       FROM users u WHERE u.username LIKE ? OR u.full_name LIKE ? OR u.email LIKE ? OR COALESCE(u.phone,'') LIKE ? ORDER BY u.created DESC LIMIT 200`,
      q, q, q, q
    );
    return json({
      users: rows.map((u) => ({
        ...publicUser(u), email: u.email, phone: u.phone, is_admin: !!u.is_admin, banned: !!u.banned, created: u.created,
        last_active: u.last_active, posts: u.pc, followers: u.fc,
      })),
    });
  }, { admin: true });

  add("POST", "/api/admin/users/:id/:action", async ({ env, me, params }) => {
    const u = await one(env, "SELECT * FROM users WHERE id = ?", params.id);
    if (!u) fail(404, "User not found");
    const a = params.action;
    if (u.id === me.id && ["ban", "unadmin"].includes(a)) fail(400, "You can't do that to yourself");
    const sets = { verify: "verified = 1", unverify: "verified = 0", ban: "banned = 1", unban: "banned = 0", admin: "is_admin = 1", unadmin: "is_admin = 0" };
    if (!sets[a]) fail(400, "Unknown action");
    await run(env, `UPDATE users SET ${sets[a]} WHERE id = ?`, u.id);
    if (a === "ban") await run(env, "DELETE FROM sessions WHERE user_id = ?", u.id);
    if (a === "verify") await notify(env, u.id, me.id, "verified", null, "Your account is now verified");
    return json({ ok: true });
  }, { admin: true });

  add("GET", "/api/admin/reports", async ({ env, me }) => {
    const rows = await all(
      env,
      `SELECT r.*, u.username AS reporter FROM reports r LEFT JOIN users u ON u.id = r.reporter_id ORDER BY (r.status = 'open') DESC, r.created DESC LIMIT 200`
    );
    const postIds = rows.filter((r) => r.target_type === "post").map((r) => r.target_id);
    const posts = postIds.length ? await hydratePosts(env, me, await all(env, `SELECT * FROM posts WHERE id IN (${postIds.map(() => "?").join(",")})`, ...postIds), { comments: false }) : [];
    const pmap = Object.fromEntries(posts.map((p) => [p.id, p]));
    const userIds = rows.filter((r) => r.target_type === "user").map((r) => r.target_id);
    const users = userIds.length ? await all(env, `SELECT * FROM users WHERE id IN (${userIds.map(() => "?").join(",")})`, ...userIds) : [];
    const umap = Object.fromEntries(users.map((u) => [u.id, publicUser(u)]));
    return json({ reports: rows.map((r) => ({ ...r, post: pmap[r.target_id] || null, user: umap[r.target_id] || null })) });
  }, { admin: true });

  add("POST", "/api/admin/reports/:id/:action", async ({ env, params }) => {
    const r = await one(env, "SELECT * FROM reports WHERE id = ?", params.id);
    if (!r) fail(404, "Report not found");
    if (params.action === "remove" && r.target_type === "post") {
      const p = await one(env, "SELECT * FROM posts WHERE id = ?", r.target_id);
      if (p) await deletePostFully(env, p);
    }
    if (params.action === "ban" && r.target_type === "user") {
      await run(env, "UPDATE users SET banned = 1 WHERE id = ?", r.target_id);
      await run(env, "DELETE FROM sessions WHERE user_id = ?", r.target_id);
    }
    await run(env, "UPDATE reports SET status = ? WHERE id = ?", params.action === "dismiss" ? "dismissed" : "resolved", r.id);
    return json({ ok: true });
  }, { admin: true });

  add("GET", "/api/admin/posts", async ({ env, me, url }) => {
    const type = url.searchParams.get("type");
    const rows = type
      ? await all(env, "SELECT * FROM posts WHERE type = ? ORDER BY created DESC LIMIT 120", type)
      : await all(env, "SELECT * FROM posts ORDER BY created DESC LIMIT 120");
    return json({ items: await hydratePosts(env, me, rows, { comments: false }) });
  }, { admin: true });

  add("POST", "/api/admin/broadcast", async ({ env, me, body }) => {
    const text = String((await body()).text || "").trim().slice(0, 200);
    if (!text) fail(400, "Message required");
    const users = await all(env, "SELECT id FROM users WHERE COALESCE(banned,0) = 0");
    const t = now();
    for (let i = 0; i < users.length; i += 50) {
      await env.DB.batch(
        users.slice(i, i + 50).map((u) =>
          env.DB.prepare("INSERT INTO notifications (id, user_id, actor_id, type, text, read, created) VALUES (?, ?, ?, 'admin', ?, 0, ?)").bind(uid("n_"), u.id, me.id, text, t)
        )
      );
    }
    await emitEvent(env, "notify", { type: "admin" });
    return json({ sent: users.length });
  }, { admin: true });
}

export { mediaUrl };
