// Today's look of what the balls roll on: the platform and the things on it, plain neon.
import { Mesh } from './gpu.js';
import { COLORS } from './skins.js';
import { HILL, LOOSE, RING, MARK, LINE, BOARDS, DOME } from './game.js';

export const HIGH = 0.1; // of the platform above the table

// The outline of a rounded rectangle, ready for any size: for each point its direction from the middle of its corner,
// which corner, and how far around it is. The straight sides come by themselves between two corners.
const ROUND = 16; // pieces of a corner
export const outline = () => {
  const list = [];
  for (let n = 0; n < 4; n++) for (let j = 0; j <= ROUND; j++) {
    const a = (n + j / ROUND) * Math.PI / 2;
    list.push([Math.cos(a), Math.sin(a), n === 0 || n === 3 ? 1 : -1, n < 2 ? 1 : -1, n, j / ROUND]);
  }
  list.push([1, 0, 1, 1, 4, 0]);
  return list;
};
// shape: half sides and corner. edge(): a point of the outline, `by` further in. depth(): how far inside a place is.
export const SHAPE_GLSL = `uniform vec3 shape;
  vec2 edge(vec4 o, float by) { return o.zw * (shape.xy - shape.z) + o.xy * max(shape.z - by, 0.); }
  float depth(vec2 p) { vec2 d = abs(p) - shape.xy + shape.z; return shape.z - length(max(d, 0.)) - min(max(d.x, d.y), 0.); }`;

// what: share of the way from the middle to the edge, height (0 top, -1 bottom), kind (0 top, 1 rim, 2 side). bulge: height of the
// dome in the middle, above `at`. frame: 1 for only the rim and the sides.
const VS = `layout(location=0) in vec4 out_; layout(location=1) in vec3 what; uniform mat4 proj, view; uniform vec3 at; uniform float high, bulge; ${SHAPE_GLSL}
  out vec3 p; flat out float k;
  void main() {
    k = what.z;
    vec2 e = k > .5 && k < 1.5 ? edge(out_, .025 * (1. - what.x)) : edge(out_, 0.) * what.x;
    p = vec3(e.x, what.y, e.y);
    float near = 1. - depth(e) / shape.x;
    gl_Position = proj * view * vec4(at + vec3(e.x, what.y * high + bulge * max(0., 1. - near * near) * (1. + what.y) + (k > .5 && what.y > -.5 ? .002 : 0.), e.y), 1.);
  }`;
const FS = `in vec3 p; flat in float k; uniform float strength, cells, frame; uniform vec3 rim, base, lines; ${SHAPE_GLSL} out vec4 o;
  float line(float x, float w) { float d = abs(fract(x - .5) - .5); return 1. - smoothstep(w, w + fwidth(x) * 1.5, d); }
  void main() {
    if (k < .5 && frame > .5) discard;
    vec3 c = rim;
    if (k < .5) c = mix(base, lines, max(line(p.x * cells, .02), line(p.z * cells, .02))) + rim * .35 * (1. - smoothstep(0., .28 * shape.x, depth(p.xz)));
    else if (k > 1.5) c = rim * mix(.12, .5, 1. + p.y);
    o = vec4(min(c, 1.), 1.) * strength;
  }`;

const RINGS = 5; // of the top, for a dome
const block = () => {
  const v = [], o = outline(), put = (p, ...w) => v.push(p[0], p[1], p[2], p[3], ...w);
  for (let i = 0; i + 1 < o.length; i++) {
    const a = o[i], b = o[i + 1];
    for (let j = 0; j < RINGS; j++) for (const [q, r] of [[a, j], [a, j + 1], [b, j + 1], [a, j], [b, j + 1], [b, j]]) put(q, r / RINGS, 0, 0);
    for (const [q, r] of [[a, 0], [a, 1], [b, 1], [a, 0], [b, 1], [b, 0]]) put(q, r, 0, 1);
    for (const [q, y] of [[a, 0], [a, -1], [b, -1], [a, 0], [b, -1], [b, 0]]) put(q, 1, y, 2);
  }
  return new Float32Array(v);
};

const AMBER = [1, 0.75, 0.2], WHITE = [1, 1, 1], RED = [1, 0.2, 0.15];
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
// The colour of a thing by its kind and state. A kind without a line here has its owner's colour, or amber.
const CONTESTED = 2, NOT_HERE = [LOOSE, MARK, DOME]; // drawn by arena.js, and the dome with the platform
const PAINT = {
  [HILL]: (t, own, now) => (t.state === CONTESTED ? mix(RED, WHITE, 0.5 + 0.5 * Math.sin(now * 0.02)) : own || AMBER),
};

export class Ground {
  constructor(gl) {
    this.block = new Mesh(gl, VS, FS, ['shape', 'at', 'high', 'bulge', 'frame', 'cells', 'rim', 'base', 'lines'], block(), [4, 3]);
    // How the balls are lit: the direction to the light, its colour, and the light from everywhere.
    this.light = { to: [0.36, 0.9, 0.27], sun: [0.5, 0.5, 0.5], sky: [0.5, 0.5, 0.5] };
  }

  one(cam, at, shape, high, cells, rim, base, lines, { bulge = 0, frame = false } = {}) {
    const { gl, u } = this.block;
    this.block.use(cam);
    gl.uniform3f(u.shape, ...shape); gl.uniform3f(u.at, ...at); gl.uniform1f(u.high, high); gl.uniform1f(u.cells, cells); gl.uniform1f(u.bulge, bulge); gl.uniform1f(u.frame, frame ? 1 : 0);
    gl.uniform3f(u.rim, ...rim); gl.uniform3f(u.base, ...base); gl.uniform3f(u.lines, ...lines);
    this.block.draw();
  }

  // Everything solid but the balls. Called twice for a see-through picture, first for the depth alone.
  draw(cam, scene) {
    const { shape: s, now } = scene, dome = scene.things.find(t => t.kind === DOME), pulse = scene.shrinks ? 0.5 + 0.5 * Math.sin(now * 0.012) : 0;
    this.one(cam, [0, 0, 0], [s.x, s.z, s.corner], HIGH, 5, [0.1 + 0.9 * pulse, 0.95 - 0.65 * pulse, 1 - 0.55 * pulse], [0.07, 0.085, 0.22], [0.16, 0.32, 0.72], { bulge: dome ? 2 * dome.hy : 0 });
    for (const t of scene.things) {
      if (t.kind === LINE) { this.one(cam, [0, 0, 0], [t.hx, t.hz, t.corner], 0.012, 5, AMBER, AMBER, AMBER, { frame: true }); continue; }
      if (!(t.hy > 0.001) || NOT_HERE.includes(t.kind)) continue; // flat ones are marks: arena.js
      const own = t.owner >= 0 ? COLORS[scene.colors[t.owner]] : null, c = (PAINT[t.kind] || ((_, o) => o || AMBER))(t, own, now);
      this.one(cam, [t.x, t.y + t.hy, t.z], [t.hx, t.hz, Math.min(t.corner, t.hx, t.hz)], 2 * t.hy, 5, c, c.map(v => v * 0.3), c.map(v => v * 0.55), { frame: t.kind === BOARDS || t.kind === RING });
    }
  }
}
