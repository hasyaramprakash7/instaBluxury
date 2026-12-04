// Calls: ICE server config (STUN + optional Cloudflare TURN) and call history in DMs.
import { json, fail, one } from "../util.js";
import { sendMessage, ensureDm } from "./messages.js";

const STUN = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

export function register(add) {
  // Short-lived TURN credentials minted server-side; the long-term key never reaches the browser.
  add("GET", "/api/calls/ice", async ({ env, me }) => {
    if (env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN) {
      for (const path of ["generate-ice-servers", "generate"]) {
        try {
          const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/${path}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
            body: JSON.stringify({ ttl: 86400, customIdentifier: me.id }),
          });
          if (!r.ok) continue;
          const j = await r.json();
          const servers = j.iceServers ? (Array.isArray(j.iceServers) ? j.iceServers : [j.iceServers]) : null;
          if (servers?.length) return json({ iceServers: [...STUN, ...servers], turn: true });
        } catch {}
      }
    }
    return json({ iceServers: STUN, turn: false });
  });

  // Call history bubble in the 1:1 chat ("Video call · 3:12", "Missed audio call")
  add("POST", "/api/calls/log", async ({ env, me, body }) => {
    const b = await body();
    const peer = String(b.peer || "");
    if (!peer || peer === me.id) fail(400, "Invalid peer");
    if (!(await one(env, "SELECT id FROM users WHERE id = ?", peer))) fail(404, "User not found");
    const media = b.media === "video" ? "video" : "audio";
    const secs = Math.max(0, Math.min(6 * 3600, Math.round(Number(b.duration) || 0)));
    const outcome = ["completed", "missed", "declined", "no_answer", "cancelled", "busy", "unavailable"].includes(b.outcome) ? b.outcome : "completed";
    const ret = await ensureDm(env, me.id, peer);
    const convId = typeof ret === "string" ? ret : ret?.id || `dm:${[me.id, peer].sort().join(":")}`;
    const label = media === "video" ? "Video call" : "Audio call";
    const text = outcome === "completed" ? `${label} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : outcome === "declined" ? `${label} declined` : outcome === "busy" ? `${label} · busy` : `Missed ${label.toLowerCase()}`;
    const msg = await sendMessage(env, me, convId, { text, kind: "call", ref_id: `${media}:${outcome}:${secs}` });
    return json(msg, 201);
  });
}
