// The game without AR: a fixed or slowly circling camera in front of a dark background. For desktops and tests.
import { mul, poseOf, rotY } from './mat.js';

const LENS = 1.9; // focal length for a half screen of 1: about 55 degrees over the shorter side
const TILT = 50 * Math.PI / 180;

// How far away the camera has to be so that all of the arena is in the picture. half: its half sides; heading: from where one
// looks; wide: the width of the free part of the screen by its height.
const distance = ([a, b], heading, wide) => {
  const c = Math.abs(Math.cos(heading)), s = Math.abs(Math.sin(heading)), across = c * a + s * b, deep = s * a + c * b;
  return 2.56 * Math.max(Math.min(a, b), across / Math.max(1, wide * 0.8), deep * (wide < 1 ? Math.max(0.75, wide) : 0.9));
};

export class FlatView {
  // host: as for CameraView, plus half(), the arena's half sides in metres, heading(), from where one looks,
  // turn(), how far the arena is turned clockwise, both in radians, and covered(), the shares of the screen that a panel takes from its top and bottom.
  constructor(host, circling) { Object.assign(this, { host, circling, mode: 'flat', heading: 0, off: [0, 0] }); }

  async start() {
    this.running = true;
    requestAnimationFrame(t => this.frame(t));
  }

  stop() { this.running = false; }

  frame(t) {
    if (!this.running) return;
    requestAnimationFrame(n => this.frame(n));
    const { gl, canvas } = this.host, w = canvas.width, h = canvas.height;
    const ms = Math.min(100, t - (this.last || t)), want = this.host.heading ? this.host.heading() : 0;
    if (this.circling) this.heading += ms * 0.0002; else this.heading += (want - this.heading) * Math.min(1, ms * 0.006);
    const covered = this.host.covered ? this.host.covered() : [0, 0];
    this.off = this.off.map((v, i) => v + (covered[i] - v) * Math.min(1, ms * 0.01));
    this.last = t;
    // Beside a panel there is also room for the lines that say how long the sides are.
    const [top, low] = this.off, free = h * (1 - top - low), s = Math.min(w, free);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.03, 0.03, 0.08, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const near = 0.02, far = 20;
    const projection = new Float32Array([LENS * s / w, 0, 0, 0, 0, LENS * s / h, 0, 0, 0, top - low, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
    const view = mul(poseOf([Math.sin(TILT / 2), 0, 0, Math.cos(TILT / 2)], [0, 0, -distance(this.host.half(), this.heading + (this.host.turn ? this.host.turn() : 0), w / free) * (1 + 0.5 * low)]), rotY(-this.heading));
    this.host.onFrame({ state: 1, flat: true, view, projection, strength: 1, t, port: [0, 0, w, h] });
  }
}
