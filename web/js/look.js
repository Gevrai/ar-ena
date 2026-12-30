// The drawing of the game, in one of the themes: the arena, what stands on it, the balls with their skins, shadows, marks
// and names. It draws into the framebuffer and viewport that are bound, over whatever is there. look/README.md describes the
// calls. Models and surfaces come from Blood (look-build.js). Lengths are in the game's unit, of which most arenas are 2 wide; y = 0
// is the platform's top.
import { mul } from './mat.js';
import { HEAD, EACH, SLOTS, THINGS, LOBBY, OUT, FALLING, WAITING, PROTECTED, DASH, HIT, FALL, BACK, LAND, OVER, roof } from './game.js';
import { COLORS } from './skins.js';
import { Labels } from './labels.js';
import { Table } from './table.js';
import { Slate } from './slate.js';
import { Sheet, PIECE } from './gpu.js';
import { Builder, CORNER, EFFECT } from './look-build.js';
import * as glsl from './look-shaders.js';

// Kinds of things and looks of a mark, as the core numbers them ("Things, settled" in docs/plan.md).
export const KINDS = { hill: 1, loose: 2, ring: 3, mark: 4, line: 5, boards: 6, dome: 7, wall: 8, goal: 9, paddle: 10, piece: 11, post: 12, pocket: 13, cue: 14 };
export const LOOKS = { plain: 0, bomb: 1, crown: 2, it: 3, zombie: 4 };
// The paint of a loose ball, its value 9: 0 for none, else 1 + colour + 32 * kind of marble, + 512 for white with a band in that colour. Colours as COLORS, then white and
// black, then eleven that can be told apart on green cloth, by their lightness too: yellow, blue, red, purple, orange, green, brown, light blue, pink,
// and snooker's green and brown.
const PAINTS = [...COLORS, [0.98, 0.97, 0.93], [0.05, 0.05, 0.06],
  [1, 0.8, 0.08], [0.08, 0.25, 0.85], [0.85, 0.08, 0.08], [0.42, 0.13, 0.62], [1, 0.45, 0.05], [0.02, 0.36, 0.16], [0.4, 0.14, 0.08], [0.3, 0.75, 0.95], [1, 0.5, 0.68], [0, 0.66, 0.22], [0.42, 0.21, 0.07]];
export const THING = 12; // numbers of one, as gm_things gives them; the last one of a goal, wall, paddle, pocket or cue is its turn about the upright axis
const USUAL = 'neon'; // the theme for a minigame that names none, or one that isn't there
// Meshes that have a number of their own in look/themes/plain.blood.
const MARKS = 64, PLACE = 80, CHALK = 81, RIDGE = 82, SLATE = 83, ROUND = 84, LONG = 85, CRATE = 86, RAIL = 87, LAST_LOOK = 4;
const BARE = 36, SCORE = 37; // numbers of a theme: no arena, the slate with the score
const EXPECTED = [KINDS.hill, PLACE, KINDS.line, MARKS, MARKS + 1, MARKS + 2, MARKS + 3, MARKS + 4, KINDS.pocket, KINDS.cue, RAIL];
const EYES = 8, NEXT = 3, CONTESTED = 2, HELD = 1;

const SINK = 700, TRAIL = 350, FLASH = 320; // ms
const NEAR = 0.2;  // metres; a figure closer than this to the own phone would only be in the way
const WARN = 0.8;  // from the throwing line; from there on its wall shows
const LEVEL = [0, 0, 0, 1], PLAIN = 3, DULL = 13; // kinds of marble for balls without an owner: a corkscrew, and steel for a bomb
const BALL = 16, MARK = 12, MOST = 320, MOST_THINGS = 48, MOST_BALLS = 96, HOLES = 8;
const WHITE = [1, 1, 1], STEEL = [0.85, 0.92, 1], PINK = [1, 0.35, 0.8], INK = [0.03, 0.04, 0.09], NO_HOT = [0, 0, 0, 0], GOLD = [1, 0.78, 0.2], IVORY = [1, 0.98, 0.93], COAL = [0.13, 0.13, 0.16], GREEN = [0.55, 1, 0.35], AMBER = [1, 0.75, 0.2];
const SHADOWS = [0, 512, 1024], PICTURES = [256, 512, 512], BUMPS = [128, 256, 256], SLANT = [1, 2, 4]; // by level
// The painted pictures (Sheet): how wide, by level. They are painted again when an edge has moved by STEP, in the game's unit.
const FLOORS = [512, 1024, 1024], TABLES = [256, 384, 512], LONGEST = 2048, STEP = 0.012, REACH = [0.7, 0.9, 0.9];
const AT_ONCE = 16, BESIDE = 2; // pieces of them in each frame while there is nothing else to see, and beside a game
const STAYS = [KINDS.boards, RAIL, KINDS.dome, RIDGE, KINDS.wall, KINDS.goal, KINDS.pocket]; // their shadows on the table are painted

// Levels by the measured time between pictures, in ms. Pictures of the camera often come only 30 times a second, and
// drawing less doesn't change that: so slower than this is slow, and a change that didn't help isn't tried again.
const SLOW = 38, SAMPLE = 45, WINDOW = 700;
const AGAIN = 5 * 60000, DAY = 86400000; // a level that was too slow is tried again after so long, and on another day
const KEPT = 'ar-ena.detail';            // what this phone manages, for the next time
const kept = () => { try { return JSON.parse(localStorage.getItem(KEPT)) || {}; } catch (e) { return {}; } };
const keep = v => { try { localStorage.setItem(KEPT, JSON.stringify(v)); } catch (e) { /* private mode */ } };

// Compiles without holding up the page where the browser can: ask `ready` once a frame.
class Program {
  constructor(gl, vs, fs, defines) {
    this.gl = gl; this.u = null;
    const head = `#version 300 es\nprecision highp float; precision highp int;\n${defines}\n`;
    this.shaders = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => { const s = gl.createShader(type); gl.shaderSource(s, head + src); gl.compileShader(s); return s; });
    this.p = gl.createProgram();
    this.shaders.forEach(s => gl.attachShader(this.p, s));
    gl.linkProgram(this.p);
  }
  ready(parallel) {
    const { gl, p } = this;
    if (this.u) return true;
    if (parallel && !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Look: ' + (this.shaders.map(s => gl.getShaderInfoLog(s)).join(' ').trim() || gl.getProgramInfoLog(p)));
    this.shaders.forEach(s => gl.deleteShader(s));
    this.u = [];
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); this.u.push([a.name, a.type, gl.getUniformLocation(p, a.name)]); }
    return true;
  }
  drop() { this.gl.deleteProgram(this.p); }
}

const ortho = (sx, sy, near, far) => new Float32Array([1 / sx, 0, 0, 0, 0, 1 / sy, 0, 0, 0, 0, 2 / (near - far), 0, 0, 0, (far + near) / (near - far), 1]);
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lookFrom = (dir, far) => { const z = dir, x = unit(cross([0, 0, 1], z)), y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, -far, 1]); };
const sphere = (S, T) => {
  const v = [], index = [];
  for (let j = 0; j <= T; j++) for (let i = 0; i < S; i++) {
    const a = i / S * 2 * Math.PI, f = j / T * Math.PI, p = j * S + i, q = j * S + (i + 1) % S;
    v.push(Math.sin(f) * Math.cos(a), Math.cos(f), Math.sin(f) * Math.sin(a));
    if (j && j < T) index.push(p, q, p + S);
    if (j < T - 1) index.push(q, q + S, p + S);
  }
  return { corners: new Float32Array(v), index: new Uint16Array(index) };
};
// From -1 to 1 in n by n pieces, so that marks can lie on a curved floor.
const square = n => ({ corners: new Float32Array(Array.from({ length: n * n }, (_, i) => [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1].map((v, k) => ((k % 2 ? i / n | 0 : i % n) + v) / n * 2 - 1)).flat()) });
const beyond = (x, z, hx, hz, c) => { const a = Math.abs(x) - hx + c, b = Math.abs(z) - hz + c; return (a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b)) - c; };

const FLOOR = 8, STAIN = 30; // materials: the floor's, a theme's first own one; what is painted onto the table
const PROGRAMS = { // corners, dots, whether a theme's, more
  scene: [glsl.SCENE_VS, glsl.sceneFs, true], cut: [glsl.SCENE_VS, glsl.sceneFs, true, '\n#define CUT'], floor: [glsl.PAINTED_VS, glsl.floorFs, true], paint: [glsl.COVER_VS, glsl.paintFs, true], tablePaint: [glsl.COVER_VS, glsl.tablePaintFs, true], stain: [glsl.STAIN_VS, glsl.stainFs, true],
  table: [glsl.PAINTED_VS, glsl.TABLE_FS], live: [glsl.PAINTED_VS, glsl.LIVE_FS], ball: [glsl.BALL_VS, glsl.BALL_FS], blade: [glsl.BALL_VS, glsl.BALL_FS, false, '\n#define BLADES'], mirror: [glsl.BALL_VS, glsl.BALL_FS, false, '\n#define MIRROR'], mirrorBlade: [glsl.BALL_VS, glsl.BALL_FS, false, '\n#define MIRROR\n#define BLADES'], mark: [glsl.MARK_VS, glsl.MARK_FS],
  sink: [glsl.BALL_VS, glsl.BALL_FS, false, '\n#define SINK'], sinkBlade: [glsl.BALL_VS, glsl.BALL_FS, false, '\n#define SINK\n#define BLADES'],
  wall: [glsl.WALL_VS, glsl.WALL_FS], shade: [glsl.SHADOW_VS, glsl.SHADOW_FS], shadeBall: [glsl.SHADOW_BALL_VS, glsl.SHADOW_FS] };

