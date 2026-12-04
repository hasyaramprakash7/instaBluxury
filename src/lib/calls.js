// BLuxury audio/video calls — WebRTC peer-to-peer media with WebSocket signaling (Durable Object).
//
// Low-latency design (see docs/CALLS.md):
//  • Media never touches our servers: direct P2P (ICE, RFC 8445) with Cloudflare STUN; Cloudflare TURN
//    (anycast, nearest PoP) only when NAT blocks a direct path.
//  • Trickle ICE (RFC 8838): candidates are sent the moment they're found, so calls connect in ~1 RTT.
//  • "Perfect negotiation" (W3C WebRTC pattern) — glare-free renegotiation for camera flips, ICE restarts.
//  • Opus with in-band FEC + echo cancellation/noise suppression; video capped at 720p/30 with
//    "maintain-framerate" so congestion lowers resolution, not smoothness (GCC congestion control).
//  • Automatic ICE restart on network change (Wi-Fi ⇄ mobile) and WebSocket auto-reconnect + rejoin.
import { useEffect, useState } from "react";
import { getToken } from "./api";
import { api } from "./api";

const bus = new EventTarget();
let state = { status: "idle" }; // idle | outgoing | incoming | connecting | active | ended
const set = (patch) => {
  state = { ...state, ...patch };
  bus.dispatchEvent(new Event("s"));
};
export function useCall() {
  const [s, setS] = useState(state);
  useEffect(() => {
    const h = () => setS(state);
    bus.addEventListener("s", h);
    return () => bus.removeEventListener("s", h);
  }, []);
  return s;
}
export const callState = () => state;

// ---------------- Signaling socket ----------------
let ws = null;
let wantOpen = false;
let backoff = 1000;
let pingTimer = null;
let online = false;
const outbox = [];

