const CACHE_NAME = "digiconnect-static-v2";
const OFFLINE_URL = "/offline.html";
const PRECACHE_URLS = [
  OFFLINE_URL,
  "/manifest.json",
  "/logo-navbar.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-icon-512.png",
];

/** Never intercept or cache these paths (auth, APIs, HTML that must stay fresh). */
const PRIVATE_PATH_PREFIXES = [
  "/api/",
  "/admin",
  "/agent",
  "/customer",
  "/customer-auth",
  "/customer-auth-v2",
  "/dashboard",
  "/login",
  "/signup",
  "/reset-password",
  "/forgot-password",
  "/auth/",
  "/invoice/",
  "/insurance-quotation/",
];

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function isPrivatePath(pathname) {
  return PRIVATE_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));
}

/** Icons/images/fonts only — never permanently cache /_next/static JS (stale auth bundles). */
function isCacheableStaticAsset(request, url) {
  if (url.pathname.startsWith("/_next/static/")) {
    return false;
  }

  if (url.pathname.startsWith("/icons/") || url.pathname.startsWith("/images/")) {
    return true;
  }

  return ["image", "font"].includes(request.destination);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Never intercept non-GET (POST OTP/auth) — let the network handle it.
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  if (!isSameOrigin(url) || isPrivatePath(url.pathname)) {
    return;
  }

  // Navigations: network-only with offline fallback (no HTML cache).
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Next.js hashed bundles: network-first so deploys pick up new auth JS immediately.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      fetch(request)
        .then((response) => response)
        .catch(() => caches.match(request)),
    );
    return;
  }

  if (!isCacheableStaticAsset(request, url)) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request).then((response) => {
        if (!response || response.status !== 200 || response.type !== "basic") {
          return response;
        }

        const responseToCache = response.clone();
        caches.open(CACHE_NAME).then((cache) => {
          void cache.put(request, responseToCache);
        });

        return response;
      });
    }),
  );
});

// Admin alerts (new application / WhatsApp message): tap opens or focuses the panel.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/admin", self.location.origin);
  if (target.origin !== self.location.origin) return;

  /*
    Focusing an open window is not the same as getting there.

    `navigate()` is missing on iOS and rejects in a standalone window, so the
    old code focused whatever page the panel was already on — the dashboard —
    and silently went no further. Production showed it plainly: a steady
    stream of WhatsApp notifications, "/admin" opened again and again, and
    not one request for the chats in six hours. The operator was told there
    was a message and then shown a screen without it.

    So a focus that cannot carry the window to the target falls through to
    opening the target itself.
  */
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find(
        (client) => new URL(client.url).origin === self.location.origin && "focus" in client,
      );

      const openFresh = () => self.clients.openWindow(target.href);

      if (!open) return openFresh();

      // Already on the exact page: focusing is the whole job.
      if (new URL(open.url).href === target.href) return open.focus();

      if (!("navigate" in open)) return openFresh();

      return open
        .focus()
        .then((focused) => (focused || open).navigate(target.href))
        .then((client) => client || openFresh())
        .catch(openFresh);
    }),
  );
});

// Web Push from the server (works even when the admin panel is closed).
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "DigiConnect", body: event.data ? event.data.text() : "" };
  }

  const title = data.title || "DigiConnect alert";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url || "/admin" },
    }),
  );
});
