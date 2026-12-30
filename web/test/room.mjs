// Tests of playing together, with the real server and the real core: `node web/test/room.mjs [part ...]`. $CHROMIUM
// must be set, and the server run on port 20032 (server/run.sh 20032). A bad line in front of it takes port 20033.
//   --shots DIR   keep the screenshots there
// Parts, all by default: lobby, round, lost, refused, ar, feel.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rm, mkdtemp } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { Browser, line, until, sleep } from './tools.mjs';
import { renderTag, y4m, lookAt } from './render.mjs';
import * as M from '../js/mat.js';

process.removeAllListeners('warning');
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const here = dirname(fileURLToPath(import.meta.url)), at = process.argv.indexOf('--shots'), shotDir = at > 0 ? process.argv[at + 1] : null;
const parts = process.argv.slice(2).filter((a, i, l) => a !== '--shots' && l[i - 1] !== '--shots'), wanted = p => !parts.length || parts.includes(p);
const PORT = +process.env.SERVER_PORT || 20032, LINE = +process.env.LINE_PORT || 20033, D = Math.PI / 180;
const URLS = `https://localhost:${PORT}/`, BAD = `https://localhost:${LINE}/`;
let failed = 0, browser, bad;
const test = async (part, name, f) => {
  if (!wanted(part)) return;
  const t = Date.now();
  try { await f(); console.log(`ok   ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
  Object.assign(bad, { delay: 0, late: 0, closed: false, mute: false });
  await browser.tidy();
};
// Hears what the page and the core tell each other. me: the own slot; view: the last one read.
const spy = `(() => { const start = WebAssembly.instantiate, log = window.__gm = { me: -1, view: null, loads: 0 };
  WebAssembly.instantiate = async (...a) => { const r = await start.apply(WebAssembly, a), e = r.instance.exports; if (!e.gm_open) return r; const x = { ...e };
    x.gm_input = (h, s, ...i) => { log.me = s; log.input = i; return e.gm_input(h, s, ...i); };
    x.gm_load = (...i) => { log.loads++; return e.gm_load(...i); };
    x.gm_view = (h, p, n) => { const k = e.gm_view(h, p, n); log.view = Array.from(new Float32Array(e.memory.buffer, p, n)); return k; };
    return { instance: { exports: x } }; }; })();`;
const remember = o => Object.entries(o).map(([k, v]) => `localStorage.getItem('ar-ena.${k}') || localStorage.setItem('ar-ena.${k}', ${JSON.stringify(JSON.stringify(v))});`).join('');
const open = (o = {}, { base = URLS, q = '', inject = [], ...size } = {}) => browser.page(base + q, { inject: [spy, remember({ way: 'flat', ...o }), ...inject], ...size });
const code = p => until('a code', async () => { const c = await p.text('roomCode'); return /^[A-Z2-9]{4}$/.test(c) && await p.shown('lobby') && c; });
const create = async p => { await until('the button', () => p.eval(`!document.getElementById('together').disabled`)); await p.click('together'); return code(p); };
const tab = (p, t) => p.eval(`(() => { const b = document.querySelector('[data-tab=${t}]'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); })()`);
const view = p => p.eval('__gm.view'), slot = p => p.eval('__gm.me'), phase = async p => (await view(p))[1], own = async p => { const v = await view(p), s = 16 + 16 * await slot(p); return v.slice(s, s + 16); };
const is = (p, want) => until('phase ' + want, async () => (await phase(p)) === want, 25000);
const count = p => p.text('peopleCount');
const shot = async (p, name) => { if (shotDir) await writeFile(join(shotDir, name + '.png'), await p.shot()); };
const both = async (p, name) => { await shot(p, name); await p.screen(915, 412, 90); await sleep(300); await shot(p, name + '-wide'); await p.screen(412, 915, 0); await sleep(100); };
const quiet = (...pages) => pages.forEach(p => assert.deepEqual(p.errors.filter(e => !/WebSocket|ERR_/.test(e)), []));
const set = (p, id, v, kind = 'input') => p.eval(`(() => { const e = document.getElementById('${id}'); e.value = '${v}'; e.dispatchEvent(new Event('${kind}')); })()`);
const press = (p, kind, x, y, id = 5) => p.eval(`document.getElementById('pad').dispatchEvent(new PointerEvent('pointer${kind}', { clientX: ${x}, clientY: ${y}, pointerId: ${id} }))`);
const names = p => p.eval(`[...document.querySelectorAll('#people span')].map(e => e.textContent)`);

const TAG = 0.045, W = 1280, H = 720, KNOWN = { fx: 0.78 * W, fy: 0.78 * W, cx: W / 2, cy: H / 2 }, VIEW = lookAt([0.005, 0, 0.004], 0.42, 52 * D, 25 * D, 4 * D);
const bits = (await WebAssembly.instantiate(await readFile(join(here, '../wasm/track.wasm')), {})).instance.exports.trk_tag_bits(0) >>> 0;
const dir = await mkdtemp(join(tmpdir(), 'ar-ena-clips-')), frame = renderTag(VIEW, KNOWN, W, H, bits, TAG), started = Date.now();
await writeFile(join(dir, 'tag.y4m'), y4m([frame, frame], W, H));
if (shotDir) await mkdir(shotDir, { recursive: true });
bad = await line(LINE, PORT);
browser = await Browser.open(['--ignore-certificate-errors', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${join(dir, 'tag.y4m')}`]);

const run = async () => {
await test('lobby', 'names are cut between signs, not inside', async () => { // in the browser: this Node breaks on Intl.Segmenter
  const p = await open(), names = [['Anna', 5], ['Annabella', 5], ['Ann Bella', 5], ['a👨‍👩‍👧b', 4], ['ne\u0301e\u0301e', 4]];
  const cuts = await p.eval(`import('./js/labels.js').then(({ cut }) => ${JSON.stringify(names)}.map(([t, n]) => cut(t, x => Array.from(x).length <= n)))`);
  assert.deepEqual(cuts, ['Anna', 'Anna…', 'Ann…', 'a…', 'ne\u0301…']);
});

await test('lobby', 'two phones by code and by link: names, skins, sizes, bots and lives arrive at the other', async () => {
  const evil = '<img src=x>', a = await open({ name: evil, color: 0, pattern: 7, size: 30 });
  const c = await create(a);
  assert.match(await a.eval('location.search'), new RegExp('room=' + c));
  assert.ok(await a.eval(`document.getElementById('startRound').disabled`), 'nobody to play with yet');
  assert.match(await a.text('waiting'), /Waiting for others/);
  // By code, typed in small letters with a space; the same colour as the host.
  const b = await open({ name: 'اسم طويل جداً 日本', color: 0, pattern: 3 });
  await until('ready', () => b.eval(`!document.getElementById('together').disabled`));
  await shot(b, 'start');
  await set(b, 'joinCode', c.slice(0, 2).toLowerCase() + ' ' + c.slice(2).toLowerCase());
  await b.click('join');
  assert.equal(await code(b), c);
  // By link: one tap.
  const d = await open({ name: '🐙さかな👨‍👩‍👧', color: 5, pattern: 14 }, { q: '?room=' + c });
  await until('ready', () => d.eval(`!document.getElementById('join').disabled`));
  await d.click('join');
  await until('three everywhere', async () => (await Promise.all([a, b, d].map(count))).every(n => n === '3'));
  await until('dropping in, seen by the others', async () => (await view(a))[7] > 0);
  await shot(a, 'lobby-drop');
  await until('all landed', async () => (await view(a))[7] === 0);
  await both(a, 'lobby-host'); await both(b, 'lobby-guest');
  await tab(b, 'people');
  assert.deepEqual(await names(b), [evil, 'اسم طويل جداً 日本'.slice(0, 16), '🐙さかな👨‍👩‍👧'.replace(/\u200d/g, '')].map((n, i) => (i ? n : evil)));
  assert.equal(await b.eval(`document.querySelectorAll('#ar img').length`), 0, 'a name is no HTML');
  await both(b, 'people');
  assert.equal(await b.text('waiting'), 'Waiting for ' + evil);
  assert.equal(await b.shown('startRound'), false);
  // The host's colour was gone, so the next free one came; the host's is marked.
  await tab(b, 'skin');
  const cells = () => b.eval(`[...document.querySelectorAll('#colors button')].map(e => [e.disabled, e.getAttribute('aria-pressed'), e.getAttribute('aria-label')])`);
  assert.deepEqual((await cells()).slice(0, 2), [[true, 'false', 'lime, taken by ' + evil], [false, 'true', 'violet']]);
  await both(b, 'skin');
  await b.eval(`document.querySelectorAll('#colors button')[8].click(); document.querySelectorAll('#patterns button')[12].click()`);
  await tab(d, 'skin');
  await until('the choice at the others', () => d.eval(`document.querySelectorAll('#colors button')[8].disabled && !document.querySelectorAll('#colors button')[1].disabled`));
  await until('and here', async () => (await cells())[8][1] === 'true');
  assert.equal(await b.eval(`localStorage.getItem('ar-ena.color') + localStorage.getItem('ar-ena.pattern')`), '812');
  // Size: the host's own remembered one from the start, then the slider; it arrives while it moves.
  const facts = p => p.text('facts'), width = () => a.eval(`document.getElementById('arenaX').nextElementSibling.textContent`);
  await tab(b, 'people'); await tab(a, 'arena');
  await until('30 cm', async () => (await facts(b)).startsWith('Arena 30 x 30 cm'));
  for (let cm = 31; cm <= 62; cm++) { await set(a, 'arenaX', cm); await sleep(16); }
  assert.equal(await width(), '62 cm');
  await until('62 cm', async () => (await facts(b)).startsWith('Arena 30 x 30 cm in a play area of 62 x 30 cm'));
  await sleep(400);
  assert.equal(await width(), '62 cm', 'no echo moves it back');
  await b.click('menu');
  assert.ok(/^The arena is 30 x 30 cm in a play area of 62 x 30 cm/.test(await b.text('menuSize')) && !(await b.shown('menuArena')));
  assert.equal(await b.text('ruled'), evil + ' sets the sizes, for everybody.');
  assert.equal(await b.shown('tuneOpen'), false);
  await b.click('close');
  // Bots and lives.
  await tab(a, 'game');
  await a.click('roomMore'); await a.click('roomMore'); await a.click('livesMore');
  await a.eval(`document.querySelectorAll('#roomLevels button')[2].click()`);
  await until('bots and lives at the other', async () => (await facts(b)).includes('4 lives') && (await count(b)) === '5');
  await until('level', () => b.eval(`[...document.querySelectorAll('#people small')].filter(e => e.textContent === 'hard').length === 2`));
  await sleep(1300);
  await both(a, 'round-panel');
  const v = await view(b);
  assert.ok([0, 1, 2, 3, 4].every(i => v[16 + i * 16 + 2] === 4), 'lives over the balls');
  // The balls roll under the thumb, with a panel open.
  const before = await own(b);
  await press(b, 'down', 100, 700); await press(b, 'move', 100, 640);
  await until('rolling', async () => { const o = await own(b); return Math.hypot(o[4] - before[4], o[6] - before[6]) > 0.2; });
  await press(b, 'up', 100, 640);
  quiet(a, b, d);
});

await test('round', 'start, round, winner on both, back to the lobby, again, somebody who comes late, host leaves', async () => {
  const a = await open({ name: 'Ada' }), c = await create(a), b = await open({ name: 'Bo', color: 3 }, { q: `?try&room=${c}` });
  await until('both', async () => (await count(a)) === '2');
  await tab(a, 'game'); await a.click('livesFewer'); await a.click('livesFewer');
  assert.equal(await a.text('roomLives'), '1 life');
  await sleep(1300);
  await a.click('startRound');
  await Promise.all([is(a, 1), is(b, 1)]);
  await until('the lobby is gone', async () => !(await b.shown('lobby')) && !(await a.shown('lobby')));
  const d = await open({ name: 'Late', color: 4 }, { q: `?try&room=${c}` });
  await is(a, 2);
  await until('told', async () => /You watch this round/.test(await d.text('small')));
  await shot(d, 'watching');
  await until('no controls', () => d.eval(`document.getElementById('pad').classList.contains('off')`), 5000);
  // Bo rolls off.
  const off = async p => { const o = await own(p), l = Math.hypot(o[4], o[6]); await press(p, 'down', 100, 700); await press(p, 'move', 100 + 50 * o[4] / l, 700 + 50 * o[6] / l); };
  await off(b);
  await is(a, 3); await press(b, 'up', 100, 640);
  for (const p of [a, b, d]) await until('the result', () => p.shown('card'));
  assert.deepEqual(await Promise.all([a, b, d].map(p => p.text('title'))), ['You win!', 'Ada wins', 'Ada wins']);
  assert.match(await b.text('place'), /^Place 2 of 2\. Waiting for Ada$/);
  assert.ok(await a.shown('go') && await a.shown('toLobby') && !(await b.shown('go')) && !(await b.shown('toLobby')));
  await both(a, 'result-host'); await shot(b, 'result-guest');
  await a.click('toLobby');
  await until('the lobby', async () => (await b.shown('lobby')) && !(await b.shown('card')), 2500);
  assert.equal(await b.text('lastResult'), 'Ada wins');
  await until('it can be read a while', async () => (await view(b))[7] === 0);
  await shot(b, 'lobby-after');
  assert.equal(await a.text('startRound'), 'Again');
  await a.click('startRound'); // all three now
  await is(d, 2);
  assert.ok((await own(d))[2] === 1 && !/watch/.test(await d.text('small')));
  await off(b); await off(d);
  await is(a, 3);
  await until('the card', () => a.shown('go'));
  await a.click('go');
  await is(b, 1);
  await is(b, 2);
  // The host leaves; the next one has the rights after 5 seconds, and the round panel.
  await a.click('menu'); await a.click('leave');
  assert.ok(await a.shown('start'));
  assert.equal(await a.eval('location.search'), '');
  await off(b); await off(d);
  await is(b, 0);
  await until('Bo is the host', () => b.shown('startRound'), 9000);
  await until('Late waits for Bo', async () => (await d.text('waiting')) === 'Waiting for Bo');
  // Ada comes back to her place with her code, still written there.
  await a.click('join');
  await code(a);
  await until('three again', async () => (await count(b)) === '3');
  quiet(a, b, d);
});

await test('lost', 'connection cut, silent, gone for long; screen off and on; page loaded again: the same place', async () => {
  const a = await open({ name: 'Ada' }), c = await create(a), b = await open({ name: 'Bo', color: 3 }, { base: BAD, q: `?try&room=${c}` });
  await until('both', async () => (await count(a)) === '2');
  await sleep(1300);
  await a.click('startRound');
  await is(b, 2);
  const mine = await slot(b), loads = () => b.eval('__gm.loads'), goesOn = async (what, ms) => { const n = await loads(); await until(what, async () => (await loads()) > n + 10, ms); assert.equal(await slot(b), mine); assert.equal(await b.shown('note'), false); };
  await until('states', async () => (await loads()) > 10);
  bad.cut();
  await goesOn('back after a cut', 6000);
  bad.closed = true; bad.cut();
  await until('said so', async () => /Connection lost/.test(await b.text('small')));
  await shot(b, 'connection-lost');
  await sleep(4000);
  bad.closed = false;
  await goesOn('back after 4 seconds', 6000);
  assert.equal(await b.text('small'), '');
  bad.mute = true; // the line is up, but nothing comes through
  await until('noticed', async () => /Connection lost/.test(await b.text('small')), 6000);
  bad.mute = false;
  await goesOn('back after silence', 8000);
  // Screen off: the page stands still and the connection dies unnoticed.
  const hide = on => b.eval(`(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: ${on} }); document.dispatchEvent(new Event('visibilitychange')); })()`);
  await press(b, 'down', 100, 700); await press(b, 'move', 100, 690);
  await hide(true);
  bad.closed = true; bad.cut();
  await sleep(3000);
  bad.closed = false;
  await hide(false);
  await goesOn('back after the screen was off', 6000);
  await press(b, 'up', 100, 690);
  await b.call('Page.reload');
  await until('loaded', async () => b.eval('__gm.loads > 10').catch(() => false), 12000);
  assert.equal(await slot(b), mine);
  assert.equal(await a.text('peopleCount'), '2');
  quiet(a, b);
  // Too long: plain words and a way back.
  bad.closed = true; bad.cut();
  await until('given up', () => b.shown('note'), 25000);
  assert.match(await b.text('noteText'), /connection was gone/);
  await shot(b, 'connection-gone');
  bad.closed = false;
  await b.eval(`document.querySelector('#noteButtons button').click()`);
  await code(b).catch(async e => { if (!(await b.shown('small'))) throw e; });
});

await test('refused', 'no such game, full, other version, no server: plain words and a way back', async () => {
  const said = async (p, words) => { await until('the words', () => p.shown('note'), 12000); assert.match(await p.text('noteText'), words); await p.eval(`[...document.querySelectorAll('#noteButtons button')].pop().click()`); assert.ok(await p.shown('start')); };
  const a = await open({}, { q: '?try&room=ZZZZ' });
  await until('note', () => a.shown('note'));
  await shot(a, 'refused');
  await said(a, /no game with the code ZZZZ/);
  const c = await create(a), others = [];
  for (let i = 0; i < 15; i++) {
    const w = new WebSocket(`wss://localhost:${PORT}/api/play?room=${c}`);
    others.push(w);
    await new Promise((ok, no) => { w.onopen = () => { w.send(Buffer.concat([Buffer.of(1), Buffer.from(JSON.stringify({ v: 5, name: ['Ω' + i, 'محمد', '名前が長い人ですよ', 'WWWWWWWWWWWWWWWW'][i % 4], color: i, pattern: i, token: '' }))])); ok(); }; w.onerror = no; });
  }
  await until('16', async () => (await count(a)) === '16');
  await sleep(1500);
  await both(a, 'sixteen');
  await tab(a, 'people'); await sleep(200); await both(a, 'sixteen-people');
  const b = await open({}, { q: '?try&room=' + c });
  await said(b, /full: 16 people/);
  others.forEach(w => w.close());
  const old = await open({}, { q: '?try&room=' + c, inject: [`(() => { const s = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { if (d[0] === 1) d = new TextEncoder().encode('\\x01{"v":7}'); s.call(this, d); }; })();`] });
  await said(old, /older or newer/);
  const n = await open({}, { inject: ['(() => { const W = WebSocket; window.WebSocket = function () { return new W("wss://localhost:1/"); }; })()'] }); // as on GitHub Pages
  await until('ready', () => n.eval(`!document.getElementById('together').disabled`));
  await n.click('together');
  await said(n, /can’t be reached/);
});

const arena = p => p.eval(`(() => { const f = window.__fake; return f.poses.length; })()`);
await test('ar', 'camera and WebXR in one room: sizes of arena and tracker change without losing the arena; Continue after the AR view closed', async () => {
  const [trackSpy, fakeXr] = await Promise.all(['spy.js', 'fake-xr.js'].map(f => readFile(join(here, f), 'utf8')));
  const a = await open({ name: 'Cam', way: 'auto', tag: 45 }, { inject: [trackSpy] }), c = await create(a);
  await until('the arena', () => a.eval(`document.getElementById('ar').classList.contains('arena')`), 15000);
  const centre = [0.2, -0.6, -0.4], table = Array.from(M.mul(M.poseOf([0, 0, 0, 1], centre), M.rotY(0.6))), k = { fx: 380, fy: 380, cx: 213, cy: 446 };
  const conf = { tagBits: bits, tag: TAG, table, views: [lookAt(centre, 0.45, 55 * D, 0.6)], projection: Array.from(M.projection(k, { x: 0, y: 0, w: 412, h: 915 })), image: { w: 720, h: 1600 }, shift: 0, hit: null, noise: 1 };
  const x = await open({ name: 'Xara', way: 'auto', color: 6, tag: 99 }, { q: '?room=' + c, inject: [trackSpy, renderTag.toString(), `window.__xr = ${JSON.stringify(conf)};`, fakeXr] });
  await until('ready', () => x.eval(`!document.getElementById('join').disabled`));
  await x.click('join');
  await until('both arenas', async () => (await count(x)) === '2' && x.eval(`document.getElementById('ar').classList.contains('arena')`), 15000);
  const tag = p => p.eval('__fake.last.tag * 1000');
  await until('the room\'s tracker size', async () => Math.round(await tag(x)) === 45);
  await sleep(1500);
  await both(a, 'camera-lobby'); await shot(x, 'xr-lobby');
  // While all changes nobody loses the arena: the class goes the moment there is none.
  const watch = p => p.eval(`(() => { window.__lost = 0; const ar = document.getElementById('ar'); new MutationObserver(() => { if (!ar.classList.contains('arena')) window.__lost++; }).observe(ar, { attributes: true }); })()`);
  await Promise.all([watch(a), watch(x)]);
  await tab(a, 'arena');
  for (const cm of [12, 80, 40]) { await set(a, 'arenaX', cm); await sleep(400); }
  await shot(a, 'camera-size-40');
  await a.click('menu');
  await set(a, 'tag', 60, 'change');
  await until('60 mm in both', async () => Math.round(await tag(a)) === 60 && Math.round(await tag(x)) === 60);
  await sleep(2500);
  await shot(x, 'xr-tag-60');
  await set(a, 'tag', 45, 'change');
  await until('45 mm in both', async () => Math.round(await tag(a)) === 45 && Math.round(await tag(x)) === 45);
  await sleep(2500);
  assert.deepEqual([await a.eval('__lost'), await x.eval('__lost')], [0, 0], 'arena lost');
  await a.click('close');
  // The screen is locked: the AR view ends, the place stays, and Continue goes on.
  const mine = await slot(x);
  await x.eval('__xr.session.end()');
  await until('the message', async () => /closed/.test(await x.text('noteText')) && x.shown('note'));
  await sleep(2500);
  const [px, py] = await x.eval(`(() => { const r = document.querySelector('#noteButtons button.main').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await x.tap(px, py);
  await until('the arena again', () => x.eval(`document.getElementById('ar').classList.contains('arena') && document.getElementById('note').hidden`), 12000);
  const n = await x.eval('__gm.loads');
  await until('states', async () => (await x.eval('__gm.loads')) > n + 10);
  assert.equal(await slot(x), mine); assert.equal(await count(a), '2');
  await a.click('startRound');
  await is(x, 2);
  await shot(a, 'camera-play'); await shot(x, 'xr-play');
  quiet(a, x);
});

await test('feel', 'own ball answers the thumb at once, on lines of 5, 30 and 60 ms each way; telemetry', async () => {
  const a = await open({ name: 'Ada', way: 'flat' }, { base: BAD }), c = await create(a);
  await until('landed', async () => (await view(a))[7] === 0 && (await own(a))[14] === 1);
  for (const delay of [5, 30, 60]) {
    bad.delay = delay;
    await sleep(3500);
    // Pictures until the drawn speed of the own ball follows the thumb: read from the core right after each picture.
    const r = await a.eval(`new Promise(done => { const s = 16 + 16 * __gm.me, pad = document.getElementById('pad'), v0 = __gm.view[s + 7], z0 = __gm.view[s + 9], dir = __gm.view[s + 6] > 0 ? -1 : 1;
      const t0 = performance.now(); let n = 0;
      pad.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 700, pointerId: 9 })); pad.dispatchEvent(new PointerEvent('pointermove', { clientX: 100, clientY: 700 + 50 * dir, pointerId: 9 }));
      const go = () => { n++; if (Math.abs(__gm.view[s + 9] - z0) > 0.02 || n > 100) { pad.dispatchEvent(new PointerEvent('pointerup', { clientX: 100, clientY: 700, pointerId: 9 })); done([n, performance.now() - t0]); } else requestAnimationFrame(go); }; requestAnimationFrame(go); })`);
    console.log(`     ${delay} ms each way: moves after ${r[0]} pictures, ${r[1].toFixed(0)} ms`);
    assert.ok(r[1] < 2 * delay || r[0] <= 3, 'waited for the server');
  }
  bad.delay = 0;
  const metrics = await a.eval(`new Promise(done => { const f = window.fetch; window.fetch = (u, o) => { if (String(u).includes('telemetry')) { const m = JSON.parse(o.body); if (m.m.ping_ms !== undefined) done(m); } return f(u, o); }; })`);
  for (const n of ['ping_ms', 'state_gap_ms_p95', 'correction_mm_p95', 'reconnects', 'room_players']) assert.equal(typeof metrics.m[n], 'number', n);
  assert.equal(metrics.mode, 'flat'); assert.equal(metrics.m.room_players, 1);
  quiet(a);
});
};
try { await run(); } finally { await browser.close(); bad.close(); await rm(dir, { recursive: true, force: true }); }
console.log(`${failed ? failed + ' failed' : 'all passed'} in ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
