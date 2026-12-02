/*
 * The shared kit of the label pages: navigation, printer facts from /api/labels, printer state from /api/status,
 * the store, stock presets and printing. A classic script. The pure functions at the top are also exported for
 * node (tools/test_kit.mjs). The kit asks the bridge on page load, on window focus, before a print and from
 * "Check again", plus one re-ask after KIT_RECHECK_MS when the bridge says it is refreshing. Never on a timer.
 */
(function (root) {
const KIT_FETCH_MS = 8000;        /* ordinary request */
const KIT_FORCE_MS = 20000;       /* forced ^HH re-read */
const KIT_PRINT_MS = 120000;      /* print job: the base of its limit, as the bridge's own */
const KIT_PRINT_KB_MS = 1500;     /* added to a print job's limit for each KB of its body (serial speed) */
const KIT_PRINT_MAX_MS = 600000;  /* a print job's limit is never longer than 10 minutes */
/* one re-ask when the bridge was still reading the printer: longer than the bridge's settle time before a read
 * (CFG_SETTLE_MS, 5000 ms, printer_link.h) plus the read itself, so the re-ask finds the new reading */
const KIT_RECHECK_MS = 6000;
const KIT_STATUS_FRESH_MS = 5000; /* a printer state older than this does not stop a print */
const STOCK_MATCH_MM = 2;         /* a preset matches a reading within this many mm */
const STOCK_COLL = 'stocks';
const STOCK_ITEM = 'all';
const STORE_ID_MAX = 32;          /* store_name.h */
const STORE_NAME_MAX = 16;
const STOCK_NAME_MAX = 80;        /* a preset's name, in characters */
const STOCK_MM_MAX = 1500;        /* a preset's width, length or pitch, in mm */
const STOCK_OFFSET_MIN_MM = -2;   /* where the printable area starts, from the top of the tag */
const STOCK_OFFSET_MAX_MM = 20;
const DARKNESS_MIN = 0, DARKNESS_MAX = 30;        /* ~SD */
const SPEED_MIN = 2, SPEED_MAX = 14;              /* ^PR; what a stored preset may hold (the cleaner's range) */
const PRINT_SPEED_MAX = 6, PRINT_SPEED_MAX_12DPMM = 4;   /* ^PR the printer takes: 2 to 6, and 2 to 4 at 12 dots/mm */
const KIT_STORE_MS = 8000;        /* store write: the base of its limit */
const KIT_STORE_KB_MS = 100;      /* added to a store write's limit for each KB of its body (flash writes) */
const KIT_STORE_MAX_MS = 65000;   /* never longer: past the bridge's STORE_PUT_MAX_MS (60000 ms), so its 408 arrives */
const KEEPALIVE_MAX = 64 * 1024;  /* bytes: the most a browser lets keepalive requests carry, all of them together */
const LABEL_LENGTH_MAX = 32000;   /* ^LL: the longest label length in dots */
const RESERVED_KEYS = ['__proto__', 'constructor', 'prototype'];

/* A number from an integer or a plain decimal integer string (form fields); NaN for anything else ('9.5', '0x10', '1e1'). */
function toNum(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? v : NaN;
  if (typeof v === 'string' && /^-?[0-9]+$/.test(v.trim())) return Number(v.trim());
  return NaN;
}

function inRange(v, lo, hi) {
  return Number.isInteger(v) && v >= lo && v <= hi;
}

/* Does an override value replace the stock's? Blank, NaN and non-numeric text for a number do not. */
function hasOverride(k, v) {
  if (v === null || v === undefined) return false;
  if (k === 'darkness' || k === 'speed') return !isNaN(toNum(v));
  return typeof v === 'string' && v !== '';
}

/* A key the object holds itself: nothing is read through a prototype. */
function own(o, k) {
  return o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
}

/*
 * A stock preset as stored, rebuilt from known keys in a new object: { id, name, wMm, lMm, pitchMm, offsetMm,
 * settings: { darkness, speed, method, tracking } }. A size is a positive number of mm up to STOCK_MM_MAX, else null;
 * the offset a number from STOCK_OFFSET_MIN_MM to STOCK_OFFSET_MAX_MM, else 0; a setting in its range (settingsZpl's
 * rule), else null, the printer's own. null when there is no usable id: the store's id rule, not a reserved key.
 */
function cleanStock(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = own(raw, 'id');
  if (typeof id !== 'string' || id === '' || !storeNameOk('stocks', id) || RESERVED_KEYS.indexOf(id) >= 0) return null;
  const mm = function (v) { return typeof v === 'number' && isFinite(v) && v > 0 && v <= STOCK_MM_MAX ? v : null; };
  const off = own(raw, 'offsetMm'), name = own(raw, 'name');
  const s = own(raw, 'settings') || {};
  const dark = toNum(own(s, 'darkness')), speed = toNum(own(s, 'speed')), method = own(s, 'method'), tracking = own(s, 'tracking');
  return {
    id: id,
    name: (typeof name === 'string' && name.trim() ? name : id).slice(0, STOCK_NAME_MAX),
    wMm: mm(own(raw, 'wMm')), lMm: mm(own(raw, 'lMm')), pitchMm: mm(own(raw, 'pitchMm')),
    offsetMm: typeof off === 'number' && isFinite(off) && off >= STOCK_OFFSET_MIN_MM && off <= STOCK_OFFSET_MAX_MM ? off : 0,
    settings: {
      darkness: inRange(dark, DARKNESS_MIN, DARKNESS_MAX) ? dark : null,
      speed: inRange(speed, SPEED_MIN, SPEED_MAX) ? speed : null,
      method: method === 'D' || method === 'T' ? method : null,
      tracking: tracking === 'Y' || tracking === 'M' || tracking === 'N' ? tracking : null
    }
  };
}

const METHOD_WORDS = { D: 'direct thermal', T: 'thermal transfer' };
const TRACKING_WORDS = { Y: 'gap or notch tracking', M: 'black mark tracking', N: 'continuous media' };

/* The fastest ^PR the printer takes: 4 at 12 dots/mm, else 6; with no reading (null) 6. */
function printSpeedMax(dpmm) {
  return dpmm === 12 ? PRINT_SPEED_MAX_12DPMM : PRINT_SPEED_MAX;
}

/*
 * What a job's head sends, and what it leaves out, from the stock's settings with the override in their place.
 * speedMax is the highest speed that goes out. Returns { zpl, parts, dropped }: parts is [{ text, from }] for each
 * setting sent (from is 'override' or 'settings'), dropped is a sentence for each speed left out for being outside the
 * range, so the printer's own speed stands. A setting that is not a number in its range is simply not sent.
 */
function planSettings(settings, override, speedMax) {
  const s = Object.assign({}, settings || {});
  const o = override || {};
  const from = {};
  for (const k of ['darkness', 'speed', 'method', 'tracking']) {
    from[k] = 'settings';
    if (hasOverride(k, o[k])) { s[k] = o[k]; from[k] = 'override'; }
  }
  const dark = toNum(s.darkness);
  const speed = toNum(s.speed);
  const parts = [], dropped = [];
  let out = '';
  if (inRange(dark, DARKNESS_MIN, DARKNESS_MAX)) { out += '~SD' + (dark < 10 ? '0' : '') + dark; parts.push({ text: 'darkness ' + dark, from: from.darkness }); }
  let inner = '';
  if (s.method === 'D' || s.method === 'T') { inner += '^MT' + s.method; parts.push({ text: METHOD_WORDS[s.method], from: from.method }); }
  if (s.tracking === 'Y' || s.tracking === 'M' || s.tracking === 'N') { inner += '^MN' + s.tracking; parts.push({ text: TRACKING_WORDS[s.tracking], from: from.tracking }); }
  if (inRange(speed, SPEED_MIN, speedMax)) { inner += '^PR' + speed; parts.push({ text: 'speed ' + speed, from: from.speed }); }
  else if (Number.isInteger(speed)) {
    dropped.push('Speed ' + speed + " is " + (speed > speedMax ? 'above' : 'below') + " this printer's range, so the printer's own speed is used.");
  }
  return { zpl: inner ? out + '^XA' + inner + '^XZ' : out, parts: parts, dropped: dropped };
}

/* ZPL for the print settings. Darkness is a tilde command and goes before ^XA. Nothing is saved in the printer. Speed
 * is held to a preset's range (SPEED_MAX); a print holds it to the printer's (settingsPlan). */
function settingsZpl(settings, override) {
  return planSettings(settings, override, SPEED_MAX).zpl;
}

/* The head of a print job for a printer of dpmm dots/mm (null: not read): { zpl, parts, dropped }. */
function settingsPlan(settings, override, dpmm) {
  return planSettings(settings, override, printSpeedMax(dpmm));
}

/*
 * The media tracking a label body carries. With no stock preset loaded the body sends ^MNY, as the stand-alone pages
 * did. With one loaded the body sends none, whatever its tracking: a set one is at the head of the job, and an unset
 * one leaves the printer's own setting in force.
 */
function bodyTracking(stock) {
  return stock ? '' : '^MNY';
}

/*
 * The label length a body carries: ^LL<dots> when the loaded stock is continuous (tracking N), where the printer cannot
 * find the label's end by itself; else ''. dots is the label's full length in dots.
 */
function bodyLength(stock, dots) {
  const t = stock && stock.settings ? stock.settings.tracking : null;
  return t === 'N' && Number.isInteger(dots) && dots >= 1 && dots <= LABEL_LENGTH_MAX ? '^LL' + dots : '';
}

/*
 * ZPL II's ASCII compression for ^GFA data. A repeat count goes before a hex digit: G to Y are 1 to 19, g to z are 20
 * to 400 in steps of 20, and the letters are added together (z for each 400). In a row, "," fills the rest of the row
 * with 0. A row the same as the one before is ":".
 */
function repeatCode(n) {
  let s = '';
  while (n >= 400) { s += 'z'; n -= 400; }
  if (n >= 20) { s += String.fromCharCode(0x67 + Math.floor(n / 20) - 1); n %= 20; }
  if (n > 0) s += String.fromCharCode(0x47 + n - 1);
  return s;
}

/* One row of hex digits, compressed: runs carry a repeat count, trailing zeros become ",". */
function compressRow(hex) {
  const t = hex.replace(/0+$/, '');
  if (!t) return ',';
  let out = '';
  for (let i = 0; i < t.length;) {
    let j = i;
    while (j < t.length && t[j] === t[i]) j++;
    const n = j - i;
    out += (n > 1 ? repeatCode(n) : '') + t[i];
    i = j;
  }
  return t.length < hex.length ? out + ',' : out;
}

/* The ^GFA data of a bitmap { bits, H, BPR } (BPR bytes per row, H rows, first bit the left of the row), compressed.
 * The byte counts of ^GFA stay BPR x H: they count the bitmap, not the text. */
function gfa(r) {
  const HEX = '0123456789ABCDEF';
  let out = '', prev = null;
  for (let y = 0; y < r.H; y++) {
    let hex = '';
    for (let b = 0; b < r.BPR; b++) { const v = r.bits[y * r.BPR + b]; hex += HEX[v >> 4] + HEX[v & 15]; }
    out += hex === prev ? ':' : compressRow(hex);
    prev = hex;
  }
  return out;
}

/* Bytes of a string as UTF-8. */
function utf8Bytes(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1; else if (c < 0x800) n += 2;
    else if (c >= 0xD800 && c < 0xDC00) { n += 4; i++; } else n += 3;
  }
  return n;
}

/* The preset nearest to lengthMm within STOCK_MATCH_MM, comparing pitchMm when it is a number, else lMm. */
function matchStock(presets, lengthMm) {
  if (!Array.isArray(presets) || typeof lengthMm !== 'number' || !isFinite(lengthMm)) return null;
  let best = null;
  let bestD = Infinity;
  for (const p of presets) {
    if (!p || typeof p !== 'object') continue;
    const ref = typeof p.pitchMm === 'number' ? p.pitchMm : p.lMm;
    if (typeof ref !== 'number') continue;
    const d = Math.abs(ref - lengthMm);
    if (d <= STOCK_MATCH_MM && d < bestD) { best = p; bestD = d; }
  }
  return best;
}

/* An id the store accepts (lower-case letters, digits, hyphens, at most STORE_ID_MAX), not in `taken`. */
function makeStockId(name, taken) {
  const base = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, STORE_ID_MAX).replace(/-+$/, '') || 'stock';
  const used = taken || [];
  let id = base;
  for (let n = 2; used.indexOf(id) >= 0; n++) {
    const suffix = '-' + n;
    id = base.slice(0, STORE_ID_MAX - suffix.length) + suffix;
  }
  return id;
}

