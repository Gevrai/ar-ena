// The drawing of the game: a solid platform over the tracker, up to 16 rolling balls, and flat or floating marks
// (shadows, rings, trails, flashes). Three draw calls. Lengths are in the game's unit, the arena's starting radius;
// y = 0 is the platform's top.
import { program } from './gpu.js';
import { mul } from './mat.js';
import { HEAD, EACH, SLOTS, OUT, FALLING, WAITING, PROTECTED, DASH, HIT, FALL, BACK, LAND } from './game.js';

export const HIGH = 0.1; // of the platform above the table
export const COLORS = [[1, 0.88, 0.2], [1, 0.25, 0.32], [0.25, 0.6, 1], [0.3, 1, 0.42], [0.8, 0.38, 1], [1, 0.55, 0.12], [0.2, 0.95, 0.9], [1, 0.45, 0.75],
  [0.65, 0.85, 0.2], [0.45, 0.45, 1], [0.9, 0.7, 0.55], [0.1, 0.7, 0.45], [0.75, 0.1, 0.55], [0.6, 0.75, 0.9], [0.7, 0.5, 0.1], [0.92, 0.92, 0.92]];
export const css = slot => `rgb(${COLORS[slot].map(v => Math.round(v * 255))})`;

const COMMON = 'uniform mat4 proj, view;';
// Platform. pos: direction x z, share of the present radius, height. kind: 0 top, 1 rim, 2 wall.
const PLATE_VS = `layout(location=0) in vec4 pos; layout(location=1) in float kind; ${COMMON} uniform float radius; out vec3 p; flat out float k;
  void main() { float r = kind > .5 && kind < 1.5 ? radius - .025 * (1. - pos.z) : pos.z * radius; p = vec3(pos.x * r, pos.w, pos.y * r); k = kind; gl_Position = proj * view * vec4(p, 1.); }`;
const PLATE_FS = `in vec3 p; flat in float k; uniform float strength, radius; uniform vec3 rim; out vec4 o;
  float line(float x, float w) { float d = abs(fract(x - .5) - .5); return 1. - smoothstep(w, w + fwidth(x) * 1.5, d); }
  void main() {
    vec3 c = rim;
    if (k < .5) {
      float r = length(p.xz) / radius, g = max(line(p.x * 5., .02), line(p.z * 5., .02));
      c = mix(vec3(.07, .085, .22), vec3(.16, .32, .72), g) + rim * .35 * smoothstep(.72, 1., r);
    } else if (k > 1.5) c = rim * mix(.12, .5, clamp(1. + p.y * ${(1 / HIGH).toFixed(1)}, 0., 1.));
    o = vec4(min(c, 1.), 1.) * strength;
  }`;
// Balls. The pattern sits on the ball itself, so that rolling shows.
const BALL_VS = `layout(location=0) in vec3 nor; layout(location=1) in vec4 at; layout(location=2) in vec4 q; layout(location=3) in vec4 col; layout(location=4) in vec3 look;
  ${COMMON} out vec3 n, own, p; flat out vec4 c; flat out vec3 l;
  void main() { own = nor; n = nor + 2. * cross(q.xyz, cross(q.xyz, nor) + q.w * nor); p = at.xyz + n * at.w; c = col; l = look; gl_Position = proj * view * vec4(p, 1.); }`;
const BALL_FS = `in vec3 n, own, p; flat in vec4 c; flat in vec3 l; uniform vec3 eye; uniform float strength; out vec4 o;
  void main() {
    vec3 m = normalize(n), b = normalize(own);
    float d = min(abs(b.x), abs(b.z)), w = fwidth(d);
    float mark = max(1. - smoothstep(.13, .13 + w * 1.5, d), smoothstep(.86, .88, abs(b.y)));
    vec3 col = mix(c.rgb, mix(c.rgb * .22, vec3(1.), l.x), mark);
    if (l.z > .5) { // heavy: a steel shell; the ball's colour stays in the bands
      float shine = dot(reflect(normalize(p - eye), m), vec3(.36, .9, .27));
      col = mix(vec3(.5, .55, .62) + .5 * smoothstep(.1, .9, shine), c.rgb, mark * .85);
    }
    col = col * (.5 + .5 * max(0., dot(m, vec3(.36, .9, .27)))) + pow(1. - max(0., dot(m, normalize(eye - p))), 3.) * .45 + l.y;
    o = vec4(min(col, 1.), 1.) * strength * c.a;
  }`;
