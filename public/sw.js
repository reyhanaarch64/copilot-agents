const CACHE_PREFIX = 'copilot-pwa-';
const CACHE_NAME = `${CACHE_PREFIX}assets-v10`;
const APP_SHELL = '/';
const MERMAID_ENTRY = 'https://cdn.jsdelivr.net/npm/mermaid@12.0.0/dist/mermaid.esm.min.mjs';
const GOOGLE_FONTS_STYLESHEET = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;600&display=swap';

const APP_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/app.js',
  '/css/core/base.css',
  '/css/core/feedback.css',
  '/css/editor/codemirror.css',
  '/css/editor/editor.css',
  '/css/copilot/copilot.css',
  '/css/copilot/standalone.css',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/copilot-robot.svg',
  '/fonts/material-symbols-rounded.woff2',
  '/js/core/theme.js',
  '/js/core/runtime.js',
  '/js/core/auth.js',
  '/js/core/events.js',
  '/js/core/pwa-install.js',
  '/js/editor/editor.js',
  '/js/copilot/mermaid-loader.js',
  '/js/copilot/html-renderer.js',
  '/js/copilot/file-cache.js',
  '/js/copilot/copilot.js',
  '/js/copilot/copilot-files.js',
  '/js/copilot/copilot-home.js',
  '/js/copilot/copilot-mentions.js',
  '/js/copilot/copilot-renderer.js',
  '/js/copilot/copilot-messages.js',
  '/js/copilot/chat-projection.js',
  '/js/copilot/copilot-history.js',
  '/js/copilot/copilot-settings.js',
  '/js/copilot/copilot-session.js',
  '/js/copilot/copilot-actions.js',
  '/js/copilot/mcp-manager.js'
];

const CDN_HOSTS = new Set([
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com'
]);
const SENSITIVE_QUERY_KEYS = /^(?:access[_-]?token|auth(?:orization)?|key|session|token)$/i;

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(APP_ASSETS);
      await Promise.all([
        precacheHtmlCdnAssets(cache).catch(() => {}),
        precacheModuleGraph(cache, MERMAID_ENTRY).catch(() => {}),
        precacheGoogleFonts(cache).catch(() => {})
      ]);
    })()
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization') ||
      request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  if ([...url.searchParams.keys()].some(key => SENSITIVE_QUERY_KEYS.test(key))) return;

  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch {
        return await caches.match(APP_SHELL) ||
          new Response('Aplikasi tidak tersedia offline.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  const sameOriginAsset = url.origin === self.location.origin &&
    (url.pathname === '/index.html' ||
      url.pathname === '/manifest.webmanifest' ||
      url.pathname === '/app.js' ||
      url.pathname.startsWith('/css/') ||
      url.pathname.startsWith('/js/') ||
      url.pathname.startsWith('/fonts/') ||
      url.pathname.startsWith('/icons/'));
  const cdnAsset = url.origin !== self.location.origin &&
    CDN_HOSTS.has(url.hostname) &&
    ['script', 'style', 'font', 'image'].includes(request.destination) &&
    request.credentials !== 'include';
  if (!sameOriginAsset && !cdnAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, {
      ignoreSearch: sameOriginAsset,
      ignoreVary: cdnAsset
    });

    try {
      const response = await fetch(request);
      if (response.ok || (cdnAsset && response.type === 'opaque')) {
        try {
          await cache.put(request, response.clone());
        } catch {
          // A failed cache write must not interrupt a successful network load.
        }
      }
      return response;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  })());
});

async function precacheModuleGraph(cache, entry) {
  const seen = new Set();
  let pending = [entry];
  const importPatterns = [
    /\b(?:import|export)\s*(?:[^'"]*?\sfrom\s*)?(['"])([^'"]+)\1/g,
    /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g
  ];

  while (pending.length) {
    const batch = pending.splice(0, 8).filter(url => !seen.has(url));
    if (!batch.length) continue;
    batch.forEach(url => seen.add(url));

    const dependencies = await Promise.all(batch.map(async url => {
      try {
        const response = await fetch(url);
        if (!response.ok) return [];
        const source = await response.clone().text();
        await cache.put(url, response);

        const imports = [];
        for (const pattern of importPatterns) {
          pattern.lastIndex = 0;
          for (const match of source.matchAll(pattern)) {
            const specifier = match[2];
            if (specifier.startsWith('./') || specifier.startsWith('../')) {
              imports.push(new URL(specifier, url).href);
            }
          }
        }
        return imports;
      } catch {
        return [];
      }
    }));
    pending.push(...dependencies.flat());
  }
}

async function precacheHtmlCdnAssets(cache) {
  const response = await fetch(APP_SHELL);
  if (!response.ok) throw new Error('gagal mengambil app shell');
  const html = await response.text();
  const attributePattern = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  const urls = new Set();
  for (const match of html.matchAll(attributePattern)) {
    try {
      const url = new URL(match[1], self.location.origin);
      if (CDN_HOSTS.has(url.hostname)) urls.add(url.href);
    } catch {
      // Ignore malformed asset references in the document.
    }
  }
  await Promise.all([...urls].map(async url => {
    try {
      const asset = await fetch(url);
      if (asset.ok) await cache.put(url, asset);
    } catch {
      // Network-dependent CDN failures must not block app-shell installation.
    }
  }));
}

async function precacheGoogleFonts(cache) {
  const stylesheetResponse = await fetch(GOOGLE_FONTS_STYLESHEET);
  if (!stylesheetResponse.ok) throw new Error('gagal mengambil Google Fonts stylesheet');
  const stylesheet = await stylesheetResponse.clone().text();
  await cache.put(GOOGLE_FONTS_STYLESHEET, stylesheetResponse);

  const fontUrls = new Set();
  for (const match of stylesheet.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
    const fontUrl = new URL(match[2], GOOGLE_FONTS_STYLESHEET);
    if (fontUrl.origin === 'https://fonts.gstatic.com') fontUrls.add(fontUrl.href);
  }
  await Promise.all([...fontUrls].map(async url => {
    const response = await fetch(url);
    if (response.ok) await cache.put(url, response);
  }));
}
