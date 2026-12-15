/* AirWave web — vanilla JS, no build step.
 * Data: radio-browser.info (stations, CORS-enabled), iTunes Search (podcasts, JSONP), RSS feeds.
 */
'use strict';
(function () {

  // ---------------------------------------------------------------- constants

  var PLAY_STORE = 'https://play.google.com/store/apps/details?id=com.airwave.radio';
  var ITUNES = 'https://itunes.apple.com';
  var API_BASES = [
    'https://de1.api.radio-browser.info',
    'https://all.api.radio-browser.info',
    'https://nl1.api.radio-browser.info',
    'https://at1.api.radio-browser.info'
  ];
  var BROWSE_PAGE = 60;
  var SKINS = window.AIRWAVE_SKINS || {};
  var SKIN_IDS = ['vinyl', 'cyber', 'pulse', 'particle', 'cosmos', 'ghibli', 'garden', 'rose', 'porcelain', 'nightcity', 'y2k', 'aquarium', 'neonglass'];
  var POD_CATS = [
    { key: 'hot', name: '热门精选' },
    { key: 'global', name: '全球顶流' },
    { key: 'story', name: '人文故事' },
    { key: 'business', name: '商业科技' },
    { key: 'music', name: '音乐怀旧' },
    { key: 'life', name: '谈话生活' },
    { key: 'growth', name: '心理科学' },
    { key: 'news', name: '国际资讯' }
  ];

  // ---------------------------------------------------------------- helpers

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function hueOf(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
    return h;
  }
  function hash32(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function stripTags(s) {
    return String(s == null ? '' : s).replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  }

  function iconSvg(paths, size, filled) {
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="' + (filled ? 'currentColor' : 'none') +
      '" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
  }
  var HEART_PATH = '<path d="M12 20.3 4.9 13.1a4.7 4.7 0 0 1 6.6-6.7l.5.5.5-.5a4.7 4.7 0 0 1 6.6 6.7z"/>';
  var PLAY_PATH = '<path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z"/>';
  var PAUSE_PATH = '<rect x="6" y="4.8" width="4" height="14.4" rx="1.2"/><rect x="14" y="4.8" width="4" height="14.4" rx="1.2"/>';
  var PLUS_PATH = '<path d="M12 5v14M5 12h14"/>';
  var CHECK_PATH = '<path d="m5 12.6 4.6 4.6L19 7.4"/>';
  var ICON = {
    play: iconSvg(PLAY_PATH, 20, true),
    pause: iconSvg(PAUSE_PATH, 20, true),
    playSmall: iconSvg(PLAY_PATH, 15, true),
    pauseSmall: iconSvg(PAUSE_PATH, 15, true),
    playBig: iconSvg(PLAY_PATH, 28, true),
    pauseBig: iconSvg(PAUSE_PATH, 28, true),
    heart: iconSvg(HEART_PATH, 17, false),
    heartFill: iconSvg(HEART_PATH, 17, true),
    heartBig: iconSvg(HEART_PATH, 21, false),
    heartBigFill: iconSvg(HEART_PATH, 21, true),
    plus: iconSvg(PLUS_PATH, 15, false),
    check: iconSvg(CHECK_PATH, 15, false)
  };

  // ---------------------------------------------------------------- storage

  var store = {
    get: function (key, fallback) {
      try {
        var raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
    }
  };
  var K = {
    fav: 'airwave.web.favs.v1',
    recent: 'airwave.web.recents.v1',
    custom: 'airwave.web.custom.v1',
    volume: 'airwave.web.volume.v1',
    base: 'airwave.web.base.v1',
    skin: 'airwave.web.skin.v1',
    pods: 'airwave.web.pods.v1'
  };

  // ---------------------------------------------------------------- state

  function asArray(v) { return Array.isArray(v) ? v : []; }
  var savedVolume = Number(store.get(K.volume, 0.8));
  var savedSkin = store.get(K.skin, 'vinyl');
  if (!SKINS[savedSkin]) savedSkin = 'vinyl';

  var state = {
    view: 'discover',
    browse: {
      items: [], tag: '', country: '', sort: 'votes',
      loading: true, loadingMore: false, error: '', exhausted: false, cursor: 0, seq: 0
    },
    meta: { tags: [], countries: [], loaded: false, loading: false },
    nearby: { status: 'checking', items: [], label: '', seq: 0, inited: false },
    search: { q: '', results: [], loading: false, error: '', searched: false, loadingMore: false, exhausted: false, cursor: 0, mode: 'name', seq: 0 },
    pod: {
      presets: [], presetsLoaded: false, presetLoading: false, presetError: '',
      cat: 'hot', q: '', searchResults: [], searching: false, searched: false, searchError: '', seq: 0,
      subs: asArray(store.get(K.pods, [])), byId: new Map(),
      detail: null, detailEpisodes: [], detailStations: [], detailLoading: false, detailError: '', detailSource: '', detailSeq: 0
    },
    favorites: asArray(store.get(K.fav, [])),
    recents: asArray(store.get(K.recent, [])),
    custom: asArray(store.get(K.custom, [])),
    current: null,
    status: 'idle',           // idle | buffering | playing | paused | error
    volume: isFinite(savedVolume) ? clamp(savedVolume, 0, 1) : 0.8,
    sleepUntil: 0,
    npOpen: false,
    skin: savedSkin,
    byId: new Map()
  };

  // ---------------------------------------------------------------- api (radio-browser)

  var apiBase = store.get(K.base, API_BASES[0]);
  if (API_BASES.indexOf(apiBase) < 0) apiBase = API_BASES[0];
  var memo = new Map();

  function api(path, params, ttl) {
    var qs = params ? '?' + new URLSearchParams(params).toString() : '';
    var key = path + qs;
    var hit = memo.get(key);
    if (hit && Date.now() - hit.at < (ttl || 300000)) return Promise.resolve(hit.data);

    var bases = [apiBase].concat(API_BASES.filter(function (b) { return b !== apiBase; }));
    var lastErr = null;
    var attempt = function (i) {
      if (i >= bases.length) return Promise.reject(lastErr || new Error('network'));
      var base = bases[i];
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, 6000);
      return fetch(base + path + qs, {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      }).then(function (res) {
        clearTimeout(timer);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      }).then(function (data) {
        if (base !== apiBase) { apiBase = base; store.set(K.base, base); }
        memo.set(key, { at: Date.now(), data: data });
        return data;
      }).catch(function (err) {
        clearTimeout(timer);
        lastErr = err;
        return attempt(i + 1);
      });
    };
    return attempt(0);
  }

  function normalize(raw) {
    var resolved = String(raw.url_resolved || '').trim();
    var plain = String(raw.url || '').trim();
    var url = resolved || plain;
    var fav = String(raw.favicon || '').trim();
    return {
      id: String(raw.stationuuid || raw.id || ('s_' + Math.random().toString(36).slice(2))),
      name: String(raw.name || '').trim(),
      url: url,
      altUrl: (resolved && plain && resolved !== plain) ? plain : '',
      favicon: /^https?:\/\//i.test(fav) ? fav : '',
      country: String(raw.country || '').trim(),
      countryCode: String(raw.countrycode || raw.countryCode || '').trim(),
      language: String(raw.language || '').trim(),
      tags: String(raw.tags || '').trim(),
      votes: Number(raw.votes) || 0,
      bitrate: Number(raw.bitrate) || 0,
      codec: String(raw.codec || '').trim(),
      homepage: String(raw.homepage || '').trim(),
      lat: (raw.geo_lat === '' || raw.geo_lat == null) ? null : Number(raw.geo_lat),
      lng: (raw.geo_long === '' || raw.geo_long == null) ? null : Number(raw.geo_long)
    };
  }

  function cleanStations(list, limit) {
    var out = [];
    var seen = new Set();
    var arr = Array.isArray(list) ? list : [];
    for (var i = 0; i < arr.length; i++) {
      var s = normalize(arr[i]);
      if (!s.name || !s.url) continue;
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
      if (limit && out.length >= limit) break;
    }
    return out;
  }

  function reportClick(id) {
    if (!id || id.indexOf('custom_') === 0 || id.indexOf('ep_') === 0 || id.indexOf('it_') === 0) return;
    try {
      fetch(apiBase + '/json/url/' + encodeURIComponent(id), { keepalive: true }).catch(function () {});
    } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- stations: browse all + paging

  // 热门标签里常混进国家/地区名（usa、united states、western-europe），和「国家」筛重了
  var geoWords = {
    usa: 1, us: 1, uk: 1, britain: 1, 'united kingdom': 1, 'united states': 1,
    'north-america': 1, 'south-america': 1, 'central-america': 1, 'western-europe': 1,
    'eastern-europe': 1, 'northern-europe': 1, 'southern-europe': 1, 'central-europe': 1,
    europe: 1, asia: 1, africa: 1, oceania: 1, 'middle-east': 1, caribbean: 1, america: 1
  };

  function geoKey(v) {
    var s = String(v || '').toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* old engine */ }
    return s;
  }

  function loadMeta() {
    if (state.meta.loading || state.meta.loaded) return;
    state.meta.loading = true;
    Promise.all([
      api('/json/tags', { limit: 60, order: 'stationcount', reverse: 'true', hidebroken: 'true' }, 3600000),
      api('/json/countries', { hidebroken: 'true' }, 3600000)
    ]).then(function (res) {
      var countries = (Array.isArray(res[1]) ? res[1] : []).filter(function (c) {
        return c && c.name && c.iso_3166_1;
      }).map(function (c) { return { code: String(c.iso_3166_1), name: String(c.name), count: Number(c.stationcount) || 0 }; });
      countries.sort(function (a, b) { return b.count - a.count; });
      countries.forEach(function (c) { geoWords[geoKey(c.name)] = 1; geoWords[geoKey(c.code)] = 1; });
      var tags = (Array.isArray(res[0]) ? res[0] : []).filter(function (t) {
        var n = String(t.name || '');
        return n.length >= 2 && n.length <= 20 && !/,/.test(n) && (t.stationcount || 0) >= 50 && !geoWords[geoKey(n)];
      }).slice(0, 28).map(function (t) { return { name: String(t.name), count: t.stationcount || 0 }; });
      state.meta.tags = tags;
      state.meta.countries = countries;
      state.meta.loaded = true;
      state.meta.loading = false;
      render();
    }, function () {
      state.meta.loading = false;
    });
  }

  function fetchBrowse(seq, offset, attempt) {
    var b = state.browse;
    var params = { limit: BROWSE_PAGE, offset: offset, hidebroken: 'true', order: b.sort, reverse: 'true' };
    if (b.tag) params.tag = b.tag;
    if (b.country) params.countrycode = b.country;
    api('/json/stations/search', params, 120000).then(function (raw) {
      if (seq !== b.seq) return;
      var list = cleanStations(raw, BROWSE_PAGE);
      var existing = new Set(b.items.map(function (x) { return x.id; }));
      var added = 0;
      list.forEach(function (x) { if (!existing.has(x.id)) { b.items.push(x); existing.add(x.id); added++; } });
      b.cursor = offset + BROWSE_PAGE;
      if (raw.length < BROWSE_PAGE) b.exhausted = true;
      if (!added && !b.exhausted && attempt < 2) { fetchBrowse(seq, b.cursor, attempt + 1); return; }
      b.loading = false;
      b.loadingMore = false;
      b.error = '';
      render();
    }, function () {
      if (seq !== b.seq) return;
      b.loading = false;
      b.loadingMore = false;
      if (b.items.length) toast('加载更多失败，请检查网络'); else b.error = '连不上电台目录，请检查网络后重试';
      render();
    });
  }

  function loadBrowse(reset) {
    var b = state.browse;
    if (!reset) {
      if (b.loading || b.loadingMore || b.exhausted || b.error) return;
      b.loadingMore = true;
      render();
      fetchBrowse(b.seq, b.cursor, 0);
      return;
    }
    b.seq++;
    b.items = [];
    b.cursor = 0;
    b.loading = true;
    b.loadingMore = false;
    b.error = '';
    b.exhausted = false;
    render();
    fetchBrowse(b.seq, 0, 0);
  }

  // ---------------------------------------------------------------- stations: nearby

  // 和 Android 版同一套：半径 100km → 300km → 800km → 2000km 逐级放宽，够 30 个为止；
  // 仍为空时退回按定位国家推荐，保证「附近电台」不整栏空白。
  var NEAR_RADII = [100000, 300000, 800000, 2000000];
  var NEAR_TARGET = 30;

  function haversineKm(lat1, lon1, lat2, lon2) {
    var toRad = Math.PI / 180;
    var dLat = (lat2 - lat1) * toRad;
    var dLon = (lon2 - lon1) * toRad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * 6371 * Math.asin(Math.sqrt(a));
  }

  function nearDistText(km) {
    if (km == null || !isFinite(km)) return '';
    if (km < 1) return '距你不到 1 公里';
    return '距你约 ' + Math.round(km) + ' 公里';
  }

  function dominantCountry(items) {
    var counts = {}, best = '', top = 0;
    items.forEach(function (s) {
      var c = String(s.country || '').trim();
      if (!c) return;
      counts[c] = (counts[c] || 0) + 1;
      if (counts[c] > top) { top = counts[c]; best = c; }
    });
    return best;
  }

  function reverseGeocode(lat, lon) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, 5000);
    var url = 'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + encodeURIComponent(lat)
      + '&longitude=' + encodeURIComponent(lon) + '&localityLanguage=zh-Hans';
    return fetch(url, { signal: ctrl.signal }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) return null;
      return res.json();
    }).then(function (d) {
      if (!d) return { label: '', cc: '' };
      var label = String(d.locality || '').trim() || String(d.city || '').trim()
        || String(d.principalSubdivision || '').trim() || String(d.countryName || '').trim();
      return { label: label, cc: String(d.countryCode || '').trim().toUpperCase() };
    }).catch(function () {
      clearTimeout(timer);
      return { label: '', cc: '' };
    });
  }

  function fetchNearRadius(lat, lon, radius) {
    return api('/json/stations/search', {
      geo_lat: lat, geo_long: lon, geo_distance: radius,
      limit: 90, hidebroken: 'true', order: 'votes', reverse: 'true'
    }, 300000);
  }

  function fetchNearby(seq, lat, lon) {
    var n = state.nearby;
    var collected = [];
    var seen = new Set();
    var idx = 0;
    var geoP = reverseGeocode(lat, lon);

    var finish = function () {
      if (seq !== n.seq) return;
      collected.sort(function (a, b) { return a.distanceKm - b.distanceKm; });
      var items = collected.slice(0, NEAR_TARGET);
      geoP.then(function (geo) {
        if (seq !== n.seq) return;
        if (items.length) {
          n.items = items;
          n.label = geo.label || dominantCountry(items) || '';
          n.status = 'ready';
          render();
          return;
        }
        // 附近真的没有带坐标的台 → 按定位国家推荐（和 Android 版一致）
        var cc = geo.cc;
        if (!cc) {
          var parts = String(navigator.language || '').split('-');
          if (parts.length > 1 && parts[1].length === 2) cc = parts[1].toUpperCase();
        }
        if (!cc) {
          n.items = [];
          n.label = geo.label || '';
          n.status = 'empty';
          render();
          return;
        }
        api('/json/stations/search', { countrycode: cc, limit: NEAR_TARGET, hidebroken: 'true', order: 'votes', reverse: 'true' }, 300000)
          .then(function (raw) {
            if (seq !== n.seq) return;
            var fb = cleanStations(raw, NEAR_TARGET);
            fb.forEach(function (s) { s.distanceKm = null; });
            n.items = fb;
            n.label = geo.label || dominantCountry(fb) || '';
            n.status = fb.length ? 'ready' : 'empty';
            render();
          }, function () {
            if (seq !== n.seq) return;
            n.items = [];
            n.status = 'failed';
            render();
          });
      });
    };

    var step = function () {
      if (seq !== n.seq) return;
      if (idx >= NEAR_RADII.length) { finish(); return; }
      var radius = NEAR_RADII[idx++];
      fetchNearRadius(lat, lon, radius).then(function (raw) {
        if (seq !== n.seq) return;
        cleanStations(raw, 200).forEach(function (s) {
          if (s.lat == null || s.lng == null || !isFinite(s.lat) || !isFinite(s.lng)) return;
          if (seen.has(s.id)) return;
          var d = haversineKm(lat, lon, s.lat, s.lng);
          if (!isFinite(d)) return;
          s.distanceKm = d;
          seen.add(s.id);
          collected.push(s);
        });
        if (collected.length >= NEAR_TARGET || idx >= NEAR_RADII.length) finish();
        else step();
      }, function () {
        if (seq !== n.seq) return;
        if (idx < NEAR_RADII.length) { step(); return; }
        n.items = [];
        n.label = '';
        n.status = 'failed';
        render();
      });
    };
    step();
  }

  function loadNearby() {
    var n = state.nearby;
    if (!navigator.geolocation) {
      n.status = 'unsupported';
      render();
      return;
    }
    var seq = ++n.seq;
    n.status = 'loading';
    n.items = [];
    n.label = '';
    render();
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (seq !== n.seq) return;
      fetchNearby(seq, pos.coords.latitude, pos.coords.longitude);
    }, function (err) {
      if (seq !== n.seq) return;
      n.status = (err && err.code === 1) ? 'denied' : 'failed';
      n.items = [];
      render();
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
  }

  function initNearby() {
    var n = state.nearby;
    if (n.inited) return;
    n.inited = true;
    if (!navigator.geolocation) { n.status = 'unsupported'; return; }
    if (navigator.permissions && navigator.permissions.query) {
      try {
        navigator.permissions.query({ name: 'geolocation' }).then(function (p) {
          if (p.state === 'granted') {
            loadNearby();
          } else {
            n.status = p.state === 'denied' ? 'denied' : 'need';
            render();
          }
          p.onchange = function () {
            if (p.state === 'denied' && (n.status === 'need' || n.status === 'ready' || n.status === 'loading')) {
              n.seq++;
              n.status = 'denied';
              n.items = [];
              render();
            } else if (p.state === 'granted' && n.status === 'need') {
              loadNearby();
            }
          };
        }, function () {
          n.status = 'need';
          render();
        });
        return;
      } catch (e) { /* fall through */ }
    }
    n.status = 'need';
  }

  // ---------------------------------------------------------------- stations: search

  function searchPage(q, offset, mode) {
    var params = { limit: 60, offset: offset, hidebroken: 'true', order: mode === 'tag' ? 'clickcount' : 'votes', reverse: 'true' };
    params[mode === 'tag' ? 'tag' : 'name'] = q;
    return api('/json/stations/search', params, 180000);
  }

  function runSearch(q) {
    var s = state.search;
    var seq = ++s.seq;
    s.q = q;
    s.results = [];
    s.loading = true;
    s.loadingMore = false;
    s.error = '';
    s.searched = false;
    s.exhausted = false;
    s.cursor = 0;
    s.mode = 'name';
    render();
    searchPage(q, 0, 'name').then(function (raw) {
      var list = cleanStations(raw, 60);
      if (list.length >= 4) return { list: list, mode: 'name' };
      return searchPage(q, 0, 'tag').then(function (raw2) {
        var l2 = cleanStations(raw2, 60);
        return l2.length > list.length ? { list: l2, mode: 'tag' } : { list: list, mode: 'name' };
      }, function () { return { list: list, mode: 'name' }; });
    }).then(function (r) {
      if (seq !== s.seq) return;
      s.mode = r.mode;
      s.results = r.list;
      s.cursor = 60;
      s.exhausted = r.list.length < 60;
      s.loading = false;
      s.searched = true;
      render();
    }, function () {
      if (seq !== s.seq) return;
      s.loading = false;
      s.error = '搜索失败，请检查网络后重试';
      render();
    });
  }

  function searchMore() {
    var s = state.search;
    if (s.loading || s.loadingMore || s.exhausted || !s.q || !s.mode) return;
    s.loadingMore = true;
    render();
    var seq = s.seq, q = s.q, mode = s.mode, offset = s.cursor;
    searchPage(q, offset, mode).then(function (raw) {
      if (seq !== s.seq) return;
      var list = cleanStations(raw, 60);
      var existing = new Set(s.results.map(function (x) { return x.id; }));
      var added = 0;
      list.forEach(function (x) { if (!existing.has(x.id)) { s.results.push(x); existing.add(x.id); added++; } });
      s.cursor = offset + 60;
      if (raw.length < 60) s.exhausted = true;
      if (!added && !s.exhausted) { s.loadingMore = false; searchMore(); return; }
      s.loadingMore = false;
      render();
    }, function () {
      if (seq !== s.seq) return;
      s.loadingMore = false;
      toast('加载更多失败，请检查网络');
      render();
    });
  }

  // ---------------------------------------------------------------- podcasts

  var presetsPromise = null;
  var podEpCache = {};
  var podSearchTimer = 0;
  var jsonpSeq = 0;

  function registerPods(list) {
    var m = state.pod.byId;
    for (var i = 0; i < list.length; i++) {
      var c = normalizeChannel(list[i]);
      m.set(c.id, c);
    }
  }

  function normalizeChannel(raw) {
    raw = raw || {};
    var title = String(raw.title || '').trim();
    var feed = String(raw.feedUrl || '').trim();
    var id = String(raw.id || '').trim();
    if (!id) id = 'pod_' + hash32(title + '|' + feed + '|' + (raw.itunesId || ''));
    return {
      id: id,
      title: title || '未命名节目',
      author: String(raw.author || '').trim(),
      artworkUrl: raw.artworkUrl || '',
      feedUrl: feed,
      category: String(raw.category || ''),
      description: String(raw.description || ''),
      episodeCount: Number(raw.episodeCount) || 0,
      itunesId: Number(raw.itunesId) || 0,
      altFeeds: asArray(raw.altFeeds).slice(),
      isGlobal: !!raw.isGlobal,
      titleEn: String(raw.titleEn || ''),
      descriptionEn: String(raw.descriptionEn || '')
    };
  }

  function ensurePresets() {
    var p = state.pod;
    if (p.presetsLoaded) return Promise.resolve();
    if (presetsPromise) return presetsPromise;
    p.presetLoading = true;
    p.presetError = '';
    presetsPromise = fetch('podcasts.json', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('http');
      return r.json();
    }).then(function (list) {
      p.presets = asArray(list).map(normalizeChannel);
      registerPods(p.presets);
      p.presetsLoaded = true;
      p.presetLoading = false;
      render();
    }, function () {
      p.presetLoading = false;
      p.presetError = '精选播客列表加载失败，请检查网络后重试';
      presetsPromise = null;
      render();
    });
    return presetsPromise;
  }

  function catMatch(c, key) {
    var cats = String(c.category || '').split(',');
    for (var i = 0; i < cats.length; i++) if (cats[i].trim() === key) return true;
    return key === 'global' && !!c.isGlobal;
  }

  function podMatches(c, q) {
    var needle = q.toLowerCase();
    var hay = [c.title, c.author, c.titleEn, c.description, c.descriptionEn, c.category].join(' ').toLowerCase();
    return hay.indexOf(needle) >= 0;
  }

  function isSub(id) {
    var subs = state.pod.subs;
    for (var i = 0; i < subs.length; i++) if (subs[i].id === id) return true;
    return false;
  }

  function toggleSub(ch) {
    if (!ch) return;
    var subs = state.pod.subs;
    var idx = -1;
    for (var i = 0; i < subs.length; i++) if (subs[i].id === ch.id) { idx = i; break; }
    if (idx >= 0) {
      subs.splice(idx, 1);
      toast('已取消订阅「' + ch.title + '」');
    } else {
      subs.unshift(ch);
      toast('已订阅「' + ch.title + '」');
    }
    store.set(K.pods, subs);
    render();
  }

  function itunesJsonp(path, params, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var cbName = '__airwaveItunes' + (++jsonpSeq);
      var script = document.createElement('script');
      var done = false;
      var timer = setTimeout(function () { finish(new Error('timeout')); }, timeoutMs || 12000);
      function finish(err, data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
        if (err) reject(err); else resolve(data);
      }
      window[cbName] = function (data) { finish(null, data); };
      script.onerror = function () { finish(new Error('jsonp')); };
      var p = {};
      for (var k in params) if (Object.prototype.hasOwnProperty.call(params, k)) p[k] = params[k];
      p.callback = cbName;
      script.src = ITUNES + path + '?' + new URLSearchParams(p).toString();
      document.head.appendChild(script);
    });
  }

  function channelFromItunes(r) {
    var title = String(r.collectionName || r.trackName || '').trim();
    return normalizeChannel({
      id: r.collectionId ? ('it_' + r.collectionId) : '',
      itunesId: r.collectionId || r.trackId || 0,
      title: title,
      author: r.artistName || '',
      artworkUrl: r.artworkUrl600 || r.artworkUrl100 || r.artworkUrl60 || '',
      feedUrl: r.feedUrl || '',
      category: r.primaryGenreName || '',
      episodeCount: r.trackCount || 0
    });
  }

  function runPodcastSearch(q) {
    var p = state.pod;
    var seq = ++p.seq;
    p.searching = true;
    p.searchError = '';
    render();
    itunesJsonp('/search', { term: q, entity: 'podcast', limit: 35 }, 12000).then(function (data) {
      return (data && data.results) || [];
    }, function () { return null; }).then(function (rows) {
      if (seq !== p.seq) return;
      if (rows === null) {
        p.searching = false;
        p.searched = true;
        p.searchError = '搜索失败，请检查网络后重试';
        p.searchResults = [];
        render();
        return;
      }
      var out = [];
      var seen = {};
      p.presets.forEach(function (c) {
        if (podMatches(c, q)) { out.push(c); seen[c.title.toLowerCase()] = 1; }
      });
      rows.forEach(function (r) {
        var c = channelFromItunes(r);
        if (!c.title || (!c.feedUrl && !c.itunesId)) return;
        var key = c.title.toLowerCase();
        if (seen[key]) return;
        seen[key] = 1;
        out.push(c);
      });
      registerPods(out);
      p.searchResults = out;
      p.searching = false;
      p.searched = true;
      p.searchError = '';
      render();
    });
  }

  function fmtHms(sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    function pad(n) { return n < 10 ? '0' + n : '' + n; }
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  }

  function fmtDuration(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (s.indexOf(':') >= 0) {
      var parts = s.split(':');
      var sec = 0, ok = true;
      for (var i = 0; i < parts.length; i++) {
        var n = Number(parts[i]);
        if (!isFinite(n)) { ok = false; break; }
        sec = sec * 60 + n;
      }
      return ok ? fmtHms(sec) : s;
    }
    var num = Number(s);
    return isFinite(num) && num > 0 ? fmtHms(num) : '';
  }

  function fmtDate(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    var d = new Date(s);
    if (isNaN(d.getTime())) return s.slice(0, 10);
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  function textOfTag(el, tag) {
    try {
      var n = el.getElementsByTagName(tag);
      return n.length ? String(n[0].textContent || '').trim() : '';
    } catch (e) { return ''; }
  }

  function parseRss(text, ch) {
    var doc;
    try { doc = new DOMParser().parseFromString(text, 'text/xml'); } catch (e) { return []; }
    if (!doc || !doc.getElementsByTagName) return [];
    if (doc.getElementsByTagName('parsererror').length) return [];
    var items = doc.getElementsByTagName('item');
    var eps = [];
    for (var i = 0; i < items.length && eps.length < 150; i++) {
      var it = items[i];
      var title = textOfTag(it, 'title');
      if (!title) continue;
      var audio = '';
      var enc = it.getElementsByTagName('enclosure')[0];
      if (enc) audio = enc.getAttribute('url') || '';
      if (!audio) {
        var mc = it.getElementsByTagName('media:content')[0];
        if (mc) audio = mc.getAttribute('url') || '';
      }
      if (!audio) continue;
      var dur = fmtDuration(textOfTag(it, 'itunes:duration') || textOfTag(it, 'duration'));
      var date = fmtDate(textOfTag(it, 'pubDate') || textOfTag(it, 'dc:date'));
      var desc = stripTags(textOfTag(it, 'itunes:summary') || textOfTag(it, 'description') || textOfTag(it, 'content:encoded'));
      var img = '';
      var ie = it.getElementsByTagName('itunes:image')[0];
      if (ie) img = ie.getAttribute('href') || ie.getAttribute('url') || '';
      eps.push({ title: title, audioUrl: audio, pubDate: date, duration: dur, description: desc.slice(0, 500), artworkUrl: img || ch.artworkUrl || '' });
    }
    return eps;
  }

  function tryRss(url, ch) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 8000);
    return fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*' },
      cache: 'no-store'
    }).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('http ' + r.status);
      return r.text();
    }).then(function (txt) {
      return parseRss(txt, ch);
    }).catch(function () {
      clearTimeout(timer);
      return [];
    });
  }

  function fetchItunesEpisodes(ch) {
    var idPromise;
    if (ch.itunesId) {
      idPromise = Promise.resolve(ch.itunesId);
    } else {
      idPromise = itunesJsonp('/search', { term: ch.title, entity: 'podcast', limit: 1 }, 10000).then(function (data) {
        var rows = (data && data.results) || [];
        return rows.length && rows[0].collectionId ? rows[0].collectionId : 0;
      }, function () { return 0; });
    }
    return idPromise.then(function (id) {
      if (!id) return [];
      return itunesJsonp('/lookup', { id: id, entity: 'podcastEpisode', limit: 100 }, 12000).then(function (data) {
        var rows = (data && data.results) || [];
        var eps = [];
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (!r) continue;
          var isEp = r.wrapperType === 'podcastEpisode' || r.kind === 'podcast-episode' || r.episodeUrl || (r.kind === 'podcast-episode');
          if (!isEp) continue;
          var audio = r.episodeUrl || r.previewUrl || '';
          var title = r.trackName || '';
          if (!audio || !title) continue;
          var dur = r.trackTimeMillis ? fmtHms(r.trackTimeMillis / 1000) : '';
          eps.push({
            title: title,
            audioUrl: audio,
            pubDate: fmtDate(r.releaseDate || ''),
            duration: dur,
            description: stripTags(r.description || r.shortDescription || '').slice(0, 500),
            artworkUrl: r.artworkUrl600 || r.artworkUrl160 || r.artworkUrl100 || ch.artworkUrl || ''
          });
        }
        return eps;
      }, function () { return []; });
    }, function () { return []; });
  }

  function fetchEpisodesFor(ch) {
    var urls = [];
    function push(u) {
      u = String(u || '').trim();
      if (!u) return;
      if (location.protocol === 'https:' && /^http:\/\//i.test(u)) {
        var up = 'https://' + u.slice(7);
        if (urls.indexOf(up) < 0) urls.push(up);
      }
      if (urls.indexOf(u) < 0) urls.push(u);
    }
    push(ch.feedUrl);
    asArray(ch.altFeeds).forEach(push);
    var i = 0;
    function next() {
      if (i >= urls.length) return Promise.resolve(null);
      var u = urls[i++];
      return tryRss(u, ch).then(function (eps) {
        if (eps && eps.length) return { episodes: eps, source: 'rss' };
        return next();
      });
    }
    return next().then(function (r) {
      if (r) return r;
      return fetchItunesEpisodes(ch).then(function (eps) { return { episodes: eps, source: 'itunes' }; });
    });
  }

  function episodeStation(ch, ep) {
    return {
      id: 'ep_' + hash32(ch.id + '|' + ep.audioUrl + '|' + ep.title),
      name: ep.title,
      url: ep.audioUrl,
      altUrl: '',
      favicon: ep.artworkUrl || ch.artworkUrl || '',
      country: '播客',
      countryCode: 'POD',
      language: '',
      tags: ch.title,
      votes: 0,
      bitrate: 0,
      codec: '',
      homepage: '',
      kind: 'podcast',
      channel: ch.title,
      duration: ep.duration || '',
      description: ep.description || ''
    };
  }

  function openPod(ch) {
    ch = normalizeChannel(ch);
    var p = state.pod;
    p.detail = ch;
    p.detailError = '';
    p.detailSource = '';
    var seq = ++p.detailSeq;
    var key = (ch.feedUrl || '') + '|' + (ch.itunesId || '');
    var cached = podEpCache[ch.id];
    if (cached && cached.key === key && Date.now() - cached.at < 600000) {
      p.detailEpisodes = cached.episodes;
      p.detailStations = cached.stations;
      p.detailSource = cached.source;
      p.detailLoading = false;
      registerAll(cached.stations);
      render();
      return;
    }
    p.detailEpisodes = [];
    p.detailStations = [];
    p.detailLoading = true;
    render();
    fetchEpisodesFor(ch).then(function (res) {
      if (seq !== p.detailSeq) return;
      var eps = asArray(res.episodes);
      var stations = eps.map(function (ep) { return episodeStation(ch, ep); });
      p.detailEpisodes = eps;
      p.detailStations = stations;
      p.detailSource = res.source || '';
      p.detailLoading = false;
      registerAll(stations);
      if (eps.length) podEpCache[ch.id] = { at: Date.now(), key: key, episodes: eps, stations: stations, source: p.detailSource };
      render();
    }, function () {
      if (seq !== p.detailSeq) return;
      p.detailLoading = false;
      p.detailError = '单集列表加载失败，请检查网络后重试';
      render();
    });
  }

  function closePod() {
    var p = state.pod;
    if (!p.detail) return;
    p.detail = null;
    p.detailSeq++;
    p.detailEpisodes = [];
    p.detailStations = [];
    p.detailLoading = false;
    p.detailError = '';
  }

  function onPodSearchInput(value) {
    var p = state.pod;
    p.q = value;
    clearTimeout(podSearchTimer);
    p.seq++;
    var q = value.trim();
    if (!q) {
      p.searchResults = [];
      p.searching = false;
      p.searchError = '';
      p.searched = false;
      render();
      return;
    }
    p.searching = true;
    p.searchError = '';
    render();
    podSearchTimer = setTimeout(function () { runPodcastSearch(q); }, 380);
  }

  // ---------------------------------------------------------------- playback ownership (multi-tab)

  // 同一个浏览器里如果开着两个 AirWave 页面（例如一个标签页 + 一个安装的 PWA 窗口），
  // 两路不同电台同时播放会叠成完全糊掉的声音。这里用 BroadcastChannel 做互斥：
  // 新开始播放的页面通知其他页面暂停，只留一路。
  var tabId = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  var playBus = ('BroadcastChannel' in window) ? new BroadcastChannel('airwave-web-playback') : null;

  function claimPlayback() {
    if (!playBus) return;
    try { playBus.postMessage({ type: 'play', tab: tabId }); } catch (e) { /* noop */ }
  }

  if (playBus) {
    playBus.onmessage = function (ev) {
      var d = ev.data || {};
      if (d.type !== 'play' || d.tab === tabId) return;
      if (!state.current) return;
      if (state.status !== 'playing' && state.status !== 'buffering') return;
      switching = false;
      streamSeq++;
      clearTimeout(bufferTimer);
      try { audio.pause(); } catch (e) { /* noop */ }
      state.status = 'paused';
      render();
      updateMediaPlaybackState();
    };
  }

  // ---------------------------------------------------------------- audio player

  var audio = $('#audio');
  audio.preload = 'none';
  audio.volume = state.volume;
  audio.muted = state.volume === 0;
  audio.defaultPlaybackRate = 1;
  audio.playbackRate = 1;

  var switching = false;
  var streamSeq = 0;
  var altTried = false;
  var bufferTimer = 0;
  var sleepTicker = 0;
  var toastTimer = 0;
  var searchTimer = 0;
  var mutedVolume = state.volume > 0 ? state.volume : 0.8;
  var deferredPrompt = null;

  function toast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-on'); }, 2600);
  }

  function setStatus(status) {
    state.status = status;
    if (status !== 'buffering') clearTimeout(bufferTimer);
    render();
  }

  function startStream(rawUrl) {
    var url = rawUrl;
    // https 页面放 http 流会被浏览器按混合内容拦掉，先试同域 https 升级
    if (location.protocol === 'https:' && /^http:\/\//i.test(url)) url = 'https://' + url.slice(7);
    var mySeq = ++streamSeq;
    switching = true;
    clearTimeout(bufferTimer);
    bufferTimer = setTimeout(function () {
      if (mySeq === streamSeq && state.status === 'buffering') handleStreamFailure();
    }, 14000);
    try { audio.pause(); } catch (e) { /* noop */ }
    // 有些浏览器扩展/旧会话会留下非 1 的播放速率，这里每次起新流都归位
    audio.defaultPlaybackRate = 1;
    audio.playbackRate = 1;
    audio.src = url;
    audio.load();
    var p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(function (err) {
        if (mySeq !== streamSeq) return;
        if (!err || err.name === 'AbortError') return;
        // 不是流坏了，是浏览器拦了「非用户手势触发的播放」：退成已暂停，别报错吓人
        if (err.name === 'NotAllowedError') {
          clearTimeout(bufferTimer);
          switching = false;
          if (state.status === 'buffering') { state.status = 'paused'; render(); }
          toast('点一下播放键开始播放');
          return;
        }
        if (state.status === 'buffering') handleStreamFailure();
      });
    }
  }

  function handleStreamFailure() {
    var s = state.current;
    if (!s) return;
    if (!altTried && s.altUrl) {
      altTried = true;
      startStream(s.altUrl);
      return;
    }
    clearTimeout(bufferTimer);
    switching = false;
    setStatus('error');
    var what = s.kind === 'podcast' ? '这一集' : '「' + s.name + '」';
    toast(what + '连不上，换一个试试');
  }

  function playStation(s) {
    if (!s || !s.url) { toast('这个电台没有可用的流地址'); return; }
    if (state.current && state.current.id === s.id) { togglePlay(); return; }
    closeSleepPop();
    state.current = s;
    addRecent(s);
    reportClick(s.id);
    altTried = false;
    state.status = 'buffering';
    claimPlayback();
    startStream(s.url);
    updateMediaSession(s);
    render();
  }

  function togglePlay() {
    var s = state.current;
    if (!s) return;
    if (state.status === 'playing' || state.status === 'buffering') {
      switching = false;
      streamSeq++;
      clearTimeout(bufferTimer);
      audio.pause();
      state.status = 'paused';
      render();
      updateMediaPlaybackState();
    } else if (state.status === 'error') {
      altTried = false;
      state.status = 'buffering';
      startStream(s.url);
      render();
    } else {
      switching = false;
      state.status = 'buffering';
      claimPlayback();
      if (!audio.getAttribute('src')) {
        startStream(s.url);
      } else {
        audio.playbackRate = 1;
        var p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(function () { /* error event handles it */ });
      }
      render();
    }
  }

  function stopPlayback() {
    switching = true;
    streamSeq++;
    clearTimeout(bufferTimer);
    try {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    } catch (e) { /* noop */ }
    switching = false;
    state.current = null;
    state.status = 'idle';
    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } catch (e) { /* noop */ }
    }
    render();
  }

  audio.addEventListener('playing', function () {
    switching = false;
    clearTimeout(bufferTimer);
    if (state.status !== 'playing') {
      state.status = 'playing';
      render();
      updateMediaPlaybackState();
    }
  });
  audio.addEventListener('waiting', function () {
    if (state.current && state.status === 'playing') {
      state.status = 'buffering';
      render();
      updateMediaPlaybackState();
    }
  });
  audio.addEventListener('pause', function () {
    if (switching || !state.current) return;
    if (state.status === 'playing' || state.status === 'buffering') {
      state.status = 'paused';
      render();
      updateMediaPlaybackState();
    }
  });
  audio.addEventListener('ended', function () {
    if (!state.current) return;
    state.status = 'paused';
    render();
    updateMediaPlaybackState();
  });
  audio.addEventListener('error', function () {
    if (!state.current || state.status === 'error') return;
    handleStreamFailure();
  });

  function setVolume(v) {
    state.volume = clamp(v, 0, 1);
    audio.volume = state.volume;
    audio.muted = state.volume === 0;
    store.set(K.volume, state.volume);
    var vol = $('#vol');
    if (vol && document.activeElement !== vol) vol.value = Math.round(state.volume * 100);
    var npVol = $('#np-vol');
    if (npVol && document.activeElement !== npVol) npVol.value = Math.round(state.volume * 100);
    var mute = $('#p-mute');
    if (mute) mute.classList.toggle('is-muted', state.volume === 0);
    var npMute = $('#np-mute');
    if (npMute) npMute.classList.toggle('is-muted', state.volume === 0);
  }

  function updateMediaSession(s) {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    try {
      var art = [];
      if (s.favicon) art.push({ src: s.favicon, sizes: '256x256' });
      art.push({ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' });
      navigator.mediaSession.metadata = new MediaMetadata({
        title: s.name || 'AirWave',
        artist: s.kind === 'podcast' ? ('播客 · ' + (s.channel || 'AirWave')) : ([s.country, s.codec].filter(Boolean).join(' · ') || 'AirWave 网络电台'),
        album: s.kind === 'podcast' ? (s.channel || 'AirWave') : 'AirWave',
        artwork: art
      });
    } catch (e) { /* noop */ }
  }

  function updateMediaPlaybackState() {
    if (!state.current || !('mediaSession' in navigator)) return;
    try { navigator.mediaSession.playbackState = state.status === 'playing' ? 'playing' : 'paused'; } catch (e) { /* noop */ }
  }

  function setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', function () { togglePlay(); });
      navigator.mediaSession.setActionHandler('pause', function () { togglePlay(); });
      navigator.mediaSession.setActionHandler('stop', function () { stopPlayback(); });
    } catch (e) { /* noop */ }
  }

  // ---------------------------------------------------------------- sleep timer

  function closeSleepPop() {
    var pop = $('#sleepPop');
    if (pop) pop.classList.remove('is-open');
    var nps = $('#npSleep');
    if (nps) nps.hidden = true;
  }

  function setSleep(minutes) {
    closeSleepPop();
    if (!minutes) {
      state.sleepUntil = 0;
      toast('已关闭睡眠定时');
    } else {
      state.sleepUntil = Date.now() + minutes * 60000;
      toast(minutes + ' 分钟后自动暂停');
    }
    updateSleepUi();
    ensureSleepTicker();
  }

  function updateSleepUi() {
    var active = state.sleepUntil && state.sleepUntil > Date.now();
    var text = '';
    if (active) {
      var left = Math.max(0, Math.round((state.sleepUntil - Date.now()) / 1000));
      var m = Math.floor(left / 60);
      var sec = left % 60;
      text = m + ':' + (sec < 10 ? '0' : '') + sec;
    }
    var label = $('#p-sleep-label');
    var btn = $('#p-sleep');
    if (label && btn) {
      label.textContent = text;
      btn.classList.toggle('is-on', !!active);
    }
    var npl = $('#np-sleep-label');
    var npb = $('#np-sleep');
    if (npl && npb) {
      npl.textContent = text ? ' ' + text : '';
      npb.classList.toggle('is-on', !!active);
    }
  }

  function ensureSleepTicker() {
    if (sleepTicker) return;
    sleepTicker = setInterval(function () {
      if (!state.sleepUntil) {
        clearInterval(sleepTicker);
        sleepTicker = 0;
        updateSleepUi();
        return;
      }
      if (Date.now() >= state.sleepUntil) {
        state.sleepUntil = 0;
        clearInterval(sleepTicker);
        sleepTicker = 0;
        if (state.current && (state.status === 'playing' || state.status === 'buffering')) {
          switching = false;
          audio.pause();
          state.status = 'paused';
          render();
        }
        toast('睡眠定时到，已暂停播放');
        updateSleepUi();
        return;
      }
      updateSleepUi();
    }, 1000);
  }

  // ---------------------------------------------------------------- favorites / recents

  function isFav(id) {
    for (var i = 0; i < state.favorites.length; i++) if (state.favorites[i].id === id) return true;
    return false;
  }

  function toggleFav(id) {
    var s = state.byId.get(id) || (state.current && state.current.id === id ? state.current : null);
    if (!s) {
      for (var k = 0; k < state.favorites.length; k++) if (state.favorites[k].id === id) { s = state.favorites[k]; break; }
    }
    if (!s) return;
    var idx = -1;
    for (var i = 0; i < state.favorites.length; i++) if (state.favorites[i].id === id) { idx = i; break; }
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
      toast('已取消收藏');
    } else {
      state.favorites.unshift(s);
      toast('已收藏「' + s.name + '」');
    }
    store.set(K.fav, state.favorites);
    render();
  }

  function addRecent(s) {
    state.recents = state.recents.filter(function (r) { return r.id !== s.id; });
    state.recents.unshift(s);
    if (state.recents.length > 30) state.recents.length = 30;
    store.set(K.recent, state.recents);
  }

  // ---------------------------------------------------------------- html builders

  function artHtml(s, hue) {
    var letter = String(s.name || '?').trim().charAt(0).toUpperCase() || '?';
    var img = s.favicon
      ? '<img src="' + esc(s.favicon) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
      : '';
    return '<span class="art" style="--h:' + hue + '"><span class="art-letter">' + esc(letter) + '</span>' + img + '</span>';
  }

  function registerAll(list) {
    for (var i = 0; i < list.length; i++) state.byId.set(list[i].id, list[i]);
  }

  function stationMeta(s) {
    if (s.kind === 'podcast') return ['播客', s.channel, s.duration].filter(Boolean).join(' · ');
    var tags = s.tags ? s.tags.split(',').slice(0, 3).join(', ') : '';
    return [s.country, tags].filter(Boolean).join(' · ') || '网络电台';
  }

  function cardHtml(s) {
    var cur = !!(state.current && state.current.id === s.id);
    var fav = isFav(s.id);
    var playing = cur && state.status === 'playing';
    var tag = s.tags ? s.tags.split(',')[0].trim() : '';
    var meta = [s.country, tag].filter(Boolean).join(' · ') || '网络电台';
    return '<article class="card' + (cur ? ' is-current' : '') + '" data-station="' + esc(s.id) + '">'
      + '<div class="card-art">' + artHtml(s, hueOf(s.name))
      + '<span class="card-eq' + (playing ? ' is-on' : '') + '" aria-hidden="true"><i></i><i></i><i></i></span>'
      + '<button class="icon-btn card-fav' + (fav ? ' is-on' : '') + '" type="button" data-fav="' + esc(s.id) + '" aria-label="' + (fav ? '取消收藏' : '收藏') + '" title="' + (fav ? '取消收藏' : '收藏') + '">' + (fav ? ICON.heartFill : ICON.heart) + '</button>'
      + '<button class="card-play" type="button" data-play="' + esc(s.id) + '" aria-label="' + (playing ? '暂停' : '播放') + '">' + (playing ? ICON.pause : ICON.play) + '</button>'
      + '</div>'
      + '<div class="card-body">'
      + '<h3 class="card-name" title="' + esc(s.name) + '">' + esc(s.name) + '</h3>'
      + '<p class="card-meta">' + esc(meta) + '</p>'
      + '<p class="card-foot">'
      + (s.bitrate ? '<span class="kbps">' + s.bitrate + ' kbps</span>' : '')
      + (s.codec ? '<span class="codec">' + esc(s.codec) + '</span>' : '')
      + '</p></div></article>';
  }

  function nearbyCardHtml(s) {
    var cur = !!(state.current && state.current.id === s.id);
    var fav = isFav(s.id);
    var playing = cur && state.status === 'playing';
    var tag = s.tags ? s.tags.split(',')[0].trim() : '';
    var meta = [s.country, tag].filter(Boolean).join(' · ') || '网络电台';
    var dist = nearDistText(s.distanceKm);
    return '<article class="card near-card' + (cur ? ' is-current' : '') + '" data-station="' + esc(s.id) + '">'
      + '<div class="card-art">' + artHtml(s, hueOf(s.name))
      + '<span class="card-eq' + (playing ? ' is-on' : '') + '" aria-hidden="true"><i></i><i></i><i></i></span>'
      + (dist ? '<span class="near-dist">' + esc(dist) + '</span>' : '')
      + '<button class="icon-btn card-fav' + (fav ? ' is-on' : '') + '" type="button" data-fav="' + esc(s.id) + '" aria-label="' + (fav ? '取消收藏' : '收藏') + '" title="' + (fav ? '取消收藏' : '收藏') + '">' + (fav ? ICON.heartFill : ICON.heart) + '</button>'
      + '<button class="card-play" type="button" data-play="' + esc(s.id) + '" aria-label="' + (playing ? '暂停' : '播放') + '">' + (playing ? ICON.pause : ICON.play) + '</button>'
      + '</div>'
      + '<div class="card-body">'
      + '<h3 class="card-name" title="' + esc(s.name) + '">' + esc(s.name) + '</h3>'
      + '<p class="card-meta">' + esc(meta) + '</p>'
      + '</div></article>';
  }

  function renderNearbySection() {
    var n = state.nearby;
    var sub = n.label || '按你当前位置由近到远推荐';
    var retry = (n.status === 'denied' || n.status === 'failed' || n.status === 'empty')
      ? '<button class="nearby-retry" type="button" data-nearby="retry">重试</button>' : '';
    var body = '';
    if (n.status === 'checking') {
      body = '<div class="nearby-box"><span class="nearby-spin" aria-hidden="true"></span><p>正在确认定位状态…</p></div>';
    } else if (n.status === 'need') {
      body = '<div class="nearby-box"><p>授权定位后即可看到你身边的电台</p>'
        + '<button class="btn primary nearby-btn" type="button" data-nearby="enable">'
        + '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s6.5-5.4 6.5-10.5a6.5 6.5 0 1 0-13 0C5.5 15.6 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.4"/></svg>'
        + '开启定位</button></div>';
    } else if (n.status === 'loading') {
      body = '<div class="nearby-box"><span class="nearby-spin" aria-hidden="true"></span><p>正在寻找附近的电台…</p></div>';
    } else if (n.status === 'denied') {
      body = '<div class="nearby-box"><p class="nearby-err">未获得定位权限，可在浏览器地址栏的站点设置里允许定位后再试</p></div>';
    } else if (n.status === 'unsupported') {
      body = '<div class="nearby-box"><p>这台浏览器不支持定位，先用下面的全部电台吧</p></div>';
    } else if (n.status === 'failed') {
      body = '<div class="nearby-box"><p class="nearby-err">暂时连不上电台目录，请检查网络后重试</p></div>';
    } else if (n.status === 'empty') {
      body = '<div class="nearby-box"><p>附近暂无带位置信息的电台</p></div>';
    } else if (n.status === 'ready') {
      registerAll(n.items);
      body = '<div class="near-row">' + n.items.slice(0, 24).map(nearbyCardHtml).join('') + '</div>';
    }
    return '<section class="nearby" aria-label="附近电台">'
      + '<div class="section-head nearby-head"><div class="nearby-title"><h2>附近电台</h2>'
      + '<p class="nearby-sub">' + esc(sub) + '</p></div>' + retry + '</div>'
      + body + '</section>';
  }

  function rowHtml(s) {
    var cur = !!(state.current && state.current.id === s.id);
    var fav = isFav(s.id);
    var playing = cur && state.status === 'playing';
    var meta = stationMeta(s);
    return '<li class="row' + (cur ? ' is-current' : '') + '" data-station="' + esc(s.id) + '">'
      + artHtml(s, hueOf(s.name))
      + '<div class="row-main"><p class="row-name">' + esc(s.name) + '</p><p class="row-meta">' + esc(meta) + '</p></div>'
      + (s.bitrate && s.kind !== 'podcast' ? '<span class="row-bitrate">' + s.bitrate + 'k</span>' : '')
      + '<button class="icon-btn row-fav' + (fav ? ' is-on' : '') + '" type="button" data-fav="' + esc(s.id) + '" aria-label="' + (fav ? '取消收藏' : '收藏') + '">' + (fav ? ICON.heartFill : ICON.heart) + '</button>'
      + '<button class="row-play" type="button" data-play="' + esc(s.id) + '" aria-label="' + (playing ? '暂停' : '播放') + '">' + (playing ? ICON.pauseSmall : ICON.playSmall) + '</button>'
      + '</li>';
  }

  function gridHtml(items) {
    registerAll(items);
    return '<div class="grid">' + items.map(cardHtml).join('') + '</div>';
  }

  function rowsHtml(items, compact) {
    registerAll(items);
    return '<ul class="rows' + (compact ? ' compact' : '') + '">' + items.map(rowHtml).join('') + '</ul>';
  }

  function skeletonGrid(n) {
    var out = '<div class="grid">';
    for (var i = 0; i < n; i++) {
      out += '<div class="card sk-card" aria-hidden="true"><div class="sk sk-art"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div></div>';
    }
    return out + '</div>';
  }

  function skeletonList(n) {
    var out = '<div class="rows">';
    for (var i = 0; i < n; i++) {
      out += '<div class="sk-row" aria-hidden="true"><div class="sk sk-art"></div><div class="sk-col"><div class="sk sk-line"></div><div class="sk sk-line"></div></div></div>';
    }
    return out + '</div>';
  }

  function errorHtml(message, kind) {
    return '<div class="error-block"><p>' + esc(message) + '</p><button class="btn" type="button" data-retry="' + kind + '">重试</button></div>';
  }

  function countryLabel(code) {
    var list = state.meta.countries;
    for (var i = 0; i < list.length; i++) if (list[i].code === code) return list[i].name;
    return code;
  }

  // ---- podcast html

  function podCardHtml(ch) {
    var sub = isSub(ch.id);
    return '<article class="pod-card" data-pod="' + esc(ch.id) + '">'
      + '<div class="pod-art">' + artHtml({ name: ch.title, favicon: ch.artworkUrl }, hueOf(ch.title))
      + '<button class="pod-sub' + (sub ? ' is-on' : '') + '" type="button" data-sub="' + esc(ch.id) + '" aria-label="' + (sub ? '取消订阅' : '订阅') + '" title="' + (sub ? '已订阅' : '订阅') + '">' + (sub ? ICON.check : ICON.plus) + '</button>'
      + '</div>'
      + '<h3 class="pod-name" title="' + esc(ch.title) + '">' + esc(ch.title) + '</h3>'
      + '<p class="pod-author">' + esc(ch.author || ch.category || '播客') + '</p>'
      + '</article>';
  }

  function podGridHtml(list) {
    registerPods(list);
    return '<div class="pod-grid">' + list.map(podCardHtml).join('') + '</div>';
  }

  function epRowHtml(st, ep, i) {
    var cur = !!(state.current && state.current.id === st.id);
    var playing = cur && state.status === 'playing';
    var meta = [ep.pubDate, ep.duration].filter(Boolean).join(' · ') || '单集';
    return '<li class="row ep-row' + (cur ? ' is-current' : '') + '" data-station="' + esc(st.id) + '">'
      + '<span class="ep-idx" aria-hidden="true">' + (playing ? '<span class="ep-eq"><i></i><i></i><i></i></span>' : (i + 1)) + '</span>'
      + '<div class="row-main"><p class="row-name">' + esc(st.name) + '</p><p class="row-meta">' + esc(meta) + '</p></div>'
      + '<button class="row-play" type="button" data-play="' + esc(st.id) + '" aria-label="' + (playing ? '暂停' : '播放') + '">' + (playing ? ICON.pauseSmall : ICON.playSmall) + '</button>'
      + '</li>';
  }

  // ---------------------------------------------------------------- skins / now playing

  function skinInfo() { return SKINS[state.skin] || SKINS.vinyl || {}; }

  function sceneHtml(skin) {
    var r = rng(hueOf(skin) * 97 + 101);
    var out = '', i;
    function pct(v) { return (Math.round(v * 1000) / 10) + '%'; }

    if (skin === 'vinyl') {
      out = '<span class="v-glow"></span><span class="v-arc a"></span><span class="v-arc b"></span>';
    } else if (skin === 'cyber') {
      out = '<span class="c-floor"></span><span class="c-sweep"></span>';
    } else if (skin === 'pulse') {
      out = '<span class="p-glow"></span><span class="p-glow b"></span>';
    } else if (skin === 'particle') {
      for (i = 0; i < 22; i++) {
        out += '<i class="ff" style="--x:' + pct(r()) + ';--y:' + pct(r()) + ';--s:' + (2 + Math.round(r() * 4)) + 'px;--d:' + (5 + Math.round(r() * 6)) + 's;--dl:' + (-Math.round(r() * 8)) + 's"></i>';
      }
    } else if (skin === 'cosmos') {
      out = '<span class="cos-neb a"></span><span class="cos-neb b"></span>';
      for (i = 0; i < 44; i++) {
        out += '<i class="star" style="--x:' + pct(r()) + ';--y:' + pct(r()) + ';--s:' + (1 + Math.round(r() * 2)) + 'px;--d:' + (2 + Math.round(r() * 3)) + 's;--dl:' + (-Math.round(r() * 4)) + 's"></i>';
      }
      out += '<span class="meteor"></span>';
    } else if (skin === 'ghibli') {
      var cl = [[6, 40, 1.2], [30, 50, 1.5], [58, 43, 1.1], [82, 50, 1.35], [44, 64, 1.7], [14, 70, 1.5], [72, 70, 1.4]];
      out = '<span class="sun"></span>';
      for (i = 0; i < cl.length; i++) {
        out += '<span class="cloud" style="--x:' + cl[i][0] + '%;--y:' + cl[i][1] + '%;--s:' + cl[i][2] + '"></span>';
      }
    } else if (skin === 'garden') {
      out = '<span class="g-arch"></span><span class="g-leaf l1"></span><span class="g-leaf l2"></span><span class="g-leaf l3"></span><span class="g-ray"></span>';
      for (i = 0; i < 14; i++) {
        out += '<i class="petal" style="--x:' + pct(r()) + ';--d:' + (9 + Math.round(r() * 8)) + 's;--dl:' + (-Math.round(r() * 12)) + 's"></i>';
      }
    } else if (skin === 'rose') {
      out = '<span class="r-planet"></span><span class="r-dune"></span><span class="r-moon"></span>';
      for (i = 0; i < 30; i++) {
        out += '<i class="star" style="--x:' + pct(r()) + ';--y:' + pct(r() * 0.6) + ';--s:' + (1 + Math.round(r() * 2)) + 'px;--d:' + (2 + Math.round(r() * 3)) + 's;--dl:' + (-Math.round(r() * 4)) + 's"></i>';
      }
    } else if (skin === 'porcelain') {
      out = '<span class="por-ring"></span><span class="por-cloud a"></span><span class="por-cloud b"></span><span class="por-cloud c"></span>';
    } else if (skin === 'nightcity') {
      out = '<span class="n-street"></span><span class="n-rain"></span><span class="n-trail a"></span><span class="n-trail b"></span><div class="n-skyline">';
      var xpos = -2;
      while (xpos < 102) {
        var w = 5 + Math.round(r() * 6);
        var h = 12 + Math.round(r() * 26);
        out += '<b style="left:' + xpos + '%;width:' + w + '%;height:' + h + '%"></b>';
        xpos += w + (r() < 0.35 ? 0 : 0.5);
      }
      out += '</div>';
    } else if (skin === 'y2k') {
      out = '<span class="y-pool"></span><span class="y-scan"></span><span class="y-corner a"></span><span class="y-corner b"></span>';
    } else if (skin === 'aquarium') {
      out = '<span class="aq-shaft a"></span><span class="aq-shaft b"></span><span class="aq-shaft c"></span>'
        + '<span class="aq-jelly a"><i></i><i></i><i></i></span><span class="aq-jelly b"><i></i><i></i><i></i></span>';
      for (i = 0; i < 16; i++) {
        out += '<i class="bubble" style="--x:' + pct(r()) + ';--d:' + (7 + Math.round(r() * 9)) + 's;--dl:' + (-Math.round(r() * 12)) + 's;--s:' + (4 + Math.round(r() * 9)) + 'px"></i>';
      }
    } else if (skin === 'neonglass') {
      out = '<span class="ng-glow"></span><span class="ng-mod"><i></i><i></i><i></i></span>';
    }
    return '<div class="sc sc-' + skin + '">' + out + '</div>';
  }

  function applySkin() {
    var np = $('#np');
    if (!np) return;
    var sk = skinInfo();
    np.dataset.skin = state.skin;
    var vars = {
      '--sk-bg': sk.bg, '--sk-surface': sk.surface, '--sk-text': sk.text, '--sk-muted': sk.muted,
      '--sk-outline': sk.outline, '--sk-accent': sk.accent, '--sk-accent2': sk.accentAlt,
      '--sk-tertiary': sk.tertiary, '--sk-on-accent': sk.onAccent,
      '--sk-disc-in': sk.discInner, '--sk-disc-out': sk.discOuter,
      '--sk-lb-top': sk.labelTop, '--sk-lb-bot': sk.labelBottom, '--sk-lb-rim': sk.labelRim,
      '--sk-spindle': sk.spindle, '--sk-metal': sk.metal, '--sk-metal-light': sk.metalLight,
      '--sk-metal-dark': sk.metalDark, '--sk-metal-glow': sk.metalGlow
    };
    var LIGHT = { ghibli: { text: '#10233d', muted: '#3a5872', accent: '#156e91', onAccent: '#f4fbff' } };
    var over = LIGHT[state.skin];
    if (over) {
      vars['--sk-text'] = over.text; vars['--sk-muted'] = over.muted;
      vars['--sk-accent'] = over.accent; vars['--sk-on-accent'] = over.onAccent;
    }
    for (var k in vars) if (vars[k]) np.style.setProperty(k, vars[k]);
    var scene = $('#np-scene');
    if (scene && scene.dataset.skin !== state.skin) {
      scene.dataset.skin = state.skin;
      scene.innerHTML = sceneHtml(state.skin);
    }
    var nm = $('#np-skin-name');
    if (nm) nm.textContent = sk.name || '';
    var dc = $('#np-skin-desc');
    if (dc) dc.textContent = sk.desc || '';
    var btns = document.querySelectorAll('#np-skins [data-skin]');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].dataset.skin === state.skin;
      btns[i].classList.toggle('is-on', on);
      btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }

  function ensureSkinStrip() {
    var box = $('#np-skins');
    if (!box || box.dataset.ready) return;
    box.dataset.ready = '1';
    var html = '';
    for (var i = 0; i < SKIN_IDS.length; i++) {
      var id = SKIN_IDS[i];
      var sk = SKINS[id] || {};
      html += '<button class="skin-btn" type="button" role="option" data-skin="' + id + '" aria-label="' + esc(sk.name || id) + '">'
        + '<img src="skins/' + id + '.webp" alt="" loading="lazy" draggable="false">'
        + '<span>' + esc(sk.name || id) + '</span></button>';
    }
    box.innerHTML = html;
  }

  function setSkin(id) {
    if (!SKINS[id]) return;
    state.skin = id;
    store.set(K.skin, id);
    applySkin();
    var sk = skinInfo();
    toast('唱机皮肤：' + (sk.name || id));
  }

  function openNp() {
    state.npOpen = true;
    var pop = $('#sleepPop');
    if (pop) pop.classList.remove('is-open');
    var inner = document.querySelector('.np-inner');
    if (inner) inner.scrollTop = 0;
    render();
  }

  function closeNp() {
    state.npOpen = false;
    var nps = $('#npSleep');
    if (nps) nps.hidden = true;
    render();
  }

  function renderNowPlaying() {
    var np = $('#np');
    if (!np) return;
    if (!state.npOpen) {
      np.hidden = true;
      document.body.classList.remove('np-open');
      var ob0 = $('#openNpBtn');
      if (ob0) ob0.classList.remove('is-active');
      return;
    }
    np.hidden = false;
    document.body.classList.add('np-open');
    ensureSkinStrip();
    applySkin();
    var s = state.current;
    np.classList.toggle('is-playing', !!(s && state.status === 'playing'));
    var label = $('#np-label');
    if (s) {
      var key = s.id + '|' + (s.favicon || '') + '|' + (s.kind || '');
      if (label.dataset.key !== key) {
        label.dataset.key = key;
        label.innerHTML = artHtml(s, hueOf(s.name));
      }
      $('#np-name').textContent = s.name;
      var badge = $('#np-badge');
      badge.style.display = '';
      if (s.kind === 'podcast') { badge.classList.add('is-pod'); badge.innerHTML = '<i></i>单集'; }
      else { badge.classList.remove('is-pod'); badge.innerHTML = '<i></i>LIVE'; }
      var mt = s.kind === 'podcast'
        ? ['播客', s.channel].filter(Boolean).join(' · ')
        : [s.country, s.bitrate ? s.bitrate + ' kbps' : '', s.codec].filter(Boolean).join(' · ');
      $('#np-metatext').textContent = mt || '网络电台';
      $('#np-status').textContent = state.status === 'buffering' ? '正在连接…'
        : state.status === 'paused' ? '已暂停'
          : state.status === 'error' ? '连不上，点播放键重试'
            : '';
    } else {
      if (label.dataset.key !== 'idle') {
        label.dataset.key = 'idle';
        label.innerHTML = '<span class="art" style="--h:212"><span class="art-letter">A</span></span>';
      }
      $('#np-name').textContent = '还没开始播放';
      $('#np-badge').style.display = 'none';
      $('#np-metatext').textContent = '';
      $('#np-status').textContent = '点底部任意电台或播客单集，也可以先挑一款唱机皮肤看看。';
    }
    var npPlay = $('#np-play');
    var pk = (state.status === 'playing' || state.status === 'buffering') ? 'pause' : 'play';
    if (npPlay.dataset.k !== pk) {
      npPlay.dataset.k = pk;
      npPlay.innerHTML = pk === 'pause' ? ICON.pauseBig : ICON.playBig;
      npPlay.setAttribute('aria-label', pk === 'pause' ? '暂停' : '播放');
    }
    npPlay.style.opacity = s ? '' : '.4';
    var nf = $('#np-fav');
    if (nf) {
      var fav = !!(s && isFav(s.id));
      nf.classList.toggle('is-on', fav);
      nf.style.opacity = s ? '' : '.4';
      nf.innerHTML = fav ? ICON.heartBigFill : ICON.heartBig;
    }
    var vol = $('#np-vol');
    if (vol && document.activeElement !== vol) vol.value = Math.round(state.volume * 100);
    var nmute = $('#np-mute');
    if (nmute) nmute.classList.toggle('is-muted', state.volume === 0);
    var ob = $('#openNpBtn');
    if (ob) ob.classList.add('is-active');
    if (np.dataset.scrolled !== state.skin) {
      np.dataset.scrolled = state.skin;
      var strip = $('#np-skins');
      var activeThumb = strip ? strip.querySelector('.skin-btn.is-on') : null;
      if (strip && activeThumb) {
        // 只横向滚动缩略图条；scrollIntoView 会把整个唱机面板竖向滚走
        var sr = strip.getBoundingClientRect();
        var ar = activeThumb.getBoundingClientRect();
        strip.scrollLeft = Math.max(0, strip.scrollLeft + (ar.left - sr.left) - (strip.clientWidth - ar.width) / 2);
      }
    }
  }

  // ---------------------------------------------------------------- views

  function renderNav() {
    var nodes = document.querySelectorAll('[data-nav]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.classList.contains('brand')) continue;
      var on = el.dataset.nav === state.view;
      el.classList.toggle('is-active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    }
    var titles = { discover: '发现', search: '搜索', favorites: '收藏', podcasts: '播客' };
    var t = $('#topTitle');
    if (t) t.textContent = titles[state.view] || '发现';
    var inp = $('#searchInput');
    if (inp) {
      var ph = state.view === 'podcasts' ? '搜索播客节目、主播' : '搜索电台、流派或国家';
      if (inp.placeholder !== ph) inp.placeholder = ph;
    }
  }

  function renderDiscover() {
    var b = state.browse;
    var m = state.meta;
    var tag = b.tag, country = b.country;

    var chips = '<button class="chip' + (!tag ? ' is-on' : '') + '" type="button" data-tag="">全部</button>'
      + m.tags.map(function (t) {
        return '<button class="chip' + (tag === t.name ? ' is-on' : '') + '" type="button" data-tag="' + esc(t.name) + '">' + esc(t.name) + '</button>';
      }).join('');

    var opts = '<option value="">全部国家</option>' + m.countries.map(function (c) {
      return '<option value="' + esc(c.code) + '"' + (country === c.code ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');

    var sortDefs = [['votes', '按投票'], ['clickcount', '按收听'], ['bitrate', '按码率']];
    var sortOpts = sortDefs.map(function (x) {
      return '<option value="' + x[0] + '"' + (b.sort === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
    }).join('');

    var filtering = !!(tag || country);
    var title = filtering ? [tag ? '#' + tag : '', country ? countryLabel(country) : ''].filter(Boolean).join(' · ') : '全部电台';

    var body;
    if (b.loading && !b.items.length) {
      body = '<div class="section-head"><h2>全部电台</h2><span class="muted">正在加载…</span></div>' + skeletonGrid(12);
    } else if (b.error && !b.items.length) {
      body = errorHtml(b.error, 'browse');
    } else if (!b.items.length) {
      body = '<div class="empty"><h2>没有找到电台</h2><p>换一个标签或国家试试</p></div>';
    } else {
      var countText = b.loading ? '正在加载…'
        : '已加载 ' + b.items.length + ' 个' + (b.exhausted ? ' · 全部在这里了' : '');
      body = '<div class="section-head"><h2>' + esc(title) + '</h2><span class="muted">' + countText + '</span></div>'
        + gridHtml(b.items);
      if (!b.exhausted) {
        body += '<div class="more-wrap"><button class="btn more-btn" type="button" data-more="browse"' + (b.loadingMore ? ' disabled' : '') + '>'
          + (b.loadingMore ? '加载中…' : '加载更多电台') + '</button></div>';
      } else {
        body += '<p class="end-note">已经到底了 · 以上是「' + esc(title) + '」的全部 ' + b.items.length + ' 个可播电台</p>';
      }
    }

    $('#view').innerHTML =
      '<section class="hero"><p class="eyebrow">GLOBAL RADIO · 无广告 · 无账号 · 无追踪</p>'
      + '<h1>世界正在直播。</h1>'
      + '<p class="lede">从社区目录 radio-browser 的 5 万多个电台里挑一个，点开就能听。收藏和最近收听只保存在这台设备的浏览器里。</p></section>'
      + renderNearbySection()
      + '<section class="filters"><div class="chips" role="group" aria-label="按类别筛选">' + chips + '</div>'
      + '<div class="filter-selects"><label class="select"><span>国家</span><select id="countrySelect" aria-label="按国家筛选">' + opts + '</select></label>'
      + '<label class="select"><span>排序</span><select id="sortSelect" aria-label="排序方式">' + sortOpts + '</select></label></div></section>'
      + body
      + '<p class="fineprint">电台目录来自 <a href="https://www.radio-browser.info/" target="_blank" rel="noopener">radio-browser.info</a>（开源社区维护）· <a href="' + PLAY_STORE + '" target="_blank" rel="noopener">Android 版下载</a></p>';

    if (!m.loaded && !m.loading) loadMeta();
  }

  function renderSearch() {
    var s = state.search;
    var q = s.q.trim();
    var body;
    if (!q) {
      var tags = state.meta.tags.slice(0, 12);
      body = '<div class="empty compact"><h2>想听点什么？</h2><p>输入电台名、流派或国家，例如 “jazz”、“news”、“China”。</p>'
        + (tags.length ? '<div class="chips">' + tags.map(function (t) {
          return '<button class="chip" type="button" data-suggest="' + esc(t.name) + '">' + esc(t.name) + '</button>';
        }).join('') + '</div>' : '') + '</div>';
    } else if (s.loading) {
      body = '<div class="section-head"><h2>搜索</h2><span class="muted">正在搜索 “' + esc(q) + '”…</span></div>' + skeletonList(6);
    } else if (s.error) {
      body = errorHtml(s.error, 'search');
    } else if (!s.results.length && s.searched) {
      body = '<div class="empty"><h2>没有找到 “' + esc(q) + '”</h2><p>试试更短的关键词，或者用英文台名搜索。</p></div>';
    } else {
      body = '<div class="section-head"><h2>搜索结果</h2><span class="muted">“' + esc(q) + '” · 已加载 ' + s.results.length + ' 个电台</span></div>'
        + rowsHtml(s.results);
      if (!s.exhausted) {
        body += '<div class="more-wrap"><button class="btn more-btn" type="button" data-more="search"' + (s.loadingMore ? ' disabled' : '') + '>'
          + (s.loadingMore ? '加载中…' : '加载更多结果') + '</button></div>';
      } else {
        body += '<p class="end-note">已经到底了</p>';
      }
    }
    $('#view').innerHTML = body;
  }

  function renderPodcasts() {
    renderPodDetail();
    var p = state.pod;

    if (p.q) {
      var q = p.q.trim();
      var body;
      if (p.searching) {
        body = '<div class="section-head"><h2>搜索播客</h2><span class="muted">正在搜索 “' + esc(q) + '”…</span></div>' + skeletonGrid(8);
      } else if (p.searchError) {
        body = errorHtml(p.searchError, 'podsearch');
      } else if (!p.searchResults.length && p.searched) {
        body = '<div class="empty"><h2>没有找到 “' + esc(q) + '”</h2><p>试试节目名或主播名，中英文都可以。</p></div>';
      } else {
        body = '<div class="section-head"><h2>搜索播客</h2><span class="muted">“' + esc(q) + '” · ' + p.searchResults.length + ' 个节目</span></div>' + podGridHtml(p.searchResults);
      }
      $('#view').innerHTML = '<section class="hero pod-hero"><p class="eyebrow">PODCASTS · 由 iTunes 提供搜索结果</p><h1>听点长的。</h1></section>' + body;
      return;
    }

    var html = '<div class="page-head"><h1>听点长的。</h1><p class="muted">订阅喜欢的播客，单集直接播放；订阅只保存在这台设备的浏览器里。</p>'
      + '<div class="chips pod-sugg"><button class="chip" type="button" data-pod-suggest="故事FM">故事FM</button>'
      + '<button class="chip" type="button" data-pod-suggest="忽左忽右">忽左忽右</button>'
      + '<button class="chip" type="button" data-pod-suggest="The Daily">The Daily</button>'
      + '<button class="chip" type="button" data-pod-suggest="Huberman Lab">Huberman Lab</button></div></div>';

    if (p.subs.length) {
      html += '<div class="section-head"><h2>我的订阅</h2><span class="muted">' + p.subs.length + ' 个节目</span></div>' + podGridHtml(p.subs);
    }

    html += '<div class="section-head"><h2>精选播客</h2><span class="muted">'
      + (p.presetLoading ? '正在加载…' : (p.presetsLoaded ? p.presets.filter(function (c) { return catMatch(c, p.cat); }).length + ' 个节目' : '')) + '</span></div>';
    html += '<div class="chips pod-cats">' + POD_CATS.map(function (c) {
      return '<button class="chip' + (p.cat === c.key ? ' is-on' : '') + '" type="button" data-pod-cat="' + c.key + '">' + esc(c.name) + '</button>';
    }).join('') + '</div>';

    if (p.presetError) {
      html += errorHtml(p.presetError, 'presets');
    } else if (!p.presetsLoaded) {
      html += skeletonGrid(10);
    } else {
      var list = p.presets.filter(function (c) { return catMatch(c, p.cat); });
      html += list.length ? podGridHtml(list) : '<div class="empty"><h2>这个分类暂时是空的</h2><p>换一个分类看看</p></div>';
    }

    html += '<p class="fineprint">精选节目由社区整理；搜索结果与部分单集来自 iTunes；单集优先直连节目自己的 RSS，被浏览器跨域拦截时改用 iTunes 的单集地址。订阅与最近收听只存在本机。</p>';
    $('#view').innerHTML = html;

    if (!p.presetsLoaded && !p.presetLoading && !p.presetError) ensurePresets();
  }

  function renderPodDetail() {
    var sheet = $('#podSheet');
    var p = state.pod;
    var ch = p.detail;
    if (!sheet) return;
    if (!state.npOpen) { /* keep sheet independent */ }
    if (!ch) {
      sheet.hidden = true;
      sheet.classList.remove('is-open');
      return;
    }
    sheet.hidden = false;
    sheet.classList.add('is-open');
    var sub = isSub(ch.id);
    var head = '<div class="pd-head"><span class="pd-art">' + artHtml({ name: ch.title, favicon: ch.artworkUrl }, hueOf(ch.title)) + '</span>'
      + '<div class="pd-main"><p class="eyebrow">播客' + (ch.episodeCount ? ' · 约 ' + ch.episodeCount + ' 集' : '') + '</p>'
      + '<h2 class="pd-title">' + esc(ch.title) + '</h2>'
      + '<p class="pd-author">' + esc(ch.author || '') + '</p>'
      + '<div class="pd-actions"><button class="btn ' + (sub ? 'is-sub' : 'primary') + '" type="button" data-sub="' + esc(ch.id) + '">' + (sub ? '已订阅' : '订阅节目') + '</button></div>'
      + '</div></div>'
      + (ch.description ? '<p class="pd-desc">' + esc(ch.description) + '</p>' : '');

    var body;
    if (p.detailLoading) {
      body = '<div class="section-head"><h2>单集</h2><span class="muted">正在解析 RSS…</span></div>' + skeletonList(6);
    } else if (p.detailError) {
      body = errorHtml(p.detailError, 'pod');
    } else if (!p.detailEpisodes.length) {
      body = '<div class="empty compact"><h2>没解析到单集</h2><p>可能被节目源站拦截了，或这个节目暂时没有音频单集。</p><button class="btn" type="button" data-pod-reload="1">再试一次</button></div>';
    } else {
      var rows = '';
      for (var i = 0; i < p.detailEpisodes.length; i++) {
        rows += epRowHtml(p.detailStations[i], p.detailEpisodes[i], i);
      }
      body = '<div class="section-head"><h2>单集</h2><span class="muted">' + p.detailEpisodes.length + ' 集'
        + (p.detailSource === 'itunes' ? ' · 经 iTunes 解析' : '') + '</span></div><ul class="rows eps">' + rows + '</ul>';
    }
    $('#podDetail').innerHTML = head + body;
  }

  function renderFavorites() {
    var favs = state.favorites;
    var recents = state.recents;
    var custom = state.custom;

    var left = favs.length
      ? rowsHtml(favs)
      : '<div class="empty"><h2>还没有收藏</h2><p>点电台卡片右上角的心形，就会出现在这里</p><button class="btn primary" type="button" data-nav="discover" style="margin-top:10px">去发现电台</button></div>';
    var right = recents.length
      ? rowsHtml(recents.slice(0, 12), true)
      : '<p class="muted small">听过的电台和播客单集会出现在这里。</p>';
    var customList = custom.length ? rowsHtml(custom, true) : '';

    $('#view').innerHTML =
      '<div class="page-head"><h1>我的收藏</h1><p class="muted">收藏、最近收听和自定义电台都只保存在这台设备的浏览器里。</p></div>'
      + '<div class="cols">'
      + '<section class="panel"><div class="section-head"><h2>收藏</h2><span class="muted">' + favs.length + ' 个</span></div>' + left + '</section>'
      + '<div class="stack">'
      + '<section class="panel"><div class="section-head"><h2>最近收听</h2>'
      + (recents.length ? '<button class="link-btn" type="button" data-clear-recents>清空</button>' : '')
      + '</div>' + right + '</section>'
      + '<section class="panel"><div class="section-head"><h2>添加自定义电台</h2></div>'
      + '<form id="customForm" class="custom-form">'
      + '<input id="customName" maxlength="60" placeholder="电台名称（可选）" autocomplete="off">'
      + '<input id="customUrl" placeholder="流地址，例如 https://example.com/stream.mp3" required autocomplete="off" inputmode="url">'
      + '<button class="btn primary" type="submit">添加并播放</button>'
      + '</form>' + customList + '</section>'
      + '</div></div>';
  }

  function renderPlayer() {
    var el = $('#player');
    var s = state.current;
    if (!s) {
      el.classList.remove('is-on');
      document.title = 'AirWave — 网络电台与播客，无广告、无追踪';
      updateSleepUi();
      return;
    }
    el.classList.add('is-on');
    var art = $('#p-art');
    var artKey = s.id + '|' + (s.favicon || '');
    if (art.dataset.key !== artKey) {
      art.dataset.key = artKey;
      art.innerHTML = artHtml(s, hueOf(s.name));
    }
    $('#p-name').textContent = s.name;
    var meta = [];
    if (s.kind === 'podcast') {
      meta.push('播客');
      if (s.channel) meta.push(s.channel);
    } else {
      if (s.country) meta.push(s.country);
      if (s.bitrate) meta.push(s.bitrate + ' kbps');
      if (s.codec) meta.push(s.codec);
    }
    $('#p-meta').textContent = meta.join(' · ') || '网络电台';

    var badge = $('#p-badge');
    if (badge) {
      if (s.kind === 'podcast') { badge.classList.add('is-pod'); badge.innerHTML = '<i></i>单集'; }
      else { badge.classList.remove('is-pod'); badge.innerHTML = '<i></i>LIVE'; }
    }

    var busy = state.status === 'playing' || state.status === 'buffering';
    var playBtn = $('#p-play');
    var playKey = busy ? 'pause' : 'play';
    if (playBtn.dataset.k !== playKey) {
      playBtn.dataset.k = playKey;
      playBtn.innerHTML = busy ? ICON.pause : ICON.play;
      playBtn.setAttribute('aria-label', busy ? '暂停' : '播放');
    }

    var st = $('#p-status');
    st.dataset.state = state.status;
    st.textContent = state.status === 'buffering' ? '正在连接…'
      : state.status === 'paused' ? '已暂停'
        : state.status === 'error' ? '连不上，点播放键重试'
          : '';

    var fav = isFav(s.id);
    var fb = $('#p-fav');
    var favKey = fav ? 'on' : 'off';
    if (fb.dataset.k !== favKey) {
      fb.dataset.k = favKey;
      fb.innerHTML = fav ? ICON.heartFill : ICON.heart;
      fb.classList.toggle('is-on', fav);
      fb.setAttribute('aria-label', fav ? '取消收藏' : '收藏');
    }

    var vol = $('#vol');
    if (vol && document.activeElement !== vol) vol.value = Math.round(state.volume * 100);
    var mute = $('#p-mute');
    if (mute) mute.classList.toggle('is-muted', state.volume === 0);

    document.title = (state.status === 'playing' ? '▶ ' : '') + s.name + ' — AirWave';
    updateSleepUi();
  }

  function render() {
    renderNav();
    if (state.view === 'discover') renderDiscover();
    else if (state.view === 'search') renderSearch();
    else if (state.view === 'podcasts') renderPodcasts();
    else renderFavorites();
    renderPlayer();
    renderNowPlaying();
  }

  // ---------------------------------------------------------------- navigation

  var VIEWS = { discover: 1, search: 1, favorites: 1, podcasts: 1 };

  function resetStationSearch() {
    var s = state.search;
    s.q = '';
    s.results = [];
    s.loading = false;
    s.error = '';
    s.searched = false;
    s.loadingMore = false;
    s.exhausted = false;
    s.seq++;
    clearTimeout(searchTimer);
  }

  function resetPodSearch() {
    var p = state.pod;
    p.q = '';
    p.searchResults = [];
    p.searching = false;
    p.searched = false;
    p.searchError = '';
    p.seq++;
    clearTimeout(podSearchTimer);
  }

  function navTo(view) {
    if (!VIEWS[view]) view = 'discover';
    var changed = state.view !== view;
    state.view = view;
    state.npOpen = false;
    var input = $('#searchInput');
    if (view !== 'search') {
      if (input && input.value) input.value = '';
      resetStationSearch();
    }
    if (view !== 'podcasts') {
      if (input && input.value) input.value = '';
      resetPodSearch();
      closePod();
    } else if (input) {
      input.value = state.pod.q || '';
    }
    var clr = $('#searchClear');
    if (clr) clr.hidden = !(input && input.value);
    if (view === 'discover' && !state.browse.items.length && !state.browse.loading && !state.browse.error) loadBrowse(true);
    if (view === 'podcasts' && !state.pod.presetsLoaded && !state.pod.presetLoading) ensurePresets();
    if (changed) window.scrollTo(0, 0);
    try { history.replaceState(null, '', '#' + view); } catch (e) { /* file:// */ }
    render();
    if (view === 'search') {
      setTimeout(function () {
        var inp = $('#searchInput');
        if (inp) inp.focus({ preventScroll: true });
      }, 30);
    }
  }

  function onSearchInput(value) {
    var clr = $('#searchClear');
    if (clr) clr.hidden = !value;

    if (state.view === 'podcasts') {
      onPodSearchInput(value);
      return;
    }

    var s = state.search;
    s.q = value;
    if (state.view !== 'search') {
      state.view = 'search';
      resetPodSearch();
      closePod();
      try { history.replaceState(null, '', '#search'); } catch (e) { /* noop */ }
    }
    clearTimeout(searchTimer);
    s.seq++;
    var q = value.trim();
    s.loadingMore = false;
    s.exhausted = false;
    s.error = '';
    if (!q) {
      s.results = [];
      s.loading = false;
      s.searched = false;
      render();
      return;
    }
    s.loading = true;
    s.searched = false;
    s.results = [];
    render();
    searchTimer = setTimeout(function () { runSearch(q); }, 340);
  }

  function onPlayClick(id) {
    var s = state.byId.get(id);
    if (!s) return;
    if (state.current && state.current.id === id) togglePlay();
    else playStation(s);
  }

  // ---------------------------------------------------------------- share

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  function shareCurrent() {
    var s = state.current;
    if (!s) { toast('先选一个电台或单集'); return; }
    var line = s.kind === 'podcast'
      ? '正在听播客「' + s.name + '」（' + (s.channel || '播客') + '）— AirWave，无广告、无追踪'
      : '正在听「' + s.name + '」 — AirWave 网络电台，无广告、无追踪';
    var text = line + '\n' + PLAY_STORE;
    copyText(text).then(function (ok) {
      toast(ok ? '已复制分享文案和 Google Play 下载地址' : '复制失败，请手动复制：' + PLAY_STORE);
    });
  }

  // ---------------------------------------------------------------- events

  $('#view').addEventListener('click', function (e) {
    var t = e.target;
    var favBtn = t.closest('[data-fav]');
    if (favBtn) { toggleFav(favBtn.dataset.fav); return; }
    var subBtn = t.closest('[data-sub]');
    if (subBtn) { toggleSub(state.pod.byId.get(subBtn.dataset.sub)); return; }
    var podCard = t.closest('[data-pod]');
    if (podCard) { openPod(state.pod.byId.get(podCard.dataset.pod)); return; }
    var podCat = t.closest('[data-pod-cat]');
    if (podCat) { state.pod.cat = podCat.dataset.podCat; render(); return; }
    var podSug = t.closest('[data-pod-suggest]');
    if (podSug) {
      var pin = $('#searchInput');
      pin.value = podSug.dataset.podSuggest;
      onSearchInput(pin.value);
      return;
    }
    var playBtn = t.closest('[data-play]');
    if (playBtn) { onPlayClick(playBtn.dataset.play); return; }
    var tagBtn = t.closest('[data-tag]');
    if (tagBtn) {
      var next = tagBtn.dataset.tag;
      var b = state.browse;
      b.tag = (b.tag === next) ? '' : next;
      loadBrowse(true);
      return;
    }
    var suggest = t.closest('[data-suggest]');
    if (suggest) {
      var inp = $('#searchInput');
      inp.value = suggest.dataset.suggest;
      onSearchInput(inp.value);
      return;
    }
    var nearBtn = t.closest('[data-nearby]');
    if (nearBtn) { loadNearby(); return; }
    var more = t.closest('[data-more]');
    if (more) {
      if (more.dataset.more === 'browse') loadBrowse(false);
      else if (more.dataset.more === 'search') searchMore();
      return;
    }
    var clearRecents = t.closest('[data-clear-recents]');
    if (clearRecents) {
      state.recents = [];
      store.set(K.recent, []);
      render();
      toast('已清空最近收听');
      return;
    }
    var podReload = t.closest('[data-pod-reload]');
    if (podReload && state.pod.detail) {
      delete podEpCache[state.pod.detail.id];
      openPod(state.pod.detail);
      return;
    }
    var retry = t.closest('[data-retry]');
    if (retry) {
      var kind = retry.dataset.retry;
      if (kind === 'browse') loadBrowse(true);
      else if (kind === 'search') runSearch(state.search.q.trim());
      else if (kind === 'podsearch') runPodcastSearch(state.pod.q.trim());
      else if (kind === 'presets') { state.pod.presetError = ''; presetsPromise = null; ensurePresets(); render(); }
      else if (kind === 'pod' && state.pod.detail) openPod(state.pod.detail);
      return;
    }
    if (t.closest('[data-nav]')) return;
    var item = t.closest('[data-station]');
    if (item) onPlayClick(item.dataset.station);
  });

  $('#view').addEventListener('change', function (e) {
    if (!e.target) return;
    if (e.target.id === 'countrySelect') {
      state.browse.country = e.target.value;
      loadBrowse(true);
    } else if (e.target.id === 'sortSelect') {
      state.browse.sort = e.target.value;
      loadBrowse(true);
    }
  });

  $('#view').addEventListener('submit', function (e) {
    var form = e.target.closest('#customForm');
    if (!form) return;
    e.preventDefault();
    var nameEl = $('#customName');
    var urlEl = $('#customUrl');
    var url = String(urlEl.value || '').trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      toast('请输入以 http:// 或 https:// 开头的流地址');
      urlEl.focus();
      return;
    }
    var name = String(nameEl.value || '').trim() || url.replace(/^https?:\/\//i, '').split('/')[0];
    var station = {
      id: 'custom_' + Date.now().toString(36),
      name: name,
      url: url,
      altUrl: '',
      favicon: '',
      country: '自定义',
      countryCode: '',
      language: '',
      tags: '自定义',
      votes: 0,
      bitrate: 0,
      codec: /\.m3u8(\?|$)/i.test(url) ? 'HLS' : 'MP3',
      homepage: ''
    };
    state.custom.unshift(station);
    store.set(K.custom, state.custom);
    state.favorites.unshift(station);
    store.set(K.fav, state.favorites);
    toast('已添加「' + name + '」');
    playStation(station);
  });

  // 播客单集（详情弹层）：点击/订阅/重试
  $('#podDetail').addEventListener('click', function (e) {
    var t = e.target;
    var subBtn = t.closest('[data-sub]');
    if (subBtn) { toggleSub(state.pod.byId.get(subBtn.dataset.sub)); return; }
    var playBtn = t.closest('[data-play]');
    if (playBtn) { onPlayClick(playBtn.dataset.play); return; }
    var reload = t.closest('[data-pod-reload]');
    if (reload && state.pod.detail) {
      delete podEpCache[state.pod.detail.id];
      openPod(state.pod.detail);
      return;
    }
    var retry = t.closest('[data-retry]');
    if (retry && state.pod.detail) { openPod(state.pod.detail); return; }
    var item = t.closest('[data-station]');
    if (item) onPlayClick(item.dataset.station);
  });

  $('#podClose').addEventListener('click', function () {
    closePod();
    render();
  });

  $('#podSheet').addEventListener('click', function (e) {
    if (e.target === $('#podSheet')) { closePod(); render(); }
  });

  document.addEventListener('click', function (e) {
    var nav = e.target.closest('[data-nav]');
    if (nav) { e.preventDefault(); navTo(nav.dataset.nav); return; }

    var sleepBtn = e.target.closest('[data-sleep]');
    if (sleepBtn) { setSleep(Number(sleepBtn.dataset.sleep)); return; }

    var skinBtn = e.target.closest('#np-skins [data-skin]');
    if (skinBtn) { setSkin(skinBtn.dataset.skin); return; }

    if (e.target.closest('#openNpBtn')) { openNp(); return; }

    var pop = $('#sleepPop');
    if (pop && pop.classList.contains('is-open')) {
      if (!e.target.closest('#sleepPop') && !e.target.closest('#p-sleep')) pop.classList.remove('is-open');
    }
    var nps = $('#npSleep');
    if (nps && !nps.hidden) {
      if (!e.target.closest('#npSleep') && !e.target.closest('#np-sleep')) nps.hidden = true;
    }
  });

  $('#p-art').addEventListener('click', function (e) { e.stopPropagation(); openNp(); });
  $('#p-main').addEventListener('click', function (e) { e.stopPropagation(); openNp(); });

  $('#p-play').addEventListener('click', togglePlay);
  $('#p-stop').addEventListener('click', stopPlayback);
  $('#p-fav').addEventListener('click', function () {
    if (state.current) toggleFav(state.current.id);
  });
  $('#p-share').addEventListener('click', shareCurrent);
  $('#p-mute').addEventListener('click', function () {
    if (state.volume > 0) { mutedVolume = state.volume; setVolume(0); }
    else setVolume(mutedVolume || 0.8);
  });
  $('#vol').addEventListener('input', function (e) { setVolume(Number(e.target.value) / 100); });
  $('#p-sleep').addEventListener('click', function (e) {
    e.stopPropagation();
    $('#sleepPop').classList.toggle('is-open');
  });

  // 唱机面板控件
  $('#np-close').addEventListener('click', closeNp);
  $('#np-share').addEventListener('click', shareCurrent);
  $('#np-play').addEventListener('click', function () { if (state.current) togglePlay(); });
  $('#np-stop').addEventListener('click', stopPlayback);
  $('#np-fav').addEventListener('click', function () { if (state.current) toggleFav(state.current.id); });
  $('#np-mute').addEventListener('click', function () {
    if (state.volume > 0) { mutedVolume = state.volume; setVolume(0); }
    else setVolume(mutedVolume || 0.8);
  });
  $('#np-vol').addEventListener('input', function (e) { setVolume(Number(e.target.value) / 100); });
  $('#np-sleep').addEventListener('click', function (e) {
    e.stopPropagation();
    var nps = $('#npSleep');
    nps.hidden = !nps.hidden;
  });

  $('#searchInput').addEventListener('input', function (e) { onSearchInput(e.target.value); });
  $('#searchForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var q = $('#searchInput').value.trim();
    if (state.view === 'podcasts') {
      clearTimeout(podSearchTimer);
      if (q) runPodcastSearch(q);
      return;
    }
    clearTimeout(searchTimer);
    if (!q) return;
    if (state.view !== 'search') {
      state.view = 'search';
      resetPodSearch();
      closePod();
      try { history.replaceState(null, '', '#search'); } catch (err) { /* noop */ }
    }
    runSearch(q);
  });
  $('#searchClear').addEventListener('click', function () {
    var inp = $('#searchInput');
    inp.value = '';
    onSearchInput('');
    inp.focus();
  });

  document.addEventListener('keydown', function (e) {
    var el = e.target;
    var tag = (el && el.tagName) || '';
    var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el && el.isContentEditable);
    if (e.key === '/' && !typing) {
      e.preventDefault();
      var inp = $('#searchInput');
      inp.focus();
      inp.select();
      return;
    }
    if ((e.key === ' ' || e.code === 'Space') && !typing) {
      if (!state.current) return;
      if (e.target && e.target.closest && e.target.closest('button, .sheet, .np')) return;
      e.preventDefault();
      togglePlay();
      return;
    }
    if (e.key === 'Escape') {
      if (state.pod.detail) { closePod(); render(); return; }
      if (state.npOpen) { closeNp(); return; }
      var pop = $('#sleepPop');
      if (pop && pop.classList.contains('is-open')) { pop.classList.remove('is-open'); return; }
      var nps = $('#npSleep');
      if (nps && !nps.hidden) { nps.hidden = true; return; }
      if (typing && el && el.id === 'searchInput') el.blur();
    }
  });

  // ---------------------------------------------------------------- boot

  function init() {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    state.view = VIEWS[h] ? h : 'discover';
    setupMediaSession();
    initNearby();
    render();
    loadBrowse(true);
    loadMeta();
    if (state.pod.subs.length) registerPods(state.pod.subs);
    if (state.view === 'podcasts') ensurePresets();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* offline is optional */ });
      });
    }
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      var b = $('#installBtn');
      if (b) b.hidden = false;
    });
    var installBtn = $('#installBtn');
    if (installBtn) {
      installBtn.addEventListener('click', function () {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        var p = deferredPrompt.userChoice;
        deferredPrompt = null;
        installBtn.hidden = true;
        if (p && p.finally) p.finally(function () { /* noop */ });
      });
    }
  }

  // 手改地址栏 hash / 浏览器前进后退时跟着切视图
  window.addEventListener('hashchange', function () {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    var v = VIEWS[h] ? h : 'discover';
    if (v !== state.view) navTo(v);
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
