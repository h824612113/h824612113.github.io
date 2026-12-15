/* AirWave web — vanilla JS, no build step. Data: radio-browser.info (CORS-enabled). */
'use strict';
(function () {

  // ---------------------------------------------------------------- constants

  var PLAY_STORE = 'https://play.google.com/store/apps/details?id=com.airwave.radio';
  var API_BASES = [
    'https://de1.api.radio-browser.info',
    'https://all.api.radio-browser.info',
    'https://nl1.api.radio-browser.info',
    'https://at1.api.radio-browser.info'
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

  function iconSvg(paths, size, filled) {
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="' + (filled ? 'currentColor' : 'none') +
      '" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
  }
  var HEART_PATH = '<path d="M12 20.3 4.9 13.1a4.7 4.7 0 0 1 6.6-6.7l.5.5.5-.5a4.7 4.7 0 0 1 6.6 6.7z"/>';
  var PLAY_PATH = '<path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z"/>';
  var PAUSE_PATH = '<rect x="6" y="4.8" width="4" height="14.4" rx="1.2"/><rect x="14" y="4.8" width="4" height="14.4" rx="1.2"/>';
  var ICON = {
    play: iconSvg(PLAY_PATH, 20, true),
    pause: iconSvg(PAUSE_PATH, 20, true),
    playSmall: iconSvg(PLAY_PATH, 15, true),
    pauseSmall: iconSvg(PAUSE_PATH, 15, true),
    heart: iconSvg(HEART_PATH, 17, false),
    heartFill: iconSvg(HEART_PATH, 17, true)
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
    base: 'airwave.web.base.v1'
  };

  // ---------------------------------------------------------------- state

  var savedVolume = Number(store.get(K.volume, 0.8));

  var state = {
    view: 'discover',
    filters: { tag: '', country: '' },
    discover: { top: [], tags: [], countries: [], filtered: null, loading: true, error: '', loadingFilter: false, filterError: '' },
    search: { q: '', results: [], loading: false, error: '', searched: false },
    favorites: asArray(store.get(K.fav, [])),
    recents: asArray(store.get(K.recent, [])),
    custom: asArray(store.get(K.custom, [])),
    current: null,
    status: 'idle',           // idle | buffering | playing | paused | error
    volume: isFinite(savedVolume) ? clamp(savedVolume, 0, 1) : 0.8,
    sleepUntil: 0,
    byId: new Map()
  };

  function asArray(v) { return Array.isArray(v) ? v : []; }

  // ---------------------------------------------------------------- api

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
      homepage: String(raw.homepage || '').trim()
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
    if (!id || id.indexOf('custom_') === 0) return;
    try {
      fetch(apiBase + '/json/url/' + encodeURIComponent(id), { keepalive: true }).catch(function () {});
    } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- data loaders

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

  function loadDiscover() {
    var d = state.discover;
    if (d.top.length) return Promise.resolve();
    d.loading = true;
    d.error = '';
    render();
    return Promise.all([
      api('/json/stations/topvote/40', null, 600000),
      api('/json/tags', { limit: 24, order: 'stationcount', reverse: 'true', hidebroken: 'true' }, 3600000),
      api('/json/countries', { limit: 60, order: 'stationcount', reverse: 'true', hidebroken: 'true' }, 3600000)
    ]).then(function (res) {
      d.top = cleanStations(res[0], 40);
      d.countries = (Array.isArray(res[2]) ? res[2] : []).filter(function (c) {
        return c && c.name && c.iso_3166_1;
      }).slice(0, 60).map(function (c) { return { code: String(c.iso_3166_1), name: String(c.name) }; });
      d.countries.forEach(function (c) { geoWords[geoKey(c.name)] = 1; geoWords[geoKey(c.code)] = 1; });
      d.tags = (Array.isArray(res[1]) ? res[1] : []).filter(function (t) {
        var n = String(t.name || '');
        return n.length >= 2 && n.length <= 20 && !/,/.test(n) && (t.stationcount || 0) >= 50 && !geoWords[geoKey(n)];
      }).slice(0, 20).map(function (t) { return { name: String(t.name), count: t.stationcount || 0 }; });
      d.loading = false;
      render();
    }, function () {
      d.loading = false;
      d.error = '连不上电台目录，请检查网络后重试';
      render();
    });
  }

  function loadFiltered() {
    var d = state.discover;
    var tag = state.filters.tag;
    var country = state.filters.country;
    if (!tag && !country) {
      d.filtered = null;
      d.loadingFilter = false;
      d.filterError = '';
      render();
      return;
    }
    d.loadingFilter = true;
    d.filterError = '';
    render();
    var params = { limit: 60, hidebroken: 'true', order: 'clickcount', reverse: 'true' };
    if (tag) params.tag = tag;
    if (country) params.countrycode = country;
    api('/json/stations/search', params, 300000).then(function (raw) {
      if (state.filters.tag !== tag || state.filters.country !== country) return;
      d.filtered = cleanStations(raw, 60);
      d.loadingFilter = false;
      render();
    }, function () {
      if (state.filters.tag !== tag || state.filters.country !== country) return;
      d.loadingFilter = false;
      d.filterError = '筛选失败，请检查网络后重试';
      render();
    });
  }

  function runSearch(q) {
    var seq = ++searchSeq;
    var s = state.search;
    s.loading = true;
    s.error = '';
    render();
    api('/json/stations/search', { limit: 60, hidebroken: 'true', order: 'votes', reverse: 'true', name: q }, 180000)
      .then(function (raw) {
        var list = cleanStations(raw, 60);
        if (list.length >= 4) return list;
        return api('/json/stations/search', { limit: 60, hidebroken: 'true', order: 'clickcount', reverse: 'true', tag: q }, 180000)
          .then(function (raw2) {
            var l2 = cleanStations(raw2, 60);
            return l2.length > list.length ? l2 : list;
          }, function () { return list; });
      })
      .then(function (list) {
        if (seq !== searchSeq) return;
        s.results = list;
        s.loading = false;
        s.searched = true;
        render();
      }, function () {
        if (seq !== searchSeq) return;
        s.loading = false;
        s.error = '搜索失败，请检查网络后重试';
        render();
      });
  }

  // ---------------------------------------------------------------- audio player

  var audio = $('#audio');
  audio.preload = 'none';
  audio.volume = state.volume;

  var switching = false;
  var altTried = false;
  var bufferTimer = 0;
  var sleepTicker = 0;
  var toastTimer = 0;
  var searchTimer = 0;
  var searchSeq = 0;
  var mutedVolume = state.volume > 0 ? state.volume : 0.8;
  var deferredPrompt = null;

  function toast(msg) {
    var el = $('#toast');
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
    switching = true;
    clearTimeout(bufferTimer);
    bufferTimer = setTimeout(function () {
      if (state.status === 'buffering') handleStreamFailure();
    }, 14000);
    try { audio.pause(); } catch (e) { /* noop */ }
    audio.src = url;
    audio.load();
    var p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(function (err) {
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
    toast('「' + s.name + '」连不上，换一个试试');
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
    startStream(s.url);
    updateMediaSession(s);
    render();
  }

  function togglePlay() {
    var s = state.current;
    if (!s) return;
    if (state.status === 'playing' || state.status === 'buffering') {
      switching = false;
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
      if (!audio.getAttribute('src')) {
        startStream(s.url);
      } else {
        var p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(function () { /* error event handles it */ });
      }
      render();
    }
  }

  function stopPlayback() {
    switching = true;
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
    var mute = $('#p-mute');
    if (mute) mute.classList.toggle('is-muted', state.volume === 0);
  }

  function updateMediaSession(s) {
    if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
    try {
      var art = [];
      if (s.favicon) art.push({ src: s.favicon, sizes: '256x256' });
      art.push({ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' });
      navigator.mediaSession.metadata = new MediaMetadata({
        title: s.name || 'AirWave',
        artist: [s.country, s.codec].filter(Boolean).join(' · ') || 'AirWave 网络电台',
        album: 'AirWave',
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
    var label = $('#p-sleep-label');
    var btn = $('#p-sleep');
    if (!label || !btn) return;
    if (state.sleepUntil && state.sleepUntil > Date.now()) {
      var left = Math.max(0, Math.round((state.sleepUntil - Date.now()) / 1000));
      var m = Math.floor(left / 60);
      var sec = left % 60;
      label.textContent = m + ':' + (sec < 10 ? '0' : '') + sec;
      btn.classList.add('is-on');
    } else {
      label.textContent = '';
      btn.classList.remove('is-on');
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

  function rowHtml(s) {
    var cur = !!(state.current && state.current.id === s.id);
    var fav = isFav(s.id);
    var playing = cur && state.status === 'playing';
    var tags = s.tags ? s.tags.split(',').slice(0, 3).join(', ') : '';
    var meta = [s.country, tags].filter(Boolean).join(' · ') || '网络电台';
    return '<li class="row' + (cur ? ' is-current' : '') + '" data-station="' + esc(s.id) + '">'
      + artHtml(s, hueOf(s.name))
      + '<div class="row-main"><p class="row-name">' + esc(s.name) + '</p><p class="row-meta">' + esc(meta) + '</p></div>'
      + (s.bitrate ? '<span class="row-bitrate">' + s.bitrate + 'k</span>' : '')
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
    var list = state.discover.countries;
    for (var i = 0; i < list.length; i++) if (list[i].code === code) return list[i].name;
    return code;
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
    var titles = { discover: '发现', search: '搜索', favorites: '收藏' };
    var t = $('#topTitle');
    if (t) t.textContent = titles[state.view] || '发现';
  }

  function renderDiscover() {
    var d = state.discover;
    state.byId = new Map();
    var tag = state.filters.tag;
    var country = state.filters.country;
    var filtering = !!(tag || country);

    var chips = '<button class="chip' + (!tag ? ' is-on' : '') + '" type="button" data-tag="">全部</button>'
      + d.tags.map(function (t) {
        return '<button class="chip' + (tag === t.name ? ' is-on' : '') + '" type="button" data-tag="' + esc(t.name) + '">' + esc(t.name) + '</button>';
      }).join('');

    var opts = '<option value="">全部国家</option>' + d.countries.map(function (c) {
      return '<option value="' + esc(c.code) + '"' + (country === c.code ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');

    var body;
    if (d.loading && !d.top.length) {
      body = '<div class="section-head"><h2>热门电台</h2></div>' + skeletonGrid(10);
    } else if (d.error && !d.top.length) {
      body = errorHtml(d.error, 'discover');
    } else if (filtering) {
      var title = [];
      if (tag) title.push('#' + tag);
      if (country) title.push(countryLabel(country));
      var inner;
      if (d.loadingFilter) inner = skeletonGrid(8);
      else if (d.filterError) inner = errorHtml(d.filterError, 'filter');
      else if (!d.filtered || !d.filtered.length) inner = '<div class="empty"><h2>没有找到电台</h2><p>换一个标签或国家试试</p></div>';
      else inner = gridHtml(d.filtered);
      body = '<div class="section-head"><h2>' + esc(title.join(' · ')) + '</h2><span class="muted">'
        + (d.loadingFilter ? '正在筛选…' : (d.filtered ? d.filtered.length : 0) + ' 个电台') + '</span></div>' + inner;
    } else {
      body = '<div class="section-head"><h2>热门电台</h2><span class="muted">' + d.top.length + ' 个 · 按社区投票</span></div>' + gridHtml(d.top);
    }

    $('#view').innerHTML =
      '<section class="hero"><p class="eyebrow">GLOBAL RADIO · 无广告 · 无账号 · 无追踪</p>'
      + '<h1>世界正在直播。</h1>'
      + '<p class="lede">从社区目录 radio-browser 的 5 万多个电台里挑一个，点开就能听。收藏和最近收听只保存在这台设备的浏览器里。</p></section>'
      + '<section class="filters"><div class="chips" role="group" aria-label="按类别筛选">' + chips + '</div>'
      + '<label class="select"><span>国家</span><select id="countrySelect" aria-label="按国家筛选">' + opts + '</select></label></section>'
      + body
      + '<p class="fineprint">电台目录来自 <a href="https://www.radio-browser.info/" target="_blank" rel="noopener">radio-browser.info</a>（开源社区维护）· <a href="' + PLAY_STORE + '" target="_blank" rel="noopener">Android 版下载</a></p>';
  }

  function renderSearch() {
    state.byId = new Map();
    var s = state.search;
    var q = s.q.trim();
    var body;
    if (!q) {
      var tags = state.discover.tags.filter(function (t) { return !geoWords[geoKey(t.name)]; }).slice(0, 10);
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
      body = '<div class="section-head"><h2>搜索结果</h2><span class="muted">“' + esc(q) + '” · ' + s.results.length + ' 个电台</span></div>' + rowsHtml(s.results);
    }
    $('#view').innerHTML = body;
  }

  function renderFavorites() {
    state.byId = new Map();
    var favs = state.favorites;
    var recents = state.recents;
    var custom = state.custom;

    var left = favs.length
      ? rowsHtml(favs)
      : '<div class="empty"><h2>还没有收藏</h2><p>点电台卡片右上角的心形，就会出现在这里</p><button class="btn primary" type="button" data-nav="discover" style="margin-top:10px">去发现电台</button></div>';
    var right = recents.length
      ? rowsHtml(recents.slice(0, 12), true)
      : '<p class="muted small">听过的电台会出现在这里。</p>';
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
    if (s.country) meta.push(s.country);
    if (s.bitrate) meta.push(s.bitrate + ' kbps');
    if (s.codec) meta.push(s.codec);
    $('#p-meta').textContent = meta.join(' · ') || '网络电台';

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
    else renderFavorites();
    renderPlayer();
  }

  // ---------------------------------------------------------------- navigation

  function navTo(view) {
    if (!{ discover: 1, search: 1, favorites: 1 }[view]) view = 'discover';
    var changed = state.view !== view;
    state.view = view;
    if (view !== 'search') {
      var input = $('#searchInput');
      if (input && input.value) input.value = '';
      state.search.q = '';
      state.search.results = [];
      state.search.loading = false;
      state.search.error = '';
      state.search.searched = false;
      $('#searchClear').hidden = true;
      searchSeq++;
      clearTimeout(searchTimer);
    }
    if (view === 'discover' && !state.discover.top.length && !state.discover.loading && !state.discover.error) loadDiscover();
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
    state.search.q = value;
    var clr = $('#searchClear');
    if (clr) clr.hidden = !value;
    if (state.view !== 'search') {
      state.view = 'search';
      try { history.replaceState(null, '', '#search'); } catch (e) { /* noop */ }
    }
    clearTimeout(searchTimer);
    searchSeq++;
    var q = value.trim();
    if (!q) {
      state.search.results = [];
      state.search.loading = false;
      state.search.error = '';
      state.search.searched = false;
      render();
      return;
    }
    state.search.loading = true;
    state.search.error = '';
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
    if (!s) return;
    var text = '正在听「' + s.name + '」 — AirWave 网络电台，无广告、无追踪\n' + PLAY_STORE;
    copyText(text).then(function (ok) {
      toast(ok ? '已复制分享文案和 Google Play 下载地址' : '复制失败，请手动复制：' + PLAY_STORE);
    });
  }

  // ---------------------------------------------------------------- events

  $('#view').addEventListener('click', function (e) {
    var t = e.target;
    var favBtn = t.closest('[data-fav]');
    if (favBtn) { toggleFav(favBtn.dataset.fav); return; }
    var playBtn = t.closest('[data-play]');
    if (playBtn) { onPlayClick(playBtn.dataset.play); return; }
    var tagBtn = t.closest('[data-tag]');
    if (tagBtn) {
      var next = tagBtn.dataset.tag;
      state.filters.tag = (state.filters.tag === next) ? '' : next;
      loadFiltered();
      return;
    }
    var suggest = t.closest('[data-suggest]');
    if (suggest) {
      var inp = $('#searchInput');
      inp.value = suggest.dataset.suggest;
      onSearchInput(inp.value);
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
    var retry = t.closest('[data-retry]');
    if (retry) {
      var kind = retry.dataset.retry;
      if (kind === 'discover') { state.discover.error = ''; state.discover.loading = true; render(); loadDiscover(); }
      else if (kind === 'filter') loadFiltered();
      else if (kind === 'search') runSearch(state.search.q.trim());
      return;
    }
    if (t.closest('[data-nav]')) return;
    var item = t.closest('[data-station]');
    if (item) onPlayClick(item.dataset.station);
  });

  $('#view').addEventListener('change', function (e) {
    if (e.target && e.target.id === 'countrySelect') {
      state.filters.country = e.target.value;
      loadFiltered();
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

  document.addEventListener('click', function (e) {
    var nav = e.target.closest('[data-nav]');
    if (nav) { e.preventDefault(); navTo(nav.dataset.nav); return; }
    var pop = $('#sleepPop');
    if (pop && pop.classList.contains('is-open')) {
      if (!e.target.closest('#sleepPop') && !e.target.closest('#p-sleep')) pop.classList.remove('is-open');
    }
  });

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
  $('#sleepPop').addEventListener('click', function (e) {
    var b = e.target.closest('[data-sleep]');
    if (!b) return;
    setSleep(Number(b.dataset.sleep));
  });

  $('#searchInput').addEventListener('input', function (e) { onSearchInput(e.target.value); });
  $('#searchForm').addEventListener('submit', function (e) {
    e.preventDefault();
    clearTimeout(searchTimer);
    var q = $('#searchInput').value.trim();
    if (q) { searchSeq++; runSearch(q); }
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
      e.preventDefault();
      togglePlay();
      return;
    }
    if (e.key === 'Escape') {
      var pop = $('#sleepPop');
      if (pop && pop.classList.contains('is-open')) { pop.classList.remove('is-open'); return; }
      if (typing && el && el.id === 'searchInput') el.blur();
    }
  });

  // ---------------------------------------------------------------- boot

  function init() {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    state.view = (h === 'search' || h === 'favorites') ? h : 'discover';
    setupMediaSession();
    render();
    loadDiscover();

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
    var v = (h === 'search' || h === 'favorites') ? h : 'discover';
    if (v !== state.view) navTo(v);
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
