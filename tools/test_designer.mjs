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
