// Minimal service worker fallback — @ducanh2912/next-pwa generates the production SW at build time
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
