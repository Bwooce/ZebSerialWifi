import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createKit, settingsZpl, settingsPlan, bodyTracking, bodyLength, repeatCode, compressRow, gfa, storeLimitMs, KIT_STORE_MAX_MS, KIT_RECHECK_MS, printSpeedMax, utf8Bytes, KEEPALIVE_MAX, matchStock, stockChanged, makeStockId, storeNameOk, printBlock, printLimitMs, KIT_PRINT_MAX_MS, cleanStock,
  STOCK_NAME_MAX } = require('../firmware/main/pages/kit.js');
const eq = assert.equal;
const none = { darkness: null, speed: null, method: null, tracking: null };

test('settingsZpl: the brief forms', () => {
  eq(settingsZpl({ darkness: 9, speed: 4, method: 'D', tracking: 'M' }), '~SD09^XA^MTD^MNM^PR4^XZ');
  eq(settingsZpl({ darkness: 18, speed: null, method: 'T', tracking: null }), '~SD18^XA^MTT^XZ');
  eq(settingsZpl(none), '');
  eq(settingsZpl({ darkness: 18, speed: null, method: null, tracking: null }), '~SD18');
  eq(settingsZpl({ darkness: null, speed: 2, method: null, tracking: null }), '^XA^PR2^XZ');
  eq(settingsZpl({ darkness: 10, speed: 2, method: null, tracking: null }, { darkness: 25, speed: null }), '~SD25^XA^PR2^XZ');
  eq(settingsZpl({ darkness: 31, speed: null, method: 'X', tracking: 'Q' }), '');
  eq(settingsZpl(null), '');
});

test('settingsZpl: ranges, overrides, no ^JUS', () => {
  eq(settingsZpl({ ...none, darkness: 0 }), '~SD00');
  eq(settingsZpl({ ...none, darkness: 30 }), '~SD30');
  eq(settingsZpl({ ...none, darkness: -1 }), '');
  eq(settingsZpl({ ...none, darkness: 9.5 }), '');
  eq(settingsZpl({ ...none, speed: 14 }), '^XA^PR14^XZ');
  eq(settingsZpl({ ...none, speed: 15 }), '');
  eq(settingsZpl({ ...none, speed: 1 }), '');
  eq(settingsZpl({ ...none, tracking: 'Y' }), '^XA^MNY^XZ');
  eq(settingsZpl({ ...none, tracking: 'N' }, { tracking: 'M' }), '^XA^MNM^XZ');
  eq(settingsZpl({ ...none, darkness: 12 }, { darkness: undefined, speed: undefined }), '~SD12');
  eq(settingsZpl({ ...none, darkness: 12 }, undefined), '~SD12');
  eq(settingsZpl({ darkness: 9, speed: 4, method: 'D', tracking: 'M' }).includes('^JUS'), false);
});

test('matchStock', () => {
  const ps = [{ id: 'a', lMm: 20 }, { id: 'b', lMm: 27, pitchMm: 60.6 }];
  eq(matchStock(ps, 60.0).id, 'b');
  eq(matchStock(ps, 21.9).id, 'a');
  eq(matchStock([{ id: 'a', lMm: 20 }], 22.1), null);
  eq(matchStock([], 20), null);
  eq(matchStock([{ id: 'a', lMm: 20 }], null), null);
  eq(matchStock([{ id: 'a', lMm: 20 }], 22).id, 'a');       // exactly 2 mm is inside
  eq(matchStock([{ id: 'a', lMm: 20 }, { id: 'c', lMm: 21 }], 20.8).id, 'c');  // nearest wins
  eq(matchStock(ps, 40), null);                              // the spec's 40 mm scenario
});

test('makeStockId: store rules', () => {
  eq(makeStockId('Price Tag 20 x 60!'), 'price-tag-20-x-60');
  eq(makeStockId('  '), 'stock');
  eq(makeStockId('a'.repeat(40)).length, 32);
  eq(makeStockId('Cable flag', ['cable-flag']), 'cable-flag-2');
  eq(makeStockId('Cable flag', ['cable-flag', 'cable-flag-2']), 'cable-flag-3');
  const long = 'x'.repeat(40);
  const id = makeStockId(long, [makeStockId(long)]);
  eq(id.length, 32);
  assert.match(id, /^[a-z0-9-]{1,32}$/);
  eq(id.endsWith('-2'), true);
});

const hs = (flags, age = 1000, valid = true) => ({ printer: { detected: true, hs_valid: valid, hs_age_ms: age, hs: flags } });

test('printBlock: only a fresh printer state blocks', () => {
  eq(printBlock(null), '');
  eq(printBlock(hs({})), '');
  eq(printBlock({ printer: { detected: false } }), '');
  assert.match(printBlock(hs({ head_up: true })), /open/);
  assert.match(printBlock(hs({ paper_out: true })), /out of labels/);
  assert.match(printBlock(hs({ pause: true })), /paused/);
  assert.match(printBlock(hs({ head_up: true }, 5000)), /open/);   // exactly KIT_STATUS_FRESH_MS is fresh
  eq(printBlock(hs({ head_up: true }, 5001)), '');                 // stale
  eq(printBlock(hs({ head_up: true }, 1000, false)), '');          // not valid
});

