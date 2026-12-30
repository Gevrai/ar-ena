// AR through WebXR (Android Chrome with ARCore). ARCore knows where the phone is; the tracker, seen in the camera
// picture a few times a second, only tells where the table is. After that the arena stays without the tracker.
import { mul, invertRigid, intrinsics, averagePoses, quatOf, rotY, poseOf, apart, blend, median } from './mat.js';
import { GreyReader, greySize } from './gpu.js';

const KEEP = 48;      // sightings the table is worked out from
const RECENT = 24;    // newest sightings, for the spread and to notice a moved tracker
const ENOUGH = 3;     // agreeing sightings before the arena appears
const LATE = 8;       // newest calm sightings that must all disagree with the table before it is given up
const FADE = 20000;   // ms after which a sighting counts only 37 %: ARCore's space shifts a little with time
const EASE = 1000;    // ms in which the drawn table follows 63 % of a correction
const LOST = 1000;    // ms without the anchor before the table is searched again
const GAP = 2000;     // ms without a frame before the same
const farLimit = dist => Math.max(0.03, 0.05 * dist); // metres of error that noise can explain
// Do these sightings lie closely around the pose? The mean of two groups that disagree doesn't pass.
const agree = (list, pose) => {
  const d = list.map(s => apart(s.m, pose));
  return median(d.map(a => a.far)) < farLimit(median(list.map(s => s.dist))) / 2 && median(d.map(a => a.turn)) < 0.07;
};
const HERE = poseOf([0, 0, 0, 1], [0, 0, 0]);

// Where the table is in XR space, from many sightings. Pure mathematics, tested without WebXR.
export class TableFinder {
  constructor() { this.list = []; this.recent = []; this.table = null; this.shown = null; this.restarts = 0; this.n = 0; }

  // camera: pose of the camera in space; view: table as seen by the camera, from the same frame. side: the tracker's
  // edge in pixels; speed and turn: the camera's movement in m/s and rad/s.
  add(camera, view, { t = this.n * 100, side = 100, speed = 0, turn = 0 } = {}) {
    this.n++;
    // The error of the distance grows with the distance and shrinks with the size in the picture. While the camera
    // moves, the picture is blurred and its pose belongs to a slightly different moment.
    const dist = Math.hypot(view[12], view[13], view[14]), calm = 1 / (1 + (speed / 0.15) ** 2 + (turn / 0.4) ** 2);
    const s = { m: mul(camera, view), t, dist, calm, weight: (side / 100 * 0.5 / dist) ** 2 * calm };
    this.recent.push(s);
    if (this.recent.length > RECENT) this.recent.shift();
    const worth = o => o.weight * Math.exp((o.t - t) / FADE);
    this.list.push(s);
    if (this.list.length > KEEP) this.list.splice(this.list.reduce((b, o, i, l) => (worth(o) < worth(l[b]) ? i : b), 0), 1);
    if (this.table && !this.stale) this.checkMoved();
    if (this.list.length < ENOUGH) return;
    const { pose, used, share } = averagePoses(this.list.map(o => o.m), this.list.map(worth));
    if (used < ENOUGH || share <= 0.5 || ((!this.table || this.stale) && !agree(this.list, pose))) return;
    // Few old sightings can be outvoted before the tracker counts as moved: the same thing, seen earlier.
    if (this.table && !this.stale && this.isOff(pose, dist)) this.restart(this.list.filter(o => !this.isOff(o.m, dist, pose)));
    this.table = pose;
    this.stale = false;
  }

  // The tracker has another size than believed: what was seen so far stood at a wrong distance. The table stays until
  // it is found anew.
  resized() { this.list = []; this.recent = []; this.doubt = false; this.stale = !!this.table; }

  // A tracker that was moved: the newest calm sightings all disagree with the table, but agree with each other. Noise
  // doesn't do that. Far away, sightings are less exact, so more is allowed.
  checkMoved() {
    const late = this.recent.filter(s => s.calm > 0.2).slice(-LATE);
    this.doubt = late.length > 0 && this.isOff(late[late.length - 1].m, late[late.length - 1].dist);
    if (late.length < LATE || !late.every(s => this.isOff(s.m, s.dist))) return;
    if (agree(late, averagePoses(late.map(s => s.m)).pose)) this.restart(late);
  }