function wsUrl() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/api/calls/ws?token=${encodeURIComponent(getToken())}`;
}
export function connectCalls() {
  if (!getToken()) return;
  wantOpen = true;
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
  try { ws = new WebSocket(wsUrl()); } catch { return retry(); }
  ws.onopen = () => {
    online = true;
    backoff = 1000;
    clearInterval(pingTimer);
    pingTimer = setInterval(() => ws?.readyState === 1 && ws.send('{"type":"ping"}'), 25000);
    while (outbox.length && ws.readyState === 1) ws.send(outbox.shift());
    sendVis();
    sendWatch();
  };
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    onSignal(m);
  };
  ws.onclose = () => {
    online = false;
    // without a live connection we can't vouch for anyone being online
    if (Object.values(presence.online).some(Boolean)) { presence.online = {}; emitPresence(); }
    clearInterval(pingTimer);
    if (wantOpen) retry();
  };
  ws.onerror = () => {};
}
function retry() {
  setTimeout(() => wantOpen && connectCalls(), backoff);
  backoff = Math.min(15000, backoff * 1.8);
}
export function disconnectCalls() {
  wantOpen = false;
  clearInterval(pingTimer);
  ws?.close();
  ws = null;
}
if (typeof window !== "undefined") {
  window.addEventListener("online", () => wantOpen && connectCalls());
  document.addEventListener("visibilitychange", () => {
    sendVis();
    if (document.visibilityState === "visible" && wantOpen) connectCalls();
  });
  window.addEventListener("pagehide", () => { if (ws?.readyState === 1) ws.send('{"type":"vis","v":false}'); });
}
// ---------------- Presence ("Active now") ----------------
// Live from the signaling socket: someone is active only while the app is open on their screen.
const presence = { online: {}, last: {} };
const presenceSubs = new Set();
const watched = new Map(); // userId -> number of components showing them
let watchTimer = null;
const emitPresence = () => presenceSubs.forEach((f) => f());
function sendVis() {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ type: "vis", v: document.visibilityState === "visible" }));
}
function sendWatch() {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ type: "watch", ids: [...watched.keys()] }));
}
function scheduleWatch() {
  clearTimeout(watchTimer);
  watchTimer = setTimeout(sendWatch, 150);
}
export function usePresence(id) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!id) return;
    watched.set(id, (watched.get(id) || 0) + 1);
    scheduleWatch();
    const f = () => force((x) => x + 1);
    presenceSubs.add(f);
    return () => {
      presenceSubs.delete(f);
      const n = (watched.get(id) || 1) - 1;
      if (n <= 0) watched.delete(id); else watched.set(id, n);
      scheduleWatch();
    };
  }, [id]);
  return { online: !!(id && presence.online[id]), last: (id && presence.last[id]) || null };
}

function send(msg) {
  const s = JSON.stringify(msg);
  if (ws?.readyState === 1) ws.send(s);
  else { outbox.push(s); connectCalls(); }
}

// ---------------- Tones (generated, no audio files) ----------------
let toneCtx = null, toneTimer = null;
function tone(kind) {
  stopTone();
  try {
    toneCtx = new (window.AudioContext || window.webkitAudioContext)();
    const play = () => {
      const o = toneCtx.createOscillator(), g = toneCtx.createGain();
      o.type = "sine";
      o.frequency.value = kind === "ring" ? 660 : 440;
      g.gain.setValueAtTime(0.0001, toneCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(kind === "ring" ? 0.25 : 0.12, toneCtx.currentTime + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, toneCtx.currentTime + (kind === "ring" ? 0.9 : 1.2));
      o.connect(g).connect(toneCtx.destination);
      o.start();
      o.stop(toneCtx.currentTime + 1.3);
      if (kind === "ring" && navigator.vibrate) navigator.vibrate([400, 200, 400]);
    };
    play();
    toneTimer = setInterval(play, kind === "ring" ? 2000 : 3000);
  } catch {}
}
function stopTone() {
  clearInterval(toneTimer);
  toneTimer = null;
  toneCtx?.close().catch(() => {});
  toneCtx = null;
}

// ---------------- Media ----------------
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
const videoC = (facing = "user") => ({ facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } });

async function getMedia(media, facing = "user") {
  const s = await navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: media === "video" ? videoC(facing) : false });
  s.getAudioTracks().forEach((t) => (t.contentHint = "speech"));
  s.getVideoTracks().forEach((t) => (t.contentHint = "motion"));
  return s;
}

// ---------------- Peer connection (perfect negotiation) ----------------
let pc = null;
let polite = false;
let makingOffer = false;
let ignoreOffer = false;
let statsTimer = null;
let restartTimer = null;
let iceCache = null;
let pendingSignals = [];

async function iceServers() {
  if (iceCache && iceCache.at > Date.now() - 6 * 3600_000) return iceCache.servers;
  const r = await api("/calls/ice").catch(() => null);
  const servers = r?.iceServers || [{ urls: "stun:stun.cloudflare.com:3478" }];
  iceCache = { at: Date.now(), servers };
  return servers;
}

async function setupPeer(isPolite) {
  polite = isPolite;
  makingOffer = false;
  ignoreOffer = false;
  pc = new RTCPeerConnection({ iceServers: await iceServers(), bundlePolicy: "max-bundle", rtcpMuxPolicy: "require", iceCandidatePoolSize: 2 });
  const remote = new MediaStream();
  set({ remoteStream: remote });
  pc.ontrack = (e) => {
    if (!remote.getTracks().includes(e.track)) remote.addTrack(e.track);
    set({ remoteStream: remote, remoteVideo: remote.getVideoTracks().length > 0 });
  };
  pc.onicecandidate = (e) => send({ type: "signal", callId: state.callId, data: { candidate: e.candidate } });
  pc.onnegotiationneeded = async () => {
    try {
      makingOffer = true;
      await pc.setLocalDescription();
      send({ type: "signal", callId: state.callId, data: { description: pc.localDescription } });
    } catch {} finally { makingOffer = false; }
  };
  pc.onconnectionstatechange = () => {
    const s = pc?.connectionState;
    if (s === "connected") {
      clearTimeout(restartTimer);
      if (state.status !== "active") set({ status: "active", startedAt: state.startedAt || Date.now() });
      set({ reconnecting: false });
    } else if (s === "disconnected") {
      set({ reconnecting: true });
      clearTimeout(restartTimer);
      restartTimer = setTimeout(() => pc?.connectionState !== "connected" && pc?.restartIce(), 2500);
    } else if (s === "failed") {
      set({ reconnecting: true });
      pc.restartIce();
    }
  };
  const local = state.localStream;
  for (const t of local.getTracks()) {
    const sender = pc.addTrack(t, local);
    if (t.kind === "video") tuneVideo(sender);
  }
  for (const m of pendingSignals.splice(0)) await handleSignal(m);
  statsTimer = setInterval(readStats, 2000);
}

async function tuneVideo(sender) {
  try {
    const p = sender.getParameters();
    p.degradationPreference = "maintain-framerate";
    p.encodings = p.encodings?.length ? p.encodings : [{}];
    p.encodings[0].maxBitrate = 1_800_000;
    p.encodings[0].maxFramerate = 30;
    await sender.setParameters(p);
  } catch {}
}

async function handleSignal({ description, candidate }) {
  if (!pc) return pendingSignals.push({ description, candidate });
  try {
    if (description) {
      const collision = description.type === "offer" && (makingOffer || pc.signalingState !== "stable");
      ignoreOffer = !polite && collision;
      if (ignoreOffer) return;
      await pc.setRemoteDescription(description);
      if (description.type === "offer") {
        await pc.setLocalDescription();
        send({ type: "signal", callId: state.callId, data: { description: pc.localDescription } });
      }
    } else if (candidate !== undefined) {
      try { await pc.addIceCandidate(candidate); } catch (e) { if (!ignoreOffer) console.warn("ICE", e); }
    }
  } catch (e) {
    console.warn("signal", e);
  }
}

let lastBytes = 0, lastTs = 0;
async function readStats() {
  if (!pc) return;
  try {
    const stats = await pc.getStats();
    let rtt = null, lost = 0, recv = 0, relay = false, bytes = 0;
    stats.forEach((r) => {
      if (r.type === "candidate-pair" && r.state === "succeeded" && r.nominated) {
        rtt = r.currentRoundTripTime != null ? Math.round(r.currentRoundTripTime * 1000) : rtt;
        const local = stats.get(r.localCandidateId);
        relay = local?.candidateType === "relay";
      }
      if (r.type === "inbound-rtp") {
        lost += r.packetsLost || 0;
        recv += r.packetsReceived || 0;
        bytes += r.bytesReceived || 0;
      }
    });
    const kbps = lastTs ? Math.round(((bytes - lastBytes) * 8) / (Date.now() - lastTs)) : 0;
    lastBytes = bytes; lastTs = Date.now();
    const lossPct = recv ? (lost / (lost + recv)) * 100 : 0;
    const quality = rtt == null ? "…" : rtt < 150 && lossPct < 2 ? "excellent" : rtt < 300 && lossPct < 5 ? "good" : "poor";
    set({ stats: { rtt, lossPct: Math.round(lossPct * 10) / 10, relay, kbps }, quality });
  } catch {}
}

// ---------------- Public actions ----------------
export async function startCall(peer, media = "audio") {
  if (state.status !== "idle" && state.status !== "ended") return;
  connectCalls();
  const callId = crypto.randomUUID();
  set({ status: "outgoing", callId, media, peer, role: "caller", reason: null, startedAt: null, muted: false, cameraOff: false, facing: "user", stats: null, quality: null, minimized: false, remoteVideo: false });
  try {
    const local = await getMedia(media);
    if (state.callId !== callId) return local.getTracks().forEach((t) => t.stop());
    set({ localStream: local });
  } catch (e) {
    return finish(e?.name === "NotAllowedError" ? "permission" : "nodevice", false);
  }
  tone("ringback");
  send({ type: "invite", to: peer.id, callId, media });
}

export async function acceptCall(asAudio = false) {
  if (state.status !== "incoming") return;
  stopTone();
  const media = asAudio ? "audio" : state.media;
  set({ status: "connecting", media });
  try {
    set({ localStream: await getMedia(media) });
  } catch (e) {
    send({ type: "decline", callId: state.callId });
    return finish(e?.name === "NotAllowedError" ? "permission" : "nodevice", false);
  }
  await setupPeer(true);
  send({ type: "accept", callId: state.callId });
}

export function declineCall() {
  if (state.status !== "incoming") return;
  send({ type: "decline", callId: state.callId });
  finish("declined_by_me", false);
}

export function hangUp() {
  if (state.status === "idle" || state.status === "ended") return;
  if (state.status === "outgoing") {
    send({ type: "cancel", callId: state.callId });
    return finish("cancelled", true);
  }
  if (state.status === "incoming") return declineCall();
  send({ type: "end", callId: state.callId });
  finish("ended", true);
}

export function toggleMute() {
  const on = !state.muted;
  state.localStream?.getAudioTracks().forEach((t) => (t.enabled = !on));
  set({ muted: on });
}
export function toggleCamera() {
  const off = !state.cameraOff;
  state.localStream?.getVideoTracks().forEach((t) => (t.enabled = !off));
  set({ cameraOff: off });
}
export async function flipCamera() {
  if (state.media !== "video" || !state.localStream) return;
  const facing = state.facing === "user" ? "environment" : "user";
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: videoC(facing) });
    const nt = s.getVideoTracks()[0];
    nt.contentHint = "motion";
    const old = state.localStream.getVideoTracks()[0];
    const sender = pc?.getSenders().find((x) => x.track?.kind === "video");
    await sender?.replaceTrack(nt); // no renegotiation needed
    if (old) { state.localStream.removeTrack(old); old.stop(); }
    state.localStream.addTrack(nt);
    nt.enabled = !state.cameraOff;
    set({ facing, localStream: state.localStream });
  } catch {}
}
export const setMinimized = (minimized) => set({ minimized });

function finish(reason, log) {
  stopTone();
  clearInterval(statsTimer);
  clearTimeout(restartTimer);
  const prev = state;
  try { pc?.close(); } catch {}
  pc = null;
  pendingSignals = [];
  lastBytes = 0; lastTs = 0;
  prev.localStream?.getTracks().forEach((t) => t.stop());
  const duration = prev.startedAt ? (Date.now() - prev.startedAt) / 1000 : 0;
  set({ status: "ended", reason, localStream: null, remoteStream: null, duration });
  // The caller writes the call into the chat history once
  if (log && prev.role === "caller" && prev.peer) {
    const outcome = prev.startedAt ? "completed" : reason === "declined" ? "declined" : reason === "busy" ? "busy" : reason === "unavailable" ? "unavailable" : "missed";
    api("/calls/log", { method: "POST", body: { peer: prev.peer.id, media: prev.media, duration, outcome } }).catch(() => {});
  }
  setTimeout(() => state.status === "ended" && set({ status: "idle", callId: null, peer: null }), reason === "ended" || reason === "cancelled" || reason === "declined_by_me" ? 900 : 2600);
}

// ---------------- Incoming signaling ----------------
function onSignal(m) {
  switch (m.type) {
    case "presence":
      if (m.full) presence.online = {};
      Object.assign(presence.online, m.online || {});
      for (const [k, v] of Object.entries(m.last || {})) if (v) presence.last[k] = v;
      emitPresence();
      return;
    case "hello":
      // reconnected mid-call → re-attach this socket to the call
      if (state.callId && ["active", "connecting", "outgoing"].includes(state.status)) send({ type: "rejoin", callId: state.callId });
      return;
    case "incoming":
      if (state.status !== "idle" && state.status !== "ended") return; // hub already guards busy
      set({ status: "incoming", callId: m.callId, media: m.media, peer: m.from, role: "callee", reason: null, startedAt: null, muted: false, cameraOff: false, facing: "user", stats: null, quality: null, minimized: false, remoteVideo: false });
      tone("ring");
      if (document.visibilityState !== "visible" && "Notification" in window && Notification.permission === "granted") {
        try { new Notification(`${m.from?.username || "Someone"} is calling`, { body: m.media === "video" ? "Video call" : "Audio call", icon: "/icon-192.png", tag: m.callId }); } catch {}
      }
      return;
    case "ringing":
      if (m.callId === state.callId) set({ ringing: true });
      return;
    case "accepted":
      if (m.callId !== state.callId) return;
      stopTone();
      set({ status: "connecting" });
      setupPeer(false);
      return;
    case "signal":
      if (m.callId === state.callId) handleSignal(m.data || {});
      return;
    case "busy":
    case "unavailable":
      if (m.callId === state.callId) finish(m.type, true);
      return;
    case "error":
      if (m.callId === state.callId) finish("error", false);
      return;
    case "ended":
      if (m.callId !== state.callId) return;
      if (m.reason === "answered_elsewhere") return finish("answered_elsewhere", false);
      finish(m.reason === "no_answer" ? "no_answer" : m.reason === "declined" ? "declined" : m.reason === "missed" ? "missed" : "remote_ended", state.role === "caller");
      return;
  }
}