/* store_name.c: collection a-z 0-9 - up to STORE_NAME_MAX; id also A-Z _ up to STORE_ID_MAX; id may be empty. */
function storeNameOk(coll, id) {
  if (typeof coll !== 'string' || !/^[a-z0-9-]+$/.test(coll) || coll.length > STORE_NAME_MAX) return false;
  return id === undefined || (typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id) && id.length <= STORE_ID_MAX);
}

/*
 * Has the loaded stock changed since the page's first reading? `work` is { id, len } from that reading, `cur` the
 * preset matching now (or null), `len` the length now. A first reading that matched no preset is compared by length,
 * so saving a preset for the labels already loaded is not a change.
 */
function stockChanged(work, cur, len) {
  if (work.id === null) return Math.abs(len - work.len) > STOCK_MATCH_MM;
  return (cur ? cur.id : null) !== work.id;
}

/*
 * The sentence for a printer known to be unable to print, or ''. Only a fresh printer state counts: head open,
 * labels out and paused. A printer not detected does not block; the bridge passes the job and answers for itself.
 */
function printBlock(status) {
  const p = status && status.printer;
  if (!p || !p.hs_valid || !p.hs || !(p.hs_age_ms >= 0 && p.hs_age_ms <= KIT_STATUS_FRESH_MS)) return '';
  if (p.hs.head_up) return 'The printer head is open. Close it and try again.';
  if (p.hs.paper_out) return 'The printer is out of labels. Load a roll and try again.';
  if (p.hs.pause) return 'The printer is paused. Press its pause button to resume, then try again.';
  return '';
}

