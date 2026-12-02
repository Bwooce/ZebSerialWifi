// Smoke test of the label pages (firmware/main/pages/) in headless Chrome over the DevTools protocol. A local check,
// not run in CI. Each scenario starts a stub bridge (HTTP, with an in-memory label store) and a fresh Chrome.
// usage: node tools/smoke_pages.mjs        Chrome from CHROME=, else the usual Mac path.
// Exit 0 when every check passes, 1 when any fails, 2 when Chrome cannot be found.
import http from 'node:http';
import os from 'node:os';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(CHROME)) {
  console.error(`Chrome not found at ${CHROME}. Set CHROME= to the Chrome or Chromium executable.`);
  process.exit(2);
}
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = path.join(REPO, 'firmware/main/pages');
const designer = readFileSync(path.join(PAGES, 'designer.html'), 'utf8').replaceAll('@KIT_V@', 'test');
const cable = readFileSync(path.join(PAGES, 'cable.html'), 'utf8').replaceAll('@KIT_V@', 'test');
const kit = readFileSync(path.join(PAGES, 'kit.js'), 'utf8');
const TMP = mkdtempSync(path.join(os.tmpdir(), 'smoke-pages-'));

const P300 = { age_ms: 5, dpmm: 12, true_dpmm: 11.8, width_dots: 576, length_dots: 300, length_dmm: 254, media: 'N' };
const OKSTATUS = { printer: { detected: true, model: 'ZD420', answering: true, hs_valid: true, hs_age_ms: 500, hs: { paper_out: false, pause: false, head_up: false } } };

let fails = 0, checks = 0;
const check = (name, ok, detail = '') => { checks++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail && !ok ? '  ' + detail : '')); if (!ok) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;

// design files that try to run script: in text, in a true/false field, and through __proto__
const evil = '<img src=x onerror=window.__pwn=1>';
const files = {
  'hostile.json': J({ version: 1, id: 'd-evil', name: evil, stock: { wMm: 30, lMm: 20, dpi: 203 }, elements: [
    { id: 'e1', type: 'text', name: evil, text: evil, isVar: true, varName: 'A"B', varLabel: evil, prefix: evil, suffix: evil, sample: evil, font: 'Arial', sizePt: 10, x: 1, y: 1, w: 100, h: 30 },
    { id: 'e2', type: 'image', name: evil, fileName: evil, src: 'data:image/png;base64,iVBORw0KGgo=', natW: 1, natH: 1, x: 120, y: 1, w: 30, h: 30 }] }),
  'hostile-locked.json': J({ version: 1, name: 'Locked', stock: { W: 192, H: 216, dpi: 203 }, elements: [
    { id: 'e1', type: 'text', text: 'Hi', x: 1, y: 1, w: 100, h: 30, locked: '"><img src=x onerror=window.__pwn=2>' }] }),
  'proto.json': '{"name": "Proto", "stock": {"W": 192, "H": 216, "dpi": 203}, "elements": [' +
    '{"id": "e1", "type": "box", "x": 2, "y": 2, "w": 40, "h": 40, "onclick": "window.__pwn=3", "__proto__": {"locked": "x\\"><img src=x onerror=window.__pwn=4>"}}]}'
};
for (const [n, t] of Object.entries(files)) writeFileSync(path.join(TMP, n), t);

