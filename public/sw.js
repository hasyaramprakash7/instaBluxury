// BLuxury service worker: app-shell caching for instant loads + offline fallback.
// API calls always go to the network; immutable media is cached on first view.
const VERSION = "bl-v3";
const SHELL = ["/", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== "bl-media").map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Media: cache-first (keys are immutable). Skip range requests (video streaming).
  if (url.pathname.startsWith("/api/media/") && !req.headers.has("range") && /\.(webp|jpg|jpeg|png|gif)$/i.test(url.pathname)) {
    e.respondWith(
      caches.open("bl-media").then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      })
    );
    return;
  }
  if (url.pathname.startsWith("/api/")) return;
  // Hashed build assets: cache-first
  if (url.pathname.startsWith("/assets/")) {
    // Only real JS/CSS/etc. is cached: an HTML fallback (asset missing mid-deploy) must never be stored as a script.
    const good = (res) => res && res.ok && !(res.headers.get("content-type") || "").includes("text/html");
    e.respondWith(
      caches.match(req).then((hit) =>
        good(hit) ? hit : fetch(req).then((res) => { if (good(res)) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); } return res; })
      )
    );
    return;
  }
  // Navigations: network-first, fall back to cached shell
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put("/", copy)); return res; }).catch(() => caches.match("/")));
  }
});
