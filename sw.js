/**
 * sw.js - keeps a form usable without a connection once it has been opened.
 *
 * The network always wins when there is one, so corrections and edition
 * warnings reach people straight away. The cache is only the fallback. It holds
 * site files, never answers.
 */
importScripts("offline-manifest.js");

const CACHE = "fillvisa-os-v2";

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(self.FILLVISA_OFFLINE.core)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names.filter(name => name.startsWith("fillvisa-os-") && name !== CACHE).map(name => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  const message = event.data || {};
  if (message.type !== "store-form") return;
  const files = self.FILLVISA_OFFLINE.forms[message.form] || [];
  event.waitUntil(caches.open(CACHE).then(cache => Promise.all(files.map(async file => {
    if (await cache.match(file)) return;
    try { await cache.add(file); } catch (err) { /* offline again: try next visit */ }
  }))));
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = url.origin + url.pathname.replace(/\/$/, "/index.html");
    try {
      const response = await fetch(event.request);
      if (response.ok && response.type === "basic" && !response.redirected) event.waitUntil(cache.put(key, response.clone()));
      return response;
    } catch (err) {
      const stored = await cache.match(key) || await cache.match(`${key}.html`);
      if (stored) return stored;
      if (event.request.mode === "navigate") {
        return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Offline</title><body style="font:18px system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem"><h1>You are offline</h1><p>This page was not opened before, so there is no copy of it on this device. Your saved answers are safe. Reconnect and try again.</p>', { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
      }
      throw err;
    }
  })());
});
