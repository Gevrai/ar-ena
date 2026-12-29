// The drawing of the game. What the balls roll on and what stands on it is in ground.js; here are the
// balls, flat or floating marks (shadows, rings, trails, flashes), the lobby's wall, the figures of the other players at
// their phones, and the names. Lengths are in the game's unit, half the arena's width; y = 0 is the platform's top. The calls
// from outside, which `Look` has too: constructor, look, clear, event, pictures, draw; docs/plan.md, "The drawing".
import { Mesh } from './gpu.js';
import { mul } from './mat.js';
import { SLOTS, FALLING, PROTECTED, DASH, HIT, FALL, BACK, LAND, LOOSE, RING, MARK, LINE, BOARDS, DOME, MOST_THINGS, inside } from './game.js';
import { COLORS, PATTERN_GLSL } from './skins.js';
import { Ground, HIGH, SHAPE_GLSL, outline } from './ground.js';
import { Table } from './table.js';
import { Labels } from './labels.js';

export { HIGH };
const WALL = 0.4;        // its height
const SINK = 700;        // ms it takes to go down or up
const NEAR = 0.2;        // metres; a figure closer than this to the own phone would only be in the way

const COMMON = 'uniform mat4 proj, view;';
// Balls. The pattern sits on the ball itself, so that rolling shows. to, sun, sky: the ground's light.
const BALL_VS = `layout(location=0) in vec3 nor; layout(location=1) in vec4 at; layout(location=2) in vec4 q; layout(location=3) in vec4 col; layout(location=4) in vec4 look;
  ${COMMON} out vec3 n, own, p; flat out vec4 c; flat out vec4 l;
  void main() { own = nor; n = nor + 2. * cross(q.xyz, cross(q.xyz, nor) + q.w * nor); p = at.xyz + n * at.w; c = col; l = look; gl_Position = proj * view * vec4(p, 1.); }`;
const BALL_FS = `in vec3 n, own, p; flat in vec4 c; flat in vec4 l; uniform vec3 eye, to, sun, sky; uniform float strength; out vec4 o;
  ${PATTERN_GLSL}
  void main() {
    vec3 m = normalize(n);
    float d = marked(int(l.w + .5), normalize(own)), mark = clamp(.5 + d / max(fwidth(d), 1e-4), 0., 1.);
    vec3 col = mix(c.rgb, mix(c.rgb * .28, vec3(1.), l.x), mark);
    if (l.z > .5) { // heavy: a steel shell; the ball's colour stays in the bands
      float shine = dot(reflect(normalize(p - eye), m), to);
      col = mix(vec3(.5, .55, .62) + .5 * smoothstep(.1, .9, shine), c.rgb, mark * .85);
    }
    col = col * (sky + sun * max(0., dot(m, to))) + pow(1. - max(0., dot(m, normalize(eye - p))), 3.) * .45 + l.y;
    o = vec4(min(col, 1.), 1.) * strength * c.a;
  }`;
// Marks. kind: 0 spot, 1 ring (param: its inner edge), 2 clock (param: the share that is left), all lying on the platform; 4 glow, 5 flash, 6 arrow, facing the camera.
const MARK_VS = `layout(location=0) in vec2 corner; layout(location=1) in vec4 at; layout(location=2) in vec4 col; layout(location=3) in vec2 what;
  ${COMMON} uniform vec3 right, up; out vec2 c; out vec2 flatAt; flat out vec4 color; flat out vec2 k;
  void main() { c = corner; color = col; k = what; vec3 p = at.xyz + at.w * (what.x < 3. ? vec3(corner.x, 0., corner.y) : right * corner.x + up * corner.y); flatAt = p.xz; gl_Position = proj * view * vec4(p, 1.); }`;
const MARK_FS = `in vec2 c, flatAt; flat in vec4 color; flat in vec2 k; uniform float strength; ${SHAPE_GLSL} out vec4 o;
  void main() {
    if (k.x < 3. && depth(flatAt) < 0.) discard;
    float d = length(c), a;
    if (k.x < .5) a = 1. - smoothstep(.45, 1., d);
    else if (k.x < 1.5) a = smoothstep(k.y - .06, k.y, d) * (1. - smoothstep(.94, 1., d));
    else if (k.x < 2.5) a = smoothstep(.72, .75, d) * (1. - smoothstep(.95, 1., d)) * (atan(c.x, -c.y) < (k.y * 2. - 1.) * 3.1416 ? 1. : .18);
    else if (k.x < 4.5) { a = max(0., 1. - d); a *= a; }
    else if (k.x < 5.5) { a = max(0., 1. - d); a = a * a + a * max(0., 1. - 9. * min(abs(c.x), abs(c.y))); }
    else a = 1. - smoothstep(-.06, .02, abs(c.x) - (c.y + 1.) * .4);
    o = color * min(a, 1.) * strength;
  }`;

