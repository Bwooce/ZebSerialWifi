import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { settingsZpl, matchStock, makeStockId, printBlock } = require('../firmware/main/pages/kit.js');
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

test('printBlock', () => {
  eq(printBlock(null), '');
  eq(printBlock({ printer: { detected: true, hs_valid: true, hs: {} } }), '');
  assert.notEqual(printBlock({ printer: { detected: false } }), '');
  assert.match(printBlock({ printer: { detected: true, hs_valid: true, hs: { head_up: true } } }), /open/);
  assert.match(printBlock({ printer: { detected: true, hs_valid: true, hs: { paper_out: true } } }), /out of labels/);
  assert.match(printBlock({ printer: { detected: true, hs_valid: true, hs: { pause: true } } }), /paused/);
  eq(printBlock({ printer: { detected: true, hs_valid: false, hs: { head_up: true } } }), '');
});
