// AR through the plain camera: every video frame goes to the tracker, and is shown together with its own pose.
import { projection, coverWindow, rayOf, handView, mul, rotY, rotZ } from './mat.js';
import { Background, GreyReader, greySize } from './gpu.js';
import { screenAngle } from './motion.js';
import { DELAY, SMEARED } from './core.js';
import * as net from './net.js';

const REASONS = {
  NotAllowedError: 'The camera is not allowed for this page. Allow it in the browser’s site settings, then try again.',
  NotFoundError: 'No camera found on this device.',
  NotReadableError: 'Another app is using the camera. Close it, then try again.',
};

// host: {gl, canvas, video, core, tag(), lens(), sizer, onDetect(found, out, ms, read_ms, t, w, h, k), onFrame({state, view,
// projection, strength, t, byHand, bearing}), bearing(view), onTrouble(text), onFault(error)}. lens() is the focal length divided by the picture's long side.
const WANTED = { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };

export class CameraView {
  constructor(host) {
    this.host = host;
    this.mode = 'camera';
    this.looks = this.smeared = 0;
    this.byHand = false; this.bearing = null; // placed by hand; the heading of its far side then, if a compass told it
    this.up = [0, 0.7, 0.7]; // until the motion sensors speak: the phone held at a slant
  }

  async start() {
    const { gl } = this.host;
    this.bg = this.bg || new Background(gl);
    this.grey = this.grey || new GreyReader(gl);
    this.running = true;
    await this.open();
    if (!this.running) return;
    this.onVisible = () => { if (!document.hidden && this.running) this.wake(); };
    document.addEventListener('visibilitychange', this.onVisible);
    this.dog = setInterval(() => this.watch(), 1000);
    this.next();
  }