// Wall. what: height 0 to 1, corner, share of that corner. Mostly air: a bright edge on top, thin posts at even distances,
// and a glow at the foot.
const WALL_VS = `layout(location=0) in vec4 out_; layout(location=1) in vec3 what; ${COMMON} uniform float high; ${SHAPE_GLSL} out vec2 at;
  void main() {
    vec2 e = edge(out_, 0.), side = 2. * (shape.xy - shape.z);
    float arc = shape.z * 1.5708, n = what.y, way = (n + what.z) * arc + side.x * ceil(n / 2.) + side.y * floor(n / 2.), all = 4. * arc + 2. * (side.x + side.y);
    at = vec2(way / all * floor(all / .26 + .5), what.x);
    gl_Position = proj * view * vec4(e.x, what.x * high, e.y, 1.);
  }`;
const WALL_FS = `in vec2 at; uniform float strength; out vec4 o;
  void main() {
    float edge = smoothstep(.93, .96, at.y), post = 1. - smoothstep(.02, .02 + fwidth(at.x) * 1.5, abs(fract(at.x) - .5));
    float a = max(max(edge * .85, post * .22), .05 + .16 * pow(1. - at.y, 3.));
    o = vec4(vec3(.1, .95, 1.) * a, a * .5) * strength;
  }`;

