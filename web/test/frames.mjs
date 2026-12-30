// Do all phones agree where the arena lies? Numbers only, a second, no browser: `node web/test/frames.mjs`. Phones stand at
// known places around one table; each computes with the page's own code, and must see the others' phones where they are.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as M from '../js/mat.js';
import { change, kept, remembered, wordsOf } from '../js/sides.js';
import { onTable, inGame } from '../js/frame.js';

const D = Math.PI / 180, heard = {};
let clock = 1000;
globalThis.window = { addEventListener(n, f) { (heard[n] = heard[n] || []).push(f); }, removeEventListener(n, f) { heard[n] = (heard[n] || []).filter(g => g !== f); }, ondeviceorientationabsolute: null };
globalThis.screen = { orientation: { angle: 0 } };
Object.defineProperty(performance, 'now', { value: () => clock });
const { placeOf } = await import('../js/play.js'), { Compass } = await import('../js/compass.js'), { CameraView } = await import('../js/camera.js'), { XRView } = await import('../js/xr.js'), { Core } = await import('../js/core.js'), { Heading } = await import('../js/controls.js');
const core = new Core((await WebAssembly.instantiate(await readFile(new URL('../wasm/track.wasm', import.meta.url)), {})).instance.exports);

// The world: x east, y up, z south; the table's middle at the origin. A camera there: where it is, and what it looks at.
const cameraAt = (p, to, roll = 0) => {
  const unit = a => a.map(v => v / Math.hypot(...a)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = unit(p.map((v, i) => v - to[i])), x = unit(cross([0, 1, 0], z)), y = cross(z, x);
  return M.mul(new Float32Array([...x, 0, ...y, 0, ...z, 0, ...p, 1]), M.rotZ(roll));
};
const around = (deg, high = 0.4, far = 0.45) => [Math.sin(deg * D) * far, high, -Math.cos(deg * D) * far]; // seen from the table: by the compass
const marker = deg => M.rotY(-deg * D); // the table's frame with its far side to this heading
const apply = (m, p, w = 1) => [0, 1, 2].map(i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i] * w);

// Each phone sends its place as the page does; what one of them draws there must be where the other camera is.
const agree = (phones, metres, tall, limit) => {
  let worst = 0;
  for (const [i, a] of phones.entries()) for (const [k, b] of phones.entries()) if (i !== k) {
    const p = placeOf(b.view, metres, tall), drawn = apply(M.invertRigid(M.invertRigid(a.view)), [p[0] * metres, (p[1] + tall) * metres, p[2] * metres]), true_ = apply(M.invertRigid(a.camera), b.camera.slice(12, 15));
    worst = Math.max(worst, Math.acos(Math.min(1, drawn.reduce((s, v, n) => s + v * true_[n], 0) / Math.hypot(...drawn) / Math.hypot(...true_))) / D);
  }
  assert.ok(worst <= limit, `the others' phones are off by ${worst.toFixed(2)} degrees`);
  return worst;
};

// ---- The host's rotation, with a marker
{ // it is remembered, doesn't fix the size, and goes with the usual size
  const one = { ...remembered(null), ...change({ rotation: 135 }) };
  assert.ok(one.own_size);
  assert.deepEqual(kept(one), { rotation: 135 }); assert.deepEqual(remembered(kept(one)), one);
  assert.equal(kept({ ...one, ...change({ own_size: true }) }), null); assert.equal(wordsOf(one), '24 x 24 cm, turned by 135°');
}
for (const [turned, quarter] of [[0, false], [1, false], [0, true]]) for (const rotation of [0, 45, 90, 200, 360]) {
  const cameras = [around(170), around(80), around(-30, 0.7, 0.1)].map(p => cameraAt(p, [0.02, 0, 0.01]));
  const phones = cameras.map(camera => ({ camera, view: inGame(onTable({ view: M.mul(M.invertRigid(camera), marker(25)) }, rotation, 0), [12, turned], quarter).view }));
  agree(phones, 0.12, 0.1, 0.01);
  // Clockwise from above: the arena's far side points to the marker's heading and the rotation. In a turned game that is -x.
  const far = apply(M.mul(cameras[0], phones[0].view), turned || quarter ? [1, 0, 0] : [0, 0, -1], 0), heading = Math.atan2(far[0], -far[2]) / D;
  assert.ok(Math.abs(Math.sin((heading - 25 - rotation) / 2 * D)) < 1e-4, `the far side points to ${heading}`);
  // The thumb: up on the screen is away from the player, wherever the arena is turned to.
  const h = new Heading(); h.look(phones[0].view);
  const [x, z] = h.turn(0, 1), way = apply(M.mul(cameras[0], phones[0].view), [x, 0, z], 0);
  assert.ok(way[2] * Math.cos(10 * D) < -0.8 * Math.hypot(way[0], way[2]) || Math.hypot(way[0] + Math.sin(170 * D), way[2] - Math.cos(170 * D)) < 0.2, `the thumb points to ${way}`);
}

