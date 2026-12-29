// The drawing of the game: a solid platform over the tracker, up to 16 rolling balls, and flat or floating marks
// (shadows, rings, trails, flashes), in the lobby a wall, and the names. Four or five draw calls. Lengths are in the
// game's unit, the arena's starting radius; y = 0 is the platform's top.
import { program } from './gpu.js';
import { mul } from './mat.js';
import { HEAD, EACH, SLOTS, LOBBY, OUT, FALLING, WAITING, PROTECTED, DASH, HIT, FALL, BACK, LAND } from './game.js';
import { COLORS, PATTERN_GLSL } from './skins.js';
import { Labels } from './labels.js';

export const HIGH = 0.1; // of the platform above the table
const WALL = 0.4;        // its height
const SINK = 700;        // ms it takes to go down or up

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
const BALL_VS = `layout(location=0) in vec3 nor; layout(location=1) in vec4 at; layout(location=2) in vec4 q; layout(location=3) in vec4 col; layout(location=4) in vec4 look;
  ${COMMON} out vec3 n, own, p; flat out vec4 c; flat out vec4 l;
  void main() { own = nor; n = nor + 2. * cross(q.xyz, cross(q.xyz, nor) + q.w * nor); p = at.xyz + n * at.w; c = col; l = look; gl_Position = proj * view * vec4(p, 1.); }`;
