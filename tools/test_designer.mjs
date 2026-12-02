// The Designer's pure geometry: hit tests, handles, resizing and the marquee, all in label dots.
// The page is a classic inline script, so the block between /* geometry:begin */ and /* geometry:end */ in
// firmware/main/pages/designer.html is taken out and run on its own. Every expected value below is worked out by
// hand in the comment beside it, from the rules written above Geom.resize() and Geom.marquee().
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const { settingsPlan, bodyTracking, bodyLength, gfa } = createRequire(import.meta.url)('../firmware/main/pages/kit.js');

const page = readFileSync(new URL('../firmware/main/pages/designer.html', import.meta.url), 'utf8');
const block = page.match(/\/\* geometry:begin \*\/([\s\S]*?)\/\* geometry:end \*\//);
assert.ok(block, 'designer.html has no geometry:begin ... geometry:end block');
const Geom = vm.runInNewContext("'use strict';\n" + block[1] + '\nGeom;', {});
const dblock = page.match(/\/\* designs:begin \*\/([\s\S]*?)\/\* designs:end \*\//);
assert.ok(dblock, 'designer.html has no designs:begin ... designs:end block');
const ctx = vm.createContext({ Kit: { gfa } });   // the page's labelBody() calls the kit's compressor
const D = vm.runInContext("'use strict';\n" + dblock[1] + `\n({ IMG_SS, DESIGN_ITEM_MAX, NOT_A_DESIGN, nominalDpmm, trueDpmm, dotsToMm, mmToDots, nominalDots, labelDots, designMm,
  designIdOk, makeDesignId, newStock, normaliseDesign, cleanDesign, designFile, parseDesignFile, indexEntry, cleanIndex, indexMismatch,
  applyIndexChanges, rebuildIndex, editConflict, saveWanted, pickFirst, cleanRowList, cleanRows, rowsItem, mergeRows, planIndexWrite,
  listedIds, autoVarName, labelLimitSentence, presetCheck, settingsLine, speedMax, presetFormOf, pruneBad, touchEntry, presetMatches, mmForDots, elementsOutside,
  presetSizeNotice, labelBody, offerPreset, overrideAtDpi, mmText, ROWS_MAX, ROWS_DESIGNS_MAX, ROWS_ITEM_MAX, ROW_VALUE_MAX, ROW_QTY_MAX, DESIGN_DOTS_MAX,
  utf8Len, tooLargeSentence, imageBox, imageTarget, cleanPrefs, fitCheck, mmPair, FIT_TOL_MM,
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

test('millimetres come from dots at the bridge\'s true pitch', () => {
  // the bridge's zpl_true_dpmm(): a 203 dpi head is exactly 8 dots/mm; 300 dpi is 300 / 25.4 = 11.811 dots/mm
  assert.equal(D.trueDpmm(203), 8);
  assert.equal(D.trueDpmm(300), 300 / 25.4);
  // 192 x 216 dots at 203 dpi is exactly 192 / 8 = 24.0 by 216 / 8 = 27.0 mm
  assert.equal(D.dotsToMm(192, 203), 24); assert.equal(D.dotsToMm(216, 203), 27);
  // 709 x 472 dots at 300 dpi: 709 / 11.811 = 60.03 mm, 472 / 11.811 = 39.96 mm
  assert.equal(D.dotsToMm(709, 300).toFixed(2), '60.03'); assert.equal(D.dotsToMm(472, 300).toFixed(2), '39.96');
  // a typed 100 mm: 100 * 8 = 800 dots at 203 dpi; 100 * 11.811 = 1181.1 -> 1181 at 300 dpi
  assert.equal(D.mmToDots(100, 203), 800); assert.equal(D.mmToDots(100, 300), 1181);
  // 24 mm at 300 dpi is 24 * 11.811 = 283.46 -> 283 dots; only a file without dots uses the nominal 12, giving 288
  assert.equal(D.mmToDots(24, 300), 283);
  assert.equal(D.nominalDots(24, 300), 288); assert.equal(D.nominalDpmm(300), 12); assert.equal(D.nominalDpmm(203), 8);
});

test('an old 300 dpi file sized by the nominal rule is shown and checked as it would print', () => {
  // nominal 60 mm at 300 dpi = 60 * 12 = 720 dots; 720 / 11.811 = 60.96 mm, within 1.0 mm of a 60 mm label: it passes
  const d60 = D.parseDesignFile(JSON.stringify({ stock: { wMm: 60, lMm: 40, dpi: 300 }, elements: [] })).design;
  assert.equal(d60.stock.W, 720);
  assert.equal(D.dotsToMm(720, 300).toFixed(2), '60.96');
  assert.equal(D.fitCheck(d60, reading(300, 709, 472), null).ok, true);
  // nominal 100 mm = 1200 dots = 101.6 mm: 1.6 mm over a 100 mm label (1181 dots), so it is refused
  const d100 = D.parseDesignFile(JSON.stringify({ stock: { wMm: 100, lMm: 40, dpi: 300 }, elements: [] })).design;
  assert.equal(d100.stock.W, 1200);
  const r = D.fitCheck(d100, reading(300, 1181, 472), null);
  assert.equal(r.ok, false);
  assert.equal(r.why[0], 'The design is 101.6 mm wide but the label in the printer prints 100.0 mm.');
});

test('a new design takes the printer\'s own dots, and the starter rule when there is no reading', () => {
  same(D.newStock({ dpmm: 12, width_dots: 576, length_dots: 300 }), { W: 576, H: 300, dpi: 300, feed: 'normal' });
  same(D.newStock({ dpmm: 8, width_dots: 832, length_dots: 1200 }), { W: 832, H: 1200, dpi: 203, feed: 'normal' });
  // no reading: 50 x 25 mm at 8 dots/mm = 400 x 200
  same(D.newStock(null), { W: 400, H: 200, dpi: 203, feed: 'normal' });
  // dpmm 12 with no dots: 300 dpi, 50 x 25 mm at the true 11.811 dots/mm = 590.55 -> 591 by 295.28 -> 295
  same(D.newStock({ dpmm: 12, width_dots: 0, length_dots: 0 }), { W: 591, H: 295, dpi: 300, feed: 'normal' });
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
  const c = D.cleanIndex([e('a'), e('b', { dpi: 150 }), e('index'), e('a'), e('c', { W: 0 }), e('d', { name: 5, lastUsed: -3, presetId: { x: 1 } })]);
  same(c.map(x => x.id), ['a', 'd']);
  assert.equal(c[1].name, 'Untitled'); assert.equal(c[1].lastUsed, 0); assert.equal(c[1].presetId, null);
  // index a, b; the bridge lists b, c
  const m = D.indexMismatch(['b', 'c'], [e('a'), e('b')]);
  same(m, { same: false, missing: ['c'], gone: ['a'] });
  assert.equal(D.indexMismatch(['b', 'a'], [e('a'), e('b')]).same, true);
  // the entry of a design, with the stock preset it was drawn for
  same(D.indexEntry({ id: 'x', name: 'N', stock: { W: 10, H: 20, dpi: 300, presetId: 'tag' } }, 7, 6), { id: 'x', name: 'N', dpi: 300, W: 10, H: 20, presetId: 'tag', lastUsed: 7, saved: 6 });
  same(D.indexEntry({ id: 'x', name: 'N', stock: { W: 10, H: 20, dpi: 300 } }, 7).presetId, null);
  // saved is the time the body was last written; an entry made without one has 0
  assert.equal(D.indexEntry({ id: 'x', name: 'N', stock: { W: 10, H: 20, dpi: 300 } }, 7).saved, 0);
  // a stored entry: saved kept when it is a number of 0 or more, else 0 (an old index has none)
  same(D.cleanIndex([e('a', { saved: 4 }), e('b', { saved: -1 }), e('c', { saved: '9' }), e('d')]).map(x => x.saved), [4, 0, 0, 0]);
});

test('which design opens first', () => {
  const e = (id, dpi, H, lastUsed, presetId = null) => ({ id, name: id, dpi, W: 100, H, presetId, lastUsed });
  // the owner's price tag: 216 dots at 203 dpi = 216 / 8 = 27.0 mm printable, on a tag 60.6 mm gap to gap.
  // The printer reports 60.6 mm, which no design's length is near; the loaded stock's printable 27 mm finds it.
  const P = e('P', 203, 216, 5), X = e('X', 203, 480, 9);                // X: 480 / 8 = 60.0 mm, used more recently
  const tag = { id: 'tag', name: 'Price tag', wMm: 24, lMm: 27, pitchMm: 60.6 };
  assert.equal(D.pickFirst([P], tag, 60.6), 'P');                       // branch 2: within 2 mm of the stock's 27 mm
  assert.equal(D.pickFirst([P], null, 60.6), null);                     // without the stock: 60.6 is 33.6 mm from 27, the starter
  // branch 1: a design drawn for the loaded stock wins over a more recent one of a nearer length
  const Q = e('Q', 203, 400, 1, 'tag');                                 // 400 / 8 = 50 mm, nowhere near, but drawn for 'tag'
  assert.equal(D.pickFirst([P, X, Q], tag, 60.6), 'Q');
  // branch 2 before branch 3: P (27 mm, the stock) is chosen over X (60.0 mm, the reported length), though X is newer
  assert.equal(D.pickFirst([P, X], tag, 60.6), 'P');
  // branch 3: no stock loaded, so the reported length decides: X at 60.0 mm is 0.6 mm from 60.6
  assert.equal(D.pickFirst([P, X], null, 60.6), 'X');
  // a stock whose printable length is not a number is passed over to branch 3
  assert.equal(D.pickFirst([P, X], { id: 'other', lMm: '27' }, 60.6), 'X');
  // within 2 mm, by most recent use: A 216 / 8 = 27.0 mm; B 300 / 11.811 = 25.40 mm; C 200 / 8 = 25.0 mm
  const idx = [e('A', 203, 216, 5), e('B', 300, 300, 9), e('C', 203, 200, 7)];
  assert.equal(D.pickFirst(idx, null, 26), 'B');                        // all within 2 mm: the most recently used
  assert.equal(D.pickFirst(idx, null, 28.9), 'A');                      // only A: 28.9 - 27.0 = 1.9
  assert.equal(D.pickFirst(idx, null, 29.1), null);                     // A is 2.1 away: with a reading, the starter
  // branch 4: no reading, the most recently used; nothing stored, the starter
  assert.equal(D.pickFirst(idx, null, null), 'B');
  assert.equal(D.pickFirst([], null, null), null);
  assert.equal(D.pickFirst([], tag, 60.6), null);
  // equal lastUsed: the index's own order
  assert.equal(D.pickFirst([e('M', 203, 216, 4), e('N', 203, 216, 4)], null, null), 'M');
});

test('the index: this page\'s changes merged into the stored one by id', () => {
  const e = (id, lastUsed, more = {}) => ({ id, name: id, dpi: 203, W: 100, H: 100, presetId: null, lastUsed, saved: 0, ...more });
  // another tab stored b; this page saved a: both are kept
  same(D.applyIndexChanges([e('b', 5)], new Map([['a', e('a', 9)]])).map(x => x.id), ['b', 'a']);
  // the same id: the name and size come from the entry saved later; lastUsed is the later of the two
  same(D.applyIndexChanges([e('a', 5, { name: 'old', saved: 5 })], new Map([['a', e('a', 9, { name: 'new', saved: 9 })]])), [e('a', 9, { name: 'new', saved: 9 })]);
  // saved elsewhere at 12, after this page's save at 9: theirs is the body, so their name stays
  same(D.applyIndexChanges([e('a', 12, { name: 'theirs', saved: 12 })], new Map([['a', e('a', 9, { name: 'mine', saved: 9 })]])), [e('a', 12, { name: 'theirs', saved: 12 })]);
  // a print here (lastUsed 20, saved carried as 3) over a stored entry saved at 3: the same body, lastUsed 20
  same(D.applyIndexChanges([e('a', 4, { saved: 3 })], new Map([['a', e('a', 20, { saved: 3 })]])), [e('a', 20, { saved: 3 })]);
  // a print here (saved 3) after a save elsewhere (saved 15, lastUsed 15): their body, lastUsed 20 from the print
  same(D.applyIndexChanges([e('a', 15, { name: 'theirs', saved: 15 })], new Map([['a', e('a', 20, { name: 'mine', saved: 3 })]])), [e('a', 20, { name: 'theirs', saved: 15 })]);
  // the body this page has just written wins outright, even over a clock running ahead elsewhere (saved 50 > 9)
  same(D.applyIndexChanges([e('a', 50, { name: 'theirs', saved: 50 })], new Map([['a', e('a', 9, { name: 'mine', saved: 9 })]]), new Set(['a'])), [e('a', 50, { name: 'mine', saved: 9 })]);
  // an old stored entry with no saved (cleanIndex gives 0) and this page's save at 9: this page's body
  same(D.applyIndexChanges([e('a', 30, { name: 'old' })], new Map([['a', e('a', 9, { name: 'mine', saved: 9 })]]))[0].name, 'mine');
  // a deletion removes the entry and keeps the rest
  same(D.applyIndexChanges([e('a', 5), e('b', 6)], new Map([['a', null]])).map(x => x.id), ['b']);
  same(D.applyIndexChanges([], new Map([['a', null]])), []);
  // a deletion wins even when the design is in `wins`
  same(D.applyIndexChanges([e('a', 5)], new Map([['a', null]]), new Set(['a'])), []);
  // the stored array is not changed in place
  const st = [e('a', 1)]; D.applyIndexChanges(st, new Map([['a', null]])); assert.equal(st.length, 1);
});

test('the index: rebuilt against the listing, keeping what is known', () => {
  const e = (id, lastUsed, more = {}) => ({ id, name: id, dpi: 203, W: 100, H: 100, presetId: null, lastUsed, ...more });
  // index a, b; the bridge lists b, c, d, f. a has no body and goes. c's body was read and is new to the page: time 0.
  // d's body was read and the page knew it at 42 (an index lost after a read): 42 is kept. f's body could not be read
  // but the page knows it: kept as it was. g is listed, unreadable and unknown: left out until a later rebuild.
  const found = new Map([['c', e('c', 0, { name: 'C body' })], ['d', e('d', 0, { name: 'D body' })]]);
  const known = new Map([['d', e('d', 42, { saved: 40 })], ['f', e('f', 17, { name: 'F known', saved: 11 })]]);
  const r = D.rebuildIndex([e('a', 3), e('b', 8, { saved: 7 })], ['b', 'c', 'd', 'f', 'g'], found, known);
  same(r.map(x => [x.id, x.name, x.lastUsed]), [['b', 'b', 8], ['c', 'C body', 0], ['d', 'D body', 42], ['f', 'F known', 17]]);
  // saved is carried: b as it was (7), c new (0), d from what the page knew (40), f as known (11)
  same(r.map(x => x.saved), [7, 0, 40, 11]);
});

test('a design changed on another device, and what a save writes', () => {
  // loaded is the saved time of the body this page loaded; only a later save elsewhere is a change
  const st = [{ id: 'a', lastUsed: 100, saved: 100 }];
  assert.equal(D.editConflict(st, 'a', 90), true);       // saved at 100, loaded as saved at 90: changed since
  assert.equal(D.editConflict(st, 'a', 100), false);
  assert.equal(D.editConflict(st, 'a', 120), false);
  assert.equal(D.editConflict(st, 'a', undefined), false); // made on this page: nothing to compare
  assert.equal(D.editConflict(st, 'b', 1), false);        // not stored
  // a print elsewhere moves lastUsed only: saved 90 as loaded, lastUsed 300 is not a change
  assert.equal(D.editConflict([{ id: 'a', lastUsed: 300, saved: 90 }], 'a', 90), false);
  // an old entry with no saved time is 0, and loaded from it as 0: never a change against itself
  assert.equal(D.editConflict(D.cleanIndex([{ id: 'a', name: 'a', dpi: 203, W: 8, H: 8, lastUsed: 300 }]), 'a', 0), false);
  // explicit Save writes anything not yet stored; the other triggers only unsaved changes
  assert.equal(D.saveWanted(true, false, false), true);   // Save on an unedited starter: written
  assert.equal(D.saveWanted(true, false, true), false);   // nothing to write
  assert.equal(D.saveWanted(true, true, true), true);
  assert.equal(D.saveWanted(false, false, false), false); // leaving the editor or printing an unedited starter: not written
  assert.equal(D.saveWanted(false, false, true), false);
  assert.equal(D.saveWanted(false, true, false), true);   // an edited starter: written
  assert.equal(D.saveWanted(false, true, true), true);
});

test('print rows kept on the bridge are rebuilt from known keys, within their limits', () => {
  assert.equal(D.ROWS_MAX, 200); assert.equal(D.ROWS_DESIGNS_MAX, 40); assert.equal(D.ROWS_ITEM_MAX, 48 * 1024);
  assert.equal(D.ROW_VALUE_MAX, 200); assert.equal(D.ROW_QTY_MAX, 9999);
  // a row keeps text values for proper variable names and a whole quantity from 1 to 9999
  same(D.cleanRowList([{ v: { PRICE: '9.50', bad: 'x', 'A B': 'y', N: 5 }, q: 3, extra: 1 }, { v: [], q: 0 }, { q: 12.5 }, 'x', null, { v: {}, q: 10000 }]),
    [{ v: { PRICE: '9.50' }, q: 3 }, { v: {}, q: 1 }, { v: {}, q: 1 }, { v: {}, q: 1 }]);
  assert.equal(D.cleanRowList([{ v: { A: 'x'.repeat(500) }, q: 1 }])[0].v.A.length, 200);
  assert.equal(D.cleanRowList(new Array(250).fill({ v: {}, q: 1 })).length, 200);
  same(D.cleanRowList('nope'), []);
  // the item: design ids checked, __proto__ ignored, the 40 most recently used kept
  const raw = JSON.parse('{"__proto__": {"rows": [{"v": {"A": "x"}, "q": 1}], "used": 99}, "index": {"rows": [], "used": 1}, "d-a": {"rows": [{"v": {"A": "1"}, "q": 2}], "used": 5}}');
  const m = D.cleanRows(raw);
  same([...m.keys()], ['d-a']);
  same(m.get('d-a'), { rows: [{ v: { A: '1' }, q: 2 }], used: 5 });
  const many = {}; for (let i = 0; i < 45; i++) many['d-' + i] = { rows: [], used: i };
  same([...D.cleanRows(many).keys()].slice(0, 2), ['d-44', 'd-43']);
  assert.equal(D.cleanRows(many).size, 40);                              // d-44 down to d-5
  same(D.cleanRows(null).size, 0);
  // stored item: an object keyed by design id, the least recently used dropped when it would not fit in 48 KB.
  // d-old: 100 rows of 50 values of 200 characters is over 1 MB on its own, so it goes; d-new (one row) stays.
  const big = new Map([['d-new', { rows: [{ v: { A: 'x'.repeat(200) }, q: 1 }], used: 2 }], ['d-old', { rows: new Array(100).fill({ v: Object.fromEntries(Array.from({ length: 50 }, (_, i) => ['V' + i, 'y'.repeat(200)])), q: 1 }), used: 1 }]]);
  same(Object.keys(D.rowsItem(big)), ['d-new']);
  // 30 designs of one row each of 2000 characters (10 values of 200) is about 30 x 2.1 KB = 63 KB: over 48 KB, so the
  // least recently used go until it fits; the most recent (used 29) is kept and the oldest (used 0) is not
  const row2k = { v: Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['V' + i, 'z'.repeat(200)])), q: 1 };
  const thirty = new Map(Array.from({ length: 30 }, (_, i) => ['d-' + i, { rows: [row2k], used: i }]));
  const item = D.rowsItem(thirty), keys = Object.keys(item);
  assert.ok(D.utf8Len(JSON.stringify(item)) <= 48 * 1024);
  assert.ok(keys.length >= 20 && keys.length < 30, String(keys.length));  // 48 KB / about 2.1 KB is 22 or 23
  assert.ok(keys.includes('d-29') && !keys.includes('d-0'));
  // the one left is cut row by row when it alone is too large: 200 rows of 2 KB is 400 KB, cut to fit
  const one = D.rowsItem(new Map([['d-x', { rows: new Array(200).fill(row2k), used: 1 }]]));
  assert.ok(D.utf8Len(JSON.stringify(one)) <= 48 * 1024 && one['d-x'].rows.length > 0 && one['d-x'].rows.length < 200);
  same(D.rowsItem(new Map([['d-a', { rows: [], used: 3 }]])), { 'd-a': { rows: [], used: 3 } });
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
// a printer reading as the page builds it: label size in dots over the bridge's true_dpmm (8 at 203 dpi, 300 / 25.4 at 300)
function reading(dpi, wDots, lDots) { const p = dpi === 300 ? 300 / 25.4 : 8; return { dpmm: dpi === 300 ? 12 : 8, dpi, wMm: wDots / p, lMm: lDots / p }; }
const design = (dpi, W, H) => ({ stock: { W, H, dpi } });

test('fit: 60 x 40 mm at 300 dpi passes on a 60 x 40 mm label read as 709 x 472', () => {
  // design 720 x 480 dots (an old 60 x 40 mm file) is 720 / 11.811 = 60.96 by 480 / 11.811 = 40.64 mm; the label is
  // 709 / 11.811 = 60.03 by 472 / 11.811 = 39.96 mm: 0.93 and 0.68 mm over, inside 1.0
  const r = D.fitCheck(design(300, 720, 480), reading(300, 709, 472), null);
  assert.equal(r.ok, true); assert.equal(r.checked, true);
  // a design sized from that reading (709 x 472 dots) is the label's own size
  assert.equal(D.fitCheck(design(300, 709, 472), reading(300, 709, 472), null).ok, true);
});

test('fit: the old file 192 x 216 at 203 dpi passes on its label at 203 dpi', () => {
  // 192 / 8 = 24.0 and 216 / 8 = 27.0 mm; a label read as 191 x 215 dots is 23.875 x 26.875 mm: 0.125 over, inside 1.0
  assert.equal(D.fitCheck(design(203, 192, 216), reading(203, 191, 215), null).ok, true);
});

test('fit: 60 mm long on a 27 mm label is refused and the sentence names both', () => {
  // 480 / 8 = 60.0 mm; the label is 216 / 8 = 27.0 mm
  const r = D.fitCheck(design(203, 200, 480), reading(203, 400, 216), null);
  assert.equal(r.ok, false);
  assert.equal(r.why.length, 1);
  assert.equal(r.why[0], 'The design is 60.0 mm long but the label in the printer is 27.0 mm long.');
});

test('fit: 1.0 mm over passes, more is refused', () => {
  // a 20 x 20 mm label at 203 dpi (160 x 160 dots): 168 / 8 = 21.0 mm is 1.0 over; 169 / 8 = 21.125 mm is 1.125 over
  const lab = reading(203, 160, 160);
  assert.equal(D.fitCheck(design(203, 168, 160), lab, null).ok, true);
  assert.equal(D.fitCheck(design(203, 160, 168), lab, null).ok, true);
  const over = D.fitCheck(design(203, 169, 160), lab, null);
  assert.equal(over.ok, false);
  assert.equal(over.why[0], 'The design is 21.1 mm wide but the label in the printer prints 20.0 mm.');
  // at 300 dpi 1.0 mm is 11.811 dots: on 236 dots (236 / 11.811 = 19.981 mm), 247 dots (20.913 mm, 0.93 over) passes and
  // 248 dots (20.997 mm, 12 dots = 1.016 mm over) is refused
  assert.equal(D.fitCheck(design(300, 247, 236), reading(300, 236, 236), null).ok, true);
  assert.equal(D.fitCheck(design(300, 248, 236), reading(300, 236, 236), null).ok, false);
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
  // a stock without a printable size, or with sizes that are not positive finite numbers, is ignored
  assert.equal(D.fitCheck(design(203, 200, 320), lab, { name: 'x' }).ok, true);
  for (const bad of [{ wMm: '50', lMm: '27' }, { wMm: 50, lMm: -27 }, { wMm: 50, lMm: NaN }, { wMm: Infinity, lMm: 27 }, { wMm: 50, lMm: 0 }])
    assert.equal(D.fitCheck(design(203, 200, 320), lab, bad).ok, true, JSON.stringify(bad));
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
  same(idx, [{ id: 'd-a', name: 'A', dpi: 203, W: 10, H: 10, presetId: null, lastUsed: 1, saved: 0 }]);
  assert.equal(idx[0].polluted, undefined);
  const prefs = D.cleanPrefs(JSON.parse('{"__proto__": {"grid": false}, "fit": {"__proto__": {"trim": false}}}'));
  assert.equal(prefs.grid, true); assert.equal(prefs.fit.trim, true);
});

test('sanitiser: unknown keys are gone, at every level', () => {
  const r = D.parseDesignFile(JSON.stringify({ format: 'zebserial-label-design', fileVersion: 1, name: 'N', extra: 1, script: '<b>',
    stock: { W: 192, H: 216, dpi: 203, colour: 'red' }, elements: [okBox({ onclick: 'alert(1)', style: 'x', fx: 0.5 })] }));
  assert.equal(r.ok, true);
  same(Object.keys(r.design).sort(), ['elements', 'id', 'name', 'override', 'stock', 'version']);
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

// ---------------- fix round 2: rows and index merged before they are written ----------------
test('print rows: this page\'s changes merged into the stored item by design id', () => {
  const r = (v, used) => ({ rows: [{ v: { A: v }, q: 1 }], used });
  // stored: X (saved by another tab) and Y. This page changed Y and Z: X is kept, Y and Z are this page's
  const stored = new Map([['d-x', r('x', 5)], ['d-y', r('old', 6)]]);
  const out = D.mergeRows(stored, new Map([['d-y', r('new', 9)], ['d-z', r('z', 8)]]));
  same([...out].map(([id, e]) => [id, e.rows[0].v.A]), [['d-x', 'x'], ['d-y', 'new'], ['d-z', 'z']]);
  // a design this page deleted: its rows go, and only its rows
  same([...D.mergeRows(stored, new Map([['d-y', null]])).keys()], ['d-x']);
  // nothing changed here: the stored item as it was, even rows of designs this page has never seen
  same([...D.mergeRows(stored, new Map()).keys()], ['d-x', 'd-y']);
  // the stored Map is not changed in place
  D.mergeRows(stored, new Map([['d-x', null]])); assert.equal(stored.size, 2);
  // an empty stored item (none yet) and one change: just that design
  same([...D.mergeRows(new Map(), new Map([['d-z', r('z', 8)]])).keys()], ['d-z']);
});

test('the index write: none without a stored index that was read', () => {
  const e = (id, saved) => ({ id, name: id, dpi: 203, W: 100, H: 100, presetId: null, lastUsed: saved, saved });
  const changes = new Map([['a', e('a', 9)]]);
  // the read before the write failed: nothing is written, and the change waits
  same(D.planIndexWrite(null, changes), { write: null, behind: true });
  // read: the stored entries with this page's change merged in, written
  same(D.planIndexWrite([e('b', 3)], changes), { write: [e('b', 3), e('a', 9)], behind: false });
  // read, and empty: the change alone (an empty index is still a read index)
  same(D.planIndexWrite([], changes), { write: [e('a', 9)], behind: false });
});

test('unreadable stored designs: listed by id once refused at that size, not read again', () => {
  const items = [{ id: 'd-ok', size: 100 }, { id: 'd-bad', size: 50 }, { id: 'index', size: 9 }, { id: 'a b', size: 1 }];
  // nothing refused yet: every design id is compared (index and bad names never)
  same(D.listedIds(items, new Map(), []), ['d-ok', 'd-bad']);
  // d-bad refused at 50 bytes and not in the index: left out of the comparison, so it is not "missing" again
  same(D.listedIds(items, new Map([['d-bad', 50]]), []), ['d-ok']);
  // the body has changed since (60 bytes): compared, and read, again
  same(D.listedIds([{ id: 'd-bad', size: 60 }], new Map([['d-bad', 50]]), []), ['d-bad']);
  // refused but it has an index entry: still listed, so its entry is not dropped as "gone"
  same(D.listedIds(items, new Map([['d-bad', 50]]), ['d-bad']), ['d-ok', 'd-bad']);
});

test('label sizes over the limit are refused, not cut', () => {
  assert.equal(D.DESIGN_DOTS_MAX, 12000);
  // a file with no dots, 1500 mm at 300 dpi: nominal 1500 x 12 = 18000 dots, over 12000: refused
  refused(JSON.stringify({ stock: { wMm: 1500, lMm: 27, dpi: 300 }, elements: [] }), /label side over 12000 dots/);
  // 1000 mm at 300 dpi = 12000 dots: allowed; 1500 mm at 203 dpi = 12000: allowed
  assert.equal(D.parseDesignFile(JSON.stringify({ stock: { wMm: 1000, lMm: 27, dpi: 300 }, elements: [] })).design.stock.W, 12000);
  assert.equal(D.parseDesignFile(JSON.stringify({ stock: { wMm: 1500, lMm: 27, dpi: 203 }, elements: [] })).design.stock.W, 12000);
  // the sentence for a typed size: 12000 / 8 = 1500 mm at 203 dpi; 12000 / 11.811 = 1016.0 mm at 300 dpi
  assert.equal(D.labelLimitSentence(203), 'A label side can be at most 1500.0 mm at 203 dpi.');
  assert.equal(D.labelLimitSentence(300), 'A label side can be at most 1016.0 mm at 300 dpi.');
});

test('a variable name made from an element name is a proper variable name', () => {
  // 80 characters of name: cut to VAR_NAME_MAX (40)
  assert.equal(D.autoVarName('Price per kilogram including GST and delivery to the store front door', new Set()),
    'PRICE_PER_KILOGRAM_INCLUDING_GST_AND_DEL');
  assert.equal(D.autoVarName('Price', new Set()), 'PRICE');
  assert.equal(D.autoVarName('Price', new Set(['PRICE'])), 'PRICE_2');
  assert.equal(D.autoVarName('Price', new Set(['PRICE', 'PRICE_2'])), 'PRICE_3');
  assert.equal(D.autoVarName('<>', new Set()), 'FIELD');
  // a 40-character name taken: the suffix still fits, the name is cut to make room (38 + "_2")
  const long = 'A'.repeat(40);
  assert.equal(D.autoVarName(long, new Set([long])), 'A'.repeat(38) + '_2');
});

// ---------------- task 3.4: stock presets, print settings and the design's override ----------------
test('the preset editor: a filled-in form becomes a preset', () => {
  const form = { name: ' Tags 24 x 27 ', wMm: '24', lMm: '27', pitchMm: '60.6', offsetMm: '', darkness: '18', speed: '3', method: '', tracking: '' };
  const r = D.presetCheck(form, 8);
  assert.equal(r.ok, true, r.why.join(' '));
  same(r.preset, { name: 'Tags 24 x 27', wMm: 24, lMm: 27, pitchMm: 60.6, offsetMm: 0, settings: { darkness: 18, speed: 3, method: null, tracking: null } });
  // an id is kept for an edit; blank pitch is none; every setting may be the printer's own (blank, null)
  const r2 = D.presetCheck({ id: 'tags', name: 'T', wMm: '24', lMm: '27', pitchMm: '', offsetMm: '1.5', darkness: '', speed: '', method: 'T', tracking: 'M' }, 12);
  same(r2.preset, { id: 'tags', name: 'T', wMm: 24, lMm: 27, pitchMm: null, offsetMm: 1.5, settings: { darkness: null, speed: null, method: 'T', tracking: 'M' } });
});

test('the preset editor: print speed is held to the printer\'s range, the other fields to theirs', () => {
  const ok = { name: 'T', wMm: '24', lMm: '27', pitchMm: '', offsetMm: '0', darkness: '', speed: '', method: '', tracking: '' };
  const why = (more, dpmm = 8) => D.presetCheck({ ...ok, ...more }, dpmm).why.join(' ');
  // web-ui "Printer setting ranges": speed 2 to 4 at 12 dots/mm, else 2 to 6 (and 2 to 6 when nothing is read)
  assert.equal(D.speedMax(12), 4); assert.equal(D.speedMax(8), 6); assert.equal(D.speedMax(null), 6);
  assert.equal(why({ speed: '5' }, 12), "Print speed must be a whole number from 2 to 4, or blank for the printer's setting.");
  assert.equal(D.presetCheck({ ...ok, speed: '5' }, 8).ok, true);
  assert.equal(D.presetCheck({ ...ok, speed: '6' }, null).ok, true);
  assert.equal(why({ speed: '7' }, null), "Print speed must be a whole number from 2 to 6, or blank for the printer's setting.");
  assert.equal(why({ speed: '1' }), "Print speed must be a whole number from 2 to 6, or blank for the printer's setting.");
  // darkness 0 to 30, whole numbers
  for (const d of ['31', '-1', '9.5', 'x']) assert.equal(why({ darkness: d }), "Darkness must be a whole number from 0 to 30, or blank for the printer's setting.", d);
  assert.equal(D.presetCheck({ ...ok, darkness: '0' }).preset.settings.darkness, 0);
  assert.equal(D.presetCheck({ ...ok, darkness: '30' }).preset.settings.darkness, 30);
  // name, sizes, pitch and offset
  assert.equal(why({ name: '  ' }), 'Give the preset a name.');
  assert.equal(why({ wMm: '0' }), 'The printable width must be a number of millimetres from 1 to 1500.');
  assert.equal(why({ lMm: 'abc' }), 'The printable length must be a number of millimetres from 1 to 1500.');
  assert.equal(why({ lMm: '1501' }), 'The printable length must be a number of millimetres from 1 to 1500.');
  assert.equal(why({ pitchMm: '20' }), 'The pitch is the length from gap to gap, so it cannot be less than the printable length (27 mm).');
  assert.equal(D.presetCheck({ ...ok, pitchMm: '27' }).preset.pitchMm, 27);
  assert.equal(why({ offsetMm: '25' }), 'Printing must start between -2 and 20 mm from the top of the label.');
  assert.equal(why({ method: 'X' }), 'Choose a print method from the list.');
  assert.equal(why({ tracking: 'A' }), 'Choose a media tracking from the list.');
  // more than one wrong: every sentence
  assert.equal(D.presetCheck({ ...ok, name: '', darkness: '40' }).why.length, 2);
});

test('the preset editor: a preset shown in the form and read back is the same preset', () => {
  const p = { id: 'tags', name: 'Tags', wMm: 24, lMm: 27, pitchMm: 60.6, offsetMm: 0, settings: { darkness: 18, speed: null, method: 'D', tracking: null } };
  const f = D.presetFormOf(p);
  same(f, { id: 'tags', name: 'Tags', wMm: '24', lMm: '27', pitchMm: '60.6', offsetMm: '0', darkness: '18', speed: '', method: 'D', tracking: '' });
  same(D.presetCheck(f, 8).preset, p);
  // a preset with no sizes (older presets) shows blank fields
  same(D.presetFormOf({ id: 'a', name: 'a', wMm: null, lMm: 20, pitchMm: null, offsetMm: 0, settings: { darkness: null, speed: null, method: null, tracking: null } }),
    { id: 'a', name: 'a', wMm: '', lMm: '20', pitchMm: '', offsetMm: '0', darkness: '', speed: '', method: '', tracking: '' });
});

// the line is built from the kit's own plan, as the page does: Kit.settingsPlan() with the printer's dots per mm
// with a design 300 dots long, for the length a continuous stock sends
const line = (stock, override, dpmm = null) => D.settingsLine(settingsPlan(stock ? stock.settings : undefined, override, dpmm), stock && stock.name, bodyTracking(stock),
  bodyLength(stock, 300));
test('what will be sent: one line naming the settings and where each comes from', () => {
  const none = { darkness: null, speed: null, method: null, tracking: null };
  const tag = { id: 't', name: 'Tags 24 x 27', settings: { ...none, darkness: 18, speed: 3 } };
  assert.equal(line(null, null), "The printer's own settings. Each label also sets ^MNY, gap or notch tracking.");
  assert.equal(line({ id: 'x', name: 'X', settings: none }, { darkness: null, speed: null }), "The printer's own settings.");
  assert.equal(line(tag, { darkness: null, speed: null }), 'Darkness 18, speed 3 from stock “Tags 24 x 27”.');
  // the design's darkness replaces the stock's
  assert.equal(line(tag, { darkness: 25, speed: null }), 'Darkness 25 from this design; speed 3 from stock “Tags 24 x 27”.');
  assert.equal(line(null, { darkness: null, speed: 2 }), 'Speed 2 from this design. Each label also sets ^MNY, gap or notch tracking.');
  assert.equal(line({ id: 'x', name: 'X', settings: { ...none, method: 'T', tracking: 'M' } }, null), 'Thermal transfer, black mark tracking from stock “X”.');
  assert.equal(line({ id: 'x', name: 'X', settings: { ...none, method: 'D', tracking: 'Y' } }, null), 'Direct thermal, gap or notch tracking from stock “X”.');
  assert.equal(line({ id: 'x', name: 'X', settings: { ...none, tracking: 'N' } }, null), 'Continuous media from stock “X”. Each label also sets its length, ^LL300.');
  // values the kit would not send are not named: darkness 0 to 30
  assert.equal(line({ id: 'x', name: 'X', settings: { ...none, darkness: 31 } }, { darkness: null, speed: null }), "The printer's own settings.");
  assert.equal(line({ id: 'x', name: 'X', settings: { ...none, darkness: 0 } }, null), 'Darkness 0 from stock “X”.');
});

test('what will be sent: a speed above the printer\'s range is not named as sent, and the line says why', () => {
  const none = { darkness: null, speed: null, method: null, tracking: null };
  const fast = { id: 'x', name: 'X', settings: { ...none, speed: 5 } };
  assert.equal(line(fast, null, 12), "The printer's own settings. Speed 5 is above this printer's range, so the printer's own speed is used.");
  assert.equal(line(fast, null, 8), 'Speed 5 from stock “X”.');
  assert.equal(line({ ...fast, settings: { ...none, darkness: 9, speed: 5 } }, null, 12), "Darkness 9 from stock “X”. Speed 5 is above this printer's range, so the printer's own speed is used.");
  // the line and the kit's plan agree: what the line names is what the head of the job sends
  assert.equal(settingsPlan(fast.settings, null, 12).zpl, '');
  assert.equal(settingsPlan(fast.settings, null, 8).zpl, '^XA^PR5^XZ');
});

// a rendered label of 16 x 2 dots (BPR 2), rows 0xFF00 and 0x00FF
const rendered = { W: 16, H: 2, BPR: 2, bits: new Uint8Array([0xFF, 0x00, 0x00, 0xFF]) };
test('the label body leaves media tracking to the stock whenever a preset is loaded', () => {
  const body = (track, length) => D.labelBody(rendered, false, 3, { x: 0, y: 0 }, 0, track, length);
  const head = '^XA\n^POI\n^PW16\n^LH0,0\n';
  // ZPL II ASCII compression, by hand: FF00 is two F (H) then zeros to the end (","); 00FF is two 0 (H0) then two F (HF).
  // The byte counts stay those of the bitmap: 2 rows of 2 bytes.
  const tail = '^FO0,0^GFA,4,4,2,HF,H0HF^FS\n^PQ3,0,1,Y\n^XZ\n';
  // no stock preset: ^MNY, as the stand-alone pages sent
  assert.equal(body(bodyTracking(null)), head + '^MNY\n' + tail);
  // a stock with tracking M: the body has no ^MN (the head of the job has ^MNM)
  const m = { settings: { darkness: null, speed: null, method: null, tracking: 'M' } };
  assert.equal(body(bodyTracking(m)), head + tail);
  assert.equal(settingsPlan(m.settings, null, 8).zpl, '^XA^MNM^XZ');
  // a stock with tracking unset: none either, the printer's own setting stands
  assert.equal(body(bodyTracking({ settings: { ...m.settings, tracking: null } })), head + tail);
  assert.equal(body(bodyTracking({ settings: { ...m.settings, tracking: 'Y' } })).includes('^MN'), false);
  // rotated 180 degrees sends ^PON; a negative start trims rows off the top
  assert.equal(D.labelBody(rendered, true, 1, { x: 0, y: 0 }, 0, '').startsWith('^XA\n^PON\n'), true);
  assert.equal(D.labelBody(rendered, false, 1, { x: 0, y: 0 }, -1, '').includes('^LH0,0\n^FO0,0^GFA,2,2,2,H0HF^FS'), true);
});

test('the label body carries ^LL with the label\'s length for continuous stock, and only then', () => {
  const body = (track, length) => D.labelBody(rendered, false, 3, { x: 0, y: 0 }, 0, track, length);
  const n = { settings: { darkness: null, speed: null, method: null, tracking: 'N' } };
  // continuous: no ^MN in the body (^MNN is at the head of the job), and the length, 2 dots, after the home
  assert.equal(body(bodyTracking(n), bodyLength(n, rendered.H)), '^XA\n^POI\n^PW16\n^LH0,0\n^LL2\n^FO0,0^GFA,4,4,2,HF,H0HF^FS\n^PQ3,0,1,Y\n^XZ\n');
  assert.equal(settingsPlan(n.settings, null, 8).zpl, '^XA^MNN^XZ');
  // gap stock and no preset carry no ^LL
  assert.equal(body(bodyTracking({ settings: { ...n.settings, tracking: 'Y' } }), bodyLength({ settings: { ...n.settings, tracking: 'Y' } }, 2)).includes('^LL'), false);
  assert.equal(body(bodyTracking(null), bodyLength(null, 2)).includes('^LL'), false);
});

test('a design\'s print setting override is checked by the sanitiser, and kept in its file', () => {
  const d = (override, dpi = 203) => ({ stock: { W: 100, H: 100, dpi }, elements: [], ...(override === undefined ? {} : { override }) });
  same(D.normaliseDesign(d(undefined)).override, { darkness: null, speed: null });
  same(D.normaliseDesign(d(null)).override, { darkness: null, speed: null });
  same(D.normaliseDesign(d({ darkness: 25 })).override, { darkness: 25, speed: null });
  same(D.normaliseDesign(d({ darkness: 0, speed: 6 })).override, { darkness: 0, speed: 6 });
  // speed by the design's own resolution: 2 to 4 at 300 dpi (12 dots/mm), 2 to 6 at 203
  assert.throws(() => D.normaliseDesign(d({ speed: 5 }, 300)), /bad override speed/);
  same(D.normaliseDesign(d({ speed: 4 }, 300)).override, { darkness: null, speed: 4 });
  for (const o of [{ darkness: 31 }, { darkness: -1 }, { darkness: '25' }, { darkness: 9.5 }]) assert.throws(() => D.normaliseDesign(d(o)), /bad override darkness/, JSON.stringify(o));
  for (const o of [{ speed: 7 }, { speed: 1 }, { speed: '3' }]) assert.throws(() => D.normaliseDesign(d(o)), /bad override speed/, JSON.stringify(o));
  for (const o of ['x', 5, [1]]) assert.throws(() => D.normaliseDesign(d(o)), /bad override/, JSON.stringify(o));
  // unknown keys and __proto__ go
  const o = D.normaliseDesign(JSON.parse('{"stock": {"W": 100, "H": 100}, "elements": [], "override": {"darkness": 9, "method": "T", "__proto__": {"speed": 3}}}')).override;
  same(o, { darkness: 9, speed: null });
  // the file holds it, and reading the file back gives it again
  const dz = D.normaliseDesign(d({ darkness: 25, speed: 3 }));
  same(D.designFile(dz).override, { darkness: 25, speed: 3 });
  same(D.parseDesignFile(JSON.stringify(D.designFile(dz))).design.override, { darkness: 25, speed: 3 });
});

test('a preset made from the printer: millimetres to 0.01 that give the reported dots back', () => {
  // 300 dpi is 300 / 25.4 dots per mm; 203 dpi is taken as 8 dots per mm (trueDpmm). Each value is dots / pitch, by hand:
  // 709 / 11.811 = 60.029 -> 60.03; 472 / 11.811 = 39.963 -> 39.96; 1280 / 11.811 = 108.373 -> 108.37; 237 / 11.811 = 20.066 -> 20.07
  assert.equal(D.mmForDots(709, 300), 60.03);
  assert.equal(D.mmForDots(472, 300), 39.96);
  assert.equal(D.mmForDots(1280, 300), 108.37);
  assert.equal(D.mmForDots(237, 300), 20.07);
  // 480 / 8 = 60; 160 / 8 = 20
  assert.equal(D.mmForDots(480, 203), 60);
  assert.equal(D.mmForDots(160, 203), 20);
  // and, for every length the printer can report, the millimetres give the dots back
  for (const dpi of [203, 300]) for (let dots = 16; dots <= 1300; dots++) assert.equal(D.mmToDots(D.mmForDots(dots, dpi), dpi), dots, `${dots} at ${dpi}`);
  // the preset then matches a design of that size
  assert.equal(D.presetMatches({ wMm: 60.03, lMm: 39.96 }, 709, 472, 300), true);
  assert.equal(D.presetMatches({ wMm: 60.03, lMm: 39.96 }, 709, 471, 300), false);
  assert.equal(D.presetMatches({ wMm: null, lMm: 39.96 }, 709, 472, 300), false);
});

test('the offer to make a preset needs a reported length, not a width', () => {
  assert.equal(D.offerPreset({ wDots: 709, lDots: 472 }, null), true);
  assert.equal(D.offerPreset({ wDots: 0, lDots: 472 }, null), true);       // no width: the form leaves it blank
  assert.equal(D.offerPreset({ wDots: 709, lDots: 0 }, null), false);
  assert.equal(D.offerPreset(null, null), false);
  assert.equal(D.offerPreset({ wDots: 709, lDots: 472 }, { id: 'a' }), false);   // a preset is loaded
});

test('a change of resolution resets a design speed that is too fast for it', () => {
  assert.deepEqual(plain(D.overrideAtDpi({ darkness: null, speed: 5 }, 300)), { speed: null, reset: true });   // 4 is the most at 300 dpi
  assert.deepEqual(plain(D.overrideAtDpi({ darkness: null, speed: 5 }, 203)), { speed: 5, reset: false });
  assert.deepEqual(plain(D.overrideAtDpi({ darkness: null, speed: 4 }, 300)), { speed: 4, reset: false });
  assert.deepEqual(plain(D.overrideAtDpi({ darkness: null, speed: null }, 300)), { speed: null, reset: false });
  assert.deepEqual(plain(D.overrideAtDpi(null, 300)), { speed: null, reset: false });
});

test('a linked preset of another size is offered, never applied silently', () => {
  const p = { name: 'Tags', wMm: 20, lMm: 60 };
  assert.equal(D.presetSizeNotice(p, { dpi: 203, W: 160, H: 480 }), '');                      // 20 x 8 = 160, 60 x 8 = 480
  assert.equal(D.presetSizeNotice(p, { dpi: 203, W: 161, H: 480 }), '');                      // one dot is a rounding
  assert.equal(D.presetSizeNotice(p, { dpi: 203, W: 160, H: 400 }), 'The preset “Tags” is now 20 × 60 mm. This design is 20 × 50 mm.');
  assert.equal(D.presetSizeNotice({ name: 'x', wMm: null, lMm: 60 }, { dpi: 203, W: 1, H: 1 }), '');
  assert.equal(D.elementsOutside([{ x: 0, y: 0, w: 100, h: 50 }, { x: 150, y: 0, w: 20, h: 10 }], 160, 480), 1);   // 150 + 20 = 170 > 160
  assert.equal(D.elementsOutside([{ x: 0, y: 0, w: 160, h: 480 }], 160, 480), 0);
});

test('print rows: an interleaving of this page\'s change and a row stored elsewhere', () => {
  const one = (t, q = 1) => ({ rows: [{ v: { A: t }, q }], used: 5 });
  const base = new Map([['d1', one('mine')], ['d2', one('theirs')]]);          // as this page last read the item
  // another device stored d3 meanwhile; this page changes d1 and deletes d2
  const stored = new Map([...base, ['d3', one('other')]]);
  const out = D.mergeRows(stored, new Map([['d1', one('typed', 2)], ['d2', null]]));
  assert.deepEqual([...out.keys()].sort(), ['d1', 'd3']);
  assert.equal(out.get('d1').rows[0].v.A, 'typed');
  // the copy a closing page sends (its last read, with its changes) holds its own change and what it last read
  const closing = D.mergeRows(base, new Map([['d1', one('typed')]]));
  assert.deepEqual([...closing.keys()].sort(), ['d1', 'd2']);
  assert.equal(D.rowsItem(closing).d1.rows[0].v.A, 'typed');
});

test('touch keeps a pending save: its name, size and saved time', () => {
  const stored = [{ id: 'a', name: 'Old', dpi: 203, W: 100, H: 100, presetId: null, lastUsed: 1, saved: 10 }];
  const pending = { id: 'a', name: 'New', dpi: 203, W: 200, H: 100, presetId: 'p', lastUsed: 5, saved: 50 };
  same(D.touchEntry('a', pending, stored, stored, 99), { id: 'a', name: 'New', dpi: 203, W: 200, H: 100, presetId: 'p', lastUsed: 99, saved: 50 });
  // with nothing pending, the stored entry is touched and its saved time is carried
  same(D.touchEntry('a', undefined, stored, [], 99), { id: 'a', name: 'Old', dpi: 203, W: 100, H: 100, presetId: null, lastUsed: 99, saved: 10 });
  // the stored index unreadable: the page's own entry
  same(D.touchEntry('a', undefined, null, stored, 99).name, 'Old');
  assert.equal(D.touchEntry('b', undefined, stored, stored, 99), null);       // not an indexed design
  assert.equal(D.touchEntry('a', null, stored, stored, 99), null);            // deleted on this page
  // as the index merge sees it: the touched pending entry still wins over the stored one by its saved time, with the later lastUsed
  const merged = D.applyIndexChanges(stored, new Map([['a', D.touchEntry('a', pending, stored, stored, 99)]]));
  assert.equal(merged[0].name, 'New'); assert.equal(merged[0].saved, 50); assert.equal(merged[0].lastUsed, 99);
});

test('unreadable designs are forgotten once gone from the listing or changed in size', () => {
  const bad = new Map([['a', 100], ['b', 200], ['c', 300], ['d', null]]);
  const kept = D.pruneBad(bad, [{ id: 'a', size: 100 }, { id: 'b', size: 250 }, { id: 'd', size: 5 }]);
  assert.deepEqual(plain([...kept]), [['a', 100]]);   // b changed size, c is gone, d's size was not known
});
