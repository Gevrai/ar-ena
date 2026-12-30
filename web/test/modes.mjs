// Tests of choosing a minigame and an arena, and of king of the hill on the screen: `node web/test/modes.mjs [part ...]
// [--shots DIR]`. $CHROMIUM must be set. PORT (20031) for the files; the parts room and version need the server on
// SERVER_PORT (20032).
// Parts, all by default: sides, solo, view, missing, room, figures, version, phone, panel, theme, round-<key> (every minigame in its
// theme, a whole round; about a minute each), and for bomb, crown and hoops with real play near-<key> (camera and WebXR), room-<key> and
// phone-<key> (two phones, over the server and phone to phone). petanque and goals have the same, and xr-petanque, teams-petanque and roomteams-petanque (four
// players in two teams, alone with bots and over the server), four-petanque, near-ringer, xr-ringer, room-ringer, phone-ringer, aim-billiard and flat-billiard (it goes where the cue shows), room-billiard, phone-billiard, flat-pool, wide-pool (sideways), free-pool, aim-pool, room-pool (8-ball), flat-snooker, wide-snooker, aim-snooker, room-snooker, throw-<key>, throw-ar and throw-room (what is drawn when a ball leaves the hand), floor-goals and sides-goals (without a browser), paddle (from the phone's movement to the drawn paddle, from every side) and delay.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rm, mkdtemp, cp } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { serve, Browser, readPng, until, sleep } from './tools.mjs';
import { renderTag, y4m, lookAt, pixel } from './render.mjs';
import * as M from '../js/mat.js';
import { Models } from '../js/look-build.js';
import { follow, change, kept, remembered, wordsOf } from '../js/sides.js';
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
    // There is no panel for teams yet: a test can set them, slot by slot.
    x.gm_start = h => { (log.teams || []).forEach((t, i) => e.gm_team(h, i, t)); return e.gm_start(h); };
    x.gm_input = (h, s, ...i) => { log.me = s; log.input = i; return e.gm_input(h, s, ...i); };
    x.gm_hand = (h, s, i, k, p, n) => { const r = e.gm_hand(h, s, i, k, p, n); if (r) log.hand = Array.from(new Float32Array(e.memory.buffer, p, 4)); return r; };
    x.gm_load = (...i) => { log.loads++; return e.gm_load(...i); };
    x.gm_view = (h, p, n) => { const k = e.gm_view(h, p, n); log.view = Array.from(new Float32Array(e.memory.buffer, p, n)); if (log.view[1] === 3 && !document.getElementById('card').hidden) log.result = document.getElementById('title').textContent; return k; };
    x.gm_things = (h, p, n) => { const k = e.gm_things(h, p, n); log.things = Array.from(new Float32Array(e.memory.buffer, p, k * 12)); return k; };
    x.gm_events = (h, p, n) => { const k = e.gm_events(h, p, n), v = new Float32Array(e.memory.buffer, p, k * 8); for (let i = 0; i < v.length; i += 8) if (v[i] === 33) (log.strikes = log.strikes || []).push([v[i + 1], v[i + 3], performance.now()]); return k; };
    x.gm_told = (h, p, n) => { const k = e.gm_told(h, p, n); log.told = Array.from(new Float32Array(e.memory.buffer, p, k)); return k; };
    x.gm_scores = (h, p, n) => { const k = e.gm_scores(h, p, n); log.scores = Array.from(new Float32Array(e.memory.buffer, p, 17)); return k; };
    return { instance: { exports: x } }; };
  // How many balls the last picture had: three more for the figure of each other phone.
  let sum = 0;
  for (const [name, at] of [['drawArraysInstanced', 3], ['drawElementsInstanced', 4]]) { const draw = WebGL2RenderingContext.prototype[name]; WebGL2RenderingContext.prototype[name] = function (...a) { if (a[at === 3 ? 2 : 1] === 24 * 14 * 6 - 24 * 6) log.drawn = sum += a[at]; draw.apply(this, a); }; }
  // Marbles with blades are drawn apart from the others; shadows, mirror and a first pass for the depth don't count.
  for (const name of ['bindFramebuffer', 'colorMask', 'cullFace']) { const old = WebGL2RenderingContext.prototype[name]; WebGL2RenderingContext.prototype[name] = function (...a) { sum = 0; old.apply(this, a); }; }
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
  const g = new LocalGame((await WebAssembly.instantiate(await readFile(join(here, '../wasm/game.wasm')), {})).instance.exports);
  { // nothing set, one thing set, all given back; and what older pages remembered: the area stays, the corners go
    const none = remembered(null), one = { ...none, ...change({ x_cm: 40 }) }, m = key => g.modes.find(m => m.key === key).mode;
    assert.ok(none.own_size && kept(none) === null);
    const own = a => ({ ...a, ...follow(a, g.fit(a)) }), long = own({ ...none, mode: m('petanque') });
    assert.deepEqual([long.x_cm, long.y_cm], [24, 72]); assert.deepEqual(own({ ...one, mode: m('petanque') }).y_cm, 24);
    assert.deepEqual(kept(one), { x_cm: 40, y_cm: 24 });
    assert.deepEqual(remembered(kept(one)), one);
    assert.deepEqual(kept({ ...one, ...change({ own_size: true }) }), null);
    assert.deepEqual(kept({ ...none, ...change({ scale: 2 }) }), { scale: 2 });
    assert.deepEqual(kept(remembered({ length_cm: 90, width_cm: 36, corners: 0.1 })), { x_cm: 36, y_cm: 90, scale: 1.5 });
    assert.deepEqual(kept(remembered({ corners: 0.1 })), null);
    assert.deepEqual(kept(remembered(undefined, 30)), { x_cm: 30, y_cm: 30, scale: 1.25 });
    assert.ok(remembered(null, 30).own_size); assert.deepEqual(kept(remembered({ x_cm: 'x', y_cm: 1e9, scale: 2 })), { x_cm: 24, y_cm: 150, scale: 2 });
    const area = { x_cm: 90, y_cm: 60, scale: 1.5, rotation: 0 }, words = (key, fill) => wordsOf(area, g.fit({ ...area, mode: m(key), fill }));
    assert.equal(words('sumo'), '60 x 60 cm in a play area of 90 x 60 cm, scale 150%'); assert.equal(words('sumo', 1), '90 x 60 cm, scale 150%');
    assert.equal(words('petanque'), '90 x 30 cm in a play area of 90 x 60 cm, scale 150%');
  }
  near(inside(0.95, 1.95, 1, 2, 1), 1 - Math.hypot(0.95, 0.95), 1e-9, 'in a round corner'); near(inside(0.95, 0, 1, 2, 0.1), 0.05, 1e-9, 'at a side');
  { // the place of the phone: 40 cm up and 30 cm in front of the middle, looking there
    const z = Math.atan2(0.4, 0.3), p = placeOf(lookAt([0, 0, 0], 0.5, z, 0, 0), 0.12, 0.1);
    [0, 0.4 / 0.12 - 0.1, 0.3 / 0.12, 0, -0.8, -0.6].forEach((v, i) => near(p[i], v, 1e-6, 'place ' + i));
  }
  for (const m of g.modes) for (const k of ['key', 'name', 'help', 'options', 'controls', 'score']) assert.ok(k in m, `${m.key} lacks ${k}`);
  g.choose({ mode: 1, option: 1, size: [48, 24, 1, 0.5] });
  assert.deepEqual([...g.arena], [12, 1, 1, 2, 0.5]); near(g.fits({ mode: 1, x_cm: 150, y_cm: 150, scale: 0.5 }), 10 / 12, 1e-6, 'the scale that fits');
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
  await until('the hill stands', async () => (await things(p)).length === 24);
  await until('its name', async () => (await p.text('title')) === 'King of the hill');
  await p.eval(`document.querySelectorAll('#soloGames .modes')[1].firstChild.click()`);
  assert.equal(await p.eval(`document.querySelectorAll('#soloGames .modes')[1].firstChild.getAttribute('aria-pressed')`), 'true');
  await p.click('resize');
  assert.equal(await p.shown('soloSheet'), false); assert.equal(await p.shown('card'), false);
  assert.ok(await pressed(p, 'arenaShape'));
  await set(p, 'arenaY', 60); await until('its outline', () => p.eval(`(document.querySelector('#ruler .area.on') || document.body).getAttribute('d')?.length > 20`), 1000); await until('round, in an area that is longer', async () => (await p.text('arenaWords')) === 'Play area 24 x 60 cm, King of the hill 24 x 24 cm' && Math.abs((await view(p))[8] - 1) < 0.01);
  await p.click('arenaRound');
  for (let cm = 25; cm <= 60; cm += 5) { await set(p, 'arenaY', cm); await sleep(30); near((await view(p))[8], cm / 24, 0.01, 'the length at once'); }
  await until('the line along Y', () => p.eval(`(document.querySelector('#ruler .on text') || {}).textContent === 'Y 60 cm'`), 1000);
  await p.click('arenaSquare');
  await until('square', async () => Math.abs((await view(p))[9] - 0.1) < 0.01);
  // X beyond Y: neither slider moves the other, and the game's length lies along X.
  await set(p, 'arenaX', 90); await set(p, 'arenaScale', 150);
  await until('90 x 60 at 150%', async () => { const v = await view(p); return Math.abs(v[8] - 2.5) < 0.01 && Math.abs(v[4] - 60 / 36) < 0.01; });
  assert.deepEqual(await p.eval(`['arenaX', 'arenaY', 'arenaScale'].map(id => +document.getElementById(id).value)`), [90, 60, 150]);
  // A scale that doesn't fit: the one that is used is said, the slider stays, and with more room it counts again.
  await set(p, 'arenaX', 12);
  assert.equal(await p.eval(`document.getElementById('arenaScale').nextSibling.textContent + document.getElementById('arenaScale').value`), '83% max150');
  await set(p, 'arenaX', 90);
  assert.equal(await p.eval(`document.getElementById('arenaScale').nextSibling.textContent`), '150%');
  // The panel leaves the arena in sight, and what lies across the screen is X.
  for (const [w, h, a] of [[360, 640, 0], [740, 360, 90]]) for (const [x, y] of [[90, 60], [24, 90], [150, 12], [12, 150], [150, 150]]) {
    await p.screen(w, h, a); await set(p, 'arenaX', x); await set(p, 'arenaY', y); await sleep(900);
    const r = await p.eval(`(() => { const s = document.getElementById('arenaSheet').getBoundingClientRect(), y = [...document.querySelectorAll('#ruler g path:not(.dark)')].map(e => e.getBBox()); return { top: s.top, h: s.height, low: Math.max(...y.map(b => b.y + b.height)), high: Math.min(...y.map(b => b.y)), left: Math.min(...y.map(b => b.x)), right: Math.max(...y.map(b => b.x + b.width)), flat: y[0].width < 120 || y[0].width > y[0].height * 5 }; })()`);
    assert.ok(r.flat, 'X across the screen'); assert.ok(r.high >= 0 && r.low <= r.top + 2 && r.left >= 0 && r.right <= w, `${x} x ${y} on ${w} x ${h}: ${JSON.stringify(r)}`);
    assert.ok(r.h < h * 0.3, `the panel is ${r.h} high`); assert.ok(await p.eval(`['arenaX', 'arenaDone'].every(id => { const b = document.getElementById(id).getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2).id === id; })`), 'within reach');
    await shot(p, `size-${w}-${x}x${y}`);
  }
  await p.screen(412, 915, 0); await set(p, 'arenaX', 40); await set(p, 'arenaY', 60); await set(p, 'arenaScale', 100);
  await p.click('arenaDone');
  await until('the card again', () => p.shown('card'));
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
  await until('loaded', () => p.eval(`!document.getElementById('together').disabled`).catch(() => false), 20000);
  await p.click('flat');
  await until('the card', () => p.shown('card'));
  assert.equal(await p.text('title'), 'King of the hill');
  const v = await view(p);
  assert.ok(v[10] === 1 && v[11] === 1); near(v[8], 2.5, 0.01, 'Y kept'); near(v[4], 20 / 12, 0.01, 'X kept'); near(v[9], 0.1 * v[4], 0.01, 'corners kept');
  assert.ok(!(await p.eval(`'corners' in JSON.parse(localStorage.getItem('ar-ena.arena'))`)));
  await p.click('resize'); await p.click('arenaShape'); await p.click('arenaOwn');
  await until('its own size', async () => Math.abs((await view(p))[8] - 1) < 0.01);
  assert.ok(await p.eval(`document.getElementById('arenaOwn').disabled`) && await pressed(p, 'arenaShape'));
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
const hillTop = c => [34, 44, 113].every((v, i) => Math.abs(c[i] - v) < 9); // in Neon; nothing else there has this blue