test('settingsZpl: form strings and blank overrides', () => {
  eq(settingsZpl({ ...none, darkness: '9' }), '~SD09');
  eq(settingsZpl({ ...none, darkness: ' 12 ', speed: '4' }), '~SD12^XA^PR4^XZ');
  eq(settingsZpl({ ...none, darkness: '9.5' }), '');
  eq(settingsZpl({ ...none, darkness: 'abc' }), '');
  eq(settingsZpl({ ...none, darkness: 10 }, { darkness: '' }), '~SD10');
  eq(settingsZpl({ ...none, darkness: 10 }, { darkness: NaN }), '~SD10');
  eq(settingsZpl({ ...none, darkness: 10 }, { darkness: 'x' }), '~SD10');
  eq(settingsZpl({ ...none, darkness: 10 }, { darkness: '20' }), '~SD20');
  eq(settingsZpl({ ...none, method: 'D' }, { method: '' }), '^XA^MTD^XZ');
});

test('matchStock skips non-objects; storeNameOk', () => {
  eq(matchStock([null, 5, 'x', { id: 'a', lMm: 20 }], 20).id, 'a');
  eq(storeNameOk('stocks', 'all'), true);
  eq(storeNameOk('stocks'), true);
  eq(storeNameOk('Stocks', 'all'), false);
  eq(storeNameOk('a'.repeat(17), 'x'), false);
  eq(storeNameOk('stocks', 'a/b'), false);
  eq(storeNameOk('stocks', '..'), false);
  eq(storeNameOk('stocks', 'A_b-1'), true);
  eq(storeNameOk('stocks', 'a'.repeat(33)), false);
});

// ---- the kit with a stubbed fetch and timers
const LABELS = (over = {}) => JSON.stringify({ version: 'v', store: 'ready', refreshing: false, home: 'cable',
  pages: [{ slug: 'cable', title: 'Cable', general: false }],
  printer: { age_ms: 5, dpmm: 12, true_dpmm: 11.81, width_dots: 600, length_dots: 237, length_dmm: 201, media: 'N' }, ...over });
const STATUS = (flags = {}, age = 500) => JSON.stringify({ printer: { detected: true, hs_valid: true, hs_age_ms: age, hs: flags } });

function rig(routes) {
  const calls = [];
  const timers = [];
  const env = {
    fetch(url, o = {}) {
      const key = (o.method || 'GET') + ' ' + url;
      calls.push({ key, body: o.body, keepalive: o.keepalive });
      const r = routes[key];
      const v = typeof r === 'function' ? r(o) : r;
      if (v === undefined) throw new Error('no route ' + key);
      return Promise.resolve(v).then((x) => ({ ok: x.status < 400, status: x.status, text: () => Promise.resolve(x.body ?? '') }));
    },
    setTimeout(f, ms) { timers.push({ f, ms }); return timers.length; },
    clearTimeout() {},
  };
  return { kit: createKit(env), calls, timers };
}
const base = (extra = {}) => ({
  'GET /api/labels': { status: 200, body: LABELS() },
  'GET /api/status': { status: 200, body: STATUS() },
  'GET /api/store/stocks/all': { status: 404 },
  ...extra,
});
const keys = (calls) => calls.map((c) => c.key);

test('two refresh calls in flight share one request set', async () => {
  const { kit, calls } = rig(base());
  const a = kit.refresh();
  const b = kit.refresh();
  assert.equal(a, b);
  await a;
  eq(keys(calls).filter((k) => k === 'GET /api/labels').length, 1);
  eq(keys(calls).filter((k) => k === 'GET /api/status').length, 1);
});

test('a forced refresh reads labels and status only after the forced read settles', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { kit, calls } = rig(base({ 'GET /api/printer_config?refresh=1': () => gate.then(() => ({ status: 200, body: '{}' })) }));
  const p = kit.refresh({ force: true });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(keys(calls), ['GET /api/printer_config?refresh=1']);
  release();
  await p;
  assert.deepEqual(keys(calls).slice(0, 3), ['GET /api/printer_config?refresh=1', 'GET /api/labels', 'GET /api/status']);
});

test('a forced refresh asked during an unforced one runs once afterwards', async () => {
  const { kit, calls } = rig(base({ 'GET /api/printer_config?refresh=1': { status: 200, body: '{}' } }));
  const a = kit.refresh();
  const b = kit.refresh({ force: true });
  const c = kit.refresh({ force: true });
  assert.equal(b, c);
  await Promise.all([a, b]);
  eq(keys(calls).filter((k) => k.includes('printer_config')).length, 1);
  eq(keys(calls).filter((k) => k === 'GET /api/labels').length, 2);
});

test('the recheck is armed once and does not re-arm', async () => {
  const { kit, calls, timers } = rig(base({ 'GET /api/labels': { status: 200, body: LABELS({ refreshing: true }) } }));
  await kit.refresh();
  await kit.refresh();
  const arm = timers.filter((t) => t.ms === 6000);
  eq(arm.length, 1);
  await arm[0].f();
  eq(keys(calls).filter((k) => k === 'GET /api/labels').length, 3);   // two asks plus the one recheck
  eq(timers.filter((t) => t.ms === 6000).length, 1);                  // still refreshing, not armed again
});

test('Kit.print: 503 from the bridge is reported and not recorded as used', async () => {
  const { kit, calls } = rig(base({ 'POST /pstprnt': { status: 503, body: 'The printer is busy with another job. Try again.\n' } }));
  await kit.init({ slug: 'cable' });
  const r = await kit.print('^XA^XZ');
  eq(r.ok, false); eq(r.status, 503); eq(r.text, 'The printer is busy with another job. Try again.');
  eq(keys(calls).includes('POST /api/labels'), false);
});

