// Tests of the game on the screen: `node web/test/game.mjs` ($CHROMIUM must be set; port 20031). Options:
//   --shots DIR   keep the screenshots there
//   --only TEXT   only the tests with this in their name; all together take more than two minutes
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rm, mkdtemp } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { serve, Browser, readPng, until, sleep } from './tools.mjs';
import { renderTag, y4m, lookAt, pixel } from './render.mjs';
import * as M from '../js/mat.js';
import { Heading } from '../js/controls.js';
import { LocalGame, blend, SIZE } from '../js/game.js';
import { Look } from '../js/look.js';
import { Models } from '../js/look-build.js';
import { COLORS } from '../js/skins.js';
import { Labels } from '../js/labels.js';
import { contrast, light, styleOf } from '../js/dress.js';

const here = dirname(fileURLToPath(import.meta.url)), shotDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const PORT = +process.env.TEST_PORT || 20031, BASE = `http://localhost:${PORT}/`, D = Math.PI / 180;
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';
let failed = 0;
const test = async (name, f, browser) => {
  if (!name.includes(only)) return;
  const t = Date.now();
  try { await f(); console.log(`ok   ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
  if (browser) await browser.tidy();
};
const gameWasm = await readFile(join(here, '../wasm/game.wasm'));
globalThis.window = { addEventListener() {} }; // net.js, which tune.js uses, listens for errors
const { TUNES } = await import('../js/tune.js');
const models = await Models.load(await readFile(join(here, '../wasm/look.wasm'))), THEMES = models.themes();
// The picture is looked at in Neon, whose rim shines. HIGH: its platform above the table.
const NEON = 'neon', HIGH = models.about(THEMES.find(t => t.key === NEON).number).numbers[0];
let numbersKnown;
const newGame = async () => new LocalGame((await WebAssembly.instantiate(gameWasm, {})).instance.exports);

const numbers = async () => {
  { const g = await newGame(); numbersKnown = TUNES.filter(t => g.knows(t[0], t[3])).length; }
  await test('joystick: the ball goes where the thumb points, from all sides, steep and flat, phone in any position', () => {
    const k = { fx: 900, fy: 900, cx: 0, cy: 0 };
    let worst = 0;
    for (let side = 0; side < 360; side += 15) for (const el of [8, 20, 45, 70, 85, 89.9]) for (const roll of [0, 20, 90, 180, 270]) {
      const V = lookAt([0, 0, 0], 0.5, el * D, side * D, roll * D), h = new Heading();
      h.look(V);
      for (let a = 0; a < 360; a += 45) {
        const [x, z] = h.turn(Math.cos(a * D), Math.sin(a * D)), p = pixel(V, k, [0, 0, 0]), q = pixel(V, k, [x * 1e-4, 0, z * 1e-4]);
        assert.ok(Math.abs(Math.hypot(x, z) - 1) < 1e-6);
        // What a player sees: the movement on the screen, with the shortening by the slant taken out again.
        const [sx, sy] = [q[0] - p[0], p[1] - q[1]], c = Math.cos(roll * D), s = Math.sin(roll * D), level = [c * sx - s * sy, (s * sx + c * sy) / Math.sin(el * D)];
        const back = [c * level[0] + s * level[1], -s * level[0] + c * level[1]];
        const off = Math.abs(((Math.atan2(back[1], back[0]) / D - a) % 360 + 540) % 360 - 180);
        worst = Math.max(worst, off);
        assert.ok(off < 1, `side ${side}, elevation ${el}, roll ${roll}, thumb ${a}: off by ${off.toFixed(1)}`);
        // And without that: never to the other side of the screen.
        assert.ok(sx * Math.cos(a * D) + sy * Math.sin(a * D) > 0);
      }
    }
    const h = new Heading();
    h.look(lookAt([0, 0, 0], 0.5, 40 * D, 90 * D));
    const before = h.turn(0, 1);
    h.look(new Array(16).fill(0));
    assert.deepEqual(h.turn(0, 1), before, 'a useless view changes nothing');
  });

  await test('clock: even steps, smooth in between, no catching up, pause, a tap is not lost', async () => {
    const g = await newGame(), rnd = (i => () => { i = i * 16807 % 2147483647; return i / 2147483647; })(9);
    g.start(3);
    let t = 5000, x = null, big = 0;
    const tick = () => g.new[0], go = ms => { t += ms; return g.view(t); };
    go(0);
    for (let i = 0; i < 300; i++) go(5 + 30 * rnd());
    assert.ok(Math.abs(tick() - (t - 5000) * 0.06) <= 1, `${tick()} steps in ${t - 5000} ms`);
    assert.equal(g.out[1], 2);
    // Rolling at a steady speed, drawn at uneven moments: the drawn place follows the time, not the steps.
    g.start(1); g.tune(11, 0.1); g.start(1);
    for (let i = 0; i < 30; i++) go(16);
    assert.equal(g.out[1], 2);
    const from = [g.out[20], g.out[22]], far = Math.hypot(...from), dir = from.map(v => -v / far);
    g.input(...dir, 0);
    for (let i = 0; i < 40; i++) {
      const ms = 6 + 6 * rnd(), v = go(ms), now = v[20] * dir[0] + v[22] * dir[1], speed = Math.hypot(v[23], v[25]);
      if (x !== null && i > 20) big = Math.max(big, Math.abs((now - x) / (ms / 1000) - speed));
      x = now;
    }
    assert.ok(big < 0.12, 'speed drawn differs by ' + big);
    let n = tick();
    go(60000);
    assert.ok(tick() - n <= 15, 'after a minute away: ' + (tick() - n));
    n = tick(); g.pause(true); go(500); go(500); assert.equal(tick(), n); g.pause(false); go(100); assert.equal(tick(), n + 6);
    go(-50); g.view(NaN); assert.ok(tick() <= n + 7);
    // Down and up again between two pictures.
    g.start(1); for (let i = 0; i < 20; i++) go(16);
    g.events(); g.input(1, 0, 1); g.input(1, 0, 0); go(17); go(17);
    assert.ok(g.events().some(e => e.kind === 2 && e.slot === g.me), 'dash');
    const a = new Float32Array(SIZE), b = new Float32Array(SIZE), o = new Float32Array(SIZE);
    a.set([1, 0, 3, 1, 0, 0, 0], 16); b.set([1, 0, 3, 1, 1, 0, 0], 16);
    assert.equal(blend(a, b, 0.5, o)[20], 1, 'a jump to another place is not drawn as a flight');
  });

  await test('tuning: the normal numbers are those of the core', async () => {
    const rows = (await readFile(join(here, '../../game/README.md'), 'utf8')).matchAll(/^\| (\d+) \| (\w+) \| ([\d.]+) \|/gm);
    assert.deepEqual(TUNES.map(t => [t[0], t[1], t[3]]), [...rows].map(r => [+r[1], r[2], +r[3]]));
    assert.equal(numbersKnown, TUNES.length);
  });

  await test('levels of detail: down when pictures come slowly, up only in the lobby, never to and fro', () => {
    // cost(level): ms from picture to picture. Returns the levels, one for each second or so.
    const run = (cost, calm, level = 1, n = 60) => {
      const look = { level, times: [], tried: {}, last: 0, fixed: false, next: null }, seen = [level];
      let now = 0;
      for (let i = 0; i < n; i++) { for (let k = 0; k < 45; k++) { now += cost(look.level) * (k % 9 === 8 ? 2 : 1); Look.prototype.measure.call(look, now, calm(i)); } seen.push(look.level); }
      return seen;
    };
    const changes = l => l.filter((v, i) => i && v !== l[i - 1]).length, always = () => true, never = () => false;
    assert.equal(run(() => 17, always).pop(), 2, 'a fast phone gets the most');
    assert.equal(run(() => 17, never).pop(), 1, 'but not in the middle of a round');
    const weak = run(l => [30, 48, 70][l], never); assert.equal(weak.pop(), 0); assert.equal(changes(weak), 1);
    const back = run(l => [30, 48, 70][l], i => i > 10); assert.equal(back.pop(), 0, 'what was too slow is not tried again'); assert.equal(changes(back), 1);
    const between = run(l => [30, 33, 45][l], always); assert.equal(between.pop(), 1); assert.ok(changes(between) <= 2, 'one try: ' + between);
    const camera = run(() => 45, always); assert.equal(camera.pop(), 1, 'when the camera is the slow part, less detail would be for nothing'); assert.ok(changes(camera) <= 2, 'one try: ' + camera);
  });

  await test('names: apart from each other and off the balls, without jumping about', () => {
    const fake = more => new Proxy({ ...more }, { get: (o, k) => (k in o ? o[k] : () => 1), set: (o, k, v) => { o[k] = v; return true; } });
    globalThis.document = { createElement: () => ({ getContext: () => fake({ measureText: t => ({ width: t.length * 20 }) }) }) };
    let out = null;
    const l = new Labels(fake({ bufferSubData: (t, at, d) => { out = d; } })), names = Array.from({ length: 16 }, (_, i) => 'Player ' + i), slots = names.map((_, i) => i);
    // Balls in a heap, seen from above at half a metre on a phone of 412 x 915; they tremble a little.
    const proj = [1.9, 0, 0, 0, 0, 0.86, 0, 0, 0, 0, -1, -1, 0, 0, -0.04, 0], view = [0.12, 0, 0, 0, 0, 0, 0.12, 0, 0, -0.12, 0, 0, 0, 0, -0.5, 1];
    for (const [n, most] of [[4, 0.02], [8, 0.1], [16, 0.3]]) {
      let before = null, jumps = 0, worst = 0;
      for (let t = 0; t < 120; t++) {
        l.begin(names, slots, slots);
        for (let i = 0; i < n; i++) { const a = i * 2.4, r = 0.2 * Math.sqrt(i); l.add(i, i, r * Math.cos(a) + 0.004 * Math.sin(t * 0.9 + i), 0, r * Math.sin(a), 0.1, 1, 0); }
        l.draw(proj, view, 0.12, 1, 412, 915);
        if (t < 40) continue; // they glide to their places
        const at = Array.from({ length: n }, (_, i) => Array.from(out.slice(i * 9, i * 9 + 4)));
        let all = 0, over = 0;
        at.forEach(([x, y, w, h], i) => { all += 4 * w * h; for (const [X, Y, W, H] of at.slice(i + 1)) over += Math.max(0, w + W - Math.abs(x - X)) * Math.max(0, h + H - Math.abs(y - Y)); });
        worst = Math.max(worst, over / all);
        if (before) at.forEach(([x, y], i) => { if (Math.hypot((x - before[i][0]) * 206, (y - before[i][1]) * 457) > 6) jumps++; }); before = at;
      }
      console.log(`     ${n} names in a heap: ${(worst * 100).toFixed(0)}% covered, ${jumps} jumps in 80 pictures`);
      assert.ok(worst <= most, `${n} names: ${(worst * 100).toFixed(0)}% covered`); assert.ok(jumps <= 2 * n, jumps + ' jumps');
    }
    delete globalThis.document;
  });

  await test('the page in the style of every theme can be read', () => {
    const back = c => c.map(v => v * 0.88 + 0.12); // the panels let a white picture shine through
    for (const { key, colors } of THEMES) {
      const s = styleOf({ main: colors.slice(0, 3), trim: colors.slice(3, 6), glow: colors.slice(6) });
      assert.ok(contrast([0.918, 0.965, 1], back(s.back)) >= 7, `${key}: words on a panel over white`);
      assert.ok(contrast(s.ink, s.accent) >= 4.5, `${key}: words on the main button ${contrast(s.ink, s.accent)}`);
      assert.ok(contrast(s.line, back(s.back)) >= 4.5 && light(s.line) >= 0.49, `${key}: frames`);
    }
  });

  await test('time for steps and view in one picture at 30 a second', async () => {
    for (const bots of [7, 15]) {
      const g = await newGame(), ms = [];
      g.tune(14, 600); g.start(bots);
      for (let t = 0; t < 40000; t += 33.3) { const a = performance.now(); g.input(0.5, 0, 0); g.view(t); g.events(); ms.push(performance.now() - a); }
      ms.sort((a, b) => a - b);
      console.log(`     ${bots + 1} balls: median ${ms[ms.length >> 1].toFixed(3)} ms, 95% ${ms[Math.floor(ms.length * 0.95)].toFixed(3)} ms`);
      assert.ok(ms[ms.length >> 1] < 1);
    }
  });
};

// ---- In the browser. The spy hears what the page tells the core and what comes back.
const spy = `(() => { const start = WebAssembly.instantiate, log = window.__gm = { input: null, view: null, dashes: 0, jumps: 0, aims: [], levels: [], events: [], top: 0 };
  WebAssembly.instantiate = async (...a) => { const r = await start.apply(WebAssembly, a), e = r.instance.exports; if (!e.gm_open) return r; const x = { ...e };
    x.gm_events = (h, p, n) => { const k = e.gm_events(h, p, n), v = new Float32Array(e.memory.buffer, p, n); for (let i = 0; i < k; i++) if (v[i * 8 + 1] === 0) log.events.push(v[i * 8]); return k; };
    x.gm_join = (h, l) => { log.levels.push(l); return e.gm_join(h, l); };
    x.gm_input = (h, s, ...i) => { if (i[2] & 1) { log.dashes++; log.aims.push(i); } if (i[2] & 2) log.jumps++; log.input = i; return e.gm_input(h, s, ...i); };
    x.gm_view = (h, p, n) => { const k = e.gm_view(h, p, n); log.view = Array.from(new Float32Array(e.memory.buffer, p, n)); if (log.view[19] === 1) log.top = Math.max(log.top, log.view[21]); return k; };
    return { instance: { exports: x } }; }; })();`;
const tuned = t => `localStorage.getItem('ar-ena.tune') || localStorage.setItem('ar-ena.tune', '${JSON.stringify(t)}');`;
const remember = (k, v) => `localStorage.getItem('ar-ena.${k}') || localStorage.setItem('ar-ena.${k}', '${JSON.stringify(v)}');`;
const shot = async (p, name) => { const b = await p.shot(); if (shotDir) await writeFile(join(shotDir, name + '.png'), b); return readPng(b); };
const quiet = (p, what) => assert.deepEqual(p.errors, [], what + ': errors in the console');
const state = p => p.eval(`({ v: __gm.view, input: __gm.input, dashes: __gm.dashes, jumps: __gm.jumps, aims: __gm.aims, levels: __gm.levels, events: __gm.events, top: __gm.top })`);
// The balls have dropped into the lobby and hardly move.
const still = async p => { await until('everybody has landed', async () => { const { v } = await state(p); return v && v[7] === 0; }); return (await state(p)).v; };
const phase = p => p.eval('__gm.view && __gm.view[1]');
const box = (p, id) => p.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width]; })()`);

// Fingers that stay down until they are lifted. Chromium wants all of them with each event, but for lifting only the lifted one.
class Fingers {
  constructor(p) { this.p = p; this.on = new Map(); }
  send(type, list = this.on) { return this.p.call('Input.dispatchTouchEvent', { type, touchPoints: [...list].map(([id, [x, y]]) => ({ id, x, y })) }); }
  async down(id, x, y) { this.on.set(id, [x, y]); await this.send('touchStart'); }
  async move(id, x, y) { this.on.set(id, [x, y]); await this.send('touchMove'); }
  async up(id) { const last = this.on.get(id); this.on.delete(id); await this.send('touchEnd', [[id, last]]); }
}
const begin = async (p, button = 'playGame') => {
  await until('play button', () => p.eval(`document.getElementById('playGame').disabled === false`));
  await p.click(button);
  await until('the card', () => p.shown('card'), 20000);
};
const near = (a, b, e, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= e), `${what}: ${a} instead of ${b}`);

const flat = async (b, srv) => {
  await test('without AR: rounds played with two thumbs until one is won and one is lost', async () => {
    const s = srv.site('f'), p = await b.page(BASE + 'f/', { inject: [spy, tuned({ LIVES: 1, COUNTDOWN: 4, SHRINK_AFTER: 5, SHRINK_SPEED: 0.05, ACCEL: 1.2, DRAG: 1, DASH_SPEED: 1.2 }), remember('bots', 2)] });
    await p.call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await shot(p, 'start');
    await begin(p, 'flat');
    await shot(p, 'before-the-round');
    assert.match(await p.text('botCount'), /^2 bots/);
    await p.click('fewer');
    await until('one bot', async () => (await p.text('botCount')) === '1 bot');
    assert.equal(await p.eval(`document.querySelector('#levels [aria-pressed=true]').textContent`), 'easy');
    const f = new Fingers(p), [dx, dy] = await box(p, 'dashButton');
    let won = 0, lost = 0, rounds = 0;
    const played = [];
    while ((!won || !lost) && rounds < 10) {
      rounds++;
      const suicide = won > 0; // first play well until a round is won, then roll off
      await p.click('go');
      await until('the countdown', async () => (await phase(p)) === 1);
      await f.down(1, 100, 700);
      if (rounds === 1) {
        // Both thumbs at once; still in the countdown, where nobody can interfere.
        await f.move(1, 100, 640);
        const input = (want, e, what) => until(what, async () => (await state(p)).input.every((v, i) => Math.abs(v - want[i]) <= e));
        await input([0, -1, 0], 0.02, 'thumb up rolls away from the player');
        const pressed = on => until('dash ' + on, async () => (await p.eval(`document.getElementById('dashButton').classList.contains('on')`)) === on);
        await f.down(2, dx + 20, dy - 10);
        await pressed(true);
        await input([0, -1, 0], 0.02, 'the joystick holds meanwhile');
        await f.move(1, 160, 640);
        await input([0.76, -0.65, 0], 0.03, 'and moves on');
        await f.up(2);
        await pressed(false);
        await input([0.76, -0.65, 0], 0.03, 'dash let go, the joystick not');
      }
      await until('play', async () => (await phase(p)) === 2);
      const end = Date.now() + 40000;
      let dash = false;
      while (Date.now() < end && (await phase(p)) === 2) {
        // Wait in the middle, and push who is further out. Slow balls, since this player reacts slowly.
        const { v } = await state(p), me = v.slice(16, 32), it = v.slice(32, 48), px = me[4] + me[7] * 0.25, pz = me[6] + me[9] * 0.25, e = Math.hypot(px, pz);
        let x = it[4] - me[4], z = it[6] - me[6], l = Math.hypot(x, z) || 1, push = 50;
        const attack = !suicide && Math.hypot(it[4], it[6]) > e + 0.15 && l < 0.6 && e < 0.5 * v[4], want = attack && me[14] >= 1;
        if (!attack) { x = -px; z = -pz; l = e || 1; push = 7 + 43 * Math.min(1, e * 4); }
        if (suicide) { x = 0; z = l = 1; push = 50; }
        const press = want || (suicide && me[14] >= 1);
        const c = await p.eval(`(() => { const m = new DOMMatrix(getComputedStyle(document.getElementById('stick')).transform); return [m.e, m.f]; })()`);
        await f.move(1, c[0] + push * x / l, c[1] + push * z / l);
        if (press && !dash) await f.down(2, dx, dy); else if (!press && dash) await f.up(2);
        dash = press;
      }
      if (dash) await f.up(2);
      await f.up(1);
      await until('the result', () => p.shown('card'));
      const v = (await state(p)).v, title = await p.text('title');
      if (v[3] === 0) {
        assert.equal(title, 'You win!');
        if (!won++) { await sleep(700); await shot(p, 'winner'); }
      } else {
        assert.match(title, /wins/); assert.equal(await p.text('place'), 'Place 2 of 2'); lost++;
        if (suicide) await shot(p, 'lost');
      }
      played.push(title);
      const r = await until('the batch of the round', () => s.batches.filter(x => x.mode === 'round')[rounds - 1]);
      assert.deepEqual(Object.keys(r.m).sort(), ['bot_level', 'bots', 'dashes', 'falls', 'hits', 'jumps', 'minigame', 'place', 'seconds']);
      assert.equal(r.m.place, v[3] === 0 ? 1 : 2); assert.equal(r.m.bots, 1); assert.ok(r.m.seconds > 0.2 && r.m.seconds < 60, JSON.stringify(r.m));
    }
    console.log(`     ${rounds} rounds: ${played.join(', ')}`);
    assert.ok(won && lost, 'both ends of a round seen');
    assert.ok(s.batches.some(x => x.mode === 'round' && x.m.dashes > 0), 'dashes counted');
    const m = (await until('telemetry', () => s.batches.filter(x => x.mode === 'flat' && x.m.game_ms_p95 !== undefined).pop())).m;
    for (const n of ['game_phase', 'game_ms_p95', 'draw_ms_p95', 'balls', 'lives', 'fps']) assert.equal(typeof m[n], 'number', n);
    assert.equal(await p.eval('document.scrollingElement.scrollTop + scrollX + visualViewport.scale'), 1, 'nothing scrolled or zoomed');
    assert.equal(await p.eval('String(getSelection())'), '');
    quiet(p, 'without AR');
  }, b);
};

const flat2 = async (b, srv) => {
  await test('without AR: keyboard, left-handed, menu pauses, tuning, own fall and return, 8 balls, landscape', async () => {
    const s = srv.site('k'), p = await b.page(BASE + 'k/?try', { inject: [spy, tuned({ COUNTDOWN: 1, LIVES: 9 }), remember('bots', 7)] });
    await until('the card by itself', () => p.shown('card'), 20000);
    await p.click('go');
    await until('play', async () => (await phase(p)) === 2);
    await shot(p, 'play-portrait');
    const key = (type, code) => p.call('Input.dispatchKeyEvent', { type, code, key: code });
    await key('keyDown', 'ArrowLeft');
    // Pressed again if the ball was just in the air or falling: then a dash isn't possible.
    await until('keys', async () => { await key('keyDown', 'Space'); await sleep(100); await key('keyUp', 'Space'); const { input, dashes } = await state(p); return input[0] === -1 && dashes > 0; });
    await key('keyUp', 'ArrowLeft');
    await until('keys released', async () => (await state(p)).input.join() === '0,0,0');

    // The menu pauses; after it a countdown.
    await p.click('menu');
    await sleep(150);
    const tick = (await state(p)).v[0];
    await shot(p, 'menu');
    assert.equal(await p.shown('tag'), false, 'nothing about tracking here');
    await p.click('left');
    await p.click('tuneOpen');
    await shot(p, 'tuning');
    assert.equal(await p.eval(`document.querySelectorAll('#tuneList input').length`), numbersKnown);
    assert.equal(await p.shown('jumpButton') || await p.eval(`!document.getElementById('jumpButton').hidden`), numbersKnown > 18, 'a jump button only with a core that jumps');
    await p.eval(`(() => { const e = document.getElementById('tune-ACCEL'); e.value = 4; e.dispatchEvent(new Event('input')); })()`);
    await p.click('tuneSend');
    const t = await until('the numbers', () => s.batches.find(x => x.mode === 'tune'));
    assert.ok(t.m.ACCEL === 4 && t.m.COUNTDOWN === 1 && t.m.DRAG === 2.4 && Object.keys(t.m).length === numbersKnown, JSON.stringify(t.m));
    assert.deepEqual(await p.eval(`JSON.parse(localStorage.getItem('ar-ena.tune'))`), { COUNTDOWN: 1, LIVES: 9, ACCEL: 4 });
    assert.equal((await state(p)).v[0], tick, 'the round stands still');
    await p.click('tuneNormal');
    assert.deepEqual(await p.eval(`JSON.parse(localStorage.getItem('ar-ena.tune'))`), {});
    await p.click('tuneClose');
    await until('counting down', async () => /^[123]$/.test(await p.text('big')));
    assert.equal((await state(p)).v[0], tick);
    await until('going on', async () => (await state(p)).v[0] > tick);

    // Left-handed: the joystick is on the right now, dash on the left.
    await p.screen(915, 412, 90);
    await sleep(300);
    const f = new Fingers(p), [dx, dy] = await box(p, 'dashButton');
    assert.ok(dx < 200);
    await f.down(1, 750, 250); await f.move(1, 750, 310);
    await until('thumb down rolls to the player', async () => { const { input } = await state(p); return input && input[1] > 0.98; });
    await f.down(2, dx, dy);
    await shot(p, 'play-landscape-left-handed');
    await f.up(2);
    const lives = (await state(p)).v[18];
    await until('the own fall', async () => (await state(p)).v[19] === 2, 15000);
    await sleep(120);
    await shot(p, 'own-fall');
    await f.up(1);
    if (lives > 1) { await until('back with protection', async () => (await state(p)).v[19] === 4, 8000); await sleep(200); await shot(p, 'protected'); }
    quiet(p, 'keyboard');
  }, b);

  await test('jump and dash: slide between them, short taps, early dash, clear direction, left-handed, landscape, levels', async () => {
    const s = srv.site('j'), p = await b.page(BASE + 'j/?try&look=0', { inject: [spy, tuned({ COUNTDOWN: 1, LIVES: 9, SHRINK_AFTER: 180, PROTECT: 6, WAIT: 0.5, ACCEL: 1, DASH_SPEED: 0.7 }), remember('bots', 1)] });
    await until('the card', () => p.shown('card'), 20000);
    await p.eval(`document.querySelectorAll('#levels button')[1].click()`);
    await until('medium', async () => (await state(p)).levels.slice(-1)[0] === 2);
    assert.equal(await p.eval(`localStorage.getItem('ar-ena.level')`), '2');
    await shot(p, 'levels');
    await p.click('go');
    const f = new Fingers(p), jump = await box(p, 'jumpButton'), dash = await box(p, 'dashButton');
    assert.ok(Math.hypot(jump[0] - dash[0], jump[1] - dash[1]) > (jump[2] + dash[2]) / 2 + 4, 'a gap between the buttons');
    await until('play', async () => (await phase(p)) === 2);
    const count = async () => { const { jumps, dashes } = await state(p); return [jumps, dashes]; };
    const gets = (what, want) => until(what, async () => (await count()).join() === want.join()).catch(async e => { throw new Error(`${e.message}: ${await count()} instead of ${want}`); });
    const can = async () => { await until('ready again', async () => { const { v } = await state(p); return v[30] >= 1 && (v[19] === 1 || v[19] === 4) && v[21] < v[5] + 0.02; }, 15000); await sleep(100); };
    // Steering with one thumb, the other goes from jump to dash and back without being lifted.
    await f.down(1, 100, 700); await f.move(1, 100, 688);
    await until('steering', async () => (await state(p)).input[1] < -0.05);
    await can();
    await f.down(2, dash[0], dash[1]);
    await gets('dash', [0, 1]);
    // A thumb moved by 12 of 52 pixels only gives the direction all the same, at full length.
    near((await state(p)).aims[0].slice(0, 2), [0, -1], 0.01, 'direction of the dash');
    await sleep(200); // no jump during a dash
    await p.eval('__gm.events = []; __gm.top = 0');
    for (const k of [0.3, 0.6, 1]) await f.move(2, dash[0] + (jump[0] - dash[0]) * k, dash[1] + (jump[1] - dash[1]) * k);
    await gets('jump by sliding', [1, 1]);
    await until('the ball in the air', async () => { const { v } = await state(p); return v[21] > v[5] + 0.1; });
    await shot(p, 'jump');
    await until('buttons at rest in the air', async () => (await state(p)).events.includes(9) || p.eval(`!document.getElementById('jumpButton').classList.contains('ready') && !document.getElementById('dashButton').classList.contains('ready')`));
    await until('the landing', async () => (await state(p)).events.join().includes('8') && (await state(p)).events.includes(9));
    const { top, v: { 5: ball } } = await state(p);
    assert.ok(top - ball > 0.33 && top - ball < 0.42, 'height of the jump: ' + (top - ball));
    assert.ok((await state(p)).input[1] < -0.05, 'still steering');
    await f.move(1, 100, 700); await f.move(1, 100, 712); // back towards the middle
    await can();
    await f.move(2, dash[0], dash[1]);
    await gets('dash by sliding back', [1, 2]);
    await f.move(2, dash[0] + 6, dash[1] - 8); await f.move(2, dash[0] - 6, dash[1]);
    await sleep(150);
    await gets('no more while it stays there', [1, 2]);
    await f.up(2); await f.up(1);
    // Down and up at once, both before the next picture.
    const poke = id => p.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(), o = { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 77 }, d = document.getElementById('pad');
      d.dispatchEvent(new PointerEvent('pointerdown', o)); d.dispatchEvent(new PointerEvent('pointerup', o)); })()`);
    await can();
    // The events are the own ball's (slot 0, the first to join). A try ends in its landing after the jump, or in its fall: a fall is tried again.
    // A landing with no jump before it (coming back) does not count.
    const verdict = ev => { const i = ev.indexOf(8); if (i < 0) return ev.includes(3) ? 'fall' : null; const k = ev.slice(i + 1).find(x => x === 3 || x === 9); return k === 9 ? 'land' : k === 3 ? 'fall' : null; };
    for (let falls = 1; ; falls++) {
      await can();
      const [j0, d0] = await count();
      await p.eval('__gm.events = []');
      await poke('jumpButton');
      await gets('a short tap', [j0 + 1, d0]);
      await until('it lifts and lands or falls', async () => verdict((await state(p)).events) !== null, 15000);
      if (verdict((await state(p)).events) === 'land') break;
      if (falls === 4) throw new Error('four falls in a row');
    }
    // Dash pressed 0.1 s before it is ready, and much too early.
    // Small circles of the thumb keep the ball on the platform: towards the middle.
    const inwards = async () => { const { v } = await state(p), l = Math.hypot(v[20], v[22]) || 1; await f.move(1, 100 - 50 * v[20] / l, 700 - 50 * v[22] / l); };
    await f.down(1, 100, 700);
    const at = share => p.eval(`new Promise(done => { const go = () => { if (__gm.view[30] >= ${share} && __gm.view[30] < 1) { const r = document.getElementById('dashButton').getBoundingClientRect(), o = { clientX: r.x + 50, clientY: r.y + 50, pointerId: 78 }, d = document.getElementById('pad');
      d.dispatchEvent(new PointerEvent('pointerdown', o)); d.dispatchEvent(new PointerEvent('pointerup', o)); done(__gm.view[30]); } else requestAnimationFrame(go); }; go(); })`);
    const seen = async () => (await state(p)).v[30];
    // A fall or the bot can spoil a try (coming back makes the dash ready at once), so there are a few.
    for (let tries = 1; ; tries++) {
      try {
        await can(); await inwards();
        const [j, n] = await count();
        await poke('dashButton');
        await gets('dash', [j, n + 1]);
        await until('it rests', async () => (await seen()) < 0.5, 1500);
        await inwards();
        const press = await at(0.95);
        await gets(`the early press at ${press}`, [j, n + 2]);
        await until('it rests', async () => (await seen()) < 0.4, 1500);
        await at(0.4);
        await until('ready', async () => (await seen()) >= 1);
        await sleep(300);
        await gets('a press far too early is forgotten', [j, n + 2]);
        break;
      } catch (e) { if (tries === 4) throw e; }
    }
    await f.move(1, 100, 500);
    await until('coming back', async () => (await state(p)).v[19] === 4, 20000);
    await f.up(1);
    await until('landed', async () => { const { v } = await state(p); return v[21] < v[5] + 0.01; });
    await shot(p, 'heavy');
    await p.eval(`document.getElementById('left').click()`);
    for (const [w, h, angle] of [[412, 915, 0], [915, 412, 90], [360, 640, 0]]) {
      await p.screen(w, h, angle);
      await sleep(200);
      await can();
      const n = await count(), a = await box(p, 'jumpButton'), d = await box(p, 'dashButton');
      assert.ok(d[0] < a[0] && [a, d].every(([x, y, r]) => x > r / 2 && y > r / 2 && y < h - r / 2), 'dash at the edge, jump beside it');
      await f.down(2, a[0], a[1]); await f.up(2);
      await gets(`jump, left-handed at ${w}`, [n[0] + 1, n[1]]);
      if (w === 915) await shot(p, 'left-handed-landscape');
    }
    const key = (type, code) => p.call('Input.dispatchKeyEvent', { type, code, key: code });
    for (const code of ['KeyJ', 'ShiftLeft']) { await can(); const n = await count(); await key('keyDown', code); await key('keyUp', code); await gets(code, [n[0] + 1, n[1]]); }
    quiet(p, 'jump');
  }, b);

  await test('heavy ball: a bright ring shows after a fall, runs down like a clock and is gone with the protection', async () => {
    const p = await b.page(BASE + 'h/', { inject: [spy] });
    // The real core and the real drawing, step by step; the ring is read right after each picture.
    await p.eval(`void (async () => { window.__heavy = null;
      const [{ Look }, { LocalGame }, { FlatView }] = await Promise.all(['look', 'game', 'flat'].map(m => import('./js/' + m + '.js')));
      const c = document.createElement('canvas'); c.width = c.height = 600;
      const gl = c.getContext('webgl2', { antialias: false }), a = new Look(gl, { theme: '${NEON}', level: 1, fixed: true }), g = await LocalGame.load(), seen = [];
      g.tune(13, 3); g.start(1);
      let v, i = 0, bright = 0;
      const host = { gl, canvas: c, half: () => [0.12, 0.12], onFrame: f => {
        a.draw(f.projection, f.view, 1, 0.12, v, -1, i * 33, null); // as another player sees it: without the white arrow and pattern
        const px = new Uint8Array(4); bright = 0;
        for (let w = 0; w < 72; w++) {
          const at = [(v[20] + v[5] * 2.17 * Math.cos(w * Math.PI / 36)) * 0.12, ${HIGH} * 0.12, (v[22] + v[5] * 2.17 * Math.sin(w * Math.PI / 36)) * 0.12, 1], q = [0, 1, 2, 3].map(r => at.reduce((n, e, k) => n + f.view[k * 4 + r] * e, 0)), o = [0, 1, 2, 3].map(r => q.reduce((n, e, k) => n + f.projection[k * 4 + r] * e, 0));
          gl.readPixels((o[0] / o[3] + 1) * 300, (o[1] / o[3] + 1) * 300, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          if (px[0] > 165 && px[1] > 165 && px[2] > 165) bright++;
        } } }, view = new FlatView(host);
      view.running = true; const wait = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = () => 0;
      g.start(1); v = g.view(0); while (!a.ready) { view.frame(0); await new Promise(r => setTimeout(r, 15)); }
      let heavy = false, after = 0;
      for (; i < 1200 && after < 20; i++) {
        g.input(0, heavy ? 0 : 1, 0);
        v = g.view(i * 33); g.events().forEach(e => { if (e.kind !== 1) a.event(e, i * 33); }); // hits flash as white as the ring
        const state = v[19];
        if (state === 4) heavy = true;
        if (!heavy) continue;
        if (state !== 4) after++;
        if (i % 3 && state === 4) continue; // software drawing is slow
        view.frame(i * 33); await new Promise(r => setTimeout(r));
        if (v[21] < v[5] + 0.01) seen.push([state, v[31], bright]);
      }
      window.__heavy = seen;
    })().catch(e => { window.__heavy = [String(e)]; })`);
    const seen = await until('the ring to go', () => p.eval('__heavy'), 60000);
    const mean = l => l.reduce((n, x) => n + x[2], 0) / l.length, part = (from, to) => mean(seen.filter(x => x[0] === 4 && x[1] > from && x[1] <= to));
    const [early, middle, late, gone] = [part(2, 2.7), part(1.2, 1.8), part(0, 0.4), mean(seen.filter(x => x[0] === 1).slice(8))];
    console.log(`     bright places of 72: ${[early, middle, late, gone].map(x => x.toFixed(0)).join(', ')}`);
    assert.ok(early > middle + 8 && middle > late + 8 && late < 15 && gone < 4);
    quiet(p, 'heavy');
  }, b);

  await test('drawing: 8 and 16 balls, calls and triangles', async () => {
    const p = await b.page(BASE + 'd/?try', { inject: [spy, remember('bots', 7)] });
    await until('the card', () => p.shown('card'), 20000);
    for (const [n, level, calls, most] of [[8, 0, 10, 14000], [16, 0, 10, 20000], [16, 1, 13, 40000], [16, 2, 15, 75000]]) {
      await p.eval(`void (async () => { window.__drawn = null;
        const [{ Look }, { LocalGame }, { FlatView }] = await Promise.all(['look', 'game', 'flat'].map(m => import('./js/' + m + '.js')));
        const c = document.createElement('canvas'); c.width = 412; c.height = 915; // software drawing: the calls count, not the pixels
        const gl = c.getContext('webgl2', { antialias: true }), a = new Look(gl, { theme: '${NEON}', level: LEVEL, fixed: true }), g = await LocalGame.load(), ms = [];
        g.start(${n - 1});
        for (let k = 0; k < 16; k++) a.look(k, 'Somebody ' + k, k, k);
        const host = { gl, canvas: c, half: () => [0.12, 0.12], onFrame: f => { const t = performance.now(); a.draw(f.projection, f.view, f.strength, 0.12, v, g.me, i * 66, null); ms.push(performance.now() - t); } }, view = new FlatView(host);
        view.running = true; window.requestAnimationFrame = () => 0;
        let v = g.view(0), i = 0;
        while (!a.ready) { view.frame(0); await new Promise(r => setTimeout(r, 15)); }
        ms.length = 0;
        for (; i < 60; i++) { v = g.view(i * 66); g.events().forEach(e => a.event(e, i * 66)); view.frame(i * 66); gl.finish(); await new Promise(r => setTimeout(r)); }
        gl.finish(); ms.sort((x, y) => x - y);
        const r = [ms[30], ms[57], a.calls, a.triangles, gl.getError()]; gl.getExtension('WEBGL_lose_context').loseContext(); window.__drawn = r;
      })().catch(e => { window.__drawn = [String(e)]; })`.replace('LEVEL', level));
      const r = await until('60 pictures', () => p.eval('__drawn'), 60000);
      console.log(`     ${n} balls, level ${level}: median ${r[0].toFixed(2)} ms, 95% ${r[1].toFixed(2)} ms of JavaScript for drawing, ${r[2]} calls, ${Math.round(r[3])} triangles`);
      assert.equal(r[4], 0); assert.ok(r[2] <= calls, `${r[2]} calls: one for each material of the arena, the table, balls of two sorts, marks, names, and the shadows`); assert.ok(r[3] < most, r[3] + ' triangles');
    }
  }, b);
};

// The platform covers the tracker, the rim is where the pose puts it. pose: true view; size in pixels of the shot.
const shines = ([r, g, b]) => (g > 200 && b > 200 && r < 190) || (r > 215 && g < 170 && b > 110 && r - g > 70 && b - g > 20) || (b > 225 && r > 120 && g > 120 && b - Math.min(r, g) > 40); // the tube in cyan, pink or between them, not its glow on the table
// Balls and names may cover it. Each picture comes with the game's view v taken right after it, so the places behind a ball are known.
// The platform's pose is the same in all pictures of one call; a caller whose pose changes between pictures calls this once per pose.
// Pictures go on, 300 ms apart, until 18 places, 3 degrees apart, came free of balls, names and panels; a place is right if a picture where it is free shines.
// The places behind the balls and their names, from the game's view v: a function of a screen point.
const coverOf = (v, view, k, toScreen) => {
  const balls = [];
  for (let s = 16; s < 272; s += 16) if (v[s] && v[s + 3]) {
    const p = [v[s + 4] * 0.12, (v[s + 5] + HIGH) * 0.12, v[s + 6] * 0.12], q = toScreen(pixel(view, k, p)), z = -(view[2] * p[0] + view[6] * p[1] + view[10] * p[2] + view[14]);
    const one = toScreen(pixel(view, k, [0, 0, 0])), two = toScreen([pixel(view, k, [0, 0, 0])[0] + k.fx, pixel(view, k, [0, 0, 0])[1]]), r = (two[0] - one[0]) * v[5] * 0.12 / z;
    balls.push([q, r * 1.1]);
  }
  return q => balls.some(([[x, y], r]) => Math.hypot(q[0] - x, q[1] - y) < r || (Math.abs(q[0] - x) < 60 && q[1] < y && q[1] > y - r - 34));
};
// Every ball stands where the core says: its colour is there. `near` that place, since the picture is a little older than the view.
const checkBalls = (png, v, view, k, toScreen, hidden, what) => {
  let n = 0;
  for (let slot = 0; slot < 16; slot++) {
    const s = 16 + slot * 16;
    if (!v[s] || v[s + 3] !== 1) continue;
    const put = up => toScreen(pixel(view, k, [v[s + 4] * 0.12, (v[s + 5] + up + HIGH) * 0.12, v[s + 6] * 0.12])), [x, y] = put(0), top = put(v[5]), c = COLORS[slot], most = Math.max(...c);
    if (x < 12 || y < 12 || x > png.w - 12 || y > png.h - 12 || hidden([x, y])) continue;
    // Light and shadow change how bright a ball is, but hardly the shares of red, green and blue.
    const same = p => { const m = Math.max(...p); return m > 60 && c.every((q, i) => Math.abs(q / most - p[i] / m) < 0.3); };
    const far = Math.max(8, Math.hypot(top[0] - x, top[1] - y) / 2); // a marble has white, too: look at its inner half
    let found = false;
    for (let i = -far; i <= far && !found; i += 2) for (let j = -far; j <= far && !found; j += 2) found = same(png.at(x + i, y + j));
    assert.ok(found, `${what}: the ball of slot ${slot} is not at ${x.toFixed(0)}, ${y.toFixed(0)}`);
    n++;
  }
  assert.ok(n > 0, what + ': no ball to be seen');
};
const checkPlatform = async (p, name, view, k, toScreen, hidden, what) => {
  await until('the arena drawn', () => p.eval(`document.getElementById('ar').dataset.theme === '${NEON}'`), 20000);
  await sleep(300);
  const t0 = Date.now(), places = new Map(); // angle -> right in some picture where it is free
  for (let shots = 0; ; shots++) {
    const png = await shot(p, `${name}-${shots}`), v = await still(p);
    if (!shots) checkBalls(png, v, view, k, toScreen, hidden, what);
    const covered = coverOf(v, view, k, toScreen);
    const R = 0.12, some = ([x, y]) => { for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (shines(png.at(x + i, y + j))) return true; return false; };
    for (let a = 0; a < 360; a += 3) {
      const q = toScreen(pixel(view, k, [R * 0.99 * Math.cos(a * D), R * HIGH, R * 0.99 * Math.sin(a * D)]));
      if (q[0] < 8 || q[1] < 8 || q[0] > png.w - 8 || q[1] > png.h - 8 || hidden(q) || covered(q)) continue;
      places.set(a, places.get(a) || some(q));
    }
    const n = places.size, hit = [...places.values()].filter(Boolean).length;
    if (n >= 18) { assert.ok(hit / n > 0.8, `${what}: rim at ${hit} of ${n} places`); return; }
    if (Date.now() - t0 > 10000) assert.fail(`${what}: only ${n} places came free of balls and names in 10 s (rim right at ${hit})`);
    await sleep(300);
  }
};

// During a round the wall has sunk: the platform's outline is checked as checkArena in run.mjs does it, just inside the rim the
// colour must be there, just outside it must not. The radius is the present one from the view. Places behind balls and names,
// or under the panels, are left out. Pictures go on, 300 ms apart, for at least 3 and until 15 rim and 10 outside places came free;
// 88% of the rim must be right and under 6% of the outside coloured.
const checkOutline = async (p, name, view, k, toScreen, hidden, what) => {
  // Rim: angle -> right in some picture where it is free. Outside: angle -> pictures where it is free, and where it is coloured;
  // a single coloured picture is taken as a passing glint, two or more as the colour being there.
  const t0 = Date.now(), rim = new Map(), free = new Map(), coloured = new Map();
  for (let shots = 0; ; shots++) {
    const png = await shot(p, `${name}-${shots}`), v = (await state(p)).v;
    // The word in the middle of the screen ("8 lives left") shows for a second now and then: a panel like the others.
    const words = await p.eval(`['big', 'small'].map(i => document.getElementById(i)).filter(e => e && e.textContent).map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })`);
    const covered = coverOf(v, view, k, toScreen), r = v[4] * 0.12, word = q => words.some(([l, t, rr, b]) => q[0] > l && q[0] < rr && q[1] > t && q[1] < b);
    const inside = q => q[0] > 8 && q[1] > 8 && q[0] < png.w - 8 && q[1] < png.h - 8 && !hidden(q) && !covered(q) && !word(q);
    const some = ([x, y]) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (shines(png.at(x + i, y + j))) return true; return false; };
    for (let a = 0; a < 360; a += 5) {
      const c = Math.cos(a * D), s = Math.sin(a * D);
      const inner = toScreen(pixel(view, k, [r * 0.99 * c, HIGH * 0.12, r * 0.99 * s])), outer = toScreen(pixel(view, k, [r * 1.3 * c, 0, r * 1.3 * s]));
      if (inside(inner)) rim.set(a, rim.get(a) || some(inner));
      if (inside(outer)) { free.set(a, (free.get(a) || 0) + 1); if (some(outer)) coloured.set(a, (coloured.get(a) || 0) + 1); }
    }
    const hitR = [...rim.values()].filter(Boolean).length, out = [...free.keys()], hitO = out.filter(a => coloured.get(a) > 1).length;
    const done = rim.size >= 15 && out.length >= 10 && shots >= 2, late = Date.now() - t0 > 10000;
    if (done || late) {
      console.log(`     ${what}: rim right inside at ${hitR} of ${rim.size} places, coloured outside at ${hitO} of ${out.length}`);
      if (late && !done) assert.fail(`${what}: only ${rim.size} rim and ${out.length} outside places came free in 10 s`);
      assert.ok(hitR / rim.size > 0.88, `${what}: rim seen at ${hitR} of ${rim.size} places`);
      assert.ok(hitO / out.length < 0.06, `${what}: colour outside the rim at ${hitO} of ${out.length} places`);
      return;
    }
    await sleep(300);
  }
};

const TAG = 0.045, W = 1280, H = 720, KNOWN = { fx: 0.78 * W, fy: 0.78 * W, cx: W / 2, cy: H / 2 }, VIEW_AT = (dx = 0, dy = 0) => lookAt([0.005 + dx, dy, 0.004], 0.5, 52 * D, 25 * D, 4 * D), VIEW = VIEW_AT();
const [trackSpy, fakeXr, track] = await Promise.all([readFile(join(here, 'spy.js'), 'utf8'), readFile(join(here, 'fake-xr.js'), 'utf8'), readFile(join(here, '../wasm/track.wasm'))]);
const bits = (await WebAssembly.instantiate(track, {})).instance.exports.trk_tag_bits(0) >>> 0;
const base = [trackSpy, spy, remember('tag', 45), remember('bots', 2), remember('theme', NEON)];

const camera = async (b, srv) => {
  await test('camera mode: the platform stands on the tracker, a round with touches, page in the background', async () => {
    const s = srv.site('c'), p = await b.page(BASE + 'c/', { inject: [...base, tuned({ COUNTDOWN: 1, LIVES: 9 })] });
    await begin(p);
    await sleep(500);
    await still(p);
    const w = 412, h = 915, z = Math.max(w / W, h / H), at = ([u, v]) => [(u - W / 2) * z + w / 2, (v - H / 2) * z + h / 2];
    const card = await p.eval(`document.getElementById('card').getBoundingClientRect().top`);
    await checkPlatform(p, 'camera', VIEW, KNOWN, at, q => q[1] > card - 4 || q[1] < 110, 'camera');
    await p.click('go');
    await until('play', async () => (await phase(p)) === 2);
    // The round, once the wall has sunk: the outline of the platform, where the pose puts it.
    await sleep(1500);
    // Under the menu and the stats at the top, and the joystick, Jump and Dash at the bottom.
    await checkOutline(p, 'camera-round', VIEW_AT(), KNOWN, at, q => q[1] > 690 || q[1] < 110, 'camera round');
    const f = new Fingers(p);
    await f.down(1, 90, 760); await f.move(1, 90, 700);
    // The clip's camera stands 25 degrees to the side: away from it is that much turned on the table.
    await until('the direction', async () => { const { input } = await state(p); return Math.hypot(input[0] + Math.sin(25 * D), input[1] + Math.cos(25 * D)) < 0.12; }).catch(async e => { throw new Error(e.message + ' ' + (await state(p)).input); });
    await shot(p, 'camera-play');
    // The page goes to the background: nothing is made up for, and it returns with a countdown.
    await p.eval(`window.__raf = HTMLVideoElement.prototype.requestVideoFrameCallback; document.getElementById('video').pause()`);
    const before = (await state(p)).v[0];
    await sleep(2600);
    await p.eval(`document.getElementById('video').play()`);
    await until('the way back', async () => /^[123]$|Paused/.test(await p.text('big')));
    assert.ok((await state(p)).v[0] - before < 40, 'steps made up for');
    await f.up(1);
    await until('telemetry of the game', () => s.batches.some(x => x.mode === 'camera' && x.m.game_phase === 2 && x.m.balls === 3 && x.m.lives > 0));
    await p.click('menu');
    await p.click('leave');
    assert.ok(await p.shown('start'));
    // A whole round with one life, from the start screen on.
    await p.eval(`localStorage.setItem('ar-ena.tune', '{"COUNTDOWN":1,"LIVES":1}')`);
    await p.call('Page.reload');
    await sleep(500);
    await until('the server', () => p.eval(`document.getElementById('dash').hidden === false`), 15000);
    await begin(p);
    await p.click('go');
    await until('play', async () => (await phase(p)) === 2);
    await f.down(1, 90, 760); await f.move(1, 90, 700);
    await until('the end of the round', () => p.shown('card'), 40000);
    await f.up(1);
    await until('play again', async () => (await p.text('go')) === 'Play again');
    await p.click('go');
    await until('the next round', async () => [1, 2].includes(await phase(p)) && !(await p.shown('card')));
    await until('the batch of the round', () => s.batches.some(x => x.mode === 'round'));
    quiet(p, 'camera');
  }, b);
};

const xr = async (b, srv) => {
  await test('WebXR (pretend ARCore): round, walking around, looking away, lost arena, screen lock and Continue', async () => {
    const centre = [0.2, -0.6, -0.4], table = Array.from(M.mul(M.poseOf([0, 0, 0, 1], centre), M.rotY(0.6))), k = { fx: 380, fy: 380, cx: 213, cy: 446 };
    const views = [lookAt(centre, 0.45, 55 * D, 0.6), lookAt(centre, 0.5, 50 * D, 0.6 + Math.PI / 2), lookAt([3, -0.6, -0.4], 0.5, 50 * D, 0.6)];
    const conf = { tagBits: bits, tag: TAG, table, views, projection: Array.from(M.projection(k, { x: 0, y: 0, w: 412, h: 915 })), image: { w: 720, h: 1600 }, shift: 0, hit: null, noise: 1 };
    const s = srv.site('x'), p = await b.page(BASE + 'x/', { inject: [...base, tuned({ COUNTDOWN: 1, LIVES: 9, SHRINK_AFTER: 180 }), renderTag.toString(), `window.__xr = ${JSON.stringify(conf)};`, fakeXr] });
    await begin(p);
    const card = await p.eval(`document.getElementById('card').getBoundingClientRect().top`);
    await sleep(1200);
    await still(p);
    await checkPlatform(p, 'xr', M.mul(views[0], table), k, q => q, q => q[1] > card - 4, 'webxr');
    await p.click('go');
    await until('play', async () => (await phase(p)) === 2);
    // Before the viewer walks: the outline of the platform, where the pose puts it.
    await sleep(1500);
    const shifted = M.mul(views[0], table);
    await checkOutline(p, 'xr-round', shifted, k, q => q, q => q[1] > card - 4, 'webxr round');
    const f = new Fingers(p), points = what => async want => until(what, async () => { const { input } = await state(p); return Math.hypot(input[0] - want[0], input[1] - want[1]) < 0.08; }).catch(async e => { throw new Error(e.message + ' ' + (await state(p)).input); });
    await f.down(1, 90, 760); await f.move(1, 90, 700);
    await points('straight on')([0, -1]);
    await p.eval('__xr.phase = 1'); // the player walks to the right side of the table, the thumb still up
    await points('from the right side')([-1, 0]);
    await shot(p, 'xr-play');

    const paused = async why => { await until('the pause: ' + why, async () => (await p.text('big')) === 'Paused' && (await p.text('small')).includes(why), 6000); const t = (await state(p)).v[0]; await sleep(400); assert.equal((await state(p)).v[0], t, 'it stands still'); return t; };
    const on = async t => { await until('a countdown', async () => /^[123]$/.test(await p.text('big')), 12000); await until('going on', async () => (await state(p)).v[0] > t, 15000); };
    // Under 2 seconds away nothing happens.
    await p.eval('new Promise(r => { __xr.phase = 2; setTimeout(() => { __xr.phase = 0; setTimeout(r, 200); }, 700); })');
    assert.doesNotMatch(await p.text('small'), /out of the picture/);
    await p.eval('__xr.phase = 2');
    let t = await paused('out of the picture');
    await p.eval('__xr.phase = 0');
    await on(t);
    await points('the thumb never left')([0, -1]);
    // The arena is gone, as after a screen lock; the direction stays.
    await p.eval(`__xr.showTag = false; __xr.newSpace(${JSON.stringify(Array.from(M.mul(M.poseOf([0, 0, 0, 1], [0.4, 0.1, -0.3]), M.rotY(1.1))))}, true)`);
    await sleep(500);
    near((await state(p)).input.slice(0, 2), [0, -1], 0.08, 'last good direction');
    t = await paused('Look at the tracker');
    await until('telemetry of the pause', () => s.batches.some(x => x.mode === 'webxr' && x.m.game_phase === 4));
    await shot(p, 'paused');
    await p.eval('__xr.showTag = true');
    await on(t);
    // The session ends; Continue goes on with the same round.
    await f.up(1);
    t = (await state(p)).v[0];
    await p.eval('__xr.session.end()');
    await until('the message', async () => /closed/.test(await p.text('noteText')) && p.shown('note'));
    const [x, y] = await p.eval(`(() => { const r = document.querySelector('#noteButtons button.main').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await p.tap(x, y);
    await on(t);
    const v = (await state(p)).v;
    assert.ok(v[1] === 2 && v[0] < t + 200, 'the same round');
    quiet(p, 'webxr');
  }, b);
};

const started = Date.now(), dir = await mkdtemp(join(tmpdir(), 'ar-ena-clips-')), srv = await serve(join(here, '..'), PORT, join(here, '../wasm/track.wasm'));
const browsers = [];
try {
  if (shotDir) await mkdir(shotDir, { recursive: true });
  await numbers();
  const frame = renderTag(VIEW, KNOWN, W, H, bits, TAG);
  await writeFile(join(dir, 'tag.y4m'), y4m([frame, frame], W, H));
  await Promise.all([flat, flat2, camera, xr].map(async run => {
    const b = await Browser.open(['--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${join(dir, 'tag.y4m')}`]);
    browsers.push(b);
    await run(b, srv);
  }));
} finally {
  await Promise.all(browsers.map(b => b.close()));
  srv.close();
  await rm(dir, { recursive: true, force: true });
}
console.log(`${failed ? failed + ' failed' : 'all passed'} in ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
