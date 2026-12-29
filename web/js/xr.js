// AR through WebXR (Android Chrome with ARCore). ARCore knows where the phone is; the tracker, seen in the camera
// picture a few times a second, only tells where the table is. After that the arena stays without the tracker.
import { mul, invertRigid, intrinsics, averagePoses, quatOf, angleBetween, rotY, poseOf } from './mat.js';
import { GreyReader, greySize } from './gpu.js';

const KEEP = 24;      // sightings remembered
const ENOUGH = 3;     // agreeing sightings before the arena appears

// Where the table is in XR space, from many sightings. Pure mathematics, tested without WebXR.
export class TableFinder {
  constructor() { this.list = []; this.table = null; }

  // camera: pose of the camera in space; view: table as seen by the camera, from the same frame.
  add(camera, view) {
    this.list.push(mul(camera, view));
    if (this.list.length > KEEP) this.list.shift();
    if (this.list.length < ENOUGH) return;
    // When the newest sightings all disagree with the known place, the tracker was moved: forget the old ones.
    if (this.table && this.list.length > 8) {
      const q = quatOf(this.table), late = this.list.slice(-6);
      const off = m => Math.hypot(m[12] - this.table[12], m[13] - this.table[13], m[14] - this.table[14]) > 0.03 ||
        angleBetween(quatOf(m), q) > 0.14;
      if (late.every(off)) this.list = late;
    }
    const { pose, used } = averagePoses(this.list);
    if (used >= ENOUGH && used * 2 > this.list.length) this.table = pose;
  }

  // Express everything in another base (used when an anchor appears).
  rebase(m) {
    this.list = this.list.map(p => mul(m, p));
    if (this.table) this.table = mul(m, this.table);
  }
}

// host: as for CameraView, plus root (the page part shown over the picture), onEnd().
export class XRView {
  constructor(host) {
    this.host = host;
    this.mode = 'webxr';
    this.finder = new TableFinder();
    this.flip = true;       // is the camera texture's first row its bottom? Tried both ways until the tracker is found.
    this.flipSure = false;
    this.byHand = false;
    this.grabbed = 0;
  }

  static async supported() {
    try { return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'); } catch (e) { return false; }
  }

  // Must be called directly from a tap.
  async start() {
    const { gl, root } = this.host;
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local', 'dom-overlay'], optionalFeatures: ['hit-test', 'anchors', 'camera-access'], domOverlay: { root } });
    if (this.stopped) { session.end().catch(() => {}); return; }
    this.session = session;
    session.addEventListener('end', () => { this.session = null; this.host.onEnd(); });
    try {
      await gl.makeXRCompatible();
      this.layer = new XRWebGLLayer(session, gl);
      session.updateRenderState({ baseLayer: this.layer, depthNear: 0.05, depthFar: 20 });
      this.space = await session.requestReferenceSpace('local');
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
    if (!this.host.core) return; // being loaded again after a fault
    try { this.step(t, frame); } catch (e) { this.host.onFault(e); }
  }

  step(t, frame) {
    const host = this.host, gl = host.gl;
    const pose = frame.getViewerPose(this.space), layer = this.layer;
    this.camera = pose ? pose.views[0].transform.matrix : null;
    this.reticle = null;
    if (pose) {
      this.base = this.baseNow(frame);
      if (pose.views[0].camera && this.binding && t - this.grabbed > (this.finder.list.length < KEEP ? 100 : 250)) {
        this.grabbed = t;
        this.look(pose.views[0], t);
      }
      if (this.hits && !this.finder.table) {
        const hit = frame.getHitTestResults(this.hits)[0], p = hit && hit.getPose(this.space);
        if (p) this.reticle = p.transform.matrix;
      }
    }
    if (this.finder.table && this.base && !this.anchor && !this.asked) this.makeAnchor(frame);

    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const table = this.finder.table ? mul(this.base || this.lastBase || poseOf([0, 0, 0, 1], [0, 0, 0]), this.finder.table) : this.reticle;
    if (!pose || !table) { host.onFrame({ state: 0, view: null, projection: null, strength: 1, t }); return; }
    this.lastBase = this.base;
    // 2 when ARCore only guesses the position from the sensors, as in camera mode.
    const state = !this.finder.table ? 0 : pose.emulatedPosition ? 2 : 1;
    for (const v of pose.views) {
      const p = layer.getViewport(v);
      gl.viewport(p.x, p.y, p.width, p.height);
      host.onFrame({ state, view: mul(invertRigid(v.transform.matrix), table), projection: v.projectionMatrix,
        strength: state === 1 ? 1 : 0.6, preview: !this.finder.table, t });
    }
  }

  // The table is remembered relative to an anchor when there is one, since ARCore corrects anchors as it learns.
  baseNow(frame) {
    if (!this.anchor) return poseOf([0, 0, 0, 1], [0, 0, 0]);
    const p = frame.getPose(this.anchor.anchorSpace, this.space);
    return p ? p.transform.matrix : null;
  }

  makeAnchor(frame) {
    this.asked = true;
    if (!frame.createAnchor || !window.XRRigidTransform) return;
    const finder = this.finder, m = finder.table, q = quatOf(m);
    const at = new XRRigidTransform({ x: m[12], y: m[13], z: m[14] }, { x: q[0], y: q[1], z: q[2], w: q[3] });
    frame.createAnchor(at, this.space).then(a => {
      if (!this.session || this.finder !== finder) { if (a.delete) a.delete(); return; } // placed anew meanwhile
      finder.rebase(invertRigid(m));
      this.anchor = a;
    }).catch(() => {});
  }

  look(view, t) {
    const { core, tag, onDetect } = this.host, cam = view.camera, t0 = performance.now();
    const { w, h } = greySize(cam.width, cam.height, this.host.sizer.max), k = intrinsics(view.projectionMatrix, w, h);
    if (!this.flipSure) this.flip = !this.flip;
    const gray = core.gray(w * h);
    this.grey.read(this.binding.getCameraImage(cam), cam.width, w, h, this.flip, gray);
    const t1 = performance.now(), { found, out } = core.frame(w, h, k, tag(), t);
    const t2 = performance.now(), ms = t2 - t1;
    this.host.sizer.add(t2 - t0, Math.max(cam.width, cam.height), t2);
    if (found && out[9] < 3 && this.base) {
      if (this.byHand) { this.finder = new TableFinder(); this.byHand = false; this.dropAnchor(); }
      else this.finder.add(mul(invertRigid(this.base), view.transform.matrix), out.slice(16, 32));
      if (this.finder.table) this.flipSure = true;
    }
    onDetect(found, out, ms, t1 - t0, t, w, h, k);
  }

  dropAnchor() {
    if (this.anchor && this.anchor.delete) this.anchor.delete();
    this.anchor = null;
    this.asked = false;
  }

  reset() { this.finder = new TableFinder(); this.byHand = false; this.dropAnchor(); }

  // Placing by hand: a tap puts the arena on the marked point of the table, its front edge to the player.
  tap() {
    if (!this.reticle || this.finder.table || !this.camera) return;
    const r = this.reticle, c = this.camera;
    this.reset();
    this.byHand = true;
    this.finder.table = mul(poseOf([0, 0, 0, 1], [r[12], r[13], r[14]]), rotY(Math.atan2(c[12] - r[12], c[14] - r[14])));
  }

  turn(a) { if (this.byHand && this.finder.table) this.finder.table = mul(this.finder.table, rotY(a)); }
}