  async open() {
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) throw new Error('This page may not use the camera. It needs a https address.');
    let stream;
    try {
      // 30 a second and no minimum: a higher rate shortens the exposure, which hurts in a dark room.
      stream = await md.getUserMedia({ audio: false, video: WANTED });
    } catch (e) {
      const err = new Error(REASONS[e.name] || 'The camera did not start: ' + e.message);
      err.name = e.name;
      throw err;
    }
    if (!this.running) { stream.getTracks().forEach(t => t.stop()); return; }
    this.close();
    this.stream = stream;
    this.light = null;
    this.host.video.srcObject = stream;
    await this.host.video.play();
    this.lastFrame = performance.now();
  }

  close() {
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
  }

  stop() {
    this.running = false;
    clearInterval(this.dog);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.close();
    this.host.video.srcObject = null;
  }

  wake() {
    this.lastFrame = performance.now();
    this.host.video.play().catch(() => {});
  }

  // Exposure compensation {min, max, step} in EV, or null. Chrome knows it only a moment after the start, so the page
  // asks again until it is there.
  exposure() {
    const track = this.stream && this.stream.getVideoTracks()[0];
    if (!this.light && track && track.getCapabilities) {
      const c = track.getCapabilities().exposureCompensation;
      if (c && c.max > c.min) this.light = { min: c.min, max: c.max, step: c.step || 0.1 };
    }
    return this.light;
  }

  exposureNow(wish) {
    const v = this.stream && this.stream.getVideoTracks()[0].getSettings().exposureCompensation;
    return typeof v === 'number' ? v : wish;
  }

  // The wanted size goes along, because a call replaces everything asked for before. One call at a time; of several
  // wishes meanwhile only the last counts.
  async setExposure(ev) {
    this.wish = ev;
    if (this.setting || !this.exposure()) return;
    this.setting = true;
    try {
      while (this.wish !== null && this.stream) {
        const v = Math.min(this.light.max, Math.max(this.light.min, this.wish));
        this.wish = null;
        await this.stream.getVideoTracks()[0].applyConstraints({ ...WANTED, advanced: [{ exposureCompensation: v }] });
      }
    } finally { this.setting = false; }
  }

  // No picture for 3 seconds while the page is visible: open the camera again.
  async watch() {
    if (document.hidden || this.opening || performance.now() - this.lastFrame < 3000) return;
    this.opening = true;
    this.host.onTrouble('The camera stopped. Starting it again…');
    try { await this.open(); this.host.onTrouble(''); } catch (e) { this.host.onTrouble(e.message); this.lastFrame = performance.now(); }
    this.opening = false;
  }

  next() {
    if (!this.running) return;
    const { video } = this.host;
    const go = (now, meta) => {
      if (!this.running) return;
      this.next(); // asked first: a failure in one frame must not stop the rest
      const same = !meta && video.currentTime === this.shownTime;
      this.shownTime = video.currentTime;
      if (same || !video.videoWidth) return;
      try { this.frame(now, meta); } catch (e) { this.host.onFault(e); }
    };
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(go); else requestAnimationFrame(t => go(t));
  }

  // The tracker finds out how late this device's pictures are; it is remembered for the next start.
  learn(core) {
    if (core !== this.taught) {
      this.taught = core;
      this.late = net.load('delay', null);
      if (typeof this.late === 'number') core.hint(DELAY, this.late);
      core.hint(SMEARED, 1);
      this.count = 0;
    }
    if (++this.count % 100) return;
    const d = core.delay();
    if (d !== null && (this.late === null || Math.abs(d - this.late) >= 1)) { this.late = d; net.save('delay', d); }
  }

  frame(now, meta) {
    const host = this.host, { gl, canvas, video, core } = host;
    this.lastFrame = performance.now();
    if (!core) return; // being loaded again after a fault
    this.learn(core);
    // The moment the camera took this picture, where the browser tells; it must match the sensors' clock.
    const taken = meta && meta.captureTime, t0 = performance.now();
    let t = taken && t0 - taken >= 0 && t0 - taken < 500 ? taken : now;
    if (t <= this.t) t = this.t + 0.01;
    this.t = t;
    const vw = video.videoWidth, vh = video.videoHeight, { w, h } = greySize(vw, vh, host.sizer.max);

    // Turning the screen turns the camera axes: turn the known pose with them.
    const angle = screenAngle();
    if (this.angle !== undefined && angle !== this.angle) {
      const old = core.pose(t);
      core.reset();
      if (old.view) core.place(mul(rotZ((angle - this.angle) * Math.PI / 180), old.view), t);
    }
    this.angle = angle;

    this.bg.upload(video);
    const gray = core.gray(w * h);
    this.grey.read(this.bg.tex, vw, w, h, false, gray);
    const f = host.lens() * Math.max(vw, vh), k = { fx: f * w / vw, fy: f * h / vh, cx: w / 2, cy: h / 2 };
    const t1 = performance.now(), { found, out } = core.frame(w, h, k, host.tag(), t);
    const t2 = performance.now();
    host.sizer.add(t2 - t0, Math.max(vw, vh), t2);
    this.looks++;
    if (found && out[15] > 0) this.smeared++;
    if (found) { this.byHand = false; this.bearing = null; }
    host.onDetect(found, out, t2 - t1, t1 - t0, t, w, h, k);

    const { state, view } = core.pose(t);
    const win = coverWindow(w, h, canvas.width, canvas.height);
    const proj = projection(k, win);
    this.last = { view, proj };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.bg.draw(win, w, h, canvas.width, canvas.height);
    host.onFrame({ state, view, projection: proj, strength: state === 2 ? 0.6 : 1, t, byHand: this.byHand, bearing: this.bearing, port: [0, 0, canvas.width, canvas.height] });
  }

  // Once a second, for the measurements: the delay found, and the share of pictures with the tracker found though blurred.
  metrics() {
    const m = { delay_ms: this.taught && this.taught.delay() || undefined, smeared_ratio: this.looks ? this.smeared / this.looks : undefined };
    this.looks = this.smeared = 0;
    return m;
  }

  // The sensors were turned the wrong way until now (motion.js): all that was worked out from them goes. The picture
  // didn't turn, so the pose stays as it is.
  sensorsTurned() {
    const { core } = this.host;
    if (!core || this.t === undefined) return;
    const old = core.pose(this.t);
    core.reset();
    if (old.view) core.place(old.view, this.t);
  }

  // Motion samples, for "up" when placing by hand.
  imu(s) {
    const a = s.slice(3);
    if (Math.hypot(...a) > 1) this.up = this.up.map((v, i) => v * 0.9 + a[i] * 0.02);
  }

  // Placing by hand. x, y: point on the screen, -1..1, y up.
  tap(x, y) {
    if (!this.last) return;
    const v = this.last.view, dist = v ? Math.hypot(v[12], v[13], v[14]) : 0.5;
    const view = handView(rayOf(this.last.proj, x, y), dist, this.up);
    this.host.core.place(view, this.t);
    this.byHand = true; this.bearing = this.host.bearing(view);
  }

  turn(a) { this.change(v => mul(v, rotY(a))); }

  distance(d) {
    this.change(v => {
      const s = d / Math.hypot(v[12], v[13], v[14]), o = v.slice();
      o[12] *= s; o[13] *= s; o[14] *= s;
      return o;
    });
  }

  change(f) { if (this.last && this.last.view) { this.last.view = f(this.last.view); this.host.core.place(this.last.view, this.t); } }
}
