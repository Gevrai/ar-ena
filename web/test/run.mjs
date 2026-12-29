// Tests of the web side: `node web/test/run.mjs` ($CHROMIUM must be set). Options:
//   --real FILE   use this track.wasm instead of the stand-in (both ways can run at the same time)
//   --shots DIR   keep the screenshots there
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rm, mkdtemp } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { serve, Browser, readPng, until, sleep } from './tools.mjs';
import { renderTag, y4m, lookAt, pixel } from './render.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const option = n => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null), real = option('--real'), shotDir = option('--shots');
const PORT = +process.env.TEST_PORT || (real ? 20036 : 20035), BASE = `http://localhost:${PORT}/`;
// Pure modules, loaded without a browser; net.js is the only one that touches the page while loading.
const M = await import('../js/mat.js'), { toCamera, angleFrom, uprightNet, turnedOver } = await import('../js/motion.js'), { shape } = await import('../js/scene.js');
const { jitter, Recorder } = await import('../js/stats.js'), { TableFinder, Direction } = await import('../js/xr.js'), { Sizer } = await import('../js/sizer.js'), { greySize } = await import('../js/gpu.js');

const near = (a, b, e, what) => { assert.equal(a.length, b.length); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= e, `${what}: [${Array.from(a, n => n.toFixed(3))}] instead of [${Array.from(b, n => n.toFixed(3))}]`)); };
const D = Math.PI / 180, I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const ENOUGH_LOOKS = 3; // sightings that settle the table
let failed = 0;
const test = async (name, f, browser) => {
  const t = Date.now();
  try { const skip = await f(); console.log(`${skip ? 'skip' : 'ok  '} ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
  if (browser) await browser.tidy();
};

// ---- Numbers only
const numbers = async () => {
  await test('sensor axes, all four screen orientations, Android and iOS', () => {
    // The phone lies with its right edge (device x) up, then with its top (device y) up; spins about the same axis.
    const rate = { alpha: 0, beta: 0, gamma: 0 }, G = 9.81;
    const up = (acc, angle) => toCamera(rate, acc, angle, false).slice(3);
    near(up({ x: 0, y: G, z: 0 }, 0), [0, G, 0], 1e-9, 'upright');
    near(up({ x: G, y: 0, z: 0 }, 90), [0, G, 0], 1e-9, 'top to the left, right edge up');
    near(up({ x: 0, y: -G, z: 0 }, 180), [0, G, 0], 1e-9, 'upside down');
    near(up({ x: -G, y: 0, z: 0 }, 270), [0, G, 0], 1e-9, 'top to the right, left edge up');
    for (const a of [0, 90, 180, 270]) near(up({ x: 0, y: 0, z: G }, a), [0, 0, G], 1e-9, 'flat on the table, screen up');
    near(toCamera(rate, { x: 0, y: -G, z: 0 }, 0, true).slice(3), [0, G, 0], 1e-9, 'iOS has the opposite sign');
    // Rotation: 90 degrees per second about each device axis; the same on both systems, only the unit changes.
    const r = 90 * D, axis = (x, y, z, angle) => toCamera({ alpha: x * 90, beta: y * 90, gamma: z * 90 }, { x: 0, y: 0, z: 0 }, angle, false).slice(0, 3);
    for (const [angle, X, Y] of [[0, [r, 0, 0], [0, r, 0]], [90, [0, r, 0], [-r, 0, 0]], [180, [-r, 0, 0], [0, -r, 0]], [270, [0, -r, 0], [r, 0, 0]]]) {
      near(axis(1, 0, 0, angle), X, 1e-9, `device x at ${angle}`);
      near(axis(0, 1, 0, angle), Y, 1e-9, `device y at ${angle}`);
      near(axis(0, 0, 1, angle), [0, 0, r], 1e-9, `device z at ${angle}`);
    }
  });

  await test('screen angle: iOS by window.orientation in all four positions, Android unchanged', () => {
    // window.orientation and screen.orientation.angle as iOS 16 Safari says them: upright, top left, upside down, top right.
    assert.deepEqual([[0, 0], [90, 270], [180, 180], [-90, 90]].map(([w, a]) => angleFrom(true, w, a)), [0, 90, 180, 270], 'iOS 16');
    assert.deepEqual([[90, 90], [-90, 270]].map(([w, a]) => angleFrom(true, w, a)), [90, 270], 'newer iOS');
    assert.deepEqual([angleFrom(true, -90, undefined), angleFrom(true, undefined, 90), angleFrom(true, undefined, undefined)], [270, 90, 0], 'only one of the two');
    assert.deepEqual([0, 90, 180, 270].map(a => angleFrom(false, -90, a)), [0, 90, 180, 270], 'Android');
    assert.deepEqual([angleFrom(false, -90, undefined), angleFrom(false, undefined, undefined)], [270, 0]);
  });

  await test('gravity safety net: a wrong angle is turned back; flat, shaken, locked and turning phones are left alone', () => {
    const G = 9.81, up = [0, G, 0], down = [0, -G, 0];
    let t = 0;
    // Feeds "up" (screen axes) for ms at 60 Hz; returns whether the last sample was turned.
    const feed = (net, acc, angle, ms) => { let r; for (const end = t + ms; t < end; t += 1000 / 60) r = net(t, [0, 0, 0, ...(typeof acc === 'function' ? acc() : acc)], angle); return r; };
    let n = uprightNet();
    assert.equal(feed(n, down, 270, 400), false, 'not at once');
    assert.equal(feed(n, down, 270, 200), true, 'upside down for half a second');
    for (const [name, acc] of [['flat', [0, 0, G]], ['nearly flat', [0, 3, 9.3]], ['nearly flat, the other way', [0, -3, 9.3]], ['on its side', [G, 0, 0]]]) assert.equal(feed(n, acc, 270, 3000), true, 'stays turned: ' + name);
    assert.equal(feed(n, up, 270, 400), true);
    assert.equal(feed(n, up, 270, 200), false, 'clearly the other way');
    assert.equal(feed(n, down, 270, 600), true);
    assert.equal(feed(n, down, 0, 20), false, 'a new angle starts afresh');
    assert.equal(feed(n, down, 90, 400), false);
    for (const angle of [0, 180]) assert.equal(feed(uprightNet(), down, angle, 5000), false, `rotation lock, upside down at ${angle}`);
    for (const acc of [[0, -3, 9.3], [-9, -4, 0], [0, -17, 0], [0, -4, 0]]) assert.equal(feed(uprightNet(), acc, 90, 5000), false, 'not clear: ' + acc);
    let i = 0;
    assert.equal(feed(uprightNet(), () => (i++ % 20 < 10 ? down : [0, -15, 0]), 90, 5000), false, 'shaken');
    n = uprightNet();
    assert.equal(feed(n, up, 90, 2500), false);
    assert.equal(feed(n, down, 90, 5000), false, 'locked sideways, then turned right round: that angle was right');
    assert.equal(feed(n, down, 270, 700), true, 'the other angle is not trusted yet');
    // A correct browser that is a moment late while the phone turns from one side to the other.
    n = uprightNet();
    feed(n, up, 90, 1000);
    assert.equal(feed(n, down, 90, 300), false);
    assert.equal(feed(n, up, 270, 1000), false);
    assert.deepEqual(turnedOver([1, 2, 3, 4, 5, 6]), [-1, -2, 3, -4, -5, 6]);
  });

  await test('projection, its inverse and the crop agree with the pixel formula', () => {
    const k = { fx: 500, fy: 510, cx: 330, cy: 230 }, V = lookAt([0.02, 0, 0.01], 0.5, 50 * D, 20 * D, 10 * D), p = [0.05, 0.01, -0.03];
    const win = M.coverWindow(640, 480, 412, 915), P = M.projection(k, win), [u, v] = pixel(V, k, p);
    const c = M.mul(P, M.mul(V, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...p, 1])).slice(12);
    near([c[0] / c[3], c[1] / c[3]], [2 * (u - win.x) / win.w - 1, 1 - 2 * (v - win.y) / win.h], 1e-5, 'screen point');
    const back = M.intrinsics(M.projection(k, { x: 0, y: 0, w: 640, h: 480 }), 640, 480);
    near(Object.values(back), [500, 510, 330, 230], 1e-3, 'intrinsics');
    const ray = M.rayOf(P, c[0] / c[3], c[1] / c[3]), at = [0, 1, 2].map(i => V[i] * p[0] + V[4 + i] * p[1] + V[8 + i] * p[2] + V[12 + i]);
    near(ray, at.map(n => n / Math.hypot(...at)), 1e-5, 'ray');
    near(M.mul(M.invertRigid(V), V), I, 1e-6, 'inverse');
    near(M.poseOf(M.quatOf(V), V.slice(12, 15)), V, 1e-6, 'quaternion and back');
  });

  await test('placing by hand: level, front edge to the player', () => {
    const el = 40 * D, V = M.handView([0, 0, -1], 0.6, [0, Math.cos(el), Math.sin(el)]);
    near(V, lookAt([0, 0, 0], 0.6, el, 0), 1e-6, 'view');
    const down = M.handView([0, 0, -1], 0.6, [0, 0, 1]);
    near(down.slice(4, 7), [0, 0, 1], 1e-6, 'straight down'); near(down.slice(8, 11), [0, -1, 0], 1e-6, 'bottom edge at the bottom of the screen');
  });

  // WebXR's own mathematics: a camera that walks around a table, noisy sightings, some of them wrong.
  await test('WebXR table finder: noise, outliers, moved tracker, change of base', () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    const table = M.mul(M.poseOf([0, 0, 0, 1], [0.3, -0.7, -0.5]), M.rotY(0.7)), other = M.mul(M.poseOf([0, 0, 0, 1], [0.1, -0.7, -0.4]), M.rotY(-1));
    const sight = (T, i, wrong) => {
      const world = lookAt([0.3, -0.7, -0.5], 0.5 + 0.1 * rnd(), (40 + 20 * rnd()) * D, i * 0.2), cam = M.invertRigid(world), raw = M.mul(world, T);
      const e = wrong ? 0.2 : 0.004;
      return [cam, M.mul(M.mul(M.rotZ(rnd() * (wrong ? 1 : 0.02)), M.poseOf([0, 0, 0, 1], [rnd() * e, rnd() * e, rnd() * e])), raw)];
    };
    const f = new TableFinder();
    f.add(...sight(table, 0)); f.add(...sight(table, 1));
    assert.equal(f.table, null, 'two sightings are not enough');
    for (let i = 2; i < 24; i++) f.add(...sight(table, i, i % 5 === 0));
    near(f.table.slice(12, 15), table.slice(12, 15), 0.0015, 'position');
    assert.ok(M.angleBetween(M.quatOf(f.table), M.quatOf(table)) < 0.4 * D, 'rotation');
    for (let i = 0; i < 9; i++) f.add(...sight(other, i));
    near(f.table.slice(12, 15), other.slice(12, 15), 0.003, 'the tracker was moved');
    const b = M.mul(M.rotY(1), M.poseOf([0, 0, 0, 1], [1, 2, 3])), want = M.mul(b, f.table);
    f.rebase(b);
    near(f.table, want, 1e-5, 'other base');
  });

  await test('WebXR table finder: noise is no moved tracker, near and calm sightings count more, corrections come gently', () => {
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return 2 * seed / 2147483647 - 1; };
    const table = M.mul(M.poseOf([0, 0, 0, 1], [0.3, -0.7, -0.5]), M.rotY(0.7)), at = d => lookAt([0.3, -0.7, -0.5], d, 45 * D, 0.4);
    const off = f => Math.hypot(...[12, 13, 14].map(i => f.table[i] - table[i])) * 1000;
    const see = (f, i, d, error, more) => { // the error is along the line of sight, where it is largest
      const V = at(d), raw = M.mul(V, table);
      raw[14] += error;
      f.add(M.invertRigid(V), raw, { t: i * 250, side: 15 / d, ...more });
    };
    // Two groups that disagree, in turns: no table, rather than one in the middle.
    const two = new TableFinder();
    for (let i = 0; i < 12; i++) { see(two, i, 0.4, i % 2 ? 0.1 : 0); assert.equal(two.table, null, `a table between two groups after ${i + 1}`); }
    // Far away, errors of up to 7 cm that don't agree with each other: 5 minutes without a restart.
    const f = new TableFinder();
    for (let i = 0; i < 20; i++) see(f, i, 1.2, rnd() * 0.005);
    for (let i = 20; i < 1200; i++) see(f, i, 1.2, rnd() < 0 ? 0.05 + 0.02 * rnd() : -0.05 + 0.02 * rnd());
    assert.equal(f.restarts, 0, 'restarts by noise');
    // Walking away or moving fast doesn't spoil a table seen well: these sightings are all 2 cm wrong.
    const g = new TableFinder();
    for (let i = 0; i < 20; i++) see(g, i, 0.4, rnd() * 0.003);
    for (let i = 20; i < 40; i++) see(g, i, 1.2, 0.02 + rnd() * 0.003);
    assert.ok(off(g) < 3, 'far ones pull it by ' + off(g));
    const h = new TableFinder();
    for (let i = 0; i < 20; i++) see(h, i, 0.4, rnd() * 0.003);
    for (let i = 20; i < 40; i++) see(h, i, 0.4, 0.02 + rnd() * 0.003, { speed: 0.6, turn: 1 });
    assert.ok(off(h) < 3, 'fast ones pull it by ' + off(h));
    // It goes on improving, and what is drawn follows without a jump.
    const e = new TableFinder();
    for (let i = 0; i < 4; i++) see(e, i, 0.8, 0.02);
    assert.ok(off(e) > 15);
    let before = e.show(1000), most = 0;
    for (let i = 4; i < 240; i++) {
      see(e, i, 0.4, rnd() * 0.003);
      for (let t = i * 250; t < i * 250 + 250; t += 33) { const now = e.show(t); most = Math.max(most, M.apart(now, before).far * 1000); before = now; }
    }
    assert.ok(off(e) < 1 && M.apart(before, table).far < 0.0015, 'ends off by ' + off(e));
    assert.ok(most < 1, `largest step ${most} mm`);
    assert.ok(e.spread().mm < 3 && e.spread().deg < 0.1, JSON.stringify(e.spread()));
  });

  await test('WebXR way up of the picture: never mixed, settled by agreement, taken back when wrong', () => {
    const V = lookAt([0, 0, 0], 0.5, 50 * D, 0.3), good = [M.invertRigid(V), V], bad = [M.invertRigid(V), M.mul(M.mul(M.rotZ(Math.PI), M.poseOf([0, 0, 0, 1], [0.1, 0, 0])), V)];
    for (const right of [true, false]) {
      const w = new Direction();
      let looks = 0;
      while (!w.sure && looks < 20) { const flip = w.next(); looks++; w.heard(flip, flip === right ? good : null); }
      assert.ok(w.flip === right && looks <= 6, `settled after ${looks}`);
      near(w.finder.table, I, 1e-6, 'table');
      // One stray sighting the wrong way changes nothing, and the settled finder never gets it.
      w.heard(!right, bad);
      assert.ok(w.flip === right && w.finder.n === ENOUGH_LOOKS);
      // The tracker out of sight for long, then back.
      for (let i = 0; i < 50; i++) assert.equal(w.heard(w.next(), null), false);
      for (let i = 0; i < 8; i++) { const flip = w.next(); w.heard(flip, flip === right ? good : null); }
      assert.equal(w.flip, right);
      // Wrong: the settled way sees nothing, the other one agrees.
      let turned = 0;
      for (let i = 0; i < 40; i++) { const flip = w.next(); if (w.heard(flip, flip !== right ? good : null)) turned++; }
      assert.ok(w.flip === !right && turned === 1, 'taken back');
      near(w.finder.table, I, 1e-6, 'table of the other way');
    }
  });

  await test('jitter: known noise measured, slow drift and moving phone left out', () => {
    let n = 0;
    const poses = (amp, speed) => Array.from({ length: 30 }, (_, i) => ({ t: i * 33, view: M.mul(M.poseOf([0, 0, 0, 1], [amp * (i % 2 ? 1 : -1) + speed * i * 0.033, 0, -0.5]), M.rotY(0.01 * (n++ % 2 ? 1 : -1))) }));
    const j = jitter(poses(0.001, 0.01), 0.01);
    assert.ok(Math.abs(j.mm - 1) < 0.05 && Math.abs(j.deg - 0.573) < 0.03, JSON.stringify(j));
    assert.equal(jitter(poses(0.001, 0.2), 0.01), null, 'table moves through the picture');
    assert.equal(jitter(poses(0.001, 0), 0.5), null, 'phone turns');
  });

  await test('picture size: strong phone 1280, weak phone 640, no swinging, small camera, fixed and held', () => {
    // cost(size, second) in ms, 30 pictures a second; returns the size second by second.
    const run = (cost, seconds, source = 1280, s = new Sizer()) => Array.from({ length: seconds }, (_, sec) => {
      for (let i = 0; i < 30; i++) s.add(cost(s.max, sec), source, (sec + i / 30) * 1000);
      return s.max;
    });
    const area = (ms, base = 0) => size => base + ms * (size / 1280) ** 2, changes = l => l.filter((v, i) => i && v !== l[i - 1]).length;
    assert.equal(run(area(12), 10).pop(), 1280, 'strong');
    assert.equal(run(area(90), 10).pop(), 640, 'weak');
    const middle = run(area(30), 60);
    assert.equal(middle.pop(), 960, 'in between'); assert.equal(changes(middle), 0);
    // Cheap while the tracker is in sight, dear when it is lost, in turns of 3 seconds: few changes in 5 minutes.
    const turns = run((size, sec) => area(Math.floor(sec / 3) % 2 ? 60 : 8)(size), 300);
    assert.ok(changes(turns) <= 14, 'swings: ' + changes(turns));
    assert.ok(run(area(1), 20, 640).every(v => v <= 960), 'a camera of 640 gives no more');
    const f = new Sizer(); f.fixed = 1280;
    assert.equal(run(area(200), 5, 1280, f).pop(), 1280, 'fixed');
    const h = new Sizer(), before = h.max; h.keep(true);
    assert.equal(run(area(200), 5, 1280, h).pop(), before, 'held while recording');
    h.keep(false);
    assert.equal(run(area(200), 5, 1280, h).pop(), 640, 'free again');
    assert.deepEqual([greySize(1280, 720, 960), greySize(720, 1280, 640), greySize(640, 480, 1280)], [{ w: 960, h: 540 }, { w: 360, h: 640 }, { w: 640, h: 480 }]);
  });

  await test('recording format ARR1', async () => {
    const r = new Recorder(10);
    r.frame(12.5, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 4, 2, 30);
    r.imu(13.5, [1, 2, 3, 4, 5, 6]);
    r.pose(12.5, new Float32Array(16).fill(7));
    readRecording(Buffer.from(await r.blob({ fx: 1 }).arrayBuffer()), (h, recs) => {
      assert.equal(h.fx, 1);
      assert.deepEqual(recs.map(x => [x.kind, x.t, x.data.length]), [[1, 12.5, 12], [2, 13.5, 24], [3, 12.5, 64]]);
      assert.equal(recs[2].data.readFloatLE(60), 7);
      assert.equal(recs[0].data.readUInt16LE(0), 4); assert.equal(recs[0].data[4], 1); assert.equal(recs[1].data.readFloatLE(20), 6);
    });
    const big = new Recorder(10);
    for (let i = 0; i < 300; i++) big.frame(i, new Uint8Array(640 * 480), 640, 480, 30);
    assert.ok(big.bytes < 64e6 && big.bytes > 30e6, 'full recording fits: ' + big.bytes);
  });
};
const readRecording = (b, f) => {
  assert.equal(b.toString('latin1', 0, 4), 'ARR1');
  const n = b.readUInt32LE(4), header = JSON.parse(b.toString('utf8', 8, 8 + n)), recs = [];
  let at = 8 + n;
  while (at < b.length) { const len = b.readUInt32LE(at + 9); recs.push({ kind: b[at], t: b.readDoubleLE(at + 1), data: b.subarray(at + 13, at + 13 + len) }); at += 13 + len; }
  assert.equal(at, b.length);
  f(header, recs);
};

// ---- In the browser
const TAG = 0.045, W = 1280, H = 720, KNOWN = { fx: 0.78 * W, fy: 0.78 * W, cx: W / 2, cy: H / 2 }, VIEW = lookAt([0.005, 0, 0.004], 0.42, 52 * D, 25 * D, 4 * D);
const [fakeTrack, fakeXr, spy] = await Promise.all(['fake-track.js', 'fake-xr.js', 'spy.js'].map(f => readFile(join(here, f), 'utf8')));
const wasm = await WebAssembly.instantiate(await readFile(real || join(here, '../wasm/track.wasm')), {});
const patterns = [0, 1, 2, 3].map(i => wasm.instance.exports.trk_tag_bits(i) >>> 0).filter(v => v), bits = patterns[0];
// The tests' tracker is 45 mm; the page starts with 41, so it is told.
const inject = [real ? spy : `window.__bits = ${JSON.stringify(patterns)};` + fakeTrack, `localStorage.getItem('ar-ena.tag') || localStorage.setItem('ar-ena.tag', '45')`];
const shots = {}, jumps = [];
const shot = async (page, name) => { const b = await page.shot(); shots[name] = b; if (shotDir) await writeFile(join(shotDir, name + '.png'), b); return readPng(b); };
const cyan = ([r, g, b]) => g > 150 && b > 150 && r < 130;

// Where the arena must be in the screenshot: bright rim where the known pose puts it, none just outside, and the
// tracker itself uncovered. toScreen: from picture pixels to screenshot pixels.
const checkArena = (png, view, k, toScreen, what, { diameter = 0.24, tag = TAG, covered = [], tagVisible = true } = {}) => {
  const s = shape(diameter, tag), hits = { rim: [0, 0], out: [0, 0] };
  const inside = ([x, y]) => x > 8 && y > 8 && x < png.w - 8 && y < png.h - 8 && !covered.some(c => x > c[0] - 6 && y > c[1] - 6 && x < c[2] + 6 && y < c[3] + 6);
  const some = ([x, y], f) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (f(png.at(x + i, y + j))) return true; return false; };
  for (let i = 0; i < 90; i++) {
    const a = i * 4 * D, at = (r, y) => toScreen(pixel(view, k, [r * Math.cos(a), y, r * Math.sin(a)]));
    for (const [n, p] of [['rim', at(s.R - s.rim / 2, s.H)], ['out', at(s.R * 1.17, 0)]]) {
      if (!inside(p)) continue;
      hits[n][1]++;
      if (some(p, cyan)) hits[n][0]++;
    }
  }
  assert.ok(hits.rim[1] >= 15, `${what}: too little of the rim in view (${hits.rim[1]})`);
  assert.ok(hits.rim[0] / hits.rim[1] > 0.88, `${what}: rim seen at ${hits.rim[0]} of ${hits.rim[1]} places`);
  assert.ok(hits.out[0] / hits.out[1] < 0.06, `${what}: colour outside the rim at ${hits.out[0]} of ${hits.out[1]} places`);
  if (tagVisible) for (const [i, v] of [[-2.5, 25], [2.5, 25]]) {
    const c = png.at(...toScreen(pixel(view, k, [i * tag / 6, 0, 0])));
    assert.ok(c.every(n => Math.abs(n - v) < 45), `${what}: the tracker is covered or out of place: ${c}`);
  }
  return hits;
};
const cover = page => { const w = page.size.width * page.dpr, h = page.size.height * page.dpr, s = Math.max(w / W, h / H); return ([u, v]) => [(u - W / 2) * s + w / 2, (v - H / 2) * s + h / 2]; };
const overlays = page => page.eval(`['stats','menu','foot'].map(i => { const r = document.getElementById(i).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(v => v * ${page.dpr}); })`);
const ready = page => until('play button', () => page.eval(`(document.getElementById('play') || { disabled: true }).disabled === false`));
const quiet = (page, what, allowed = () => false) => assert.deepEqual(page.errors.filter(e => !allowed(e)), [], what + ': errors in the console');

const withTracker = async (b, srv) => {
  await test('camera: arena where the known pose puts it, upright, turned and other size', async () => {
    const s = srv.site('a'), p = await b.page(BASE + 'a/', { inject });
    await ready(p);
    await shot(p, 'start');
    await p.eval(`(() => { const n = document.getElementById('name'); n.value = 'test phone'; n.dispatchEvent(new Event('input')); })()`);
    await p.click('play');
    await until('telemetry on the tracker', () => s.batches.some(x => x.mode === 'camera' && x.m.pose_state === 1 && x.m.found_ratio === 1), 15000);
    checkArena(await shot(p, 'camera-portrait'), VIEW, KNOWN, cover(p), 'portrait', { covered: await overlays(p) });
    await p.screen(915, 412, 90);
    await sleep(700);
    checkArena(await shot(p, 'camera-landscape'), VIEW, KNOWN, cover(p), 'landscape', { covered: await overlays(p) });
    await p.click('menu');
    await sleep(100);
    await shot(p, 'settings-landscape');
    await p.eval(`(() => { const n = document.getElementById('size'); n.value = 16; n.dispatchEvent(new Event('input')); })()`);
    await p.click('close');
    await sleep(300);
    checkArena(await shot(p, 'camera-16cm'), VIEW, KNOWN, cover(p), '16 cm', { diameter: 0.16, covered: await overlays(p) });

    const names = ['fps', 'detect_ms_p50', 'detect_ms_p95', 'read_ms_p50', 'found_ratio', 'reproj_px', 'lost_ms_max', 'brightness', 'saturated', 'contrast', 'imu_hz', 'frame_w', 'frame_h', 'distance_m', 'pose_state', 'jitter_mm', 'jitter_deg'];
    // Jitter needs 5 pictures in a second; software drawing on a busy machine doesn't always reach that.
    const whole = x => names.every(n => typeof x.m[n] === 'number'), last = () => JSON.stringify(s.batches[s.batches.length - 1]);
    const m = await until('a batch with all metrics', () => s.batches.filter(whole).pop(), 15000).catch(e => { throw new Error(`${e.message}, last: ${last()}`); });
    assert.equal(m.name, 'test phone');
    assert.ok(Math.abs(m.m.distance_m - Math.hypot(...VIEW.slice(12, 15))) < 0.01, 'distance ' + m.m.distance_m);
    assert.ok([640, 960].includes(m.m.frame_w) && m.m.frame_h === m.m.frame_w * 9 / 16, 'size used: ' + m.m.frame_w);
    await until('smaller pictures, since drawing by software is slow', () => p.eval('__fake.last.w === 640'));

    // Another picture size must not move the arena. The stand-in doesn't smooth, so it may differ more.
    const size = async n => { await p.eval(`(() => { const e = document.getElementById('grey'); e.value = ${n}; e.dispatchEvent(new Event('change')); })()`); await until('size ' + n, () => p.eval(`__fake.poses.slice(-3).every(x => x.w === ${n})`), 15000); };
    await size(1280);
    checkArena(await shot(p, 'camera-1280'), VIEW, KNOWN, cover(p), '1280', { diameter: 0.16, covered: await overlays(p) });
    await size(640);
    const poses = await p.eval('__fake.poses'), at = poses.map((x, i) => (i && x.w !== poses[i - 1].w ? i : 0)).filter(i => i).slice(-2);
    assert.deepEqual(at.map(i => poses[i].w), [1280, 640], 'both changes seen');
    for (const i of at) {
      const a = poses[i - 1].view, z = poses[i].view, mm = Math.hypot(a[12] - z[12], a[13] - z[13], a[14] - z[14]) * 1000, deg = M.angleBetween(M.quatOf(a), M.quatOf(z)) / D;
      assert.ok(mm < (real ? 1 : 3) && deg < (real ? 0.3 : 1.5), `jump from ${poses[i - 1].w} to ${poses[i].w}: ${mm.toFixed(2)} mm, ${deg.toFixed(2)} degrees`);
      jumps.push(`${poses[i - 1].w} to ${poses[i].w}: ${mm.toFixed(2)} mm ${deg.toFixed(2)} deg`);
    }
    // Nor may it creep elsewhere afterwards: the last pose of each size against the known one.
    await sleep(1500);
    for (const [name, v] of [['1280', poses[at[1] - 1].view], ['640', await p.eval('__fake.view()')]]) {
      const mm = Math.hypot(v[12] - VIEW[12], v[13] - VIEW[13], v[14] - VIEW[14]) * 1000, deg = M.angleBetween(M.quatOf(v), M.quatOf(VIEW)) / D;
      jumps.push(`${name} off by ${mm.toFixed(2)} mm ${deg.toFixed(2)} deg`);
      assert.ok(mm < 4 && deg < 2, jumps[jumps.length - 1]);
    }

    // A tab in the background and back.
    await p.eval(`Object.defineProperty(document, 'hidden', {value: true, configurable: true}); document.dispatchEvent(new Event('visibilitychange')); document.getElementById('video').pause()`);
    await sleep(300);
    await p.eval(`delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))`);
    const count = s.batches.length;
    await until('fps after coming back', () => s.batches.slice(count + 1).some(x => x.m.fps > 1 && x.m.pose_state === 1));
    quiet(p, 'camera');

    // The server can't reach the page's tracker, so the tag size of the tracker phone comes in as its batch.
    const tell = { device: 'old', name: 'old iPhone', t: Date.now(), mode: 'tracker', m: { tag_mm: 43.9 } };
    await p.eval(`fetch('api/telemetry', {method: 'POST', body: ${JSON.stringify(JSON.stringify(tell))}})`);
    await until('tag size from the tracker phone', async () => Math.abs((await p.eval('__fake.last.tag')) - 0.0439) < 1e-6);
  }, b);

  await test('camera: recording arrives complete', async () => {
    const s = srv.site('r'), p = await b.page(BASE + 'r/', { inject });
    await ready(p);
    await p.click('play');
    await until('telemetry', () => s.batches.length > 1, 15000);
    await p.eval(`document.getElementById('menu').click(); document.getElementById('record').click()`);
    const r = await until('the recording', () => s.recordings[0], 20000);
    readRecording(r.body, (h, recs) => {
      const f = recs.filter(x => x.kind === 1), n = h.width * h.height;
      near([h.fx, h.fy, h.cx, h.cy], [0.78 * h.width, 0.78 * h.width, h.width / 2, h.height / 2], 1e-6, 'lens in the header');
      assert.ok(h.tag_m === TAG && h.user_agent, JSON.stringify(h));
      assert.ok(f.length > 10 && f.every(x => x.data.length === 4 + n && x.data.readUInt16LE(0) === h.width), 'all of one size: ' + f.length);
      assert.ok(f[f.length - 1].t - f[0].t > 8000, 'covers 10 s');
      // Same picture as the clip, first row on top.
      const want = renderTag(VIEW, { fx: h.fx, fy: h.fy, cx: h.cx, cy: h.cy }, h.width, h.height, bits, TAG), got = f[5].data.subarray(4);
      let off = 0;
      for (let i = 0; i < want.length; i++) off += Math.abs(want[i] - got[i]);
      assert.ok(off / want.length < 4, 'grey values differ by ' + off / want.length);
    });
    // The track worker's tool reads it, takes lens and tag size from the header, and finds the tracker.
    const file = join(dir, 'round-trip.arr1');
    await writeFile(file, r.body);
    const { stdout } = await promisify(execFile)(process.execPath, [join(here, '../../track/bench.mjs'), '--replay', file]);
    assert.match(stdout, /found 100\.0%/, stdout);
    assert.ok(+/reprojection px: median ([\d.]+)/.exec(stdout)[1] < 0.5, stdout);
    quiet(p, 'recording');
  }, b);
};

const withoutTracker = async (b, srv) => {
  await test('nothing found: arena placed by hand, dimmed, turned; no server like on GitHub Pages', async () => {
    const p = await b.page(BASE + 'static/', { inject });
    await ready(p);
    await p.click('play');
    await until('the offer to place by hand', () => p.shown('byHand'), 15000);
    await shot(p, 'not-found');
    await p.click('byHand');
    await sleep(400);
    await shot(p, 'by-hand');
    {
      const v = await p.eval('Array.from(__fake.view())');
      assert.ok(Math.abs(Math.hypot(...v.slice(12, 15)) - 0.5) < 1e-3 && Math.abs(v[12]) < 1e-3, 'in the middle, 50 cm away');
      await p.tap(300, 500);
      await sleep(200);
      const u = await p.eval('Array.from(__fake.view())'), [x, y] = cover(p)(pixel(u, KNOWN, [0, 0, 0]));
      near([x, y], [300, 500], 1, 'the arena goes where the tap was');
      await p.mouse('mousePressed', 200, 300); await p.mouse('mouseMoved', 240, 300); await p.mouse('mouseMoved', 350, 300); await p.mouse('mouseReleased', 350, 300);
      const z = await p.eval('Array.from(__fake.view())'), turned = M.mul(M.invertRigid(u), z);
      assert.ok(Math.abs(Math.atan2(turned[8], turned[0]) - 1) < 0.05, 'turned by the drag');
      near(z.slice(12, 15), u.slice(12, 15), 1e-5, 'turning leaves it in place');
    }
    assert.match(await p.text('stats'), /from the sensors/);
    assert.equal(await p.eval(`document.getElementById('record').disabled`), true);
    assert.deepEqual([...new Set(srv.site('static').refused)], ['GET api/live'], 'nothing is sent where there is no server');
    quiet(p, 'no server', e => /api\/live/.test(e));
  }, b);

  await test('Chromium: motion events reach the tracker in camera axes at all four orientations', async () => {
    const p = await b.page(BASE + 's/', { inject });
    for (const type of ['gyroscope', 'accelerometer', 'linear-acceleration']) await p.call('Emulation.setSensorOverrideEnabled', { type, enabled: true, metadata: { available: true } });
    await b.call('Browser.grantPermissions', { permissions: ['sensors'], browserContextId: p.context });
    const feed = (type, x, y, z) => p.call('Emulation.setSensorOverrideReadings', { type, reading: { xyz: { x, y, z } } });
    await ready(p);
    await p.click('play');
    await until('frames', () => p.eval('__fake.frames > 1'), 15000);
    await feed('gyroscope', 0.5, 0.2, -0.3); await feed('accelerometer', 1, 9, 3); await feed('linear-acceleration', 0, 0, 0);
    for (const [angle, w, h, want] of [[0, 412, 915, [0.5, 0.2, -0.3, 1, 9, 3]], [90, 915, 412, [-0.2, 0.5, -0.3, -9, 1, 3]], [180, 412, 915, [-0.5, -0.2, -0.3, -1, -9, 3]], [270, 915, 412, [0.2, -0.5, -0.3, 9, -1, 3]]]) {
      await p.screen(w, h, angle);
      let got;
      await until(`sensors at ${angle} degrees`, async () => {
        got = await p.eval('__fake.imu.length ? __fake.imu[__fake.imu.length - 1].slice(1) : null');
        return got && got.every((v, i) => Math.abs(v - want[i]) < 0.06);
      }, 10000).catch(e => { throw new Error(`${e.message}: got ${got}, wanted ${want}`); });
    }
    quiet(p, 'sensors');
  }, b);

  await test('exposure: hidden where unsupported, else set, remembered, in telemetry, with the wanted size', async () => {
    const mock = `(() => { const T = MediaStreamTrack.prototype, now = {}; window.__asked = [];
      T.getCapabilities = () => ({ exposureCompensation: { min: -4, max: 4, step: 0.5 } });
      T.getSettings = () => now;
      T.applyConstraints = async c => { __asked.push(c); now.exposureCompensation = c.advanced[0].exposureCompensation; }; })()`;
    const s = srv.site('e'), p = await b.page(BASE + 'e/', { inject: [...inject, mock] });
    await ready(p);
    await p.click('play');
    await until('telemetry', () => s.batches.some(x => x.m.exposure_ev === 0), 15000);
    assert.equal((await p.eval('__asked')).length, 0, 'nothing asked while it is 0');
    await p.click('menu');
    assert.ok(await p.shown('exposure'));
    await p.eval(`(() => { const e = document.getElementById('exposure'); e.value = -2; e.dispatchEvent(new Event('input')); })()`);
    await shot(p, 'settings-portrait');
    await until('exposure in telemetry', () => s.batches.some(x => x.m.exposure_ev === -2));
    const c = (await p.eval('__asked')).pop();
    assert.deepEqual([c.advanced[0].exposureCompensation, c.width.ideal, c.height.ideal], [-2, 1280, 720]);
    await p.call('Page.reload');
    await sleep(500);
    await ready(p);
    await p.click('play');
    await until('the remembered value to be set again', () => p.eval(`(window.__asked || []).some(c => c.advanced[0].exposureCompensation === -2)`), 15000);
    quiet(p, 'exposure');
    const q = await b.page(BASE + 'e2/', { inject });
    await ready(q);
    await q.click('play');
    await until('telemetry', () => srv.site('e2').batches.length > 0, 15000);
    await q.click('menu');
    assert.equal(await q.shown('exposure'), false);
    assert.equal(srv.site('e2').batches[0].m.exposure_ev, undefined);
  }, b);

  await test('camera refused, tracking file missing: plain words and a way on', async () => {
    const s = srv.site('no'), p = await b.page(BASE + 'no/', { inject: [...inject, `navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); }`] });
    await ready(p);
    await p.click('play');
    await until('the message', async () => /camera/i.test(await p.text('noteText')) && p.shown('note'));
    await shot(p, 'camera-refused');
    const e = await until('error telemetry', () => s.batches.find(x => x.mode === 'error'));
    assert.match(Object.keys(e.m)[0], /^NotAllowedError/);
    await p.eval(`[...document.querySelectorAll('#noteButtons button')].pop().click()`);
    assert.ok(await p.shown('start'), 'back at the start');
    const q = await b.page(BASE + 'nowasm/', { inject: [] });
    await ready(q);
    await q.click('play');
    await until('the message', async () => /track\.wasm/.test(await q.text('noteText')) && q.shown('note'));
  }, b);
};

const xrAndTracker = async (b, srv) => {
  await test('tracker page: aspect, size, white level, card print', async () => {
    const s = srv.site('t'), p = await b.page(BASE + 't/tracker.html', { width: 375, height: 667, dpr: 2, inject });
    await until('the pattern', () => p.eval(`document.querySelectorAll('#screenTag rect').length > 3`));
    await shot(p, 'tracker-settings');
    await p.click('measure');
    await p.eval(`(() => { const n = document.getElementById('scale'); n.value = 6.41; n.dispatchEvent(new Event('input')); })()`);
    await shot(p, 'tracker-measure');
    near([await p.eval(`document.getElementById('card').getBoundingClientRect().height`)], [85.6 * 6.41], 0.1, 'bank card');
    await p.click('scaleDone');
    await p.click('close');
    await sleep(200);
    const png = await shot(p, 'tracker'), r = await p.eval(`(() => { const r = document.getElementById('screenTag').getBoundingClientRect(); return [r.x * 2, r.y * 2, r.width * 2, r.height * 2]; })()`);
    assert.ok(r[2] === r[3] && r[2] % 6 === 0 && r[0] >= r[2] / 6 && r[0] + r[2] * 7 / 6 <= png.w, 'square, whole pixels, white margin: ' + r);
    for (let i = 0; i < 16; i++) {
      const c = png.at(r[0] + (1.5 + i % 4) * r[2] / 6, r[1] + (1.5 + (i >> 2)) * r[2] / 6);
      assert.equal(c[0], bits >> (15 - i) & 1 ? 140 : 0, 'module ' + i);
    }
    assert.equal(png.at(r[0] - 4, r[1] + 50)[0], 140, 'white margin at the chosen level');
    const m = await until('telemetry', () => s.batches.find(x => x.mode === 'tracker' && x.m.measured));
    near([m.m.tag_mm, m.m.white_level], [r[2] / 2 / 6.41, 55], 0.06, 'size and white level');
    assert.match(await p.text('size'), new RegExp(m.m.tag_mm.toFixed(1)));
    await p.screen(667, 375, 90);
    await sleep(200);
    await shot(p, 'tracker-landscape');
    await p.call('Emulation.setEmulatedMedia', { media: 'print' });
    const card = await p.eval(`(() => { const r = document.querySelector('#print svg').getBoundingClientRect(), t = document.querySelector('#print g rect').getBoundingClientRect(); return [r.width, r.height, t.width, t.height].map(v => v / 96 * 25.4); })()`);
    near(card, [85, 55, 41, 41], 0.2, 'print in mm');
    assert.match(await p.text('toPrint'), /41 mm/);
    await shot(p, 'tracker-print');
    quiet(p, 'tracker');
  }, b);

  // WebXR with a pretend ARCore: proves the flow and the mathematics, not a real phone's behaviour.
  await test('WebXR (pretend ARCore): found from the camera picture, stays without tracker, follows its anchor', async () => {
    const table = Array.from(M.mul(M.poseOf([0, 0, 0, 1], [0.2, -0.6, -0.4]), M.rotY(0.6))), k = { fx: 760, fy: 760, cx: 206 * 2 + 14, cy: 915 - 22 };
    const world = (h, d) => lookAt([0.2, -0.6, -0.4], d, 55 * D, h), views = [world(0.3, 0.45), world(1.2, 0.6)], shift = 0.05;
    const conf = { tagBits: bits, tag: TAG, table, views, projection: Array.from(M.projection(k, { x: 0, y: 0, w: 824, h: 1830 })), image: { w: 720, h: 1600 }, shift, hit: [0.2, -0.6, -0.4] };
    const xr = { dpr: 2, inject: [...inject, renderTag.toString(), `window.__xr = ${JSON.stringify(conf)};`, fakeXr] };
    const s = srv.site('x'), p = await b.page(BASE + 'x/', xr), same = q => q, opt = { tagVisible: false };
    await ready(p);
    await p.click('play');
    await until('the arena', () => s.batches.some(x => x.mode === 'webxr' && x.m.pose_state === 1), 15000);
    const o = await p.eval('({r: __xr.features.requiredFeatures, o: __xr.features.optionalFeatures, root: __xr.features.domOverlay.root.id})');
    assert.deepEqual([o.r, o.o, o.root], [['local', 'dom-overlay'], ['hit-test', 'anchors', 'camera-access'], 'ar']);
    const at = async (name, view) => checkArena(await shot(p, name), view, k, same, name, { ...opt, covered: await overlays(p) });
    await at('xr-found', M.mul(views[0], table));
    await p.eval('__xr.showTag = false; __xr.phase = 1');
    await sleep(500);
    await at('xr-other-side-no-tracker', M.mul(views[1], table));
    await p.eval('__xr.anchorMoved = true');
    await sleep(300);
    const moved = table.slice(); moved[12] += shift;
    await at('xr-anchor-corrected', M.mul(views[1], moved));
    quiet(p, 'webxr');
    await p.eval('__xr.session.end()');
    await until('the message', async () => /closed/.test(await p.text('noteText')) && p.shown('note'));

    // Without camera access: tap to place on the marked point.
    const q = await b.page(BASE + 'y/', { ...xr, inject: [...xr.inject, '__xr.noCamera = true'] });
    await ready(q);
    await q.click('play');
    await until('the hint', async () => /tap to place/.test(await q.text('hint')), 15000);
    await q.tap(200, 500);
    await until('the arena', () => srv.site('y').batches.some(x => x.m.pose_state === 1));
    const heading = 0.3, by = Array.from(M.mul(M.poseOf([0, 0, 0, 1], conf.hit), M.rotY(heading)));
    checkArena(await shot(q, 'xr-by-hand'), M.mul(views[0], by), k, same, 'by hand', { ...opt, covered: await overlays(q) });
    quiet(q, 'webxr by hand');
  }, b);
};

// What a true phone did after a screen lock, and more: ARCore's space changes, anchors die, frames stop.
const xrRecovery = async (b, srv) => {
  const centre = [0.2, -0.6, -0.4], place = (p, turn) => Array.from(M.mul(M.poseOf([0, 0, 0, 1], p), M.rotY(turn)));
  const table = place(centre, 0.6), k = { fx: 380, fy: 380, cx: 213, cy: 446 }, same = q => q;
  const views = [lookAt(centre, 0.45, 55 * D, 0.3), lookAt(centre, 0.5, 50 * D, 0.7)];
  const conf = { tagBits: bits, tag: TAG, table, views, projection: Array.from(M.projection(k, { x: 0, y: 0, w: 412, h: 915 })), image: { w: 720, h: 1600 }, shift: 0, hit: null, noise: 1 };
  const spaces = [place([0.4, 0.1, -0.3], 1.1), place([-0.2, -0.1, 0.25], -0.8), place([0.1, 0.05, 0.3], 2.2)].map(m => JSON.stringify(m));
  const open = async (site, more = {}) => {
    const p = await b.page(BASE + site + '/', { inject: [...inject, renderTag.toString(), `window.__xr = ${JSON.stringify({ ...conf, ...more })};`, fakeXr] }), s = srv.site(site);
    await ready(p);
    await p.click('play');
    const see = async (name, T = table, phase = 0) => { // the arena is where it belongs, within a few seconds
      const end = Date.now() + 12000;
      for (;;) {
        try { return checkArena(await shot(p, name), M.mul(views[phase], T), k, same, name, { tagVisible: false, covered: await overlays(p) }); } catch (e) { if (Date.now() > end) throw e; }
        await sleep(100);
      }
    };
    const empty = async what => { // no arena anywhere
      const png = await shot(p, 'xr-empty'), covered = await overlays(p);
      let n = 0;
      for (let y = 0; y < png.h; y += 3) for (let x = 0; x < png.w; x += 3) if (cyan(png.at(x, y)) && !covered.some(c => x > c[0] - 6 && y > c[1] - 6 && x < c[2] + 6 && y < c[3] + 6)) n++;
      assert.equal(n, 0, what + ': something is drawn');
    };
    return { p, s, see, empty, last: () => s.batches[s.batches.length - 1].m };
  };

  await test('WebXR: found with the picture either way up, noise causes no restart', async () => {
    for (const [site, rowsDown] of [['up', false], ['down', true]]) {
      const { p, s, see, last } = await open(site, { rowsDown, noise: 3 });
      await see('xr-rows-' + site);
      const n = s.batches.length;
      await until('4 seconds of metrics', () => s.batches.length >= n + 4, 20000);
      const m = last();
      assert.deepEqual([m.flip, m.tag_seen_id, m.restarts, m.anchor], [rowsDown ? 0 : 1, 0, 0, 1], JSON.stringify(m));
      assert.ok(m.spread_mm > 0 && m.spread_mm < 15 && m.spread_deg < 5 && m.tilt_deg < 5, JSON.stringify(m));
      await see('xr-rows-' + site);
      quiet(p, site);
      await p.eval('__xr.session.end()');
    }
  }, b);

  await test('WebXR: finds the tracker again by itself after a lost anchor, a space reset, a pause and a move', async () => {
    const { p, s, see, empty, last } = await open('z');
    await see('xr-start');
    await until('the anchor', () => p.eval('__xr.anchors.length > 0'));
    let restarts = 0;
    const counted = async what => { restarts++; await until(`one restart more after ${what}`, () => last().restarts === restarts && last().pose_state === 1).catch(e => { throw new Error(e.message + ': ' + JSON.stringify(last())); }); };

    await p.eval(`__xr.showTag = false; __xr.newSpace(${spaces[0]})`);
    await sleep(1700);
    await empty('anchor lost, tracker hidden');
    await p.eval('__xr.showTag = true');
    await see('xr-anchor-lost');
    await counted('a lost anchor');

    await p.eval(`__xr.noAnchors = true; __xr.showTag = false; __xr.newSpace(${spaces[1]}, true)`);
    await sleep(400);
    await empty('space reset');
    await p.eval('__xr.showTag = true');
    await see('xr-space-reset');
    await counted('a reset');

    // Screen locked, the session survives; nothing is announced but the visibility.
    await p.eval(`__xr.show('hidden'); __xr.frozen = true; __xr.showTag = false`);
    await sleep(300);
    await p.eval(`__xr.newSpace(${spaces[2]}); __xr.frozen = false; __xr.show('visible')`);
    await sleep(400);
    await empty('after the lock');
    await p.eval('__xr.showTag = true');
    await see('xr-after-lock');
    await counted('a lock');

    // The same, but the frames only pause.
    await p.eval(`__xr.frozen = true; __xr.showTag = false`);
    await sleep(2300);
    await p.eval(`__xr.newSpace(${spaces[0]}); __xr.frozen = false`);
    await sleep(400);
    await empty('after a pause');
    await p.eval('__xr.showTag = true');
    await see('xr-after-pause');
    await counted('a pause');

    // The tracker itself is moved; the arena follows, and then stays without it.
    const moved = place([0.27, -0.6, -0.36], 1.1);
    await p.eval(`__xr.table = ${JSON.stringify(moved)}`);
    await see('xr-tracker-moved', moved);
    await counted('a moved tracker');
    await p.eval('__xr.showTag = false; __xr.phase = 1');
    await sleep(500);
    await see('xr-moved-other-side', moved, 1);

    // A guessed position is not believed: no sighting then.
    await p.eval(`__xr.emulated = true; __xr.showTag = true; __xr.phase = 0; __xr.table = ${JSON.stringify(table)}`);
    await until('the guess in the metrics', () => last().pose_state === 2);
    await sleep(2000);
    await p.eval('__xr.showTag = false; __xr.emulated = false');
    await see('xr-guessed-position', moved);
    await p.eval('__xr.showTag = true');
    await see('xr-position-known-again');
    await counted('the second move');

    // "Place the arena anew", after a jump of the space that nobody announced.
    await p.eval(`__xr.showTag = false; __xr.space = ${spaces[1]}`);
    await p.click('menu');
    await p.click('again');
    await sleep(400);
    await empty('placed anew');
    await p.eval('__xr.showTag = true');
    await see('xr-anew');
    assert.equal(last().restarts, restarts, 'the player asked for this one');
    quiet(p, 'recovery');
  }, b);

  await test('WebXR: session ended by the screen lock, Continue finds the tracker again; recording with camera poses', async () => {
    const { p, s, see, last } = await open('c');
    await see('xr-before-end');
    await p.eval(`__xr.newSpace(${spaces[0]}); __xr.session.end()`);
    await until('the message', async () => /closed/.test(await p.text('noteText')) && p.shown('note'));
    await shot(p, 'xr-ended');
    const [x, y, label] = await p.eval(`(() => { const e = document.querySelector('#noteButtons button.main'), r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, e.textContent]; })()`);
    assert.equal(label, 'Continue');
    await p.tap(x, y);
    await see('xr-continued');
    assert.equal(last().restarts, 0);
    await until('the server', () => p.eval(`document.getElementById('record').disabled === false`));
    await p.eval(`document.getElementById('menu').click(); document.getElementById('record').click()`);
    await sleep(3000);
    await p.eval('__xr.phase = 1');
    const r = await until('the recording', () => s.recordings[0], 25000);
    readRecording(r.body, (h, recs) => {
      const pictures = recs.filter(q => q.kind === 1), poses = recs.filter(q => q.kind === 3);
      assert.ok(pictures.length > 10 && h.mode === 'webxr', `${pictures.length} pictures, ${h.mode}`);
      assert.deepEqual(poses.map(q => q.t), pictures.map(q => q.t), 'one pose for each picture');
    });
    const file = join(dir, 'webxr.arr1');
    await writeFile(file, r.body);
    const { stdout } = await promisify(execFile)(process.execPath, [join(here, '../../track/bench.mjs'), '--replay', file]);
    const line = /table in XR space[^\n]*median ([\d.]+), 95% ([\d.]+)[^\n]*/.exec(stdout);
    assert.ok(line && +line[1] < 5 && +line[2] < 10, stdout);
    quiet(p, 'continued');
  }, b);
};

const started = Date.now(), dir = await mkdtemp(join(tmpdir(), 'ar-ena-clips-')), srv = await serve(join(here, '..'), PORT, real);
const browsers = [];
try {
  if (shotDir) await mkdir(shotDir, { recursive: true });
  await numbers();
  const tagged = renderTag(VIEW, KNOWN, W, H, bits, TAG), blank = new Uint8Array(W * H).fill(110);
  const clips = [[tagged, 'tag.y4m'], [blank, 'blank.y4m']];
  await Promise.all(clips.map(([f, n]) => writeFile(join(dir, n), y4m([f, f], W, H))));
  const flags = n => ['--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${join(dir, n)}`];
  await Promise.all([['tag.y4m', withTracker], ['blank.y4m', withoutTracker], ['blank.y4m', xrAndTracker], ['blank.y4m', xrRecovery]].map(async ([clip, run]) => {
    const b = await Browser.open(flags(clip));
    browsers.push(b);
    await run(b, srv);
  }));
} finally {
  await Promise.all(browsers.map(b => b.close()));
  srv.close();
  await rm(dir, { recursive: true, force: true });
}
console.log('changes of picture size: ' + jumps.join(', '));
console.log(`${failed ? failed + ' failed' : 'all passed'} in ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