// ---- Placed by hand, with a compass
// alpha, beta, gamma of the phone (x right, y up, z out of the screen), against a north that is turned by `off`.
const angles = (camera, screen, off) => {
  const enu = v => { const [e, u, s] = v, c = Math.cos(off * D), n = Math.sin(off * D); return [c * e + n * s, c * -s + n * e, u]; };
  const m = M.mul(camera, M.rotZ(screen * D)), [x, y, z] = [0, 4, 8].map(i => enu([m[i], m[i + 1], m[i + 2]]));
  return { alpha: (Math.atan2(-y[0], y[1]) / D + 360) % 360, beta: Math.atan2(y[2], Math.hypot(y[0], y[1])) / D, gamma: Math.atan2(-x[2], z[2]) / D, top: (Math.atan2(y[0], y[1]) / D + 360) % 360 };
};
const listen = (compass, kind, camera, screen, tremble = 2) => {
  globalThis.screen.orientation.angle = screen;
  compass.start();
  for (let i = 0; i < 40; i++) {
    clock += 20;
    // The hand turns a little while the phone is read.
    const c = M.mul(M.rotY((39 - i) * 0.1 * D), camera), wrong = i % 4 < 2 ? tremble : -tremble, still = angles(c, screen, 77), now = angles(c, screen, wrong), send = (n, e) => (heard[n] || []).forEach(f => f(e));
    if (kind === 'iphone') send('deviceorientation', { ...still, webkitCompassHeading: now.top, webkitCompassAccuracy: 12 });
    else { send('deviceorientation', { ...still, absolute: false }); send('deviceorientationabsolute', { ...now, absolute: true }); }
  }
};
// Puts the arena on the table's middle by hand, with the code of the view. Returns what the view tells for each picture.
const place = (kind, xr, camera, screen) => {
  const compass = new Compass(), c = M.invertRigid(camera), to = apply(c, [0, 0, 0]);
  listen(compass, kind, camera, screen);
  const host = { core: xr ? { reset() {} } : { place() {} }, bearing: v => compass.read(core, v).heading };
  let f;
  if (xr) { // ARCore's own space has any heading
    const space = M.mul(M.poseOf([0, 0, 0, 1], [1, 2, 3]), M.rotY(2.2)), v = new XRView(host);
    v.camera = M.mul(space, camera); v.reticle = space;
    v.tap();
    f = { view: M.mul(M.invertRigid(M.mul(space, camera)), v.hand), bearing: v.bearing };
  } else {
    const v = new CameraView(host);
    v.last = { proj: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0], view: null }; v.up = apply(c, [0, 1, 0], 0);
    v.tap(to[0] / -to[2], to[1] / -to[2]);
    v.last.view = M.handView(to.map(x => x / Math.hypot(...to)), 0.5, v.up);
    v.distance(Math.hypot(...to));
    f = { view: v.last.view, bearing: v.bearing };
  }
  compass.stop();
  return { ...f, camera };
};
const kinds = [['android', false, 0], ['iphone', false, 0], ['android', true, 90], ['iphone', false, 270], ['android', false, 0]];
const cameras = [around(170), around(80), around(-30), around(-100), around(10, 0.7, 0.05)].map((p, i) => cameraAt(p, [0.03, 0, 0.02], [0, 0.2, 0, -0.1, 0][i]));
const hands = cameras.map((c, i) => place(...kinds[i].slice(0, 2), c, kinds[i][2]));
for (const h of hands) assert.ok(typeof h.bearing === 'number', 'the compass was used');
for (const [rotation, north] of [[0, 0], [135, 0], [30, 222]]) {
  const phones = hands.map(h => ({ ...h, view: onTable(h, rotation, north).view }));
  // With one that sees the marker, whose north was told.
  if (north) phones.push({ camera: cameraAt(around(120), [0, 0, 0]), view: onTable({ view: M.mul(M.invertRigid(cameraAt(around(120), [0, 0, 0])), marker(north)) }, rotation, north).view });
  console.log(`placed by hand, turned by ${rotation}, ${north ? 'one with the marker' : 'no marker'}: within ${agree(phones, 0.12, 0.1, 1).toFixed(3)} degrees`);
}
{ // without a compass, or alone: as it was placed, the front edge to the player
  const f = { view: hands[0].view, bearing: null };
  assert.equal(onTable(f, 0, 50), f); assert.equal(onTable(hands[0], 0, null), hands[0]);
  const compass = new Compass();
  assert.equal(compass.read(core, f.view).heading, null);
  listen(compass, 'iphone', cameras[0], 0, 40);
  const c = compass.read(core, f.view);
  assert.ok(c.heading === null && c.spread > 30 && c.source === 2, 'readings that disagree'); compass.stop();
}
console.log('ok   all phones agree about the arena');