  // Is pose m too far from the table for noise? dist: how far away the tracker was.
  isOff(m, dist, table = this.table) { const a = apart(m, table); return a.far > farLimit(dist) || a.turn > 0.14; }

  restart(list) {
    this.list = list;
    this.shown = null;
    this.doubt = false;
    this.restarts++;
  }

  // How far the newest sightings are from the table, in the middle: {mm, deg}, or null.
  spread() {
    if (this.recent.length < ENOUGH) return null;
    const to = this.table || averagePoses(this.recent.map(s => s.m)).pose, d = this.recent.map(s => apart(s.m, to));
    return { mm: median(d.map(a => a.far)) * 1000, deg: median(d.map(a => a.turn)) * 180 / Math.PI };
  }

  // The table to draw at time t: corrections come in gently.
  show(t) {
    if (!this.table) return null;
    this.shown = { t, m: this.shown ? blend(this.shown.m, this.table, 1 - Math.exp(Math.min(0, this.shown.t - t) / EASE)) : this.table };
    return this.shown.m;
  }

  // Express everything in another base (used when an anchor appears).
  rebase(m) {
    for (const s of new Set([...this.list, ...this.recent])) s.m = mul(m, s.m);
    if (this.table) this.table = mul(m, this.table);
    if (this.shown) this.shown.m = mul(m, this.shown.m);
  }
}

// Which way up the camera picture is: is the texture's first row its bottom? Both ways are tried in turn, each with a
// finder of its own, until one of them has a table. When the settled way sees nothing for a while, the other one gets
// every fourth picture, and takes over if it finds a table.
export class Direction {
  constructor() { this.flip = true; this.sure = false; this.looks = 0; this.clear(); }

  clear() { this.finders = [new TableFinder(), new TableFinder()]; this.misses = 0; }

  get finder() { return this.finders[+this.flip]; }

  // The way to read the next picture.
  next() {
    this.looks++;
    if (!this.sure) return this.looks % 2 === 1;
    return this.misses >= 8 && this.looks % 4 === 0 ? !this.flip : this.flip;
  }

  // What came of it; sighting: arguments for the finder, or null. Returns true when the settled way was wrong.
  heard(flip, sighting) {
    const f = this.finders[+flip], known = this.sure && flip === this.flip;
    if (known) this.misses = sighting ? 0 : this.misses + 1;
    if (!sighting) return false;
    f.add(...sighting);
    if (known) { if (this.finders[+!flip].n) this.finders[+!flip] = new TableFinder(); return false; }
    if (!f.table) return false;
    const wrong = this.sure;
    this.flip = flip;
    this.sure = true;
    this.misses = 0;
    this.finders[+!flip] = new TableFinder();
    return wrong;
  }
}

// host: as for CameraView, plus root (the page part shown over the picture), onEnd().
export class XRView {
  constructor(host) {
    this.host = host;
    this.mode = 'webxr';
    this.way = new Direction();
    this.restarts = 0;      // times the table was given up without the player asking
    this.search();
  }

