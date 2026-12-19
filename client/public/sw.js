const offlinePage = "/offline.html";
const cacheName = "datatree-offline-v4";

const offlineFiles = [offlinePage, "/offline-retry.js", "/offline-reader.js", "/offline-store.js",
  "/manifest.webmanifest", "/datatree-192.png", "/datatree-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(offlineFiles.map((file) => new Request(file, { cache: "reload" })))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith("datatree-offline-") && key !== cacheName)
    .map((key) => caches.delete(key)))));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // No caching of API responses, profiles, messages, uploads, or credentials.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (offlineFiles.includes(url.pathname) && !url.search) {
    event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(url.pathname)) || fetch(request)));
    return;
  }
  if (request.mode !== "navigate" || url.pathname !== "/") return;
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(offlinePage)) || Response.error();
  }));
});