test('Kit.print: 200 posts used=<slug> and prepends the settings', async () => {
  const { kit, calls } = rig(base({ 'POST /pstprnt': { status: 200, body: 'Sent 6 bytes to the printer.' }, 'POST /api/labels': { status: 200 } }));
  await kit.init({ slug: 'cable' });
  const r = await kit.print('^XA^XZ', { settings: { ...none, darkness: 9 } });
  eq(r.ok, true);
  eq(calls.find((c) => c.key === 'POST /pstprnt').body, '~SD09^XA^XZ');
  eq(calls.find((c) => c.key === 'POST /api/labels').body, 'used=cable');
});

test('Kit.print: a failing used report does not spoil a good print', async () => {
  const { kit } = rig(base({ 'POST /pstprnt': { status: 200, body: 'ok' }, 'POST /api/labels': { status: 500, body: 'x' } }));
  await kit.init({ slug: 'cable' });
  eq((await kit.print('^XA^XZ')).ok, true);
});

test('Kit.print: refused on a fresh head-open status, allowed with force', async () => {
  const { kit, calls } = rig(base({ 'GET /api/status': { status: 200, body: STATUS({ head_up: true }) },
    'POST /pstprnt': { status: 200, body: 'ok' }, 'POST /api/labels': { status: 200 } }));
  await kit.init({ slug: 'cable' });
  const r = await kit.print('^XA^XZ');
  eq(r.ok, false); eq(r.status, 0); assert.match(r.text, /head is open/);
  eq(keys(calls).includes('POST /pstprnt'), false);
  eq((await kit.print('^XA^XZ', { force: true })).ok, true);
});

test('Kit.print: an error reply with no body gets a sentence naming the status', async () => {
  const { kit } = rig(base({ 'POST /pstprnt': { status: 504 } }));
  await kit.init({ slug: 'cable' });
  const r = await kit.print('^XA^XZ');
  assert.match(r.text, /504/);
});

test('store: get on 404 resolves null; put on 503 and 507 rejects with the sentence', async () => {
  const { kit } = rig(base({
    'PUT /api/store/designs/full': { status: 507, body: 'The store is full.' },
    'PUT /api/store/designs/bad': { status: 503, body: 'Label storage is damaged.' },
    'GET /api/store/designs/odd': { status: 200, body: '<html>' },
  }));
  await kit.refresh();
  eq(await kit.store.get('stocks', 'all'), null);
  await assert.rejects(kit.store.put('designs', 'full', {}), { message: 'The store is full.' });
  await assert.rejects(kit.store.put('designs', 'bad', {}), { message: 'Label storage is damaged.' });
  await assert.rejects(kit.store.get('designs', 'odd'), { message: 'The bridge sent a reply the page cannot read.' });
  await assert.rejects(kit.store.get('designs', '../x'), /not a name/);
});

test('stock presets load before the first onChange callback', async () => {
  const presets = JSON.stringify([{ id: 'a', lMm: 20 }]);
  const { kit } = rig(base({ 'GET /api/store/stocks/all': { status: 200, body: presets } }));
  let seen;
  kit.onChange(() => { seen = kit.loadedStock() && kit.loadedStock().id; });
  await kit.init({ slug: 'cable' });
  eq(seen, 'a');
});

test('Kit.init twice returns the same promise', () => {
  const { kit } = rig(base());
  assert.equal(kit.init({ slug: 'cable' }), kit.init({ slug: 'cable' }));
});

test('Kit.print: kind says why a print did not go', async () => {
  let r = rig(base({ 'POST /pstprnt': { status: 200, body: 'ok' }, 'POST /api/labels': { status: 200 } }));
  await r.kit.init({ slug: 'cable' });
  eq((await r.kit.print('^XA^XZ')).kind, 'sent');
  r = rig(base({ 'POST /pstprnt': { status: 503, body: 'busy' } }));
  await r.kit.init({ slug: 'cable' });
  eq((await r.kit.print('^XA^XZ')).kind, 'refused');
  r = rig(base({ 'GET /api/status': { status: 200, body: STATUS({ pause: true }) }, 'POST /pstprnt': { status: 200, body: 'ok' } }));
  await r.kit.init({ slug: 'cable' });
  const b = await r.kit.print('^XA^XZ');
  eq(b.kind, 'blocked'); eq(b.status, 0); eq(b.ok, false);
  r = rig(base({ 'POST /pstprnt': () => Promise.reject(new TypeError('Failed to fetch')) }));
  await r.kit.init({ slug: 'cable' });
  const u = await r.kit.print('^XA^XZ');
  eq(u.kind, 'unreachable'); eq(u.status, 0);
  const abort = Object.assign(new Error('x'), { name: 'AbortError' });
  r = rig(base({ 'POST /pstprnt': () => Promise.reject(abort) }));
  await r.kit.init({ slug: 'cable' });
  const t = await r.kit.print('^XA^XZ');
  eq(t.kind, 'timeout'); eq(t.status, 0); eq(t.ok, false);
  eq(t.text, 'The bridge did not answer in time. The job may still be printing: check the printer before sending it again.');
});