const printLimitMs = (bytes) => Math.min(KIT_PRINT_MAX_MS, KIT_PRINT_MS + Math.ceil(bytes / 1024) * KIT_PRINT_KB_MS);
/* A store write's limit, built as a print job's: KIT_STORE_MS plus KIT_STORE_KB_MS per KB, at most KIT_STORE_MAX_MS. */
const storeLimitMs = (bytes) => Math.min(KIT_STORE_MAX_MS, KIT_STORE_MS + Math.ceil(bytes / 1024) * KIT_STORE_KB_MS);

/* env: fetch, setTimeout, clearTimeout, and (browser only) document and window. Tests pass stubs. */
function createKit(env) {
  const doc = env.document || null;
  const Kit = { state: { version: null, store: null, pages: [], printer: null, status: null, home: null } };
  const st = Kit.state;
  let slug = null;
  let inflight = null;
  let queuedForce = null;
  let recheck = null;
  let work = null;          /* the stock and length this page first saw */
  let stockCache = [];
  let stocksLoaded = false;
  let initDone = null;
  const listeners = [];
  let nav = null;
  let facts = null;
  let links = null;
  let area = null;

  function el(tag, cls, text) {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function kfetch(url, opts, ms) {
    const ac = new AbortController();
    const t = env.setTimeout(function () { ac.abort(); }, ms || KIT_FETCH_MS);
    const o = Object.assign({ cache: 'no-store', signal: ac.signal }, opts || {});
    return env.fetch(url, o).then(
      function (r) {
        return r.text().then(function (text) {
          env.clearTimeout(t);
          text = text.trim();
          if (!r.ok && !text) text = 'The bridge answered with status ' + r.status + '.';
          return { ok: r.ok, status: r.status, text: text };
        });
      },
      function (e) { env.clearTimeout(t); throw e; });
  }

  function netText(e, printing) {
    if (e && e.name === 'AbortError') {
      return 'The bridge did not answer in time.' + (printing ? ' The job may still have printed.' : '');
    }
    return 'The bridge could not be reached.';
  }

  function parse(text) {
    try { return JSON.parse(text); } catch (e) { throw new Error('The bridge sent a reply the page cannot read.'); }
  }

  function lengthMm() {
    const p = st.printer;
    return p && typeof p.length_dmm === 'number' && p.length_dmm > 0 ? p.length_dmm / 10 : null;
  }

  Kit.dpmm = function () {
    const p = st.printer;
    return p && typeof p.true_dpmm === 'number' && p.true_dpmm > 0 ? p.true_dpmm : null;
  };

  Kit.onChange = function (fn) { listeners.push(fn); };

  /* kind names one notice; html is written by the page author, never user data. An empty html removes it. */
  Kit.notice = function (kind, html) {
    if (!area) return;
    const id = 'kit-notice-' + kind;
    let n = doc.getElementById(id);
    if (!html) { if (n) n.remove(); return; }
    if (!n) { n = el('div', 'kit-notice'); n.id = id; area.appendChild(n); }
    n.innerHTML = html;
  };

  function storeNotice() {
    if (st.store === 'absent') {
      Kit.notice('store', 'Saving is off: the bridge needs its one-off flash over USB before it can store designs. Printing still works.');
    } else if (st.store === 'failed') {
      Kit.notice('store', 'Saving is off: label storage is damaged. It can be erased on the <a href="/bridge">Bridge</a> page. Printing still works.');
    } else {
      Kit.notice('store', '');
    }
  }

  /*
   * The loaded stock is the preset matching the reading. The page works with the one loaded at its first reading (or,
   * with no matching preset, the first length). The notice shows when the loaded stock differs from that one (see
   * stockChanged) and `/` would not choose this page. A save or delete through Kit.stocks starts the comparison again
   * from the loaded stock as it then is, so editing or deleting the preset does not look like a change of roll.
   */
  function stockNotice() {
    const len = lengthMm();
    if (len === null) return;
    const cur = Kit.loadedStock();
    if (!work) work = { id: cur ? cur.id : null, len: len };
    const changed = stockChanged(work, cur, len);
    st.stockChanged = changed;
    if (changed && st.home !== slug) {
      Kit.notice('stock', 'The labels in the printer have changed (now ' + len.toFixed(1) +
        ' mm long). <a href="/">Open the page for these labels</a>.');
    } else {
      Kit.notice('stock', '');
    }
  }

  function factsText(p) {
    const dpi = Math.round((typeof p.true_dpmm === 'number' && p.true_dpmm > 0 ? p.true_dpmm : p.dpmm) * 25.4);
    const len = lengthMm();
    return dpi + ' dpi' + (len !== null ? ', label ' + len.toFixed(1) + ' mm long' : '');
  }

  function drawFacts() {
    if (!facts) return;
    const p = st.printer;
    let t;
    if (st.error) t = st.error + (p && st.stale ? ' The last reading (' + factsText(p) + ') is not confirmed.' : '');
    else if (!p) t = 'Printer not read yet.';
    else t = factsText(p);
    facts.textContent = t;
  }

  function drawLinks() {
    const add = function (text, href, here) {
      const a = el('a', here ? 'kit-here' : '', text);
      a.href = href;
      if (here) a.setAttribute('aria-current', 'page');
      links.appendChild(a);
    };
    links.textContent = '';
    for (const p of st.pages) add(p.title, '/labels/' + p.slug, p.slug === slug);
    add('Status', '/status');
    add('Printer', '/printer');
    add('Bridge', '/bridge');
  }

  function drawNav() {
    nav = el('nav', 'kit-nav');
    links = el('span', 'kit-links');
    nav.appendChild(links);
    facts = el('span', 'kit-facts');
    nav.appendChild(facts);
    const b = el('button', 'kit-check', 'Check again');
    b.type = 'button';
    b.addEventListener('click', function () { Kit.refresh({ force: true }); });
    nav.appendChild(b);
    doc.body.insertBefore(nav, doc.body.firstChild);
    area = el('div', 'kit-notices');
    nav.after(area);
    drawLinks();
  }

  function redraw() {
    if (doc) {
      drawLinks();
      drawFacts();
      storeNotice();
    }
    stockNotice();
  }

  function loadStocksOnce() {
    if (stocksLoaded || st.store !== 'ready') return Promise.resolve();
    return Kit.stocks.list().then(function () { stocksLoaded = true; }, function () {});
  }

  function doRefresh(force, again) {
    const forced = force
      ? kfetch('/api/printer_config?refresh=1', {}, KIT_FORCE_MS).then(function () {}, function () {})
      : Promise.resolve();
    /* the two reads start only after a forced re-read has settled, so they see its result */
    return forced.then(function () {
      const labels = kfetch('/api/labels').then(function (r) {
        if (!r.ok) throw new Error(r.text);
        return parse(r.text);
      });
      const status = kfetch('/api/status').then(function (r) {
        return r.ok ? parse(r.text) : null;
      }).catch(function () { return null; });
      return Promise.all([labels, status]);
    }).then(function (v) {
      const d = v[0];
      st.version = d.version; st.store = d.store; st.pages = d.pages || []; st.printer = d.printer || null;
      st.home = d.home; st.refreshing = !!d.refreshing; st.status = v[1]; st.error = null; st.stale = false;
      if (st.refreshing && !again && !recheck) {
        recheck = env.setTimeout(function () {
          recheck = null;
          /* one request set at a time: a refresh in flight or queued re-arms this timer itself if the bridge still reads */
          if (inflight || queuedForce) return;
          return run(false, true);
        }, KIT_RECHECK_MS);
      }
    }, function (e) {
      st.stale = true;   /* the old reading stays, but it is no longer confirmed */
      st.error = e && e.name !== 'AbortError' && e.name !== 'TypeError' && e.name !== 'SyntaxError' && e.message
        ? e.message : netText(e);
    }).then(loadStocksOnce).then(function () {
      redraw();
      listeners.forEach(function (fn) { try { fn(st); } catch (e) { /* a page's handler must not stop the kit */ } });
      return st;
    });
  }

  function run(force, again) {
    const p = doRefresh(force, again).then(
      function (s) { if (inflight === p) inflight = null; return s; },
      function (e) { if (inflight === p) inflight = null; throw e; });
    inflight = p;
    return p;
  }

  /* One refresh at a time: a call while one is in flight gets its promise. A forced call then runs once after it. */
  Kit.refresh = function (o) {
    o = o || {};
    if (inflight) {
      if (!o.force) return inflight;
      if (!queuedForce) {
        const settle = function () { queuedForce = null; return run(true, false); };
        queuedForce = inflight.then(settle, settle);
      }
      return queuedForce;
    }
    return run(!!o.force, !!o.again);
  };

  function storeUrl(coll, id) {
    return '/api/store/' + encodeURIComponent(coll) + (id ? '/' + encodeURIComponent(id) : '');
  }
  function storeFail(r) {
    return new Error(r.text || (r.status === 507 ? 'The store is full.' : 'The store refused the request.'));
  }
  function notReady() {
    return st.store && st.store !== 'ready' ? new Error('Saving is off on this bridge.') : null;
  }
  function checked(coll, id, fn) {
    if (!storeNameOk(coll, id)) return Promise.reject(new Error('That is not a name the store accepts.'));
    return fn();
  }

  Kit.store = {
    get: function (coll, id) {
      return checked(coll, id, function () {
        return kfetch(storeUrl(coll, id)).catch(function (e) { throw new Error(netText(e)); }).then(function (r) {
          if (r.status === 404) return null;
          if (!r.ok) throw storeFail(r);
          return parse(r.text);
        });
      });
    },
    /* o.keepalive: the request outlives the page, for a page that is closing; refused over KEEPALIVE_MAX bytes. The
     * limit grows with the body (storeLimitMs). */
    put: function (coll, id, value, o) {
      return checked(coll, id, function () {
        const e = notReady();
        if (e) return Promise.reject(e);
        const body = JSON.stringify(value), opts = { method: 'PUT', body: body }, bytes = utf8Bytes(body);
        if (o && o.keepalive) {
          if (bytes > KEEPALIVE_MAX) return Promise.reject(new Error('That is too large to send as the page closes.'));
          opts.keepalive = true;
        }
        return kfetch(storeUrl(coll, id), opts, storeLimitMs(bytes)).catch(function (e) { throw new Error(netText(e)); }).then(function (r) {
          if (!r.ok) throw storeFail(r);
        });
      });
    },
    del: function (coll, id) {
      return checked(coll, id, function () {
        return kfetch(storeUrl(coll, id), { method: 'DELETE' }).catch(function (e) { throw new Error(netText(e)); }).then(function (r) {
          if (!r.ok && r.status !== 404) throw storeFail(r);
        });
      });
    },
    list: function (coll) {
      return checked(coll, undefined, function () {
        if (notReady()) return Promise.resolve({ items: [], free: 0, total: 0 });
        return kfetch(storeUrl(coll)).catch(function (e) { throw new Error(netText(e)); }).then(function (r) {
          if (!r.ok) throw storeFail(r);
          return parse(r.text);
        });
      });
    }
  };

  /* A stored list read through cleanStock(): an unusable preset, or a second with the same id, is dropped. */
  function cleanList(raw) {
    const seen = {};
    return (Array.isArray(raw) ? raw : []).map(cleanStock).filter(function (x) {
      if (!x || seen['=' + x.id]) return false;
      seen['=' + x.id] = true;
      return true;
    });
  }
  function rawId(e) { const id = own(e, 'id'); return typeof id === 'string' ? id : null; }

  /* The stored array as it is. A save or a delete changes one entry of it and writes every other entry back as stored,
   * so an entry cleanStock() would drop (damaged, or from a newer page) stays until someone deletes it. */
  function readRaw() {
    return Kit.store.get(STOCK_COLL, STOCK_ITEM).then(function (v) {
      const raw = Array.isArray(v) ? v : [];
      stockCache = cleanList(raw);
      return raw;
    });
  }

  /* Writes the raw array; the cache is what the page reads from it, and the stock-change comparison starts again. */
  function putStocks(raw) {
    return Kit.store.put(STOCK_COLL, STOCK_ITEM, raw).then(function () {
      stockCache = cleanList(raw);
      work = null;
      stockNotice();
    });
  }

  Kit.stocks = {
    list: function () {
      if (notReady()) return Promise.resolve([]);
      return readRaw().then(function () { return stockCache.slice(); });
    },
    /* The presets as last read or written, without asking the bridge. */
    cached: function () { return stockCache.slice(); },
    /* Every stored entry, read now: [{ index, preset, sig }]. preset is null for one the kit cannot use (unreadable or a
     * repeated id); sig names that entry for removeAt(). */
    entries: function () {
      if (notReady()) return Promise.resolve([]);
      return readRaw().then(function (raw) {
        const seen = {};
        return raw.map(function (e, i) {
          const c = cleanStock(e);
          const ok = c && !seen['=' + c.id];
          if (ok) seen['=' + c.id] = true;
          return { index: i, preset: ok ? c : null, sig: JSON.stringify(e) };
        });
      });
    },
    /* Read, put in by id (a new id from the name when it has none), written; resolves the preset as stored. */
    save: function (s) {
      return readRaw().then(function (raw) {
        const p = cleanStock(Object.assign({}, s, {
          id: s && s.id ? s.id : makeStockId(s && s.name, stockCache.map(function (x) { return x.id; }))
        }));
        if (!p) throw new Error('That is not a stock preset the bridge can keep.');
        const next = raw.slice();
        const i = next.findIndex(function (x) { return rawId(x) === p.id; });
        if (i >= 0) next[i] = p; else next.push(p);
        return putStocks(next).then(function () { return p; });
      });
    },
    remove: function (id) {
      return readRaw().then(function (raw) {
        return putStocks(raw.filter(function (x) { return rawId(x) !== id; }));
      });
    },
    /* Deletes the stored entry at index when it is still the one with signature sig (from entries()). */
    removeAt: function (index, sig) {
      return readRaw().then(function (raw) {
        if (index >= raw.length || JSON.stringify(raw[index]) !== sig) throw new Error('The presets changed. Open the list again.');
        return putStocks(raw.filter(function (x, i) { return i !== index; }));
      });
    }
  };

  Kit.loadedStock = function () { return matchStock(stockCache, lengthMm()); };
  Kit.settingsZpl = settingsZpl;
  Kit.bodyTracking = bodyTracking;
  Kit.bodyLength = bodyLength;
  Kit.gfa = gfa;
  Kit.KEEPALIVE_MAX = KEEPALIVE_MAX;
  Kit.utf8Bytes = utf8Bytes;
  /* What a print sends at the head of the job to the printer as last read, and what it leaves out (see settingsPlan). */
  Kit.settingsPlan = function (settings, override) {
    const p = st.printer;
    return settingsPlan(settings, override, p && typeof p.dpmm === 'number' ? p.dpmm : null);
  };

  /*
   * Resolves { ok, status, text, kind }; status 0 means nothing was sent or the bridge did not answer. kind is
   * 'sent' (2xx), 'refused' (the bridge answered with an error status), 'blocked' (not sent: a fresh printer state of
   * head open, labels out or paused, unless o.force is set), 'timeout' (the bridge did not answer in time: the job may
   * still be printing) or 'unreachable' (no connection). The limit grows with the job: KIT_PRINT_MS plus KIT_PRINT_KB_MS
   * per KB, at most KIT_PRINT_MAX_MS. o.fresh says the caller has just refreshed, so the kit does not ask again.
   */
  Kit.print = function (zpl, o) {
    o = o || {};
    return (o.fresh ? Promise.resolve() : Kit.refresh({})).then(function () {
      const why = o.force ? '' : printBlock(st.status);
      if (why) return { ok: false, status: 0, text: why, kind: 'blocked' };
      const body = Kit.settingsPlan(o.settings, o.override).zpl + zpl;
      return kfetch('/pstprnt', { method: 'POST', body: body }, printLimitMs(body.length)).then(
        function (r) {
          if (r.ok && slug) {
            /* a failure to record the use must not turn a good print into an error */
            kfetch('/api/labels', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: 'used=' + encodeURIComponent(slug)
            }).catch(function () {});
          }
          return { ok: r.ok, status: r.status, text: r.text, kind: r.ok ? 'sent' : 'refused' };
        },
        function (e) {
          if (e && e.name === 'AbortError') {
            return { ok: false, status: 0, kind: 'timeout',
              text: 'The bridge did not answer in time. The job may still be printing: check the printer before sending it again.' };
          }
          return { ok: false, status: 0, text: netText(e), kind: 'unreachable' };
        });
    });
  };

  function injectStyle() {
    const s = doc.createElement('style');
    s.textContent =
      '.kit-nav{display:flex;flex-wrap:wrap;gap:.4em .9em;align-items:center;padding:.5em .8em;' +
      'font:14px system-ui,-apple-system,"Segoe UI",sans-serif;background:#eee;color:#222;border-bottom:1px solid #bbb}' +
      '.kit-links{display:flex;flex-wrap:wrap;gap:.4em .9em}.kit-nav a{color:#06c;text-decoration:none}' +
      '.kit-nav a.kit-here{font-weight:600;color:#222}' +
      '.kit-facts{margin-left:auto;font-size:12px;color:#555}.kit-check{font:inherit;font-size:12px}' +
      '.kit-notice{margin:.4em .8em;padding:.5em .8em;border:1px solid #c90;background:#fff6d6;color:#222;' +
      'font:14px system-ui,-apple-system,"Segoe UI",sans-serif;border-radius:4px}.kit-notice a{color:#06c}' +
      '@media (prefers-color-scheme:dark){.kit-nav{background:#222;color:#eee;border-color:#444}' +
      '.kit-nav a{color:#7ab8ff}.kit-nav a.kit-here{color:#eee}.kit-facts{color:#aaa}' +
      '.kit-notice{background:#3a3000;color:#eee;border-color:#a80}.kit-notice a{color:#7ab8ff}}';
    doc.head.appendChild(s);
  }

  /* Draws the nav and makes the first refresh. A second call does nothing and returns the first call's promise. */
  Kit.init = function (o) {
    if (initDone) return initDone;
    slug = (o && o.slug) || null;
    if (doc) {
      injectStyle();
      drawNav();
      env.window.addEventListener('focus', function () { Kit.refresh({}); });
    }
    initDone = Kit.refresh({}).then(function () {});
    return initDone;
  };

  return Kit;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createKit, settingsZpl, settingsPlan, bodyTracking, bodyLength, repeatCode, compressRow, gfa, printSpeedMax, utf8Bytes, KEEPALIVE_MAX, PRINT_SPEED_MAX, PRINT_SPEED_MAX_12DPMM, cleanStock, matchStock, stockChanged, makeStockId, storeNameOk, printBlock, STOCK_NAME_MAX,
    STOCK_MATCH_MM, KIT_RECHECK_MS, KIT_STATUS_FRESH_MS, KIT_PRINT_MS, KIT_PRINT_KB_MS, KIT_PRINT_MAX_MS, printLimitMs,
    KIT_STORE_MS, KIT_STORE_KB_MS, KIT_STORE_MAX_MS, storeLimitMs, LABEL_LENGTH_MAX };
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  root.Kit = createKit({
    fetch: function (u, o) { return fetch(u, o); },
    setTimeout: function (f, ms) { return setTimeout(f, ms); },
    clearTimeout: function (t) { clearTimeout(t); },
    document: document,
    window: window
  });
}
})(typeof window !== 'undefined' ? window : globalThis);
