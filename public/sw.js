// Synapse OS — Auto-Updating Service Worker v4.6.0
// Ensures PWA auto-updates seamlessly when online & works 100% offline in Airplane Mode

const CACHE_NAME = 'synapse-os-v4.6.0';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/app.js',
  '/style.css',
  '/favicon.ico',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/manifest.json',
  '/privacy.html'
];

// Allow page to tell service worker to activate immediately
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Install: pre-cache core shell assets and skip waiting immediately
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('Pre-cache partial notice:', err);
      });
    })
  );
  self.skipWaiting();
});

// Activate: delete ALL legacy caches (including synapse-os-v1) and claim clients
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => {
          console.log('[SW] Deleting legacy cache:', k);
          return caches.delete(k);
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch handler: Network-First for HTML/JS/CSS to ensure auto-updates, Cache-Fallback for 100% offline
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!url.protocol.startsWith('http')) return;

  // 0a. NCERT PDF files: Cache-first for instant offline reading
  if (url.pathname.startsWith('/api/ncert/pdf')) {
    event.respondWith(
      caches.open('synapse-ncert-offline').then((cache) =>
        cache.match(req).then((cached) => {
          const networkFetch = fetch(req).then((netRes) => {
            if (netRes && netRes.status === 200) cache.put(req, netRes.clone());
            return netRes;
          }).catch(() => cached);
          return cached || networkFetch;
        })
      )
    );
    return;
  }

  // 0b. NCERT Catalog & Solutions metadata: Network-first with offline cache fallback
  if (url.pathname.startsWith('/api/ncert/')) {
    event.respondWith(
      caches.open('synapse-ncert-offline').then((cache) =>
        fetch(req)
          .then((netRes) => {
            if (netRes && netRes.status === 200) cache.put(req, netRes.clone());
            return netRes;
          })
          .catch(() => cache.match(req))
      )
    );
    return;
  }

  // 1. API Calls: Network only, with clean offline JSON error fallback
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(() => {
        return new Response(JSON.stringify({ error: 'Offline — local mode active' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  // 2. Navigation / HTML requests: Network-First (bypassing HTTP disk cache) with Offline Cache Fallback
  if (req.mode === 'navigate' || req.destination === 'document' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return networkRes;
        })
        .catch(() => {
          return caches.match(req).then((cached) => {
            return cached || caches.match('/index.html') || caches.match('/');
          });
        })
    );
    return;
  }

  // 3. Scripts and Stylesheets: Network-First (bypassing HTTP disk cache) with Offline Cache Fallback
  if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return networkRes;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // 4. Static Images, Icons, and Fonts: Network-First to guarantee fresh branding/icons, with offline cache fallback
  event.respondWith(
    fetch(req)
      .then((networkRes) => {
        if (networkRes && networkRes.status === 200) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return networkRes;
      })
      .catch(() => {
        return caches.match(req).then((cached) => cached || caches.match('/icon.svg'));
      })
  );
});