  static async supported() {
    try { return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'); } catch (e) { return false; }
  }

  get finder() { return this.way.finder; }
  // Relative to the base, like all that the finder holds. A place set by hand counts until the tracker is found.
  get table() { return this.finder.table || this.hand; }
  get byHand() { return !!this.hand && !this.finder.table; }

  // Must be called directly from a tap.
  async start() {
    const { gl, root } = this.host;
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local', 'dom-overlay'], optionalFeatures: ['hit-test', 'anchors', 'camera-access'], domOverlay: { root } });
    if (this.stopped) { session.end().catch(() => {}); return; }
    this.session = session;
    session.addEventListener('end', () => { this.session = null; this.host.onEnd(); });
    // Screen locked or another app in front: afterwards ARCore's space may be another one.
    let hidden = false;
    session.addEventListener('visibilitychange', () => {
      const now = session.visibilityState === 'hidden';
      if (now || hidden) this.recover();
      hidden = now;
    });
    try {
      await gl.makeXRCompatible();
      this.layer = new XRWebGLLayer(session, gl);
      session.updateRenderState({ baseLayer: this.layer, depthNear: 0.02, /* the ball in hand is near on a small arena */ depthFar: 20 });
      this.space = await session.requestReferenceSpace('local');
      this.space.addEventListener('reset', () => this.recover());
      this.grey = this.grey || new GreyReader(gl);
      this.binding = window.XRWebGLBinding ? new XRWebGLBinding(session, gl) : null;
    } catch (e) { session.end().catch(() => {}); throw e; }
    if (session.requestHitTestSource) {
      session.requestReferenceSpace('viewer').then(space => session.requestHitTestSource({ space }))
        .then(s => { this.hits = s; }).catch(() => {});
    }
    session.requestAnimationFrame((t, f) => this.frame(t, f));
  }

  stop() { this.stopped = true; if (this.session) this.session.end().catch(() => {}); }

  frame(t, frame) {
    const s = this.session;
    if (!s) return;
    s.requestAnimationFrame((a, b) => this.frame(a, b));
    if (this.last && t - this.last > GAP) this.recover();
    this.last = t;
    if (!this.host.core) return; // being loaded again after a fault
    try { this.step(t, frame); } catch (e) { this.host.onFault(e); }
  }

  step(t, frame) {
    const host = this.host, gl = host.gl;
    const pose = frame.getViewerPose(this.space), layer = this.layer;
    this.measureMotion(pose ? pose.views[0].transform.matrix : null, t);
    this.reticle = null;
    let hint = null;
    if (pose) {
      const eye = pose.views[0], sees = eye.camera && this.binding;
      this.base = this.baseNow(frame, t);
      this.since = this.since || t;
      if (sees && t - this.grabbed > (this.finder.list.length < RECENT || this.finder.doubt ? 100 : 250)) {
        this.grabbed = t;
        // While ARCore only guesses the position, a sighting would put the table in a wrong place.
        this.look(eye, t, !pose.emulatedPosition);
      }
      if (this.hits && !this.table) {
        const hit = frame.getHitTestResults(this.hits)[0], p = hit && hit.getPose(this.space);
        if (p) this.reticle = p.transform.matrix;
        // The offer to place by hand comes only when the tracker isn't found at once.
        if (!sees || t - this.since > 2000) hint = this.reticle;
      }
    }
    if (this.table && this.base && !this.anchor && !this.asked && t > (this.askAgain || 0)) this.makeAnchor(frame, t);

    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.base) this.lastBase = this.base;
    const table = this.table ? mul(this.lastBase, this.finder.show(t) || this.hand) : hint;
    if (!pose || !table) { host.onFrame({ state: 0, view: null, projection: null, strength: 1, t }); return; }
    // 2 when ARCore only guesses the position from the sensors, as in camera mode.
    const state = !this.table ? 0 : pose.emulatedPosition ? 2 : 1;
    for (const v of pose.views) {
      const p = layer.getViewport(v);
      gl.viewport(p.x, p.y, p.width, p.height);
      host.onFrame({ state, view: mul(invertRigid(v.transform.matrix), table), projection: v.projectionMatrix,
        strength: state === 1 ? 1 : 0.6, preview: !this.table, t, byHand: this.byHand, bearing: this.byHand ? this.bearing : null, port: [p.x, p.y, p.width, p.height] });
    }
  }

  // How fast the camera moves: the fastest of the last few frames.
  measureMotion(camera, t) {
    const dt = (t - this.cameraTime) / 1000, a = camera && this.camera && dt > 0 && dt < 0.3 ? apart(camera, this.camera) : null;
    this.speed = a ? Math.max(a.far / dt, this.speed * 0.7) : 0;
    this.turning = a ? Math.max(a.turn / dt, this.turning * 0.7) : 0;
    this.camera = camera;
    this.cameraTime = t;
  }

  // The table is remembered relative to an anchor when there is one, since ARCore corrects anchors as it learns.
  // Returns null for a moment without the anchor; when it stays away, the table is searched again.
  baseNow(frame, t) {
    if (!this.anchor) return HERE;
    const p = frame.getPose(this.anchor.anchorSpace, this.space);
    if (p) { this.lostAt = 0; return p.transform.matrix; }
    this.lostAt = this.lostAt || t;
    if (t - this.lostAt < LOST) return null;
    this.recover();
    return HERE;
  }