const BALL_FS = `in vec3 n, own, p; flat in vec4 c; flat in vec4 l; uniform vec3 eye; uniform float strength; out vec4 o;
  ${PATTERN_GLSL}
  void main() {
    vec3 m = normalize(n);
    float d = marked(int(l.w + .5), normalize(own)), mark = clamp(.5 + d / max(fwidth(d), 1e-4), 0., 1.);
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

// Wall. pos: direction x z, height 0 to 1. Mostly air: a bright edge on top, thin posts, and a glow at the foot.
const WALL_VS = `layout(location=0) in vec4 pos; ${COMMON} uniform float high; out vec2 at;
  void main() { at = pos.wz; gl_Position = proj * view * vec4(pos.x, pos.z * high, pos.y, 1.); }`;
const WALL_FS = `in vec2 at; uniform float strength, high; uniform vec3 rim; out vec4 o;
  void main() {
    float edge = smoothstep(.93, .96, at.y), post = 1. - smoothstep(.02, .02 + fwidth(at.x) * 1.5, abs(fract(at.x) - .5));
    float a = max(max(edge * .85, post * .22), .05 + .16 * pow(1. - at.y, 3.));
    o = vec4(rim * a, a * .5) * strength;
  }`;

const wall = () => {
  const v = [], N = 72;
  for (let i = 0; i < N; i++) for (const [k, y] of [[i, 0], [i, 1], [i + 1, 1], [i, 0], [i + 1, 1], [i + 1, 0]]) { const a = k / N * 2 * Math.PI; v.push(Math.cos(a), Math.sin(a), y, k / 3); }
  return new Float32Array(v);
};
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

const BALL = 16, MARK = 10, MOST = 256;
const WHITE = [1, 1, 1], STEEL = [0.85, 0.92, 1], PINK = [1, 0.35, 0.8];
const TRAIL = 350, FLASH = 320; // ms

export class Arena {
  constructor(gl) {
    this.gl = gl;
    this.plate = this.part(PLATE_VS, PLATE_FS, ['radius', 'rim'], plate(), [4, 1], 0, []);
    this.ball = this.part(BALL_VS, BALL_FS, ['eye'], sphere(), [3], SLOTS * BALL, [4, 4, 4, 4]);
    this.mark = this.part(MARK_VS, MARK_FS, ['radius', 'right', 'up'], new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), [2], MOST * MARK, [4, 4, 2]);
    this.fence = this.part(WALL_VS, WALL_FS, ['rim', 'high'], wall(), [4], 0, []);
    this.labels = new Labels(gl);
    this.colors = Array.from({ length: SLOTS }, (_, i) => i);
    this.patterns = new Uint8Array(SLOTS);
    this.uniforms = { rim: new Float32Array(3), eye: new Float32Array(3), right: new Float32Array(3), up: new Float32Array(3) };
    this.high = 0; // how far up the wall is, 0 to 1
    this.clear();
  }

  // How the ball of a slot looks, and the name over it ('' for none).
  look(slot, name, color, pattern) { this.colors[slot] = color; this.patterns[slot] = pattern; this.labels.name(slot, name, color); }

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
    if (e.kind === FALL) this.flashes.push({ x: e.x, y: 0, z: e.z, t: now, size: 0.5, color: COLORS[this.colors[e.slot]] });
    if (e.kind === LAND) this.flashes.push({ x: e.x, y: 0.01, z: e.z, t: now, size: 0.2 + 0.25 * e.strength, color: COLORS[this.colors[e.slot]], dim: 0.5 + 0.5 * e.strength, ring: true });
    if (e.kind === BACK) this.flashes.push({ x: e.x, y: 0.01, z: e.z, t: now, size: 0.4, color: COLORS[this.colors[e.slot]], ring: true });
  }

  // One mark: its middle, size, colour with the part of it that hides what is below, kind and its number.
  put(x, y, z, size, c, dim, a, kind, param) {
    const p = this.mark, d = p.data, o = p.n * MARK;
    if (o + MARK > d.length) return;
    p.n++;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = size; d[o + 4] = c[0] * dim; d[o + 5] = c[1] * dim; d[o + 6] = c[2] * dim; d[o + 7] = a; d[o + 8] = kind; d[o + 9] = param;
  }

  // One ball. s: where it stands in the view g. white: the own one; hit: it flashes; heavy: with its shell.
  putBall(g, s, r, color, pattern, seen, white, hit, heavy) {
    const p = this.ball, d = p.data, o = p.n++ * BALL;
    for (let k = 0; k < 3; k++) { d[o + k] = g[s + 4 + k]; d[o + 8 + k] = color[k]; }
    for (let k = 0; k < 4; k++) d[o + 4 + k] = g[s + 10 + k];
    d[o + 3] = r; d[o + 11] = seen; d[o + 12] = white; d[o + 13] = hit; d[o + 14] = heavy; d[o + 15] = pattern;
  }

  // g: the game's view. me: own slot. aim: where a dash would go, [x, z] of length 1, or null.
  fill(g, me, now, aim) {
    const { ball, mark } = this, r = g[5], arena = g[4];
    ball.n = mark.n = 0;
    for (let i = 0; i < SLOTS; i++) {
      const s = HEAD + i * EACH, state = g[s + 3];
      if (!g[s] || state === OUT || state === WAITING) continue;
      const x = g[s + 4], y = g[s + 5], z = g[s + 6], color = COLORS[this.colors[i]], high = y - r;
      // Falling: it fades with the depth, since the table itself can't hide it.
      const seen = state === FALLING ? Math.min(1, Math.max(0, 1 + (y + 0.25) / 1.5)) : 1;
      const left = this.guard[i] = state === PROTECTED ? Math.max(this.guard[i], g[s + 15]) : 0, heavy = left ? g[s + 15] / left : 0;
      if (!seen) continue;
      this.putBall(g, s, r, color, this.patterns[i], seen, i === me ? 1 : 0, this.hit[i] > now ? 0.6 : 0, left ? 1 : 0);
      if (Math.hypot(x, z) < arena + r && high > -r) {
        // The shadow stays below on the platform and shrinks a little: its distance tells the height.
        const low = 1 / (1 + 1.2 * Math.max(0, high)), wide = r * low;
        this.put(x, 0.004, z, wide * 1.25, color, 0.1, 0.9, 0, 0);
        if (i === me) this.put(x, 0.006, z, wide * 1.75, WHITE, 1, 0.6, 1, 0.8);
        else if (high > 0.04) this.put(x, 0.006, z, wide * 1.3, color, 1, 0.6, 1, 0.8);
        // Dropping from the sky: a ring closes in on the place where it will land.
        if (high > 0.5) this.put(x, 0.008, z, r * (1.2 + 0.9 * high), color, Math.min(1, (high - 0.5) * 3), 0, 1, 0.88);
        if (left) this.put(x, 0.008, z, r * 2.5, STEEL, 1, 0.9, 2, heavy);
        // Three dots towards the thumb: bright when the dash is ready.
        if (i === me && aim) for (let k = 0; k < 3; k++) { const far = r * (2.3 + k * 0.75), b = g[s + 14] >= 1 ? 1 : 0.35; this.put(x + aim[0] * far, 0.007, z + aim[1] * far, r * (0.3 - 0.05 * k), PINK, b, b, 0, 0); }
      }
      if (i === me && state !== FALLING) this.put(x, y + r * (2.6 + 0.25 * Math.sin(now * 0.006)), z, r * 0.62, WHITE, 1, 1, 6, 0);
      if (this.dashing[i] > now) this.trail.push({ x, y, z, t: now, r, color });
    }
    while (this.trail.length && now - this.trail[0].t >= TRAIL) this.trail.shift();
    while (this.flashes.length && now - this.flashes[0].t >= FLASH) this.flashes.shift();
    for (const p of this.trail) { const k = 1 - (now - p.t) / TRAIL; this.put(p.x, p.y, p.z, p.r * (0.5 + 0.9 * k), p.color, 0.7 * k, 0, 4, 0); }
    for (const p of this.flashes) { const k = (now - p.t) / FLASH; this.put(p.x, p.y, p.z, p.size * (0.5 + 0.7 * k), p.color, (p.dim || 1) * (1 - k), 0, p.ring ? 1 : 5, p.ring ? 0.85 : 0); }
  }

  // Pictures of all patterns in one colour for the page: 16 of `size` pixels side by side, as ImageData.
  pictures(color, size) {
    const { gl, ball } = this, fbo = gl.createFramebuffer(), bufs = [gl.RGBA8, gl.DEPTH_COMPONENT16].map((kind, i) => {
      const b = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorage(gl.RENDERBUFFER, kind, size * SLOTS, size);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, i ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, b);
      return b;
    });
    gl.viewport(0, 0, size * SLOTS, size);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    ball.n = 0;
    const g = new Float32Array(EACH);
    g.set([0.3, -0.18, 0.1, 0.93], 10);
    for (let i = 0; i < SLOTS; i++) { g[4] = i * 2 + 1; this.putBall(g, 0, 0.92, COLORS[color], i, 1, 0, 0, 0); }
    this.upload(ball);
    this.uniforms.eye.set([SLOTS, 0, 60]);
    this.pass(ball, new Float32Array([1 / SLOTS, 0, 0, 0, 0, 1, 0, 0, 0, 0, -0.5, 0, -1, 0, 0, 1]), new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), 1, true);
    const px = new Uint8ClampedArray(size * SLOTS * size * 4), up = new Uint8ClampedArray(px.length), row = size * SLOTS * 4;
    gl.readPixels(0, 0, size * SLOTS, size, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer));
    for (let y = 0; y < size; y++) up.set(px.subarray(y * row, (y + 1) * row), (size - 1 - y) * row);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    bufs.forEach(b => gl.deleteRenderbuffer(b));
    return new ImageData(up, size * SLOTS, size);
  }

  upload(p) {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
    gl.bufferData(gl.ARRAY_BUFFER, p.data.byteLength, gl.DYNAMIC_DRAW); // a new store: the chip may still read the old one
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, p.data, 0, p.n * p.stride);
  }

  // alone: outside of draw(), which sets the state of the chip for all passes.
  pass(p, proj, v, strength, alone) {
    const { gl } = this, { u } = p.prog;
    if (p.data && !p.n) return;
    if (alone) { gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthFunc(gl.LESS); }
    gl.useProgram(p.prog.p);
    gl.uniformMatrix4fv(u.proj, false, proj);
    gl.uniformMatrix4fv(u.view, false, v);
    gl.uniform1f(u.strength, strength);
    if (u.radius) gl.uniform1f(u.radius, this.radius);
    if (u.high) gl.uniform1f(u.high, this.high * WALL);
    for (const n in this.uniforms) if (u[n]) gl.uniform3fv(u[n], this.uniforms[n]);
    gl.bindVertexArray(p.vao);
    if (p.data) gl.drawArraysInstanced(gl.TRIANGLES, 0, p.count, p.n); else gl.drawArrays(gl.TRIANGLES, 0, p.count);
    this.calls++;
    this.triangles += p.count / 3 * (p.data ? p.n : 1);
  }

  // metres: the arena's starting radius. strength: 1 fully visible, less is see-through.
  draw(proj, view, strength, metres, g, me, now, aim) {
    const gl = this.gl;
    this.calls = this.triangles = 0;
    this.fill(g, me, now, aim);
    // The wall sinks when the round starts, and rises again for the lobby.
    const step = Math.min(1, Math.max(0, now - this.drawn) / SINK || 0);
    this.drawn = now;
    this.high = Math.min(1, Math.max(0, this.high + (g[1] === LOBBY ? step : -step)));
    // The game's unit and the platform's top become part of the view.
    const v = mul(view, new Float32Array([metres, 0, 0, 0, 0, metres, 0, 0, 0, 0, metres, 0, 0, HIGH * metres, 0, 1])), u = this.uniforms;
    const pulse = g[4] < 1 ? 0.5 + 0.5 * Math.sin(now * 0.012) : 0;
    this.radius = g[4];
    u.rim[0] = 0.1 + 0.9 * pulse; u.rim[1] = 0.95 - 0.65 * pulse; u.rim[2] = 1 - 0.55 * pulse;
    for (let i = 0; i < 3; i++) {
      u.eye[i] = -(v[i * 4] * v[12] + v[i * 4 + 1] * v[13] + v[i * 4 + 2] * v[14]) / (metres * metres);
      u.right[i] = view[i * 4]; u.up[i] = view[i * 4 + 1];
    }
    this.upload(this.ball); this.upload(this.mark);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (strength < 1) { // depth first, so that hidden parts don't shine through
      gl.colorMask(false, false, false, false);
      this.pass(this.plate, proj, v, strength); this.pass(this.ball, proj, v, strength);
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.LEQUAL);
    }
    this.pass(this.plate, proj, v, strength); this.pass(this.ball, proj, v, strength);
    gl.depthFunc(gl.LESS);
    gl.depthMask(false);
    this.pass(this.mark, proj, v, strength);
    if (this.high > 0) this.pass(this.fence, proj, v, strength);
    if (this.labels.draw(proj, v, metres, strength, g, me, window.innerWidth, window.innerHeight)) this.calls++;
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}
