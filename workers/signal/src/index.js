// BLuxury call signaling — one Durable Object ("hub") holding every signed-in user's WebSocket.
// It only relays tiny JSON messages (ring, accept, SDP, ICE candidates); audio/video flows
// peer-to-peer over WebRTC (or via Cloudflare TURN when a direct path is impossible).
// Uses the WebSocket Hibernation API so idle connections cost nothing.
// The Pages app authenticates the user and forwards the upgrade with X-BL-User / X-BL-Info headers.

const RING_MS = 45_000;

export class CallHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    // Auto-reply to pings without waking the object
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
  }

  async fetch(req) {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const uid = req.headers.get("X-BL-User");
    if (!uid) return new Response("Unauthorized", { status: 401 });
    let info = {};
    try { info = JSON.parse(decodeURIComponent(req.headers.get("X-BL-Info") || "{}")); } catch {}
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const sid = crypto.randomUUID();
    this.ctx.acceptWebSocket(server, [uid]);
    server.serializeAttachment({ uid, sid, info });
    server.send(JSON.stringify({ type: "hello", sid, calls: await this.activeCallsFor(uid) }));
    this.notifyPresence(uid);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------- helpers ----------
  socketsOf(uid) { return this.ctx.getWebSockets(uid); }
  meta(ws) { return ws.deserializeAttachment() || {}; }
  send(ws, msg) { try { ws.send(JSON.stringify(msg)); } catch {} }
  sendUser(uid, msg, sid = null) {
    let n = 0;
    for (const ws of this.socketsOf(uid)) {
      if (sid && this.meta(ws).sid !== sid) continue;
      this.send(ws, msg);
      n++;
    }
    return n;
  }
  async getCall(id) { return (await this.ctx.storage.get(`call:${id}`)) || null; }
  async putCall(c) { await this.ctx.storage.put(`call:${c.id}`, c); }
  async dropCall(c) {
    await this.ctx.storage.delete([`call:${c.id}`, `busy:${c.from}`, `busy:${c.to}`]);
  }
  async activeCallsFor(uid) {
    const id = await this.ctx.storage.get(`busy:${uid}`);
    const c = id ? await this.getCall(id) : null;
    return c ? [{ id: c.id, state: c.state, media: c.media, peer: c.from === uid ? c.toInfo : c.fromInfo, role: c.from === uid ? "caller" : "callee" }] : [];
  }
  async blocked(a, b) {
    if (!this.env.DB) return false;
    const r = await this.env.DB.prepare("SELECT 1 AS x FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?) LIMIT 1").bind(a, b, b, a).first().catch(() => null);
    return !!r;
  }
  async userInfo(uid) {
    if (!this.env.DB) return { id: uid };
    const u = await this.env.DB.prepare("SELECT id, username, full_name, avatar_key, verified FROM users WHERE id = ? AND COALESCE(banned,0) = 0").bind(uid).first().catch(() => null);
    return u ? { id: u.id, username: u.username, full_name: u.full_name, verified: !!u.verified, avatar_url: u.avatar_key ? (/^https?:/.test(u.avatar_key) ? u.avatar_key : `/api/media/${u.avatar_key}`) : null } : null;
  }

  // ---------- presence ----------
  // "Active now" = at least one open socket whose app is on screen (not a background tab).
  isActive(uid, except = null) {
    return this.socketsOf(uid).some((s) => s !== except && s.readyState === 1 && this.meta(s).vis !== false);
  }
  notifyPresence(uid, except = null) {
    const active = this.isActive(uid, except);
    const msg = { type: "presence", online: { [uid]: active }, last: active ? {} : { [uid]: Date.now() } };
    for (const s of this.ctx.getWebSockets()) {
      if (s === except || s.readyState !== 1) continue;
      if ((this.meta(s).watch || []).includes(uid)) this.send(s, msg);
    }
    return active;
  }
  // Only people you share a chat with can see your status
  async allowedPeers(uid, ids) {
    if (!this.env.DB || !ids.length) return [];
    const q = ids.map(() => "?").join(",");
    const r = await this.env.DB.prepare(
      `SELECT DISTINCT b.user_id AS id, u.last_active AS last FROM conversation_members a
       JOIN conversation_members b ON b.conversation_id = a.conversation_id
       JOIN users u ON u.id = b.user_id
       WHERE a.user_id = ? AND b.user_id IN (${q}) AND b.user_id != ?`
    ).bind(uid, ...ids, uid).all().catch(() => ({ results: [] }));
    return r.results || [];
  }

  // ---------- messages ----------
  async webSocketMessage(ws, raw) {
    let m;
    try { m = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)); } catch { return; }
    const me = this.meta(ws);
    const reply = (x) => this.send(ws, x);
    switch (m.type) {
      case "vis": {
        const before = this.isActive(me.uid);
        ws.serializeAttachment({ ...me, vis: !!m.v });
        const after = this.notifyPresence(me.uid);
        if (before && !after) this.touch(me.uid);
        return;
      }
      case "watch": {
        const ids = [...new Set((Array.isArray(m.ids) ? m.ids : []).map(String))].slice(0, 50);
        const ok = await this.allowedPeers(me.uid, ids);
        const latest = this.meta(ws); // re-read: attachment may have changed while awaiting
        ws.serializeAttachment({ ...latest, watch: ok.map((x) => x.id) });
        const online = {}, last = {};
        for (const x of ok) { online[x.id] = this.isActive(x.id); last[x.id] = x.last || null; }
        return reply({ type: "presence", online, last, full: true });
      }
      case "invite": {
        const to = String(m.to || "");
        const callId = String(m.callId || "").slice(0, 64);
        if (!to || !callId || to === me.uid) return reply({ type: "error", callId, error: "Invalid call" });
        const media = m.media === "video" ? "video" : "audio";
        if (await this.ctx.storage.get(`busy:${me.uid}`)) return reply({ type: "error", callId, error: "You're already in a call" });
        const toInfo = await this.userInfo(to);
        if (!toInfo || (await this.blocked(me.uid, to))) return reply({ type: "unavailable", callId });
        if (await this.ctx.storage.get(`busy:${to}`)) return reply({ type: "busy", callId });
        if (!this.socketsOf(to).length) return reply({ type: "unavailable", callId, offline: true });
        const c = { id: callId, from: me.uid, to, media, state: "ringing", fromSid: me.sid, toSid: null, created: Date.now(), fromInfo: me.info, toInfo };
        await this.putCall(c);
        await this.ctx.storage.put({ [`busy:${me.uid}`]: callId, [`busy:${to}`]: callId });
        this.sendUser(to, { type: "incoming", callId, media, from: me.info });
        reply({ type: "ringing", callId, to: toInfo });
        await this.ctx.storage.setAlarm(Date.now() + RING_MS);
        return;
      }
      case "accept": {
        const c = await this.getCall(m.callId);
        if (!c || c.to !== me.uid || c.state !== "ringing") return reply({ type: "ended", callId: m.callId, reason: "gone" });
        c.state = "active";
        c.toSid = me.sid;
        c.answered = Date.now();
        await this.putCall(c);
        // stop ringing on the callee's other devices
        for (const s of this.socketsOf(me.uid)) if (this.meta(s).sid !== me.sid) this.send(s, { type: "ended", callId: c.id, reason: "answered_elsewhere" });
        this.sendUser(c.from, { type: "accepted", callId: c.id }, c.fromSid);
        return;
      }
      case "decline":
      case "cancel":
      case "end": {
        const c = await this.getCall(m.callId);
        if (!c || (c.from !== me.uid && c.to !== me.uid)) return;
        const other = c.from === me.uid ? c.to : c.from;
        const reason = m.type === "decline" ? "declined" : m.type === "cancel" ? "cancelled" : "ended";
        this.sendUser(other, { type: "ended", callId: c.id, reason });
        // the caller's / callee's other tabs too
        for (const s of this.socketsOf(me.uid)) if (this.meta(s).sid !== me.sid) this.send(s, { type: "ended", callId: c.id, reason });
        await this.dropCall(c);
        return;
      }
      case "signal": {
        // SDP offers/answers and ICE candidates, relayed to the peer's device in this call
        const c = await this.getCall(m.callId);
        if (!c || c.state !== "active") return;
        const toCaller = c.to === me.uid;
        if (!toCaller && c.from !== me.uid) return;
        const target = toCaller ? c.from : c.to;
        const sid = toCaller ? c.fromSid : c.toSid;
        this.sendUser(target, { type: "signal", callId: c.id, data: m.data }, sid);
        return;
      }
      case "rejoin": {
        // a device reconnected its WebSocket mid-call (network change): re-attach it
        const c = await this.getCall(m.callId);
        if (!c || (c.from !== me.uid && c.to !== me.uid)) return reply({ type: "ended", callId: m.callId, reason: "gone" });
        if (c.from === me.uid) c.fromSid = me.sid; else c.toSid = me.sid;
        await this.putCall(c);
        return reply({ type: "rejoined", callId: c.id, state: c.state });
      }
    }
  }

  // Ring timeout → missed call
  async alarm() {
    const now = Date.now();
    const all = await this.ctx.storage.list({ prefix: "call:" });
    let next = 0;
    for (const c of all.values()) {
      if (c.state === "ringing" && now - c.created >= RING_MS) {
        this.sendUser(c.from, { type: "ended", callId: c.id, reason: "no_answer" });
        this.sendUser(c.to, { type: "ended", callId: c.id, reason: "missed" });
        await this.dropCall(c);
      } else if (c.state === "ringing") {
        next = next ? Math.min(next, c.created + RING_MS) : c.created + RING_MS;
      } else if (c.state === "active" && now - (c.answered || c.created) > 6 * 3600_000) {
        await this.dropCall(c); // stale safety net
      }
    }
    if (next) await this.ctx.storage.setAlarm(next);
  }

  async webSocketClose(ws) {
    // A dropped socket during *ringing* by the caller cancels the call. Active calls survive:
    // media is peer-to-peer and the app reconnects + "rejoin"s automatically.
    const me = this.meta(ws);
    if (me.uid && !this.notifyPresence(me.uid, ws)) this.touch(me.uid);
    try { ws.close(1000, "bye"); } catch {}
    const id = await this.ctx.storage.get(`busy:${me.uid}`);
    if (!id) return;
    const c = await this.getCall(id);
    if (c && c.state === "ringing" && c.from === me.uid && c.fromSid === me.sid) {
      this.sendUser(c.to, { type: "ended", callId: c.id, reason: "cancelled" });
      await this.dropCall(c);
    }
  }
  touch(uid) {
    // remember when they were last here, for "Active 5m ago"
    this.env.DB?.prepare("UPDATE users SET last_active = ? WHERE id = ?").bind(Date.now(), uid).run().catch(() => {});
  }
  async webSocketError(ws) { return this.webSocketClose(ws); }
}

export default {
  async fetch() {
    return new Response("BLuxury signaling", { status: 200 });
  },
};
