// The game without AR: a fixed or slowly circling camera in front of a dark background. For desktops and tests.
import { mul, poseOf, rotY } from './mat.js';

const LENS = 1.9; // focal length for a half screen of 1: about 55 degrees over the shorter side
const TILT = 50 * Math.PI / 180;

// How far away the camera has to be, in widths of the arena, so that all of it is in the picture. The length lies away from
// the camera. wide: the screen's width by its height.
const distance = (long, wide) => 1.28 * Math.max(1, wide < 1 ? long * Math.max(0.75, wide) : long * 0.9);

export class FlatView {
  // host: as for CameraView, plus size(), the arena's width in metres, long(), its length by its width,
  // and heading(), from where one looks.
  constructor(host, circling) { Object.assign(this, { host, circling, mode: 'flat', heading: 0 }); }

  async start() {
    this.running = true;
    requestAnimationFrame(t => this.frame(t));
  }

  stop() { this.running = false; }

  frame(t) {
    if (!this.running) return;
    requestAnimationFrame(n => this.frame(n));
    const { gl, canvas, size } = this.host, w = canvas.width, h = canvas.height, s = Math.min(w, h);
    const ms = Math.min(100, t - (this.last || t)), want = this.host.heading ? this.host.heading() : 0;
    if (this.circling) this.heading += ms * 0.0002; else this.heading += (want - this.heading) * Math.min(1, ms * 0.006);
    this.last = t;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.03, 0.03, 0.08, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const near = 0.02, far = 20;
    const projection = new Float32Array([LENS * s / w, 0, 0, 0, 0, LENS * s / h, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
    const view = mul(poseOf([Math.sin(TILT / 2), 0, 0, Math.cos(TILT / 2)], [0, 0, -size() * distance(this.host.long ? this.host.long() : 1, w / h)]), rotY(-this.heading));
    this.host.onFrame({ state: 1, flat: true, view, projection, strength: 1, t, port: [0, 0, w, h] });
  }
}
