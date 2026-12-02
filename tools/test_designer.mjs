// The Designer's pure geometry: hit tests, handles, resizing and the marquee, all in label dots.
// The page is a classic inline script, so the block between /* geometry:begin */ and /* geometry:end */ in
// firmware/main/pages/designer.html is taken out and run on its own. Every expected value below is worked out by
// hand in the comment beside it, from the rules written above Geom.resize() and Geom.marquee().
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const page = readFileSync(new URL('../firmware/main/pages/designer.html', import.meta.url), 'utf8');
const block = page.match(/\/\* geometry:begin \*\/([\s\S]*?)\/\* geometry:end \*\//);
assert.ok(block, 'designer.html has no geometry:begin ... geometry:end block');
const Geom = vm.runInNewContext("'use strict';\n" + block[1] + '\nGeom;', {});
const dblock = page.match(/\/\* designs:begin \*\/([\s\S]*?)\/\* designs:end \*\//);
assert.ok(dblock, 'designer.html has no designs:begin ... designs:end block');
const ctx = vm.createContext({});
const D = vm.runInContext("'use strict';\n" + dblock[1] + `\n({ IMG_SS, DESIGN_ITEM_MAX, NOT_A_DESIGN, dotsPerMm, trueDpmm, dotsToMm, mmToDots, nominalDots, labelDots, designMm,
  designIdOk, makeDesignId, newStock, normaliseDesign, cleanDesign, designFile, parseDesignFile, indexEntry, cleanIndex, indexMismatch,
  mergeIndex, pickFirst, utf8Len, tooLargeSentence, imageBox, imageTarget, cleanPrefs, fitCheck, mmPair, FIT_TOL_MM,
  DESIGN_ELEMENTS_MAX, ELEMENT_DOTS_MAX, NAME_MAX });`, ctx);
const CtxObject = vm.runInContext('Object', ctx);
// objects made in the other context have its prototypes, so compare plain copies
const plain = (v) => JSON.parse(JSON.stringify(v));
const same = (a, b) => assert.deepEqual(plain(a), b);
const box = (id, x, y, w, h, more = {}) => ({ id, type: 'box', x, y, w, h, rot: 0, hidden: false, locked: false, ...more });

test('hit test: the topmost box wins where boxes overlap', () => {
  // A covers 0..100 each way; B covers 50..150 and is later in the array, so drawn above A
  const els = [box('A', 0, 0, 100, 100), box('B', 50, 50, 100, 100)];
  assert.equal(Geom.hitElement(els, { x: 75, y: 75 }).id, 'B');    // in both: B is on top
  assert.equal(Geom.hitElement(els, { x: 25, y: 25 }).id, 'A');    // only in A
  assert.equal(Geom.hitElement(els, { x: 125, y: 125 }).id, 'B');  // only in B
  assert.equal(Geom.hitElement(els, { x: 200, y: 200 }), null);    // in neither
  els[1].hidden = true;
  assert.equal(Geom.hitElement(els, { x: 75, y: 75 }).id, 'A');    // a hidden element cannot be hit
});

test('handles: positions and the sets each element type shows', () => {
  const s = box('S', 100, 100, 40, 20);
  // corners at x 100 and 140, y 100 and 120; side centres at x 120 and y 110
  same(Geom.handlePos(s, 'tl'), { x: 100, y: 100 });
  same(Geom.handlePos(s, 'br'), { x: 140, y: 120 });
  same(Geom.handlePos(s, 't'), { x: 120, y: 100 });
  same(Geom.handlePos(s, 'l'), { x: 100, y: 110 });
  same(Geom.handlesFor(s), ['tl', 'tr', 'br', 'bl', 't', 'r', 'b', 'l']);
  same(Geom.handlesFor({ ...s, type: 'image' }), ['tl', 'tr', 'br', 'bl', 't', 'r', 'b', 'l']);
  same(Geom.handlesFor({ ...s, type: 'text', rot: 0 }), ['l', 'r']);     // reads across: stretches across
  same(Geom.handlesFor({ ...s, type: 'text', rot: 270 }), ['t', 'b']);   // reads up: stretches up and down
  same(Geom.handlesFor({ ...s, type: 'line', w: 80, h: 2 }), ['l', 'r']); // horizontal line: its two ends
  same(Geom.handlesFor({ ...s, type: 'line', w: 2, h: 80 }), ['t', 'b']); // vertical line
  same(Geom.handlesFor({ ...s, locked: true }), []);
  // tolerance 1 dot each side of the handle's centre (a 8 px handle at zoom 4 is 2 dots across)
  assert.equal(Geom.hitHandle(s, Geom.handlesFor(s), { x: 140.5, y: 120.5 }, 1), 'br');
  assert.equal(Geom.hitHandle(s, Geom.handlesFor(s), { x: 120, y: 100.8 }, 1), 't');
  assert.equal(Geom.hitHandle(s, Geom.handlesFor(s), { x: 142, y: 120 }, 1), null);   // 2 dots off
});

test('a point on a handle beats the element body, even one drawn above', () => {
  // S is selected; T is drawn above it and covers S's bottom-right handle at (140, 120)
  const S = box('S', 100, 100, 40, 20), T = box('T', 130, 110, 40, 40);
  const els = [S, T], p = { x: 140, y: 120 };
  const k = Geom.pick(els, S, p, 1);
  assert.equal(k.handle, 'br');
  assert.equal(k.el.id, 'S');
  const none = Geom.pick(els, null, p, 1);               // nothing selected: the body on top wins
  assert.equal(none.handle, null);
  assert.equal(none.el.id, 'T');
  const locked = Geom.pick(els, { ...S, locked: true }, p, 1);   // a locked element has no handles
  assert.equal(locked.handle, null);
  assert.equal(locked.el.id, 'T');
});

test('resize: corner drag on a box keeps its proportions', () => {
  const b = { x: 10, y: 20, w: 200, h: 100 };
  // br by (50, 10): asked 250 x 110, s = (250 + 110) / (200 + 100) = 1.2; long 200 * 1.2 = 240; short 240 * 100 / 200 = 120
  same(Geom.resize(b, 'br', 50, 10, { ratio: true }), { x: 10, y: 20, w: 240, h: 120 });
  // tl by (-50, -10) on a box whose bottom-right is (300, 200): same 240 x 120, so x = 300 - 240, y = 200 - 120
  same(Geom.resize({ x: 100, y: 100, w: 200, h: 100 }, 'tl', -50, -10, { ratio: true }), { x: 60, y: 80, w: 240, h: 120 });
  // 150 x 100, br by (7, 3): s = (157 + 103) / 250 = 1.04; long 156; short 156 * 100 / 150 = 104
  same(Geom.resize({ x: 0, y: 0, w: 150, h: 100 }, 'br', 7, 3, { ratio: true }), { x: 0, y: 0, w: 156, h: 104 });
  // 97 x 61, br by (20, 5): s = (117 + 66) / 158 = 1.15823; long round(112.35) = 112; short round(112 * 61 / 97 = 70.43) = 70
  const r = Geom.resize({ x: 0, y: 0, w: 97, h: 61 }, 'br', 20, 5, { ratio: true });
  same(r, { x: 0, y: 0, w: 112, h: 70 });
  assert.ok(Math.abs(r.h - r.w * 61 / 97) <= 1, 'ratio within one dot');
  // a tall box leads with its height: 60 x 120, bl by (-6, 12): s = (66 + 132) / 180 = 1.1; long 132; short 66
  same(Geom.resize({ x: 100, y: 0, w: 60, h: 120 }, 'bl', -6, 12, { ratio: true }), { x: 94, y: 0, w: 66, h: 132 });
});

test('resize: Shift frees the corner, and side handles move one edge', () => {
  const b = { x: 10, y: 20, w: 200, h: 100 };
  same(Geom.resize(b, 'br', 50, 10, { ratio: false }), { x: 10, y: 20, w: 250, h: 110 });
  // fractions of a dot round: 200 + 50.4 = 250.4 -> 250; 100 + 9.6 = 109.6 -> 110
  same(Geom.resize(b, 'br', 50.4, 9.6, { ratio: false }), { x: 10, y: 20, w: 250, h: 110 });
  // side handles ignore the other axis, and ratio does not apply to them
  same(Geom.resize(b, 'r', 30, 40, { ratio: true }), { x: 10, y: 20, w: 230, h: 100 });
  // left edge by +30: w 170; the right edge stays at 210, so x = 210 - 170 = 40
  same(Geom.resize(b, 'l', 30, 0, {}), { x: 40, y: 20, w: 170, h: 100 });
  same(Geom.resize(b, 't', 0, -15, {}), { x: 10, y: 5, w: 200, h: 115 });
});

test('resize: Alt resizes about the centre and keeps it', () => {
  // 40 x 20 at (100, 100), centre (120, 110). r by +5 about the centre: w 40 + 2 * 5 = 50, x = 100 - 5 = 95
  same(Geom.resize({ x: 100, y: 100, w: 40, h: 20 }, 'r', 5, 0, { centre: true }), { x: 95, y: 100, w: 50, h: 20 });
  // odd sizes 41 x 21 at (100, 100), centre (120.5, 110.5). br by (3, 2.4): w 41 + 2 * 3 = 47 (odd, kept);
  // h 21 + 2 * 2.4 = 25.8, rounded 26, then kept odd: 21 + 2 * round((26 - 21) / 2) = 21 + 2 * 3 = 27.
  // x = 100 + (41 - 47) / 2 = 97, y = 100 + (21 - 27) / 2 = 97
  const r = Geom.resize({ x: 100, y: 100, w: 41, h: 21 }, 'br', 3, 2.4, { centre: true });
  same(r, { x: 97, y: 97, w: 47, h: 27 });
  assert.equal(r.x + r.w / 2, 120.5);
  assert.equal(r.y + r.h / 2, 110.5);
});

test('resize: never below one dot, never flipped', () => {
  const b = { x: 100, y: 100, w: 40, h: 20 };
  // right edge dragged 100 dots left, past the left edge: 1 dot wide, left edge stays at 100
  same(Geom.resize(b, 'r', -100, 0, {}), { x: 100, y: 100, w: 1, h: 20 });
  // left edge dragged past the right edge (140): 1 dot wide, ending at 140
  same(Geom.resize(b, 'l', 100, 0, {}), { x: 139, y: 100, w: 1, h: 20 });
  // proportional corner dragged past the opposite corner: s = 0, both sides 1
  same(Geom.resize(b, 'br', -100, -100, { ratio: true }), { x: 100, y: 100, w: 1, h: 1 });
  // about the centre, an even width cannot reach 1 without moving the centre: it stops at 2, centre 120 kept
  same(Geom.resize(b, 'r', -30, 0, { centre: true }), { x: 119, y: 100, w: 2, h: 20 });
});

test('resize: results are whole dots, at least 1, and the fixed edge does not move', () => {
  const b = { x: 37, y: 11, w: 53, h: 29 };
  const steps = [-80.7, -20.25, -3.5, -0.4, 0, 0.6, 2.5, 17.3, 66.9];
  for (const h of ['tl', 'tr', 'br', 'bl', 't', 'r', 'b', 'l']) {
    const [sx, sy] = Geom.HANDLES[h];
    for (const dx of steps) for (const dy of steps) for (const o of [{}, { ratio: true }, { centre: true }, { ratio: true, centre: true }]) {
      const r = Geom.resize(b, h, dx, dy, o);
      for (const k of ['x', 'y', 'w', 'h']) assert.ok(Number.isInteger(r[k]), `${h} ${dx},${dy} ${JSON.stringify(o)}: ${k} ${r[k]}`);
      assert.ok(r.w >= 1 && r.h >= 1);
      if (o.centre) {
        assert.equal(r.x * 2 + r.w, b.x * 2 + b.w);   // centre kept exactly
        assert.equal(r.y * 2 + r.h, b.y * 2 + b.h);
        continue;
      }
      if (sx < 0) assert.equal(r.x + r.w, b.x + b.w); else assert.equal(r.x, b.x);
      if (sy < 0) assert.equal(r.y + r.h, b.y + b.h); else assert.equal(r.y, b.y);
      if (!sx) assert.equal(r.w, b.w);
      if (!sy) assert.equal(r.h, b.h);
    }
  }
});

test('marquee: selects what it touches and nothing else', () => {
  const els = [box('A', 0, 0, 10, 10), box('B', 20, 0, 10, 10), box('C', 0, 20, 10, 10), box('H', 5, 5, 2, 2, { hidden: true })];
  // from (5, 5) to (21, 7): overlaps A (0..10) and reaches B's left edge at 20; C starts at y 20, below; H is hidden
  same(Geom.marquee(els, Geom.rectFrom({ x: 5, y: 5 }, { x: 21, y: 7 })), ['A', 'B']);
  // dragged the other way, the same rectangle
  same(Geom.marquee(els, Geom.rectFrom({ x: 21, y: 7 }, { x: 5, y: 5 })), ['A', 'B']);
  // from (10, 10) to (15, 15): only A's corner at (10, 10) is touched
  same(Geom.marquee(els, Geom.rectFrom({ x: 10, y: 10 }, { x: 15, y: 15 })), ['A']);
  // from (12, 12) to (18, 18): in the gap between them, nothing
  same(Geom.marquee(els, Geom.rectFrom({ x: 12, y: 12 }, { x: 18, y: 18 })), []);
  // a locked element is selected like any other
  els[0].locked = true;
  same(Geom.marquee(els, Geom.rectFrom({ x: 1, y: 1 }, { x: 2, y: 2 })), ['A']);
});

test('union and rectFrom', () => {
  same(Geom.union([{ x: 10, y: 5, w: 10, h: 10 }, { x: 0, y: 12, w: 5, h: 20 }]), { x: 0, y: 5, w: 20, h: 27 });
  same(Geom.rectFrom({ x: 30, y: 4 }, { x: 10, y: 9 }), { x: 10, y: 4, w: 20, h: 5 });
});


// ---------------- designs: sizes in dots, files, the index, which design opens first ----------------
const oldFile = (stock, more = {}) => JSON.stringify({ version: 1, id: 'd-old1', name: 'Price tag', stock, elements: [
  { id: 'e1', type: 'text', name: 'Price', text: '$1', x: 4, y: 8, w: 100, h: 40, sizePt: 14 }], ...more });

test('a file from the stand-alone page gets its dots by the nominal rule, once', () => {
  // 24 x 27 mm at 203 dpi: 8 dots/mm gives 24 * 8 = 192 and 27 * 8 = 216
  const r = D.parseDesignFile(oldFile({ wMm: 24, lMm: 27, dpi: 203, feed: 'normal' }));
  assert.equal(r.ok, true);
  same(D.labelDots(r.design), { W: 192, H: 216 });
  assert.equal(r.design.stock.dpi, 203);
  // at 300 dpi the rule is 12 dots/mm: 24 * 12 = 288, 27 * 12 = 324 (the old page printed it so)
  same(D.labelDots(D.parseDesignFile(oldFile({ wMm: 24, lMm: 27, dpi: 300 })).design), { W: 288, H: 324 });
  // no dpi field at all: 203
  assert.equal(D.parseDesignFile(oldFile({ wMm: 24, lMm: 27 })).design.stock.dpi, 203);
  // once there are dots they are kept, whatever the millimetres say
  same(D.labelDots(D.parseDesignFile(oldFile({ wMm: 24, lMm: 27, dpi: 203, W: 191, H: 215 })).design), { W: 191, H: 215 });
  // the millimetres are not kept in the design
  assert.equal(D.parseDesignFile(oldFile({ wMm: 24, lMm: 27 })).design.stock.wMm, undefined);
});

test('millimetres come from dots at the true pitch', () => {
  // 216 dots at 203 dpi: 216 * 25.4 / 203 = 27.0266 mm; 24 mm at 203 dpi is 24 * 203 / 25.4 = 191.8 -> 192 dots
  assert.ok(Math.abs(D.dotsToMm(216, 203) - 27.0266) < 0.001);
  assert.equal(D.mmToDots(24, 203), 192);
  // 24 mm at 300 dpi is 24 * 300 / 25.4 = 283.46 -> 283 dots, not the nominal 288
  assert.equal(D.mmToDots(24, 300), 283);
  assert.equal(D.nominalDots(24, 300), 288);
});

test('a new design takes the printer\'s own dots, and the starter rule when there is no reading', () => {
  same(D.newStock({ dpmm: 12, width_dots: 576, length_dots: 300 }), { W: 576, H: 300, dpi: 300, feed: 'normal' });
  same(D.newStock({ dpmm: 8, width_dots: 832, length_dots: 1200 }), { W: 832, H: 1200, dpi: 203, feed: 'normal' });
  // no reading: 50 x 25 mm at 8 dots/mm = 400 x 200
  same(D.newStock(null), { W: 400, H: 200, dpi: 203, feed: 'normal' });
  // dpmm 12 with no dots: 300 dpi, 50 x 25 mm at 12 dots/mm = 600 x 300
  same(D.newStock({ dpmm: 12, width_dots: 0, length_dots: 0 }), { W: 600, H: 300, dpi: 300, feed: 'normal' });
  // an unsupported resolution is not read as a size: the starter rule at 203 dpi
  same(D.newStock({ dpmm: 24, width_dots: 1000, length_dots: 500 }), { W: 400, H: 200, dpi: 203, feed: 'normal' });
});

test('file validation refuses what is not a design and says so', () => {
  const no = text => { const r = D.parseDesignFile(text); assert.equal(r.ok, false); assert.ok(r.why.startsWith('Not a label design file'), r.why); return r; };
  no('{"name":"x","stock":{"wMm":24,"lMm":27}}');                          // no elements
  no('{"stock":{"wMm":24,"lMm":27},"elements":{}}');                       // elements is not an array
  no(oldFile({ wMm: 24, lMm: 27 }).slice(0, 60));                          // truncated
  no('[]'); no('null'); no('42'); no('');
  no(oldFile({ wMm: 24, lMm: 27 }, { format: 'something-else' }));
  no(oldFile({ wMm: 24, lMm: 27 }, { fileVersion: 2 }));
  no(JSON.stringify({ stock: { wMm: 24, lMm: 27 }, elements: [{ type: 'script', x: 0 }] }));                  // unknown type
  no(JSON.stringify({ stock: { wMm: 24, lMm: 27 }, elements: [{ type: 'box', x: '12', y: 0, w: 5, h: 5 }] })); // a number as text
  no(JSON.stringify({ stock: { wMm: 24, lMm: 27 }, elements: [{ type: 'box', x: 0, y: 0, w: 1e9, h: 5 }] }));  // absurd size
  no(JSON.stringify({ stock: { wMm: 24, lMm: 27 }, elements: [{ type: 'text', x: 0, y: 0, w: 5, h: 5, text: 7 }] }));
  no(JSON.stringify({ stock: { wMm: 24, lMm: 27 }, elements: [{ type: 'image', x: 0, y: 0, w: 5, h: 5, src: 'https://example.com/a.png' }] }));
  no(JSON.stringify({ stock: { wMm: 24, lMm: 27 }, elements: [{ type: 'image', x: 0, y: 0, w: 5, h: 5, src: 'javascript:alert(1)' }] }));
  no(JSON.stringify({ stock: { wMm: 'wide', lMm: 27 }, elements: [] }));
  no(JSON.stringify({ stock: { wMm: 24, lMm: 27 }, elements: new Array(501).fill({ type: 'box', x: 0, y: 0, w: 1, h: 1 }) }));
  const ok = D.parseDesignFile(JSON.stringify({ stock: { wMm: 24, lMm: 27 }, elements: [{ type: 'image', x: 0, y: 0, w: 5, h: 5, src: 'data:image/png;base64,AAAA' }] }));
  assert.equal(ok.ok, true);
});

test('a design file keeps its text as data and gets a new id', () => {
  const r = D.parseDesignFile(oldFile({ wMm: 24, lMm: 27 }).replace('"$1"', '"<img src=x onerror=alert(1)>"').replace('"e1"', '"a b<"'));
  assert.equal(r.ok, true);
  assert.equal(r.design.elements[0].text, '<img src=x onerror=alert(1)>');      // not changed here: the page escapes it where it shows it
  assert.notEqual(r.design.id, 'd-old1');
  assert.ok(D.designIdOk(r.design.id));
  assert.match(r.design.elements[0].id, /^[A-Za-z0-9_-]{1,40}$/);                 // an element id that was not safe is replaced
});

test('download then open gives the same design', () => {
  const d = D.normaliseDesign({ id: 'd-abc', name: 'Tag', stock: { W: 192, H: 216, dpi: 203, feed: 'rot180' }, elements: [
    { id: 'e1', type: 'text', text: 'Hi', x: 1, y: 2, w: 30, h: 12 }, { id: 'e2', type: 'box', x: 5, y: 5, w: 20, h: 20, fill: true },
    { id: 'e3', type: 'image', src: 'data:image/png;base64,AAAA', natW: 4, natH: 4, x: 0, y: 0, w: 8, h: 8 }] });
  const file = JSON.stringify(D.designFile(d), null, 2);
  const r = D.parseDesignFile(file);
  assert.equal(r.ok, true);
  const a = plain(d), b = plain(r.design);
  delete a.id; delete b.id;
  assert.deepEqual(b, a);
  assert.equal(JSON.parse(file).format, 'zebserial-label-design');
  assert.equal(JSON.parse(file).fileVersion, 1);
});

test('element ids are made unique and safe', () => {
  let n = 0;
  const d = D.normaliseDesign({ stock: { W: 100, H: 100 }, elements: [{ id: 'a', type: 'box' }, { id: 'a', type: 'box' }, { id: 'x y', type: 'box' }] }, { uid: () => 'u' + (++n) });
  same(d.elements.map(e => e.id), ['a', 'u1', 'u2']);
});

test('design ids fit the store and avoid the index item', () => {
  let c = 0;
  const rnd = () => (c++ % 36) / 36 + 0.001;     // draws 0, 1, 2 ... -> letters a, b, c ...
  assert.equal(D.makeDesignId([], rnd), 'd-abcdefgh');
  assert.equal(D.makeDesignId(['d-abcdefgh'], rnd), 'd-ijklmnop');
  assert.equal(D.designIdOk('index'), false);
  assert.equal(D.designIdOk('d-1_X'), true);
  assert.equal(D.designIdOk('a b'), false);
  assert.equal(D.designIdOk(''), false);
  assert.equal(D.designIdOk('x'.repeat(33)), false);
  assert.equal(D.designIdOk('x'.repeat(32)), true);
  assert.ok(D.designIdOk(D.makeDesignId()));
});

test('the index: cleaning, comparing with the listing, rebuilding', () => {
  const e = (id, more = {}) => ({ id, name: id, dpi: 203, W: 100, H: 100, lastUsed: 1, ...more });
  assert.equal(D.cleanIndex({}), null);
  assert.equal(D.cleanIndex(null), null);
  // bad dpi, the reserved id, a repeated id, no dots and a bad name are handled entry by entry
  const c = D.cleanIndex([e('a'), e('b', { dpi: 150 }), e('index'), e('a'), e('c', { W: 0 }), e('d', { name: 5, lastUsed: -3 })]);
  same(c.map(x => x.id), ['a', 'd']);
  assert.equal(c[1].name, 'Untitled'); assert.equal(c[1].lastUsed, 0);
  // index a, b; the bridge lists b, c
  const m = D.indexMismatch(['b', 'c'], [e('a'), e('b')]);
  same(m, { same: false, missing: ['c'], gone: ['a'] });
  assert.equal(D.indexMismatch(['b', 'a'], [e('a'), e('b')]).same, true);
  // rebuilt: a is dropped, b stays, c is added from its body; d is missing but unreadable and so left out
  const found = new Map([['c', e('c', { lastUsed: 0 })]]);
  same(D.mergeIndex([e('a'), e('b')], ['b', 'c', 'd'], found).map(x => x.id), ['b', 'c']);
  // the entry of a design
  same(D.indexEntry({ id: 'x', name: 'N', stock: { W: 10, H: 20, dpi: 300 } }, 7), { id: 'x', name: 'N', dpi: 300, W: 10, H: 20, lastUsed: 7 });
});

test('which design opens first', () => {
  const e = (id, dpi, H, lastUsed) => ({ id, name: id, dpi, W: 100, H, lastUsed });
  // A: 216 dots at 203 dpi = 27.03 mm; B: 300 dots at 300 dpi = 25.4 mm; C: 200 dots at 203 dpi = 25.02 mm
  const idx = [e('A', 203, 216, 5), e('B', 300, 300, 9), e('C', 203, 200, 7)];
  assert.equal(D.pickFirst(idx, 26), 'B');          // all within 2 mm: the most recently used
  assert.equal(D.pickFirst(idx, 28.9), 'A');        // only A is within 2 mm (1.87)
  assert.equal(D.pickFirst(idx, 29.5), null);       // A is 2.47 away, B 4.1, C 4.48: the starter
  assert.equal(D.pickFirst(idx, 40), null);
  assert.equal(D.pickFirst(idx, null), 'B');        // no reading: the most recently used
  assert.equal(D.pickFirst([], 26), null);
  assert.equal(D.pickFirst([], null), null);
});

test('the size an image is stored at', () => {
  assert.equal(D.IMG_SS, 8);
  // 4000 x 1000 px in a box 150 x 38 dots: at most 1200 x 304; the long side limits, scale 0.3 -> 1200 x 300
  same(D.imageTarget(4000, 1000, 150, 38, 8), { w: 1200, h: 300, changed: true });
  // already smaller than box x 8: kept as it is
  same(D.imageTarget(100, 50, 150, 38, 8), { w: 100, h: 50, changed: false });
  // a box that grew does not enlarge it
  same(D.imageTarget(100, 50, 400, 200, 8), { w: 100, h: 50, changed: false });
  // the tall side limits: 500 x 4000 in 60 x 100 dots -> max 480 x 800, scale min(0.96, 0.2) = 0.2 -> 100 x 800
  same(D.imageTarget(500, 4000, 60, 100, 8), { w: 100, h: 800, changed: true });
  // turned 90 degrees the box's height is along the image
  same(D.imageBox({ rot: 90, w: 38, h: 150 }), { L: 150, A: 38 });
  same(D.imageBox({ rot: 0, w: 38, h: 150 }), { L: 38, A: 150 });
});

test('stored size and the too-large sentence', () => {
  assert.equal(D.utf8Len('aé€😀'), 1 + 2 + 3 + 4);
  assert.equal(D.DESIGN_ITEM_MAX, 262144);
  assert.equal(D.tooLargeSentence(300 * 1024), 'This design is too large to store (300 KB; the limit is 256 KB). Use smaller images or fewer of them.');
});

test('stored page settings are taken field by field', () => {
  same(D.cleanPrefs(null), { grid: true, snap: true, oneBit: true, ox: 0, oy: 0, fit: { area: 'whole', margin: 1, trim: true, rotate: true } });
  same(D.cleanPrefs({ grid: 'yes', snap: 1, oneBit: null, ox: 3.5, oy: 9999, fit: { area: 'diagonal', margin: 99, trim: 'no' } }),
    { grid: true, snap: true, oneBit: true, ox: 0, oy: 0, fit: { area: 'whole', margin: 1, trim: true, rotate: true } });
  same(D.cleanPrefs({ grid: false, ox: -7, oy: 12, fit: { area: 'left', margin: 2.5, trim: false } }),
    { grid: false, snap: true, oneBit: true, ox: -7, oy: 12, fit: { area: 'left', margin: 2.5, trim: false, rotate: true } });
  same(D.cleanPrefs([]), plain(D.cleanPrefs(null)));
});


// ---------------- fit before printing, judged in millimetres ----------------
// a printer reading as the page builds it: label size in dots over the true pitch
const reading = (dpi, wDots, lDots) => { const p = dpi / 25.4; return { dpmm: dpi === 300 ? 12 : 8, dpi, wMm: wDots / p, lMm: lDots / p }; };
const design = (dpi, W, H) => ({ stock: { W, H, dpi } });

test('fit: 60 x 40 mm at 300 dpi passes on a 60 x 40 mm label read as 709 x 472', () => {
  // design 720 x 480 dots is 720 / 12 = 60 by 480 / 12 = 40 mm; the label is 709 / 11.811 = 60.03 by 472 / 11.811 = 39.96 mm
  const r = D.fitCheck(design(300, 720, 480), reading(300, 709, 472), null);
  assert.equal(r.ok, true); assert.equal(r.checked, true);
  // a design sized from that reading (709 x 472 dots) is 709 / 12 = 59.08 by 39.33 nominal mm: smaller, so it passes
  assert.equal(D.fitCheck(design(300, 709, 472), reading(300, 709, 472), null).ok, true);
});

test('fit: the old file 192 x 216 at 203 dpi passes on its label at 203 dpi', () => {
  // 192 / 8 = 24 and 216 / 8 = 27 nominal mm; a 24 x 27 mm label read as 191 x 215 dots is 23.9 x 26.9 mm: 0.1 over, inside 1.0
  assert.equal(D.fitCheck(design(203, 192, 216), reading(203, 191, 215), null).ok, true);
});

test('fit: 60 mm long on a 27 mm label is refused and the sentence names both', () => {
  // 480 / 8 = 60 mm; the label is 216 / 7.992 = 27.03 mm
  const r = D.fitCheck(design(203, 200, 480), reading(203, 400, 216), null);
  assert.equal(r.ok, false);
  assert.equal(r.why.length, 1);
  assert.equal(r.why[0], 'The design is 60.0 mm long but the label in the printer is 27.0 mm long.');
});

test('fit: 1.0 mm over passes, 1.1 mm over is refused', () => {
  // label 240 x 240 dots at 300 dpi read with a pitch of exactly 12 (20 mm): 252 / 12 = 21.0 is 1.0 over, 253 / 12 = 21.08 is over by more
  const lab = { dpmm: 12, dpi: 300, wMm: 20, lMm: 20 };
  assert.equal(D.fitCheck(design(300, 252, 240), lab, null).ok, true);
  assert.equal(D.fitCheck(design(300, 240, 252), lab, null).ok, true);
  const over = D.fitCheck(design(300, 253, 240), lab, null);
  assert.equal(over.ok, false);
  assert.equal(over.why[0], 'The design is 21.1 mm wide but the label in the printer prints 20.0 mm.');
  assert.equal(D.FIT_TOL_MM, 1.0);
});

test('fit: a refusal never shows two equal numbers', () => {
  same(D.mmPair(21.04, 21.0), ['21.04', '21.00']);   // one decimal would both read 21.0
  same(D.mmPair(60, 27), ['60.0', '27.0']);
  same(D.mmPair(5, 5), ['5.0', '5.0']);              // truly equal stays as it is
});

test('fit: the loaded stock\'s printable size counts, and is named', () => {
  const lab = reading(203, 400, 480);                           // a 50 x 60 mm label
  // a 40 mm long design fits the label but not a 27 mm printable stock
  const r = D.fitCheck(design(203, 200, 320), lab, { wMm: 50, lMm: 27 });
  assert.equal(r.ok, false);
  assert.equal(r.why[0], 'The design is 40.0 mm long but the loaded stock is 27.0 mm long.');
  // with no preset the reading alone decides
  assert.equal(D.fitCheck(design(203, 200, 320), lab, null).ok, true);
  // a stock without a printable size is ignored
  assert.equal(D.fitCheck(design(203, 200, 320), lab, { name: 'x' }).ok, true);
});

test('fit: resolution first, then no reading', () => {
  assert.match(D.fitCheck(design(203, 100, 100), reading(300, 576, 300), null).why[0], /^This design is 203 dpi and the printer is 300 dpi\.$/);
  assert.match(D.fitCheck(design(203, 100, 100), { dpmm: 24, dpi: null, wMm: 0, lMm: 0 }, null).why[0], /not supported/);
  const none = D.fitCheck(design(203, 100, 100), null, null);
  assert.equal(none.ok, true); assert.equal(none.checked, false);
});


// ---------------- the sanitiser: files, the store and the index are rebuilt from known keys ----------------
const okBox = (more = {}) => ({ type: 'box', x: 0, y: 0, w: 5, h: 5, ...more });
const fileOf = (elements, more = {}) => JSON.stringify({ stock: { W: 192, H: 216, dpi: 203 }, elements, ...more });
const refused = (text, why) => { const r = D.parseDesignFile(text); assert.equal(r.ok, false, text.slice(0, 120)); if (why) assert.match(r.why, why); return r; };

test('sanitiser: a string in a true/false field is refused, and its text appears nowhere', () => {
  // the review's payload: "locked" holding markup that would close an attribute and add an element
  const payload = '"><img src=x onerror=alert(1)>';
  const text = fileOf([{ id: 'e1', type: 'text', text: 'Hi', x: 1, y: 1, w: 50, h: 20, locked: payload }]);
  const r = refused(text, /element 1 has a bad locked/);
  assert.ok(!r.why.includes('<img') && !r.why.includes('onerror'), r.why);
  // the same body read back from the store goes through the same rules
  assert.throws(() => D.normaliseDesign(JSON.parse(text)), /bad locked/);
  // every true/false field of every type
  for (const [type, k] of [['text', 'hidden'], ['text', 'locked'], ['text', 'isVar'], ['text', 'shrink'], ['image', 'invert'],
                           ['image', 'keepAspect'], ['box', 'fill']]) {
    refused(fileOf([{ type, x: 0, y: 0, w: 5, h: 5, [k]: 'true' }]), new RegExp('bad ' + k));
    refused(fileOf([{ type, x: 0, y: 0, w: 5, h: 5, [k]: 1 }]), new RegExp('bad ' + k));
  }
  // real booleans are kept as they are
  const d = D.normaliseDesign(JSON.parse(fileOf([okBox({ locked: true, hidden: false, fill: true })])));
  assert.equal(d.elements[0].locked, true); assert.equal(d.elements[0].hidden, false); assert.equal(d.elements[0].fill, true);
});

test('sanitiser: __proto__ in a file changes no prototype and adds nothing', () => {
  const text = '{"__proto__": {"polluted": 1}, "stock": {"W": 192, "H": 216, "dpi": 203, "__proto__": {"W": 9}},' +
    ' "elements": [{"type": "box", "x": 1, "y": 2, "w": 30, "h": 40, "__proto__": {"fx": "<b>x</b>", "stroke": "<i>", "polluted": 1}},' +
    ' {"type": "text", "constructor": {"prototype": {"polluted": 1}}, "prototype": 5, "x": 0, "y": 0, "w": 5, "h": 5}]}';
  const r = D.parseDesignFile(text);
  assert.equal(r.ok, true, r.why);
  const [box, txt] = r.design.elements;
  // each object is a plain object of the page's own, holding only known keys
  for (const o of [r.design, r.design.stock, box, txt]) {
    assert.equal(CtxObject.getPrototypeOf(o), CtxObject.prototype);
    assert.equal(o.polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(o, '__proto__'), false);
  }
  assert.equal(Object.prototype.hasOwnProperty.call(txt, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(txt, 'prototype'), false);
  // the element's fx and stroke are its own defaults, not the values under __proto__
  assert.equal(box.fx, 0); assert.equal(box.stroke, 2);
  assert.equal(r.design.stock.W, 192);
  // no prototype anywhere was changed
  assert.equal(vm.runInContext('({}).polluted', ctx), undefined);
  assert.equal(({}).polluted, undefined);
  // the index and the stored settings are rebuilt the same way
  const idx = D.cleanIndex(JSON.parse('[{"id": "d-a", "name": "A", "dpi": 203, "W": 10, "H": 10, "lastUsed": 1, "__proto__": {"polluted": 1}, "x": 1}]'));
  same(idx, [{ id: 'd-a', name: 'A', dpi: 203, W: 10, H: 10, lastUsed: 1 }]);
  assert.equal(idx[0].polluted, undefined);
  const prefs = D.cleanPrefs(JSON.parse('{"__proto__": {"grid": false}, "fit": {"__proto__": {"trim": false}}}'));
  assert.equal(prefs.grid, true); assert.equal(prefs.fit.trim, true);
});

test('sanitiser: unknown keys are gone, at every level', () => {
  const r = D.parseDesignFile(JSON.stringify({ format: 'zebserial-label-design', fileVersion: 1, name: 'N', extra: 1, script: '<b>',
    stock: { W: 192, H: 216, dpi: 203, colour: 'red' }, elements: [okBox({ onclick: 'alert(1)', style: 'x', fx: 0.5 })] }));
  assert.equal(r.ok, true);
  same(Object.keys(r.design).sort(), ['elements', 'id', 'name', 'stock', 'version']);
  same(Object.keys(r.design.stock).sort(), ['H', 'W', 'dpi', 'feed', 'presetId']);
  same(Object.keys(r.design.elements[0]).sort(), ['fill', 'fx', 'fy', 'h', 'hidden', 'id', 'locked', 'name', 'rot', 'stroke', 'type', 'w', 'x', 'y']);
  // a known key the drawing reads keeps a good value: fx 0.5 dot
  assert.equal(r.design.elements[0].fx, 0.5);
  assert.ok(!JSON.stringify(r.design).includes('onclick') && !JSON.stringify(r.design).includes('colour'));
});

test('sanitiser: fx and other drawn numbers must be numbers within their limits', () => {
  refused(fileOf([okBox({ fx: '<b>x</b>' })]), /bad fx/);
  refused(fileOf([okBox({ fy: 2 })]), /bad fy/);                      // a sub-dot shift is at most 1 dot
  refused(fileOf([okBox({ stroke: '<i>' })]), /bad stroke/);
  refused(fileOf([{ type: 'text', x: 0, y: 0, w: 5, h: 5, sizePt: 0 }]), /bad sizePt/);
  refused(fileOf([{ type: 'text', x: 0, y: 0, w: 5, h: 5, font: 'x"; color: red' }]), /bad font/);
  refused(fileOf([{ type: 'text', x: 0, y: 0, w: 5, h: 5, format: '<b>' }]), /bad format/);
  refused(fileOf([{ type: 'text', x: 0, y: 0, w: 5, h: 5, align: 'centre' }]), /bad align/);
  refused(fileOf([okBox({ rot: 45 })]), /bad rot/);
  refused(fileOf([okBox({ rot: '90' })]), /bad rot/);
  refused(fileOf([okBox()], { stock: { W: 192, H: 216, dpi: 203, feed: 'sideways' } }), /bad feed/);
  refused(fileOf([okBox()], { stock: { W: 192, H: 216, dpi: 600 } }), /not 203 or 300/);
});

test('sanitiser: image sources other than inline rasters are refused', () => {
  for (const src of ['javascript:alert(1)', 'http://example.com/a.png', 'https://example.com/a.png', 'data:text/html;base64,PHNjcmlwdD4=',
                     'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,AA"><script>', 'data:image/png,raw', 7]) {
    refused(fileOf([{ type: 'image', x: 0, y: 0, w: 5, h: 5, src }]), /not an inline PNG, JPEG, GIF or WebP image/);
  }
  for (const src of ['data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,/9j/4A==', 'data:image/gif;base64,R0lG', 'data:image/webp;base64,UklG', ''])
    assert.equal(D.parseDesignFile(fileOf([{ type: 'image', x: 0, y: 0, w: 5, h: 5, src }])).ok, true, src);
});

test('sanitiser: NaN, Infinity and absurd sizes are refused', () => {
  // NaN and Infinity cannot be written in JSON, so they are given as objects, as a stored body could hold them after a bad edit
  const obj = (el, stock = { W: 192, H: 216, dpi: 203 }) => ({ stock, elements: [el] });
  for (const v of [NaN, Infinity, -Infinity, 1e9]) {
    for (const k of ['x', 'y', 'w', 'h']) assert.throws(() => D.normaliseDesign(obj(okBox({ [k]: v }))), new RegExp('bad ' + k), k + ' ' + v);
    assert.throws(() => D.normaliseDesign(obj(okBox(), { W: v, H: 216, dpi: 203 })), /bad label size/, 'W ' + v);
  }
  refused(fileOf([okBox({ w: 1e9 })]), /bad w/);
  refused(JSON.stringify({ stock: { W: 1e9, H: 216 }, elements: [] }), /bad label size/);
  refused(JSON.stringify({ stock: { wMm: 1e9, lMm: 27 }, elements: [] }), /bad label size/);
  // the largest values allowed pass: ELEMENT_DOTS_MAX on an element, 12000 dots on a label side
  assert.equal(D.ELEMENT_DOTS_MAX, 24000);
  assert.equal(D.parseDesignFile(fileOf([okBox({ x: -24000, w: 24000 })], { stock: { W: 12000, H: 12000 } })).ok, true);
});

test('sanitiser: too many elements are refused, the limit is DESIGN_ELEMENTS_MAX (500)', () => {
  assert.equal(D.DESIGN_ELEMENTS_MAX, 500);
  const many = n => JSON.stringify({ stock: { W: 100, H: 100 }, elements: new Array(n).fill(okBox()) });
  refused(many(100000), /too many elements/);
  refused(many(501), /too many elements/);
  assert.equal(D.parseDesignFile(many(500)).ok, true);
});

test('sanitiser: ids and names are checked and cut', () => {
  const r = D.parseDesignFile(JSON.stringify({ id: '__proto__', name: 'n'.repeat(300), stock: { W: 100, H: 100, presetId: { a: 1 } },
    elements: [okBox({ id: '__proto__', name: 'm'.repeat(300) }), okBox({ id: 'constructor' })] }));
  assert.equal(r.ok, true);
  assert.ok(D.designIdOk(r.design.id) && r.design.id !== '__proto__');
  assert.equal(r.design.name.length, D.NAME_MAX);
  assert.equal(r.design.stock.presetId, null);                          // an object is not an id
  assert.notEqual(r.design.elements[0].id, '__proto__'); assert.notEqual(r.design.elements[1].id, 'constructor');
  assert.equal(r.design.elements[0].name.length, D.NAME_MAX);
  for (const [pid, want] of [['s-starter', 's-starter'], [42, null], ['a b', null], ['__proto__', null], [null, null]])
    assert.equal(D.normaliseDesign({ stock: { W: 100, H: 100, presetId: pid }, elements: [] }).stock.presetId, want, String(pid));
  refused(JSON.stringify({ name: { x: 1 }, stock: { W: 100, H: 100 }, elements: [] }), /bad name/);
  // a variable name is made as the page makes one: capitals, digits and underscores
  assert.equal(D.normaliseDesign({ stock: { W: 100, H: 100 }, elements: [{ type: 'text', isVar: true, varName: 'a"b<' }] }).elements[0].varName, 'A_B');
  assert.equal(D.designIdOk('__proto__'), false); assert.equal(D.designIdOk('constructor'), false);
});