const wall = () => {
  const v = [], o = outline();
  for (let i = 0; i + 1 < o.length; i++) for (const [p, y] of [[o[i], 0], [o[i], 1], [o[i + 1], 1], [o[i], 0], [o[i + 1], 1], [o[i + 1], 0]]) v.push(p[0], p[1], p[2], p[3], y, p[4], p[5]);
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

const BALL = 16, NUMBERS = 10, MOST = 256, FIGURE = 3; // numbers of a ball and of a mark, most marks, balls that make a figure
const WHITE = [1, 1, 1], STEEL = [0.85, 0.92, 1], PINK = [1, 0.35, 0.8], AMBER = [1, 0.75, 0.2];
const LOOKS = [AMBER, [1, 0.3, 0.1], [1, 0.85, 0.1], [1, 0.1, 0.3], [0.35, 0.8, 0.2]]; // of a mark, by its state: plain, bomb, crown, "it", zombie
const TRAIL = 350, FLASH = 320; // ms
const LEVEL = [0, 0, 0, 1];

export class Arena {
  constructor(gl) {
    this.gl = gl;
    this.ground = new Ground(gl);
    this.table = new Table();
    this.ball = new Mesh(gl, BALL_VS, BALL_FS, ['eye', 'to', 'sun', 'sky'], sphere(), [3], (SLOTS * (1 + FIGURE) + MOST_THINGS) * BALL, [4, 4, 4, 4]);
    this.marks = new Mesh(gl, MARK_VS, MARK_FS, ['shape', 'right', 'up'], new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), [2], MOST * NUMBERS, [4, 4, 2]);
    this.fence = new Mesh(gl, WALL_VS, WALL_FS, ['shape', 'high'], wall(), [4, 3]);
    this.labels = new Labels(gl);
    this.eye = new Float32Array(3); this.right = new Float32Array(3); this.up = new Float32Array(3);
    this.r = 0;    // a ball's radius
    this.high = 0; // how far up the wall is, 0 to 1
    this.mark = this.mark.bind(this);
    this.clear();
  }

  clear() { this.trail = []; this.flashes = []; this.guard = new Array(SLOTS).fill(0); this.dashing = new Array(SLOTS).fill(0); this.hit = new Array(SLOTS).fill(0); }

  // How the ball of a slot looks, and the name over it ('' for none).
  look(slot, name, color, pattern) { const { names, colors, patterns } = this.table; names[slot] = name; colors[slot] = color; patterns[slot] = pattern; }

  // An event of the game, for what it leaves behind on the screen.
  event(e, now) {
    const own = COLORS[this.table.colors[e.slot]] || WHITE;
    if (e.kind === DASH) this.dashing[e.slot] = now + 260;
    if (e.kind === HIT) {
      this.hit[e.slot] = this.hit[e.other] = now + 140;
      this.flashes.push({ x: e.x, y: e.y, z: e.z, t: now, size: 0.18 + 0.4 * e.strength, color: WHITE });
    }
    if (e.kind === FALL) this.flashes.push({ x: e.x, y: 0, z: e.z, t: now, size: 0.5, color: own });
    if (e.kind === LAND) this.flashes.push({ x: e.x, y: Math.max(0, e.y - this.r) + 0.01, z: e.z, t: now, size: 0.2 + 0.25 * e.strength, color: own, dim: 0.5 + 0.5 * e.strength, ring: true });
    if (e.kind === BACK) this.flashes.push({ x: e.x, y: 0.01, z: e.z, t: now, size: 0.4, color: own, ring: true });
  }

  // One mark: its middle, size, colour with the part of it that hides what is below, kind and its number.
  mark(x, y, z, size, c, dim, a, kind, param) {
    const p = this.marks, d = p.data, o = p.n * NUMBERS;
    if (o + NUMBERS > d.length) return;
    p.n++;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = size; d[o + 4] = c[0] * dim; d[o + 5] = c[1] * dim; d[o + 6] = c[2] * dim; d[o + 7] = a; d[o + 8] = kind; d[o + 9] = param;
  }

  // One ball. white: the own one; hit: it flashes; heavy: with its shell.
  putBall(x, y, z, r, q, color, pattern, seen, white, hit, heavy) {
    const p = this.ball, d = p.data, o = p.n++ * BALL;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = r;
    for (let k = 0; k < 4; k++) d[o + 4 + k] = q[k];
    for (let k = 0; k < 3; k++) d[o + 8 + k] = color[k];
    d[o + 11] = seen; d[o + 12] = white; d[o + 13] = hit; d[o + 14] = heavy; d[o + 15] = pattern;
  }

  fill(scene, metres) {
    const { ball, marks, mark, labels } = this, { me, now, aim, shape } = scene;
    ball.n = marks.n = 0;
    labels.begin(scene.names, scene.colors, scene.badges);
    for (const t of scene.things) {
      const size = Math.max(t.hx, t.hz);
      if (t.kind === LOOSE) this.loose(scene, t);
      else if (t.kind === MARK) { // a small ball in the colour of its look, and a clock below when it runs
        const c = LOOKS[t.state] || AMBER;
        this.putBall(t.x, t.y, t.z, size, LEVEL, c, 0, 1, 1, 0.12 + 0.12 * Math.sin(now * 0.012), 0);
        mark(t.x, t.y, t.z, size * 2.6, c, 0.6, 0, 4, 0);
        if (t.progress > 0) mark(t.x, scene.floor(t.x, t.z) + 0.011, t.z, size * 3, c, 1, 0.8, 2, 1 - t.progress);
      } else if (t.kind === LINE || t.kind === BOARDS || t.kind === DOME) continue;
      else if (t.kind === RING) mark(t.x, scene.floor(t.x, t.z) + 0.006, t.z, size, AMBER, 0.15, 0.6, 1, 0.8); // its shadow
      else if (t.hy <= 0.001) mark(t.x, 0.007, t.z, size, AMBER, 0.8 + 0.2 * Math.sin(now * 0.012), 0.5, 1, 0.86);
      else if (t.owner >= 0) mark(t.x, t.y + t.hy + 0.005, t.z, size * 0.92, WHITE, 0.9, 0.6, 1, 0.88);
    }
    if (scene.page && scene.page.marks) scene.page.marks(scene, mark);
    for (const b of scene.balls) {
      this.r = b.r;
      const { slot: i, x, y, z, r, state, floor } = b, color = COLORS[scene.colors[i]], high = y - r - floor;
      // Falling: it fades with the depth, since the table itself can't hide it.
      const seen = state === FALLING ? Math.min(1, Math.max(0, 1 + (y + 0.25) / 1.5)) : 1;
      const left = this.guard[i] = state === PROTECTED ? Math.max(this.guard[i], b.left) : 0, heavy = left ? b.left / left : 0;
      if (!seen) continue;
      this.putBall(x, y, z, r, b.q, color, scene.patterns[i], seen, i === me ? 1 : 0, this.hit[i] > now ? 0.6 : 0, left ? 1 : 0);
      labels.add(i, i, x, y, z, r, state === FALLING ? Math.min(1, Math.max(0, 1 + y)) : 1, i === me ? r * 3.4 : 0);
      if (inside(x, z, shape.x, shape.z, shape.corner) > -r && high > -r) {
        // The shadow stays below on the platform and shrinks a little: its distance tells the height.
        const low = 1 / (1 + 1.2 * Math.max(0, high)), wide = r * low;
        mark(x, floor + 0.006, z, wide * 1.25, color, 0.1, 0.9, 0, 0);
        if (i === me) mark(x, floor + 0.008, z, wide * 1.75, WHITE, 1, 0.6, 1, 0.8);
        else if (high > 0.04) mark(x, floor + 0.008, z, wide * 1.3, color, 1, 0.6, 1, 0.8);
        // Dropping from the sky: a ring closes in on the place where it will land.
        if (high > 0.5) mark(x, floor + 0.01, z, r * (1.2 + 0.9 * high), color, Math.min(1, (high - 0.5) * 3), 0, 1, 0.88);
        if (left) mark(x, floor + 0.01, z, r * 2.5, STEEL, 1, 0.9, 2, heavy);
        // Three dots towards the thumb: bright when the dash is ready.
        if (i === me && aim) for (let k = 0; k < 3; k++) { const far = r * (2.3 + k * 0.75), v = b.ready >= 1 ? 1 : 0.35; mark(x + aim[0] * far, floor + 0.009, z + aim[1] * far, r * (0.3 - 0.05 * k), PINK, v, v, 0, 0); }
      }
      if (i === me && state !== FALLING) mark(x, y + r * (2.6 + 0.25 * Math.sin(now * 0.006)), z, r * 0.62, WHITE, 1, 1, 6, 0);
      if (this.dashing[i] > now) this.trail.push({ x, y, z, t: now, r, color });
    }
    // The other players: a head with the skin of their ball where the phone is, a nose towards what they look at, a body below.
    const cm = 0.01 / metres;
    for (const p of scene.phones) {
      const { slot, x, y, z } = p, color = COLORS[scene.colors[slot]], pattern = scene.patterns[slot];
      if (Math.hypot(x - this.eye[0], y - this.eye[1], z - this.eye[2]) * metres < NEAR) continue;
      this.putBall(x, y, z, 1.5 * cm, LEVEL, color, pattern, 1, 0, 0, 0);
      this.putBall(x + p.ax * 1.5 * cm, y + p.ay * 1.5 * cm, z + p.az * 1.5 * cm, 0.5 * cm, LEVEL, WHITE, 0, 1, 1, 0.3, 0);
      this.putBall(x, y - 3.1 * cm, z, 2.1 * cm, LEVEL, color, pattern, 1, 0, 0, 0);
      labels.add(SLOTS + slot, slot, x, y, z, 1.5 * cm, 1, 0);
    }
    while (this.trail.length && now - this.trail[0].t >= TRAIL) this.trail.shift();
    while (this.flashes.length && now - this.flashes[0].t >= FLASH) this.flashes.shift();
    for (const p of this.trail) { const k = 1 - (now - p.t) / TRAIL; mark(p.x, p.y, p.z, p.r * (0.5 + 0.9 * k), p.color, 0.7 * k, 0, 4, 0); }
    for (const p of this.flashes) { const k = (now - p.t) / FLASH; mark(p.x, p.y, p.z, p.size * (0.5 + 0.7 * k), p.color, (p.dim || 1) * (1 - k), 0, p.ring ? 1 : 5, p.ring ? 0.85 : 0); }
  }

  // A ball that isn't a player's own: in the colour of whoever threw it.
  loose(scene, t) {
    const own = t.owner >= 0, r = t.hx, floor = scene.floor(t.x, t.z), high = t.y - r - floor;
    this.putBall(t.x, t.y, t.z, r, LEVEL, own ? COLORS[scene.colors[t.owner]] : WHITE, own ? scene.patterns[t.owner] : 0, 1, 0, 0, 0);
    if (high > -r) this.mark(t.x, floor + 0.006, t.z, r * 1.25 / (1 + 1.2 * Math.max(0, high)), WHITE, 0.05, 0.8, 0, 0);
  }

  drawBalls(cam, light = this.ground.light) {
    const { ball, gl } = this;
    ball.use(cam);
    gl.uniform3fv(ball.u.eye, this.eye); gl.uniform3fv(ball.u.to, light.to); gl.uniform3fv(ball.u.sun, light.sun); gl.uniform3fv(ball.u.sky, light.sky);
    ball.draw();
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
    for (let i = 0; i < SLOTS; i++) this.putBall(i * 2 + 1, 0, 0, 0.92, [0.3, -0.18, 0.1, 0.93], COLORS[color], i, 1, 0, 0, 0);
    ball.upload();
    this.eye.set([SLOTS, 0, 60]);
    gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthFunc(gl.LESS);
    this.drawBalls({ proj: new Float32Array([1 / SLOTS, 0, 0, 0, 0, 1, 0, 0, 0, 0, -0.5, 0, -1, 0, 0, 1]), view: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), strength: 1 }, PLAIN);
    const px = new Uint8ClampedArray(size * SLOTS * size * 4), up = new Uint8ClampedArray(px.length), row = size * SLOTS * 4;
    gl.readPixels(0, 0, size * SLOTS, size, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer));
    for (let y = 0; y < size; y++) up.set(px.subarray(y * row, (y + 1) * row), (size - 1 - y) * row);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    bufs.forEach(b => gl.deleteRenderbuffer(b));
    return new ImageData(up, size * SLOTS, size);
  }

  // view: table to camera, in metres. strength: 1 fully visible, less is see-through. metres: the game's unit. g: the view of
  // the game. me: own slot. aim: where a dash would go, [x, z] of length 1, or null. more: {things: 12 numbers each as from
  // gm_things, n: how many, walls: is the lobby's wall up, dark: 0 to 1, not used here}, and what only the page knows: {scores
  // in place of lives or null, phones or null, page: the minigame's module}.
  draw(proj, view, strength, metres, g, me, now, aim, more) {
    const { gl, ground, fence, marks, eye } = this, scene = this.table.fill(g, me, now, aim, more), { shape } = scene;
    Mesh.calls = Mesh.triangles = 0;
    // The game's unit and the platform's top become part of the view.
    const v = mul(view, new Float32Array([metres, 0, 0, 0, 0, metres, 0, 0, 0, 0, metres, 0, 0, HIGH * metres, 0, 1])), cam = { proj, view: v, strength };
    for (let i = 0; i < 3; i++) {
      eye[i] = -(v[i * 4] * v[12] + v[i * 4 + 1] * v[13] + v[i * 4 + 2] * v[14]) / (metres * metres);
      this.right[i] = view[i * 4]; this.up[i] = view[i * 4 + 1];
    }
    this.fill(scene, metres);
    // The wall sinks when the round starts, and rises again for the lobby.
    const step = Math.min(1, Math.max(0, scene.now - this.drawn) / SINK || 0);
    this.drawn = scene.now;
    this.high = Math.min(1, Math.max(0, this.high + (scene.walls ? step : -step)));
    this.ball.upload(); marks.upload();
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (strength < 1) { // depth first, so that hidden parts don't shine through
      gl.colorMask(false, false, false, false);
      ground.draw(cam, scene); this.drawBalls(cam);
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.LEQUAL);
    }
    ground.draw(cam, scene); this.drawBalls(cam);
    gl.depthFunc(gl.LESS);
    gl.depthMask(false);
    marks.use(cam);
    gl.uniform3f(marks.u.shape, shape.x, shape.z, shape.corner); gl.uniform3fv(marks.u.right, this.right); gl.uniform3fv(marks.u.up, this.up);
    marks.draw();
    if (this.high > 0) { fence.use(cam); gl.uniform3f(fence.u.shape, shape.x, shape.z, shape.corner); gl.uniform1f(fence.u.high, this.high * WALL); fence.draw(); }
    if (this.labels.draw(proj, v, metres, strength, window.innerWidth, window.innerHeight)) Mesh.calls++;
    gl.depthMask(true);
    gl.bindVertexArray(null);
    this.calls = Mesh.calls; this.triangles = Mesh.triangles;
  }
}
const PLAIN = { to: [0.36, 0.9, 0.27], sun: [0.5, 0.5, 0.5], sky: [0.5, 0.5, 0.5] };
