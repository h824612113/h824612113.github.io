/* AirWave web shell cache.
 *
 * 策略：同源资源走「网络优先、离线回缓存」。
 * 不缓存 API / 台标 / 音频流（跨源请求直接放行）。
 * 为什么不用 cache-first：这个站的壳只有几 KB，网络优先才能让每次发布立刻生效，
 * 否则用户会一直拿到旧版 app.css，直到手动清站点数据。
 */
var CACHE = 'airwave-web-v4';
var CORE = [
  './',
  './index.html',
  './app.css',
  './app.js',
  './skins.js',
  './podcasts.json',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // radio-browser API、台标、流媒体不拦截

  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
