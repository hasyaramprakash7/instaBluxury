# Audio & video calls

1:1 audio and video calls between BLuxury users, built on WebRTC with Cloudflare for signaling and relay.

## Architecture

```
 Phone A (browser)                Cloudflare                       Phone B (browser)
 ───────────────          ─────────────────────────────           ───────────────
 src/lib/calls.js  ──WS──▶ Pages /api/calls/ws (auth) ──▶ Durable Object "CallHub"
                                                         (worker bluxury-signal)  ◀──WS── src/lib/calls.js
        ▲                                                                                  ▲
        └──────────── audio/video: WebRTC, peer-to-peer (SRTP, DTLS) ─────────────────────┘
                      or via Cloudflare TURN when a direct path is impossible
```

- **Signaling** (`workers/signal/src/index.js`): one Durable Object keeps every signed-in user's
  WebSocket and relays tiny JSON messages: `invite`, `accept`, `decline`/`cancel`/`end`, `signal`
  (SDP + ICE candidates), `rejoin`. It uses the WebSocket Hibernation API, so idle sockets cost nothing,
  and pings are answered automatically without waking the object. It tracks busy users, checks blocks,
  rings for 45 s (alarm → "missed call"), and stops ringing on your other devices once you answer.
- **Auth**: the Pages Function checks the session token, then forwards the upgrade to the Durable
  Object with the user id in a header. Clients can't spoof who they are.
- **Media** (`src/lib/calls.js`): `RTCPeerConnection` with:
  - **Trickle ICE** (RFC 8838): candidates are sent as soon as they're found, so calls connect in ~1 s.
  - **Perfect negotiation** (W3C pattern): either side can renegotiate (camera flip, audio→video)
    without glare; the callee is "polite".
  - **ICE restart** on `disconnected`/`failed` and WebSocket auto-reconnect + `rejoin`, so a call
    survives switching Wi-Fi ↔ mobile data.
  - **Audio**: Opus with echo cancellation, noise suppression and auto gain.
  - **Video**: 720p30, max 1.8 Mbps, `degradationPreference = maintain-framerate` so bad networks drop
    resolution, not smoothness. WebRTC's built-in congestion control (GCC) adapts the bitrate.
  - **Live quality indicator**: round-trip time, packet loss, bitrate and direct/relay from `getStats()`.
- **Call log**: every call ends with a chat message in the DM ("Video call · 3:12", "Missed audio call")
  that you can tap to call back.

## TURN (recommended for "works everywhere")

STUN (Cloudflare + Google) is enough for most home Wi-Fi and 4G. Some networks (strict corporate,
some carrier NATs) block direct connections; for those, add Cloudflare's TURN relay (free tier: 1,000 GB/month):

1. Cloudflare dashboard → **Realtime → TURN Server → Create**. Copy the **Turn Token ID** and **API Token**.
2. In this folder run:
   ```
   npx wrangler pages secret put TURN_KEY_ID --project-name rk-gram
   npx wrangler pages secret put TURN_KEY_API_TOKEN --project-name rk-gram
   ```
3. Redeploy (`npm run deploy`). `/api/calls/ice` then hands each call short-lived TURN credentials.

## Deploying

The signaling worker is deployed separately (once, or when `workers/signal` changes):
```
cd workers/signal && npx wrangler deploy
```
Pages binds to it via `[[durable_objects.bindings]] script_name = "bluxury-signal"` in `wrangler.toml`.

## Limits

- 1:1 calls only (no group calls yet; those would need an SFU such as Cloudflare Realtime SFU).
- Incoming calls ring only while the app is open in a tab/PWA (no push-to-wake on a locked phone).

## References

- RFC 8445 ICE, RFC 8838 Trickle ICE, RFC 8656 TURN
- W3C WebRTC 1.0 "Perfect negotiation" example
- Google Congestion Control (draft-ietf-rmcat-gcc)
- Cloudflare docs: Durable Objects WebSocket hibernation; Realtime TURN credentials