test('Kit.print: the limit grows with the job, 120 s plus 1.5 s per KB', async () => {
  eq(printLimitMs(0), 120000);
  eq(printLimitMs(1024), 121500);
  eq(printLimitMs(1025), 123000);       // a part KB counts as a whole one
  eq(printLimitMs(100 * 1024), 270000);
  // never past 10 minutes: 320 KB is 120000 + 320 * 1500 = 600000 exactly; 321 KB and 1 MB are held at 600000
  eq(KIT_PRINT_MAX_MS, 600000);
  eq(printLimitMs(320 * 1024), 600000);
  eq(printLimitMs(321 * 1024), 600000);
  eq(printLimitMs(1024 * 1024), 600000);
  const r = rig(base({ 'POST /pstprnt': { status: 200, body: 'ok' }, 'POST /api/labels': { status: 200 } }));
  await r.kit.init({ slug: 'cable' });
  r.timers.length = 0;
  await r.kit.print('x'.repeat(10 * 1024));
  assert.ok(r.timers.some((t) => t.ms === 120000 + 10 * 1500));
});

test('Kit.print: fresh skips the kit\'s own refresh', async () => {
  const r = rig(base({ 'POST /pstprnt': { status: 200, body: 'ok' }, 'POST /api/labels': { status: 200 } }));
  await r.kit.init({ slug: 'cable' });
  const n = (k) => keys(r.calls).filter((x) => x === k).length;
  eq(n('GET /api/labels'), 1);
  await r.kit.print('^XA^XZ');
  eq(n('GET /api/labels'), 2);            // one refresh for the print
  await r.kit.print('^XA^XZ', { fresh: true });
  eq(n('GET /api/labels'), 2);            // none
  eq(n('POST /pstprnt'), 2);
});

test('a failed read keeps the old reading but marks it not confirmed', async () => {
  let fail = false;
  const r = rig(base({ 'GET /api/labels': () => fail ? Promise.reject(new TypeError('Failed to fetch')) : { status: 200, body: LABELS() } }));
  await r.kit.init({ slug: 'cable' });
  eq(r.kit.state.stale, false);
  const had = r.kit.state.printer;
  assert.ok(had);
  fail = true;
  await r.kit.refresh();
  eq(r.kit.state.stale, true);
  eq(r.kit.state.printer, had);
  fail = false;
  await r.kit.refresh();
  eq(r.kit.state.stale, false);
});

test('store: get tells nothing stored (null) from could not read (rejects with a sentence)', async () => {
  const { kit } = rig(base({
    'GET /api/store/designs/five': { status: 500, body: 'Label storage is damaged.' },
    'GET /api/store/designs/net': () => Promise.reject(new TypeError('Failed to fetch')),
  }));
  await kit.refresh();
  eq(await kit.store.get('stocks', 'all'), null);
  await assert.rejects(kit.store.get('designs', 'five'), { message: 'Label storage is damaged.' });
  await assert.rejects(kit.store.get('designs', 'net'), { message: 'The bridge could not be reached.' });
});

test('printBlock: a negative age is not fresh', () => {
  eq(printBlock(hs({ head_up: true }, -1)), '');
  assert.match(printBlock(hs({ head_up: true }, 0)), /open/);
});

test('settingsZpl: only plain decimal integers count', () => {
  eq(settingsZpl({ ...none, darkness: '0x10' }), '');
  eq(settingsZpl({ ...none, darkness: '1e1' }), '');
  eq(settingsZpl({ ...none, darkness: '9.5' }), '');
  eq(settingsZpl({ ...none, darkness: 10 }, { darkness: '9.5' }), '~SD10');
  eq(settingsZpl({ ...none, darkness: 10 }, { darkness: '0x10' }), '~SD10');
  eq(settingsZpl({ ...none, darkness: 10 }, { darkness: 9.5 }), '~SD10');
  eq(settingsZpl({ ...none, speed: '04' }), '^XA^PR4^XZ');
});

test('stockChanged: a first reading with no preset compares lengths', () => {
  eq(stockChanged({ id: null, len: 20 }, { id: 'new' }, 20), false);   // a preset saved for the labels already loaded
  eq(stockChanged({ id: null, len: 20 }, null, 20.5), false);
  eq(stockChanged({ id: null, len: 20 }, null, 23), true);
  eq(stockChanged({ id: null, len: 20 }, { id: 'x' }, 23), true);
  eq(stockChanged({ id: 'a', len: 20 }, { id: 'a' }, 20), false);
  eq(stockChanged({ id: 'a', len: 20 }, { id: 'b' }, 40), true);
  eq(stockChanged({ id: 'a', len: 20 }, null, 40), true);
});

test('the recheck does nothing extra when a refresh is in flight', async () => {
  const { kit, calls, timers } = rig(base({ 'GET /api/labels': { status: 200, body: LABELS({ refreshing: true }) } }));
  await kit.refresh();
  const arm = timers.find((t) => t.ms === 6000);
  const p = kit.refresh();                  // starts a run
  eq(keys(calls).filter((k) => k === 'GET /api/labels').length, 1);
  await arm.f();                            // fires with that refresh in flight
  await p;
  eq(keys(calls).filter((k) => k === 'GET /api/labels').length, 2);   // that refresh only, no recheck request set
});

// ---------------- stock presets read from the store are rebuilt from known keys ----------------
test('cleanStock: a whole preset is kept as it is, with exactly the known keys', () => {
  const p = { id: 'tags-24-x-27', name: 'Tags 24 x 27', wMm: 24, lMm: 27, pitchMm: 60.6, offsetMm: 1.5,
    settings: { darkness: 18, speed: 3, method: 'T', tracking: 'M' } };
  assert.deepEqual(cleanStock(p), p);
  // the presets written before print settings had none: every setting is the printer's (null)
  assert.deepEqual(cleanStock({ id: 'a', lMm: 20 }), { id: 'a', name: 'a', wMm: null, lMm: 20, pitchMm: null, offsetMm: 0, settings: none });
});

