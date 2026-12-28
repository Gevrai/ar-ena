// Tests of the web side: `node web/test/run.mjs` ($CHROMIUM must be set). Options:
//   --real FILE   use this track.wasm instead of the stand-in (tests that look inside the stand-in are skipped)
//   --shots DIR   keep the screenshots there
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rm, mkdtemp } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { serve, Browser, readPng, until, sleep } from './tools.mjs';
import { renderTag, y4m, lookAt, pixel } from './render.mjs';

const here = dirname(fileURLToPath(import.meta.url)), PORT = 20035, BASE = `http://localhost:${PORT}/`;
const option = n => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null), real = option('--real'), shotDir = option('--shots');
// Pure modules, loaded without a browser; net.js is the only one that touches the page while loading.
const M = await import('../js/mat.js'), { toCamera } = await import('../js/motion.js'), { shape } = await import('../js/scene.js');
const { jitter, Recorder } = await import('../js/stats.js'), { TableFinder } = await import('../js/xr.js');

const near = (a, b, e, what) => { assert.equal(a.length, b.length); a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= e, `${what}: [${Array.from(a, n => n.toFixed(3))}] instead of [${Array.from(b, n => n.toFixed(3))}]`)); };
const D = Math.PI / 180, I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
let failed = 0;
const test = async (name, f) => {
  const t = Date.now();
  try { const skip = await f(); console.log(`${skip ? 'skip' : 'ok  '} ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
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

  await test('jitter: known noise measured, slow drift and moving phone left out', () => {
    let n = 0;
    const poses = (amp, speed) => Array.from({ length: 30 }, (_, i) => ({ t: i * 33, view: M.mul(M.poseOf([0, 0, 0, 1], [amp * (i % 2 ? 1 : -1) + speed * i * 0.033, 0, -0.5]), M.rotY(0.01 * (n++ % 2 ? 1 : -1))) }));
    const j = jitter(poses(0.001, 0.01), 0.01);
    assert.ok(Math.abs(j.mm - 1) < 0.05 && Math.abs(j.deg - 0.573) < 0.03, JSON.stringify(j));
    assert.equal(jitter(poses(0.001, 0.2), 0.01), null, 'table moves through the picture');
    assert.equal(jitter(poses(0.001, 0), 0.5), null, 'phone turns');
  });

  await test('recording format ARR1', async () => {
    const r = new Recorder(10);
    r.frame(12.5, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 4, 2, 30);
    r.imu(13.5, [1, 2, 3, 4, 5, 6]);
    readRecording(Buffer.from(await r.blob({ fx: 1 }).arrayBuffer()), (h, recs) => {
      assert.equal(h.fx, 1);
      assert.deepEqual(recs.map(x => [x.kind, x.t, x.data.length]), [[1, 12.5, 12], [2, 13.5, 24]]);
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
const TAG = 0.045, W = 640, H = 480, KNOWN = { fx: 0.78 * W, fy: 0.78 * W, cx: W / 2, cy: H / 2 }, VIEW = lookAt([0.005, 0, 0.004], 0.42, 52 * D, 25 * D, 4 * D);
const [fakeTrack, fakeXr] = await Promise.all(['fake-track.js', 'fake-xr.js'].map(f => readFile(join(here, f), 'utf8')));
const inject = real ? [] : [fakeTrack];
const shots = {};
let bits = 0b1101001000111010; // the stand-in's pattern 0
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
const cover = page => { const w = page.size.width * 2, h = page.size.height * 2, s = Math.max(w / W, h / H); return ([u, v]) => [(u - W / 2) * s + w / 2, (v - H / 2) * s + h / 2]; };
const overlays = page => page.eval(`['stats','menu','foot'].map(i => { const r = document.getElementById(i).getBoundingClientRect(); return [r.left * 2, r.top * 2, r.right * 2, r.bottom * 2]; })`);
const ready = page => until('play button', () => page.eval(`!document.getElementById('play').disabled`));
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
    assert.equal(m.m.frame_w, W);

    // A tab in the background and back.
    await p.eval(`Object.defineProperty(document, 'hidden', {value: true, configurable: true}); document.dispatchEvent(new Event('visibilitychange')); document.getElementById('video').pause()`);
    await sleep(300);
    await p.eval(`delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))`);
    const count = s.batches.length;
    await until('fps after coming back', () => s.batches.slice(count + 1).some(x => x.m.fps > 1 && x.m.pose_state === 1));
    quiet(p, 'camera');
    if (real) return;

    // The server can't reach the page's tracker, so the tag size of the tracker phone comes in as its batch.
    const tell = { device: 'old', name: 'old iPhone', t: Date.now(), mode: 'tracker', m: { tag_mm: 43.9 } };
    await p.eval(`fetch('api/telemetry', {method: 'POST', body: ${JSON.stringify(JSON.stringify(tell))}})`);
    await until('tag size from the tracker phone', async () => Math.abs((await p.eval('__fake.last.tag')) - 0.0439) < 1e-6);
  });

  await test('camera: recording arrives complete', async () => {
    const s = srv.site('r'), p = await b.page(BASE + 'r/', { inject });
    await ready(p);
    await p.click('play');
    await until('telemetry', () => s.batches.length > 1, 15000);
    await p.eval(`document.getElementById('menu').click(); document.getElementById('record').click()`);
    const r = await until('the recording', () => s.recordings[0], 20000);
    readRecording(r.body, (h, recs) => {
      const f = recs.filter(x => x.kind === 1);
      assert.ok(h.fx > 400 && h.tag_m === TAG && h.width === W && h.user_agent, JSON.stringify(h));
      assert.ok(f.length > 10 && f.every(x => x.data.length === 4 + W * H), 'frames: ' + f.length);
      assert.ok(f[f.length - 1].t - f[0].t > 8000, 'covers 10 s');
      // Same picture as the clip, first row on top.
      const want = renderTag(VIEW, KNOWN, W, H, bits, TAG), got = f[5].data.subarray(4);
      let off = 0;
      for (let i = 0; i < want.length; i++) off += Math.abs(want[i] - got[i]);
      assert.ok(off / want.length < 4, 'grey values differ by ' + off / want.length);
    });
    quiet(p, 'recording');
  });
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
    if (!real) {
      const v = await p.eval('Array.from(__fake.view())');
      assert.ok(Math.abs(Math.hypot(...v.slice(12, 15)) - 0.5) < 1e-3 && Math.abs(v[12]) < 1e-3, 'in the middle, 50 cm away');
      await p.tap(300, 500);
      await sleep(200);
      const u = await p.eval('Array.from(__fake.view())'), [x, y] = cover(p)(pixel(u, KNOWN, [0, 0, 0]));
      near([x / 2, y / 2], [300, 500], 1, 'the arena goes where the tap was');
      await p.mouse('mousePressed', 200, 300); await p.mouse('mouseMoved', 240, 300); await p.mouse('mouseMoved', 350, 300); await p.mouse('mouseReleased', 350, 300);
      const z = await p.eval('Array.from(__fake.view())'), turned = M.mul(M.invertRigid(u), z);
      assert.ok(Math.abs(Math.atan2(turned[8], turned[0]) - 1) < 0.05, 'turned by the drag');
      near(z.slice(12, 15), u.slice(12, 15), 1e-5, 'turning leaves it in place');
    }
    assert.match(await p.text('stats'), /from the sensors/);
    assert.equal(await p.eval(`document.getElementById('record').disabled`), true);
    assert.deepEqual([...new Set(srv.site('static').refused)], ['GET api/live'], 'nothing is sent where there is no server');
    quiet(p, 'no server', e => /api\/live/.test(e));
  });

  await test('Chromium: motion events reach the tracker in camera axes at all four orientations', async () => {
    if (real) return 'skipped: needs the stand-in';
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
  });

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
  });
};

const xrAndTracker = async (b, srv) => {
  await test('tracker page: aspect, size, white level, card print', async () => {
    const s = srv.site('t'), p = await b.page(BASE + 't/tracker.html', { width: 375, height: 667, inject });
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
    near(card, [85, 55, 45, 45], 0.2, 'print in mm');
    await shot(p, 'tracker-print');
    quiet(p, 'tracker');
  });

  // WebXR with a pretend ARCore: proves the flow and the mathematics, not a real phone's behaviour.
  await test('WebXR (pretend ARCore): found from the camera picture, stays without tracker, follows its anchor', async () => {
    const table = Array.from(M.mul(M.poseOf([0, 0, 0, 1], [0.2, -0.6, -0.4]), M.rotY(0.6))), k = { fx: 760, fy: 760, cx: 206 * 2 + 14, cy: 915 - 22 };
    const world = (h, d) => lookAt([0.2, -0.6, -0.4], d, 55 * D, h), views = [world(0.3, 0.45), world(1.2, 0.6)], shift = 0.05;
    const conf = { tagBits: bits, tag: TAG, table, views, projection: Array.from(M.projection(k, { x: 0, y: 0, w: 824, h: 1830 })), image: { w: 720, h: 1600 }, shift, hit: [0.2, -0.6, -0.4] };
    const xr = { inject: [...inject, renderTag.toString(), `window.__xr = ${JSON.stringify(conf)};`, fakeXr] };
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
    await until('the message', async () => /ended/.test(await p.text('noteText')) && p.shown('note'));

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
  });
};

const started = Date.now(), dir = await mkdtemp(join(tmpdir(), 'ar-ena-clips-')), srv = await serve(join(here, '..'), PORT, real);
const browsers = [];
try {
  if (shotDir) await mkdir(shotDir, { recursive: true });
  await numbers();
  if (real) {
    const { instance } = await WebAssembly.instantiate(await readFile(real), {});
    bits = instance.exports.trk_tag_bits(0) >>> 0;
  }
  const tagged = renderTag(VIEW, KNOWN, W, H, bits, TAG), blank = new Uint8Array(W * H).fill(110);
  const clips = [[tagged, 'tag.y4m'], [blank, 'blank.y4m']];
  await Promise.all(clips.map(([f, n]) => writeFile(join(dir, n), y4m([f, f], W, H))));
  const flags = n => ['--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${join(dir, n)}`];
  await Promise.all([[20036, 'tag.y4m', withTracker], [20037, 'blank.y4m', withoutTracker], [20034, 'blank.y4m', xrAndTracker]].map(async ([port, clip, run]) => {
    const b = await Browser.open(port, flags(clip));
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
