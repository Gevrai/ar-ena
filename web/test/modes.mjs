// Tests of choosing a minigame and an arena, and of king of the hill on the screen: `node web/test/modes.mjs [part ...]
// [--shots DIR]`. $CHROMIUM must be set. PORT (20031) for the files; the parts room and version need the server on
// SERVER_PORT (20032).
// Parts, all by default: sides, solo, view, missing, room, figures, version, phone.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rm, mkdtemp, cp } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { serve, Browser, readPng, until, sleep } from './tools.mjs';
import { renderTag, y4m, lookAt, pixel } from './render.mjs';
import * as M from '../js/mat.js';
import { withLength, withWidth, ownSize } from '../js/sides.js';
import { LocalGame, floorAt, inside, THINGS } from '../js/game.js';


globalThis.window = { addEventListener() {} }; // net.js listens for errors
const { placeOf } = await import('../js/play.js');
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
process.removeAllListeners('warning');
const here = dirname(fileURLToPath(import.meta.url)), at = process.argv.indexOf('--shots'), shotDir = at > 0 ? process.argv[at + 1] : null, D = Math.PI / 180;
const parts = process.argv.slice(2).filter((a, i, l) => a !== '--shots' && l[i - 1] !== '--shots'), wanted = p => !parts.length || parts.includes(p);
const PORT = +process.env.PORT || 20031, FILES = `http://localhost:${PORT}/`, SERVER = `https://localhost:${+process.env.SERVER_PORT || 20032}/`;
let failed = 0;
const TAG = 0.045, W = 1280, H = 720, KNOWN = { fx: 0.78 * W, fy: 0.78 * W, cx: W / 2, cy: H / 2 }, VIEW = lookAt([0.005, 0, 0.004], 0.5, 58 * D, 0, 0);
const bits = (await WebAssembly.instantiate(await readFile(join(here, '../wasm/track.wasm')), {})).instance.exports.trk_tag_bits(0) >>> 0;
const dir = await mkdtemp(join(tmpdir(), 'ar-ena-clips-')), clip = renderTag(VIEW, KNOWN, W, H, bits, TAG);
await writeFile(join(dir, 'tag.y4m'), y4m([clip, clip], W, H));
if (shotDir) await mkdir(shotDir, { recursive: true });
const LESS = join(dir, 'less'); // the page without the hill's module, as if somebody had deleted it
const files = await serve(name => (name === 'less' ? LESS : join(here, '..')), PORT, join(here, '../wasm/track.wasm'));
const browser = await Browser.open(['--ignore-certificate-errors', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${join(dir, 'tag.y4m')}`]);
browser.pages = [];
const test = async (part, name, f) => {
  if (!wanted(part)) return;
  const t = Date.now();
  try { await f(); console.log(`ok   ${name} (${Date.now() - t} ms)`); } catch (e) {
    failed++;
    for (const [i, p] of browser.pages.entries()) if (shotDir) await p.shot().then(b => writeFile(join(shotDir, `failed-${part}-${i}.png`), b)).catch(() => {});
    console.log(`FAIL ${name}\n     ${e.stack}`);
    browser.pages.forEach(p => p.errors.length && console.log('     the page: ' + p.errors.slice(0, 3).join('\n     ')));
  }
  browser.pages = [];
  await browser.tidy();
};
// Hears what the page and the core tell each other: the last view, things, scores and phones, and the shapes asked for.
const spy = `(() => { const start = WebAssembly.instantiate, log = window.__gm = { me: -1, view: null, things: [], scores: [], loads: 0, input: null };
  WebAssembly.instantiate = async (...a) => { const r = await start.apply(WebAssembly, a), e = r.instance.exports; if (!e.gm_open) return r; const x = { ...e };
    x.gm_input = (h, s, ...i) => { log.me = s; log.input = i; return e.gm_input(h, s, ...i); };
    x.gm_load = (...i) => { log.loads++; return e.gm_load(...i); };
    x.gm_view = (h, p, n) => { const k = e.gm_view(h, p, n); log.view = Array.from(new Float32Array(e.memory.buffer, p, n)); return k; };
    x.gm_things = (h, p, n) => { const k = e.gm_things(h, p, n); log.things = Array.from(new Float32Array(e.memory.buffer, p, k * 12)); return k; };
    x.gm_scores = (h, p, n) => { const k = e.gm_scores(h, p, n); log.scores = Array.from(new Float32Array(e.memory.buffer, p, 17)); return k; };
    return { instance: { exports: x } }; };
  // How many balls the last picture had: three more for the figure of each other phone.
  const draw = WebGL2RenderingContext.prototype.drawArraysInstanced; WebGL2RenderingContext.prototype.drawArraysInstanced = function (m, a, n, k) { if (n === 1320) log.drawn = k; draw.call(this, m, a, n, k); };
  const say = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { if (d.byteLength === 40) log.placed = (log.placed || 0) + 1; say.call(this, d); }; })();`;
const remember = o => Object.entries(o).map(([k, v]) => `localStorage.getItem('ar-ena.${k}') || localStorage.setItem('ar-ena.${k}', ${JSON.stringify(JSON.stringify(v))});`).join('');
const open = async (url, o = {}, { inject = [], ...size } = {}) => {
  const p = await browser.page('about:blank', { inject: [spy, `if (location.host) { ${remember({ way: 'flat', ...o })} }`, ...inject], ...size });
  browser.pages.push(p);
  await p.call('Page.navigate', { url });
  await until('ready', () => p.eval(`!document.getElementById('together').disabled`).catch(() => false));
  return p;
};
const shot = async (p, name) => { const b = await p.shot(); if (shotDir) await writeFile(join(shotDir, name + '.png'), b); return readPng(b); };
const turned = async (p, name) => { await shot(p, name); await p.screen(740, 360, 90); await sleep(400); await shot(p, name + '-wide'); await p.screen(412, 915, 0); await sleep(200); };
const quiet = (...pages) => pages.forEach(p => assert.deepEqual(p.errors.filter(e => !/WebSocket|ERR_|api\/live|404|peerjs/.test(e)), []));
const view = p => p.eval('__gm.view'), things = p => p.eval('__gm.things'), phase = async p => (await view(p))?.[1];
const own = async p => { const v = await view(p), s = 16 + 16 * await p.eval('__gm.me'); return v.slice(s, s + 16); };
const is = (p, want, ms = 25000) => until('phase ' + want, async () => (await phase(p)) === want, ms);
const set = (p, id, v) => p.eval(`(() => { const e = document.getElementById('${id}'); e.value = '${v}'; e.dispatchEvent(new Event('input')); })()`);
const mode = (p, n, box = 'soloGames') => p.eval(`document.querySelector('#${box} [data-mode="${n}"]').click()`);
const pressed = (p, id) => p.eval(`document.getElementById('${id}').getAttribute('aria-pressed') === 'true'`);
const near = (a, b, e, what) => assert.ok(Math.abs(a - b) <= e, `${what}: ${a} instead of ${b}`);
const tab = (p, t) => p.eval(`(() => { const b = document.querySelector('[data-tab=${t}]'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); })()`);
// The thumb: to a place on the table, seen by a camera that stands at the front edge (without AR).
const thumb = (p, kind, x = 0, z = 0) => p.eval(`document.getElementById('pad').dispatchEvent(new PointerEvent('pointer${kind}', { clientX: ${100 + 52 * x}, clientY: ${700 + 52 * z}, pointerId: 5 }))`);
const poke = (p, id) => p.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(), o = { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 77 }, d = document.getElementById('pad'); d.dispatchEvent(new PointerEvent('pointerdown', o)); d.dispatchEvent(new PointerEvent('pointerup', o)); })()`);
// Runs to the hill and jumps onto it, as a player would, inside the page: a picture is the only clock.
const climb = (p, ms = 20000) => p.eval(`new Promise(done => {
  const pad = document.getElementById('pad'), put = (kind, x, z) => pad.dispatchEvent(new PointerEvent('pointer' + kind, { clientX: 100 + 50 * x, clientY: 600 + 50 * z, pointerId: 6 })), stick = document.getElementById('stick');
  const jump = () => { const r = document.getElementById('jumpButton').getBoundingClientRect(), o = { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 78 }; pad.dispatchEvent(new PointerEvent('pointerdown', o)); pad.dispatchEvent(new PointerEvent('pointerup', o)); };
  const end = performance.now() + ${ms}; put('down', 0, 0);
  const go = () => {
    const v = __gm.view, s = 16 + 16 * __gm.me, h = __gm.things, r = v[5], on = Math.hypot(v[s + 4] - h[2], v[s + 6] - h[4]) < h[5] && v[s + 5] > 2 * h[6] + r * 0.9 && v[s + 5] < 2 * h[6] + r * 1.1;
    if (on || performance.now() > end || v[1] === 3) { put('up', 0, 0); done(on); return; }
    const dx = h[2] - v[s + 4] - v[s + 7] * 0.25, dz = h[4] - v[s + 6] - v[s + 9] * 0.25, l = Math.hypot(dx, dz) || 1, k = Math.min(1, l * 4), m = new DOMMatrix(getComputedStyle(stick).transform);
    pad.dispatchEvent(new PointerEvent('pointermove', { clientX: m.e + 50 * dx / l * k, clientY: m.f + 50 * dz / l * k, pointerId: 6 }));
    const gap = Math.hypot(h[2] - v[s + 4], h[4] - v[s + 6]) - h[5] - r;
    if (gap < 0.12 && v[s + 5] < r * 1.1 && Math.hypot(h[2] - v[s + 4], h[4] - v[s + 6]) > h[5] * 0.8) jump();
    requestAnimationFrame(go);
  };
  requestAnimationFrame(go); })`);

const run = async () => {
await test('sides', 'sides, shapes and the ground under a ball: the page counts as the core and the room', async () => {
  assert.deepEqual(withLength({ width_cm: 24 }, 150), { length_cm: 150, width_cm: 50 });
  assert.deepEqual(withLength({ width_cm: 40 }, 20), { length_cm: 20, width_cm: 20 });
  assert.deepEqual(withWidth({ length_cm: 90 }, 12), { width_cm: 12, length_cm: 36 });
  assert.deepEqual(withWidth({ length_cm: 30 }, 60), { width_cm: 60, length_cm: 60 });
  for (let l = 12; l <= 150; l++) { const s = withLength({ width_cm: 12 }, l); assert.ok(s.width_cm >= 12 && s.width_cm <= l && l <= 3 * s.width_cm); }
  assert.deepEqual(ownSize({ long: 2.5, corner: 0.3 }), { width_cm: 24, length_cm: 60, corners: 0.3 });
  near(inside(0.95, 1.95, 1, 2, 1), 1 - Math.hypot(0.95, 0.95), 1e-9, 'in a round corner'); near(inside(0.95, 0, 1, 2, 0.1), 0.05, 1e-9, 'at a side');
  { // the place of the phone: 40 cm up and 30 cm in front of the middle, looking there
    const z = Math.atan2(0.4, 0.3), p = placeOf(lookAt([0, 0, 0], 0.5, z, 0, 0), 0.12);
    [0, 0.4 / 0.12 - 0.1, 0.3 / 0.12, 0, -0.8, -0.6].forEach((v, i) => near(p[i], v, 1e-6, 'place ' + i));
  }
  const g = new LocalGame((await WebAssembly.instantiate(await readFile(join(here, '../wasm/game.wasm')), {})).instance.exports);
  for (const m of g.modes) for (const k of ['key', 'name', 'help', 'options', 'controls', 'score']) assert.ok(k in m, `${m.key} lacks ${k}`);
  g.choose({ mode: 1, option: 1, shape: [2, 0.5] });
  assert.equal(g.start(3, 3), true);
  let t = 0, most = 0, heights = new Set();
  for (; t < 40000; t += 16) { const v = g.view(t); for (let i = 0; i < 4; i++) { const s = 16 + i * 16, h = v[s + 5] - v[5] - floorAt(v, v[s + 4], v[s + 6]); if (v[s + 3] === 1) most = Math.max(most, -h); } heights.add(v[THINGS + 1 + 6].toFixed(3)); }
  assert.equal(g.about.key, 'hill'); assert.equal(g.scores.length, 17); assert.ok(g.scores[16] > 0);
  assert.ok(most < 0.06, 'a ball in the ground by ' + most);
  assert.ok(heights.size > 40, `the hill sinks and rises smoothly: ${heights.size} heights`);
});

await test('solo', 'alone: minigame, variant, sides and corners; the arena follows the slider; kept for the next time', async () => {
  const p = await open(FILES + 's/');
  await p.click('flat');
  await until('the card', () => p.shown('card'));
  assert.equal(await p.text('title'), 'Sumo');
  await p.click('choose');
  await turned(p, 'solo-sheet');
  await mode(p, 1);
  await until('the hill stands', async () => (await things(p)).length === 12);
  await until('its name', async () => (await p.text('title')) === 'King of the hill');
  await p.eval(`document.querySelectorAll('#soloGames .modes')[1].firstChild.click()`);
  assert.equal(await p.eval(`document.querySelectorAll('#soloGames .modes')[1].firstChild.getAttribute('aria-pressed')`), 'true');
  for (let cm = 25; cm <= 60; cm += 5) { await set(p, 'soloLength', cm); await sleep(30); near((await view(p))[8], cm / 24, 0.01, 'the length at once'); }
  await p.click('soloSquare');
  await until('square', async () => Math.abs((await view(p))[9] - 0.1) < 0.01);
  await set(p, 'soloWidth', 40);
  await until('wider', async () => Math.abs((await view(p))[8] - 1.5) < 0.01);
  await turned(p, 'solo-long');
  await p.screen(360, 640, 0); await sleep(300); await shot(p, 'solo-small'); await p.screen(412, 915, 0);
  await p.eval(`document.getElementById('soloLength').scrollIntoView()`);
  await sleep(200); await shot(p, 'solo-sliders');
  await p.click('go');
  await is(p, 1);
  assert.match(await p.text('small'), /^King of the hill: Jump/);
  await shot(p, 'solo-countdown');
  await is(p, 2);
  assert.equal(await p.shown('soloSheet'), false);
  assert.ok(await climb(p), 'on the hill');
  await until('it counts', async () => (await p.eval('__gm.scores[__gm.me]')) > 0.5).catch(() => {});
  await shot(p, 'solo-hill');
  assert.match(await p.text('myLivesWord'), /^of \d+ s$/);
  assert.match(await p.text('clock'), /^1:\d\d$/);
  // The whole of it again from what was kept.
  await p.call('Page.reload'); await sleep(500);
  await until('loaded', () => p.eval(`!document.getElementById('together').disabled`).catch(() => false));
  await p.click('flat');
  await until('the card', () => p.shown('card'));
  assert.equal(await p.text('title'), 'King of the hill');
  const v = await view(p);
  assert.ok(v[10] === 1 && v[11] === 1); near(v[8], 1.5, 0.01, 'length kept'); near(v[9], 0.1, 0.01, 'corners kept');
  await p.click('choose'); await p.click('soloOwn');
  await until('its own size', async () => Math.abs((await view(p))[8] - 1) < 0.01);
  assert.ok(await p.eval(`document.getElementById('soloOwn').disabled`) && await pressed(p, 'soloRound'));
  quiet(p);
});

const until1 = (p, what, js, ms) => until(what, () => p.eval(js), ms);
const camera = { way: 'auto', tag: 45 };
const XR = async (turn = 0) => { // turn: around the table, from where the camera stands
  const [trackSpy, fakeXr] = await Promise.all(['spy.js', 'fake-xr.js'].map(f => readFile(join(here, f), 'utf8')));
  const centre = [0.2, -0.6, -0.4], table = Array.from(M.mul(M.poseOf([0, 0, 0, 1], centre), M.rotY(0.6))), k = { fx: 380, fy: 380, cx: 213, cy: 446 };
  const conf = { tagBits: bits, tag: TAG, table, views: [lookAt(centre, 0.45, 55 * D, 0.6 + turn)], projection: Array.from(M.projection(k, { x: 0, y: 0, w: 412, h: 915 })), image: { w: 720, h: 1600 }, shift: 0, hit: null, noise: 1 };
  return { cam: [trackSpy], xr: [trackSpy, renderTag.toString(), `window.__xr = ${JSON.stringify(conf)};`, fakeXr] };
};
const arena = p => until1(p, 'the arena', `document.getElementById('ar').classList.contains('arena')`, 20000);
const code = p => until('a code', async () => { const c = await p.text('roomCode'); return /^[A-Z2-9]{4}$/.test(c) && await p.shown('lobby') && c; });
const count = p => p.text('peopleCount');
const amber = ([r, g, b]) => r > 110 && g > 70 && b < 0.62 * g && r > g;

await test('view', 'the hill in the camera view and in WebXR, on an arena of another shape', async () => {
  const inject = await XR();
  for (const [name, spies] of [['camera', inject.cam], ['xr', inject.xr]]) {
    const p = await open(FILES + 'v/', { ...camera, mode: 1, option: 0, arena: { length_cm: 36, width_cm: 24, corners: 0.1 } }, { inject: spies });
    await p.eval(`document.getElementById('playGame').click()`);
    await arena(p);
    await until('the card', () => p.shown('card'));
    await until('the hill', async () => (await things(p)).length === 12);
    await sleep(1000);
    const v = await view(p);
    near(v[8], 1.5, 0.01, 'length'); near(v[9], 0.1, 0.01, 'corner');
    const png = await shot(p, name + '-hill');
    let n = 0;
    for (let y = 0; y < png.h; y += 3) for (let x = 0; x < png.w; x += 3) if (amber(png.at(x, y))) n++;
    assert.ok(n > 25, `${name}: ${n} places in the hill's colour`);
    quiet(p);
    await browser.tidy();
  }
});

await test('missing', 'a minigame whose module and line are gone: it is played all the same', async () => {
  await cp(join(here, '..'), LESS, { recursive: true, filter: f => !/\/test(\/|$)/.test(f) });
  await rm(join(LESS, 'js/modes/hill.js'));
  const list = join(LESS, 'js/modes/list.js'), text = await readFile(list, 'utf8'), less = text.replace(/^import \{ hill \}.*\n/m, '').replace(/^ {2}hill,\n/m, '');
  assert.ok(!/hill/.test(less.replace(/^\/\/.*$/gm, '')) && less !== text);
  await writeFile(list, less);
  const p = await open(FILES + 'less/', { mode: 1, option: 1 });
  await p.click('flat');
  await until('the card', () => p.shown('card'));
  assert.equal(await p.text('title'), 'King of the hill');
  await p.click('go');
  await is(p, 2);
  assert.ok(await climb(p), 'on the hill');
  quiet(p);
});

// Two phones in one game, however they came together: a is the host, b the guest.
const together = async (a, b, name) => {
  const facts = p => p.text('facts');
  await until('both', async () => (await count(a)) === '2' && (await count(b)) === '2');
  assert.equal(await b.text('gameName'), 'Sumo');
  await tab(b, 'people');
  assert.equal(await b.eval(`[...document.querySelectorAll('#tabs .hostOnly')].filter(e => e.getBoundingClientRect().width).length`), 0, 'no panels of the host at the guest');
  await tab(a, 'game');
  await mode(a, 1, 'roomGames');
  await until('the minigame at the guest', async () => (await b.text('gameName')) === 'King of the hill' && /^Jump onto/.test(await b.text('gameHelp')));
  await until('its hill at the guest', async () => (await things(b)).length === 12 && (await view(b))[10] === 1);
  assert.equal(await a.shown('livesRow'), false);
  await a.eval(`document.querySelectorAll('#roomGames .modes')[1].firstChild.click()`);
  await until('the variant at the guest', async () => (await view(b))[11] === 1);
  await turned(a, name + '-game');
  await tab(a, 'arena');
  await until('its own size', async () => (await facts(b)).startsWith('Arena 24 x 24 cm'));
  const seen = new Set();
  for (let cm = 25; cm <= 60; cm++) { await set(a, 'roomLength', cm); await sleep(25); near((await view(a))[8], cm / 24, 0.12, 'the host sees it at once'); seen.add((await view(b))[8].toFixed(2)); }
  assert.ok(seen.size > 6, `at the guest it moves along: ${seen.size} lengths`);
  await until('60 x 24', async () => (await facts(b)).startsWith('Arena 60 x 24 cm') && Math.abs((await view(b))[8] - 2.5) < 0.01);
  await a.click('roomSquare');
  await until('square at the guest', async () => Math.abs((await view(b))[9] - 0.1) < 0.01);
  await turned(a, name + '-arena'); await turned(b, name + '-guest');
  // By hand the size stays with another minigame; "Usual size" gives it back to the minigames.
  await tab(a, 'game'); await mode(a, 0, 'roomGames');
  await until('sumo', async () => (await b.text('gameName')) === 'Sumo');
  assert.ok((await facts(b)).startsWith('Arena 60 x 24 cm'));
  await tab(a, 'arena'); await a.click('roomOwn');
  await until('usual', async () => (await facts(b)).startsWith('Arena 24 x 24 cm') && Math.abs((await view(b))[9] - 1) < 0.01);
  await set(a, 'roomLength', 36);
  await tab(a, 'game'); await mode(a, 1, 'roomGames');
  await until('the hill again', async () => (await view(b))[10] === 1);
  await sleep(1300);
  await a.click('startRound');
  await is(b, 1);
  assert.match(await b.text('small'), /^King of the hill: Jump/);
  await is(b, 2);
  assert.ok(await climb(b), 'the guest is on the hill');
  await b.eval(`(() => { const r = window.__own = []; const t = setInterval(() => r.push(__gm.view[16 + 16 * __gm.me + 5]), 16); setTimeout(() => clearInterval(t), 1500); })()`);
  await until('time runs for the guest', async () => (await b.eval('__gm.scores[__gm.me]')) > 0.8, 6000);
  await shot(b, name + '-hill');
  assert.match(await b.text('myLivesWord'), /^of \d+ s$/);
  await is(b, 3, 100000);
  for (const p of [a, b]) await until('the result', () => p.shown('card'));
  assert.equal(await b.text('title'), 'You win!');
  assert.equal(await a.eval(`document.querySelectorAll('#scores div').length`), 2);
  assert.match(await a.eval(`document.querySelector('#scores div').textContent`), /^Bo\d+ s$/);
  await turned(a, name + '-result');
  quiet(a, b);
};

await test('room', 'over the server: minigame, sizes and the hill at both; who sits where', async () => {
  const a = await open(SERVER, { name: 'Ada' });
  await a.click('together');
  const c = await code(a), b = await open(SERVER + '?room=' + c, { name: 'Bo', color: 3 });
  await b.click('join');
  await together(a, b, 'room');
});

await test('figures', 'the others at their phones: seen with a place that holds, gone without, and to be turned off', async () => {
  const inject = await XR(Math.PI * 0.8), a = await open(SERVER, { name: 'Cam', ...camera }, { inject: inject.cam });
  await a.click('together');
  const c = await code(a);
  await arena(a);
  const x = await open(SERVER + '?room=' + c, { name: 'Xara', color: 6, ...camera }, { inject: inject.xr }), b = await open(SERVER + '?room=' + c, { name: 'Flat', color: 3 });
  await x.click('join'); await arena(x); await b.click('join');
  await until('three', async () => (await count(b)) === '3');
  const drawn = p => p.eval('__gm.drawn');
  await until('both figures without AR', async () => (await drawn(b)) === 9, 12000);
  await until('one figure at each of the others', async () => (await drawn(a)) === 6 && (await drawn(x)) === 6);
  await shot(b, 'figures-flat'); await shot(a, 'figures-camera'); await shot(x, 'figures-xr');
  const n = await a.eval('__gm.placed || 0');
  await sleep(3000);
  const rate = ((await a.eval('__gm.placed')) - n) / 3;
  console.log(`     ${rate.toFixed(1)} places a second`);
  assert.ok(rate > 0.3 && rate < 12); // at most one with each picture, and three pages draw slowly here
  assert.equal(await b.eval('__gm.placed || 0'), 0, 'without AR there is no place');
  await b.click('menu'); await b.click('figures'); await b.click('close');
  await until('turned off', async () => (await drawn(b)) === 3);
  await b.click('menu'); await b.click('figures'); await b.click('close');
  await until('on again', async () => (await drawn(b)) === 9);
  await a.eval(`document.getElementById('menu').click(); document.getElementById('leave').click()`);
  await until('gone with its phone', async () => (await drawn(b)) === 6 || (await drawn(b)) === 5, 8000);
  quiet(a, b, x);
});

// Phone to phone, with the texts carried by hand (p2p.mjs).
const phones = async (one, two, more) => {
  const put = (p, t) => p.eval(`(() => { const e = document.getElementById('meetIn'); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event('input')); })()`);
  const out = p => until('a text', () => p.eval(`document.getElementById('meetOutBox').hidden ? '' : document.getElementById('meetOut').value`));
  const h = await open(FILES + 'static/', { runs: 'phone', ...one }), g = await open(FILES + 'static/', { runs: 'phone', ...two }, more);
  await h.click('together'); await until('the lobby', () => h.shown('lobby'), 15000);
  await g.click('joinPhone');
  const offer = await out(g);
  if (!(await h.shown('meet'))) await h.click('invite');
  if (await h.shown('meetOffline')) await h.click('meetOffline');
  await h.eval(`document.getElementById('meetTexts').open = true`);
  await put(h, offer); await put(g, await out(h));
  await until('connected', () => g.shown('meetPlay'), 15000);
  while (await h.shown('meet')) await h.click('meetClose');
  await g.click('meetPlay');
  return { h, g };
};

await test('version', 'old and new messages meet: a clear answer at once, over the server and phone to phone', async () => {
  const hello = `(() => { const s = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { if (new Uint8Array(d.buffer || d)[0] === 1) d = new TextEncoder().encode('\\x01{"v":1,"name":"Old","color":0,"pattern":0,"token":""}'); s.call(this, d); };
    const c = RTCDataChannel.prototype.send; RTCDataChannel.prototype.send = function (d) { if (this.label !== 'quick' && typeof d !== 'string' && new Uint8Array(d.buffer || d)[0] === 1) d = new TextEncoder().encode('\\x01{"v":1,"name":"Old","color":0,"pattern":0,"token":""}'); c.call(this, d); }; })()`;
  const a = await open(SERVER, { name: 'Ada' });
  await a.click('together');
  const c = await code(a), old = await open(SERVER + '?room=' + c, {}, { inject: [hello] });
  await old.click('join');
  await until('the words', () => old.shown('note'), 5000);
  assert.match(await old.text('noteText'), /older or newer/);
  assert.equal(await count(a), '1');
  const { h, g } = await phones({ name: 'Ada' }, { name: 'Bo' }, { inject: [hello] });
  await until('the words', () => g.shown('note'), 8000);
  assert.match(await g.text('noteText'), /different versions/);
  quiet(a, h);
});

await test('phone', 'phone to phone: the same', async () => {
  const { h, g } = await phones({ name: 'Ada' }, { name: 'Bo', color: 3 });
  await until('the lobby', () => g.shown('lobby'));
  await together(h, g, 'phone');
});
};
try { await run(); } finally { await browser.close(); files.close(); await rm(dir, { recursive: true, force: true }); }
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