test('cleanStock: ids, __proto__, unknown keys and markup', () => {
  // no usable id: the preset is dropped
  for (const id of [undefined, '', 'a b', 'a/b', 'x'.repeat(33), 42, '__proto__', 'constructor', 'prototype']) eq(cleanStock({ id, lMm: 20 }), null, String(id));
  eq(cleanStock(null), null); eq(cleanStock('x'), null); eq(cleanStock([{ id: 'a' }]), null);
  const raw = JSON.parse('{"id": "a", "name": "<img src=x onerror=alert(1)>", "lMm": 20, "onclick": "x", "__proto__": {"polluted": 1, "pitchMm": 5},' +
    ' "settings": {"darkness": 9, "__proto__": {"speed": 4}, "extra": 1}}');
  const c = cleanStock(raw);
  // the name is kept as text: it is data, and the pages never put it into markup unescaped
  eq(c.name, '<img src=x onerror=alert(1)>');
  assert.deepEqual(Object.keys(c).sort(), ['id', 'lMm', 'name', 'offsetMm', 'pitchMm', 'settings', 'wMm']);
  assert.deepEqual(Object.keys(c.settings).sort(), ['darkness', 'method', 'speed', 'tracking']);
  eq(c.pitchMm, null); eq(c.settings.speed, null); eq(c.settings.darkness, 9);
  eq(Object.getPrototypeOf(c), Object.prototype); eq(({}).polluted, undefined); eq(c.polluted, undefined);
  // a long name is cut to STOCK_NAME_MAX (80)
  eq(STOCK_NAME_MAX, 80);
  eq(cleanStock({ id: 'a', name: 'n'.repeat(200) }).name.length, 80);
  eq(cleanStock({ id: 'a', name: { x: 1 } }).name, 'a');
});

test('cleanStock: sizes and settings outside their ranges are unset', () => {
  // sizes: positive finite millimetres up to 1500; anything else is null. A pitch of 0 would match a 0 mm reading: null.
  const c = cleanStock({ id: 'a', wMm: -5, lMm: '27', pitchMm: 0, offsetMm: 50 });
  eq(c.wMm, null); eq(c.lMm, null); eq(c.pitchMm, null);
  eq(c.offsetMm, 0);                                                   // -2 to 20 mm, else 0
  eq(cleanStock({ id: 'a', lMm: 1500 }).lMm, 1500); eq(cleanStock({ id: 'a', lMm: 1501 }).lMm, null);
  eq(cleanStock({ id: 'a', offsetMm: -2 }).offsetMm, -2); eq(cleanStock({ id: 'a', offsetMm: 20 }).offsetMm, 20);
  eq(cleanStock({ id: 'a', offsetMm: Infinity }).offsetMm, 0);
  // settings by the kit's rule (settingsZpl): darkness 0 to 30, speed 2 to 14, method D or T, tracking Y, M or N
  const s = (settings) => cleanStock({ id: 'a', settings }).settings;
  assert.deepEqual(s({ darkness: 0, speed: 2, method: 'D', tracking: 'Y' }), { darkness: 0, speed: 2, method: 'D', tracking: 'Y' });
  assert.deepEqual(s({ darkness: 30, speed: 14, method: 'T', tracking: 'N' }), { darkness: 30, speed: 14, method: 'T', tracking: 'N' });
  assert.deepEqual(s({ darkness: 31, speed: 15, method: 'X', tracking: 'A' }), none);
  assert.deepEqual(s({ darkness: -1, speed: 1, method: 'd', tracking: 'm' }), none);
  assert.deepEqual(s({ darkness: 9.5, speed: '3x', method: 1, tracking: null }), none);
  // the plain decimal strings a form gives are numbers, as settingsZpl takes them
  assert.deepEqual(s({ darkness: '18', speed: '3' }), { darkness: 18, speed: 3, method: null, tracking: null });
  assert.deepEqual(s('nope'), none);
});

test('Kit.stocks: list rebuilds each preset, drops unusable ones and repeated ids; cached() is that list', async () => {
  const stored = JSON.stringify([{ id: 'a', name: 'A', lMm: 20, settings: { darkness: 99 } }, { id: '__proto__', lMm: 5 }, 'x', null, { id: 'a', name: 'again' },
    { id: 'b', name: '<b>B</b>', lMm: 60.6, junk: 1 }]);
  const { kit } = rig(base({ 'GET /api/store/stocks/all': { status: 200, body: stored } }));
  await kit.init({ slug: 'designer' });
  const l = kit.stocks.cached();
  assert.deepEqual(l.map((p) => p.id), ['a', 'b']);
  eq(l[0].settings.darkness, null); eq(l[1].name, '<b>B</b>'); eq(l[1].junk, undefined);
  // cached() is a copy: changing it changes nothing in the kit
  l.pop(); eq(kit.stocks.cached().length, 2);
});

