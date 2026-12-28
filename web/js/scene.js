// The neon arena: a ring platform with a grid, a few balls, and a thin outline around the tracker. Table frame:
// origin at the tracker's centre, y up, metres. Nothing is drawn over the tracker itself.
import { program } from './gpu.js';

const CYAN = [0.1, 0.95, 1], PINK = [1, 0.15, 0.7], GREEN = [0.3, 1, 0.3], DARK = [0.05, 0.06, 0.16];
const BALLS = [[1, 0.25, 0.3], [1, 0.8, 0.1], [0.3, 0.6, 1], [0.75, 0.35, 1], [0.3, 1, 0.45]];

const VS = `layout(location=0) in vec3 pos; layout(location=1) in vec3 nor; layout(location=2) in vec4 col;
  uniform mat4 proj, view; out vec3 p, n, eye; out vec4 c;
  void main() { p = pos; n = nor; c = col; vec4 v = view * vec4(pos, 1.); eye = -transpose(mat3(view)) * view[3].xyz; gl_Position = proj * v; }`;

// col.a says what it is: 0 glowing (plain colour), 1 lit, 2 platform top with grid.
const FS = `in vec3 p, n, eye; in vec4 c; uniform float strength, cell; out vec4 o;
  float line(float x, float w) { float d = abs(fract(x - .5) - .5); return 1. - smoothstep(w, w + fwidth(x) * 1.5, d); }
  void main() {
    vec3 col = c.rgb;
    if (c.a > 1.5) {
      float g = max(line(p.x / cell, .03), line(p.z / cell, .03));
      col = mix(col, vec3(.15, .45, .9), g);
    } else if (c.a > .5) {
      vec3 m = normalize(n), e = normalize(eye - p);
      col = col * (.45 + .55 * max(0., dot(m, normalize(vec3(.4, 1., .3))))) + pow(1. - max(0., dot(m, e)), 3.) * .5;
    }
    o = vec4(min(col, 1.), 1.) * strength;
  }`;

export const shape = (diameter, tag) => {
  const R = diameter / 2, H = diameter * 0.05;
  // The hole leaves room for the tracker with its white margin (8 of 6 modules), corner to corner, and for looking
  // at it from the side over the edge.
  const hole = Math.min(0.75 * R, Math.max(0.3 * R, tag * 8 / 6 * Math.SQRT1_2 + H));
  return { R, hole, H, rim: diameter * 0.012, ball: Math.min(diameter * 0.05, (R - hole) * 0.4) };
};

const build = (diameter, tag) => {
  const { R, hole, H, rim, ball } = shape(diameter, tag), v = [];
  const put = (p, n, c, a) => v.push(...p, ...n, ...c, a);
  const quad = (a, b, c, d, n, col, k) => [a, b, c, a, c, d].forEach((p, i) => put(p, Array.isArray(n[0]) ? n[[0, 1, 2, 0, 2, 3][i]] : n, col, k));
  const N = 72, at = (r, y, i) => [r * Math.cos(i / N * 2 * Math.PI), y, r * Math.sin(i / N * 2 * Math.PI)];
  const top = (r0, r1, y, i, col, k) => quad(at(r0, y, i), at(r1, y, i), at(r1, y, i + 1), at(r0, y, i + 1), [0, 1, 0], col, k);
  const wall = (r, y0, y1, i, s, col, k) => quad(at(r, y0, i), at(r, y1, i), at(r, y1, i + 1), at(r, y0, i + 1), at(s, 0, i + 0.5), col, k);
  for (let i = 0; i < N; i++) {
    top(hole + rim / 2, R - rim, H, i, DARK, 2);
    top(R - rim, R, H, i, CYAN, 0);
    top(hole, hole + rim / 2, H, i, PINK, 0);
    wall(R, H * 0.75, H, i, 1, CYAN, 0);
    wall(R, 0, H * 0.75, i, 1, [0.1, 0.2, 0.5], 1);
    wall(hole, 0, H, i, -1, [0.35, 0.08, 0.3], 1);
  }
  // Balls, unevenly spread so that a turned pose shows; a flat disc of light under each.
  const mid = (hole + R) / 2;
  BALLS.forEach((col, b) => {
    const a = [0.4, 1.3, 2.7, 3.8, 5.2][b], cx = mid * Math.cos(a), cz = mid * Math.sin(a);
    const S = 18, T = 12, sp = (i, j) => {
      const t = i / S * 2 * Math.PI, f = j / T * Math.PI;
      return [Math.sin(f) * Math.cos(t), Math.cos(f), Math.sin(f) * Math.sin(t)];
    };
    const on = n => [cx + n[0] * ball, H + ball + n[1] * ball, cz + n[2] * ball];
    for (let i = 0; i < S; i++) {
      for (let j = 0; j < T; j++) {
        const ns = [sp(i, j), sp(i + 1, j), sp(i + 1, j + 1), sp(i, j + 1)];
        quad(...ns.map(on), ns, col, 1);
      }
      const edge = k => { const n = sp(k, T / 2); return [cx + n[0] * ball * 0.8, H + 0.0004, cz + n[2] * ball * 0.8]; };
      [[cx, H + 0.0004, cz], edge(i), edge(i + 1)].forEach(p => put(p, [0, 1, 0], col.map(x => x * 0.35), 0));
    }
  });
  // Outline just outside the tracker's black border, with a mark at its top edge (-z).
  const a = tag / 2, b = a + tag * 0.025, m = a + tag * 0.09, w = tag * 0.05;
  const box = (x0, z0, x1, z1) => quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [0, 1, 0], GREEN, 0);
  box(-b, -b, b, -a); box(-b, a, b, b); box(-b, -a, -a, a); box(a, -a, b, a); box(-w, -m, w, -b);
  return new Float32Array(v);
};

export class Scene {
  constructor(gl) {
    this.gl = gl;
    this.prog = program(gl, VS, FS, ['proj', 'view', 'strength', 'cell']);
    this.vao = gl.createVertexArray();
    this.buf = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    [[3, 0], [3, 12], [4, 24]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, o); });
    gl.bindVertexArray(null);
  }

  setSize(diameter, tag) {
    if (this.diameter === diameter && this.tag === tag) return;
    this.diameter = diameter; this.tag = tag;
    const gl = this.gl, data = build(diameter, tag);
    this.count = data.length / 10;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  // strength: 1 fully visible, less is see-through.
  draw(proj, view, strength) {
    const gl = this.gl;
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (strength < 1) { // depth first, so that hidden parts don't shine through
      gl.colorMask(false, false, false, false);
      this.pass(proj, view, strength);
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.EQUAL);
    }
    this.pass(proj, view, strength);
    gl.depthFunc(gl.LESS);
  }

  pass(proj, view, strength) {
    const gl = this.gl, u = this.prog.u;
    gl.useProgram(this.prog.p);
    gl.uniformMatrix4fv(u.proj, false, proj);
    gl.uniformMatrix4fv(u.view, false, view);
    gl.uniform1f(u.strength, strength);
    gl.uniform1f(u.cell, this.diameter / 12);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    gl.bindVertexArray(null);
  }
}
