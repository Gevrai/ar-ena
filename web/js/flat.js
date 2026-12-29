// The game without AR: a fixed or slowly circling camera in front of a dark background. For desktops and tests.
import { mul, poseOf, rotY } from './mat.js';

const LENS = 1.9; // focal length for a half screen of 1: about 55 degrees over the shorter side
const TILT = 50 * Math.PI / 180;

export class FlatView {
  // host: as for CameraView, plus size(), the arena's diameter in metres.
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
    if (this.circling) this.heading += Math.min(100, t - (this.last || t)) * 0.0002;
    this.last = t;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.03, 0.03, 0.08, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const near = 0.02, far = 20;
    const projection = new Float32Array([LENS * s / w, 0, 0, 0, 0, LENS * s / h, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
    const view = mul(poseOf([Math.sin(TILT / 2), 0, 0, Math.cos(TILT / 2)], [0, 0, -size() * 1.28]), rotY(-this.heading));
    this.host.onFrame({ state: 1, view, projection, strength: 1, t });
  }
}