test('Kit.stocks: save cleans the preset, makes its id, and writes the whole list back', async () => {
  let stored = '[]';
  const { kit, calls } = rig(base({ 'GET /api/store/stocks/all': () => ({ status: 200, body: stored }),
    'PUT /api/store/stocks/all': (o) => { stored = o.body; return { status: 200 }; } }));
  await kit.init({ slug: 'designer' });
  const p = await kit.stocks.save({ name: 'Tags 24 x 27', wMm: 24, lMm: 27, pitchMm: 60.6, offsetMm: 0, settings: { darkness: '18', speed: 3, method: null, tracking: null }, extra: '<i>' });
  eq(p.id, 'tags-24-x-27');
  assert.deepEqual(JSON.parse(stored), [{ id: 'tags-24-x-27', name: 'Tags 24 x 27', wMm: 24, lMm: 27, pitchMm: 60.6, offsetMm: 0,
    settings: { darkness: 18, speed: 3, method: null, tracking: null } }]);
  eq(kit.stocks.cached()[0].id, 'tags-24-x-27');
  // the reading is 201 dmm = 20.1 mm; a saved 20 mm preset is the loaded one at once
  await kit.stocks.save({ name: 'Twenty', lMm: 20 });
  eq(kit.loadedStock().name, 'Twenty');
  // an id that the store cannot take is refused and nothing is written
  const puts = calls.filter((c) => c.key === 'PUT /api/store/stocks/all').length;
  await assert.rejects(kit.stocks.save({ id: 'a b', name: 'x' }), /not a stock preset/);
  eq(calls.filter((c) => c.key === 'PUT /api/store/stocks/all').length, puts);
});

// ---- Task 3.4 fix round 1: body tracking, speed held to the printer, the preset list, the notice
test('bodyTracking: ^MNY only with no preset loaded', () => {
  eq(bodyTracking(null), '^MNY');
  eq(bodyTracking(undefined), '^MNY');
  eq(bodyTracking({ settings: { ...none, tracking: 'M' } }), '');      // set: the head of the job carries it
  eq(bodyTracking({ settings: { ...none, tracking: 'Y' } }), '');
  eq(bodyTracking({ settings: { ...none, tracking: null } }), '');     // unset: the printer's own setting stands
  eq(bodyTracking({}), '');
});

test('printSpeedMax: 4 at 12 dots/mm, 6 otherwise, 6 with no reading', () => {
  eq(printSpeedMax(12), 4); eq(printSpeedMax(8), 6); eq(printSpeedMax(24), 6); eq(printSpeedMax(null), 6);
});

test('settingsPlan: speed above the printer\'s range is left out and said so', () => {
  const st = { darkness: 9, speed: 5, method: 'D', tracking: 'M' };
  const at12 = settingsPlan(st, null, 12);
  eq(at12.zpl, '~SD09^XA^MTD^MNM^XZ');
  assert.deepEqual(at12.parts.map((x) => x.text), ['darkness 9', 'direct thermal', 'black mark tracking']);
  assert.deepEqual(at12.dropped, ["Speed 5 is above this printer's range, so the printer's own speed is used."]);
  const at8 = settingsPlan(st, null, 8);
  eq(at8.zpl, '~SD09^XA^MTD^MNM^PR5^XZ');
  assert.deepEqual(at8.dropped, []);
  assert.deepEqual(at8.parts.map((x) => x.text), ['darkness 9', 'direct thermal', 'black mark tracking', 'speed 5']);
  eq(settingsPlan({ ...none, speed: 4 }, null, 12).zpl, '^XA^PR4^XZ');
  eq(settingsPlan({ ...none, speed: 6 }, null, 8).zpl, '^XA^PR6^XZ');
  eq(settingsPlan({ ...none, speed: 7 }, null, 8).zpl, '');
  eq(settingsPlan({ ...none, speed: 6 }, null, null).zpl, '^XA^PR6^XZ');   // no reading: 2 to 6
  eq(settingsPlan({ ...none, speed: 7 }, null, null).zpl, '');
  eq(settingsPlan({ ...none, speed: 1 }, null, 8).zpl, '');
  assert.match(settingsPlan({ ...none, speed: 1 }, null, 8).dropped[0], /^Speed 1 is below/);
  // an override replaces the preset's speed, and a too-fast override is left out, not replaced by the preset's
  const o = settingsPlan({ ...none, speed: 3 }, { speed: 5 }, 12);
  eq(o.zpl, ''); eq(o.dropped.length, 1);
  const o2 = settingsPlan({ ...none, speed: 5 }, { speed: 3 }, 12);
  eq(o2.zpl, '^XA^PR3^XZ'); assert.deepEqual(o2.parts, [{ text: 'speed 3', from: 'override' }]);
  // a stored preset keeps its value: the old two-argument form still takes 2 to 14
  eq(settingsZpl({ ...none, speed: 5 }), '^XA^PR5^XZ');
});

test('Kit.print: speed 5 is sent to an 8 dots/mm printer and left out for a 12 dots/mm one', async () => {
  const send = async (dpmm) => {
    const printer = { age_ms: 5, dpmm, true_dpmm: dpmm === 12 ? 11.81 : 7.99, width_dots: 600, length_dots: 237, length_dmm: 201, media: 'N' };
    const { kit, calls } = rig(base({ 'GET /api/labels': { status: 200, body: LABELS({ printer }) }, 'POST /pstprnt': { status: 200, body: 'ok' }, 'POST /api/labels': { status: 200 } }));
    await kit.init({ slug: 'cable' });
    await kit.print('^XA^XZ', { settings: { ...none, speed: 5 } });
    return calls.find((c) => c.key === 'POST /pstprnt').body;
  };
  eq(await send(8), '^XA^PR5^XZ^XA^XZ');
  eq(await send(12), '^XA^XZ');
});