await test('view', 'the hill in the camera view and in WebXR, on an arena of another shape', async () => {
  const inject = await XR();
  for (const [name, spies] of [['camera', inject.cam], ['xr', inject.xr]]) {
    const p = await open(FILES + 'v/', { ...camera, mode: 1, option: 0, arena: { x_cm: 24, y_cm: 36, scale: 1 }, fills: { hill: 2 } }, { inject: spies });
    await p.eval(`document.getElementById('playGame').click()`);
    await arena(p);
    await until('the card', () => p.shown('card'));
    await until('the hill', async () => (await things(p)).length === 24);
    await sleep(1000);
    const v = await view(p);
    near(v[8], 1.5, 0.01, 'length'); near(v[9], 0.1, 0.01, 'corner');
    const png = await shot(p, name + '-hill');
    let n = 0;
    for (let y = 0; y < png.h; y += 3) for (let x = 0; x < png.w; x += 3) if (hillTop(png.at(x, y))) n++;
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
  await until('its hill at the guest', async () => (await things(b)).length === 24 && (await view(b))[10] === 1);
  assert.equal(await a.shown('livesRow'), false);
  await a.eval(`document.querySelectorAll('#roomGames .modes')[1].firstChild.click()`);
  await until('the variant at the guest', async () => (await view(b))[11] === 1);
  await turned(a, name + '-game');
  await tab(a, 'arena');
  await until('its own size', async () => (await facts(b)).startsWith('Arena 24 x 24 cm'));
  await a.click('arenaRound');
  const seen = new Set();
  for (let cm = 25; cm <= 60; cm++) { await set(a, 'arenaY', cm); await a.eval('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(1)))))'); near((await view(a))[8], cm / 24, 0.12, 'the host sees it at once'); seen.add((await view(b))[8].toFixed(2)); }
  assert.ok(seen.size > 6, `at the guest it moves along: ${seen.size} lengths`);
  await until('24 x 60', async () => (await facts(b)).startsWith('Arena 24 x 60 cm') && Math.abs((await view(b))[8] - 2.5) < 0.01);
  await a.click('arenaSquare');
  await until('square at the guest', async () => Math.abs((await view(b))[9] - 0.1) < 0.01);
  await turned(a, name + '-arena'); await turned(b, name + '-guest');
  // The play area stays with another minigame, the square was only for the hill; "Usual size" gives the area back.
  await tab(a, 'game'); await mode(a, 0, 'roomGames');
  await until('sumo', async () => (await b.text('gameName')) === 'Sumo');
  assert.ok((await facts(b)).startsWith('Arena 24 x 24 cm in a play area of 24 x 60 cm'));
  await tab(a, 'arena'); await a.click('arenaRound');
  // Wider than long, over the server: both phones turn it, and the scale arrives too.
  await tab(a, 'arena'); await set(a, 'arenaX', 90); await set(a, 'arenaScale', 125); await set(a, 'arenaTurn', 88);
  await until('turned at the guest', async () => (await facts(b)).startsWith('Arena 90 x 60 cm, scale 125%, turned by 90°'));
  await until('90 x 60 at the guest', async () => (await facts(b)).startsWith('Arena 90 x 60 cm, scale 125%') && Math.abs((await view(b))[8] - 3) < 0.01 && Math.abs((await view(b))[4] - 2) < 0.01);
  await sleep(500); await shot(a, name + '-turned'); await shot(b, name + '-turned-guest');
  await tab(a, 'arena'); await a.click('arenaOwn'); await a.click('arenaShape');
  await until('usual', async () => (await facts(b)).startsWith('Arena 24 x 24 cm') && Math.abs((await view(b))[9] - 1) < 0.01);
  await set(a, 'arenaY', 36);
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

// ---- Themes
const themeOf = p => p.eval(`document.getElementById('ar').dataset.theme || ''`);
const dressed = (p, key, ms = 20000) => until('the theme ' + key, async () => (await themeOf(p)) === key, ms);
const MODES = new LocalGame((await WebAssembly.instantiate(await readFile(join(here, '../wasm/game.wasm')), {})).instance.exports).modes;
const FLUNG = MODES.filter(m => m.controls.includes('throw') && m.key !== 'billiard'); // there nothing leaves the hand
const LOOKS = (await Models.load(await readFile(join(here, '../wasm/look.wasm')))).themes().map(t => t.key), ownTheme = m => (LOOKS.includes(m.theme) ? m.theme : 'neon');
// The page's clock runs so many times faster, but never far from one picture to the next: the game would pause.
const faster = k => `(() => { const real = performance.now.bind(performance), frame = window.requestAnimationFrame.bind(window); let last = real(), t = last, seen = -1; performance.now = () => t; window.requestAnimationFrame = f => frame(id => { if (id !== seen) { seen = id; const n = real(); t += Math.min(150, (n - last) * ${k}); last = n; } f(t); }); })();`;
const nothingBeyond = (p, id) => p.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.width > 0; })()`);

await test('panel', 'the panel of minigames: twenty of them on a small phone, the arena still in sight, Start where it was', async () => {
  // More minigames than there are: the core's list, some of them again under numbers it doesn't know.
  const many = `(() => { const s = WebAssembly.instantiate; WebAssembly.instantiate = async (...a) => { const r = await s.apply(WebAssembly, a), e = r.instance.exports; if (!e.gm_modes) return r;
    const x = { ...e, gm_modes: (p, n) => { const k = e.gm_modes(p, n), v = new Uint32Array(e.memory.buffer, p, 20); for (let i = k; i < 20; i++) v[i] = 40 + i; return 20; },
      gm_about: (m, p, n) => { if (m < 40) return e.gm_about(m, p, n); const t = new TextEncoder().encode(JSON.stringify({ mode: m, key: 'more', name: 'Another game ' + m, help: 'Nothing yet.', least: 2, most: 8, options: ['One way', 'Another way'], controls: ['stick'], score: 'points', teams: false, rounds: 1, long: 1, corner: 1, theme: 'ice', trial: false })); new Uint8Array(e.memory.buffer, p, t.length).set(t); return t.length; } };
    return { instance: { exports: x } }; }; })();`;
  const p = await open(FILES + 's/', {}, { inject: [many], width: 360, height: 640 });
  await p.click('flat');
  await until('the card', () => p.shown('card'));
  const place = () => p.eval(`(() => { const r = document.getElementById('go').getBoundingClientRect(); return [r.top, r.bottom, r.left].map(Math.round).join(); })()`), before = await place();
  await p.click('choose');
  await until('the colours of the themes', () => p.eval(`document.querySelectorAll('#soloGames [data-theme]').length`));
  for (const [w, h, a] of [[360, 640, 0], [640, 360, 90]]) {
    await p.screen(w, h, a); await sleep(400);
    assert.equal(await p.eval(`document.querySelectorAll('#soloGames [data-mode]').length`), 20);
    const free = await p.eval(`(() => { const s = document.getElementById('soloSheet').getBoundingClientRect(), c = document.getElementById('card').getBoundingClientRect(); return { games: document.getElementById('soloGames').getBoundingClientRect().height, open: innerHeight > innerWidth ? c.top - s.bottom : innerWidth - c.width, over: s.bottom > c.top && s.right > c.left }; })()`);
    assert.ok(!free.over && free.games < 200 && free.open > (h > w ? 90 : 200), JSON.stringify(free));
    assert.ok(await nothingBeyond(p, 'go'), 'Start is on the screen');
    await shot(p, `panel-${w}`);
  }
  await p.screen(360, 640, 0); await sleep(300);
  assert.equal(await place(), before, 'Start hasn’t moved');
  // The last one is reached by swiping; tapped, it is in the middle with what it says about itself. (The core refuses it.)
  await p.eval(`(() => { const l = document.querySelector('#soloGames .cards'); l.scrollLeft = l.scrollWidth; })()`);
  await sleep(200);
  assert.ok(await p.eval(`(() => { const r = document.querySelector('#soloGames [data-mode="59"]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()`), 'the last card is in sight');
  await p.click('soloTheme');
  assert.equal(await p.eval(`document.querySelectorAll('#soloGames [data-theme]').length`), LOOKS.length + 1);
  await shot(p, 'panel-themes');
  quiet(p);
});

await test('theme', 'each minigame in its theme, another one picked by the host; what is there stays until the new one is ready', async () => {
  const p = await open(FILES + 's/', { mode: 0 });
  await p.click('flat');
  await until('the card', () => p.shown('card'));
  await dressed(p, ownTheme(MODES[0]));
  await p.click('choose');
  // The arena never goes away: as many draws in every picture as before the change, at least.
  await p.eval(`(() => { const d = WebGL2RenderingContext.prototype.drawElements; window.__least = 1e9; let n = 0; WebGL2RenderingContext.prototype.drawElements = function (...a) { n++; d.apply(this, a); }; const go = () => { if (n) __least = Math.min(__least, n); n = 0; requestAnimationFrame(go); }; requestAnimationFrame(go); })()`);
  await p.click('soloTheme');
  const pick = key => p.eval(`document.querySelector('#soloGames [data-theme="${key}"]').click()`);
  for (const key of LOOKS) { await pick(key); await dressed(p, key); await sleep(300); await shot(p, 'theme-' + key); }
  assert.ok(await p.eval('__least') >= 2, 'the arena was gone for a picture');
  assert.equal(await p.eval(`localStorage.getItem('ar-ena.theme')`), JSON.stringify(LOOKS[LOOKS.length - 1]));
  for (const m of MODES.slice(0, 3)) { await mode(p, m.mode); await sleep(100); }
  assert.equal(await themeOf(p), LOOKS[LOOKS.length - 1], 'it stays with another minigame');
  await pick('');
  await dressed(p, ownTheme(MODES[2]));
  await mode(p, MODES[1].mode); await dressed(p, ownTheme(MODES[1]));
  // A theme that is gone since: the minigame's own.
  await p.eval(`localStorage.setItem('ar-ena.theme', '"volcano"')`); await p.call('Page.reload'); await sleep(500);
  await until('loaded', () => p.eval(`!document.getElementById('together').disabled`).catch(() => false), 20000);
  await p.click('flat');
  await dressed(p, ownTheme(MODES[1]));
  quiet(p);
});

for (const m of MODES) await test('round-' + m.key, `${m.name} in ${ownTheme(m)}: a whole round`, async () => {
  const [w, h, a] = m.mode % 2 ? [740, 360, 90] : [360, 640, 0];
  const p = await open(FILES + 's/', { mode: m.mode, bots: m.key === 'petanque' ? 1 : Math.max(3, m.least - 1), level: 3, tune: { LIVES: 1, SHRINK_AFTER: 10, HILL_TIME: 25 } }, { inject: [faster(6)], width: w, height: h, angle: a, dpr: 1 });
  await p.click('flat');
  await until('the card', () => p.shown('card'), 15000);
  await dressed(p, ownTheme(m));
  await p.click('go');
  await is(p, 2);
  // Who doesn't throw loses every turn's 15 s: here a thumb throws whenever it can.
  if (['petanque', 'ringer', 'billiard'].includes(m.key)) await p.eval(`(() => { let held = false; setInterval(() => { const b = document.getElementById('throwButton'), r = b.getBoundingClientRect(); if (!held && b.hidden) return; document.getElementById('pad').dispatchEvent(new PointerEvent(held ? 'pointerup' : 'pointerdown', { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 41 })); held = !held; }, 350); })()`);
  for (let i = 0; i < 3; i++) { await sleep(500); await shot(p, `round-${m.key}-${i}`); }
  await until('the result', () => p.shown('card'), 90000); // it is short: the page may be back in the lobby already
  await shot(p, `round-${m.key}-end`);
  quiet(p);
});

// ---- Bomb, crown and hoops as they are played
const press = (p, id, kind) => p.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); document.getElementById('pad').dispatchEvent(new PointerEvent('pointer${kind}', { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 41 })); })()`);
const marks = async (p, kind) => { const t = await things(p), l = []; for (let i = 0; i < t.length; i += 12) if (t[i] === kind) l.push(t.slice(i, i + 12)); return l; };
const RINGS = 3, BALLS = 2, MARKS = 4;
// Steers the own ball: onto the crown, and onto who has the bomb or away from him; the thumb is moved inside the page.
const steer = (p, ms) => p.eval(`new Promise(done => {
  const pad = document.getElementById('pad'), put = (kind, x, z) => pad.dispatchEvent(new PointerEvent('pointer' + kind, { clientX: x, clientY: z, pointerId: 6 })), stick = document.getElementById('stick'), end = performance.now() + ${ms};
  put('down', 100, innerHeight - 100);
  const go = () => {
    const v = __gm.view, s = 16 + 16 * __gm.me, t = __gm.things; let m = -1; for (let i = 0; i < t.length; i += 12) if (t[i] === 4) m = i;
    if (performance.now() > end || v[1] !== 2) { put('up', 0, 0); done(1); return; }
    let x = -v[s + 4], z = -v[s + 6];
    if (m >= 0 && t[m + 8] !== __gm.me) { const k = t[m + 1] === 1 ? -0.4 : 1; x = k * (t[m + 2] - v[s + 4]) - (k < 0 ? 1.2 * v[s + 4] : 0); z = k * (t[m + 4] - v[s + 6]) - (k < 0 ? 1.2 * v[s + 6] : 0); }
    if (m >= 0 && t[m + 8] === __gm.me && t[m + 1] === 1) { let far = 9; for (let i = 16; i < 272; i += 16) if (i !== s && v[i] && v[i + 3] === 1) { const d = Math.hypot(v[i + 4] - v[s + 4], v[i + 6] - v[s + 6]); if (d < far) { far = d; x = v[i + 4] - v[s + 4]; z = v[i + 6] - v[s + 6]; } } }
    x -= v[s + 7] * 0.3; z -= v[s + 9] * 0.3;
    const h = 0.6 * !!window.__xr, l = Math.hypot(x, z) || 1, k = 50 * Math.min(1, l * 3) / l, c = Math.cos(h), n = Math.sin(h), o = new DOMMatrix(getComputedStyle(stick).transform);
    put('move', o.e + (x * c - z * n) * k, o.f + (x * n + z * c) * k); requestAnimationFrame(go);
  }; requestAnimationFrame(go); })`);
// A picture of the charge, which takes so long that the throw is off by then.
const charging = async (p, power, name) => {
  await press(p, 'throwButton', 'down');
  await until('charged', async () => (await own(p))[14] > power, 8000);
  await shot(p, name);
  await until('missed', async () => (await own(p))[14] === 0, 8000);
  await press(p, 'throwButton', 'up'); await sleep(300);
};
// Holds the button until the charge is there and lets go, inside the page, since the power doesn't wait.
const release = (p, power) => p.eval(`new Promise((done, fail) => {
  const r = document.getElementById('throwButton').getBoundingClientRect(), put = kind => document.getElementById('pad').dispatchEvent(new PointerEvent('pointer' + kind, { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 41 })), end = performance.now() + 9000;
  put('down');
  const go = () => { const k = __gm.view[16 + 16 * __gm.me + 14]; if (k > ${power}) { put('up'); done(k); } else if (performance.now() > end) { put('up'); fail(new Error('no charge: ' + k)); } else requestAnimationFrame(go); };
  requestAnimationFrame(go); })`);
// Throws and waits for the ball.
const mine = async p => { const me = await p.eval('__gm.me'); return (await marks(p, BALLS)).filter(t => t[8] === me).length; };
const throwOne = async (p, name) => {
  await until('the hand is free', async () => (await mine(p)) === 0, 12000);
  if (name) await charging(p, 0.45, name);
  await release(p, 0.45);
  await until('the ball in the air', async () => (await mine(p)) === 1, 5000);
};
const NAMES = { bomb: 2, crown: 3, hoops: 6 }, has = key => MODES.some(m => m.key === key);

for (const key of Object.keys(NAMES).filter(has)) {
  const m = MODES.find(x => x.key === key);
  await test('near-' + key, `${m.name} in the camera view and in WebXR`, async () => {
    const inject = await XR(), centre = [0.2, -0.6, -0.4];
    for (const [name, spies] of [['camera', inject.cam], ['xr', inject.xr]]) {
      const p = await open(FILES + 'v/', { ...camera, mode: m.mode, bots: 3 }, { inject: spies });
      await p.eval(`document.getElementById('playGame').click()`);
      await arena(p);
      await until('the card', () => p.shown('card'));
      await dressed(p, ownTheme(m));
      await p.click('go');
      await is(p, 2);
      if (key === 'hoops') {
        assert.equal((await marks(p, RINGS)).length, 1);
        await sleep(500); await shot(p, `${name}-hoops-hand`);
        await throwOne(p, `${name}-hoops-charge`);
        await sleep(300); await shot(p, `${name}-hoops-thrown`);
        if (name === 'xr') { // walking up to the arena: first the wall, then red and no throw
          const go = async (dist, up) => p.eval(`(() => { __xr.views.push(${JSON.stringify(Array.from(lookAt(centre, dist, up * D, 0.6)))}); __xr.phase = __xr.views.length - 1; })()`);
          await go(0.36, 50); await sleep(900); await shot(p, 'xr-hoops-wall');
          assert.equal(await p.shown('tooNear'), false);
          await until('the hand is free', async () => (await mine(p)) === 0, 12000);
          await go(0.3, 65); await until('red', () => p.shown('tooNear'), 6000);
          await sleep(200); await shot(p, 'xr-hoops-too-near');
          await press(p, 'throwButton', 'down'); await sleep(900);
          assert.equal((await own(p))[14], 0, 'no charge there');
          await press(p, 'throwButton', 'up'); await sleep(300);
          assert.equal(await mine(p), 0, 'and no throw ' + JSON.stringify([await marks(p, BALLS), await own(p), await p.eval('__gm.me')]));
          await go(0.45, 55); await until('free again', async () => !(await p.shown('tooNear')));
          await throwOne(p);
        }
      } else {
        await until('the mark', async () => (await marks(p, MARKS)).length === 1, 5000);
        for (let i = 0; i < 3; i++) { await steer(p, 1800); await shot(p, `${name}-${key}-${i}`); if (await phase(p) !== 2) break; }
      }
      quiet(p);
      await browser.tidy();
    }
  });

  // Two phones: the host picks the minigame, both see it in its theme, and it is played to the end.
  const pair = async (a, b, name) => {
    await until('both', async () => (await count(a)) === '2' && (await count(b)) === '2');
    await tab(a, 'game'); await mode(a, m.mode, 'roomGames');
    for (const p of [a, b]) await dressed(p, ownTheme(m));
    // Another theme for everybody, and back to the minigame's own.
    await a.eval(`document.querySelector('#roomGames [data-theme="garden"]').click()`);
    for (const p of [a, b]) await dressed(p, 'garden');
    await a.eval(`document.querySelector('#roomGames [data-theme=""]').click()`);
    for (const p of [a, b]) await dressed(p, ownTheme(m));
    await shot(a, `${name}-${key}-panel`);
    await tab(a, 'game'); await a.eval(`document.querySelector('[data-tab=game]').click()`);
    await sleep(1300);
    if (key === 'hoops') { await a.eval(`document.getElementById('roomMore').click()`); await until('the bot', async () => (await view(a))[16 + 32] === 1); } // with nobody hitting, the round would go on after its time
    await a.click('startRound');
    for (const p of [a, b]) await is(p, 2);
    if (key === 'hoops') {
      await sleep(400);
      await throwOne(b, `${name}-hoops-guest`);
      const me = await b.eval('__gm.me');
      await until('the host sees it', async () => (await marks(a, BALLS)).some(t => t[8] === me), 4000);
      await throwOne(a); await shot(a, `${name}-hoops-host`);
    } else {
      await until('the same mark at both', async () => { const [x, y] = [await marks(a, MARKS), await marks(b, MARKS)]; return x.length === 1 && y.length === 1 && x[0][1] === y[0][1]; }, 8000);
      const end = Date.now() + 75000;
      while ((await phase(b)) === 2 && Date.now() < end) { await steer(b, 1500); await shot(b, `${name}-${key}-guest`); }
    }
    for (const p of [a, b]) await until('the result', () => p.eval('__gm.result'), 75000); // shown shortly, then the lobby comes back
    await shot(b, `${name}-${key}-end`);
    quiet(a, b);
  };
  await test('room-' + key, `${m.name} over the server`, async () => {
    const a = await open(SERVER, { name: 'Ada' });
    await a.click('together');
    const c = await code(a), b = await open(SERVER + '?room=' + c, { name: 'Bo', color: 3 }, { width: 360, height: 640 });
    await b.click('join');
    await pair(a, b, 'room');
  });
  await test('phone-' + key, `${m.name} phone to phone`, async () => {
    const { h, g } = await phones({ name: 'Ada' }, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await until('the lobby', () => g.shown('lobby'));
    await pair(h, g, 'phone');
  });
}
// ---- Petanque
const PETANQUE = MODES.find(m => m.key === 'petanque'), GOALS = MODES.find(m => m.key === 'goals');
const myTurn = async p => { const v = await view(p), me = await p.eval('__gm.me'); return v[1] === 2 && v[15] === me && v[16 + 16 * me + 7] > 0; };
const bowl = async (p, name) => { // one ball, as soon as it is this player's turn
  await until('my turn', () => myTurn(p), 60000);
  const used = (await own(p))[9];
  await until('the button', () => p.shown('throwButton'));
  if (name) { await charging(p, 0.5, name); if (!(await myTurn(p))) await until('my turn again', () => myTurn(p), 60000); }
  await release(p, 0.5);
  await until('thrown', async () => (await own(p))[9] > used, 6000);
};
// Whoever has the turn throws, until the next end is in play.
const endOf = async (pages, name) => {
  const round = (await view(pages[0]))[13], end = Date.now() + 100000;
  for (let i = 0; Date.now() < end; i++) {
    const v = await view(pages[0]);
    if (v[13] !== round || v[1] === 3) return;
    for (const p of pages) if (await myTurn(p)) {
      for (const q of pages) if (q !== p) await until('no button for the others', async () => !(await q.shown('throwButton')) || (await myTurn(q)));
      await bowl(p); await sleep(500);
      if (name && i < 40) await shot(p, `${name}-${i}`);
    }
    await sleep(100);
  }
  throw new Error('the end goes on');
};

if (PETANQUE) {
  for (const name of ['camera', 'xr']) await test(name === 'xr' ? 'xr-petanque' : 'near-petanque', `Petanque in ${name === 'xr' ? 'WebXR' : 'the camera view'}: turns, the board, and which side to throw from`, async () => {
    const inject = await XR(), other = await XR(Math.PI), spies = name === 'xr' ? inject.xr : other.cam;
    {
      const p = await open(FILES + 'v/', { ...camera, mode: PETANQUE.mode, bots: 1, level: 2, ...(name === 'camera' && { arena: { rotation: 180 } }) }, { inject: [faster(3), ...spies], width: 360, height: 640 });
      await p.eval(`document.getElementById('playGame').click()`);
      await arena(p); await until('the card', () => p.shown('card')); await dressed(p, 'garden');
      await shot(p, `${name}-petanque-card`);
      await p.click('go'); await is(p, 2);
      await until('the board', () => p.shown('board'));
      assert.equal(await p.shown('mine'), false);
      const go = async (views, i) => { const v = JSON.parse(/window.__xr = (.*);$/m.exec(views)[1]).views[0]; await p.eval(`(() => { __xr.views.push(${JSON.stringify(v)}); __xr.phase = ${i}; })()`); };
      await until('my turn', () => myTurn(p), 60000);
      if (name === 'xr') { // stands on the wrong side: said at once, and nothing charges in front of the line
        await until('the warning', async () => /walk to the other side/i.test(await p.text('small')));
        await press(p, 'throwButton', 'down'); await sleep(700);
        assert.equal((await own(p))[14], 0, 'no charge in front of the line');
        await press(p, 'throwButton', 'up');
        await sleep(200); await shot(p, `${name}-petanque-front`);
        await go(other.xr[2], 1);
        await until('free', async () => /^Your turn/.test(await p.text('small')), 20000);
        await bowl(p, 'xr-petanque-other-side');
        await endOf([p]);
        assert.match(await p.text('small'), /^(?!Walk)/); // the next end is thrown from the same place
      }
      await shot(p, `${name}-petanque-points`);
      await bowl(p, `${name}-petanque-charge`);
      for (let i = 0; i < 3; i++) { await sleep(500); await shot(p, `${name}-petanque-thrown-${i}`); }
      if (await myTurn(p)) await bowl(p);
      await sleep(900); await shot(p, `${name}-petanque-later`);
      quiet(p); await browser.tidy();
    }
  });

  await test('teams-petanque', 'Petanque: two teams of two with bots, told apart on the board, upright and sideways', async () => {
    const p = await open(FILES + 's/', { mode: PETANQUE.mode, bots: 3, level: 3 }, { inject: [faster(2)], width: 360, height: 640 });
    await p.click('flat'); await until('the card', () => p.shown('card'));
    await p.eval('__gm.teams = [1, 2, 1, 2]');
    await p.click('go'); await is(p, 2);
    await until('two sides', () => p.eval(`document.querySelectorAll('#board .side').length === 2`), 5000);
    assert.match(await p.text('board'), /You/);
    await bowl(p); await sleep(600); await shot(p, 'teams-petanque-small');
    await p.screen(740, 360, 90); await sleep(400); await shot(p, 'teams-petanque-wide');
    assert.ok(await nothingBeyond(p, 'board'));
    quiet(p);
  });

  const petanquePair = async (list, name, teams) => {
    const [a] = list;
    for (const p of list) await until('all', async () => (await count(p)) === String(list.length));
    await tab(a, 'game'); await mode(a, PETANQUE.mode, 'roomGames');
    for (const p of list) await dressed(p, 'garden');
    await a.eval(`document.querySelector('[data-tab=game]').click()`);
    // There is no panel for teams yet: a new pattern is sent as a wish for a team.
    if (teams) for (const [i, p] of list.entries()) { await p.eval(`(() => { const j = JSON.stringify; JSON.stringify = (o, ...r) => { if (o && Object.keys(o).join() === 'pattern') { o = { team: ${1 + i % 2} }; } return j(o, ...r); }; })()`); await tab(p, 'skin'); await p.eval(`document.querySelectorAll('#patterns button')[${4 + i}].click()`); await p.eval(`document.querySelector('[data-tab=skin]').click()`); }
    await sleep(1300);
    await a.click('startRound');
    for (const p of list) await is(p, 2);
    for (const p of list) await until('the sides', () => p.eval(`document.querySelectorAll('#board .side').length === ${teams ? 2 : list.length}`));
    await endOf(list, name);
    await sleep(600);
    const points = await Promise.all(list.map(p => p.eval(`[...document.querySelectorAll('#board .points')].map(e => +e.textContent).sort().join()`)));
    assert.ok(points.every(x => x === points[0]), 'the same points everywhere: ' + points);
    for (const [i, p] of list.entries()) await shot(p, `${name}-end-${i}`);
    quiet(...list);
  };
  await test('room-petanque', 'Petanque over the server: an end of two', async () => {
    const a = await open(SERVER, { name: 'Ada' }, { width: 360, height: 640 });
    await a.click('together');
    const c = await code(a), b = await open(SERVER + '?room=' + c, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await b.click('join');
    await petanquePair([a, b], 'room-petanque');
  });
  await test('phone-petanque', 'Petanque phone to phone: an end of two', async () => {
    const { h, g } = await phones({ name: 'Ada' }, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await until('the lobby', () => g.shown('lobby'));
    await petanquePair([h, g], 'phone-petanque');
  });
  for (const teams of [false, true]) await test(teams ? 'roomteams-petanque' : 'four-petanque', `Petanque over the server: an end of four${teams ? ' in two teams' : ''}`, async () => {
    const list = [await open(SERVER + '?look=0', { name: 'Ada' }, { width: 360, height: 640, dpr: 1 })];
    await list[0].click('together');
    const c = await code(list[0]);
    for (const [name, color] of [['Bo', 3], ['Cem', 6], ['Dora', 9]]) { const p = await open(SERVER + `?look=0&room=${c}`, { name, color }, { width: 360, height: 640, dpr: 1 }); await p.click('join'); list.push(p); }
    await petanquePair(list, teams ? 'roomteams-petanque' : 'four-petanque', teams);
  });
}

// ---- Ringer
const RINGER = MODES.find(m => m.key === 'ringer');
if (RINGER) {
  const small = async p => (await marks(p, BALLS)).filter(t => t[8] < 0), won = p => p.eval(`[...document.querySelectorAll('#board .points')].map(e => +e.textContent)`);
  for (const name of ['camera', 'xr']) await test(name === 'xr' ? 'xr-ringer' : 'near-ringer', `Ringer in ${name === 'xr' ? 'WebXR' : 'the camera view'}: the cross, a shot, the board, too near`, async () => {
    const inject = await XR(), p = await open(FILES + 'v/', { ...camera, mode: RINGER.mode, bots: 1, level: 1 }, { inject: name === 'xr' ? inject.xr : inject.cam, width: 360, height: 640 });
    await p.eval(`document.getElementById('playGame').click()`);
    await arena(p); await until('the card', () => p.shown('card')); await dressed(p, 'yard');
    await shot(p, `${name}-ringer-card`);
    await p.click('go'); await is(p, 1); await sleep(600); await shot(p, `${name}-ringer-start`); await is(p, 2);
    assert.equal((await small(p)).length, 13);
    await until('the board', () => p.shown('board'));
    await bowl(p, `${name}-ringer-aim`);
    for (let i = 0; i < 4; i++) { await sleep(250); await shot(p, `${name}-ringer-shot-${i}`); }
    await until('at rest, and the next one is on', async () => !(await myTurn(p)) || (await own(p))[7] > 0, 15000);
    const v = await won(p), left = (await small(p)).length;
    assert.ok(v.length === 2 && left <= 13, 'the board: ' + v);
    if (name === 'xr') { // over the arena nobody shoots
      await until('my turn', () => myTurn(p), 60000);
      await p.eval(`(() => { __xr.views.push(${JSON.stringify(Array.from(lookAt([0.2, -0.6, -0.4], 0.3, 80 * D, 0.6)))}); __xr.phase = __xr.views.length - 1; })()`);
      await until('red', () => p.shown('tooNear'), 6000); await shot(p, 'xr-ringer-too-near');
    }
    quiet(p);
  });
  // Two people to the end: the same marbles and points at both.
  const ringerPair = async (a, b, name) => {
    await until('both', async () => (await count(a)) === '2' && (await count(b)) === '2');
    await tab(a, 'game'); await mode(a, RINGER.mode, 'roomGames');
    for (const p of [a, b]) await dressed(p, 'yard');
    await a.eval(`document.querySelector('[data-tab=game]').click()`); await sleep(1300);
    await a.click('startRound');
    for (const p of [a, b]) await is(p, 2);
    for (let i = 0; i < 6 && (await phase(a)) === 2; i++) {
      await until('somebody’s turn', async () => (await myTurn(a)) || (await myTurn(b)) || (await phase(a)) !== 2, 20000);
      if ((await phase(a)) !== 2) break;
      const [p, q] = (await myTurn(a)) ? [a, b] : [b, a];
      await until('no button for the other', async () => !(await q.shown('throwButton')) || (await myTurn(q)));
      const used = (await own(p))[9]; await release(p, 0.6);
      await until('thrown', async () => (await own(p))[9] > used, 6000);
      await sleep(700); await shot(q, `${name}-ringer-${i}`);
    }
    await until('the same at both', async () => { const [x, y] = [await won(a), await won(b)], [m, n] = [await small(a), await small(b)]; return x.slice().sort().join() === y.slice().sort().join() && m.length === n.length; }, 12000);
    const points = await won(a), left = (await small(a)).length;
    console.log(`     ${name}: points ${points}, ${left} marbles left`);
    assert.ok(points.reduce((s, n) => s + n, 0) > 0, 'something was won');
    quiet(a, b);
  };
  await test('room-ringer', 'Ringer over the server: six shots', async () => {
    const a = await open(SERVER, { name: 'Ada' }, { width: 360, height: 640 });
    await a.click('together');
    const c = await code(a), b = await open(SERVER + '?room=' + c, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await b.click('join');
    await ringerPair(a, b, 'room');
  });
  await test('phone-ringer', 'Ringer phone to phone: six shots', async () => {
    const { h, g } = await phones({ name: 'Ada' }, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await until('the lobby', () => g.shown('lobby'));
    await ringerPair(h, g, 'phone');
  });
}

// ---- Billiards: the white marble goes where the cue shows, and that is from the phone over it
const BILLIARD = MODES.find(m => m.key === 'billiard');
if (BILLIARD) {
  const cueOf = async p => (await marks(p, 14))[0], whiteOf = async p => (await marks(p, BALLS)).find(t => t[1] === 0), turnBy = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) / D;
  const strikes = async (p, power, name) => {
    await until('my turn', () => myTurn(p), 60000); await until('the button', () => p.shown('throwButton')); await sleep(1500);
    if (name) await shot(p, name);
    const cue = await cueOf(p), from = await whiteOf(p), others = (await marks(p, BALLS)).filter(t => t[1] !== 0 && t[3] > 0);
    // The first few places after the strike, before it touches anything.
    await p.eval(`(() => { window.__way = []; const go = () => { const t = __gm.things; for (let i = 0; i < t.length; i += 12) if (t[i] === 2 && t[i + 1] === 0) __way.push([t[i + 2], t[i + 4]]); if (__way.length < 400) requestAnimationFrame(go); }; go(); })()`);
    await release(p, power);
    const to = await until('it rolls', () => p.eval(`__way.find(([x, z]) => Math.hypot(x - ${from[2]}, z - ${from[4]}) > 0.06)`), 6000);
    const way = Math.atan2(to[1] - from[4], to[0] - from[2]);
    console.log(`     ${name}: cue ${(cue[11] / D).toFixed(1)}, struck ${(way / D).toFixed(1)} degrees`);
    // A picture can come late, after it has met a marble or a cushion that lay in the way: then its way says nothing.
    const far = Math.hypot(to[0] - from[2], to[1] - from[4]), c = Math.cos(cue[11]), s = Math.sin(cue[11]), r = from[5], [, , , , , wide, , long] = (await marks(p, 6))[0]; // the noses of the cushions
    const near = others.filter(t => { const x = t[2] - from[2], z = t[4] - from[4], on = x * c + z * s; return on > 0 && on < far + 3 * r && Math.abs(z * c - x * s) < 2.05 * r; });
    const met = near.length > 0 || Math.abs(from[2] + c * far) > wide - 1.1 * r || Math.abs(from[4] + s * far) > long - 1.1 * r;
    if (met) console.log(`     ${name}: seen first after ${(far / r).toFixed(1)} radii, ${near.length} marbles in the way`);
    assert.ok(cue[8] === await p.eval('__gm.me') && (met || turnBy(way, cue[11]) < 2), `cue ${cue[11] / D}, way ${way / D}, seen after ${far / r} radii`);
    return { cue, from };
  };
  await test('aim-billiard', 'Billiards in WebXR: from the phone over the white marble, also after walking around', async () => {
    const inject = await XR(), more = [60, 200].map(a => Array.from(lookAt([0.2, -0.6, -0.4], 0.5, 45 * D, 0.6 + a * D)));
    const p = await open(FILES + 'v/', { ...camera, mode: BILLIARD.mode, bots: 1, level: 1 }, { inject: inject.xr, width: 360, height: 640 });
    await p.eval(`document.getElementById('playGame').click()`);
    await arena(p); await until('the card', () => p.shown('card')); await shot(p, 'billiard-card');
    await p.click('go'); await is(p, 1); await sleep(500); await shot(p, 'billiard-start'); await is(p, 2);
    const conf = JSON.parse(inject.xr[2].replace(/^window.__xr = |;$/g, '')), views = [conf.views[0], ...more];
    for (const [i, v] of views.entries()) {
      await p.eval(`(() => { __xr.views[${i}] = ${JSON.stringify(Array.from(v))}; __xr.phase = ${i}; })()`);
      if ((await phase(p)) !== 2) break;
      const { cue, from } = await strikes(p, 0.5, `billiard-aim-${i}`), at = placeOf(M.mul(v, conf.table), 0.12, 0.1);
      const want = Math.atan2(from[4] - at[2], from[2] - at[0]);
      assert.ok(turnBy(cue[11], want) < 2, `the cue at ${cue[11] / D}, the phone at ${want / D}`);
      await sleep(150); await shot(p, `billiard-roll-${i}`);
    }
    quiet(p);
  });
  await test('area-billiard', 'a play area wider than long: the table lies turned in it, and in WebXR the cue still goes from the phone over the white marble; an old state is taken over', async () => {
    const inject = await XR(), p = await open(FILES + 'v/', { ...camera, mode: BILLIARD.mode, bots: 1, level: 1, arena: { x_cm: 60, y_cm: 30, scale: 1, corners: 1 } }, { inject: inject.xr, width: 360, height: 640 });
    await p.eval(`document.getElementById('playGame').click()`);
    await arena(p); await until('the card', () => p.shown('card'));
    const v = await view(p); near(v[8] / v[4], BILLIARD.long, 0.01, 'its own proportions'); near(v[4], 30 / 24, 0.01, 'as large as fits'); assert.ok(v[9] < 0.5, 'its own corners');
    assert.deepEqual(await p.eval(`JSON.parse(localStorage.getItem('ar-ena.arena'))`), { x_cm: 60, y_cm: 30 });
    await shot(p, 'area-billiard-card');
    await p.click('go'); await is(p, 2);
    const conf = JSON.parse(inject.xr[2].replace(/^window.__xr = |;$/g, '')), at = placeOf(M.mul(M.mul(conf.views[0], conf.table), M.rotY(Math.PI / 2)), 0.12, 0.1);
    const { cue, from } = await strikes(p, 0.5, 'area-billiard-aim'), want = Math.atan2(from[4] - at[2], from[2] - at[0]);
    assert.ok(turnBy(cue[11], want) < 2, `the cue at ${cue[11] / D}, the phone at ${want / D}`);
    quiet(p);
  });
  // Two pages without AR: each strikes once; the other sees the cue of whose turn it is, and then the same table.
  const billiardPair = async (a, b, name) => {
    await until('both', async () => (await count(a)) === '2' && (await count(b)) === '2');
    await tab(a, 'game'); await mode(a, BILLIARD.mode, 'roomGames');
    for (const p of [a, b]) await dressed(p, 'billiard');
    await a.eval(`document.querySelector('[data-tab=game]').click()`); await sleep(1300);
    await a.click('startRound');
    for (const p of [a, b]) await is(p, 2);
    const seen = new Set(), table = async p => (await marks(p, BALLS)).map(t => [t[1], t[2].toFixed(2), t[4].toFixed(2)].join(' ')).sort().join();
    for (let i = 0; i < 6 && seen.size < 2; i++) {
      await until('somebody’s turn', async () => (await myTurn(a)) || (await myTurn(b)), 20000);
      const [p, q] = (await myTurn(a)) ? [a, b] : [b, a], me = await p.eval('__gm.me');
      await until('the other sees the cue', async () => { const [x, y] = [await cueOf(p), await cueOf(q)]; return x && y && y[8] === me && turnBy(x[11], y[11]) < 2; }, 5000);
      await strikes(p, 0.6, `${name}-billiard-${i}`); seen.add(me);
      await until('the same table at both', async () => ((await myTurn(a)) || (await myTurn(b))) && (await table(a)) === (await table(b)), 12000);
    }
    assert.equal(seen.size, 2, 'both had their turn');
    await shot(b, `${name}-billiard`);
    quiet(a, b);
  };
  await test('room-billiard', 'Billiards over the server: a strike of each', async () => {
    const a = await open(SERVER, { name: 'Ada' }, { width: 360, height: 640 });
    await a.click('together');
    const c = await code(a), b = await open(SERVER + '?room=' + c, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await b.click('join');
    await billiardPair(a, b, 'room');
  });
  await test('phone-billiard', 'Billiards phone to phone: a strike of each', async () => {
    const { h, g } = await phones({ name: 'Ada' }, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await until('the lobby', () => g.shown('lobby'));
    await billiardPair(h, g, 'phone');
  });
  await test('flat-billiard', 'Billiards without AR: the thumb turns the cue, upright and sideways, with the dotted line', async () => {
    for (const [w, h, a] of [[360, 640, 0], [740, 360, 90]]) {
      const p = await open(FILES + 's/', { mode: BILLIARD.mode, bots: 2, level: 1, extras: { billiard: { aim: true } } }, { width: w, height: h, angle: a, dpr: 1 });
      await p.click('flat'); await until('the card', () => p.shown('card'), 15000);
      await p.click('go'); await is(p, 2);
      await until('my turn', () => myTurn(p), 60000); await sleep(1000);
      const before = (await cueOf(p))[11], put = (kind, x) => p.eval(`document.getElementById('pad').dispatchEvent(new PointerEvent('pointer${kind}', { clientX: ${x}, clientY: ${h - 90}, pointerId: 9 }))`);
      await put('down', 90); await put('move', 116); await sleep(700); await put('up', 116); await sleep(500);
      const by = Math.atan2(Math.sin((await cueOf(p))[11] - before), Math.cos((await cueOf(p))[11] - before)) / D;
      assert.ok(by > 4 && by < 45, `turned by ${by} degrees`);
      await charging(p, 0.6, `billiard-flat-${w}-charge`);
      await strikes(p, 0.6, `billiard-flat-${w}`);
      await sleep(200); await shot(p, `billiard-flat-${w}-roll`);
      quiet(p);
    }
  });
}

// ---- 8-ball: the white marble in hand, the called pocket and the choices. The rules are tested in Blood.
if (BILLIARD) {
  const FIRST = ['Math.random = () => 0.5;']; // with this seed the player breaks
  const POOL = { mode: BILLIARD.mode, option: 1 }, [AIM, HAND, ASK, ROLLS] = [0, 1, 2, 3];
  const told = p => p.eval('__gm.told'), stage = async p => (await told(p))[0], whiteAt = async p => (await marks(p, BALLS)).find(t => t[1] === 0);
  const pickText = p => p.eval(`[...document.querySelectorAll('#picks button')].map(b => b.textContent).join()`);
  const pick = async (p, n) => {
    let at;
    await until('the button ' + n, async () => (at = await p.eval(`(e => { if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })(document.querySelector('#picks [data-pick="${n}"]'))`)), 5000);
    await p.tap(...at);
  };
  const fits = async p => { for (const id of ['board', 'picks', 'words']) assert.ok(!(await p.shown(id)) || (await nothingBeyond(p, id)), id + ' is in the picture'); };
  // Read at once: between two looks the turn may pass.
  const mineNow = p => p.eval(`__gm.view[1] === 2 && __gm.view[15] === __gm.me && __gm.told[0] !== ${ROLLS}`);
  // One turn of this page: puts the white marble down, answers, strikes. `look`: what to do before the strike.
  const turn = async (p, power, look = async () => {}) => {
    await until('my turn', () => mineNow(p), 90000);
    if ((await stage(p)) === ASK) { await pick(p, 1); await until('answered', async () => (await stage(p)) !== ASK, 5000); }
    if (!(await mineNow(p))) return;
    if ((await stage(p)) === HAND) { await pick(p, 1); await until('it is down', async () => (await stage(p)) === AIM, 5000); }
    await until('the strike button', () => p.shown('throwButton'));
    await sleep(500); await look();
    await release(p, power);
    await until('it rolls', async () => (await stage(p)) === ROLLS, 5000);
  };
  for (const [part, w, h, a] of [['flat-pool', 360, 640, 0], ['wide-pool', 740, 360, 90]])
    await test(part, `8-ball without AR, ${w} x ${h}: the thumb moves the white marble, then turns the cue; the called pocket, another one, a safety shot`, async () => {
      const p = await open(FILES + 's/', { ...POOL, bots: 1, level: 3 }, { inject: FIRST, width: w, height: h, angle: a, dpr: 1 }), name = `pool-flat-${w}`;
      await p.click('flat'); await until('the card', () => p.shown('card'), 15000);
      assert.match(await p.text('place'), /Two sides/); await shot(p, name + '-card');
      await p.click('go'); await is(p, 2); await shot(p, name + '-start');
      const put = (kind, x, y) => p.eval(`document.getElementById('pad').dispatchEvent(new PointerEvent('pointer${kind}', { clientX: ${x}, clientY: ${y}, pointerId: 9 }))`);
      let moved = false, called = false, foul = false;
      for (let i = 0; i < 5 && !(moved && called && foul); i++) {
        await until('my turn', () => mineNow(p), 90000);
        if ((await stage(p)) === HAND && !moved) {
          const from = await whiteAt(p); await sleep(600);
          await put('down', 90, h - 90); await put('move', w > h ? 50 : 130, h - 90); await sleep(500); await put('up', w > h ? 50 : 130, h - 90); await sleep(400);
          const to = await whiteAt(p);
          assert.ok(Math.hypot(to[2] - from[2], to[4] - from[4]) > 0.1, `moved from ${from[2]} ${from[4]} to ${to[2]} ${to[4]}`);
          await fits(p); await shot(p, name + '-hand'); moved = true;
        }
        await turn(p, 0.85, async () => {
          const t = await told(p);
          if (t[11] || !t[6] || called) return;
          await fits(p); await shot(p, name + '-call');
          await pick(p, 1); await until('another pocket', async () => (await told(p))[7] !== t[7], 3000);
          await pick(p, 2); await until('a safety shot', async () => (await told(p))[8] === 1, 3000); await shot(p, name + '-safety');
          called = true;
        });
        await sleep(700); await shot(p, `${name}-roll-${i}`);
        await until('the next turn', async () => (await stage(p)) !== ROLLS || (await phase(p)) !== 2, 20000);
        if ((await told(p))[9]) { await sleep(300); await fits(p); await shot(p, name + '-foul'); foul = true; }
        if ((await phase(p)) !== 2) break;
      }
      assert.ok(moved && called, `moved ${moved}, called ${called}`);
      quiet(p);
    });
  await test('free-pool', '8-ball without calling pockets: the switch is on at first and only there, off it is remembered, and mark and buttons are gone', async () => {
    // What a phone has kept from before says nothing about calling.
    const KEPT = `try { localStorage.getItem('ar-ena.extras') || localStorage.setItem('ar-ena.extras', '{"billiard":{"walls":false,"clutter":false,"aim":true}}'); } catch (e) { /* the empty page before */ }`;
    const p = await open(FILES + 's/', { ...POOL, option: 0, bots: 1, level: 1 }, { inject: [...FIRST, KEPT], width: 360, height: 640, dpr: 1 });
    const calls = () => p.eval(`(b => (b.hidden ? 'gone' : b.getAttribute('aria-pressed')))(document.querySelector('#soloGames [data-extra=calls]'))`);
    const option = n => p.eval(`document.querySelector('#soloGames [data-option="${n}"]').click()`), tapCalls = () => p.eval(`document.querySelector('#soloGames [data-extra=calls]').click()`);
    await p.click('flat'); await until('the card', () => p.shown('card'), 15000); await p.click('choose');
    assert.equal(await calls(), 'gone'); await option(1); assert.equal(await calls(), 'true');
    assert.equal(await p.eval(`document.querySelector('#soloGames [data-extra=aim]').getAttribute('aria-pressed')`), 'true'); await shot(p, 'free-pool-on');
    await tapCalls(); assert.equal(await calls(), 'false'); await option(0); assert.equal(await calls(), 'gone'); await option(1); assert.equal(await calls(), 'false'); await shot(p, 'free-pool-off');
    await p.click('choose'); await p.click('go'); await is(p, 2);
    let aimed = 0;
    for (let i = 0; i < 4 && !aimed; i++) await turn(p, 0.85, async () => {
      const t = await told(p);
      if (t[11]) return;
      assert.deepEqual([t[6], t[7], t[8], t[15]], [0, 0, 0, 0]);
      assert.ok((await marks(p, 13)).every(m => m[1] === 0), 'no pocket is marked');
      assert.ok(!/pocket|Safety/.test(await pickText(p)), await pickText(p));
      await shot(p, 'free-pool-aim'); aimed++;
    });
    assert.ok(aimed); assert.ok(await p.eval(`(k => k.aim === true && k.calls === false)(JSON.parse(localStorage.getItem('ar-ena.extras')).billiard)`)); quiet(p);
  });
  await test('aim-pool', '8-ball in WebXR: the white marble goes to where the phone looks, and stays behind the line', async () => {
    const inject = await XR(), p = await open(FILES + 'v/', { ...camera, ...POOL, bots: 1, level: 2 }, { inject: [...FIRST, ...inject.xr], width: 360, height: 640 });
    await p.eval(`document.getElementById('playGame').click()`);
    await arena(p); await until('the card', () => p.shown('card')); await p.click('go'); await is(p, 2);
    await until('the break', () => mineNow(p));
    assert.equal(await stage(p), HAND);
    const conf = JSON.parse(inject.xr[2].replace(/^window.__xr = |;$/g, '')), zone = (await told(p))[10], [, , , , , wide, , long] = (await marks(p, 6))[0];
    const r = (await whiteAt(p))[5];
    for (const [i, target] of [[0.05, 0.1], [-0.05, 0.12]].entries()) {
      const middle = M.mul(conf.table, M.poseOf([0, 0, 0, 1], [target[0], 0, target[1]])).slice(12, 15), v = Array.from(lookAt(middle, 0.45, 55 * D, 0.6));
      await p.eval(`(() => { __xr.views[${i + 1}] = ${JSON.stringify(v)}; __xr.phase = ${i + 1}; })()`); await sleep(1500);
      const at = placeOf(M.mul(v, conf.table), 0.12, 0.1), far = (at[1] - r) / -at[4], want = [at[0] + at[3] * far, at[2] + at[5] * far], white = await whiteAt(p);
      const x = Math.max(-wide + r, Math.min(wide - r, want[0])), z = Math.max(zone === 2 ? long / 2 : -long + r, Math.min(long - r, want[1]));
      assert.ok(Math.hypot(white[2] - x, white[4] - z) < 0.2, `it is at ${white[2]} ${white[4]}, the look at ${want}`);
      await shot(p, 'pool-xr-hand-' + i);
    }
    await turn(p, 0.9, () => shot(p, 'pool-xr-aim')); await sleep(400); await shot(p, 'pool-xr-roll');
    quiet(p);
  });
  await test('room-pool', '8-ball over the server: both put the white marble down and strike, and both see the same', async () => {
    const a = await open(SERVER, { name: 'Ada' }, { width: 360, height: 640 });
    await a.click('together');
    const c = await code(a), b = await open(SERVER + '?room=' + c, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await b.click('join');
    await until('both', async () => (await count(a)) === '2' && (await count(b)) === '2');
    await tab(a, 'game'); await mode(a, BILLIARD.mode, 'roomGames');
    await until('its options', () => a.eval(`!!document.querySelector('#roomGames [data-option="1"]') && /Pot the marbles/.test(document.getElementById('gameHelp').textContent)`), 5000);
    await a.eval(`document.querySelector('#roomGames [data-option="1"]').click()`);
    await until('8-ball at both', async () => (await a.text('gameHelp')).startsWith('Two sides') && (await b.text('gameHelp')).startsWith('Two sides'), 5000);
    await a.eval(`document.querySelector('[data-tab=game]').click()`); await sleep(1300);
    await a.click('startRound');
    for (const p of [a, b]) await is(p, 2);
    const seen = new Set(), table = async p => (await marks(p, BALLS)).map(t => [t[1], t[2].toFixed(2), t[4].toFixed(2)].join(' ')).sort().join();
    let asked = false;
    for (let i = 0; i < 8 && seen.size < 2; i++) {
      await until('somebody’s turn', async () => (await mineNow(a)) || (await mineNow(b)), 20000);
      const [p, q] = (await mineNow(a)) ? [a, b] : [b, a];
      await until('the same at the other', async () => { const [x, y] = [await told(p), await told(q)]; return x[0] === y[0] && x[2] === y[2] && x[1] === y[1]; }, 5000);
      await shot(q, `room-pool-${i}-other`);
      if ((await stage(p)) === ASK) { asked = true; await until('the question', () => p.shown('picks')); await sleep(400); await fits(p); await shot(p, 'room-pool-question'); }
      await turn(p, i ? 0.9 : 0.4, () => shot(p, `room-pool-${i}`)); // a weak break first: the other side decides
      seen.add(await p.eval('__gm.me'));
      await until('the same table at both', async () => ((await mineNow(a)) || (await mineNow(b))) && (await table(a)) === (await table(b)), 15000);
    }
    assert.equal(seen.size, 2, 'both had their turn'); assert.ok(asked, 'the other side was asked');
    quiet(a, b);
  });
  // ---- Snooker: a page is given states out of a frame, so that nobody has to play that far.
  const snookerStates = async option => {
    const x = (await WebAssembly.instantiate(await readFile(join(here, '../wasm/game.wasm')), {})).instance.exports; if (x.__wasm_call_ctors) x.__wasm_call_ctors();
    const at = x.blood_alloc(16384, 16) >>> 0, numbers = n => new Float32Array(x.memory.buffer, at, n), found = {};
    const want = { hand: t => t[0] === HAND && t[11] === 3, colour: t => t[0] === AIM && t[7] === 1 && t[6] > 0, foul: t => t[0] === ASK && t[1] === 4 && !t[8], miss: t => t[0] === ASK && t[1] === 5, free: t => t[0] === AIM && t[8] === 1, stop: t => t[0] === AIM && t[17] === 1 };
    const names = Object.keys(want);
    let seed = 1;
    const chance = () => (seed = Number((BigInt(seed) * 1664525n + 1013904223n) & 0xffffffffn)) / 2 ** 32;
    // A person who aims roughly at what is on, against a bot.
    for (let s = 1; s < 60 && names.some(n => !found[n]); s++) {
      const h = x.gm_open(s * 91);
      x.gm_mode(h, BILLIARD.mode, option); x.gm_size(h, 24, 43, 1, 0.1); x.gm_join(h, 0); x.gm_join(h, 2); x.gm_start(h);
      let aim = null;
      for (let k = 0; k < 60 * 900; k++) {
        x.gm_step(h, 1);
        const t = numbers(x.gm_told(h, at, 24)).slice(); x.gm_view(h, at, 272);
        const v = numbers(272);
        if (v[1] === 3) break;
        if (v[1] !== 2 || v[15] !== 0 || t[0] === ROLLS) { aim = null; x.gm_input(h, 0, 0, 0, 0); continue; }
        if (!aim || aim.stage !== t[0]) {
          const n = x.gm_things(h, at, 4096), list = Array.from({ length: n }, (_, i) => numbers(n * 12).slice(i * 12, i * 12 + 12)).filter(b => b[0] === 2 && b[3] > 0), white = list.find(b => b[1] === 0);
          const far = b => Math.hypot(b[2] - white[2], b[4] - white[4]), on = list.filter(b => b[1] > 0 && (t[8] || (t[7] === 0 ? b[1] < 32 : t[7] === 1 ? b[1] >= 32 : b[1] === t[7] + 30))).sort((a, b) => far(a) - far(b)), one = on[Math.floor(chance() * Math.min(3, on.length))];
          const a = Math.atan2(one[4] - white[4], one[2] - white[2]) + (chance() - 0.5) * 0.12, c = Math.cos(a) * 3, d = Math.sin(a) * 3;
          aim = { k, stage: t[0], place: [white[2] - c, 2, white[4] - d, c, -2, d], hold: 20 + Math.floor(chance() * 30) };
        }
        const w = k - aim.k;
        if (t[0] === AIM) { x.gm_phone(h, 0, ...aim.place); x.gm_input(h, 0, 0, 0, w > 30 && w < 30 + aim.hold ? 4 : 0); if (w > 150) aim = null; } else { x.gm_input(h, 0, 0, 0, w === 30 ? 1 : 0); if (w > 35) aim = null; }
        if (w === 25) for (const n of names) if (!found[n] && want[n](t)) { const size = x.gm_save(h, at, 2048); found[n] = [...new Uint8Array(x.memory.buffer, at, size)]; }
      }
      x.gm_close(h);
    }
    assert.deepEqual(names.filter(n => !found[n]), [], 'states not found');
    return Object.fromEntries(names.map(n => [n, found[n]])); // giving up is last
  };
  const LOADS = `(() => { const start = WebAssembly.instantiate; WebAssembly.instantiate = async (...a) => { const r = await start.apply(WebAssembly, a), e = r.instance.exports; if (!e.gm_step) return r;
    return { instance: { exports: { ...e, gm_step: (h, n) => { const s = window.__state; if (s) { window.__state = null; const p = e.blood_alloc(s.length, 16) >>> 0; new Uint8Array(e.memory.buffer, p, s.length).set(s); window.__loaded = e.gm_load(h, p, s.length); } return e.gm_step(h, n); } } } }; }; })();`;
  // What the page says and offers in each of them; 15 reds upright, six sideways.
  const SAID = { hand: [/in the D/, /^Put it here/], colour: [/You mean the (yellow|green|brown|blue|pink|black) one: [2-7] points|aim at any but red/, /^Other colour/], foul: [/who shoots|free ball/, /^I shoot,They shoot on$/], miss: [/who shoots|free ball/, /^I shoot,They shoot on,They repeat it$/], free: [/ree ball|touches/, /Other colour/], stop: [/./, /Give up/] };
  for (const [part, option, w, h, a] of [['flat-snooker', 2, 360, 640, 0], ['wide-snooker', 3, 740, 360, 90]])
    await test(part, `Snooker without AR, ${w} x ${h}: what is on, the D, another colour, the choices after a foul and a miss, a free ball, giving up`, async () => {
      const states = await snookerStates(option), p = await open(FILES + 's/', { mode: BILLIARD.mode, option, bots: 1, level: 2 }, { inject: [...FIRST, LOADS], width: w, height: h, angle: a, dpr: 1 });
      await p.click('flat'); await until('the card', () => p.shown('card'), 15000); await shot(p, part + '-card');
      await p.click('go'); await is(p, 2);
      for (const [name, bytes] of Object.entries(states)) {
        await p.eval(`window.__loaded = 0, window.__state = ${JSON.stringify(bytes)}, 0`);
        await until('the state ' + name, () => p.eval('window.__loaded === 1'), 5000);
        await until('its buttons', async () => SAID[name][1].test(await pickText(p)), 5000);
        await until('its words', async () => SAID[name][0].test(await p.text('small')), 6000).catch(async e => { throw new Error(`${name}: "${await p.text('small')}"`, { cause: e }); });
        await sleep(400); await fits(p); await shot(p, `${part}-${name}`);
        if (name === 'colour') { const was = (await told(p))[6]; await pick(p, 1); await until('another colour', async () => (await told(p))[6] !== was, 3000); }
        if (name === 'stop') { await pick(p, 2); await until('the question', async () => (await told(p))[1] === 6, 3000); await sleep(200); await fits(p); await shot(p, part + '-give-up'); await pick(p, 2); await is(p, 3); await sleep(500); await shot(p, part + '-over'); }
      }
      quiet(p);
    });
  await test('aim-snooker', 'Snooker in WebXR: the white marble stays in the D, and is struck', async () => {
    const inject = await XR(), p = await open(FILES + 'v/', { ...camera, mode: BILLIARD.mode, option: 2, bots: 1, level: 2 }, { inject: [...FIRST, LOADS, ...inject.xr], width: 360, height: 640 });
    const { hand } = await snookerStates(2);
    await p.eval(`document.getElementById('playGame').click()`);
    await arena(p); await until('the card', () => p.shown('card')); await p.click('go'); await is(p, 2);
    await p.eval(`window.__state = ${JSON.stringify(hand)}, 0`); await until('in hand', async () => (await mineNow(p)) && (await stage(p)) === HAND, 5000);
    await sleep(1200); await shot(p, 'snooker-xr-hand');
    const white = await whiteAt(p), [, , , , , wide, , long, , , , line] = (await marks(p, 6))[0], r = Math.min(wide, long / 2) * 0.3285;
    assert.ok(white[4] > long * line - 0.01 && Math.hypot(white[2], white[4] - long * line) < r + 0.01, `in the D: ${white[2]} ${white[4]}`);
    await turn(p, 0.85, () => shot(p, 'snooker-xr-aim')); await sleep(400); await shot(p, 'snooker-xr-roll');
    quiet(p);
  });
  await test('room-snooker', 'Snooker over the server: a shot of each, and both see the same table and points', async () => {
    const a = await open(SERVER, { name: 'Ada' }, { width: 360, height: 640 });
    await a.click('together');
    const c = await code(a), b = await open(SERVER + '?room=' + c, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await b.click('join');
    await until('both', async () => (await count(a)) === '2' && (await count(b)) === '2');
    await tab(a, 'game'); await mode(a, BILLIARD.mode, 'roomGames');
    await until('its options', () => a.eval(`!!document.querySelector('#roomGames [data-option="3"]') && /Pot the marbles/.test(document.getElementById('gameHelp').textContent)`), 5000);
    await a.eval(`document.querySelector('#roomGames [data-option="3"]').click()`);
    await until('snooker at both', async () => /six reds/.test(await a.text('gameHelp')) && /six reds/.test(await b.text('gameHelp')), 5000);
    await a.eval(`document.querySelector('[data-tab=game]').click()`); await sleep(1300);
    await a.click('startRound');
    for (const p of [a, b]) await is(p, 2);
    const seen = new Set(), table = async p => (await marks(p, BALLS)).map(t => [t[1], t[2].toFixed(2), t[4].toFixed(2)].join(' ')).sort().join() + (await told(p)).slice(0, 5).join();
    for (let i = 0; i < 6 && seen.size < 2; i++) {
      await until('somebody’s turn', async () => (await mineNow(a)) || (await mineNow(b)), 20000);
      const p = (await mineNow(a)) ? a : b;
      await turn(p, 0.6, () => shot(p, `room-snooker-${i}`));
      seen.add(await p.eval('__gm.me'));
      await until('the same table at both', async () => ((await mineNow(a)) || (await mineNow(b))) && (await table(a)) === (await table(b)), 15000);
    }
    assert.equal(seen.size, 2, 'both had their turn');
    quiet(a, b);
  });
}

// ---- Throwing, the same for every minigame: the ball in hand is the one that flies
// Keeps for every picture the own balls as they are drawn, [x, y, pixels in radius, place], and the dots of the line.
// A picture brings its balls in two lots, those with blades apart, and then its marks.
const balls = `(() => { const G = WebGL2RenderingContext.prototype, log = window.__balls = [], places = new WeakSet(); let now = null, pv = null, dots = [], open = false;
  // The ball in hand isn't marked as one's own: it is the one where the core has it, or shaking beside that.
  const held = (d, i) => { const h = __gm.hand; return !!h && Math.abs(d[i + 3] - h[3]) < 1e-4 && Math.hypot(d[i] - h[0], d[i + 1] - h[1], d[i + 2] - h[2]) < 0.45 * h[3]; };
  const find = G.getUniformLocation, put = G.uniformMatrix4fv, fill = G.bufferSubData, draw = G.drawElementsInstanced;
  G.getUniformLocation = function (p, name) { const l = find.call(this, p, name); if (l && name === 'pv') places.add(l); return l; };
  G.uniformMatrix4fv = function (l, ...a) { if (l && places.has(l)) pv = Array.from(a[1]); put.call(this, l, ...a); };
  G.bufferSubData = function (t, o, d, ...a) { const n = a[1];
    if (d.length === 96 * 16) { if (!open) log.push(now = { t: performance.now(), own: [], dots: [], power: __gm.view ? __gm.view[16 + 16 * __gm.me + 14] : 0, thrown: false, screen: [] }); open = true; for (let i = 0; i < n; i += 16) if (d[i + 12] === 1 && d[i + 13] === 0 || held(d, i)) now.own.push(Array.from(d.subarray(i, i + 4))); const g = __gm.things; for (let i = 0; i < g.length; i += 12) if (g[i] === 2 && g[i + 8] === __gm.me) now.thrown = true; if (log.length > 900) log.shift(); }
    if (d.length === 320 * 12) open = false;
    if (d.length === 320 * 12 && now) for (let i = 0; i < n; i += 12) if (d[i + 8] === 12) now.dots.push(Array.from(d.subarray(i, i + 3)));
    fill.call(this, t, o, d, ...a); };
  G.drawElementsInstanced = function (m, count, ...a) { if (count === 24 * 14 * 6 - 24 * 6 && now && pv) now.screen = now.own.map(([x, y, z, r]) => { const c = k => pv[k] * x + pv[4 + k] * y + pv[8 + k] * z + pv[12 + k], w = c(3); return [(c(0) / w + 1) / 2 * innerWidth, (1 - c(1) / w) / 2 * innerHeight, r / w]; }); draw.call(this, m, count, ...a); }; })();`;
// One throw at about this power, and what the pictures showed of it.
const watched = async (p, power, name) => {
  const free = async () => { await until('the hand is free', async () => (await mine(p)) === 0 && (await own(p))[7] > 0, 60000); await until('the button', () => p.shown('throwButton')); await sleep(300); };
  await free();
  if (name) { await charging(p, power, name); await free(); }
  await p.eval('__balls.length = 0');
  await release(p, power);
  await until('the ball in the air', () => p.eval('__balls[__balls.length - 1].thrown'), 5000);
  await sleep(350);
  return p.eval('__balls');
};
const flies = (list, what, still, dotted = true) => { // dotted: false where the host has to switch the line on
  const first = list.findIndex(f => f.thrown);
  assert.ok(first > 0, `${what}: seen in the hand, then thrown: ${list.map(f => f.power.toFixed(2) + (f.thrown ? '!' : '') + f.own.length)}`);
  assert.ok(list.slice(first).every(f => f.thrown), `${what}: once thrown, not back in the hand: ${list.map(f => f.power.toFixed(2) + (f.thrown ? '!' : ''))}`);
  const hand = list[first - 1], ball = list[first], after = list.slice(first).filter(f => f.t < ball.t + 300);
  assert.ok(list.slice(0, first).concat(after).every(f => f.own.length === 1), `${what}: one ball in every picture: ${list.map(f => f.own.length).join('')}`);
  const off = Math.hypot(ball.screen[0][0] - hand.screen[0][0], ball.screen[0][1] - hand.screen[0][1]), size = ball.own[0][3] / hand.own[0][3];
  // The last dots before letting go lie on the way the ball is drawn on.
  const dots = hand.dots, away = Math.max(0, ...dots.map(d => Math.min(...after.slice(1).map((f, i) => { const a = after[i].own[0], b = f.own[0], v = [0, 1, 2].map(k => b[k] - a[k]), l = v[0] ** 2 + v[1] ** 2 + v[2] ** 2 || 1, u = Math.max(0, Math.min(1, [0, 1, 2].reduce((s, k) => s + (d[k] - a[k]) * v[k], 0) / l)); return Math.hypot(...[0, 1, 2].map(k => a[k] + v[k] * u - d[k])); }))));
  console.log(`     ${what}: first drawn ${off.toFixed(1)} px from the hand, then ${after.slice(1, 5).map(f => Math.round(Math.hypot(f.screen[0][0] - hand.screen[0][0], f.screen[0][1] - hand.screen[0][1]))).join(', ')}; ${dots.length} dots at ${hand.power.toFixed(2)}, at most ${(away / ball.own[0][3]).toFixed(2)} radii from its way; ${((ball.t - list[0].t) / first).toFixed(0)} ms a picture`);
  assert.ok(off < still, `${what}: a jump of ${off} px`);
  near(size, 1, 0.001, 'the same size');
  if (!dotted) { assert.equal(dots.length, 0, 'no dots'); return; }
  assert.ok(dots.length > 1, 'dots');
  // The power went on from that picture to the next, and with few pictures the lines between them cut the bend of the way.
  const far = Math.hypot(...[0, 1, 2].map(k => dots[dots.length - 1][k] - hand.own[0][k]));
  assert.ok(away < 0.3 * far, `${what}: a dot is ${away} from the way, the row ${far} long`);
};
for (const m of FLUNG) await test('throw-' + m.key, `${m.name}: the ball in hand flies, without AR, upright and sideways; held too long it shakes and stays`, async () => {
  const p = await open(FILES + 's/?look=0', { mode: m.mode, bots: 1, level: 1 }, { inject: [balls], width: 360, height: 640 });
  await p.click('flat'); await until('the card', () => p.shown('card')); await dressed(p, ownTheme(m));
  await p.click('go'); await is(p, 2);
  await until('a ball in hand', async () => (await own(p))[7] > 0, 40000);
  flies(await watched(p, 0.5, `throw-${m.key}`), 'upright', 6, !m.extras.includes('aim'));
  await p.screen(740, 360, 90); await sleep(500);
  flies(await watched(p, 0.3, `throw-${m.key}-wide`), 'sideways', 6, !m.extras.includes('aim'));
  // Held on: up, down, and nothing.
  await until('the hand is free', async () => (await mine(p)) === 0 && (await own(p))[7] > 0, 60000);
  const used = (await own(p))[9];
  await sleep(300); await p.eval('__balls.length = 0');
  await press(p, 'throwButton', 'down'); await sleep(3000);
  const list = await p.eval('__balls'), top = list.reduce((b, f, i) => (f.power > list[b].power ? i : b), 0), low = list.findIndex((f, i) => i > top && f.power === 0);
  assert.ok(list[top].power > 0.85 && low > top && list.slice(low).every(f => f.power === 0), 'up, down, and no more: ' + list.map(f => f.power.toFixed(1)));
  near((list[low].t - list.find(f => f.power > 0).t) / 1000, 2, 0.35, 'seconds');
  const x = list.slice(low).filter(f => f.t < list[low].t + 600).map(f => f.screen[0][0]);
  assert.ok(Math.max(...x) - Math.min(...x) > 6, 'it shakes: ' + x.map(v => v.toFixed(0)));
  assert.ok(list.every(f => f.own.length === 1 && !f.thrown), 'it stays in the hand');
  await press(p, 'throwButton', 'up'); await sleep(300);
  assert.deepEqual([await mine(p), (await own(p))[9]], [0, used], 'nothing thrown, nothing counted');
  flies(await watched(p, 0.2), 'pressed again', 6, !m.extras.includes('aim'));
  quiet(p);
});
if (has('hoops')) {
  const HOOPS = MODES.find(m => m.key === 'hoops');
  await test('throw-ar', 'the ball in hand flies in the camera view and in WebXR', async () => {
    const inject = await XR();
    for (const [name, spies] of [['camera', inject.cam], ['xr', inject.xr]]) {
      const p = await open(FILES + 'v/?look=0', { ...camera, mode: HOOPS.mode, bots: 1 }, { inject: [balls, ...spies], width: 360, height: 640 });
      await p.eval(`document.getElementById('playGame').click()`);
      await arena(p); await until('the card', () => p.shown('card')); await dressed(p, ownTheme(HOOPS));
      if (name === 'xr') await p.eval('__xr.noise = 0'); // the pose itself would move the picture
      await p.click('go'); await is(p, 2);
      for (const power of [0.3, 0.6, 0.9]) flies(await watched(p, power, `throw-${name}-${power}`), `${name} ${power}`, 8);
      quiet(p); await browser.tidy();
    }
  });
  await test('throw-sizes', 'the ball in hand flies on arenas with X the longer side and at other scales, without AR, in the camera view and in WebXR', async () => {
    for (const m of FLUNG) for (const [x, y, scale] of [[90, 40, 1.5], [60, 120, 0.5], [150, 100, 3]]) {
      const p = await open(FILES + 's/?look=0', { mode: m.mode, bots: 1, level: 1, arena: { x_cm: x, y_cm: y, scale } }, { inject: [balls], width: 360, height: 640 });
      await p.click('flat'); await until('the card', () => p.shown('card')); await dressed(p, ownTheme(m));
      await p.click('go'); await is(p, 2);
      flies(await watched(p, 0.5, `throw-${m.key}-${x}x${y}`), `${m.key} ${x} x ${y} at ${scale}`, 6, !m.extras.includes('aim'));
      quiet(p); await browser.tidy();
    }
    const inject = await XR();
    for (const [name, spies] of [['camera', inject.cam], ['xr', inject.xr]]) {
      const p = await open(FILES + 'v/?look=0', { ...camera, mode: HOOPS.mode, bots: 1, arena: { x_cm: 36, y_cm: 24, scale: 1.5 } }, { inject: [balls, ...spies], width: 360, height: 640 });
      await p.eval(`document.getElementById('playGame').click()`);
      await arena(p); await until('the card', () => p.shown('card')); await dressed(p, ownTheme(HOOPS));
      if (name === 'xr') await p.eval('__xr.noise = 0');
      await p.click('go'); await is(p, 2);
      flies(await watched(p, 0.5, `throw-${name}-turned`), `${name}, turned`, 8);
      quiet(p); await browser.tidy();
    }
  });
  await test('throw-room', 'the ball in hand flies over the server, for its thrower without a gap and never double', async () => {
    const a = await open(SERVER + '?look=0', { name: 'Ada' }, { width: 200, height: 320 });
    await a.click('together');
    const c = await code(a), b = await open(SERVER + '?look=0&room=' + c, { name: 'Bo', color: 3 }, { inject: [balls], width: 360, height: 640 });
    await b.click('join');
    await until('both', async () => (await count(a)) === '2' && (await count(b)) === '2');
    await tab(a, 'game'); await mode(a, HOOPS.mode, 'roomGames'); await a.eval(`document.querySelector('[data-tab=game]').click()`);
    await dressed(b, ownTheme(HOOPS)); await sleep(1300);
    await a.click('startRound'); await is(b, 2);
    for (const power of [0.2, 0.4, 0.6, 0.8]) flies(await watched(b, power, `throw-room-${power}`), `over the server ${power}`, 8);
    quiet(a, b);
  });
}

// ---- Goals
const PADDLES = 10, OWN_GOAL = 9;
const mineOf = async (p, kind) => { const me = await p.eval('__gm.me'); return (await marks(p, kind)).find(t => t[8] === me); };
if (GOALS) {
  await test('floor-goals', 'the floor of Goals: the page counts its height as the core', async () => {
    const g = new LocalGame((await WebAssembly.instantiate(await readFile(join(here, '../wasm/game.wasm')), {})).instance.exports);
    g.choose({ mode: GOALS.mode, option: 1, size: [24, 36, 1, 0.5] });
    assert.equal(g.start(1, 3), true);
    let most = 0, n = 0;
    for (let t = 0; t < 40000; t += 16) { const v = g.view(t); for (let i = 0, s = THINGS + 1; i < v[THINGS]; i++, s += 12) if (v[s] === 2 && Math.abs(v[s + 4]) < 1.3) { const h = v[s + 3] - v[s + 5] - floorAt(v, v[s + 2], v[s + 4]); most = Math.max(most, -h); if (h < 0.01) n++; } }
    assert.ok(n > 500 && most < 0.02, `${n} times on it, ${most} inside`);
  });

  // With the thumb, seen from behind the own goal: to the right is to the right.
  const slides = async p => {
    const side = Math.sign((await mineOf(p, OWN_GOAL))[4]), y = await p.eval('innerHeight') - 100, put = (kind, x) => p.eval(`document.getElementById('pad').dispatchEvent(new PointerEvent('pointer${kind}', { clientX: ${100 + x}, clientY: ${y}, pointerId: 5 }))`);
    await put('down', 0); await put('move', 60);
    await until('to the right', async () => (await mineOf(p, PADDLES))[2] * side > 0.2, 8000);
    await put('move', -60);
    await until('to the left', async () => (await mineOf(p, PADDLES))[2] * side < -0.2, 8000);
    await put('up', 0);
  };
  // Plays by itself inside the page until a hit of its own was at least so good: steers by the thumb where there is a stick, by the pretended
  // phone in WebXR, and presses Hit when a ball is about to touch. Gives the strength, how long after the press it came, and what the button showed.
  const hits = (p, good, ms = 45000) => p.eval(`new Promise(done => {
    const pad = document.getElementById('pad'), button = document.getElementById('dashButton'), stick = !document.getElementById('stick').hidden, xr = window.__xr, from = performance.now(), last = new Map(), me = __gm.me;
    const point = (kind, id, x, y) => pad.dispatchEvent(new PointerEvent('pointer' + kind, { clientX: x, clientY: y, pointerId: id })), seen = (__gm.strikes || []).length;
    const middle = () => { const r = button.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    let pressed = 0, rested = 0, x0 = 100;
    if (stick) point('down', 6, x0, innerHeight - 90);
    if (xr) { xr.noCamera = true; xr.home = xr.home || xr.views[0].slice(); }
    const go = () => {
      const t = performance.now(), g = __gm.things, hit = (__gm.strikes || []).slice(seen).find(s => s[0] === me && s[1] >= ${good});
      if (pressed && t - pressed > 60 && t - pressed < 250) rested = Math.max(rested, button.classList.contains('ready') ? 0 : 1);
      if (hit && t - pressed > 130 || t - from > ${ms} || __gm.view[1] === 3) { if (stick) point('up', 6, x0, 0); done(hit ? { strength: hit[1], after: hit[2] - pressed, rested } : null); return; }
      let paddle = null, first = null;
      for (let i = 0; i < g.length; i += 12) if (g[i] === 10 && g[i + 8] === me) paddle = g.slice(i, i + 12);
      if (paddle) {
        const side = Math.sign(paddle[4]);
        for (let i = 0; i < g.length; i += 12) if (g[i] === 2) {
          const o = last.get(g[i + 11]);
          if (o && o.z === g[i + 4]) continue;
          last.set(g[i + 11], { x: g[i + 2], z: g[i + 4], t });
          if (!o) continue;
          const dt = (t - o.t) / 1000, fast = (g[i + 4] - o.z) * side / dt, time = (Math.abs(paddle[4]) - g[i + 4] * side - g[i + 5] - 0.035) / fast;
          if (fast > 0.1 && time > -0.1 && (!first || time < first.time)) first = { time, dt, x: g[i + 2] + (g[i + 2] - o.x) / dt * Math.min(1, time) };
        }
        if (first) {
          const off = first.x - paddle[2];
          if (stick) { const w = Math.max(-52, Math.min(52, off * side * 200)); point('move', 6, x0 + w, innerHeight - 90); }
          else if (xr) { const home = xr.home.slice(); home[12] -= Math.max(-1, Math.min(1, first.x * side / 0.29)) * 0.15; xr.views[0] = home; }
          if (first.time < Math.max(0.04, first.dt) && Math.abs(off) < 0.4 && button.classList.contains('ready')) { pressed = t; const [x, y] = middle(); point('down', 7, x, y); setTimeout(() => point('up', 7, x, y), 60); }
        }
      }
      requestAnimationFrame(go);
    };
    go(); })`);
  // Moves the phone so many metres to its right.
  const shift = (p, m) => p.eval(`(() => { __xr.noCamera = true; __xr.home = __xr.home || __xr.views[0].slice(); __xr.views[0][12] = __xr.home[12] - ${m}; })()`);
  const xrGoals = async (turn, more = {}) => {
    const inject = await XR(turn), p = await open(FILES + 'v/?look=0', { ...camera, mode: GOALS.mode, option: 0, bots: 1, level: 1, ...more }, { inject: inject.xr, width: 360, height: 640, dpr: 1 });
    await p.eval(`document.getElementById('playGame').click()`);
    await arena(p); await until('the card', () => p.shown('card'));
    return p;
  };
  await test('sides-goals', 'Goals alone: the goal nearest the phone is one’s own', async () => {
    const code = await readFile(join(here, '../wasm/game.wasm'));
    for (const deg of [0, 60, 120, 180, 240, 300]) for (let run = 0; run < 4; run++) {
      const g = new LocalGame((await WebAssembly.instantiate(code, {})).instance.exports), [x, z] = [1.8 * Math.sin(deg * D), 1.8 * Math.cos(deg * D)];
      g.choose({ mode: GOALS.mode, option: 0, size: [24, 36, 1, 0.5] }); g.open(1, 1);
      let v, t = 0; const go = ms => { for (const end = t + ms; t < end; t += 16) { g.place([x, 2.4, z, -x, -2.4, -z]); v = g.view(t); } };
      go(500 + 100 * run); g.start(1, 1); go(3500);
      const own = [...Array(v[THINGS]).keys()].map(i => THINGS + 1 + 12 * i).find(s => v[s] === OWN_GOAL && v[s + 8] === g.me);
      assert.ok(v[own + 4] * z > 0, `${deg} degrees`);
    }
  });
  await test('paddle', 'the phone slides the paddle: 15 cm to an end, to the same side of the screen from every side, and still when the tracker is lost', async () => {
    // With X the longer side the game is turned by a right angle: from 90 degrees it is as from 0 otherwise.
    for (const [deg, from, more] of [[0, 0], [45, 45], [135, 135], [180, 180], [-45, -45], ...[0, 135].map(d => [d, d + 90, { arena: { x_cm: 36, y_cm: 24, scale: 1 } }]), [0, 0, { arena: { x_cm: 48, y_cm: 72, scale: 2 } }]]) {
      const p = await xrGoals(from * D, more);
      await p.click('go'); await is(p, 1);
      assert.equal(await p.shown('stick'), false, 'no joystick');
      await is(p, 2); await sleep(600);
      const at = async () => { const t = await mineOf(p, PADDLES); assert.ok(t, 'an own paddle'); return t; };
      const rest = await at(), a = deg * D, right = [Math.cos(a), -Math.sin(a)], goal = await mineOf(p, OWN_GOAL), end = goal[5] - rest[5] / 2;
      near(rest[2], 0, 0.12, `${deg}: in the middle`);
      assert.ok((goal[4] > 0) === (Math.cos(a) > 0), `${deg}: the near goal is one's own`);
      const go = async m => { await shift(p, m); await sleep(900); return ((await at())[2] - rest[2]) * right[0]; };
      const half = await go(0.075), full = await go(0.15), left = await go(-0.15);
      const cos = Math.abs(Math.cos(a));
      console.log(`     ${deg} degrees: 7.5 cm ${half.toFixed(2)}, 15 cm ${full.toFixed(2)}, -15 cm ${left.toFixed(2)}; the goal is ${(goal[5] * cos).toFixed(2)} to each side`);
      assert.ok(half > 0.08 && full > half && left < -0.1, `${deg}: to the side of the screen`);
      if (cos === 1) { assert.ok(full > 0.25 && left < -0.25, 'to the end'); near(half, full / 2, 0.08, 'half of it'); }
      if (cos === 1 && !more) { // forward it comes out, and home again; the camera's way over the table is the third column of its turn
        const ahead = m => p.eval(`(() => { const h = __xr.home, v = h.slice(), way = Math.sign(${goal[4]}); for (let i = 0; i < 3; i++) v[12 + i] += h[8 + i] * way * ${m}; __xr.views[0] = v; })()`), out = async () => (goal[4] - (await at())[4]) * Math.sign(goal[4]);
        await go(0); const home = await out(); await ahead(0.2); await sleep(900); const far = await out(); await shot(p, `paddle-out-${deg}`); await ahead(0); await sleep(900); const back = await out();
        console.log(`     ${deg} degrees: ${home.toFixed(2)} from the goal line, 20 cm forward ${far.toFixed(2)}, back ${back.toFixed(2)}`);
        assert.ok(far > home + 0.2 && Math.abs(back - home) < 0.05, 'out and home');
      }
      if (deg === 0 && !more) { // no jump when only the phone's own senses are left, or nothing at all
        await go(0); await p.eval('window.__path = []; window.__log = setInterval(() => { const t = __gm.things; for (let i = 0; i < t.length; i += 12) if (t[i] === 10 && t[i + 8] === __gm.me) __path.push([performance.now(), t[i + 2]]); }, 8)');
        await p.eval('__xr.emulated = true'); await shift(p, 0.12); await sleep(400);
        await p.eval('__xr.emulated = false'); await sleep(700);
        const path = await p.eval('__path'); let worst = 0;
        for (let i = 1, last = path[0]; i < path.length; i++) if (path[i][1] !== last[1]) { worst = Math.max(worst, Math.abs(path[i][1] - last[1]) / Math.max(34, path[i][0] - last[0]) * 1000); last = path[i]; }
        console.log(`     fastest after a lost tracker: ${worst.toFixed(2)} a second`);
        assert.ok(worst < 4.5, 'a jump: ' + worst);
        near((await at())[2], 0.12 / 0.15 * (goal[5] - rest[5]), 0.2, 'where the phone is again');
      }
      quiet(p); await browser.tidy();
    }
  });

  // The phone swings to and fro; how much later the drawn paddle does the same.
  const LAG = `new Promise(done => { const list = [], from = performance.now(), home = __xr.home = __xr.home || __xr.views[0].slice(); __xr.noCamera = true;
    const go = () => { const t = performance.now() - from, u = Math.sin(t * 0.0045); __xr.views[0][12] = home[12] - 0.09 * u; const g = __gm.things; for (let i = 0; i < g.length; i += 12) if (g[i] === 10 && g[i + 8] === __gm.me) list.push([t, u, g[i + 2]]); if (t < 9000 && __gm.view[1] === 2) requestAnimationFrame(go); else done(list); }; go(); })`;
  const lagOf = list => { // the shift of the sine that fits best
    let best = 0, most = -1; const use = list.filter(l => l[0] > 700), mean = use.reduce((s, l) => s + l[2], 0) / use.length;
    for (let d = 0; d < 400; d += 2) { let a = 0, b = 0, c = 0; for (const [t, , x] of use) { const u = Math.sin((t - d) * 0.0045); a += u * (x - mean); b += u * u; c += (x - mean) ** 2; } const r = a / Math.sqrt(b * c); if (r > most) { most = r; best = d; } }
    return { ms: best, fit: most, frame: (list[list.length - 1][0] - list[0][0]) / (list.length - 1) };
  };
  await test('delay', 'Goals: the delay from the phone to the drawn paddle, alone and over the server', async () => {
    const p = await xrGoals(0);
    await p.click('go'); await is(p, 2); await sleep(500);
    const alone = lagOf(await p.eval(LAG));
    console.log(`     alone ${alone.ms} ms (fit ${alone.fit.toFixed(3)}, ${alone.frame.toFixed(0)} ms a picture)`);
    quiet(p); await browser.tidy();
    const inject = await XR(0), a = await open(SERVER + '?look=0', { name: 'Ada', ...camera }, { inject: inject.xr, width: 360, height: 640, dpr: 1 });
    await a.click('together');
    const c = await code(a); await arena(a);
    await a.eval('__xr.noCamera = true'); // the pretended pictures take the time of two pages
    const b = await open(SERVER + `?look=0&room=${c}`, { name: 'Bo', color: 3 }, { width: 200, height: 320, dpr: 1 });
    await b.click('join'); await until('both', async () => (await count(a)) === '2');
    await tab(a, 'game'); await mode(a, GOALS.mode, 'roomGames'); await a.eval(`document.querySelector('[data-tab=game]').click()`);
    await sleep(1300); await a.click('startRound'); await is(a, 2); await sleep(500);
    const far = lagOf(await a.eval(LAG));
    console.log(`     over the server ${far.ms} ms (fit ${far.fit.toFixed(3)}, ${far.frame.toFixed(0)} ms a picture)`);
    assert.ok(alone.fit > 0.95 && far.fit > 0.9 && far.ms - far.frame < 130, 'more than a picture and the paddle’s own weight: it has to run ahead of the server');
    quiet(a, b);
  });

  await test('near-goals', 'Goals in the camera view and in WebXR, and with the thumb', async () => {
    const inject = await XR();
    for (const [name, spies] of [['camera', inject.cam], ['xr', inject.xr]]) {
      const p = await open(FILES + 'v/', { ...camera, mode: GOALS.mode, bots: 1, level: 3 }, { inject: spies, width: 360, height: 640 });
      await p.eval(`document.getElementById('playGame').click()`);
      await arena(p); await until('the card', () => p.shown('card')); await dressed(p, 'ice');
      await shot(p, `${name}-goals-card`);
      await p.click('go'); await is(p, 1); await shot(p, `${name}-goals-countdown`);
      assert.equal(await p.shown('stick'), false);
      await is(p, 2);
      assert.equal(await p.eval(`document.getElementById('dashButton').textContent + document.getElementById('dashButton').hidden`), 'Hitfalse');
      const hit = await hits(p, name === 'xr' ? 0.5 : 0.01);
      await shot(p, `${name}-goals-hit`);
      console.log(`     ${name}: ${JSON.stringify(hit)}`);
      assert.ok(hit && hit.rested, 'a hit, and the button shows its rest');
      for (let i = 0; i < 3; i++) { await sleep(900); await shot(p, `${name}-goals-${i}`); }
      quiet(p); await browser.tidy();
    }
    const p = await open(FILES + 's/', { mode: GOALS.mode, bots: 1, level: 3 }, { width: 740, height: 360, angle: 90 });
    await p.click('flat'); await until('the card', () => p.shown('card'));
    await p.click('choose'); await shot(p, 'flat-goals-panel');
    assert.deepEqual(await p.eval(`[...document.querySelectorAll('#soloGames [data-option]')].map(b => [b.textContent, b.hidden, b.getAttribute('aria-pressed')].join())`), ['Phone,true,false', 'Thumb,false,true']);
    await p.click('go'); await is(p, 2);
    assert.equal((await view(p))[11], 1);
    await slides(p);
    await shot(p, 'flat-goals-wide');
    const hit = await hits(p, 0.99);
    await shot(p, 'flat-goals-perfect');
    console.log(`     thumb: ${JSON.stringify(hit)}, "${await p.text('big')}"`);
    assert.ok(hit && hit.rested, 'a perfect hit');
    quiet(p);
  });

  const goalsPair = async (a, b, name) => {
    await until('both', async () => (await count(a)) === '2' && (await count(b)) === '2');
    await tab(a, 'game'); await mode(a, GOALS.mode, 'roomGames');
    for (const p of [a, b]) await dressed(p, 'ice');
    await shot(a, `${name}-panel`);
    await a.eval(`document.querySelector('[data-tab=game]').click()`);
    await sleep(1300); await a.click('startRound');
    for (const p of [a, b]) await is(p, 2);
    assert.equal((await view(b))[11], 1, 'a host without AR can only choose the thumb');
    await slides(a); await slides(b);
    // The other's hits come from the room, one's own from the forecast.
    const [one] = await Promise.all([hits(b, 0.01, 30000), hits(a, 2, 25000)]);
    console.log(`     the guest hits: ${JSON.stringify(one)}`);
    assert.ok(one && one.after < 150, 'one’s own hit shows at once');
    await shot(a, `${name}-host`); await shot(b, `${name}-guest`);
    for (const p of [a, b]) await until('the result', () => p.eval('__gm.result'), 110000);
    await shot(b, `${name}-end`);
    quiet(a, b);
  };
  await test('room-goals', 'Goals over the server', async () => {
    const a = await open(SERVER, { name: 'Ada' });
    await a.click('together');
    const c = await code(a), b = await open(SERVER + '?room=' + c, { name: 'Bo', color: 3 }, { width: 360, height: 640 });
    await b.click('join');
    await goalsPair(a, b, 'room-goals');
  });
  await test('phone-goals', 'Goals phone to phone', async () => {
    const { h, g } = await phones({ name: 'Ada' }, { name: 'Bo', color: 3 }, { width: 740, height: 360, angle: 90 });
    await until('the lobby', () => g.shown('lobby'));
    await goalsPair(h, g, 'phone-goals');
  });
}
};
try { await run(); } finally { await browser.close(); files.close(); await rm(dir, { recursive: true, force: true }); }
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