async function scenario(title, cfg, body) {
  console.log('--- ' + title);
  const reqs = [];
  const items = new Map(Object.entries(cfg.items || {}).map(([k, v]) => [k, J(v)]));
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', c => { data += c; });
    req.on('end', () => {
      reqs.push({ t: Date.now(), m: req.method, u: req.url, body: data });
      const u = req.url.split('?')[0];
      const send = (code, type, b) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(b); };
      if (u === '/labels/designer') return send(200, 'text/html', designer);
      if (u === '/labels/cable') return send(200, 'text/html', cable);
      if (u === '/labels/kit.js') return send(200, 'text/javascript', kit);
      if (u === '/api/labels' && req.method === 'GET') {
        return send(200, 'application/json', J({ version: 'test', store: cfg.store || 'ready', refreshing: false, home: 'designer',
          pages: [{ slug: 'designer', title: 'Designer', general: true }, { slug: 'cable', title: 'Cable flags', general: false }],
          printer: cfg.printer === undefined ? P300 : cfg.printer }));
      }
      if (u === '/api/labels') return send(200, 'application/json', '{}');
      if (u === '/api/status') return send(200, 'application/json', J(OKSTATUS));
      if (u === '/api/printer_config') return send(200, 'application/json', '{}');
      if (u === '/pstprnt') return send(200, 'text/plain', 'Sent to the printer.');
      const m = u.match(/^\/api\/store\/([a-z0-9-]+)(?:\/([A-Za-z0-9_-]+))?$/);
      if (m) {
        const [, coll, id] = m;
        if (cfg.store && cfg.store !== 'ready') return send(503, 'text/plain', 'Label storage is not available on this bridge.');
        if (req.method === 'GET' && !id) {
          const list = [...items.keys()].filter(k => k.startsWith(coll + '/')).map(k => ({ id: k.slice(coll.length + 1), size: items.get(k).length }));
          return send(200, 'application/json', J({ items: list, free: 400000, total: 655360 }));
        }
        const key = coll + '/' + id;
        if (req.method === 'GET') return items.has(key) ? send(200, 'application/json', items.get(key)) : send(404, 'text/plain', 'No such item.');
        if (req.method === 'PUT') { items.set(key, data); res.writeHead(204); return res.end(); }
        if (req.method === 'DELETE') { items.delete(key); res.writeHead(204); return res.end(); }
      }
      if (u === '/favicon.ico') { res.writeHead(204); return res.end(); }
      send(404, 'text/plain', 'no route ' + u);
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const prof = mkdtempSync(path.join(TMP, 'profile-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--window-size=1400,900',
    '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let ws = null;
  const errors = [], urls = [];
  try {
    const wsUrl = await new Promise((res, rej) => {
      let buf = '';
      chrome.stderr.on('data', d => { buf += d; const mm = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (mm) res(mm[1]); });
      setTimeout(() => rej(new Error('Chrome did not start')), 15000);
    });
    const targets = await (await fetch(`http://127.0.0.1:${new URL(wsUrl).port}/json/list`)).json();
    ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
    await new Promise(r => ws.addEventListener('open', r));
    let nextId = 1;
    const pending = new Map();
    const cdp = (method, params = {}) => new Promise((res, rej) => { const id = nextId++; pending.set(id, { res, rej }); ws.send(J({ id, method, params })); });
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(J(m.error))) : p.res(m.result); return; }
      if (m.method === 'Network.requestWillBeSent') urls.push(m.params.request.url);
      if (m.method === 'Runtime.exceptionThrown') errors.push('exception: ' + J(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
      if (m.method === 'Log.entryAdded' && (m.params.entry.level === 'error' || m.params.entry.level === 'warning')) errors.push('log ' + m.params.entry.level + ': ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
      if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) errors.push('console.' + m.params.type + ': ' + J(m.params.args.map(a => a.value ?? a.description)));
      if (m.method === 'Page.javascriptDialogOpening') { errors.push('dialog: ' + m.params.message); cdp('Page.handleJavaScriptDialog', { accept: true }); }
    });
    const ev = async expr => {
      const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('evaluate failed: ' + expr + ' ' + J(r.exceptionDetails.exception?.description));
      return r.result.value;
    };
    const until = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return; await wait(50); } throw new Error('timed out: ' + expr); };
    await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable'); await cdp('Network.enable'); await cdp('DOM.enable');
    const c = {
      ev, until, reqs, items,
      open: async () => {
        reqs.length = 0;
        await cdp('Page.navigate', { url: origin + '/labels/designer' });
        await until('typeof App !== "undefined" && !!App.design && !!Editor.d && App.view === "print"');
        await wait(300);
      },
      openCable: async () => {
        reqs.length = 0;
        await cdp('Page.navigate', { url: origin + '/labels/cable' });
        await until('typeof Kit !== "undefined" && !!Kit.state.printer && !!document.querySelector("#rows [data-f=a]")');
        await wait(400);
      },
      posts: () => reqs.filter(r => r.m === 'POST' && r.u === '/pstprnt'),
      notice: id => ev(`(document.getElementById("kit-notice-${id}") || {}).textContent || ""`),
      model: () => ev('JSON.stringify({ stock: App.design.stock, name: App.design.name, elements: App.design.elements })'),
      editView: async () => { await ev('document.querySelector("#modeSwitch [data-view=editor]").click()'); await wait(300); },
      printView: async () => { await ev('document.querySelector("#modeSwitch [data-view=print]").click()'); await wait(200); },
      pick: async file => {
        const doc = await cdp('DOM.getDocument');
        const q = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#openFile' });
        await cdp('DOM.setFileInputFiles', { files: [path.join(TMP, file)], nodeId: q.nodeId });
        await wait(500);
      }
    };
    await (cfg.cable ? c.openCable() : c.open());
    await body(c);
  } catch (e) {
    check(title + ': ran to the end', false, String(e.message || e));
  }
  const known = e => /status of 404/.test(e) && /\/api\/store\//.test(e);
  const bad = errors.filter(e => !known(e) && !(cfg.expectLogErrors && /Failed to load resource/.test(e)));
  check(title + ': no console errors', bad.length === 0, bad.join(' | '));
  check(title + ': every request went to the stub bridge', urls.every(u => u.startsWith(origin + '/') || u.startsWith('data:') || u.startsWith('blob:')),
    urls.filter(u => !u.startsWith(origin + '/') && !u.startsWith('data:') && !u.startsWith('blob:')).join(' '));
  if (ws) ws.close();
  chrome.kill(); server.close(); await wait(200);
  rmSync(prof, { recursive: true, force: true });
}