test('Kit.print: the design\'s override replaces the preset\'s darkness', async () => {
  const { kit, calls } = rig(base({ 'POST /pstprnt': { status: 200, body: 'ok' }, 'POST /api/labels': { status: 200 } }));
  await kit.init({ slug: 'designer' });
  await kit.print('^XA^XZ', { settings: { ...none, darkness: 9, tracking: 'M' }, override: { darkness: 21, speed: null } });
  eq(calls.find((c) => c.key === 'POST /pstprnt').body, '~SD21^XA^MNM^XZ^XA^XZ');
});

test('Kit.store.put: keepalive is passed on, and refused over 64 KB', async () => {
  const { kit, calls } = rig(base({ 'PUT /api/store/page-designer/rows': { status: 200 } }));
  await kit.init({ slug: 'designer' });
  await kit.store.put('page-designer', 'rows', { a: 1 });
  eq(calls.at(-1).keepalive, undefined);
  await kit.store.put('page-designer', 'rows', { a: 1 }, { keepalive: true });
  eq(calls.at(-1).keepalive, true);
  eq(KEEPALIVE_MAX, 65536);
  const n = calls.length;
  await assert.rejects(kit.store.put('page-designer', 'rows', { a: 'x'.repeat(KEEPALIVE_MAX) }, { keepalive: true }), /too large/);
  eq(calls.length, n);                                  // nothing was sent
  eq(utf8Bytes('a\u00e9\u20ac'), 1 + 2 + 3);
});

const STORED = [{ id: 'a', name: 'A', wMm: 20, lMm: 20, pitchMm: null, offsetMm: 0, settings: { ...none } }, { id: 'junk', mystery: 1 }, 'text', { id: 'b', name: 'B', lMm: 60 }];
function stockRig(extra = {}) {
  let stored = JSON.stringify(STORED);
  const r = rig(base({ 'GET /api/store/stocks/all': () => ({ status: 200, body: stored }),
    'PUT /api/store/stocks/all': (o) => { stored = o.body; return { status: 200 }; }, ...extra }));
  return { ...r, get stored() { return JSON.parse(stored); } };
}

test('Kit.stocks.save and remove write back every entry they did not touch, as stored', async () => {
  const r = stockRig();
  await r.kit.init({ slug: 'designer' });
  eq(r.kit.stocks.cached().length, 3);                                 // 'junk' keeps an id, so it is a preset; 'text' is dropped
  await r.kit.stocks.save({ id: 'a', name: 'A2', wMm: 20, lMm: 20 });
  const after = r.stored;
  eq(after.length, 4);
  eq(after[0].name, 'A2');
  assert.deepEqual(after[1], { id: 'junk', mystery: 1 });              // untouched, with its unknown key
  eq(after[2], 'text');
  await r.kit.stocks.remove('b');
  assert.deepEqual(r.stored.map((x) => (typeof x === 'object' ? x.id : x)), ['a', 'junk', 'text']);
  await r.kit.stocks.remove('nope');                                    // nothing to remove: nothing else changes
  eq(r.stored.length, 3);
});

test('Kit.stocks.entries and removeAt: an unreadable entry is listed and can be deleted', async () => {
  const r = stockRig();
  await r.kit.init({ slug: 'designer' });
  const list = await r.kit.stocks.entries();
  assert.deepEqual(list.map((e) => e.preset && e.preset.id), ['a', 'junk', null, 'b']);
  const bad = list[2];
  await r.kit.stocks.removeAt(bad.index, bad.sig);
  assert.deepEqual(r.stored.map((x) => (typeof x === 'object' ? x.id : x)), ['a', 'junk', 'b']);
  await assert.rejects(r.kit.stocks.removeAt(2, bad.sig), /changed/);   // index 2 is now 'b'
  eq(r.stored.length, 3);
});

test('the stock notice: deleting or editing the loaded preset is not a change of roll', async () => {
  let len = 201;
  const r = stockRig({ 'GET /api/labels': () => ({ status: 200, body: LABELS({ printer: { age_ms: 5, dpmm: 12, true_dpmm: 11.81, width_dots: 600, length_dots: 237, length_dmm: len, media: 'N' } }) }) });
  await r.kit.init({ slug: 'designer' });
  eq(r.kit.loadedStock().id, 'a');                                      // a 20 mm preset against 20.1 mm
  eq(r.kit.state.stockChanged, false);
  await r.kit.stocks.remove('a');
  await r.kit.refresh({});
  eq(r.kit.loadedStock(), null);
  eq(r.kit.state.stockChanged, false);                                  // the same roll, the preset gone
  len = 400;                                                            // a real change of roll
  await r.kit.refresh({});
  eq(r.kit.state.stockChanged, true);
});

test('the stock notice: editing the preset out of its match is not a change of roll', async () => {
  const r = stockRig();
  await r.kit.init({ slug: 'designer' });
  await r.kit.stocks.save({ id: 'a', name: 'A', wMm: 20, lMm: 30 });    // 30 mm no longer matches 20.1 mm
  await r.kit.refresh({});
  eq(r.kit.loadedStock(), null);
  eq(r.kit.state.stockChanged, false);
});

test('the recheck waits longer than the bridge\'s settle time (CFG_SETTLE_MS, 5000 ms) before its read', () => {
  eq(KIT_RECHECK_MS, 6000);
  assert.ok(KIT_RECHECK_MS > 5000);
});