export class Look {
  // level: 0 to 2 to begin with, or what this phone managed the last time; fixed: it stays. room: metres of free table around the arena that decoration may use.
  constructor(gl, { theme = 'neon', level, fixed = false, room = 0.04 } = {}) {
    const old = level === undefined ? kept() : {};
    this.gl = gl; this.level = level ?? ([1, 2].includes(old.level) ? old.level : 0); if (Date.now() - old.day < DAY) this.top = old.top; this.fixed = fixed; this.room = room; this.wanted = [theme];
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.builder = new Builder();
    this.values = { 'kinds[0]': new Float32Array(256), 'holes[0]': new Float32Array(4 * HOLES), 'jaws[0]': new Float32Array(4 * HOLES), nose: 0, rail: 0, baulk: 0, dots: 1, time: 0, dark: 0, dome: 0, ridge: 0, arena: [1, 1, 1], eye: [0, 1, 0], cm: 0.08, pv: new Float32Array(16) };
    this.nothing = gl.createVertexArray();
    [this.balls, this.bladed] = [0, 0].map(() => this.instanced(sphere(24, 14), 3, [4, 4, 4, 4], MOST_BALLS)); // marbles with a picture inside, and those with blades
    [this.sunk, this.sunkBladed] = [0, 0].map(() => this.instanced(sphere(24, 14), 3, [4, 4, 4, 4], 16)); this.holes = []; // the same, on their way into a pocket
    this.marks = this.instanced(square(4), 2, [4, 4, 4], MOST);
    this.labels = new Labels(gl);
    this.table = new Table();
    this.table.floor = (x, z) => this.ground(x, z, 9);
    ({ names: this.names, colors: this.colors, patterns: this.patterns } = this.table);
    this.wall = this.strip(); this.slate = new Slate(gl);
    this.mark = this.mark.bind(this);
    this.clearance = Infinity; // how far this phone is outside the throwing line; below 0 it is too close
    this.painted = false; this.onmarbles = () => {}; // all kinds of marble are painted
    this.onshow = () => {};    // a theme is seen now: gets its number, key and colours
    this.programs = {}; this.pictureOf = {}; this.shadowOf = {}; this.models = {};
    this.white = this.texture(1, 1, new Uint8Array([128, 128, 128, 128]), true);
    this.standing = []; this.loose = []; this.carried = new Float32Array(SLOTS); // height of what a ball carries, from its middle
    this.rolling = new Map(); this.phones = [];
    this.high = 0; this.radius = 1; this.dark = null; this.shape = { wide: 1, long: 1, corner: 1, room: 0.2 };
    this.times = []; this.tried = {}; this.error = null; this.calls = this.triangles = 0;
    this.now = null;    // what is drawn: { theme, level, detail (of the meshes and pictures: as high as the level or higher), arena, things, tile, floor, table }
    this.next = null;   // what is being made
    this.lost = false;
    this.list = null;
    this.ask('themes').then(list => { this.list = list; });
    this.marbles().catch(() => {}); // work() tells what is wrong
    this.insides = this.layers();
    this.program('ball'); this.program('blade');
    this.program('mark');
    this.clear();
  }

  // The themes: [{ number, key, name }], once they are loaded.
  themes() { return this.ask('themes'); }
  ask(...job) { const p = this.builder.ask(...job); p.catch(e => { this.error = this.error || e; }); return p; }

  // Which theme to draw, by its key; the first of several that there is. It is built beside the running game and shown when
  // everything is there.
  theme(...keys) { this.wanted = keys; }
  get ready() { return !!this.now; }
  // The platform's top above the table, in the game's unit. Each theme has its own.
  get tall() { return this.now ? this.now.theme.about.numbers[0] : 0.1; }

  // The marbles: names and numbers at once, the insides one after the other, so that the theme is not held up by them. Until
  // then a ball is plain glass in its colour. The promise gives the names.
  marbles() { return this.kinds = this.kinds || this.ask('marbles').then(({ names, numbers }) => { this.values['kinds[0]'] = numbers; this.fillLayers(names.length); return names; }); }

  // How the ball of a slot looks, and the name over it ('' for none).
  look(slot, name, color, pattern) { this.names[slot] = name; this.colors[slot] = color; this.patterns[slot] = pattern; }

  clear() { this.rolling.clear(); this.trail = []; this.flashes = []; this.left = []; this.guard = new Array(SLOTS).fill(0); this.dashing = new Array(SLOTS).fill(0); this.hit = new Array(SLOTS).fill(0); }

  // An event of the game, for what it leaves behind on the screen.
  event(e, now) {
    const color = COLORS[this.colors[e.slot]] || WHITE;
    if (e.kind === DASH) this.dashing[e.slot] = now + 260;
    if (e.kind === HIT) { this.hit[e.slot] = this.hit[e.other] = now + 140; this.flashes.push({ x: e.x, y: e.y, z: e.z, t: now, size: 0.18 + 0.4 * e.strength, color: WHITE, kind: 5 }); }
    if (e.kind === FALL) this.flashes.push(this.bare ? { x: e.x, y: 0.05, z: e.z, t: now, size: 0.3, color: WHITE, dim: 0.5, kind: 7 } : { x: e.x, y: 0, z: e.z, t: now, size: 0.5, color, kind: 5 });
    if (e.kind === LAND) this.flashes.push({ x: e.x, y: this.ground(e.x, e.z, e.y) + 0.01, z: e.z, t: now, size: 0.2 + 0.25 * e.strength, color, dim: 0.5 + 0.5 * e.strength, kind: 1 });
    if (e.kind === BACK) this.flashes.push({ x: e.x, y: 0.01, z: e.z, t: now, size: 0.4, color, kind: 1 });
  }

  // Something that stays for so many ms: draw(k, mark, scene) puts its marks into every picture, k going from 0 to 1.
  leave(now, ms, draw) { this.left.push({ now, ms, draw }); }

  // ---- What the graphics chip holds

