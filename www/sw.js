// Keeps the app itself on the phone so it opens with no signal. Bump V with every release.
const V = "ofg-6";
const FILES = ["./", "index.html", "app.css", "app.js", "data.js", "lib/leaflet.js", "lib/leaflet.css", "lib/archivo.woff2", "lib/source.woff2", "manifest.webmanifest", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];
addEventListener("install", e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, {cache: "reload"})))).then(() => skipWaiting())));
addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith("ofg-") && x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener("fetch", e => {
  if (e.request.url.startsWith("https://thumb.wikimedia.org/")) return e.respondWith(caches.match(e.request.url).then(r => r || fetch(e.request))); // fish pictures saved by app.js
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(r => r || fetch(e.request).catch(() => e.request.mode === "navigate" ? caches.match("index.html") : Response.error())));
});