const lastJob = c => { const p = c.posts(); return p.length ? p[p.length - 1].body : ''; };
// clicks Print and waits for that job to reach the stub bridge and for the page to report it
const printNow = async c => {
  const n = c.posts().length;
  await c.ev('$("#status").className = "status hidden"; $("#printBtn").click()');
  for (let t = 0; t < 160 && c.posts().length === n; t++) await wait(50);
  await c.until('document.querySelector("#status").classList.contains("ok")');
  return c.posts().length === n + 1;
};
const cableText = (c, a) => c.ev(`(() => { const i = $("#rows [data-f=a]"); i.value = ${J(a)}; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const cablePrint = async c => {
  const n = c.posts().length;
  await c.ev('$("#printBtn").click()');
  for (let t = 0; t < 160 && c.posts().length === n; t++) await wait(50);
  return c.posts().length === n + 1;
};
const bodyOf = job => job.slice(job.indexOf('^XZ') + 3);
// the data of the first ^GFA in a job, and its byte count: compressed data is much shorter than 2 hex digits a byte
const gfaOf = job => { const m = job.match(/\^GFA,(\d+),\d+,\d+,([^^]*)\^FS/); return m ? { bytes: +m[1], data: m[2] } : null; };
const noScript = async c => (await c.ev('window.__pwn === undefined')) && (await c.ev('document.querySelectorAll("img[src=x], [onerror], [onclick]").length')) === 0;
const preset = (tracking, extra = {}) => ({ id: 'roll', name: 'Roll', wMm: 48.8, lMm: 25.4, pitchMm: null, offsetMm: 0,
  settings: { darkness: null, speed: null, method: null, tracking }, ...extra });
const varBody = (id, name) => ({ version: 1, id, name, stock: { W: 576, H: 300, dpi: 300, feed: 'normal' }, elements: [
  { id: 'e1', type: 'text', isVar: true, varName: 'PRICE', varLabel: 'Price', format: 'num2', x: 1, y: 1, w: 200, h: 40 }] });
const typeRow = (c, v) => c.ev(`(() => { const i = $("#rows input.value"); i.value = ${J(v)}; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);

// 1. the Designer on a fresh bridge: save, reload, then no requests while idle; its job carries a compressed bitmap
await scenario('Designer: save, reload, idle, print', {}, async c => {
  await c.editView();
  await c.ev('(() => { Editor.d.elements[0].text = "Edited"; Editor.commit(); })()');
  await c.ev('document.querySelector("#saveBtn").click()');
  await c.until('!App.dirty');
  const puts = c.reqs.filter(r => r.m === 'PUT').map(r => r.u);
  check('Save writes the body, then the index', puts.length === 2 && /designs\/d-/.test(puts[0]) && /designs\/index$/.test(puts[1]), puts.join(', '));
  await c.open();
  const reads = c.reqs.filter(r => r.m === 'GET' && /\/api\/store\/designs/.test(r.u));
  check('reload reads the index and one body', reads.length === 2 && /designs\/index$/.test(reads[0].u) && /designs\/d-/.test(reads[1].u), reads.map(r => r.u).join(', '));
  const n1 = c.reqs.length;
  await wait(5000);
  check('no requests in 5 s of idle', c.reqs.length === n1, `${c.reqs.length - n1} more`);
  check('a print reaches the bridge', await printNow(c));
  const g = gfaOf(lastJob(c));
  check('the Designer sends a compressed ^GFA', !!g && g.data.length < g.bytes && /[,:G-Zg-z]/.test(g.data), g ? `${g.data.length} characters for ${g.bytes} bytes` : lastJob(c).slice(0, 80));
  check('with no preset the body carries ^MNY and no ^LL', /\^MNY\n\^FO0,0\^GFA/.test(lastJob(c)) && !/\^LL/.test(lastJob(c)), lastJob(c).slice(0, 80));
});

// 2. design files that try to run script
await scenario('Designer: hostile design files run no script', {}, async c => {
  await c.pick('hostile-locked.json');
  check('a string in "locked" is refused with a sentence', /Not a label design file/.test(await c.notice('designfile')), await c.notice('designfile'));
  await c.pick('proto.json');
  check('a file with __proto__ opens with its own defaults', JSON.parse(await c.model()).elements[0].locked === false, await c.model());
  await c.pick('hostile.json');
  await c.editView();
  await c.ev('saveDesign({ explicit: true })'); await c.until('!App.dirty');
  await c.ev('Editor.select([Editor.d.elements[0].id]); Editor.refreshAll()');
  await c.printView();
  await c.ev('openListView()'); await wait(400); await c.ev('$("#dlClose").click()');
  check('after opening, saving and listing the files, nothing ran', await noScript(c));
});

// 3. no store on the bridge: both pages print
await scenario('no store: both pages print', { store: 'absent' }, async c => {
  check('the Designer asks nothing of the store', c.reqs.filter(r => /api\/store/.test(r.u)).length === 0, c.reqs.map(r => r.u).join(', '));
  check('the store notice shows', /Saving is off/.test(await c.notice('store')), await c.notice('store'));
  check('the Designer prints', await printNow(c));
  await c.openCable();
  await cableText(c, 'NO STORE');
  check('the cable page prints', await cablePrint(c));
  check('and still nothing asked of the store', c.reqs.filter(r => /api\/store/.test(r.u)).length === 0, c.reqs.filter(r => /api\/store/.test(r.u)).map(r => r.u).join(', '));
});

// 4. media tracking and length by preset, from both pages
await scenario('a mark preset: ^MNM at the head, no ^MN in the body, on both pages', { items: { 'stocks/all': [preset('M')] } }, async c => {
  check('the Designer job has ^MNM at the head', (await printNow(c)) && lastJob(c).startsWith('^XA^MNM^XZ^XA\n'), lastJob(c).slice(0, 30));
  check('and no ^MN or ^LL in the body', !/\^MN|\^LL/.test(bodyOf(lastJob(c))), bodyOf(lastJob(c)).slice(0, 60));
  await c.openCable();
  await cableText(c, 'MARK');
  check('the cable job has ^MNM at the head', (await cablePrint(c)) && lastJob(c).startsWith('^XA^MNM^XZ^XA'), lastJob(c).slice(0, 30));
  check('and no ^MN or ^LL in the body', !/\^MN|\^LL/.test(bodyOf(lastJob(c))), bodyOf(lastJob(c)).slice(0, 60));
});
await scenario('a continuous preset: ^MNN at the head and ^LL in each body, on both pages', { items: { 'stocks/all': [preset('N')] } }, async c => {
  const H = await c.ev('labelDots(App.design).H');
  check('the Designer job has ^MNN at the head', (await printNow(c)) && lastJob(c).startsWith('^XA^MNN^XZ^XA\n'), lastJob(c).slice(0, 30));
  check(`and ^LL${H}, the design's length, in the body`, bodyOf(lastJob(c)).includes(`\n^LL${H}\n^FO0,0`), bodyOf(lastJob(c)).slice(0, 60));
  check('the send line names the length', (await c.ev('$("#sendLine").textContent')).includes(`^LL${H}`), await c.ev('$("#sendLine").textContent'));
  await c.openCable();
  await cableText(c, 'CONT');
  check('the cable job has ^MNN at the head', (await cablePrint(c)) && lastJob(c).startsWith('^XA^MNN^XZ^XA'), lastJob(c).slice(0, 30));
  // 20 mm at 11.8 dots/mm (the stub's 300 dpi reading) is 236 dots
  check('and ^LL236 in the body, after the home', bodyOf(lastJob(c)).includes('^LH0,0^LL236^FO0,0^GFA,'), bodyOf(lastJob(c)).slice(0, 60));
});
await scenario('no preset: ^MNY in the body, as before, on the cable page', { cable: true }, async c => {
  await cableText(c, 'PLAIN');
  check('the cable job has ^MNY where it always had', (await cablePrint(c)) && lastJob(c).includes('^LH0,0^MNY^FO0,0^GFA,') && !lastJob(c).includes('^LL'), lastJob(c).slice(0, 60));
});

// 5. closing a page: the pending write goes once, with keepalive
const dRows = { 'designs/dR': varBody('dR', 'Rows R'), 'designs/index': [{ id: 'dR', name: 'Rows R', dpi: 300, W: 576, H: 300, lastUsed: 9 }] };
await scenario('Designer: pagehide sends one keepalive PUT of the rows and no read', { items: dRows }, async c => {
  await c.ev('window.__ka = []; const f = window.fetch; window.fetch = (u, o) => { if (o && o.keepalive) window.__ka.push(o.method + " " + u); return f(u, o); }');
  await typeRow(c, '6.75');
  const before = c.reqs.length;
  await c.ev('window.dispatchEvent(new Event("pagehide"))');
  await wait(300);
  const after = c.reqs.slice(before).filter(r => /page-designer\/rows$/.test(r.u));
  check('exactly one PUT with keepalive, and no GET', J(await c.ev('window.__ka')) === '["PUT /api/store/page-designer/rows"]' && after.map(r => r.m).join() === 'PUT',
    after.map(r => r.m).join() + ' ' + J(await c.ev('window.__ka')));
});
await scenario('cable page: pagehide sends the pending settings and rows once each, with keepalive', { cable: true }, async c => {
  await c.ev('window.__ka = []; const f = window.fetch; window.fetch = (u, o) => { if (o && o.keepalive) window.__ka.push(o.method + " " + u); return f(u, o); }');
  await cableText(c, 'CLOSING');
  const before = c.reqs.length;
  await c.ev('window.dispatchEvent(new Event("pagehide"))');
  await wait(800);
  const ka = (await c.ev('window.__ka')).sort();
  check('one keepalive PUT of settings and one of rows', J(ka) === J(['PUT /api/store/page-cable/rows', 'PUT /api/store/page-cable/settings']), J(ka));
  check('and no other write after it, though the 500 ms timer has passed', c.reqs.slice(before).filter(r => r.m === 'PUT').length === 2,
    c.reqs.slice(before).map(r => r.m + ' ' + r.u).join(', '));
  check('the rows reached the store', /CLOSING/.test(c.items.get('page-cable/rows') || ''), c.items.get('page-cable/rows') || '');
});

console.log(`${checks} checks, ${fails} failures`);
rmSync(TMP, { recursive: true, force: true });
process.exit(fails ? 1 : 0);