  makeAnchor(frame, t) {
    if (!frame.createAnchor || !window.XRRigidTransform) return;
    const asked = this.asked = {}, m = this.table, q = quatOf(m);
    const at = new XRRigidTransform({ x: m[12], y: m[13], z: m[14] }, { x: q[0], y: q[1], z: q[2], w: q[3] });
    frame.createAnchor(at, this.space).then(a => {
      if (!this.session || this.asked !== asked) { if (a.delete) a.delete(); return; } // given up meanwhile
      this.rebase(invertRigid(m));
      this.anchor = a;
      this.base = this.lastBase = m;
    }).catch(() => { if (this.asked === asked) { this.asked = null; this.askAgain = t + 5000; } });
  }

  rebase(m) {
    this.way.finders.forEach(f => f.rebase(m));
    if (this.hand) this.hand = mul(m, this.hand);
  }

  // Back to XR space without an anchor, everything else unchanged. The next frame asks for an anchor at the table.
  unanchor() {
    if (this.anchor) this.rebase(this.base || this.lastBase);
    this.dropAnchor();
  }

  look(view, t, trust) {
    const { core, tag, onDetect } = this.host, cam = view.camera, t0 = performance.now(), camera = view.transform.matrix;
    const { w, h } = greySize(cam.width, cam.height, this.host.sizer.max), k = intrinsics(view.projectionMatrix, w, h);
    const flip = this.way.next(), gray = core.gray(w * h);
    this.grey.read(this.binding.getCameraImage(cam), cam.width, w, h, flip, gray);
    const t1 = performance.now(), { found, out } = core.frame(w, h, k, tag(), t);
    const t2 = performance.now(), ms = t2 - t1;
    this.host.sizer.add(t2 - t0, Math.max(cam.width, cam.height), t2);
    if (trust && this.base) {
      const before = this.finder.restarts, good = found && out[9] < 3;
      const side = [0, 1, 2, 3].reduce((n, i) => n + Math.hypot(out[1 + i * 2] - out[1 + (i + 1) % 4 * 2], out[2 + i * 2] - out[2 + (i + 1) % 4 * 2]) / 4, 0);
      const wrong = this.way.heard(flip, good ? [mul(invertRigid(this.base), camera), out.slice(16, 32), { t, side, speed: this.speed, turn: this.turning }] : null);
      const moved = !wrong && this.finder.restarts > before;
      if (wrong || moved) this.restarts++;
      // An anchor far from the table would hold it badly.
      if (wrong || moved || (this.hand && this.finder.table)) { this.unanchor(); this.hand = null; }
    }
    onDetect(found, out, ms, t1 - t0, t, w, h, k, camera);
  }

  dropAnchor() {
    if (this.anchor && this.anchor.delete) this.anchor.delete();
    this.anchor = this.asked = null;
    this.lostAt = 0;
    this.base = this.lastBase = HERE;
  }

  // Forget the table and look for the tracker. The way up of the picture stays known.
  search() {
    this.way.clear();
    this.hand = null;
    this.dropAnchor();
    this.camera = null;
    this.since = this.grabbed = this.askAgain = 0;
    if (this.host.core) this.host.core.reset();
  }

  // The space is no longer the one the table was found in.
  recover() { if (this.table) this.restarts++; this.search(); }

  // The tracker's size was changed. The arena stays while the new size is taken in.
  resized() { this.way.finders.forEach(f => f.resized()); }

  // The player wants a new start: nothing is kept.
  reset() { this.way = new Direction(); this.search(); }

  // Placing by hand: a tap puts the arena on the marked point of the table, its front edge to the player.
  tap() {
    const r = this.reticle, c = this.camera;
    if (!r || this.table || !c) return;
    this.search();
    this.hand = mul(poseOf([0, 0, 0, 1], [r[12], r[13], r[14]]), rotY(Math.atan2(c[12] - r[12], c[14] - r[14])));
    this.bearing = this.host.bearing(mul(invertRigid(c), this.hand)); // twisting it by hand later doesn't change this
  }

  turn(a) { if (this.byHand) this.hand = mul(this.hand, rotY(a)); }

  // For the measurements. tilt_deg: the table against ARCore's level; a true table has nearly none.
  metrics() {
    const s = this.finder.spread() || {}, up = this.finder.table && mul(this.lastBase, this.finder.table)[5];
    return { sightings: this.finder.list.length, restarts: this.restarts, spread_mm: s.mm, spread_deg: s.deg,
      tilt_deg: up ? Math.acos(Math.min(1, up)) * 180 / Math.PI : undefined, flip: this.way.sure ? +this.way.flip : undefined, anchor: this.anchor ? 1 : 0 };
  }
}
