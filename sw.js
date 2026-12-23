/**
 * Foss Kulli - Service Worker
 * Provides offline functionality and caching for PWA
 */

// Increase the version whenever the list of cached files changes
const CACHE_NAME = "foss-kulli-v4";

// Assets to cache immediately on install, relative to this file so the app
// also works when hosted in a sub folder
const STATIC_ASSETS = [
  "./",
  "index.html",
  "css/styles.css",
  "js/app.js",
  "js/models/mdl-sticky-note.js",
  "js/services/srv-local-storage.js",
  "js/viewmodels/vm-dom.js",
  "js/viewmodels/vm-pwa.js",
  "js/viewmodels/vm-sticky-note.js",
  "js/viewmodels/vm-white-board.js",
  "manifest.json",
  "icons/icon.svg",
  "icons/icon-192x192.png",
  "icons/icon-512x512.png",
];

// External resources to cache, must match the URLs in index.html
const EXTERNAL_ASSETS = [
  "https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500&display=swap",
  "https://cdn.tailwindcss.com",
  "https://cdn.jsdelivr.net/npm/alpinejs@3.17.6/dist/cdn.min.js",
];

// The buttons are unreadable without the icon font, so its font file is needed
// right from the first visit
const ICON_FONT_STYLES =
  "https://fonts.googleapis.com/icon?family=Material+Icons";

/**
 * Install event - cache static assets
 */
self.addEventListener("install", (event) => {
  console.log("[SW] Installing service worker...");

  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => {
        // Bypass the HTTP cache, a new version must not store old files
        const requests = [
          ...STATIC_ASSETS.map((url) => new Request(url, { cache: "reload" })),
          ...EXTERNAL_ASSETS.map((url) => new Request(url, { mode: "no-cors" })),
        ];
        // Don't fail if some are missing
        return Promise.allSettled([
          cacheIconFont(cache),
          ...requests.map((request) =>
            fetch(request).then((response) => {
              if (isCacheable(response)) return cache.put(request, response);
              console.log(`[SW] Failed to cache ${request.url}`);
            }),
          ),
        ]);
      })
      .then(() => {
        console.log("[SW] Installation complete");
        return self.skipWaiting();
      }),
  );
});

/**
 * Cache the icon font: its stylesheet and the font files that it refers to
 */
async function cacheIconFont(cache) {
  const styles = await fetch(ICON_FONT_STYLES);
  await cache.put(ICON_FONT_STYLES, styles.clone());
  const fontUrls = [...(await styles.text()).matchAll(/https:[^)"']+/g)];
  await cache.addAll(fontUrls.map(([url]) => url));
}

/**
 * Activate event - clean up old caches
 */
self.addEventListener("activate", (event) => {
  console.log("[SW] Activating service worker...");

  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => {
              // Delete old versions of our caches
              return name.startsWith("foss-kulli-") && name !== CACHE_NAME;
            })
            .map((name) => {
              console.log(`[SW] Deleting old cache: ${name}`);
              return caches.delete(name);
            }),
        );
      })
      .then(() => {
        console.log("[SW] Activation complete");
        return self.clients.claim();
      }),
  );
});

/**
 * Fetch event
 * - Fonts and images rarely change: cache first
 * - Everything else is code that has to fit together: network first, so that
 *   page, styles and scripts are always from the same version
 */
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests
  if (request.method !== "GET") {
    return;
  }

  // Skip chrome-extension and other non-http(s) requests
  if (!url.protocol.startsWith("http")) {
    return;
  }

  const isStable =
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com" ||
    request.destination === "image";

  event.respondWith(isStable ? cacheFirst(request) : networkFirst(request));
});

/**
 * Check if a response is worth caching. Opaque responses come from CDNs that
 * are loaded without CORS, their status is not readable.
 */
function isCacheable(response) {
  return response.ok || response.type === "opaque";
}

/**
 * Fetch from network and update cache
 */
async function fetchAndCache(request) {
  // Revalidate own files, otherwise the HTTP cache could mix app versions
  const isOwn = request.url.startsWith(self.registration.scope);
  const response = await fetch(request, isOwn ? { cache: "no-cache" } : {});
  if (isCacheable(response)) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    } catch (error) {
      // Not being able to cache must not break the online app
      console.log(`[SW] Failed to cache ${request.url}:`, error);
    }
  }
  return response;
}

/**
 * Find a cached response. Navigations fall back to the app page, whatever
 * query parameters they have.
 */
async function matchCache(request) {
  const cache = await caches.open(CACHE_NAME);
  const response = await cache.match(request, { ignoreVary: true });
  if (response || request.mode !== "navigate") return response;
  return cache.match("index.html");
}

function offlineResponse() {
  return new Response("Offline", {
    status: 503,
    statusText: "Service Unavailable",
  });
}

async function networkFirst(request) {
  try {
    return await fetchAndCache(request);
  } catch (error) {
    return (await matchCache(request)) || offlineResponse();
  }
}

async function cacheFirst(request) {
  const cached = await matchCache(request);
  if (cached) return cached;
  try {
    return await fetchAndCache(request);
  } catch (error) {
    return offlineResponse();
  }
}

/**
 * Handle messages from the main thread
 */
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }

  if (event.data && event.data.type === "CLEAR_CACHE") {
    event.waitUntil(
      caches.keys().then((cacheNames) => {
        return Promise.all(cacheNames.map((name) => caches.delete(name)));
      }),
    );
  }
});

/**
 * Background sync for offline note creation (future enhancement)
 */
self.addEventListener("sync", (event) => {
  if (event.tag === "sync-notes") {
    console.log("[SW] Syncing notes...");
    // Future: sync notes with a backend server
  }
});

/**
 * Push notifications (future enhancement)
 */
self.addEventListener("push", (event) => {
  if (event.data) {
    const data = event.data.json();
    const options = {
      body: data.body || "You have a new notification",
      icon: "icons/icon-192x192.png",
      badge: "icons/icon-72x72.png",
      vibrate: [100, 50, 100],
      data: {
        dateOfArrival: Date.now(),
        primaryKey: data.primaryKey || 1,
      },
    };

    event.waitUntil(
      self.registration.showNotification(data.title || "Foss Kulli", options),
    );
  }
});

/**
 * Notification click handler
 */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow("./"));
});
