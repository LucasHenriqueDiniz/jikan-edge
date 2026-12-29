/* What every page of site/ shares: the menu, the copy buttons, the clock, and the runner that calls the
   API and shows the answer as a ticket next to its JSON. No build step and no dependency. Nothing here
   writes to the browser's storage: /privacy says so. */
(function () {
  'use strict';
  // Relative on the site itself, absolute when a page is opened as a file.
  var BASE = location.protocol === 'file:' ? 'https://jikan.lucashdo.com' : '';
  var ORIGIN = BASE || location.origin;
  var CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (selector, root) { return (root || document).querySelector(selector); };
  var $$ = function (selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); };

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; });
  }
  function number(value) { return Number(value).toLocaleString('en-US'); }
  function short(value) {
    if (value >= 1e6) return (value / 1e6).toFixed(value >= 1e7 ? 0 : 1) + 'M';
    if (value >= 1e4) return Math.round(value / 1e3) + 'k';
    return number(value);
  }
  function plural(count, word) { return count + ' ' + word + (count === 1 ? '' : 's'); }
  function age(iso) {
    var minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (isNaN(minutes)) return 'some time';
    if (minutes < 1) return 'less than a minute';
    if (minutes < 60) return plural(minutes, 'minute');
    if (minutes < 2880) return plural(Math.round(minutes / 60), 'hour');
    return plural(Math.round(minutes / 1440), 'day');
  }
  function day(iso) { return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); }
  // Only MyAnimeList's image server and https links go into the page, whatever the answer says.
  function image(url) { return typeof url === 'string' && url.indexOf('https://cdn.myanimelist.net/') === 0 ? url : null; }
  function link(url) { return typeof url === 'string' && url.indexOf('https://') === 0 ? url : null; }

  /* ---------- calling the API ---------- */

  // When this page called the API, for the meters that show the rate limit.
  var calls = [];
  function used(seconds) {
    var since = Date.now() - seconds * 1000;
    return calls.filter(function (at) { return at > since; }).length;
  }

  /** Always resolves: a failure is an answer to show, not an exception. */
  function call(path, options) {
    var started = performance.now();
    calls.push(Date.now());
    if (calls.length > 200) calls.shift();
    document.dispatchEvent(new Event('jk:call'));
    return fetch(BASE + path, options).then(function (response) {
      var ms = Math.round(performance.now() - started);
      // An error page from the network in front of the API is not JSON. It is still an answer, with its status.
      return response.json().catch(function (error) { if (error && error.name === 'AbortError') throw error; return null; }).then(function (body) {
        return {
          path: path, status: response.status, ok: response.ok && body !== null, ms: ms, body: body,
          cache: response.headers.get('X-Cache-Status') || 'unknown',
          blocked: response.headers.get('X-Stale-Reason') === 'source-blocked',
          version: response.headers.get('X-Worker-Version'),
          retryAfter: Number(response.headers.get('Retry-After')) || 0,
          meta: (body && body.meta) || {}
        };
      });
    }).catch(function (error) {
      if (error && error.name === 'AbortError') throw error;
      return { path: path, status: 0, ok: false, ms: 0, body: null, cache: 'error', blocked: false, version: null, retryAfter: 0, meta: {} };
    });
  }

  /** How quick an answer was, from 1 (instant) to 0 (seconds). Steep where most answers fall, flat at both ends. */
  function pace(ms) { return 1 / (1 + Math.pow(ms / 150, 1.6)); }

  /** Where an answer came from: a sentence, and which way the train went. */
  function origin(result) {
    var meta = result.meta;
    if (!result.status) return { html: '<b>No answer.</b> The API could not be reached from this browser.', way: 'none' };
    if (result.status === 429) return { html: '<b>Too many requests.</b> The limit is 30 in 10 seconds and 60 in a minute.', way: 'near' };
    if (!result.ok) {
      if (result.status === 502 || result.status === 504) return { html: '<b>MyAnimeList did not give a usable page,</b> and there is no saved copy of this one.', way: 'shut' };
      var error = (result.body && result.body.error) || {};
      if (error.code === 'NOT_FOUND' && /^\/v1\//.test(result.path) && error.message !== 'Route not found.') return { html: '<b>MyAnimeList has no such page.</b>', way: 'far' };
      return { html: '<b>The API answered with an error.</b> The code says which one.', way: 'near' };
    }
    if (result.cache === 'local') return { html: '<b>Drawn from the titles already saved.</b> MyAnimeList was not contacted.', way: 'near' };
    if (result.cache === 'miss') return { html: '<b>Fetched from MyAnimeList just now,</b> and saved for the next request.', way: 'far' };
    if (result.cache === 'hit') return { html: '<b>Saved copy, ' + age(meta.fetchedAt) + ' old.</b> MyAnimeList was not contacted.', way: 'near' };
    if (result.cache === 'stale') {
      if (result.blocked) return { html: '<b>MyAnimeList blocks this page for our server.</b> This is the last copy, from ' + day(meta.fetchedAt) + '.', way: 'shut' };
      if (meta.refreshFailed) return { html: '<b>MyAnimeList did not answer.</b> This is the last copy, ' + age(meta.fetchedAt) + ' old.', way: 'shut' };
      return { html: '<b>Saved copy, ' + age(meta.fetchedAt) + ' old.</b> A new one is being fetched now, for the next request.', way: 'near' };
    }
    return { html: '<b>Answered by the server itself.</b> There is no saved copy involved.', way: 'near' };
  }

  /* ---------- the JSON pane ---------- */

  // One line per value, each with the path of what it holds, so a field of the ticket can light its line.
  // Long lists and long texts are cut to stay readable; "Copy JSON" copies the whole answer.
  function jsonLines(value) {
    var out = [];
    function line(depth, path, html) {
      out.push('<span class="ln" data-p="' + esc(path) + '" style="--in:' + depth * 2 + (out.length < 36 ? ';--i:' + out.length : '') + '">' + new Array(depth + 1).join('  ') + html + '</span>');
    }
    function scalar(v) {
      if (typeof v === 'string') return '<span class="s">' + esc(JSON.stringify(v.length > 140 ? v.slice(0, 140) + '…' : v)) + '</span>';
      return '<span class="n">' + esc(String(v)) + '</span>';
    }
    function walk(v, depth, path, key, comma) {
      var head = key === null ? '' : '<span class="k">' + esc(JSON.stringify(key)) + '</span>: ';
      if (v === null || typeof v !== 'object') { line(depth, path, head + scalar(v) + comma); return; }
      var list = Array.isArray(v);
      var keys = Object.keys(v);
      if (!keys.length) { line(depth, path, head + (list ? '[]' : '{}') + comma); return; }
      var limit = list ? 3 : keys.length;
      line(depth, path, head + (list ? '[' : '{'));
      keys.slice(0, limit).forEach(function (k, i) {
        walk(v[k], depth + 1, path ? path + '.' + k : k, list ? null : k, i < keys.length - 1 ? ',' : '');
      });
      if (keys.length > limit) line(depth + 1, path, '<span class="c">… ' + (keys.length - limit) + ' more</span>');
      line(depth, path, (list ? ']' : '}') + comma);
    }
    walk(value, 0, '', null, '');
    return out.join('');
  }

  /* ---------- the ticket ---------- */

  function field(path, html, cls) { return '<button type="button" class="f ' + (cls || '') + '" data-p="' + path + '">' + html + '</button>'; }
  function cover(url, name) {
    var src = image(url);
    return src ? '<img class="t-cover" src="' + esc(src) + '" alt="" width="225" height="320" referrerpolicy="no-referrer">' : '<div class="t-cover none" aria-hidden="true">' + esc((name || '?').charAt(0)) + '</div>';
  }
  function fact(path, label, value) { return value === null || value === undefined || value === '' ? '' : field(path, '<small>' + label + '</small><b>' + value + '</b>'); }
  function count(key, label, value) { return typeof value === 'number' ? fact('data.' + key, label, number(value)) : ''; }
  function names(list) { return (list || []).map(function (item) { return esc(item.name); }).join(', '); }
  function stub(parts, url) {
    var href = link(url);
    return '<div class="t-stub">' + parts.filter(Boolean).join('') + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">MyAnimeList ↗</a>' : '') + '</div>';
  }
  function kind(path) {
    var part = path.replace(/^\/v1\//, '').split(/[/?]/);
    if (part[0] === 'top' || part[0] === 'random' || part[0] === 'genres') return part[1] || 'anime';
    if (part[0] === 'reviews' || part[0] === 'recommendations') return part[1];
    if (part[0] === 'seasons' || part[0] === 'schedules' || part[0] === 'watch') return 'anime';
    return part[0] || 'general';
  }
  function lineOf(path) {
    var first = path.replace(/^\/v1\//, '').split(/[/?]/)[0];
    var map = { schedules: 'seasons', recommendations: 'reviews' };
    var name = map[first] || first;
    return /^(anime|manga|characters|people|users|seasons|top|genres|producers|clubs|magazines|watch|reviews|random)$/.test(name) ? 'var(--l-' + name + ')' : 'var(--l-general)';
  }

  function detail(d) {
    var title = d.title || d.name || d.username || d.canonicalUsername || 'Untitled';
    var jp = d.titleJapanese || d.nameKanji;
    var jpPath = d.titleJapanese ? 'data.titleJapanese' : 'data.nameKanji';
    var titlePath = d.title ? 'data.title' : d.name ? 'data.name' : d.username ? 'data.username' : 'data.canonicalUsername';
    var tags = names(d.genres);
    var text = d.synopsis || d.about;
    var dates = (d.aired || d.published || {}).string;
    return '<div class="t-main">' + cover(d.imageUrl || d.avatarUrl, title) + '<div>' +
      field(titlePath, esc(title), 't-title') + (jp ? field(jpPath, esc(jp), 't-jp') : '') +
      '<div class="t-nums">' +
        fact('data.score', 'Score', d.score ? '★ ' + esc(d.score) : null) +
        count('episodes', 'Episodes', d.episodes) + count('volumes', 'Volumes', d.volumes) + count('chapters', 'Chapters', d.chapters) +
        fact('data.rank', 'Rank', d.rank ? '#' + esc(d.rank) : null) +
        (typeof d.members === 'number' ? fact('data.members', 'Members', short(d.members)) : '') +
        fact('data.favorites', 'Favorites', typeof d.favorites === 'number' ? short(d.favorites) : null) +
        fact('data.established', 'Established', d.established ? esc(d.established) : null) +
      '</div>' + (tags ? field('data.genres', tags, 't-tags') : '') + '</div>' +
      (text ? field(d.synopsis ? 'data.synopsis' : 'data.about', esc(text), 't-syn') : '') + '</div>' +
      stub([
        d.type ? field('data.type', '<small>Type</small><b>' + esc(d.type) + '</b>') : '',
        d.status ? field('data.status', '<small>Status</small><b>' + esc(d.status) + '</b>') : '',
        !d.status && d.malId ? field('data.malId', '<small>Id</small><b>' + esc(d.malId) + '</b>') : '',
        dates && d.status ? field((d.aired ? 'data.aired' : 'data.published') + '.string', '<small>' + (d.aired ? 'Aired' : 'Published') + '</small><b>' + esc(dates) + '</b>', 'when') : ''
      ], d.url || d.profileUrl);
  }

  function entryName(e) { return e.title || e.name || e.animeTitle || e.username || e.canonicalUsername || (e.character && e.character.name) || (e.role && e.name) || ''; }
  function entryImage(e) { return image(e.imageUrl) || image(e.avatarUrl) || image(e.images && e.images.medium) || image(e.medium) || image(e.large) || image(e.character && e.character.imageUrl); }
  function entryPath(e, path) {
    var id = e.malId || e.animeId;
    var type = e.mediaType || kind(path);
    return id && /^(anime|manga|characters|people)$/.test(type) && !/\/(characters|staff|voices|news|forum|reviews)(\?|$)/.test(path) ? '/v1/' + type + '/' + id : null;
  }
  function list(entries, path, heading, prefix, max) {
    var items = entries.map(function (e) { return e || {}; });
    var pictures = items.filter(entryImage).length;
    if (items.length && pictures < items.length / 2) return rows(items, heading, prefix);
    return '<div class="t-list"><h3>' + heading + '</h3><div class="t-grid">' + items.slice(0, max || 8).map(function (e, i) {
      var to = entryPath(e, path);
      var src = entryImage(e);
      var line = e.score ? '★ ' + esc(e.score) : e.favorites ? '♥ ' + short(e.favorites) : e.role ? esc(e.role) : '';
      var inner = (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" width="225" height="318" referrerpolicy="no-referrer">' : '<div class="noimg"></div>') + '<span>' + esc(entryName(e)) + '</span>' + (line ? '<small>' + line + '</small>' : '');
      return to ? '<button type="button" class="t-item" data-go="' + esc(to) + '" title="GET ' + esc(to) + '" data-p="' + prefix + '.' + i + '">' + inner + '</button>' : '<div class="t-item" data-p="' + prefix + '.' + i + '">' + inner + '</div>';
    }).join('') + '</div></div>';
  }
  function rows(items, heading, prefix) {
    return '<div class="t-list"><h3>' + heading + '</h3><div class="t-rows">' + items.slice(0, 7).map(function (e, i) {
      var object = e && typeof e === 'object';
      var left = object ? entryName(e) || e.relation || e.year || e.type || 'Item ' + (i + 1) : e;
      var right = object ? (typeof e.count === 'number' ? number(e.count) : e.seasons ? e.seasons.join(', ') : e.role || e.score || e.date || e.aired || '') : '';
      if (right && typeof right === 'object') right = '';
      return '<div class="t-row" data-p="' + prefix + '.' + i + '"><span>' + esc(left) + '</span><b>' + esc(right) + '</b></div>';
    }).join('') + '</div></div>';
  }
  function bars(d) {
    var shades = ['#1f8f7f', '#2f6fc4', '#d99a14', '#c5402b', '#8a7fb8'];
    var part = function (name, title, keys) {
      var s = d[name];
      if (!s) return '';
      var total = keys.reduce(function (sum, k) { return sum + (s[k[0]] || 0); }, 0) || 1;
      return '<div><h3>' + title + field('data.' + name + '.meanScore', '<small>Mean score ' + esc(s.meanScore === null ? '–' : s.meanScore) + '</small>') + '</h3><div class="t-bar">' + keys.map(function (k, i) {
        return '<i style="width:' + ((s[k[0]] || 0) / total * 100) + '%;background:' + shades[i] + '"></i>';
      }).join('') + '</div><div class="t-key">' + keys.map(function (k, i) {
        return field('data.' + name + '.' + k[0], '<i style="background:' + shades[i] + '"></i>' + k[1] + ' <b>' + number(s[k[0]] || 0) + '</b>');
      }).join('') + '</div></div>';
    };
    var rest = [['completed', 'Completed'], ['onHold', 'On hold'], ['dropped', 'Dropped']];
    return '<div class="t-list"><div class="t-bars">' + part('anime', 'Anime', [['watching', 'Watching']].concat(rest, [['planToWatch', 'Plan to watch']])) + part('manga', 'Manga', [['reading', 'Reading']].concat(rest, [['planToRead', 'Plan to read']])) + '</div></div>';
  }
  function failure(result) {
    if (!result.status) return '<div class="t-err"><strong>No answer</strong><p>The API could not be reached from this browser. Your connection, or a blocker, may be in the way. The same request works with curl.</p></div>' + stub(['<span><small>Request</small><b>' + esc(result.path) + '</b></span>']);
    var error = (result.body && result.body.error) || {};
    return '<div class="t-err"><strong>' + result.status + '</strong><span class="stamp-code">' + esc(error.code || 'ERROR') + '</span><p>' + esc(error.message || 'The API answered with an error.') + '</p>' +
      (result.retryAfter ? '<p><b data-wait="' + result.retryAfter + '">Try again in ' + plural(result.retryAfter, 'second') + '.</b></p>' : '') + '</div>' +
      stub([error.requestId ? field('error.requestId', '<small>Request id, to quote when you report a problem</small><b>' + esc(String(error.requestId).slice(0, 18)) + '…</b>') : '']);
  }

  function ticket(result) {
    if (!result.ok) return failure(result);
    var d = result.body && result.body.data;
    var saved = result.meta.fetchedAt ? '<span><small>Data from</small><b>' + day(result.meta.fetchedAt) + '</b></span>' : '';
    if (Array.isArray(d)) {
      var more = result.meta.pagination;
      if (!d.length) return '<div class="t-err"><strong>Empty</strong><p>The request worked, and the list has nothing in it. That is a 200, not an error.</p></div>' + stub([saved]);
      return list(d, result.path, plural(d.length, 'result') + (more && more.hasNextPage ? ' on this page' : ''), 'data') + stub([saved, more ? field('meta.pagination.page', '<small>Page</small><b>' + esc(more.page) + '</b>') : '']);
    }
    if (d && typeof d === 'object') {
      if (d.anime && d.manga && d.anime.meanScore !== undefined) return bars(d) + stub([saved]);
      if (d.malId || d.username || d.canonicalUsername) return detail(d);
      var inside = Object.keys(d).filter(function (k) { return Array.isArray(d[k]) && d[k].length; });
      if (inside.length) {
        var first = inside.reduce(function (a, b) { return entryImage(d[b][0] || {}) && !entryImage(d[a][0] || {}) ? b : a; });
        return list(d[first], result.path, esc(first.charAt(0).toUpperCase() + first.slice(1)) + ': ' + d[first].length, 'data.' + first) + stub([saved, '<span><small>Also here</small><b>' + esc(inside.filter(function (k) { return k !== first; }).slice(0, 4).join(', ') || 'nothing else') + '</b></span>']);
      }
      return '<div class="t-list"><h3>Answer</h3><div class="t-rows">' + Object.keys(d).slice(0, 7).map(function (k) {
        var v = d[k] && typeof d[k] === 'object' ? JSON.stringify(d[k]) : String(d[k]);
        return '<div class="t-row" data-p="data.' + esc(k) + '"><span>' + esc(k) + '</span><b>' + esc(v.length > 90 ? v.slice(0, 90) + '…' : v) + '</b></div>';
      }).join('') + '</div></div>' + stub([saved]);
    }
    return '<div class="t-err"><strong>' + result.status + '</strong></div>' + stub([saved]);
  }
  var SKELETON = '<div class="t-main"><div class="t-cover shine"></div><div><div class="shine" style="height:30px;width:80%"></div><div class="shine" style="height:16px;width:46%;margin-top:12px"></div><div class="shine" style="height:46px;width:92%;margin-top:22px"></div><div class="shine" style="height:18px;width:64%;margin-top:20px"></div></div></div><div class="t-stub" style="--line:var(--ticket-2)"></div>';

  /** Plays the arrival of an answer when it is on screen, once. */
  function arrive(el) {
    if (el.jkEye) el.jkEye.disconnect();
    el.classList.remove('new', 'held');
    if (CALM || !('IntersectionObserver' in window)) return;
    el.classList.add('held');
    el.jkEye = new IntersectionObserver(function (entries) {
      if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
      el.jkEye.disconnect();
      el.classList.remove('held');
      el.classList.add('new');
    }, { threshold: .12 });
    el.jkEye.observe(el);
  }

  /* ---------- the runner: one request, its trip, its ticket and its JSON ---------- */

  /** `root` holds a form.ask; the parts below it are filled in here. Returns { run(path) }. */
  function runner(root, options) {
    var settings = options || {};
    var form = $('form.ask', root), input = $('input', form), out = $('[data-out]', root);
    var turn = 0, last = null, timer = 0;
    out.innerHTML = (settings.trip ? '<div class="trip"><div class="trip-line" aria-hidden="true"><i class="rail"></i><b class="stop"></b><b class="stop"></b><b class="stop"></b><span>You</span><span>Saved copy</span><span>MyAnimeList</span><i class="tram"><svg viewBox="0 0 184 52"><use href="#mini"/></svg></i></div><p class="trip-say" role="status"></p></div>' : '<p class="trip-say" role="status"></p>') +
      '<div class="result"><div class="ticket"></div><div class="json"><div class="json-head"><span data-status>–</span><span data-ms></span><span data-cache></span><span class="acts"><button type="button" class="pill" data-copy-json>Copy JSON</button><button type="button" class="pill" data-copy-curl>Copy curl</button></span></div><pre tabindex="0" aria-label="JSON answer, long lists shortened"></pre></div></div>';
    var paper = $('.ticket', out), pre = $('pre', out), say = $('.trip-say', out), trip = $('.trip-line', out);

    function light(path, from) {
      $$('.hot', out).forEach(function (el) { el.classList.remove('hot'); });
      if (!path) return;
      var line = $$('.ln', pre).filter(function (el) { return el.dataset.p === path; })[0];
      if (line && from !== 'json') {
        line.classList.add('hot');
        pre.scrollTo({ top: line.offsetTop - pre.offsetTop - 60, behavior: CALM ? 'auto' : 'smooth' });
      } else if (from === 'json') {
        $$('[data-p]', paper).forEach(function (el) { if (el.dataset.p === path) el.classList.add('hot'); });
      }
    }
    paper.addEventListener('pointerover', function (e) { var el = e.target.closest('[data-p]'); if (el) light(el.dataset.p, 'ticket'); });
    paper.addEventListener('focusin', function (e) { var el = e.target.closest('[data-p]'); if (el) light(el.dataset.p, 'ticket'); });
    pre.addEventListener('pointerover', function (e) { var el = e.target.closest('.ln'); if (el) light(el.dataset.p, 'json'); });
    out.addEventListener('pointerleave', function () { light(null); });
    paper.addEventListener('click', function (e) { var el = e.target.closest('[data-go]'); if (el) run(el.dataset.go); });
    // A picture that does not load leaves its paper-colored frame, not a broken icon.
    paper.addEventListener('error', function (e) { if (e.target.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true);
    $('[data-copy-json]', out).addEventListener('click', function (e) { if (last && last.body) copy(JSON.stringify(last.body, null, 2), e.currentTarget, 'Copied'); });
    $('[data-copy-curl]', out).addEventListener('click', function (e) { copy('curl "' + ORIGIN + input.value + '"', e.currentTarget, 'Copied'); });

    function move(at, time) { trip.style.setProperty('--t', time + 's'); trip.style.setProperty('--at', at); }

    /* One trip per request. The train leaves with it and waits at the saved copy, since only the answer tells where the
       request went. Then it goes on to MyAnimeList if the request did, turns around and brings the ticket home, as fast
       as the answer was. Someone who asked for less motion sees it standing where the request got to. */
    var OUT = .45, TURN = .26;
    function ride(mine, result, way, deliver) {
      if (!trip) { deliver(); return; }
      trip.classList.toggle('shut', way === 'shut');
      trip.classList.toggle('halt', way === 'none');
      if (CALM || way === 'none') { move(way === 'far' ? 1 : way === 'none' ? 0 : .5, .3); deliver(); return; }
      var home = .4 + .7 * (1 - pace(result.ms)), clock = 0;
      function then(seconds, step) { clock += seconds * 1000; setTimeout(function () { if (mine === turn) step(); }, clock); }
      then(Math.max(0, OUT - result.ms / 1000), function () { if (way === 'far') move(1, home * .6); });
      then(way === 'far' ? home * .6 : 0, function () { trip.classList.add('back', 'loaded'); });
      then(TURN, function () { move(0, home); });
      then(home, function () { trip.classList.remove('loaded'); deliver(); });
      then(.5, function () { trip.classList.remove('back'); });
    }

    function run(path) {
      var mine = ++turn;
      clearInterval(timer);
      input.value = path;
      root.classList.add('loading');
      paper.className = 'ticket'; paper.innerHTML = SKELETON;
      say.textContent = 'On the way…';
      if (trip) { trip.classList.remove('shut', 'halt', 'back', 'loaded'); trip.parentNode.style.setProperty('--line', lineOf(path)); if (!CALM) move(.5, OUT); }
      if (settings.onrun) settings.onrun(path);
      return call(path).then(function (result) {
        if (mine !== turn) return result;
        last = result;
        root.classList.remove('loading');
        var from = origin(result);
        say.innerHTML = from.html + (result.status ? ' <span>Answered in ' + number(result.ms) + ' ms.</span>' : '');
        ride(mine, result, from.way, function () { print(path, result); });
        $('[data-status]', out).textContent = result.status ? result.status + (result.ok ? ' OK' : '') : 'no answer';
        $('[data-status]', out).className = result.ok ? 'ok' : 'err';
        $('[data-ms]', out).textContent = result.status ? result.ms + ' ms' : '';
        $('[data-cache]', out).textContent = result.status ? 'cache: ' + result.cache : '';
        pre.innerHTML = result.body ? jsonLines(result.body) : '<span class="ln c">No JSON came back.</span>';
        pre.scrollTop = 0; arrive(pre);
        return result;
      });
    }
    function print(path, result) {
      paper.style.setProperty('--line', lineOf(path));
      paper.innerHTML = ticket(result); arrive(paper);
      var wait = $('[data-wait]', paper);
      if (!wait) return;
      var left = Number(wait.dataset.wait);
      timer = setInterval(function () { left -= 1; wait.textContent = left > 0 ? 'Try again in ' + plural(left, 'second') + '.' : 'You can try again now.'; if (left <= 0) clearInterval(timer); }, 1000);
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); var path = toPath(input.value); if (path) run(path); });
    return { run: run };
  }

  /** What someone typed, as a path: a full URL, a path with or without its slash or /v1, or a name to search. */
  function toPath(text) {
    var value = text.trim();
    if (!value) return null;
    value = value.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/{2,}/, '/');
    if (/^\/?(v1|v4|health)(\/|\?|$)/.test(value)) return value.charAt(0) === '/' ? value : '/' + value;
    if (value.charAt(0) === '/') return value;
    if (/^(anime|manga|characters|people|users|seasons|schedules|top|genres|producers|clubs|magazines|watch|reviews|recommendations|random)(\/|\?)/.test(value)) return '/v1/' + value;
    return '/v1/anime?q=' + encodeURIComponent(value).replace(/%20/g, '+');
  }

  /* ---------- the coffee count ---------- */

  // Donations pay for time: a dollar is three days, and ten dollars, a month, fill a machine of 15 cans. So a can is two
  // days, a dollar lights one and a half, and the server drinks one every two days. Until when it is paid comes from the
  // counter on lucashdo.com. No answer, or an answer with another price than the one the pages say, is null and shows
  // no time at all: never a guess and never the last one seen.
  var CAN = 2, DOLLAR = 3, FULL = 30, DAY = 864e5;
  function paid() {
    return fetch('https://lucashdo.com/api/goals/jikan', { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined }).then(function (response) {
      return response.ok ? response.json() : null;
    }).then(function (g) {
      if (!g || g.currency !== 'USD' || g.days !== FULL || g.days / g.goal !== DOLLAR || typeof g.active !== 'boolean') return null;
      if (!g.active) return { days: 0, ends: null, goal: goal(g) };
      var ends = Date.parse(g.until), days = Math.max(0, Math.ceil((ends - Date.now()) / DAY));
      return isNaN(days) ? null : { days: days, ends: days ? ends : null, goal: goal(g) };
    }).catch(function () { return null; });
  }
  /** What came in this month, towards the ten dollars that every month asks for. The counter names the month and starts it
      over, so the clock of whoever visits has no say. Null when it names none: then there is no goal to show. */
  function goal(g) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(g.month) || typeof g.raised !== 'number' || g.raised < 0) return null;
    return { month: new Date(g.month + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }), raised: Math.round(g.raised * 100) / 100 };
  }
  function date(time) { return new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: time - Date.now() > 300 * DAY ? 'numeric' : undefined }); }
  /** What the drawing shows for that time: nothing left, the last can, or more. */
  function tally(time) { return !time ? 'quiet' : !time.days ? 'empty' : time.days <= CAN ? 'low' : 'on'; }
  /** A lit can for every two days, half a can for one day, and what the next dollar would light, or the next few. The
      halves of the price tags are a dollar each: given, next or neither. Given is what the month has so far, or, where
      no month is shown, what the days that are left are worth. */
  function light(root, days, dollars, raised) {
    var full = days / CAN, next = dollars || 1, after = full + next * DOLLAR / CAN, given = raised === undefined ? Math.ceil(days / DOLLAR) : Math.floor(raised);
    $$('.can', root).forEach(function (can, i) {
      can.classList.toggle('lit', i + 1 <= full);
      can.classList.toggle('half', i < full && i + 1 > full);
      can.classList.toggle('next', i + 1 > full && i < after);
      can.classList.toggle('part', i < after && i + 1 > after);
    });
    $$('.dollar', root).forEach(function (dollar, i) {
      dollar.classList.toggle('lit', i < given);
      dollar.classList.toggle('next', i >= given && i < given + next);
    });
    root.style.setProperty('--share', Math.min(1, days / FULL));
  }
  /** The days come in one at a time, in about two seconds: `each` gets every count, and stops it all by answering false. */
  function pour(from, to, each) {
    var step = Math.max(1, Math.ceil((to - from) / 100)), pause = Math.min(130, 2000 * step / (to - from));
    return new Promise(function (done) {
      (function next(days) {
        var last = CALM || days >= to;
        if (each(last ? to : days) === false) return;
        if (last) done(); else setTimeout(next, pause, days + step);
      })(from);
    });
  }
  function watch(el, options, then) {
    new IntersectionObserver(function (entries, eye) {
      if (entries.some(function (entry) { return entry.isIntersecting; })) { eye.disconnect(); then(el); }
    }, options).observe(el);
  }
  /** An invitation to /support. It asks for the time when it is about to come into view, says it in the words of its own
      data-on or data-empty, and lights its cans once they are on the screen. Without an answer it stays as written. */
  function invite(root) {
    var words = $('[data-on]', root);
    root.dataset.tally = 'loading';
    paid().then(function (time) {
      root.dataset.tally = tally(time);
      if (!time) return;
      words.innerHTML = time.days ? words.dataset.on.replace('{until}', date(time.ends)) : words.dataset.empty;
      light(root, 0);
      watch(root, { threshold: .4 }, function () { pour(0, time.days, function (days) { light(root, days); }); });
    });
  }
  if ('IntersectionObserver' in window) $$('[data-invite]').forEach(function (el) { watch(el, { rootMargin: '500px' }, invite); });

  /* ---------- page furniture ---------- */

  function copy(text, button, done) {
    var label = $('[data-label]', button) || button;
    var before = button.dataset.before || (button.dataset.before = label.textContent);
    function ok() { label.textContent = done || 'Copied'; button.classList.add('ok'); clearTimeout(button.jkTimer); button.jkTimer = setTimeout(function () { label.textContent = before; button.classList.remove('ok'); }, 1900); }
    function old() {
      var area = document.createElement('textarea');
      area.value = text; area.style.position = 'fixed'; area.style.opacity = '0';
      document.body.appendChild(area); area.select();
      try { if (document.execCommand('copy')) ok(); } catch (e) { /* nothing left to try */ }
      area.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, old); else old();
  }

  var burger = $('.burger'), nav = $('.nav');
  if (burger) burger.addEventListener('click', function () {
    burger.setAttribute('aria-expanded', String(nav.classList.toggle('open')));
  });
  $$('[data-base]').forEach(function (el) { el.textContent = ORIGIN; });
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-copy]');
    if (el) copy(el.dataset.copy === 'base' ? ORIGIN : $(el.dataset.copy).textContent, el, 'Copied');
  });

  // Tokyo's hour sets the sky. The clock is a button: each press moves the sky on, to see the others.
  var SKIES = ['dawn', 'day', 'dusk', 'night'];
  var wanted = new URLSearchParams(location.search).get('sky');
  if (SKIES.indexOf(wanted) >= 0) document.documentElement.dataset.sky = wanted;
  function tokyo() { return new Date(Date.now() + 9 * 3600000); }
  function tick() { $$('[data-tokyo]').forEach(function (el) { el.textContent = tokyo().toISOString().slice(11, 16); }); }
  tick(); setInterval(tick, 10000);
  $$('[data-sky-next]').forEach(function (el) {
    el.addEventListener('click', function () {
      var root = document.documentElement;
      root.classList.add('sky-moving');
      root.dataset.sky = SKIES[(SKIES.indexOf(root.dataset.sky) + 1) % 4];
    });
  });

  if ('IntersectionObserver' in window) {
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.target.classList.contains('case')) entry.target.classList.toggle('play', entry.isIntersecting);
        else if (entry.isIntersecting) { entry.target.classList.add('in'); seen.unobserve(entry.target); }
      });
    }, { threshold: .12 });
    $$('.reveal, .case').forEach(function (el) { seen.observe(el); });
  } else $$('.reveal').forEach(function (el) { el.classList.add('in'); });

  window.JK = { BASE: BASE, ORIGIN: ORIGIN, CALM: CALM, FULL: FULL, DOLLAR: DOLLAR, CAN: CAN, DAY: DAY, paid: paid, date: date, tally: tally, light: light, pour: pour, $: $, $$: $$, esc: esc, number: number, age: age, day: day, image: image, call: call, used: used, origin: origin, ticket: ticket, lineOf: lineOf, runner: runner, toPath: toPath, copy: copy, arrive: arrive, pace: pace, tokyo: tokyo, SKELETON: SKELETON };
})();