// Marks. kind: 0 spot, 1 ring (param: its inner edge), 2 clock (param: the share that is left), all lying on the platform; 4 glow, 5 flash, 6 arrow, facing the camera.
const MARK_VS = `layout(location=0) in vec2 corner; layout(location=1) in vec4 at; layout(location=2) in vec4 col; layout(location=3) in vec2 what;
  ${COMMON} uniform vec3 right, up; out vec2 c; out vec2 flatAt; flat out vec4 color; flat out vec2 k;
  void main() { c = corner; color = col; k = what; vec3 p = at.xyz + at.w * (what.x < 3. ? vec3(corner.x, 0., corner.y) : right * corner.x + up * corner.y); flatAt = p.xz; gl_Position = proj * view * vec4(p, 1.); }`;
const MARK_FS = `in vec2 c, flatAt; flat in vec4 color; flat in vec2 k; uniform float strength, radius; out vec4 o;
  void main() {
    if (k.x < 3. && length(flatAt) > radius) discard;
    float d = length(c), a;
    if (k.x < .5) a = 1. - smoothstep(.45, 1., d);
    else if (k.x < 1.5) a = smoothstep(k.y - .06, k.y, d) * (1. - smoothstep(.94, 1., d));
    else if (k.x < 2.5) a = smoothstep(.72, .75, d) * (1. - smoothstep(.95, 1., d)) * (atan(c.x, -c.y) < (k.y * 2. - 1.) * 3.1416 ? 1. : .18);
    else if (k.x < 4.5) { a = max(0., 1. - d); a *= a; }
    else if (k.x < 5.5) { a = max(0., 1. - d); a = a * a + a * max(0., 1. - 9. * min(abs(c.x), abs(c.y))); }
    else a = 1. - smoothstep(-.06, .02, abs(c.x) - (c.y + 1.) * .4);
    o = color * min(a, 1.) * strength;
  }`;

const plate = () => {
  const v = [], N = 64, dir = i => [Math.cos(i / N * 2 * Math.PI), Math.sin(i / N * 2 * Math.PI)];
  for (let i = 0; i < N; i++) {
    const a = dir(i), b = dir(i + 1), put = (d, r, y, k) => v.push(...d, r, y, k);
    put(a, 0, 0, 0); put(a, 1, 0, 0); put(b, 1, 0, 0);
    // A little above the top, which reaches below it: no gap and no flicker.
    for (const [d, r] of [[a, 0], [a, 1], [b, 1], [a, 0], [b, 1], [b, 0]]) put(d, r, 0.002, 1);
    for (const [d, y] of [[a, 0.002], [a, -HIGH], [b, -HIGH], [a, 0.002], [b, -HIGH], [b, 0.002]]) put(d, 1, y, 2);
  }
  return new Float32Array(v);
};
const sphere = () => {
  const v = [], S = 20, T = 12, at = (i, j) => { const a = i / S * 2 * Math.PI, f = j / T * Math.PI; return [Math.sin(f) * Math.cos(a), Math.cos(f), Math.sin(f) * Math.sin(a)]; };
  for (let j = 0; j < T; j++) for (let i = 0; i < S; i++) {
    if (j) v.push(...at(i, j), ...at(i + 1, j), ...at(i, j + 1));
    if (j < T - 1) v.push(...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j + 1));
  }
  return new Float32Array(v);
};

const BALL = 15, MARK = 10, MOST = 256;
const TRAIL = 350, FLASH = 320; // ms

