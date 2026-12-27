// vedi-family cast (family-cast): the TV page kit, one copy for Live Threads', Page Reader's and Web to TV's TV pages,
// synced into each app's family/cast/receiver/ (never edit it there) and published beside each page as kit/kit.js.
// Base: Web to TV's (lucerna@cb8e82e:receiver/receiver.js: the timings, the heartbeat and phone lost, SENDER_DISCONNECTED,
// the key map and throttle, touch from the capabilities, fit(), the 5-minute rest), with the patterns it took from
// Page Reader's and Live Threads' pages (bobbin@2004efc, spool@894e264: last sender wins, the 2 s finish hold, the
// 960 x 540 stage). Rows code-media-receiver-core, code-media-receiver-look, ui-tv-* (vedi-family cast/RULES.md).
//
// A page loads Google's Cast library (or, on localhost with ?stub=1, the test stub), then kit/kit.js, then its own
// receiver.js, which calls VediKit.start({...}) once. The kit owns the Cast plumbing and the shared pieces of every
// page; the page keeps its own messages, screens and words. ES2017 only (old Cast firmware, Web to TV's R8): no ?.,
// no ??, no object spread, no catch without a binding.
//
// The shared envelope on the app's channel (code-media-tv-messages, answer e):
//   phone → TV  hello {v, tvName}   ping {at}   pong {at}
//   TV → phone  ping {at}           pong {at, paused}
// Everything else goes to the page's onMessage. Every message a phone sends carries a rising seq (family-cast numbers
// them; Web to TV numbers its own): one at or below the last this page took from that phone is old (a repeat, or
// overtaken) and is dropped. hello starts that phone's count again; a message without seq (an older app) is taken.
// The cases both sides test: test/envelope-fixtures.json.
(function (global) {
  'use strict';

  var params = new URLSearchParams(location.search);
  var local = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  /** cast: on a Cast device; stub: the test stub on this PC (?stub=1); preview: a browser showing one state (?preview=). */
  var MODE = global.VEDI_KIT_MODE || (params.has('preview') ? 'preview' : (params.get('stub') === '1' && local ? 'stub' : 'cast'));

  /** Timings (Web to TV's T; FAMILY-LESSONS § 5). Tests on the stub may shorten them with window.VEDI_KIT_TIMINGS. */
  var T = {
    HEARTBEAT_MS: 5000,     // the TV pings the phone this often
    PHONE_LOST_MS: 15000,   // this long without a word from a phone that answers pings: "Lost contact with your phone"
    FINISH_HOLD_MS: 2000,   // an item's finish counts only if it is still true this much later (a skip reports one)
    KEY_THROTTLE_MS: 700,   // one remote action per press, of a kind at most this often
    REST_MS: 300000,        // the end and a lost phone give way to the idle screen after 5 min (a still board burns in)
    TICK_MS: 1000,
    BACK_AGAIN_MS: 3000,    // stopOnLeave: "Press Back again to stop casting" shows this long; a Back within it leaves
    LEAVE_STOP_MS: 300,     // stopOnLeave: the page ends the session this long after telling the phone it left
    NEXT_MS: 30000,         // the end page: this long for the next item to load after OK, then the page is back
    GETTING_MS: 60000,      // the waiting page: "Getting …" for this long with nothing coming, then ready again
    HELD_MS: 800            // "Paused" and "voicing…" show only once they have lasted this long (body.vk-*-held)
  };
  if (global.VEDI_KIT_TIMINGS && MODE !== 'cast') {
    Object.keys(global.VEDI_KIT_TIMINGS).forEach(function (k) { T[k] = global.VEDI_KIT_TIMINGS[k]; });
  }

  var KEY = {
    Enter: 'ok', Select: 'ok', Accept: 'ok', ' ': 'ok',
    MediaPlayPause: 'playpause', MediaPlay: 'play', MediaPause: 'pause',
    ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Left: 'left', Right: 'right', Up: 'up', Down: 'down',
    Escape: 'back', Backspace: 'back', GoBack: 'back', BrowserBack: 'back',
    MediaTrackNext: 'next', MediaTrackPrevious: 'previous', MediaRewind: 'rewind', MediaFastForward: 'forward'
  };
  var KEYCODE = { 13: 'ok', 37: 'left', 38: 'up', 39: 'right', 40: 'down', 8: 'back', 27: 'back', 461: 'back', 10009: 'back',
    179: 'playpause', 415: 'play', 19: 'pause', 176: 'next', 177: 'previous', 412: 'rewind', 417: 'forward' };

  /** The touch buttons' icons: Web to TV's drawings (lucerna receiver/index.html, nav.hub), 24-unit view box. */
  var SVG = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"';
  var ICONS = {
    previous: '<svg ' + SVG + ' width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5L8 12l10 7z" fill="currentColor"></path><path d="M6 5v14"></path></svg>',
    next: '<svg ' + SVG + ' width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5l10 7-10 7z" fill="currentColor"></path><path d="M18 5v14"></path></svg>',
    back10: '<svg ' + SVG + ' width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"></path><path d="M3 4v5h5"></path></svg>',
    playpause: '<svg ' + SVG + ' class="vk-i-pause" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14M16 5v14"></path></svg>' +
      '<svg ' + SVG + ' class="vk-i-play" width="30" height="30" fill="currentColor" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><path d="M8 5l11 7-11 7z"></path></svg>'
  };

  function $(id) { return document.getElementById(id); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  /** A remote key's family name ('ok', 'left', 'playpause', 'back', ...), or null; for a page's keyup or its own checks. */
  function keyName(e) { return (e && (KEY[e.key] || KEYCODE[e.keyCode])) || null; }
  function cls(el, name, on) { if (el) el.classList.toggle(name, !!on); }
  function now() { return Date.now(); }

  /** A speed as every family app writes it (row ui-speed-label): one decimal at least, "1.0×", "1.25×", "0.8×". */
  function speedLabel(x) {
    var h = Math.round(Number(x) * 100);
    var whole = Math.floor(h / 100), rest = h % 100;
    return rest % 10 === 0 ? whole + '.' + (rest / 10) + '×' : whole + '.' + (rest < 10 ? '0' : '') + rest + '×';
  }

  /** m:ss (h:mm:ss from an hour). */
  function clock(sec) {
    sec = Math.max(0, Math.floor(sec));
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    var ss = (s < 10 ? '0' : '') + s;
    return h ? h + ':' + (m < 10 ? '0' : '') + m + ':' + ss : m + ':' + ss;
  }

  /**
   * The spoken text as spans (row ui-highlight-word-underline): one span.s per sentence voiced from the text, holding a
   * span.w per word with times, and span.plain for what is between. sentences: [{start, end, from, to, words: [{start,
   * end, from, to}]}], offsets into text (to exclusive), times in ms. Returns {el, spans: [{el, start, end, words}],
   * words: [{el, start, end, sentence}]}.
   */
  function spokenText(text, sentences) {
    text = text || '';
    var inner = document.createElement('div');
    inner.className = 'inner';
    var sourced = (sentences || []).filter(function (s) { return s.from != null && s.to != null; })
      .slice().sort(function (a, b) { return a.from - b.from; });
    var spans = [], words = [], at = 0;
    function plain(parent, from, to, className) {
      if (to <= from) return;
      if (className) { var p = document.createElement('span'); p.className = className; p.textContent = text.slice(from, to); parent.appendChild(p); }
      else parent.appendChild(document.createTextNode(text.slice(from, to)));
    }
    sourced.forEach(function (s) {
      if (s.from < at) return;
      plain(inner, at, s.from, 'plain');
      var span = document.createElement('span');
      span.className = 's';
      var entry = { el: span, start: s.start, end: s.end, words: [] };
      var w = (s.words || []).filter(function (x) { return x.from >= s.from && x.to <= s.to && x.to > x.from; })
        .slice().sort(function (a, b) { return a.from - b.from; });
      var wat = s.from;
      w.forEach(function (x) {
        if (x.from < wat) return;
        plain(span, wat, x.from, null);
        var we = document.createElement('span');
        we.className = 'w';
        we.textContent = text.slice(x.from, x.to);
        span.appendChild(we);
        var word = { el: we, start: x.start, end: x.end, sentence: entry };
        entry.words.push(word);
        words.push(word);
        wat = x.to;
      });
      plain(span, wat, s.to, null);
      if (!entry.words.length) span.classList.add('nowords');
      inner.appendChild(span);
      spans.push(entry);
      at = s.to;
    });
    plain(inner, at, text.length, 'plain');
    return { el: inner, spans: spans, words: words };
  }

  /**
   * Marks what is being said at ms: the sentence (.now; .said once past), and in it the word (.now on one span.w).
   * Returns the current sentence's entry, or null.
   */
  function markSpoken(spans, ms) {
    var current = null;
    spans.forEach(function (s) {
      var isNow = ms >= s.start && ms < s.end + 200;
      s.el.classList.toggle('now', isNow);
      s.el.classList.toggle('said', ms >= s.end + 200);
      var wi = -1;
      if (isNow) {
        current = s;
        // Before the first word is heard the mark is already on it, so the line doesn't jump from sentence to word.
        for (var i = 0; i < s.words.length; i++) if (s.words[i].start <= ms) wi = i;
        if (wi < 0 && s.words.length) wi = 0;
      }
      for (var j = 0; j < s.words.length; j++) s.words[j].el.classList.toggle('now', j === wi);
    });
    return current;
  }

  // ---- reading along (FAM-236): one rule for every page that reads -----------------------------------------------------

  /** The spoken sentence, in px at text size 1: the first of these at which it is seen whole. Around it: 26 (kit.css). */
  var READ_SIZES = [40, 36, 32, 28];
  var READ_AIR = 16; // kept free over and under the words

  /**
   * The words being read, large and in the middle of the box, which the page gives the free room between its head and
   * its foot (a flex item with `flex: 1`, or a grid row of `minmax(0, 1fr)`; never as high as its content). One row a
   * sentence: the spoken one at 40 px, or the next step down at which it fits whole; round it, small and grey, the one
   * before and the one after, while there is room. opts.all (a post): as many of the text's sentences as there is room for.
   * At the smallest size a sentence that is still too long shows whole lines, which move along with the spoken word.
   *
   *   var read = VediKit.reader('text');
   *   read.set(text, sentences)   as spokenText takes them; those without a place in the text (a card being read) are
   *                               times only: while one is said no sentence here is tinted
   *   read.draw(ms, totalMs)      each frame; measures only when something changed. totalMs: for a text without times
   *   read.clear(), read.refit(), read.wordMode(on) (the phone's "Underline the spoken word")
   */
  function reader(box, opts) {
    box = typeof box === 'string' ? $(box) : box;
    opts = opts || {};
    var around = opts.all ? Infinity : 1;
    var inner = null, rows = [], others = [], fitted = null, version = 0, moves = null, still = false;
    box.classList.add('vk-read', 'vk-text');
    if (!box.hasAttribute('data-vk-words')) wordMode(true);

    function wordMode(on) { box.setAttribute('data-vk-words', on ? '1' : '0'); cls(box, 'vk-word-mode', on); }
    function clear() { box.textContent = ''; inner = null; rows = []; others = []; fitted = null; moves = null; }
    function refit() { version++; }

    function set(text, sentences) {
      clear();
      if (!text) return;
      inner = document.createElement('div');
      inner.className = 'vk-read-in';
      box.appendChild(inner);
      others = (sentences || []).filter(function (s) { return s.from == null || s.to == null; });
      var built = spokenText(text, sentences), at = 0, first = [];
      still = !built.spans.length;
      Array.prototype.slice.call(built.el.childNodes).forEach(function (n) {
        if (!still && !n.classList.contains('s')) {   // what isn't voiced stands with the sentence before it
          if (rows.length) rows[rows.length - 1].el.appendChild(n); else first.push(n);
          return;
        }
        var p = document.createElement('p');
        p.className = 'vk-row';
        first.forEach(function (x) { p.appendChild(x); });
        first = [];
        p.appendChild(n);
        inner.appendChild(p);
        rows.push({ el: p, span: built.spans[at++] || null });
      });
      cls(box, 'vk-still-text', still);
    }

    function room() { return box.clientHeight - READ_AIR; }
    function high() { return inner.offsetHeight; }

    function fit(i) {
      var row = rows[i].el;
      moves = null;
      cls(inner, 'moves', false);
      inner.style.maxHeight = '';
      rows.forEach(function (r, j) { cls(r.el, 'at', j === i); r.el.hidden = j !== i; r.el.style.fontSize = ''; r.el.style.transform = ''; });
      var whole = READ_SIZES.some(function (px) { row.style.fontSize = 'calc(' + px + 'px * var(--scale))'; return high() <= room(); });
      if (whole) {
        // The nearest first; a side that has no room for its next one is done.
        var up = true, down = true;
        for (var n = 1; n <= around && (up || down); n++) {
          up = up && add(i - n);
          down = down && add(i + n);
        }
        return;
      }
      var line = parseFloat(getComputedStyle(row).lineHeight) || 1;
      var shown = Math.max(1, Math.floor((room() + 1) / line));
      moves = { row: row, line: line, shown: shown, lines: Math.round(row.offsetHeight / line), top: 0 };
      cls(inner, 'moves', true);
      inner.style.maxHeight = shown * line + 'px';
    }
    function add(j) {
      if (!rows[j]) return false;
      rows[j].el.hidden = false;
      if (high() <= room()) return true;
      rows[j].el.hidden = true;
      return false;
    }
    /** A text that is too long moves by whole lines: the spoken word on the second line shown. */
    function follow(y) {
      var top = Math.floor(y / moves.line) - (moves.shown > 1 ? 1 : 0);
      top = Math.max(0, Math.min(moves.lines - moves.shown, top));
      if (top === moves.top) return;
      moves.top = top;
      moves.row.style.transform = 'translateY(' + -top * moves.line + 'px)';
    }

    function draw(ms, totalMs) {
      if (!rows.length) return null;
      var i = 0, k;
      if (!still) for (k = 0; k < rows.length; k++) if (rows[k].span.start <= ms) i = k;
      var s = rows[i].span;
      var away = !still && others.some(function (o) { return o.start <= ms && (o.start > s.start || ms < s.start); });
      var word = null;
      if (s && !away && s.words.length) {
        word = s.words[0];   // on the first word before it is heard, so the line doesn't jump from sentence to word
        s.words.forEach(function (w) { if (w.start <= ms) word = w; });
      }
      rows.forEach(function (r, j) {
        if (!r.span) return;
        cls(r.span.el, 'now', j === i && !away);
        r.span.words.forEach(function (w) { cls(w.el, 'now', w === word); });
      });
      if (!box.clientHeight) { fitted = null; return s; }   // not on show: measured once it is
      var key = [i, box.clientWidth, box.clientHeight, document.documentElement.style.getPropertyValue('--scale'), version].join('|');
      if (key !== fitted) { fitted = key; fit(i); }
      if (moves) {
        var part = s ? (ms - s.start) / Math.max(1, s.end - s.start) : totalMs ? ms / totalMs : 0;
        follow(word ? word.el.offsetTop + Math.min(word.el.offsetHeight, moves.line) / 2 : Math.min(0.999, Math.max(0, part)) * moves.row.offsetHeight);
      }
      return s;
    }

    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', refit);
    return { el: box, set: set, draw: draw, clear: clear, refit: refit, wordMode: wordMode };
  }

  /**
   * A text's sentences from its words' times alone, for a phone that sends no sentences (Later Today's): [{start, end,
   * from, to, words}]. A full stop after a short capitalised word ("Dr.", "St.", an initial) or before a small letter ends
   * nothing; a new line always does.
   */
  function sentencesOf(text, words) {
    var ends = [], re = /[.!?…]+["'”’)\]]*(?=\s)|\n+/g, m;
    while ((m = re.exec(text))) {
      var before = text.slice(0, m.index).split(/\s/).pop();
      var next = text.slice(m.index + m[0].length).replace(/^\s+/, '').charAt(0);
      var line = m[0].charAt(0) === '\n';
      var short = m[0] === '.' && /^[("“‘]*[A-Z][a-z]{0,2}$/.test(before) && !/^(I|It|He|We|Me|Us|So|No|Yes|Go|Do|Up|On|In)$/.test(before);
      if (line || (!short && next && next.toUpperCase() === next)) ends.push(m.index + (line ? 0 : m[0].length));
    }
    ends.push(text.length);
    var out = [], from = 0;
    var sorted = (words || []).slice().sort(function (a, b) { return a.from - b.from; });
    ends.forEach(function (end) {
      while (from < end && /\s/.test(text.charAt(from))) from++;
      if (from >= end) return;
      var own = sorted.filter(function (w) { return w.from >= from && w.from < end; });
      var last = out[out.length - 1];
      if (own.length) out.push({ start: own[0].start, end: own[own.length - 1].end, from: from, to: end, words: own });
      else if (last) last.to = end;
      if (own.length || last) from = end;   // before the first timed word: it goes with the sentence that follows
    });
    return out;
  }

  /** A side column only while it has something to show (FAM-236): without it the words have the whole width. */
  function side(el, on) {
    el = typeof el === 'string' ? $(el) : el;
    el.hidden = !on;
    cls(el.parentNode, 'vk-alone', !on);
  }

  // ---- the end, with what comes next (FAM-237) ------------------------------------------------------------------------

  var boards = [];
  function make(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text != null) e.textContent = text;
    return e;
  }

  /**
   * The end of an item, one page for every app (row ui-tv-end): "Finished", its title, and what comes next as a card with
   * the ring round it, which OK (or a tap) starts. Nothing starts by itself. box: an empty element that fills the free room.
   *
   *   var end = VediKit.endPage('endBox', { onPlay: function (item) { ... }, onBack: function () { ... } });
   *   end.draw({ label: 'Finished', title, line, nextLabel: 'Next in your library',
   *              next: [{ id, title, line, icon, status, live }] })
   *   end.key(name)   from the page's onKey while the end is on show: true when the key was used
   *
   * next: one item, or up to three (Left and Right choose). An item without an id (an older app on the phone) can't be
   * asked for: its card has no ring and the line says to choose it on the phone. icon: the paths of a 24 x 24 line icon.
   * onPlay asks the phone and shows "Starting <title>"; more presses count for nothing until something loads. When nothing
   * has come in 30 s (NEXT_MS), onBack shows the page again.
   */
  function endPage(box, opts) {
    box = typeof box === 'string' ? $(box) : box;
    opts = opts || {};
    var items = [], cards = [], chosen = 0, waiting = null;
    box.classList.add('vk-end');

    function touch() { return document.body.classList.contains(opts.touchClass || 'touch'); }
    function select(i, focus) {
      chosen = i;
      cards.forEach(function (c, j) { cls(c, 'sel', j === i && !!items[j].id && !touch()); });
      if (focus !== false && cards[i] && items[i].id) cards[i].focus();
    }
    /** Where all of it does not fit, titles give up whole lines: the heading one, the next ones to one, the heading to one (FAM-259). */
    function fit() {
      if (!box.clientHeight) return;   // not on show: measured once it is
      var head = box.querySelector('.vk-end-title'), nexts = box.querySelectorAll('.vk-next-title');
      var steps = [['', ''], [2, ''], [2, 2], [2, 1], [1, 1]];
      for (var i = 0; i < steps.length; i++) {
        if (head) head.style.webkitLineClamp = steps[i][0];
        for (var j = 0; j < nexts.length; j++) nexts[j].style.webkitLineClamp = steps[i][1];
        var all = 0;
        for (var c = box.firstElementChild; c; c = c.nextElementSibling) {
          var st = getComputedStyle(c);
          all += c.offsetHeight + parseFloat(st.marginTop) + parseFloat(st.marginBottom);
        }
        if (all <= box.clientHeight) return;
      }
    }
    if (global.ResizeObserver) new global.ResizeObserver(fit).observe(box);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', fit);
    function draw(m) {
      arrived();
      items = (Array.isArray(m.next) ? m.next : m.next ? [m.next] : []).filter(Boolean).slice(0, 3);
      chosen = 0;
      box.textContent = '';
      if (m.label) box.appendChild(make('p', 'vk-label', m.label));
      if (m.title) box.appendChild(make('h1', 'vk-end-title', m.title));
      if (m.line) box.appendChild(make('p', 'vk-end-line', m.line));
      cards = [];
      if (!items.length) { fit(); return; }
      if (m.nextLabel) box.appendChild(make('p', 'vk-label vk-next-label', m.nextLabel));
      var row = box.appendChild(make('div', 'vk-next' + (items.length > 1 ? ' many' : '')));
      cards = items.map(function (it, i) {
        var c = make('button', 'vk-next-card');
        c.type = 'button';
        c.disabled = !it.id;
        if (it.icon) {
          var k = c.appendChild(make('span', 'vk-kind'));
          k.innerHTML = '<svg ' + SVG + ' fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"></svg>';
          [].concat(it.icon).forEach(function (d) {
            var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            p.setAttribute('d', d);
            k.firstChild.appendChild(p);
          });
        }
        var w = c.appendChild(make('span', 'vk-next-words'));
        if (it.live || it.status) w.appendChild(make('span', 'vk-next-status' + (it.live ? ' live' : ''), it.live ? 'LIVE' : it.status));
        w.appendChild(make('span', 'vk-next-title', it.title));
        if (it.line) w.appendChild(make('span', 'vk-next-line', it.line));
        if (it.id) c.insertAdjacentHTML('beforeend', '<svg ' + SVG + ' class="vk-go" fill="currentColor"><path d="M8 5l11 7-11 7z"></path></svg>');
        c.addEventListener('focus', function () { if (chosen !== i) select(i, false); });
        c.addEventListener('click', function () { play(i); });
        row.appendChild(c);
        return c;
      });
      box.appendChild(make('p', 'vk-end-hint', !items[0].id ? 'Choose it on your phone to keep going'
        : touch() ? (items.length > 1 ? 'Tap one to play, or choose on your phone' : 'Tap to play, or choose on your phone')
          : 'Press OK to play, or choose on your phone'));
      fit();
      select(0);
    }
    function play(i) {
      var it = items[i];
      if (waiting || !it || !it.id) return false;
      waiting = setTimeout(function () { waiting = null; if (opts.onBack) opts.onBack(it); }, T.NEXT_MS);
      if (opts.onPlay) opts.onPlay(it);
      return true;
    }
    /** Something is loading (or the page is drawn anew): the wait for the next item is over. */
    function arrived() { clearTimeout(waiting); waiting = null; }
    function key(k) {
      if (k === 'ok' || k === 'playpause' || k === 'play') return play(chosen);
      if (cards.length > 1 && (k === 'left' || k === 'right')) {
        select(Math.max(0, Math.min(cards.length - 1, chosen + (k === 'right' ? 1 : -1))));
        return true;
      }
      return false;
    }
    var page = { el: box, draw: draw, key: key, arrived: arrived };
    boards.push(page);
    return page;
  }

  // ---- the waiting page (FAM-238) ----------------------------------------------------------------------------------------

  /**
   * The waiting page's words (row ui-tv-idle): "Ready to play from <app> on your phone" (opts.verb: "read" for a reader).
   * getting(words): the phone has asked for something, so "Getting the page…" with the bar; ready again when nothing has
   * come in a minute (GETTING_MS), or with ready(). The box holds the wordmark; the kit adds the line and the bar.
   */
  function waitingPage(box, opts) {
    box = typeof box === 'string' ? $(box) : box;
    box.classList.add('vk-idle');
    var line = make('p', 'vk-ready'), bar = make('span', 'vk-bar'), timer = null, foot = box.querySelector('.vk-foot');
    [line, bar].forEach(function (e) { if (foot) box.insertBefore(e, foot); else box.appendChild(e); });
    function ready() {
      clearTimeout(timer);
      line.textContent = 'Ready to ' + (opts.verb || 'play') + ' from ' + opts.app + ' on your phone';
      cls(bar, 'off', true);
    }
    function getting(words) {
      clearTimeout(timer);
      line.textContent = words;
      cls(bar, 'off', false);
      if (MODE !== 'preview') timer = setTimeout(ready, T.GETTING_MS);
    }
    ready();
    return { el: box, ready: ready, getting: getting };
  }

  // ---------------------------------------------------------------------------------------------------------------------

  function start(opts) {
    opts = opts || {};
    var NS = opts.namespace;
    var body = document.body;
    var S = {
      phone: null, lastHeard: 0, everHeard: false, ponged: false, lostSince: 0,
      playingId: null, endedFor: null, rested: null, paused: false, waiting: false, touch: false, tvName: '', heldTimers: {},
      lastKeyAt: 0, lastBackAt: 0, lastMoveAt: 0, restTimer: null, restKind: null, sent: [], seqs: {},
      leaveUntil: 0, left: false, askedToPause: null
    };
    var context = null, player = null, stage = $(opts.stage || 'stage');

    function call(name) {
      var fn = opts[name];
      if (typeof fn !== 'function') return undefined;
      try { return fn.apply(null, Array.prototype.slice.call(arguments, 1)); } catch (e) { console.error('[kit] ' + name, e); return undefined; }
    }

    // ---- the stage: 960 x 540 design, 1024 x 600 on touch displays (Page Reader's fit(), Web to TV's sizes) ------------
    function fit() {
      var W = S.touch ? 1024 : 960, H = S.touch ? 600 : 540;
      document.documentElement.style.setProperty('--W', W + 'px');
      document.documentElement.style.setProperty('--H', H + 'px');
      if (!stage) return;
      var w = global.innerWidth || W, h = global.innerHeight || H;
      var s = Math.min(w / W, h / H);
      stage.style.left = (w - W * s) / 2 + 'px';
      stage.style.top = (h - H * s) / 2 + 'px';
      stage.style.transform = 'scale(' + s + ')';
    }
    global.addEventListener('resize', fit);

    // A page that names its touch layout otherwise (Web to TV's body.touch-ui) sets touchClass; kit.css's touch rules
    // (body.touch ...) then don't apply, so such a page draws its own touch controls.
    var TOUCH_CLASS = opts.touchClass || 'touch';
    function setTouch(on) {
      S.touch = !!on;
      cls(body, TOUCH_CLASS, S.touch);
      fit();
      call('onTouch', S.touch);
    }

    // ---- sending: only to the sender that last spoke (D-120); until then, or once it's gone, to every sender ----------
    function connected(id) {
      try { return context.getSenders().some(function (s) { return s.id === id; }); } catch (e) { return false; }
    }
    /**
     * Play and Pause while the phone is away (FAM-222): the page asks the phone for them, and with no phone there the
     * remote's Pause did nothing: the TV read on, and went on by itself once the phone was back. So the page's own player
     * does it. A press that nobody answered before the phone counted as lost is done then. With no sound to pause (the
     * TV ran out of what the phone sent) it is kept for the phone, which asks for it (vediPaused in the media status).
     */
    function pauseHere(p) {
      S.askedToPause = null;
      var st = player.getPlayerState();
      try { if (st !== 'IDLE') { if (p) player.pause(); else player.play(); } } catch (e) { console.warn('[kit] pause here', e); }
      setPaused(p);
    }
    function ask(type, extra) {
      var msg = { type: type };
      if (extra) Object.keys(extra).forEach(function (k) { msg[k] = extra[k]; });
      // outgoing(msg): the page's envelope on everything the TV sends, the kit's ping and pong too (Web to TV's seq).
      if (type === 'toggle' && player) {
        if (S.lostSince) { pauseHere(!S.paused); return msg; } // not sent as well: the phone would turn it round again
        S.askedToPause = !S.paused;
      }
      if (typeof opts.outgoing === 'function') msg = opts.outgoing(msg) || msg;
      S.sent.push(msg);
      if (S.sent.length > 200) S.sent.shift();
      if (!context) { if (MODE === 'preview') console.log('[kit] ask', msg); return msg; }
      var to = S.phone && connected(S.phone) ? S.phone : undefined;
      try {
        if (!to && !context.getSenders().length) return msg;
        context.sendCustomMessage(NS, to, msg);
      } catch (e) { console.warn('[kit] send failed', e); }
      return msg;
    }

    // ---- the phone: hello, heartbeat, lost ------------------------------------------------------------------------------
    function setTvName(name) {
      S.tvName = typeof name === 'string' ? name.slice(0, 80) : '';
      all('.vk-tv').forEach(function (e) { e.textContent = S.tvName; });
      all('.vk-foot').forEach(function (e) { cls(e, 'solo', !S.tvName); });
    }
    function watching() {
      return typeof opts.watching === 'function' ? !!call('watching') : !!S.playingId;
    }
    function heard() {
      S.lastHeard = now();
      S.everHeard = true;
      S.askedToPause = null; // the phone is there: what was asked is its to do
      if (S.rested && S.rested.kind === 'lost') S.rested = null; // the phone is back: its item may start over
      if (S.lostSince) setLost(false);
    }
    /** Phone lost on or off; agoMs backdates "Trying for" (a preview's still picture). */
    function setLost(on, agoMs) {
      if (!!S.lostSince === !!on) return;
      S.lostSince = on ? now() - (agoMs || 0) : 0;
      cls(body, 'vk-lost', on);
      // restAfterLost: false leaves a lost phone's rest to the page (Web to TV keeps its board while the video plays).
      // A rest already counting (after the end) goes on: it is over sooner, and the phone's return must not call it off.
      if (on) { if (opts.restAfterLost !== false && !S.restTimer) restAfter('lost'); } else if (S.restKind === 'lost') cancelRest();
      lostTimer();
      call('onPhoneLost', !!on);
      if (on && player && S.askedToPause !== null) { if (S.askedToPause !== S.paused) pauseHere(S.askedToPause); else S.askedToPause = null; }
    }
    function lostTimer() {
      var text = 'Trying for ' + clock(S.lostSince ? (now() - S.lostSince) / 1000 : 0);
      all('.vk-lost-timer').forEach(function (e) { e.textContent = text; });
    }
    // pongFirst (default true): only a phone that has answered a ping can be lost. false: any phone that has spoken
    // (an app whose phones have always answered pings, Web to TV).
    function tick() {
      var answers = S.ponged || (opts.pongFirst === false && S.everHeard);
      if (answers && !S.lostSince && watching() && now() - S.lastHeard > T.PHONE_LOST_MS) setLost(true);
      if (S.lostSince) lostTimer();
      call('onTick');
    }

    /**
     * seq (code-media-tv-messages): whether a message is older than one already taken from the same phone. Read from
     * the message as sent, before the page's decode (which may give a missing seq a default). hello always counts, and
     * starts the phone's count again (a new session, a restarted app); no seq, or not a number: always taken.
     */
    function stale(type, seq, from) {
      if (typeof seq !== 'number' || !isFinite(seq)) return false;
      var key = from || '';
      if (type !== 'hello' && Object.prototype.hasOwnProperty.call(S.seqs, key) && seq <= S.seqs[key]) return true;
      S.seqs[key] = seq;
      return false;
    }

    function onCustom(event) {
      var m = event.data;
      if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { return; } }
      if (!m || typeof m.type !== 'string') return;
      var type = m.type, seq = m.seq;
      // decode(m): the page's reading of a message; null drops it before it counts as the phone speaking (an unknown
      // type, a malformed one, one meant for the phone).
      if (typeof opts.decode === 'function') { m = call('decode', m); if (!m || typeof m.type !== 'string') return; }
      // An old message is dropped the same way: it doesn't count as the phone speaking either.
      if (stale(type, seq, event.senderId)) return;
      if (event.senderId) S.phone = event.senderId;
      heard();
      if (m.type === 'ping') ask('pong', { at: m.at, paused: !!S.paused });
      else if (m.type === 'pong') S.ponged = true;
      else if (m.type === 'hello') { setTvName(m.tvName); call('onHello', m); }
      else call('onMessage', m, event.senderId);
      // onHeard(m): every message, the envelope's too, once the kit has taken it (Web to TV redraws and, on a phone's
      // first word after a reload, sends its state at once).
      call('onHeard', m, event.senderId);
    }

    // ---- the rest: back to the idle screen after 5 minutes (Web to TV R-67) ---------------------------------------------
    function restAfter(kind) {
      cancelRest();
      S.restKind = kind || 'end';
      S.restTimer = setTimeout(function () {
        var k = S.restKind;
        S.restTimer = null; S.restKind = null;
        // Resting forgets the item, so a phone that comes back later starts over (the page asks for the item again).
        // It remembers which item it put away, so a late status for it doesn't bring "Starting" back (FAM-120).
        S.rested = S.playingId ? { id: S.playingId, kind: k } : null;
        S.playingId = null; S.endedFor = null;
        if (S.lostSince && opts.restAfterLost !== false) { S.lostSince = 0; cls(body, 'vk-lost', false); call('onPhoneLost', false); }
        call('onRest', k);
      }, T.REST_MS);
    }
    function cancelRest() {
      if (S.restTimer) clearTimeout(S.restTimer);
      S.restTimer = null; S.restKind = null;
    }

    // ---- the player: which item, paused, waiting on the phone, the finish hold (D-113, D-114) ---------------------------
    function itemKey(media) {
      if (typeof opts.itemKey === 'function') return call('itemKey', media);
      var c = media && media.customData;
      return c ? (c.mediaId || c.itemId || null) : null;
    }
    /**
     * The player reports a pause at one item's end and a wait at the next one's start, about 0.2 s each (Later Today's
     * lab, LTD; FAM-120). What a person reads (the paused chip, " · voicing…", a page's own room for them) follows
     * body.vk-paused-held and body.vk-waiting-held, set once the state has lasted HELD_MS and gone at once with it;
     * the touch buttons and a page's logic keep body.vk-paused and body.vk-waiting, which follow at once.
     */
    function held(name, on) {
      if (!on) { clearTimeout(S.heldTimers[name]); S.heldTimers[name] = null; cls(body, name + '-held', false); return; }
      if (S.heldTimers[name]) return;
      if (MODE === 'preview') { cls(body, name + '-held', true); return; } // a still picture of a state
      S.heldTimers[name] = setTimeout(function () { cls(body, name + '-held', true); }, T.HELD_MS);
    }
    function setPaused(p) {
      S.paused = !!p;
      cls(body, 'vk-paused', S.paused);
      held('vk-paused', S.paused);
      all('[data-vk-icon="playpause"]').forEach(function (b) { b.setAttribute('aria-label', S.paused ? 'Play' : 'Pause'); });
      call('onPaused', S.paused);
    }
    function setWaiting(w) {
      if (S.waiting === !!w) return;
      S.waiting = !!w;
      cls(body, 'vk-waiting', S.waiting);
      held('vk-waiting', S.waiting);
      call('onWaiting', S.waiting);
    }
    function onStatus() {
      var media = player.getMediaInformation();
      var id = itemKey(media);
      if (id && S.rested && S.rested.id === id) return; // put away by the rest: only a new start brings it back
      if (id && id !== S.playingId) {
        S.playingId = id;
        S.endedFor = null;
        S.rested = null;
        call('onItem', id, media);
      }
    }
    /** A new start of an item the rest put away: a load, or (the phone still there) playing again. */
    function startedAgain(loading) {
      if (S.rested && (loading || S.rested.kind !== 'lost')) S.rested = null;
      if (loading) S.endedFor = null; // the same item loaded again has an end of its own
    }
    function onMediaStatus(e) {
      var st = e && e.mediaStatus;
      if (st && st.playerState === 'PLAYING') startedAgain(false);
      onStatus();
      if (!st) return;
      if (st.playerState === 'PAUSED') setPaused(true);
      else if (st.playerState === 'PLAYING') { setPaused(false); setWaiting(false); }
      if (st.playerState === 'IDLE' && st.idleReason === 'FINISHED' && S.endedFor !== S.playingId) {
        var was = S.playingId;
        setTimeout(function () {
          var idle = player.getPlayerState() === 'IDLE';
          if (idle && S.playingId === was && S.endedFor !== was) { S.endedFor = was; setWaiting(false); call('onEnded', was); }
        }, T.FINISH_HOLD_MS);
      }
    }

    // ---- leaving the screen (update plan T1, FAM-82; the lab's stage 0 check TV-HOMEBACK) ----------------------------
    // stopOnLeave: true (the reading pages, Live Threads' and Page Reader's): Home on the TV ends the cast, and Back
    // asks first. The Lab TV tells a page about Home only by document.visibilitychange -> hidden (Cast's own visibility
    // and standby events never fire there), and about Back by a keydown the kit names 'back'. Leaving tells the phone
    // only that the page left ({type: 'left'}; the place is the Cast player's and nothing is kept on the TV), then ends
    // the session, so the phone shows Paused at the TV's place. Back's ask is Web to TV's D-94 (receiver.js
    // backToExit), in the kit's words: "Press Back again to stop casting" for 3 s; a second Back within it leaves.
    // Without the option (Web to TV, which has its own), Back goes to the page's onKey as before and Home does nothing.
    function backHint() {
      var h = document.querySelector('.vk-back-hint');
      if (!h) {
        h = document.createElement('div');
        h.className = 'vk-back-hint';
        h.setAttribute('role', 'status');
        h.hidden = true;
        h.textContent = 'Press Back again to stop casting';
        (stage || body).appendChild(h);
      }
      return h;
    }
    function leave(how) {
      if (S.left) return;
      S.left = true;
      S.leaveUntil = 0;
      backHint().hidden = true;
      ask('left');
      call('onLeave', how);
      setTimeout(function () { try { if (context && context.stop) context.stop(); } catch (e) { console.warn('[kit] stop', e); } }, T.LEAVE_STOP_MS);
    }
    function backTwice() {
      var t = now();
      if (t < S.leaveUntil) { leave('back'); return; }
      S.leaveUntil = t + T.BACK_AGAIN_MS;
      var h = backHint();
      h.hidden = false;
      setTimeout(function () { if (now() >= S.leaveUntil) h.hidden = true; }, T.BACK_AGAIN_MS);
    }
    if (opts.stopOnLeave && MODE !== 'preview') {
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') leave('home'); });
    }

    // The limit is for a press that comes twice (D-113), so each kind of key keeps its own 0.7 s: a Pause pressed soon
    // after Right is no repeat of it (C-318). One press may come as two keys of a kind (OK and Play/Pause, Right and Next).
    // Web to TV's page sets lastKeyAt itself, at the release of OK.
    function keyKind(k) { return /^(ok|playpause|play|pause)$/.test(k) ? 'lastKeyAt' : k === 'back' ? 'lastBackAt' : 'lastMoveAt'; }

    // ---- keys: one action per press, at most every 0.7 s for a kind; repeats ignored (D-113) ---------------------------------------
    function onKey(e) {
      var k = keyName(e);
      if (!k) return;
      e.preventDefault();
      // allowRepeat(name, e): a held key the page lets repeat (Web to TV's Left/Right on its timeline), still at most
      // one action every 0.7 s.
      if (e.repeat && !(typeof opts.allowRepeat === 'function' && call('allowRepeat', k, e))) return;
      // stopOnLeave: Back is the kit's (it asks, then leaves); never throttled, so a quick second press counts.
      if (opts.stopOnLeave && k === 'back') { backTwice(); return; }
      var t = now(), kind = keyKind(k);
      if (t - S[kind] < T.KEY_THROTTLE_MS) return;
      S[kind] = t;
      call('onKey', k, e);
    }
    // Where the kit hears the keys (FAM-105; the final lab check, Dec 7, T1 and T3). On a Google TV the Cast framework
    // loads its D-pad controls (cast_receiver_framework_controls_dpad_tv.js): their TOUCH-CONTROLS element takes the
    // focus, so every remote key is aimed at it, and it stops the key there. A listener on document in the bubble phase
    // (the kit's until v31) never heard one; a listener in the capture phase hears it on the way down, before the target.
    // So the kit takes a named key on document in the capture phase (after a page's own capture listener there, as
    // before), and stops it there: the framework's controls never act on it (the page draws its own controls, row
    // ui-tv-cast-paused-overlay), so Back stays the kit's and Play/Pause acts once. Should anything stop a key before
    // document (on window), the kit still hears it once: on window it prevents the key's default at once (Back would
    // leave the page) and takes it just after the dispatch if document never saw it. Touch displays send no keys.
    var taken = new WeakSet();
    function takeKey(e) {
      if (taken.has(e)) return;
      taken.add(e);
      onKey(e);
    }
    global.addEventListener('keydown', function (e) {
      if (!keyName(e)) return;
      e.preventDefault();
      setTimeout(function () { takeKey(e); }, 0);
    }, true);
    document.addEventListener('keydown', function (e) {
      if (!keyName(e)) return;
      takeKey(e);
      e.stopPropagation();
    }, true);

    // ---- touch buttons: data-ask asks the phone; data-vk-icon draws the family icon ---------------------------------------
    all('[data-vk-icon]').forEach(function (b) {
      var icon = ICONS[b.getAttribute('data-vk-icon')];
      if (icon) b.insertAdjacentHTML('afterbegin', icon);
    });
    all('button[data-ask]').forEach(function (b) {
      b.addEventListener('click', function () { ask(b.getAttribute('data-ask')); });
    });

    function touchFromCapabilities() {
      var caps = null;
      try { caps = context.getDeviceCapabilities ? context.getDeviceCapabilities() : null; } catch (e) { caps = null; }
      var sys = (global.cast && cast.framework && cast.framework.system) || {};
      var enumObj = sys.DeviceCapabilities || sys.DeviceCapability || {};
      var key = enumObj.TOUCH_INPUT_SUPPORTED || 'touch_input_supported';
      var fromCaps = !!(caps && (caps[key] || caps.touch_input_supported));
      return fromCaps || (global.matchMedia ? global.matchMedia('(any-pointer: coarse)').matches : false);
    }

    var kit = {
      MODE: MODE, T: T, S: S,
      ask: ask, fit: fit,
      get context() { return context; },
      get player() { return player; },
      /** Seconds into the playing item (the page's own clock in preview). */
      time: function () { return player ? (player.getCurrentTimeSec() || 0) : 0; },
      playerState: function () { return player ? player.getPlayerState() : 'IDLE'; },
      isTouch: function () { return S.touch; },
      isPaused: function () { return S.paused; },
      isLost: function () { return !!S.lostSince; },
      /** stopOnLeave: the page left the screen (Home, Back twice) and ended the cast; leave('…') does it by hand. */
      hasLeft: function () { return S.left; },
      leave: leave,
      setTouch: setTouch, setPaused: setPaused, setWaiting: setWaiting, setTvName: setTvName,
      setLost: setLost, restAfter: restAfter, cancelRest: cancelRest,
      /** The speed corner (row ui-speed-tv-page): every .vk-speed-value shows it; null hides the corner. */
      setSpeed: function (x) {
        all('.vk-speed').forEach(function (e) { e.hidden = x == null || !isFinite(Number(x)); });
        if (x != null) all('.vk-speed-value').forEach(function (e) { e.textContent = speedLabel(x); });
      },
      /** The page took an item's message: a late message for an item no longer playing is the page's to drop. */
      playingId: function () { return S.playingId; }
    };
    global.__vediKit = kit;

    setTvName('');
    setPaused(false);
    fit();

    if (MODE === 'preview') {
      if (params.get('touch') === '1') setTouch(true);
      if (params.get('still') === '1') body.classList.add('still');
      if (params.get('tv')) setTvName(params.get('tv'));
      call('preview', params.get('preview') || 'idle', kit);
      return kit;
    }
    if (!global.cast || !cast.framework) {
      console.warn('[kit] Cast receiver library not loaded; the idle screen only');
      return kit;
    }

    context = cast.framework.CastReceiverContext.getInstance();
    player = context.getPlayerManager();
    var media = opts.mediaElement ? (typeof opts.mediaElement === 'string' ? $(opts.mediaElement) : opts.mediaElement) : null;
    if (media) player.setMediaElement(media);
    var Ev = cast.framework.events.EventType;
    var Msg = cast.framework.messages;
    var Sys = cast.framework.system.EventType;

    context.addCustomMessageListener(NS, onCustom);
    player.addEventListener(Ev.PLAYER_LOADING, function (e) {
      var m = (e && e.media) || player.getMediaInformation();
      startedAgain(true);
      boards.forEach(function (b) { b.arrived(); });
      setWaiting(true);
      call('onLoading', m);
    });
    player.addEventListener(Ev.PLAYER_LOAD_COMPLETE, onStatus);
    player.addEventListener(Ev.MEDIA_STATUS, onMediaStatus);
    player.addEventListener(Ev.PAUSE, function () { setPaused(true); });
    [Ev.PLAY, Ev.PLAYING].forEach(function (ev) { player.addEventListener(ev, function () { setPaused(false); if (ev === Ev.PLAYING) setWaiting(false); }); });
    player.addEventListener(Ev.BUFFERING, function (e) { setWaiting(!(e && e.isBuffering === false)); });

    // Every media status says whether it is paused, as a TV that ran dry isn't PAUSED for Cast. The phone reads it before
    // it takes the TV back (FAM-222).
    try {
      player.setMessageInterceptor(Msg.MessageType.MEDIA_STATUS, function (st) {
        if (st) { var d = {}; Object.keys(st.customData || {}).forEach(function (k) { d[k] = st.customData[k]; }); d.vediPaused = S.paused; st.customData = d; }
        return st;
      });
    } catch (e) { console.warn('[kit] media status', e); }

    context.addEventListener(Sys.READY, function () { setTouch(touchFromCapabilities()); });
    context.addEventListener(Sys.SENDER_DISCONNECTED, function (e) {
      // The phone went away without saying so (Wi-Fi dropped, the app was killed): not a Stop casting.
      if (e && e.senderId === S.phone && e.reason !== 'requested_by_sender' && e.reason !== 'closed' && watching()) setLost(true);
    });

    var options = new cast.framework.CastReceiverOptions();
    // Waiting at a live thread's edge, or on a paused item, is idle time to Cast; the page stays while a phone is there.
    options.disableIdleTimeout = true;
    options.customNamespaces = {};
    options.customNamespaces[NS] = cast.framework.system.MessageType.JSON;
    options.supportedCommands = opts.supportedCommands || (Msg.Command.ALL_BASIC_MEDIA | Msg.Command.QUEUE_NEXT | Msg.Command.QUEUE_PREV);
    // Row ui-tv-cast-paused-overlay: the page draws its own paused chip and touch buttons, so Cast's own touch controls
    // and paused layer stay off (kit.css hides a cast-media-player too, should one appear).
    options.touchScreenOptimizedApp = true;
    if (cast.framework.ui && cast.framework.ui.UiConfig) {
      try { options.uiConfig = new cast.framework.ui.UiConfig(); options.uiConfig.touchScreenOptimizedApp = true; } catch (e) { options.uiConfig = undefined; }
    }
    if (opts.configure) call('configure', options, context, player);
    player.setSupportedMediaCommands(options.supportedCommands, true);
    context.start(options);

    setInterval(tick, T.TICK_MS);
    setInterval(function () { if (S.phone || S.everHeard) ask('ping', { at: now() }); }, T.HEARTBEAT_MS);
    return kit;
  }

  global.VediKit = { MODE: MODE, T: T, start: start, speedLabel: speedLabel, clock: clock, spokenText: spokenText, markSpoken: markSpoken,
    reader: reader, sentencesOf: sentencesOf, side: side, endPage: endPage, waitingPage: waitingPage, READ_SIZES: READ_SIZES, icons: ICONS, keyName: keyName };
})(window);
