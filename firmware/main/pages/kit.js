/*
 * The shared kit of the label pages: navigation, printer facts from /api/labels, printer state from /api/status,
 * the store, stock presets and printing. A classic script. The pure functions at the top are also exported for
 * node (tools/test_kit.mjs). The kit asks the bridge on page load, on window focus, before a print and from
 * "Check again", plus one re-ask after KIT_RECHECK_MS when the bridge says it is refreshing. Never on a timer.
 */
const KIT_FETCH_MS = 8000;        /* ordinary request */
const KIT_FORCE_MS = 20000;       /* forced ^HH re-read */
const KIT_PRINT_MS = 120000;      /* print job, as the bridge's own limit */
const KIT_RECHECK_MS = 3000;      /* one re-ask when the bridge was still reading the printer */
const STOCK_MATCH_MM = 2;         /* a preset matches a reading within this many mm */
const STOCK_COLL = 'stocks';
const STOCK_ITEM = 'all';
const STORE_ID_MAX = 32;          /* store_name.h */

function inRange(v, lo, hi) {
  return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
}

/* ZPL for the print settings. Darkness is a tilde command and goes before ^XA. Nothing is saved in the printer. */
function settingsZpl(settings, override) {
  const s = Object.assign({}, settings || {});
  const o = override || {};
  for (const k of ['darkness', 'speed', 'method', 'tracking']) {
    if (o[k] !== null && o[k] !== undefined) s[k] = o[k];
  }
  let out = '';
  if (inRange(s.darkness, 0, 30)) out += '~SD' + (s.darkness < 10 ? '0' : '') + s.darkness;
  let inner = '';
  if (s.method === 'D' || s.method === 'T') inner += '^MT' + s.method;
  if (s.tracking === 'Y' || s.tracking === 'M' || s.tracking === 'N') inner += '^MN' + s.tracking;
  if (inRange(s.speed, 2, 14)) inner += '^PR' + s.speed;
  return inner ? out + '^XA' + inner + '^XZ' : out;
}