  instanced({ corners, index }, size, each, most) {
    const gl = this.gl, o = { vao: gl.createVertexArray(), index: !!index, count: index ? index.length : corners.length / size, n: 0, stride: each.reduce((a, b) => a + b, 0) };
    gl.bindVertexArray(o.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    if (index) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0);
    o.data = new Float32Array(o.stride * most); o.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, o.buf); gl.bufferData(gl.ARRAY_BUFFER, o.data.byteLength, gl.DYNAMIC_DRAW);
    each.reduce((at, n, i) => { gl.enableVertexAttribArray(i + 1); gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, o.stride * 4, at); gl.vertexAttribDivisor(i + 1, 1); return at + n * 4; }, 0);
    gl.bindVertexArray(null);
    return o;
  }

  // The wall over the throwing line: a rounded rectangle of any size. For each point its direction from the middle of its
  // corner, which corner, how far around it is, and whether it is the upper one.
  strip() {
    const gl = this.gl, v = [], ROUND = 12, at = (n, j) => { const a = (n + j / ROUND) * Math.PI / 2; return [Math.cos(a), Math.sin(a), n % 4 === 0 || n % 4 === 3 ? 1 : -1, n % 4 < 2 ? 1 : -1, n, j / ROUND]; };
    for (let n = 0; n < 4; n++) for (let j = 0; j <= ROUND; j++) for (const y of [0, 1]) v.push(...at(n, j), y);
    for (const y of [0, 1]) v.push(...at(4, 0), y);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    [[4, 0], [3, 16]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 28, o); });
    gl.bindVertexArray(null);
    return { vao, n: v.length / 7 };
  }

  upload(o) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, o.buf);
    gl.bufferData(gl.ARRAY_BUFFER, o.data.byteLength, gl.DYNAMIC_DRAW); // a new store: the chip may still read the old one
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, o.data, 0, o.n * o.stride);
  }

  // A mesh as Blood gives it.
  mesh(m) {
    const gl = this.gl, vao = gl.createVertexArray(), corners = gl.createBuffer(), indices = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners); gl.bufferData(gl.ARRAY_BUFFER, m.corners, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.indices, gl.STATIC_DRAW);
    for (let i = 0; i < 5; i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 4, gl.SHORT, true, CORNER, 0); gl.vertexAttribPointer(1, 4, gl.SHORT, true, CORNER, 8);
    gl.vertexAttribPointer(2, 3, gl.BYTE, true, CORNER, 16); gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_BYTE, CORNER, 19); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, CORNER, 20);
    gl.bindVertexArray(null);
    return { vao, corners, indices, table: (m.table.find(([k]) => k !== STAIN) || [0, 0, 0]).slice(1), stains: (m.table.find(([k]) => k === STAIN) || [0, 0, 0]).slice(1), whole: [m.parts[0], m.parts[1]], solid: m.solid, real: m.solid.filter(([k]) => k !== FLOOR), clear: m.clear, effects: m.effects };
  }
  dropMesh(m) { const gl = this.gl; gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.corners); gl.deleteBuffer(m.indices); }

  // level: what makes a picture sharp at a slant costs much.
  texture(w, h, data, repeat, level = 0) {
    const gl = this.gl, t = gl.createTexture(), wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap], [gl.TEXTURE_MIN_FILTER, !level ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    if (this.aniso && level) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, SLANT[level]);
    return t;
  }

  // A calculated picture, or nothing while it is being made.
  picture(theme, level) {
    const key = theme + ':' + level, size = (theme ? PICTURES : BUMPS)[level];
    if (!(key in this.pictureOf)) {
      this.pictureOf[key] = null;
      this.ask('picture', theme, size).then(px => { if (!this.lost) this.pictureOf[key] = this.texture(size, size, px, true, level); });
    }
    return this.pictureOf[key];
  }

  shadow(size) {
    if (this.shadowOf[size]) return this.shadowOf[size];
    const gl = this.gl, t = gl.createTexture(), f = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    return (this.shadowOf[size] = { t, f });
  }

  // One layer for each kind of marble.
  layers() {
    const gl = this.gl, t = gl.createTexture(), kind = gl.TEXTURE_2D_ARRAY;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(kind, t);
    gl.texStorage3D(kind, 1 + Math.log2(glsl.MARBLE), gl.RGBA8, glsl.MARBLE, glsl.MARBLE, SLOTS);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(kind, k, v);
    const plain = new Uint32Array(glsl.MARBLE ** 2 * SLOTS).fill(0xff800000);
    gl.texSubImage3D(kind, 0, 0, 0, 0, glsl.MARBLE, glsl.MARBLE, SLOTS, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(plain.buffer)); gl.generateMipmap(kind);
    return t;
  }
  // Those that are worn come first.
  async fillLayers(n) {
    const gl = this.gl, open = new Set(Array.from({ length: n }, (_, i) => i)), kind = gl.TEXTURE_2D_ARRAY;
    while (open.size) {
      const k = [...this.patterns, PLAIN].find(i => open.has(i)) ?? [...open][0], px = await this.ask('marble', k, glsl.MARBLE);
      open.delete(k);
      if (this.lost || gl.isContextLost()) return;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(kind, this.insides);
      gl.texSubImage3D(kind, 0, 0, 0, k, glsl.MARBLE, glsl.MARBLE, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.generateMipmap(kind);
    }
    this.painted = true; this.onmarbles();
  }

  // Programs: some belong to a theme, the others to all.
  program(what, level = 0, theme, material) {
    const [vs, fs, own, more] = PROGRAMS[what], common = !own || ((what === 'scene' || what === 'cut') && glsl.COMMON(material)), key = [what, level, material, common ? '' : theme.number].join(':');
    return this.programs[key] = this.programs[key] || new Program(this.gl, vs, own ? fs(theme.about.shader, material) : fs, `#define LEVEL ${level}${more || ''}`);
  }
  // For one material of a mesh.
  made(o, material, level = o.level) { return this.program(material === FLOOR ? 'floor' : 'scene', level, o.theme, material); }
  // For all materials of some meshes.
  madeFor(o, meshes, level) { return meshes.flatMap(m => (m ? [...m.solid, ...m.clear] : [])).map(([material]) => this.made(o, material, level)); }
  // True when all are there: all are begun at once; without the browser's help they are looked at one in each frame.
  allReady(list) {
    for (const p of list.filter(p => !p.u)) if (!p.ready(this.parallel) || !this.parallel) return false;
    return true;
  }
  // The programs for a mesh that has gaps where the pockets are.
  gaps(o, m, level = o.level) { return m ? [...m.solid, ...m.clear].filter(([k]) => k !== FLOOR).map(([k]) => ['cut', level, o.theme, k]) : []; }
  // All of a level.
  programsOf(o, level) {
    const need = [['paint', level, o.theme], ['tablePaint', level, o.theme], ['stain', level, o.theme], ['table'], ['ball', level], ['blade', level]];
    if (level) need.push(['shade'], ['shadeBall']);
    if (level && o.theme.about.numbers[BARE]) need.push(['live', level]);
    if (level === 2 && o.theme.about.numbers[1] > 0) need.push(['mirror', 2], ['mirrorBlade', 2]);
    if (this.holes.length) { need.push(['sink', level], ['sinkBlade', level]); need.push(...this.gaps(o, o.things[RAIL], level), ...this.gaps(o, o.arena, level)); }
    return this.allReady([...need.map(a => this.program(...a)), ...this.madeFor(o, [o.arena, ...Object.values(o.things)], level)]);
  }

  // ---- Getting a theme ready, a little in each frame

  work() {
    if (this.error) { const e = this.error; this.error = null; throw e; }
    if (!this.list) return;
    const found = [...this.wanted, USUAL].map(key => this.list.find(t => t.key === key)).find(t => t) || this.list[0], { shape } = this;
    const right = o => o && o.theme.number === found.number, same = o => right(o) && (o.level === this.level || (!this.fixed && o.detail >= this.level));
    if (!same(this.now) && !same(this.next)) {
      if (this.next) this.release(this.next);
      const { level } = this, n = this.next = { theme: { number: found.number, key: found.key, about: null }, level, detail: level, things: {}, floor: new Sheet(this.gl, true, SLANT[level]), table: new Sheet(this.gl), tried: false };
      this.ask('about', found.number).then(a => { n.theme.about = a; });
    } else if (same(this.now) && this.next) { this.release(this.next); this.next = null; }
    // Less detail with what is there already, or more of it again: only the shaders change.
    for (const o of [this.now, this.next]) if (same(o) && o.level !== this.level && o.theme.about && this.programsOf(o, this.level)) o.level = this.level;
    for (const o of [this.now, this.next]) if (o) this.build(o, shape);
    const n = this.next;
    if (!n) { this.expect(); return; }
    if (!n.arena || !n.theme.about) return;
    n.tile = this.picture(found.number, n.detail);
    const programs = this.programsOf(n, n.level), things = [KINDS.boards, ...(n.theme.about.numbers[SCORE] ? [SLATE] : []), ...this.standing.map(t => t.form || t.kind)].filter(kind => !this.thing(n, kind));
    n.whole = programs && !!this.picture(0, n.detail) && !!n.tile && !things.length; // now draw() paints its pictures and tries everything once
    if (!n.whole || !n.floor.seen || !n.table.seen || (this.now && !n.tried)) return; // the first theme is awaited: nothing to try beside it
    if (this.now) this.release(this.now);
    this.now = n; this.next = null; this.times.length = 0;
    if (this.told !== found.number) { this.told = found.number; const k = n.theme.about.numbers, color = i => Array.from(k.slice(i, i + 3)); this.onshow({ number: found.number, key: found.key, main: color(27), trim: color(30), glow: color(33) }); }
  }

  // What a round may bring is made before, one kind in each frame, so that nothing holds it up or comes late.
  expect() {
    const { now } = this, kind = now && EXPECTED.find(k => !(k in now.things));
    if (kind) this.thing(now, kind); else if (now && now.level > 0 && !this.fixed) this.programsOf(now, now.level - 1); // to be quick when it gets too slow
  }

  // The arena's mesh for the shape of now. One at a time; the old one is drawn meanwhile, and its edge is right already.
  // Another shape may bring other materials: the mesh that is seen is replaced only when their programs are there, and
  // until then the new one is kept aside (asked stays set). A theme that isn't seen yet is watched by programsOf.
  build(o, s) {
    if (o.aside && this.allReady(this.madeFor(o, [o.aside], o.level))) { this.take(o, o.aside, o.asked); o.aside = null; }
    const same = m => m && m.wide === s.wide && m.long === s.long && m.corner === s.corner && m.room === s.room;
    if (o.asked || same(o.made)) return;
    const want = o.asked = { ...s };
    this.ask('arena', o.theme.number, s.wide, s.long, s.corner, o.detail, s.room).then(m => {
      if (!m || o.gone || this.lost) { o.asked = null; o.made = want; return; }
      const mesh = this.mesh(m);
      if (o === this.now && o.arena) o.aside = mesh; else this.take(o, mesh, want);
    }, () => { o.asked = null; o.made = want; });
  }
  take(o, mesh, shape) {
    if (o.arena) this.dropMesh(o.arena);
    o.arena = mesh; o.made = shape; o.asked = null;
    o.steps = null; // what rehearse has still to draw was of the old mesh
  }

  thing(o, kind) {
    if (!(kind in o.things)) { o.things[kind] = null; this.ask('thing', o.theme.number, kind, o.detail).then(m => { if (m && !o.gone && !this.lost) o.things[kind] = this.mesh(m); }); }
    return o.things[kind];
  }

  release(o) {
    o.gone = true;
    if (o.arena) this.dropMesh(o.arena);
    if (o.aside) this.dropMesh(o.aside);
    Object.values(o.things).forEach(m => m && this.dropMesh(m));
    o.floor.drop(); o.table.drop();
    const { gl } = this, stay = this.now === o ? this.next : this.now;
    if (stay && stay.theme.number === o.theme.number) return;
    // Its shaders and picture go too: another theme may never come back to it.
    for (const k in this.programs) if (k.endsWith(':' + o.theme.number)) { this.programs[k].drop(); delete this.programs[k]; }
    for (const k in this.pictureOf) if (k.startsWith(o.theme.number + ':') && this.pictureOf[k]) { gl.deleteTexture(this.pictureOf[k]); delete this.pictureOf[k]; }
  }

  // One level down when pictures come too slowly, within a second; one up in the lobby when there is clearly time.
  measure(now, calm) {
    const dt = now - this.last;
    this.last = now;
    if (this.fixed || !(dt > 0 && dt < 1000)) return;
    this.times.push(dt);
    const all = this.times.reduce((a, b) => a + b);
    if (this.times.length < 6 || (this.times.length < SAMPLE && all < WINDOW)) return;
    const sorted = this.times.sort((a, b) => a - b), mid = sorted[sorted.length >> 1], steady = sorted[Math.floor(sorted.length * 0.8)] < mid * 1.4, { level, tried } = this;
    this.times = [];
    if (this.top !== undefined && now > this.again) { this.top = undefined; this.stuck = false; }
    const limit = top => { this.top = top; this.wait = 2 * (this.wait || AGAIN / 2); this.again = now + this.wait; };
    if (this.next) { // painting takes some time, too
      if (mid > 1.5 * SLOW && level > 0 && !this.stuck) { limit(level - 1); this.level--; this.from = undefined; }
      return;
    }
    tried[level] = mid;
    if (this.from !== undefined) {
      const before = tried[this.from], from = this.from;
      this.from = undefined;
      if (from < level && mid > before * 1.15) { limit(from); this.level = from; return; } // going up made it slower
      if (from > level && mid > before * 0.9 && before < 2 * SLOW) { this.stuck = true; this.top = from; } // going down didn't help: something else is slow
    }
    if (this.stuck) { if (calm && level < this.top) this.level++; return; } // so back again, and no more changes
    const room = mid < SLOW * 0.9 && steady && calm && level < (this.top ?? 2);
    this.good = room ? (this.good || 0) + 1 : 0;
    if (mid > SLOW && level > 0) { this.from = level; limit(level - 1); this.level--; } else if (this.good > 1) { this.good = 0; this.from = level; this.level++; }
  }

  // For the next time on this phone.
  remember() {
    const was = this.level + ':' + this.top;
    if (this.fixed || this.from !== undefined || was === this.saved) return;
    this.saved = was;
    keep({ level: this.level, top: this.top, day: Date.now() });
  }

  // ---- One frame

  mark(x, y, z, size, c, a, kind, param = 0, wide = 1) {
    const { data } = this.marks, o = this.marks.n * MARK;
    if (o + MARK > data.length) return;
    this.marks.n++;
    data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = size; data[o + 4] = c[0]; data[o + 5] = c[1]; data[o + 6] = c[2]; data[o + 7] = a; data[o + 8] = kind; data[o + 9] = param; data[o + 10] = wide;
  }

  // q: how it is turned, 4 numbers from `at` on. heavy: 1 a cage of steel, 2 white with a band around it.
  putBall(x, y, z, r, q, at, color, pattern, seen, own, hit, heavy, sinks) {
    const all = this.values['kinds[0]'][pattern * 16 + 9] ? (sinks ? this.sunkBladed : this.bladed) : sinks ? this.sunk : this.balls, { data } = all, o = all.n * BALL;
    if (o + BALL > data.length) return;
    all.n++;
    if (seen < 1) this.fading = true;
    data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = r;
    for (let k = 0; k < 4; k++) data[o + 4 + k] = q[at + k];
    for (let k = 0; k < 3; k++) data[o + 8 + k] = color[k] ** 2.2; // as light
    data[o + 11] = seen; data[o + 12] = own; data[o + 13] = hit; data[o + 14] = heavy; data[o + 15] = pattern;
  }

  // Height of the ground under a place: the platform, curved or not, or something solid on it that isn't above y.
  ground(x, z, y) {
    let top = 0;
    for (const t of this.standing) {
      if (t.kind === KINDS.dome) {
        const ix = t.hx - t.corner, out = Math.min(1, Math.max(0, (beyond(x, z, t.hx, t.hz, t.corner) + t.corner + ix) / t.hx));
        top = Math.max(top, t.dome * (1 - out * out));
      }
      if (t.kind === RIDGE && beyond(x, z, t.hx, t.hz, t.corner) < 0) top = Math.max(top, roof(x, z, t.hx, t.hz, t.dome));
      if (t.kind !== KINDS.hill && t.kind !== KINDS.wall && t.kind !== KINDS.paddle && t.kind !== KINDS.piece) continue;
      const c = Math.cos(t.turn), s = Math.sin(t.turn), dx = x - t.x, dz = z - t.z, h = t.y + t.hy;
      if (h > top && h < y + 0.02 && beyond(dx * c - dz * s, dx * s + dz * c, t.hx, t.hz, t.corner) < 0) top = h;
    }
    return top;
  }

  // The marks below a ball: its shadow, the own one's ring, where it will land. Returns their height, or null beside the arena.
  below(x, y, z, r, color, own, pattern) {
    const [hx, hz, c] = this.values.arena;
    if ((!this.bare && beyond(x, z, hx, hz, c) >= r) || y <= 0) return null;
    // The shadow stays below and shrinks a little: its distance tells the height.
    const floor = this.ground(x, z, y), high = Math.max(0, y - r - floor), low = 1 / (1 + 1.4 * high), Y = floor + 0.006;
    this.mark(x, Y, z, r * 1.5 * low, INK, 0.72 * low, 0);
    const { sunDir: sun, 'kinds[0]': kinds } = this.values;
    if (this.bare && sun && !this.now.level && high < 0.8) { const far = (y - floor) / sun[1]; this.mark(x - sun[0] * far, Y, z - sun[2] * far, r * 1.3, INK, 0.5, 0); } // without a shadow map
    if (sun && high < 0.5 && kinds[pattern * 16 + 3]) { const far = (y - floor) / sun[1]; this.mark(x - sun[0] * far, Y + 0.001, z - sun[2] * far, r * 0.95, color, 0.75 * low, 0); } // glass gathers the sun in its own shadow
    if (own) { this.mark(x, Y + 0.002, z, r * 1.95 * low, INK, 0.55, 1, 0.72); this.mark(x, Y + 0.004, z, r * 1.86 * low, WHITE, 1, 1, 0.8); } else if (high > 0.04) this.mark(x, Y + 0.002, z, r * 1.35 * low, color, 0.8, 1, 0.8);
    // Dropping from the sky: a ring closes in on the place where it will land.
    if (high > 0.5) this.mark(x, Y + 0.004, z, r * (1.2 + 0.9 * high), color, Math.min(1, (high - 0.5) * 3), 1, 0.88);
    return Y;
  }

  fill(g, me, now, aim, scene, more) {
    const r = g[5], { labels, table } = this;
    labels.begin(table.names, table.colors, table.badges);
    this.values.arena = [g[4], g[8] || 1, g[8] ? g[9] : g[4]];
    this.balls.n = this.bladed.n = this.sunk.n = this.sunkBladed.n = this.marks.n = 0; this.fading = false;
    // On a real table nothing falls: who is over the edge rolls on and fades.
    const lies = (y, r) => (this.bare ? Math.max(y, r) : y);
    for (let i = 0; i < SLOTS; i++) {
      const s = HEAD + i * EACH, state = g[s + 3];
      if (!g[s] || state === OUT || state === WAITING) continue;
      const x = g[s + 4], y = lies(g[s + 5], r), z = g[s + 6], color = COLORS[this.colors[i]], own = i === me;
      const seen = state === FALLING ? Math.min(1, Math.max(0, 1 + (g[s + 5] + 0.25) / 1.5)) : 1; // fades with the depth: the real table can't hide it
      const left = this.guard[i] = state === PROTECTED ? Math.max(this.guard[i], g[s + 15]) : 0;
      if (!seen) continue;
      this.putBall(x, y, z, r, g, s + 10, color, this.patterns[i], seen, own ? 1 : 0, this.hit[i] > now ? 0.6 : 0, left ? 1 : 0);
      // The name stands above the own ball's arrow, and above what a ball carries.
      const load = this.carried[i];
      labels.add(i, i, x, y, z, r, state === FALLING ? Math.min(1, Math.max(0, 1 + g[s + 5])) : 1, Math.max(own ? r * 3.4 : 0, load) + (own && load ? r * 0.7 : 0));
      const Y = this.below(x, y, z, r, color, own, this.patterns[i]);
      if (Y !== null) {
        if (left) this.mark(x, Y + 0.004, z, r * 2.5, STEEL, 0.9, 2, g[s + 15] / left);
        // Three dots towards the thumb: bright when the dash is ready.
        if (own && aim) for (let k = 0; k < 3; k++) { const far = r * (2.4 + k * 0.75); this.mark(x + aim[0] * far, Y + 0.002, z + aim[1] * far, r * (0.26 - 0.04 * k), PINK, g[s + 14] >= 1 ? 1 : 0.35, 3); }
      }
      if (own && state !== FALLING) this.mark(x, y + r * (2.6 + (load ? 0.7 : 0) + 0.2 * Math.sin(now * 0.006)), z, r * 0.74, WHITE, 1, 6);
      if (this.dashing[i] > now) this.trail.push({ x, y, z, t: now, r, color });
    }
    for (const b of this.loose) {
      if (this.sink(b)) continue;
      const seen = y => Math.min(1, Math.max(0, 1 + (y + 0.25) / 1.5)), own = b.slot >= 0 && b.slot === me, color = b.color || (b.slot >= 0 ? COLORS[this.colors[b.slot]] : IVORY);
      if (!seen(b.y)) continue;
      const pattern = b.slot >= 0 ? this.patterns[b.slot] : b.kind ?? PLAIN;
      const y = lies(b.y, b.r);
      this.putBall(b.x, y, b.z, b.r, b.q, 0, color, pattern, seen(b.y), own ? 1 : 0, 0, b.band ? 2 : 0);
      this.below(b.x, y, b.z, b.r, color, own, pattern);
    }
    // A cue's shadow where there is no shadow map.
    if (this.now && !this.now.level) for (const t of this.standing) if (t.kind === KINDS.cue) for (let k = 1; k < 12; k++) { const far = k * t.hx * 2.5, X = t.x - Math.sin(t.turn) * far, Z = t.z - Math.cos(t.turn) * far; if (far < 2 * t.hz) this.mark(X, 0.006, Z, t.hx * 3, INK, 0.3 - 0.015 * k, 0); }
    // Who plays with a paddle has their name and lives there, and the arrow over the own one.
    for (const t of this.standing) if (t.kind === KINDS.paddle && t.slot >= 0) {
      const own = t.slot === me, y = t.y + t.hy;
      labels.add(t.slot, t.slot, t.x, y, t.z, r, 1, own ? r * 1.7 : 0);
      if (own) this.mark(t.x, y + r * (1.7 + 0.25 * Math.sin(now * 0.006)), t.z, r * 0.8, WHITE, 1, 6);
    }
    if (more.hand) this.hold(more.hand, me, now);
    this.figures();
    for (const t of this.standing) if (t.kind === KINDS.ring) this.mark(t.x, this.ground(t.x, t.z, t.y) + 0.005, t.z, t.hx, INK, 0.5, 1, 1 - 2 * t.hy / t.hx); // its shadow from above: where to aim
    // Clutter stands on the floor: dark at its foot, so that it doesn't seem to float where there is no shadow map.
    for (const t of this.standing) if (t.kind === KINDS.piece) { const round = Math.min(t.hx, t.hz), long = Math.max(t.hx, t.hz) - round, n = long > round * 0.3 ? 1 : 0; for (let k = -n; k <= n; k++) this.mark(t.x + (t.hx > t.hz ? k * long : 0), 0.004, t.z + (t.hz >= t.hx ? k * long : 0), round * 1.45, INK, n ? 0.5 : 0.7, 0); }
    if (scene.page && scene.page.marks) scene.page.marks(scene, this.mark);
    this.left = this.left.filter(l => now - l.now < l.ms);
    for (const l of this.left) l.draw(Math.max(0, now - l.now) / l.ms, this.mark, scene);
    while (this.trail.length && now - this.trail[0].t >= TRAIL) this.trail.shift();
    while (this.flashes.length && now - this.flashes[0].t >= FLASH) this.flashes.shift();
    for (const p of this.trail) { const k = 1 - (now - p.t) / TRAIL; this.mark(p.x, p.y, p.z, p.r * (0.6 + 1.1 * k), p.color, 0.9 * k, 4); }
    for (const p of this.flashes) { const k = (now - p.t) / FLASH; this.mark(p.x, p.y, p.z, p.size * (0.5 + 0.7 * k), p.color, (p.dim || 1) * (1 - k), p.kind, p.kind === 1 ? 0.85 : 0); }
    if (this.now && this.now.arena) this.effects(this.now.arena, 0, 0, 0, 1, now);
    for (const t of this.standing) if (t.mesh) this.effects(t.mesh, t.x, t.y, t.z, t.grow, now, t.fire);
  }

  // A loose ball that falls through the floor in a pocket: it is seen through the opening, and darker the deeper it is. True:
  // it was one. The wall of the pocket holds it, while the core may let it fly on.
  sink(b) {
    const h = this.now && b.y < b.r * 0.9 && this.holes.find(h => Math.hypot(b.x - h.x, b.z - h.z) < h.r + b.r * 0.3);
    if (!h || !['sink', 'sinkBlade'].map(what => this.program(what, this.now.level)).every(p => p.ready(this.parallel))) return false;
    const dx = b.x - h.x, dz = b.z - h.z, d = Math.hypot(dx, dz), k = Math.min(1, Math.max(0, -b.y / b.r)), most = Math.max(0, h.r - b.r), s = d > most ? 1 + k * (most / d - 1) : 1;
    this.putBall(h.x + dx * s, b.y, h.z + dz * s, b.r, b.q, 0, b.color || (b.slot >= 0 ? COLORS[this.colors[b.slot]] : IVORY), b.slot >= 0 ? this.patterns[b.slot] : b.kind ?? PLAIN, 1, 0, 0, b.band ? 2 : 0, true);
    return true;
  }

  // The ball in hand where the core has it (gm_hand), with a clock around it that shows the power, and the beginning of its
  // way as dots that fade away. After holding too long it shakes.
  hold({ x, y, z, r, power, falls, shake = 0, dots }, me, now) {
    const { right } = this.values, by = shake * 0.4 * r * Math.sin(now * 0.055), at = [x + right[0] * by, y + right[1] * by, z + right[2] * by];
    this.putBall(...at, r, LEVEL, 0, COLORS[this.colors[me]], this.patterns[me], 1, 0, 0, 0); // no white rim: whose it is is clear, and white is the ring at full power
    if (!(power > 0)) return;
    this.mark(...at, r * 1.75, falls ? PINK : power > 0.97 ? WHITE : AMBER, 1, 11, power);
    for (let i = 0, n = dots.length / 3; i < n; i++) this.mark(dots[i * 3], dots[i * 3 + 1], dots[i * 3 + 2], r * (0.42 - 0.12 * i / n), WHITE, 1 - 0.85 * i / n, 12);
  }

  // The other players' phones: a head in the skin of their ball, a nose towards what they look at, a body below.
  figures() {
    const { eye, cm } = this.values;
    for (const { slot, x, y, z, ax, ay, az } of this.phones) {
      if (Math.hypot(x - eye[0], y - eye[1], z - eye[2]) < NEAR * 100 * cm) continue;
      const color = COLORS[this.colors[slot]], pattern = this.patterns[slot];
      this.putBall(x, y, z, 1.5 * cm, LEVEL, 0, color, pattern, 1, 0, 0, 0);
      this.putBall(x + ax * 1.5 * cm, y + ay * 1.5 * cm, z + az * 1.5 * cm, 0.5 * cm, LEVEL, 0, WHITE, PLAIN, 1, 1, 0.3, 0);
      this.putBall(x, y - 3.1 * cm, z, 2.1 * cm, LEVEL, 0, color, pattern, 1, 0, 0, 0);
      this.labels.add(SLOTS + slot, slot, x, y, z, 1.5 * cm, 1, 0);
    }
  }

  effects(m, x, y, z, grow, now, fire = 1) {
    const e = m.effects, { eye } = this.values;
    for (let i = 0; i < e.length; i += EFFECT) {
      const life = e[i + 9] > 0 ? (now / 1000 / e[i + 9] + i * 0.37) % 1 : 0, a = e[i + 9] > 0 ? Math.sin(life * Math.PI) : 0.85 + 0.15 * Math.sin(now * 0.011 + i);
      // Eyes lie on the ball's side towards the camera, so they look at everybody.
      const to = [eye[0] - x, eye[1] - y, eye[2] - z], front = e[i] === EYES ? 0.125 * grow / Math.hypot(...to) : 0;
      this.mark(x + e[i + 1] * grow + to[0] * front, y + e[i + 2] * grow + e[i + 8] * life + to[1] * front, z + e[i + 3] * grow + to[2] * front, e[i + 7] * grow * (1 + life) * fire, [e[i + 4], e[i + 5], e[i + 6]], e[i + 10] * a, e[i], i * 0.21);
    }
  }

  // A loose ball rolls by its own movement: the core doesn't tell how it is turned. id stays the same while it lives.
  roll(id, x, y, z, r) {
    let b = this.rolling.get(id);
    if (!b) this.rolling.set(id, b = { x, z, q: [0.3, -0.18, 0.1, 0.93145] });
    const dx = x - b.x, dz = z - b.z, d = Math.hypot(dx, dz);
    if (d > 1e-6 && d < 1) {
      const s = Math.sin(d / r / 2) / d, w = Math.cos(d / r / 2), X = dz * s, Z = -dx * s, [i, j, k, e] = b.q;
      const q = [w * i + X * e - Z * j, w * j + Z * i - X * k, w * k + Z * e + X * j, w * e - X * i - Z * k], l = Math.hypot(...q);
      b.q = q.map(v => v / l);
    }
    b.x = x; b.z = z; b.seen = true;
    return b.q;
  }

  // Sorts what gm_things gives (THING numbers for each of n) into balls and meshes. walls: 0 to 1, how far the lobby's
  // wall is up; where the core puts boards, these are the wall.
  arrange(things, n, walls, g, now, wide, tag, turned, turn) {
    this.carried.fill(0);
    const list = this.standing = [], loose = this.loose = [], { numbers } = this.now ? this.now.theme.about : { numbers: null }, box = this.values.arena, r = g[5];
    const glow = numbers ? [numbers[33], numbers[34], numbers[35]] : WHITE;
    n = Math.min(n, MOST_THINGS);
    let boards = false;
    for (const b of this.rolling.values()) b.seen = false;
    for (let i = 0; i < n; i++) { // first the balls: a mark may be on one of them
      const o = i * THING;
      boards = boards || things[o] === KINDS.boards;
      if (things[o] !== KINDS.loose) continue;
      const [x, y, z, size] = things.slice(o + 2, o + 6);
      const paint = things[o + 9] - 1, color = paint >= 0 && PAINTS[paint % 32];
      loose.push({ x, y, z, r: size, slot: color ? -1 : things[o + 8], q: this.roll(things[o + 11], x, y, z, size), ...(color && { color, kind: (paint >> 5) % SLOTS, band: paint >= 512 }) });
    }
    for (const [id, b] of this.rolling) if (!b.seen) this.rolling.delete(id);
    if (walls > 0 && !boards && numbers) list.push({ kind: KINDS.boards, x: 0, y: numbers[2] * walls / 2, z: 0, hx: box[0], hy: numbers[2] * walls / 2, hz: box[1], corner: box[2], turn: 0, grow: 1, dome: 0, owner: [...glow, -1] });
    for (let i = 0; i < n; i++) {
      const o = i * THING, state = things[o + 1], slot = things[o + 8], owned = slot >= 0 && slot < SLOTS, color = owned ? COLORS[this.colors[slot]].map(v => 0.2 + 0.8 * v) : glow;
      const kind = things[o], t = { kind, x: things[o + 2], y: things[o + 3], z: things[o + 4], hx: things[o + 5], hy: things[o + 6], hz: things[o + 7], corner: things[o + 10], turn: things[o + 11] || 0, grow: 1, dome: 0 };
      if (kind === KINDS.loose) continue;
      if (kind === KINDS.mark) {
        if (state >= 1 && state <= LAST_LOOK) { if (!this.wear(t, state, owned ? slot : -1, things[o + 9], g, now)) continue; } else t.kind = MARKS;
        list.push({ ...t, owner: [...(owned ? color : GOLD), -1] });
        continue;
      }
      if (kind === KINDS.ring) t.grow = t.hy / 0.02;
      if (kind === KINDS.dome) { t.dome = 2 * t.hy; if (state === 1) { t.kind = RIDGE; t.ridge = 1; } }
      if (kind === KINDS.wall && state === 1) t.kind = CHALK;
      if (kind === KINDS.boards && state === 1) { t.kind = RAIL; t.wide = things[o + 9]; t.grow = t.wide / 0.25; }
      if (kind === KINDS.paddle && owned) t.slot = slot;
      if (kind === KINDS.cue) this.lean(t);
      const next = kind === KINDS.hill && state === NEXT, share = next || (kind === KINDS.hill && state <= CONTESTED && things[o + 9] > 0) ? things[o + 9] : -1;
      const c = kind === KINDS.hill && state === CONTESTED ? (now % 300 < 150 ? WHITE : [1, 0.2, 0.15]) : kind === KINDS.hill && state !== HELD ? glow.map(v => 0.4 + 0.6 * v) : color;
      list.push({ ...t, kind: next ? PLACE : t.kind, owner: [...c, share] });
    }
    for (const t of list) if (t.kind === KINDS.piece) { const least = Math.min(t.hx, t.hz); t.form = t.corner < least * 0.7 ? CRATE : Math.max(t.hx, t.hz) > least * 1.05 ? LONG : ROUND; }
    if (numbers && numbers[SCORE] && !list.some(t => t.dome)) list.push(this.slate.thing(SLATE, tag, 2 * wide * this.metres, this.metres, turned, turn));
    // Boards stand on a curved floor: their feet stay on the platform, their tops rise with it, twice the height given here.
    const floor = list.find(t => t.ridge), around = floor && list.find(t => t.kind === KINDS.boards);
    if (around) { around.dome = floor.dome / 2; around.ridge = 1; }
    // Pockets are as high as the boards, which have a gap there; a cue rises so that it clears them.
    const rail = list.find(t => t.kind === KINDS.boards || t.kind === RAIL), V = this.values, holes = V['holes[0]'].fill(0), jaws = V['jaws[0]'], fits = m => !!m && holes[2] > 0 && this.gaps(this.now, m).every(a => this.program(...a).ready(this.parallel));
    this.holes = list.filter(t => t.kind === KINDS.pocket).slice(0, HOLES).map(t => ({ x: t.x, z: t.z, r: t.corner, deep: t.hx - t.corner, mouth: t.hz, turn: t.turn }));
    // holes: the middle, the radius, and the square of how far the nearest corner of the mouth is; jaws: the way into the field, half the mouth, how deep.
    this.holes.forEach((h, i) => { holes.set([h.x, h.z, h.r, h.deep ** 2 + h.mouth ** 2], i * 4); jaws.set([Math.cos(h.turn), Math.sin(h.turn), h.mouth, h.deep], i * 4); });
    V.nose = rail && rail.wide ? box[0] - rail.hx : 0; V.rail = rail && rail.wide || 0;
    V.baulk = rail && rail.wide ? rail.turn : 0; if (rail) rail.turn = 0; // where a snooker table has its line, not how it is turned
    for (const t of list) if (t.kind === KINDS.pocket) { t.y = t.hy = rail ? rail.hy : 0; t.grow = rail && rail.grow || 1; t.turn = -t.turn; } else if (t.kind === KINDS.cue) this.raise(t, rail);
    list.forEach(t => { const m = this.now && this.thing(this.now, t.form || t.kind); t.mesh = m && m.solid.concat(m.clear).every(([k]) => this.made(this.now, k).ready(this.parallel)) ? m : null; });
    if (rail) rail.cut = fits(rail.mesh);
    this.parted = fits(this.now && this.now.arena); // what stands on its edge: a tube, a rope, the line in Real world
  }

  // A cue as it comes: the tip, half its length and its radius, and the direction (cos, sin) of its turn, in which it strikes.
  // As the mesh wants it: along z from the tip backwards, as high as the butt stands above the tip.
  lean(t) { t.turn = Math.PI / 2 - t.turn; t.hz = t.hx; t.hx = t.hy; t.corner = 0; t.grow = t.hx / 0.02; }
  raise(t, rail) {
    const [hx, hz, c] = rail ? [rail.hx, rail.hz, rail.corner] : this.values.arena, high = rail ? 2 * rail.hy : 0, dx = Math.sin(t.turn), dz = Math.cos(t.turn);
    let far = 0;
    for (let i = 0; i < 24; i++) { const d = -beyond(t.x - dx * far, t.z - dz * far, hx, hz, c); if (d < 0.004) break; far += d; }
    const slope = Math.min(0.9, Math.max(0.07, (high + 1.8 * t.hx - t.y) / Math.max(far, 0.05))), k = 1 / Math.hypot(1, slope);
    t.hy = 2 * t.hz * slope * k; t.hz *= k;
  }

  // Puts a mark on its owner's ball, or on the ground at its place. False: its owner has no ball to be seen.
  wear(t, look, slot, progress, g, now) {
    t.kind = MARKS + look; t.progress = progress;
    if (slot >= 0) {
      // The owner's own ball or a loose one of theirs: the nearest below the mark, which floats 1.6 radii above.
      const s = HEAD + slot * EACH, r = g[5], all = this.loose.filter(b => b.slot === slot && !b.color).map(b => [b.x, b.y, b.z, b.r, -1]);
      if (g[s] && g[s + 3] !== OUT && g[s + 3] !== WAITING) all.unshift([g[s + 4], g[s + 5], g[s + 6], r, slot]);
      if (!all.length) return false;
      const far = b => Math.hypot(b[0] - t.x, b[1] + 1.6 * b[3] - t.y, b[2] - t.z), b = all.reduce((a, c) => far(c) < far(a) - 1e-4 ? c : a);
      [t.x, t.y, t.z, t.hx, t.slot] = b;
      if (t.slot >= 0) this.carried[slot] = t.hx * (look === LOOKS.bomb ? 2.2 : look === LOOKS.crown ? 1.7 : 0);
    } else if (look === LOOKS.crown) {
      const r = t.hx / 0.7; // its lower edge is 0.7 wide and 0.72 above the middle of the ball that isn't there
      t.y -= t.hy + 0.72 * r; t.hx = r; t.spin = now * 0.0015;
    } else {
      t.y += t.hx - t.hy;
      if (look !== LOOKS.it) this.loose.push({ x: t.x, y: t.y, z: t.z, r: t.hx, slot: -1, q: LEVEL, color: look === LOOKS.bomb ? COAL : GREEN, kind: look === LOOKS.bomb ? DULL : PLAIN });
    }
    t.hy = t.hz = t.corner = t.hx; t.grow = t.hx / 0.12; t.turn = t.spin || 0;
    // A bomb's fuse burns down: its fire beats faster and grows.
    t.fire = look === LOOKS.bomb ? 1 + progress * (0.6 + 0.4 * Math.sin(now * (0.01 + 0.02 * (progress > 0.7 ? 1 : 0)))) : 1;
    return true;
  }

  use(p, extra) {
    const gl = this.gl, V = this.values;
    gl.useProgram(p.p);
    let unit = 0;
    for (const [name, type, at] of p.u) {
      const v = extra && name in extra ? extra[name] : V[name];
      if (type === gl.SAMPLER_2D_ARRAY) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.insides); gl.uniform1i(at, unit++); } else if (type === gl.SAMPLER_2D || type === gl.SAMPLER_2D_SHADOW) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v || this.white); gl.uniform1i(at, unit++); } else if (v === undefined) continue;
      else if (type === gl.FLOAT) gl.uniform1f(at, v); else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, v); else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, v);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, v); else if (type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(at, false, v); else if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(at, false, v);
    }
  }

  // Some triangles of a mesh, [the first index, how many], where t stands; the program is in use already.
  part(p, m, t, [from, n]) {
    const gl = this.gl;
    if (!n) return;
    for (const [name, , at] of p.u) {
      if (name === 'box') gl.uniform4f(at, t.hx, t.hy, t.hz, Math.min(t.corner, t.hx, t.hz)); else if (name === 'mid') gl.uniform3f(at, t.x, t.y, t.z); else if (name === 'turn') gl.uniform2f(at, Math.cos(t.turn), Math.sin(t.turn));
      else if (name === 'grow') gl.uniform1f(at, t.grow); else if (name === 'dome') gl.uniform1f(at, t.dome || 0); else if (name === 'ridge') gl.uniform1f(at, t.ridge || 0); else if (name === 'owner') gl.uniform4fv(at, t.owner);
    }
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_SHORT, from * 2);
    this.calls++; this.triangles += n / 3;
  }

  // What is made of one material, of several things.
  pieces(o, list, which, own) {
    const cut = list.filter(t => t.cut), made = k => (cut.length && k !== FLOOR ? this.program('cut', o.level, o.theme, k) : this.made(o, k)); // boards with gaps for the pockets
    if (cut.length && cut.length < list.length) { this.pieces(o, list.filter(t => !t.cut), which, own); this.pieces(o, cut, which, own); return; }
    const all = new Set(list.flatMap(t => t.mesh[which].map(([k]) => k)));
    for (const k of all) {
      if (k === FLOOR) this.use(this.made(o, k), { ...this.sheet(o.floor), ...own }); else this.use(made(k), own);
      for (const t of list) for (const [material, ...range] of t.mesh[which]) if (material === k) {
        if (t.closed && which === 'solid') this.gl.enable(this.gl.CULL_FACE); else this.gl.disable(this.gl.CULL_FACE); // a crown is seen from inside, too
        this.part(made(k), t.mesh, t, range);
      }
    }
  }

  copies(o) { if (!o.n) return; const gl = this.gl; gl.bindVertexArray(o.vao); if (o.index) gl.drawElementsInstanced(gl.TRIANGLES, o.count, gl.UNSIGNED_SHORT, 0, o.n); else gl.drawArraysInstanced(gl.TRIANGLES, 0, o.count, o.n); this.calls++; this.triangles += o.count / 3 * o.n; }

  // All balls: with a program for those with a picture inside and one for those with blades.
  marbled(programs, values) { [this.balls, this.bladed].forEach((o, i) => { if (o.n) { this.use(programs[i], values); this.copies(o); } }); }

  light(k, dark, scale) { return (at, i) => (k[6 + at + i] * (1 - dark) + k[15 + at + i] * dark) * scale; }

  // proj, view: the camera, the view from the table's frame in metres. strength: 1 fully visible, less is see-through.
  // metres: the game's unit. g: the view of the game (gm_view). me: own slot. now: ms. aim: where a dash would go,
  // [x, z] of length 1, or null. more: { things, n (of gm_things), walls (true: the lobby's wall also in a round, where the
  // core puts no boards), arena (as gm_arena gives it: the full size, while g has the one of now, which counts without
  // it), dark (0 bright room, 1 dark), scores (17 numbers in place of the lives beside the names, or null), phones (as
  // gm_phones, or null), page (the minigame's module), hand (a ball to throw as
  // CoreGame.hand gives it, with shake from 1 to 0, or null),
  // tag (the tracker's size in metres; without it the printed card's), turn (of the arena on the table, in radians), port (the viewport, which is asked for otherwise: slow in Safari), still (nobody walks here: no wall on the line) }
  draw(proj, view, strength, metres, g, me, now, aim, more = {}) {
    const gl = this.gl, V = this.values;
    if (gl.isContextLost()) return;
    this.calls = this.triangles = 0;
    const hz = g[8] || 1, corner = g[8] ? g[9] : g[4], room = Math.round(Math.min(0.5, Math.max(0.08, this.room / metres)) * 50) / 50;
    const [, turned, ...sides] = more.arena || [0, 0, g[4], hz, corner], [wide, long, bend] = sides.map(v => Math.round(v * 1000) / 1000);
    this.shape = { wide, long, corner: bend, room };
    this.measure(now, g[1] === LOBBY || g[1] === OVER); this.remember();
    const target = gl.getParameter(gl.FRAMEBUFFER_BINDING), port = more.port || gl.getParameter(gl.VIEWPORT), table = this.table.fill(g, me, now, aim, more);
    this.work();
    const N = this.now, k = N ? N.theme.about.numbers : null, H = k ? k[0] : 0.1;
    // The wall sinks when the round starts, and rises again for the lobby.
    const step = Math.min(1, Math.max(0, now - this.drawn) / SINK || 0);
    this.drawn = now;
    this.high = Math.min(1, Math.max(0, this.high + (g[1] === LOBBY || more.walls ? step : -step)));
    const wish = more.dark || 0;
    this.dark = this.dark === null ? wish : this.dark + (wish - this.dark) * 0.08;
    // The game's unit and the platform's top become part of the view.
    const v = mul(view, new Float32Array([metres, 0, 0, 0, 0, metres, 0, 0, 0, 0, metres, 0, 0, H * metres, 0, 1]));
    V.pv = mul(proj, v); V.strength = strength; V.time = now / 1000 % 3600; V.dark = this.dark; V.high = H; V.arena = [g[4], hz, corner]; V.hot = NO_HOT; V.bare = k ? k[BARE] : 0; this.bare = V.bare > 0;
    V.eye = [0, 1, 2].map(i => -(v[i * 4] * v[12] + v[i * 4 + 1] * v[13] + v[i * 4 + 2] * v[14]) / (metres * metres));
    table.eye = V.eye;
    V.cm = 0.01 / metres; V.dots = metres * proj[5] * port[3] / 2; V.proj = proj; this.metres = metres; this.radius = g[4]; this.phones = table.phones;
    V.right = [view[0], view[4], view[8]]; V.up = [view[1], view[5], view[9]];
    V.noiseT = this.pictureOf['0:' + (N ? N.detail : 0)] || this.white; V.tileT = N && N.tile;
    this.arrange(more.things || g.subarray(THINGS + 1), more.n ?? g[THINGS], this.high, g, now, wide, more.tag, !!turned, more.turn);
    const dome = this.standing.find(t => t.dome > 0 && t.kind !== KINDS.boards);
    V.dome = dome ? dome.dome : 0; V.ridge = dome && dome.ridge || 0;
    this.fill(g, me, now, aim, table, more);
    this.upload(this.balls); if (this.bladed.n) this.upload(this.bladed); this.upload(this.marks);
    const sunk = [this.sunk, this.sunkBladed].filter(o => o.n); sunk.forEach(o => this.upload(o));
    const hill = this.standing.find(t => t.kind === KINDS.hill), slate = this.standing.find(t => t.kind === SLATE);
    if (slate) { Object.assign(V, this.slate.write(slate, V.right, table, this.standing, this.loose, now, !more.scores)); V.ink = [k[SCORE], this.slate.ink]; }
    if (hill) V.hot = [hill.x, hill.z, Math.min(hill.hx, hill.hz), Math.min(1, hill.hy * 20)];
    const ground = { x: 0, y: 0, z: 0, hx: g[4], hy: 0, hz, corner, turn: 0, grow: 1, owner: [1, 1, 1, -1] }, solid = this.standing.filter(t => t.mesh);
    if (this.next && this.next.whole) this.paint(this.next, N ? BESIDE : AT_ONCE);
    if (N) this.paint(N, 1);
    const own = this.lights(k);
    gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
    if (N && N.level) this.shadows(SHADOWS[N.level], N.arena, ground, solid, true);
    gl.cullFace(gl.BACK);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(port[0], port[1], port[2], port[3]);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (N && this.next && this.next.whole) this.rehearse(this.next);
    const ball = ['ball', 'blade'].map(what => this.program(what, N ? N.level : 0)), mark = this.program('mark');
    const mostly = ball.every(p => p.ready(this.parallel)) && mark.ready(this.parallel), clear = strength < 1, arena = N && { ...ground, cut: this.parted, mesh: this.bare && !more.still ? { ...N.arena, solid: N.arena.real } : N.arena, closed: true }; // on a real table no other one is drawn
    // What is solid needs no blending, and hides what is drawn later: so what is near comes first, then the arena, then the
    // table. Only a ball that fades away while it falls needs what lies behind it.
    const balls = () => { if (mostly) { gl.enable(gl.BLEND); gl.enable(gl.CULL_FACE); this.marbled(ball, own); } };
    const pieces = list => { if (clear) gl.enable(gl.BLEND); else gl.disable(gl.BLEND); this.pieces(N, list, 'solid'); };
    const all = () => { if (!this.fading) balls(); if (N) pieces([...solid, arena]); if (this.fading) balls(); };
    if (clear) { gl.colorMask(false, false, false, false); all(); gl.colorMask(true, true, true, true); all(); } // depth first, so that hidden parts don't shine through
    else if (N && N.level === 2 && k[1] > 0 && !dome) {
      pieces([arena]);
      gl.enable(gl.BLEND); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); gl.depthFunc(gl.ALWAYS); gl.depthMask(false);
      this.marbled(['mirror', 'mirrorBlade'].map(what => this.program(what, 2)), { ...own, mirror: k[1] });
      gl.cullFace(gl.BACK); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      pieces(solid); balls();
    } else all();
    gl.enable(gl.BLEND);
    if (sunk.length) { gl.enable(gl.CULL_FACE); gl.depthMask(false); for (const o of sunk) { this.use(this.program(o === this.sunk ? 'sink' : 'sinkBlade', N.level), own); this.copies(o); } }
    gl.disable(gl.CULL_FACE);
    if (N) { gl.depthMask(false); const t = this.bare && N.level ? this.program('live', N.level) : this.program('table'); this.use(t, this.sheet(N.table)); this.part(t, N.arena, ground, N.arena.table); }
    gl.depthMask(false);
    if (mostly) { this.use(mark); this.copies(this.marks); }
    if (N) this.pieces(N, [arena, ...solid], 'clear');
    gl.depthFunc(gl.LESS);
    this.fence(H, more.still);
    if (this.labels.draw(proj, v, metres, strength, window.innerWidth, window.innerHeight)) this.calls++;
    gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0);
  }

  sheet({ seen }) { return { floorT: seen.t, ...seen.values }; }

  // The floor's colours, and shadow and light on the table, are painted before, some pieces in each frame: again only for
  // another shape, or when what stands there or the light has changed. Mist on the table drifts, but not at level 0.
  paint(o, pieces) {
    const V = this.values, [hx, hz, corner] = V.arena, { detail, level, theme, floor, table } = o, noiseT = this.pictureOf['0:' + detail], { wide: half, long } = this.shape, { shader, numbers } = theme.about;
    if (!o.arena) return;
    const step = v => Math.round(v / STEP), shape = [hx, hz, corner, V.nose, V.baulk].map(step).join(), was = [hx, 0, hz, Math.min(corner, hx, hz)], bare = numbers[BARE], high = wide => Math.min(LONGEST, Math.round(wide * long / half / PIECE) * PIECE);
    // Without an arena nothing of them goes with the edge: painted once, for the full size.
    const from = o.made, whole = [from.wide, from.long, from.corner, from.room], key = bare ? whole.join() : shape;
    floor.want(key, FLOORS[detail], high(FLOORS[detail]), { was, ext: bare ? [whole[0] + whole[3] + 0.01, whole[1] + whole[3] + 0.01] : [hx + 0.01, hz + 0.01], arena: bare ? whole.slice(0, 3) : V.arena });
    if (floor.open) { const p = this.program('paint', level, theme); floor.paint(pieces, () => this.cover(p, { ...floor.back.values, size: [floor.back.w, floor.back.h], tileT: o.tile, noiseT })); }
    const stay = bare ? [] : this.standing.filter(t => STAYS.includes(t.kind) && o.things[t.kind]).map(t => ({ ...t, mesh: o.things[t.kind] }));
    if (o.drifts === undefined) o.drifts = /\btime\b/.test(shader.slice(shader.indexOf('vec3 spill')));
    const other = [key, level, whole, Math.round(V.dark * 40), o.drifts && level ? Math.floor(V.time * 10) : 0, ...stay.map(t => [t.kind, t.x, t.y, t.z, t.hx, t.hy, t.hz, t.turn].map(v => Math.round(v * 50)))].join();
    const wide = TABLES[detail], reach = v => v + REACH[detail];
    table.want(other, wide, Math.min(LONGEST, Math.round(wide * reach(long) / reach(half) / PIECE) * PIECE), { was, ext: bare ? [reach(whole[0]), reach(whole[1])] : [reach(hx), reach(hz)], arena: bare ? whole.slice(0, 3) : V.arena, bare, full: whole, dark: V.dark, time: V.time, stay });
    if (!table.open) return;
    const { values, w, h } = table.back, [x, z, c] = values.arena;
    this.lights(numbers);
    if (bare && level) V.shadowT = this.shadow(SHADOWS[level]).t; // unused there, but the shader wants one
    if (level && !bare) this.shadows(SHADOWS[level], o.arena, { x: 0, y: 0, z: 0, hx: x, hy: 0, hz: z, corner: c, turn: 0, grow: 1 }, values.stay, false);
    const { gl } = this, p = this.program('tablePaint', level, theme), q = this.program('stain', level, theme), own = { ...values, size: [w, h], high: numbers[0], tileT: o.tile, noiseT };
    const ground = { x: 0, y: 0, z: 0, hx: x, hy: 0, hz: z, corner: c, turn: 0, grow: 1 };
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    table.paint(pieces, () => { gl.disable(gl.BLEND); this.cover(p, own); if (o.arena.stains[1]) { gl.enable(gl.BLEND); this.use(q, own); this.part(q, o.arena, ground, o.arena.stains); } });
  }
  cover(p, values) { const { gl } = this; this.use(p, values); gl.bindVertexArray(this.nothing); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  // Graphics chips get a shader wholly ready only when it draws for the first time, which can take longer than a frame:
  // a new theme draws everything once at no size, one after the other, before it is shown.
  rehearse(o) {
    if (!o.floor.seen || !o.table.seen || o.tried) return;
    const { gl } = this, unseen = { pv: new Float32Array(16), tileT: o.tile }, arena = { x: 0, y: 0, z: 0, hx: 1, hy: 0, hz: 1, corner: 1, turn: 0, grow: 1, owner: [1, 1, 1, -1], mesh: o.arena };
    const all = o.steps = o.steps || [...o.arena.solid.map(r => ['solid', r]), ...o.arena.clear.map(r => ['clear', r]), null], step = all.shift();
    if (step) { gl.depthMask(step[0] === 'solid'); if (step[0] === 'solid') gl.disable(gl.BLEND); else gl.enable(gl.BLEND); this.pieces(o, [{ ...arena, mesh: { ...o.arena, solid: [step[1]], clear: [step[1]] } }], step[0], unseen); } else {
      const table = this.program('table');
      gl.enable(gl.BLEND); gl.depthMask(false); this.use(table, { ...this.sheet(o.table), ...unseen }); this.part(table, o.arena, arena, o.arena.table);
      o.tried = true;
    }
    gl.depthMask(true);
  }

  // The wall on the throwing line, for who comes near it.
  fence(high, still) {
    const gl = this.gl, V = this.values, line = this.standing.find(t => t.kind === KINDS.line);
    this.clearance = line ? beyond(V.eye[0], V.eye[2], line.hx, line.hz, line.corner) : Infinity;
    if (!line) return;
    const p = this.program('wall'), near = Math.min(1, (WARN - this.clearance) / (WARN * 0.75));
    if (!p.ready(this.parallel) || near <= 0 || still) return;
    this.use(p, { box: [line.hx, line.hz, line.corner], foot: -high, near });
    gl.bindVertexArray(this.wall.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.wall.n);
    this.calls++; this.triangles += this.wall.n - 2;
  }

  // Sets the light of the theme, and returns that of the balls: whiter, and stronger in the dark, so that their colours
  // stay the same everywhere.
  lights(k) {
    const V = this.values, d = this.dark;
    if (!k) k = [0.1, 0, 0, -0.7, 1, -0.4, 1, 1, 1, 0.5, 0.5, 0.55, 0.3, 0.3, 0.35, 0.6, 0.6, 0.6, 0.3, 0.3, 0.35, 0.2, 0.2, 0.2, 0, 0, 0];
    const at = i => [0, 1, 2].map(j => k[6 + i + j] * (1 - d) + k[15 + i + j] * d);
    V.sunDir = unit([k[3], k[4], k[5]]); V.sunCol = at(0); V.skyCol = at(3); V.gndCol = at(6);
    const to = unit([V.sunDir[0], 0.75, V.sunDir[2]]), across = unit(cross([0, 1, 0], to)); // where the window is, for things that shine
    V.frame = [...across, ...cross(to, across), ...to];
    const pale = c => { const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; return c.map(v => (v * 0.3 + l * 0.7) * (1 + 0.4 * d)); };
    return { sunCol: pale(V.sunCol), skyCol: pale(V.skyCol), gndCol: pale(V.gndCol), bounce: [k[24], k[25], k[26]] };
  }

  // The shadow map: size dots, of the arena, what stands there, and the balls if wanted.
  shadows(size, arena, ground, solid, balls) {
    const gl = this.gl, V = this.values, sh = this.shadow(size), { wide, long } = this.shape;
    // Seen from the sun: along x a little more than the width, along z more than the length.
    const more = Math.max(0, long - 3), from = lookFrom(V.sunDir, 6 + more), reach = [Math.max(1.75, wide + 0.75), Math.max(1.75, long + 0.75)];
    V.shadowM = mul(ortho(reach[0], reach[1], 1, 11 + 2 * more), from); V.shadowT = sh.t; V.soft = 1.7 / size;
    gl.bindFramebuffer(gl.FRAMEBUFFER, sh.f); gl.viewport(0, 0, size, size); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
    const p = this.program('shade'), b = this.program('shadeBall'), with1 = { pv: V.shadowM };
    this.use(p, with1); this.part(p, arena, ground, arena.whole); solid.forEach(t => this.part(p, t.mesh, t, t.mesh.whole));
    if (balls) this.marbled([b, b], with1);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  // Pictures of all patterns in one colour for the page: 16 of `size` pixels side by side, as ImageData.
  pictures(color, size) {
    const { gl } = this, fbo = gl.createFramebuffer(), old = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const bufs = [gl.RGBA8, gl.DEPTH_COMPONENT16].map((kind, i) => {
      const b = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorage(gl.RENDERBUFFER, kind, size * SLOTS, size);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, i ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, b);
      return b;
    });
    gl.viewport(0, 0, size * SLOTS, size); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthFunc(gl.LESS);
    this.balls.n = this.bladed.n = 0;
    const before = this.dark;
    for (let i = 0; i < SLOTS; i++) this.putBall(i * 2 + 1, 0, 0, 0.92, [0.3, -0.18, 0.1, 0.93], 0, COLORS[color], i, 1, 0, 0, 0);
    this.upload(this.balls); this.upload(this.bladed);
    const all = ['ball', 'blade'].map(what => this.program(what, 0));
    all.forEach(p => p.ready(null)); this.dark = 0;
    const own = this.lights(null); // the same light in every theme
    this.marbled(all, { ...own, eye: [SLOTS, 0, 60], strength: 1, arena: [99, 99, 0], dots: size / 2, pv: new Float32Array([1 / SLOTS, 0, 0, 0, 0, 1, 0, 0, 0, 0, -0.5, 0, -1, 0, 0, 1]) });
    this.dark = before;
    const px = new Uint8ClampedArray(size * SLOTS * size * 4), up = new Uint8ClampedArray(px.length), row = size * SLOTS * 4;
    gl.readPixels(0, 0, size * SLOTS, size, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer));
    for (let y = 0; y < size; y++) up.set(px.subarray(y * row, (y + 1) * row), (size - 1 - y) * row);
    gl.bindFramebuffer(gl.FRAMEBUFFER, old); gl.deleteFramebuffer(fbo); bufs.forEach(b => gl.deleteRenderbuffer(b)); gl.bindVertexArray(null);
    return new ImageData(up, size * SLOTS, size);
  }

  // For the telemetry, once a second.
  metrics() { const N = this.now; return N ? { theme: N.theme.number, look_level: N.level, triangles: Math.round(this.triangles), draws: this.calls } : {}; }

  // Ends the worker. The page may go on with another drawing.
  close() { this.lost = true; this.builder.close(); }
}
