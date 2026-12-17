// SCRAP-LINK Collector PWA Service Worker
// Privacy rule: NEVER cache /api/* responses or authenticated HTML documents.
// Only caches static icon and manifest assets so installability works cleanly.

const STATIC_CACHE = "scraplink-collector-static-v1";
const STATIC_ASSETS = [
  "/collector-manifest.webmanifest",
  "/icons/collector-192.png",
  "/icons/collector-512.png",
  "/icons/collector-maskable-512.png",
  "/icons/collector-icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Never intercept or cache API calls, non-GET requests, or authenticated pages
  if (
    event.request.method !== "GET" ||
    url.pathname.startsWith("/api/") ||
    event.request.mode === "navigate"
  ) {
    return;
  }

  // Serve only static PWA icons & manifest from cache-first
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request))
    );
  }
});