/* The preset nearest to lengthMm within STOCK_MATCH_MM, comparing pitchMm when it is a number, else lMm. */
function matchStock(presets, lengthMm) {
  if (!Array.isArray(presets) || typeof lengthMm !== 'number' || !isFinite(lengthMm)) return null;
  let best = null;
  let bestD = Infinity;
  for (const p of presets) {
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

/* The sentence for a printer that cannot print now, or '' when nothing is known to stop it. */
function printBlock(status) {
  const p = status && status.printer;
  if (!p) return '';
  if (!p.detected) return 'The bridge cannot see the printer. Check the cable and that the printer is on.';
  const hs = p.hs_valid && p.hs ? p.hs : {};
  if (hs.head_up) return 'The printer head is open. Close it and try again.';
  if (hs.paper_out) return 'The printer is out of labels. Load a roll and try again.';
  if (hs.pause) return 'The printer is paused. Press its pause button to resume, then try again.';
  return '';
}

const Kit = { version: null, state: { version: null, store: null, pages: [], printer: null, status: null, home: null } };

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  (function () {
    const st = Kit.state;
    let slug = null;
    let inflight = null;
    let recheck = null;
    let baseLen = null;       /* label length (mm) this page first saw */
    let stockCache = [];
    const listeners = [];
    let nav = null;
    let facts = null;
    let links = null;
    let area = null;

    function el(tag, cls, text) {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text !== undefined) e.textContent = text;
      return e;
    }

    function kfetch(url, opts, ms) {
      const ac = new AbortController();
      const t = setTimeout(function () { ac.abort(); }, ms || KIT_FETCH_MS);
      const o = Object.assign({ cache: 'no-store', signal: ac.signal }, opts || {});
      return fetch(url, o).then(
        function (r) { return r.text().then(function (text) { clearTimeout(t); return { ok: r.ok, status: r.status, text: text.trim() }; }); },
        function (e) { clearTimeout(t); throw e; });
    }

    function netText(e) {
      return e && e.name === 'AbortError' ? 'The bridge did not answer in time.' : 'The bridge could not be reached.';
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
      let n = document.getElementById(id);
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

    function stockNotice() {
      const len = lengthMm();
      if (len !== null && baseLen === null) baseLen = len;
      if (len !== null && baseLen !== null && Math.abs(len - baseLen) > STOCK_MATCH_MM && st.home !== slug) {
        Kit.notice('stock', 'The labels in the printer have changed (now ' + len.toFixed(1) +
          ' mm long). <a href="/">Open the page for these labels</a>.');
      } else {
        Kit.notice('stock', '');
      }
    }

    function drawFacts() {
      if (!facts) return;
      const p = st.printer;
      let t;
      if (st.error) t = st.error;
      else if (!p) t = 'Printer not read yet.';
      else {
        const dpi = Math.round((typeof p.true_dpmm === 'number' && p.true_dpmm > 0 ? p.true_dpmm : p.dpmm) * 25.4);
        const len = lengthMm();
        t = dpi + ' dpi' + (len !== null ? ', label ' + len.toFixed(1) + ' mm long' : '');
      }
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
      document.body.insertBefore(nav, document.body.firstChild);
      area = el('div', 'kit-notices');
      nav.after(area);
      drawLinks();
    }

    function redraw() {
      drawLinks();
      drawFacts();
      storeNotice();
      stockNotice();
    }

    function doRefresh(force, again) {
      const labels = kfetch('/api/labels', {}, KIT_FETCH_MS).then(function (r) {
        if (!r.ok) throw new Error(r.text || 'The bridge refused the request.');
        return JSON.parse(r.text);
      });
      const status = kfetch('/api/status', {}, KIT_FETCH_MS).then(function (r) {
        return r.ok ? JSON.parse(r.text) : null;
      }, function () { return null; });
      const forced = force
        ? kfetch('/api/printer_config?refresh=1', {}, KIT_FORCE_MS).then(function () {}, function () {})
        : Promise.resolve();
      return forced.then(function () { return Promise.all([labels, status]); }).then(function (v) {
        const d = v[0];
        st.version = d.version; st.store = d.store; st.pages = d.pages || []; st.printer = d.printer || null;
        st.home = d.home; st.refreshing = !!d.refreshing; st.status = v[1]; st.error = null;
        if (st.refreshing && !again && !recheck) {
          recheck = setTimeout(function () { recheck = null; Kit.refresh({ again: true }); }, KIT_RECHECK_MS);
        }
      }, function (e) {
        st.error = e && e.message && e.name !== 'AbortError' && e.name !== 'TypeError' && e.name !== 'SyntaxError'
          ? e.message : netText(e);
      }).then(function () {
        redraw();
        listeners.forEach(function (fn) { try { fn(st); } catch (e) { /* a page's handler must not stop the kit */ } });
        return st;
      });
    }

    /* One refresh at a time: a second call while one is in flight gets the same promise. */
    Kit.refresh = function (o) {
      o = o || {};
      if (inflight) return inflight;
      inflight = doRefresh(!!o.force, !!o.again).then(
        function (s) { inflight = null; return s; },
        function (e) { inflight = null; throw e; });
      return inflight;
    };

    function storeUrl(coll, id) {
      return '/api/store/' + coll + (id ? '/' + id : '');
    }
    function storeFail(r) {
      return new Error(r.text || (r.status === 507 ? 'The store is full.' : 'The store refused the request.'));
    }
    function notReady() {
      return st.store && st.store !== 'ready' ? new Error('Saving is off on this bridge.') : null;
    }

    Kit.store = {
      get: function (coll, id) {
        return kfetch(storeUrl(coll, id)).then(function (r) {
          if (r.status === 404) return null;
          if (!r.ok) throw storeFail(r);
          return JSON.parse(r.text);
        });
      },
      put: function (coll, id, value) {
        const e = notReady();
        if (e) return Promise.reject(e);
        return kfetch(storeUrl(coll, id), { method: 'PUT', body: JSON.stringify(value) }).then(function (r) {
          if (!r.ok) throw storeFail(r);
        });
      },
      del: function (coll, id) {
        return kfetch(storeUrl(coll, id), { method: 'DELETE' }).then(function (r) {
          if (!r.ok && r.status !== 404) throw storeFail(r);
        });
      },
      list: function (coll) {
        if (notReady()) return Promise.resolve({ items: [], free: 0, total: 0 });
        return kfetch(storeUrl(coll)).then(function (r) {
          if (!r.ok) throw storeFail(r);
          return JSON.parse(r.text);
        });
      }
    };

    function putStocks(arr) {
      return Kit.store.put(STOCK_COLL, STOCK_ITEM, arr).then(function () { stockCache = arr; });
    }

    Kit.stocks = {
      list: function () {
        if (notReady()) return Promise.resolve([]);
        return Kit.store.get(STOCK_COLL, STOCK_ITEM).then(function (v) {
          stockCache = Array.isArray(v) ? v : [];
          return stockCache;
        });
      },
      save: function (s) {
        return Kit.stocks.list().then(function (all) {
          const p = Object.assign({}, s);
          if (!p.id) p.id = makeStockId(p.name, all.map(function (x) { return x.id; }));
          const i = all.findIndex(function (x) { return x.id === p.id; });
          const next = all.slice();
          if (i >= 0) next[i] = p; else next.push(p);
          return putStocks(next).then(function () { return p; });
        });
      },
      remove: function (id) {
        return Kit.stocks.list().then(function (all) {
          return putStocks(all.filter(function (x) { return x.id !== id; }));
        });
      }
    };

    Kit.loadedStock = function () { return matchStock(stockCache, lengthMm()); };
    Kit.settingsZpl = settingsZpl;

    /* Resolves { ok, status, text }; status 0 means nothing was sent or the bridge did not answer. */
    Kit.print = function (zpl, o) {
      o = o || {};
      return Kit.refresh({}).then(function () {
        const why = printBlock(st.status);
        if (why) return { ok: false, status: 0, text: why };
        return kfetch('/pstprnt', { method: 'POST', body: settingsZpl(o.settings, o.override) + zpl }, KIT_PRINT_MS).then(
          function (r) {
            if (r.ok && slug) {
              /* a failure to record the use must not turn a good print into an error */
              kfetch('/api/labels', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: 'used=' + encodeURIComponent(slug)
              }).catch(function () {});
            }
            return { ok: r.ok, status: r.status, text: r.text };
          },
          function (e) { return { ok: false, status: 0, text: netText(e) }; });
      });
    };

    function injectStyle() {
      const s = document.createElement('style');
      s.textContent =
        '.kit-nav{display:flex;flex-wrap:wrap;gap:.4em .9em;align-items:center;padding:.5em .8em;' +
        'font:14px system-ui,-apple-system,"Segoe UI",sans-serif;background:#eee;color:#222;border-bottom:1px solid #bbb}' +
        '.kit-links{display:flex;flex-wrap:wrap;gap:.4em .9em}.kit-nav a{color:#06c;text-decoration:none}.kit-nav a.kit-here{font-weight:600;color:#222}' +
        '.kit-facts{margin-left:auto;font-size:12px;color:#555}.kit-check{font:inherit;font-size:12px}' +
        '.kit-notice{margin:.4em .8em;padding:.5em .8em;border:1px solid #c90;background:#fff6d6;color:#222;' +
        'font:14px system-ui,-apple-system,"Segoe UI",sans-serif;border-radius:4px}.kit-notice a{color:#06c}' +
        '@media (prefers-color-scheme:dark){.kit-nav{background:#222;color:#eee;border-color:#444}' +
        '.kit-nav a{color:#7ab8ff}.kit-nav a.kit-here{color:#eee}.kit-facts{color:#aaa}' +
        '.kit-notice{background:#3a3000;color:#eee;border-color:#a80}.kit-notice a{color:#7ab8ff}}';
      document.head.appendChild(s);
    }

    Kit.init = function (o) {
      slug = (o && o.slug) || null;
      injectStyle();
      drawNav();
      window.addEventListener('focus', function () { Kit.refresh({}); });
      return Kit.refresh({}).then(function () {
        return Kit.stocks.list().then(function () { redraw(); }, function () {});
      });
    };
  })();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { settingsZpl, matchStock, makeStockId, printBlock, inRange, STOCK_MATCH_MM, KIT_RECHECK_MS };
}