// ZPL II ASCII compression (Zebra ZPL II Programming Guide, ^GF and "Data Compression Scheme for ~DG and ^GF"):
// G..Y repeat 1..19, g..z repeat 20, 40, ... 400, added together; "," fills the rest of the row with 0; ":" repeats the
// row above. Every expected string below is worked out from those rules, not from the code.
test('repeatCode: the ZPL II repeat letters', () => {
  eq(repeatCode(1), 'G');
  eq(repeatCode(2), 'H');
  eq(repeatCode(19), 'Y');
  eq(repeatCode(20), 'g');
  eq(repeatCode(21), 'gG');          // 20 + 1
  eq(repeatCode(39), 'gY');          // 20 + 19
  eq(repeatCode(40), 'h');
  eq(repeatCode(380), 'y');          // the 19th step of 20
  eq(repeatCode(400), 'z');
  eq(repeatCode(401), 'zG');         // 400 + 1
  eq(repeatCode(800), 'zz');         // 400 + 400
  eq(repeatCode(845), 'zzhK');       // 400 + 400 + 40 + 5 (G1 H2 I3 J4 K5)
});

test('compressRow: runs, trailing zeros and blank rows', () => {
  eq(compressRow('0000'), ',');               // all zero: the comma fills the row
  eq(compressRow('A5'), 'A5');                // no runs, nothing trailing: as it is
  eq(compressRow('FFFF00'), 'JF,');           // four F (J = 4), then zeros to the end
  eq(compressRow('F0F0'), 'F0F,');            // only the last zero is trailing
  eq(compressRow('00FF'), 'H0HF');            // two 0 then two F; no comma, the row ends in F
  eq(compressRow('A'.repeat(50)), 'hPA');     // 50 = 40 (h) + 10 (P)
  eq(compressRow('F'.repeat(178)), 'nXF');    // a full row at 709 dots: 178 = 160 (n, the 8th step of 20) + 18 (X)
});

test('gfa: rows of a bitmap, a repeated row as ":"', () => {
  // 16 x 4 dots, two bytes a row: FF00, FF00, 0000, 0000
  const bits = new Uint8Array([0xFF, 0x00, 0xFF, 0x00, 0x00, 0x00, 0x00, 0x00]);
  eq(gfa({ bits, H: 4, BPR: 2 }), 'HF,:,:');  // HF, ; the same again ; blank ; the same blank again
  // 8 x 2 dots: AB, then 0F
  eq(gfa({ bits: new Uint8Array([0xAB, 0x0F]), H: 2, BPR: 1 }), 'AB0F');
});

test('bodyLength: ^LL only for continuous stock', () => {
  eq(bodyLength({ settings: { ...none, tracking: 'N' } }, 236), '^LL236');
  eq(bodyLength({ settings: { ...none, tracking: 'Y' } }, 236), '');
  eq(bodyLength({ settings: { ...none, tracking: 'M' } }, 236), '');
  eq(bodyLength({ settings: { ...none, tracking: null } }, 236), '');
  eq(bodyLength(null, 236), '');                                     // no preset: ^MNY, the printer finds the gap
  eq(bodyLength({ settings: { ...none, tracking: 'N' } }, 0), '');
  eq(bodyLength({ settings: { ...none, tracking: 'N' } }, 32000), '^LL32000');   // ^LL takes 1 to 32000
  eq(bodyLength({ settings: { ...none, tracking: 'N' } }, 32001), '');
});

test('store writes: the limit grows with the body, 8 s plus 0.1 s per KB, at most 65 s', async () => {
  eq(storeLimitMs(0), 8000);
  eq(storeLimitMs(1024), 8100);
  eq(storeLimitMs(1025), 8200);         // a part KB counts as a whole one
  eq(storeLimitMs(256 * 1024), 33600);  // the largest item, STORE_ITEM_MAX
  eq(storeLimitMs(1024 * 1024), 65000);
  eq(KIT_STORE_MAX_MS, 65000);
  const { kit, timers } = rig(base({ 'PUT /api/store/designs/big': { status: 204 } }));
  await kit.refresh();
  const n = timers.length;
  await kit.store.put('designs', 'big', 'x'.repeat(100 * 1024));   // 102402 bytes of JSON: 101 KB
  assert.deepEqual(timers.slice(n).map((t) => t.ms), [8000 + 101 * 100]);
});

test('store: put, del and list give the kit\'s sentence for a network error or a timeout', async () => {
  const abort = () => { const e = new Error('signal is aborted without reason'); e.name = 'AbortError'; return Promise.reject(e); };
  const { kit } = rig(base({
    'PUT /api/store/designs/net': () => Promise.reject(new TypeError('Failed to fetch')),
    'PUT /api/store/designs/slow': abort,
    'DELETE /api/store/designs/net': () => Promise.reject(new TypeError('Failed to fetch')),
    'GET /api/store/designs': abort,
    'PUT /api/store/designs/full': { status: 507, body: 'Label storage is full.' },
  }));
  await kit.refresh();
  await assert.rejects(kit.store.put('designs', 'net', {}), { message: 'The bridge could not be reached.' });
  await assert.rejects(kit.store.put('designs', 'slow', {}), { message: 'The bridge did not answer in time.' });
  await assert.rejects(kit.store.del('designs', 'net'), { message: 'The bridge could not be reached.' });
  await assert.rejects(kit.store.list('designs'), { message: 'The bridge did not answer in time.' });
  // the bridge's own sentence is kept
  await assert.rejects(kit.store.put('designs', 'full', {}), { message: 'Label storage is full.' });
});
