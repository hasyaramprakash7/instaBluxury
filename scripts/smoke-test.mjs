// End-to-end API smoke test. Usage: node scripts/smoke-test.mjs [baseUrl]
// Creates throwaway users (smk_*), exercises every major feature, and prints a pass/fail line per step.
const BASE = (process.argv[2] || "http://localhost:8788").replace(/\/$/, "");
const ADMIN = { login: process.env.ADMIN_LOGIN || "7893828468", password: process.env.ADMIN_PASSWORD || "7893828468" };
let pass = 0, fail = 0;
const tag = Date.now().toString(36).slice(-5);

async function call(tok, method, path, body, form) {
  const headers = tok ? { Authorization: `Bearer ${tok}` } : {};
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const r = await fetch(BASE + "/api" + path, { method, headers, body: payload });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${typeof j === "object" ? j.error : t.slice(0, 120)}`);
  return j;
}
async function step(name, fn) {
  try { const v = await fn(); pass++; console.log("  ✓", name); return v; }
  catch (e) { fail++; console.log("  ✗", name, "—", e.message); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

// 1x1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const upload = async (tok) => {
  const fd = new FormData();
  fd.append("file", new Blob([PNG], { type: "image/png" }), "x.png");
  return call(tok, "POST", "/upload", undefined, fd);
};

console.log("BLuxury smoke test against", BASE);
const admin = await step("admin login with phone", () => call(null, "POST", "/auth/login", ADMIN));
assert(admin?.user?.is_admin, "admin flag missing");
const A = admin.token;
const reg = (n, extra = {}) => call(null, "POST", "/auth/register", { username: `smk_${n}_${tag}`, full_name: `Smoke ${n}`, contact: `smk_${n}_${tag}@example.com`, password: "secret123", ...extra });
const alice = await step("register alice (email)", () => reg("alice", { interests: "travel food" }));
const bob = await step("register bob (phone)", () => reg("bob", { contact: "9" + String(Date.now()).slice(-9) }));
const carol = await step("register carol", () => reg("carol"));
const [a, b, c] = [alice.token, bob.token, carol.token];
await step("login by username", () => call(null, "POST", "/auth/login", { login: alice.user.username, password: "secret123" }));

const up = await step("upload media to R2", () => upload(a));
const up2 = await step("upload 2nd media", () => upload(a));
const post = await step("create carousel post with hashtags, tag + collab", () =>
  call(a, "POST", "/posts", { type: "post", media: [{ key: up.key, media_type: "image", width: 1, height: 1 }, { key: up2.key, media_type: "image" }], caption: `Sunset in Goa #travel #beach @${bob.user.username}`, location: "Goa, India", tag_user_ids: [carol.user.id], collab_username: bob.user.username }));
await step("post has 2 media + hashtags", () => assert(post.media.length === 2 && post.hashtags.includes("travel"), "bad post"));
const reelUp = await step("upload reel media", () => upload(a));
const reel = await step("create reel", () => call(a, "POST", "/posts", { type: "reel", media: [{ key: reelUp.key, media_type: "image" }], caption: "Reel #travel" }));
const stUp = await step("upload story media", () => upload(a));
const story = await step("create story (close friends off)", () => call(a, "POST", "/posts", { type: "story", media: [{ key: stUp.key, media_type: "image" }], story_meta: { link: "https://example.com" } }));

await step("bob follows alice", () => call(b, "POST", `/users/${alice.user.id}/follow`).then((r) => assert(r.following, "not following")));
await step("bob likes post", () => call(b, "POST", `/posts/${post.id}/like`).then((r) => assert(r.liked && r.like_count === 1, "like failed")));
const cm = await step("bob comments", () => call(b, "POST", `/posts/${post.id}/comments`, { text: "Stunning! 😍" }));
await step("alice replies to comment", () => call(a, "POST", `/posts/${post.id}/comments`, { text: "Thanks!", parent_id: cm.id }));
await step("alice likes + pins comment", async () => { await call(a, "POST", `/comments/${cm.id}/like`); await call(a, "POST", `/comments/${cm.id}/pin`); });
await step("comments thread has reply + pin", () => call(b, "GET", `/posts/${post.id}/comments`).then((r) => assert(r.comments[0].pinned && r.comments[0].replies.length === 1, "thread wrong")));
await step("bob saves post into collection", async () => { const col = await call(b, "POST", "/collections", { name: "Trips" }); await call(b, "POST", `/posts/${post.id}/save`, { collection_id: col.id }); });
await step("bob accepts collab invite", () => call(b, "POST", `/posts/${post.id}/collab/accept`));
await step("collab post on bob's profile", () => call(b, "GET", `/users/${bob.user.id}/posts?tab=posts`).then((r) => assert(r.items.some((p) => p.id === post.id), "missing")));
await step("carol sees tagged post", () => call(c, "GET", `/users/${carol.user.id}/posts?tab=tagged`).then((r) => assert(r.items.length === 1, "no tagged")));
await step("bob watches reel (view signal)", () => call(b, "POST", `/posts/${reel.id}/view`, { watch_ms: 9000 }));
await step("bob learned interests (travel)", () => call(b, "GET", "/me/interests").then((r) => assert(r.interests.some((i) => i.tag === "travel"), JSON.stringify(r))));
await step("ranked home feed", () => call(b, "GET", "/feed").then((r) => assert(r.items.length >= 2, "feed empty")));
await step("reels feed", () => call(b, "GET", "/reels").then((r) => assert(r.items.some((x) => x.id === reel.id), "reel missing")));
await step("explore (excludes followed)", () => call(c, "GET", "/explore").then((r) => assert(Array.isArray(r.items), "bad")));
await step("hashtag page", () => call(c, "GET", "/tags/travel").then((r) => assert(r.count >= 2, "tag count")));
await step("search users/tags/places", () => call(c, "GET", `/search?q=smk_alice_${tag}`).then((r) => assert(r.users.length === 1, "search")));
await step("stories tray", () => call(b, "GET", "/stories").then((r) => assert(r.groups.some((g) => g.user.id === alice.user.id), "no story")));
await step("bob views + replies to story", async () => { await call(b, "POST", `/stories/${story.id}/view`); await call(b, "POST", `/stories/${story.id}/reply`, { emoji: "🔥" }); });
await step("alice sees story viewers", () => call(a, "GET", `/stories/${story.id}/viewers`).then((r) => assert(r.viewers.length === 1 && r.viewers[0].reaction === "🔥", "viewers")));
await step("highlight from story", () => call(a, "POST", "/highlights", { title: "Goa", story_ids: [story.id] }));

const dm = await step("alice opens DM with bob", () => call(a, "POST", "/conversations", { user_ids: [bob.user.id] }));
await step("alice sends DM", () => call(a, "POST", `/conversations/${encodeURIComponent(dm.conversation.id)}/messages`, { text: "Hey Bob!" }));
const grp = await step("alice creates group", () => call(a, "POST", "/conversations", { user_ids: [bob.user.id, carol.user.id], group: true, name: "Goa trip" }));
await step("share post to group + user", () => call(c, "POST", `/posts/${post.id}/share`, { conversation_ids: [grp.conversation.id], user_ids: [alice.user.id], text: "look!" }).then((r) => assert(r.sent === 2, "sent " + r.sent)));
const msgs = await step("bob reads group (shared post hydrated)", () => call(b, "GET", `/conversations/${encodeURIComponent(grp.conversation.id)}`));
await step("message reaction + unsend", async () => {
  const m = msgs.messages.find((x) => x.kind === "post");
  assert(m && m.ref && m.ref.id === post.id, "no ref");
  await call(b, "POST", `/messages/${m.id}/react`, { emoji: "😂" });
  const mine = msgs.messages.find((x) => x.sender_id === alice.user.id);
  await call(a, "DELETE", `/messages/${mine.id}`);
});
await step("bob inbox shows unread", () => call(b, "GET", "/conversations").then((r) => assert(r.conversations.length >= 2, "inbox")));
await step("group rename + leave", async () => { await call(a, "PATCH", `/conversations/${grp.conversation.id}`, { name: "Goa 2027" }); await call(c, "POST", `/conversations/${grp.conversation.id}/leave`); });

await step("carol goes private, bob requests", async () => {
  const fd = new FormData(); fd.append("is_private", "1");
  await call(c, "POST", "/profile", undefined, fd);
  const r = await call(b, "POST", `/users/${carol.user.id}/follow`);
  assert(r.requested, "not requested");
});
await step("private profile locked for bob", () => call(b, "GET", `/users/${carol.user.id}`).then((r) => assert(r.locked, "not locked")));
await step("carol accepts request", () => call(c, "POST", `/follow-requests/${bob.user.id}/accept`));
await step("notifications for alice", () => call(a, "GET", "/notifications").then((r) => assert(r.items.some((n) => n.type === "like") && r.items.some((n) => n.type === "comment"), "notifs")));

const ad = await step("alice boosts post (pending)", () => call(a, "POST", "/ads", { post_id: post.id, objective: "website", cta_url: "example.com", daily_budget: 200, duration_days: 3, audience_interests: "travel", payment_ref: "UPI123" }));
await step("non-admin blocked from admin API", async () => { try { await call(b, "GET", "/admin/ads"); throw new Error("allowed!"); } catch (e) { assert(/403/.test(e.message), e.message); } });
await step("admin sees pending ad", () => call(A, "GET", "/admin/ads?status=pending").then((r) => assert(r.ads.some((x) => x.id === ad.id), "not queued")));
await step("admin approves ad", () => call(A, "POST", `/admin/ads/${ad.id}/approve`));
await step("sponsored post served in feed", async () => {
  let found = false;
  for (let i = 0; i < 6 && !found; i++) found = (await call(c, "GET", "/feed")).items.some((p) => p.sponsored?.ad_id === ad.id);
  assert(found, "ad not delivered (needs ≥3 organic posts in feed to interleave)");
});
await step("ad click tracked", () => call(null, "POST", `/ads/${ad.id}/click`).then((r) => assert(r.url === "https://example.com", r.url)));
await step("advertiser metrics", () => call(a, "GET", "/ads/mine").then((r) => { const x = r.ads.find((y) => y.id === ad.id); assert(x.status === "approved" && x.clicks === 1, JSON.stringify(x)); }));
await step("admin stats", () => call(A, "GET", "/admin/stats").then((r) => assert(r.users > 0, "stats")));
await step("report + admin dismiss", async () => { await call(c, "POST", "/reports", { target_type: "post", target_id: post.id, reason: "spam" }); const r = await call(A, "GET", "/admin/reports"); await call(A, "POST", `/admin/reports/${r.reports[0].id}/dismiss`); });
await step("admin verifies alice", () => call(A, "POST", `/admin/users/${alice.user.id}/verify`));
await step("post insights", () => call(a, "GET", `/posts/${post.id}/insights`).then((r) => assert(r.likes === 1, "insights")));
await step("edit caption + archive", async () => { const p = await call(a, "PATCH", `/posts/${post.id}`, { caption: "Edited #goa", archived: true }); assert(p.edited && p.archived, "edit"); await call(a, "PATCH", `/posts/${post.id}`, { archived: false }); });
await step("block hides profile", async () => { await call(a, "POST", `/users/${carol.user.id}/block`); try { await call(c, "GET", `/users/${alice.user.id}`); throw new Error("visible"); } catch (e) { assert(/404/.test(e.message), e.message); } });
await step("delete story", () => call(a, "DELETE", `/posts/${story.id}`));

// Audio library + products
const audioUp = await step("upload extracted audio", async () => {
  const fd = new FormData();
  fd.append("file", new Blob([Buffer.alloc(4096, 1)], { type: "audio/webm" }), "a.weba");
  return call(a, "POST", "/upload", undefined, fd);
});
const vReelUp = await step("upload reel for audio", () => upload(a));
const aReel = await step("reel registers original audio", () => call(a, "POST", "/posts", { type: "reel", media: [{ key: vReelUp.key, media_type: "image" }], caption: "Beat #music", music: `Smk beat ${tag}`, original_audio: { key: audioUp.key, duration: 12 } }).then((p) => { assert(p.sound && p.sound.source_post_id === p.id, "no sound"); return p; }));
const bUp = await step("upload bob media", () => upload(b));
const bPost = await step("bob reuses audio + tags products", () => call(b, "POST", "/posts", { type: "reel", media: [{ key: bUp.key, media_type: "image" }], sound_id: aReel.sound.id, products: [{ name: "Gold watch", price: "24999", currency: "INR", url: "shop.example.com/watch" }, { name: "" }] }).then((p) => { assert(p.sound?.id === aReel.sound.id, "sound"); assert(p.products.length === 1 && p.products[0].url === "https://shop.example.com/watch" && p.products[0].price === 24999, JSON.stringify(p.products)); return p; }));
await step("added audio plays, original audio still stored", async () => {
  const fd = new FormData();
  fd.append("file", new Blob([Buffer.alloc(4096, 2)], { type: "audio/webm" }), "b.weba");
  const au = await call(c, "POST", "/upload", undefined, fd);
  const cu = await upload(c);
  const p = await call(c, "POST", "/posts", { type: "reel", media: [{ key: cu.key, media_type: "image" }], sound_id: aReel.sound.id, original_audio: { key: au.key, duration: 5 } });
  assert(p.sound?.id === aReel.sound.id, "chosen sound should play");
  assert(p.original_sound_id && p.original_sound_id !== aReel.sound.id, "original audio not stored");
  const o = await call(c, "GET", `/sounds/${p.original_sound_id}`);
  assert(o.sound.source_post_id === p.id && /\.weba$/.test(o.sound.audio_url), JSON.stringify(o.sound));
});
await step("audio page lists both reels", () => call(c, "GET", `/sounds/${aReel.sound.id}`).then((r) => assert(r.sound.post_count === 3 && r.sound.use_count === 3 && r.items.length >= 1, JSON.stringify(r.sound))));
await step("save audio + saved list", async () => { const r = await call(b, "POST", `/sounds/${aReel.sound.id}/save`); assert(r.saved, "save"); const l = await call(b, "GET", "/sounds/saved"); assert(l.sounds.some((x) => x.id === aReel.sound.id), "saved list"); });
await step("search finds audio", () => call(null, "GET", `/search?q=${encodeURIComponent("smk beat " + tag)}`).then((r) => assert(r.sounds.some((x) => x.id === aReel.sound.id), "search sounds")));
await step("hashtag search", () => call(null, "GET", "/search?q=%23music").then((r) => assert(r.tags.some((t) => t.tag === "music"), "tags")));
await step("reels start at a video post", () => call(b, "GET", `/reels?start=${bPost.id}`).then((r) => assert(r.items[0]?.id === bPost.id, "start")));

// cleanup
for (const t of [a, b, c]) await call(t, "DELETE", "/account").catch(() => {});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