export class Arena {
  constructor(gl) {
    this.gl = gl;
    this.plate = this.part(PLATE_VS, PLATE_FS, ['radius', 'rim'], plate(), [4, 1], 0, []);
    this.ball = this.part(BALL_VS, BALL_FS, ['eye'], sphere(), [3], SLOTS * BALL, [4, 4, 4, 3]);
    this.mark = this.part(MARK_VS, MARK_FS, ['radius', 'right', 'up'], new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), [2], MOST * MARK, [4, 4, 2]);
    this.clear();
  }

  // One mesh, with numbers for each instance when `room` is given.
  part(vs, fs, names, mesh, sizes, room, each) {
    const gl = this.gl, prog = program(gl, vs, fs, ['proj', 'view', 'strength', ...names]), vao = gl.createVertexArray();
    let loc = 0;
    const attributes = (list, step) => {
      const stride = list.reduce((a, b) => a + b, 0) * 4;
      let at = 0;
      for (const n of list) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, at); gl.vertexAttribDivisor(loc, step); at += n * 4; loc++; }
      return stride / 4;
    };
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    const count = mesh.length / attributes(sizes, 0), p = { prog, vao, count, n: 0 };
    if (room) {
      p.data = new Float32Array(room);
      p.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
      gl.bufferData(gl.ARRAY_BUFFER, p.data.byteLength, gl.DYNAMIC_DRAW);
      p.stride = attributes(each, 1);
    }
    gl.bindVertexArray(null);
    return p;
  }

  clear() { this.trail = []; this.flashes = []; this.guard = new Array(SLOTS).fill(0); this.dashing = new Array(SLOTS).fill(0); this.hit = new Array(SLOTS).fill(0); }

  // An event of the game, for what it leaves behind on the screen.
  event(e, now) {
    if (e.kind === DASH) this.dashing[e.slot] = now + 260;
    if (e.kind === HIT) {
      this.hit[e.slot] = this.hit[e.other] = now + 140;
      this.flashes.push({ x: e.x, y: e.y, z: e.z, t: now, size: 0.18 + 0.4 * e.strength, color: [1, 1, 1] });
    }
    if (e.kind === FALL) this.flashes.push({ x: e.x, y: 0, z: e.z, t: now, size: 0.5, color: COLORS[e.slot] });
    if (e.kind === LAND) this.flashes.push({ x: e.x, y: 0.01, z: e.z, t: now, size: 0.2 + 0.25 * e.strength, color: COLORS[e.slot].map(c => c * (0.5 + 0.5 * e.strength)), ring: true });
    if (e.kind === BACK) this.flashes.push({ x: e.x, y: 0.01, z: e.z, t: now, size: 0.4, color: COLORS[e.slot], ring: true });
  }

  push(p, ...numbers) { if ((p.n + 1) * p.stride <= p.data.length) p.data.set(numbers, p.n++ * p.stride); }

  // g: the game's view. me: own slot. aim: where a dash would go, [x, z] of length 1, or null.
  fill(g, me, now, aim) {
    const { ball, mark } = this, r = g[5], arena = g[4];
    ball.n = mark.n = 0;
    for (let i = 0; i < SLOTS; i++) {
      const s = HEAD + i * EACH, state = g[s + 3];
      if (!g[s] || state === OUT || state === WAITING) continue;
      const x = g[s + 4], y = g[s + 5], z = g[s + 6], color = COLORS[i], high = y - r;
      // Falling: it fades with the depth, since the table itself can't hide it.
      const seen = state === FALLING ? Math.min(1, Math.max(0, 1 + (y + 0.25) / 1.5)) : 1;
      const left = this.guard[i] = state === PROTECTED ? Math.max(this.guard[i], g[s + 15]) : 0, heavy = left ? g[s + 15] / left : 0;
      if (!seen) continue;
      this.push(ball, x, y, z, r, g[s + 10], g[s + 11], g[s + 12], g[s + 13], ...color, seen, i === me ? 1 : 0, this.hit[i] > now ? 0.6 : 0, left ? 1 : 0);
      if (Math.hypot(x, z) < arena + r && high > -r) {
        // The shadow stays below on the platform and shrinks a little: its distance tells the height.
        const low = 1 / (1 + 1.2 * Math.max(0, high)), wide = r * low;
        this.push(mark, x, 0.004, z, wide * 1.25, ...color.map(c => c * 0.1), 0.9, 0, 0);
        if (i === me) this.push(mark, x, 0.006, z, wide * 1.75, 1, 1, 1, 0.6, 1, 0.8);
        else if (high > 0.04) this.push(mark, x, 0.006, z, wide * 1.3, ...color, 0.6, 1, 0.8);
        if (left) this.push(mark, x, 0.008, z, r * 2.5, 0.85, 0.92, 1, 0.9, 2, heavy);
        // Three dots towards the thumb: bright when the dash is ready.
        if (i === me && aim) for (let k = 0; k < 3; k++) { const far = r * (2.3 + k * 0.75), b = g[s + 14] >= 1 ? 1 : 0.35; this.push(mark, x + aim[0] * far, 0.007, z + aim[1] * far, r * (0.3 - 0.05 * k), b, b * 0.35, b * 0.8, b, 0, 0); }
      }
      if (i === me && state !== FALLING) this.push(mark, x, y + r * (2.6 + 0.25 * Math.sin(now * 0.006)), z, r * 0.62, 1, 1, 1, 1, 6, 0);
      if (this.dashing[i] > now) this.trail.push({ x, y, z, t: now, r, color });
    }
    this.trail = this.trail.filter(p => now - p.t < TRAIL);
    this.flashes = this.flashes.filter(p => now - p.t < FLASH);
    for (const p of this.trail) { const k = 1 - (now - p.t) / TRAIL; this.push(mark, p.x, p.y, p.z, p.r * (0.5 + 0.9 * k), ...p.color.map(c => c * 0.7 * k), 0, 4, 0); }
    for (const p of this.flashes) {
      const k = (now - p.t) / FLASH, c = p.color.map(v => v * (1 - k));
      this.push(mark, p.x, p.y, p.z, p.size * (0.5 + 0.7 * k), ...c, 0, p.ring ? 1 : 5, p.ring ? 0.85 : 0);
    }
  }

  // metres: the arena's starting radius. strength: 1 fully visible, less is see-through.
  draw(proj, view, strength, metres, g, me, now, aim) {
    const gl = this.gl;
    this.calls = this.triangles = 0;
    this.fill(g, me, now, aim);
    // The game's unit and the platform's top become part of the view.
    const v = mul(view, new Float32Array([metres, 0, 0, 0, 0, metres, 0, 0, 0, 0, metres, 0, 0, HIGH * metres, 0, 1]));
    const row = i => [view[i], view[4 + i], view[8 + i]], back = i => -(v[i] * v[12] + v[i + 1] * v[13] + v[i + 2] * v[14]) / (metres * metres);
    const pulse = g[4] < 1 ? 0.5 + 0.5 * Math.sin(now * 0.012) : 0;
    const set = { radius: g[4], rim: [0.1 + 0.9 * pulse, 0.95 - 0.65 * pulse, 1 - 0.55 * pulse], eye: [back(0), back(4), back(8)], right: row(0), up: row(1) };
    for (const p of [this.ball, this.mark]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
      gl.bufferData(gl.ARRAY_BUFFER, p.data.byteLength, gl.DYNAMIC_DRAW); // a new store: the chip may still read the old one
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, p.data, 0, p.n * p.stride);
    }
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const pass = p => {
      if (p.data && !p.n) return;
      const { u } = p.prog;
      gl.useProgram(p.prog.p);
      gl.uniformMatrix4fv(u.proj, false, proj);
      gl.uniformMatrix4fv(u.view, false, v);
      gl.uniform1f(u.strength, strength);
      if (u.radius) gl.uniform1f(u.radius, set.radius);
      for (const n of ['rim', 'eye', 'right', 'up']) if (u[n]) gl.uniform3fv(u[n], set[n]);
      gl.bindVertexArray(p.vao);
      if (p.data) gl.drawArraysInstanced(gl.TRIANGLES, 0, p.count, p.n); else gl.drawArrays(gl.TRIANGLES, 0, p.count);
      this.calls++;
      this.triangles += p.count / 3 * (p.data ? p.n : 1);
    };
    if (strength < 1) { // depth first, so that hidden parts don't shine through
      gl.colorMask(false, false, false, false);
      pass(this.plate); pass(this.ball);
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.LEQUAL);
    }
    pass(this.plate); pass(this.ball);
    gl.depthFunc(gl.LESS);
    gl.depthMask(false);
    pass(this.mark);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}
