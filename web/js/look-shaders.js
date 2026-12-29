// The shaders that all themes share. A theme adds `paint` and `shine` for its floor, `surface` for its other materials and
// `spill` for its light on the table; all may use everything in LIGHT. Lengths: the arena's half width is 1, y = 0 is the platform's top.
import { PATTERN_GLSL } from './skins.js';

const LIGHT = `
  uniform vec3 eye, sunDir, sunCol, skyCol, gndCol; uniform vec3 arena; uniform vec4 hot; uniform vec4 full; uniform float time, dark, high, strength; uniform mat3 frame;
  uniform sampler2D noiseT, tileT;
  vec3 S(vec3 c) { return pow(c, vec3(2.2)); }
  vec3 S(float r, float g, float b) { return S(vec3(r, g, b)); }
  // From the edge of the arena as it is now: less than 0 inside.
  float edge(vec2 p) { vec2 d = abs(p) - (arena.xy - arena.z); return d.x > 0. && d.y > 0. ? length(d) - arena.z : max(d.x, d.y) - arena.z; }
  float away; // edge(p.xz) at level 0, worked out once
  // How fast light and shadow fade: exp(-x), at level 0 nearly the same with less work.
  #if LEVEL > 0
  float fade(float x) { return exp(-x); }
  #else
  float fade(float x) { x = max(0., 1. - .25 * x); x *= x; return x * x; }
  #endif
  float grain(vec2 p) { return texture(noiseT, p).r; }
  vec4 bumps(vec2 p) { return texture(noiseT, p); }
  vec4 tile(vec2 p) { return texture(tileT, p); }
  #if LEVEL > 0
  uniform highp sampler2DShadow shadowT; uniform mat4 shadowM; uniform float soft;
  // How much sun arrives, 0 to 1.
  float sun(vec3 p, vec3 n) {
    vec3 s = (shadowM * vec4(p + n * .014, 1.)).xyz * .5 + .5;
    if (max(abs(s.x - .5), abs(s.y - .5)) > .495) return 1.;
    float k = soft; s.z -= .0009 + k * .5; float a = 0.;
    #if LEVEL > 1
    a = texture(shadowT, s) * 2.;
    #endif
    a += texture(shadowT, s + vec3(k, k * .3, 0)) + texture(shadowT, s + vec3(-k, -k * .3, 0)) + texture(shadowT, s + vec3(-k * .3, k, 0)) + texture(shadowT, s + vec3(k * .3, -k, 0));
    return a / (LEVEL > 1 ? 6. : 4.);
  }
  #else
  // Only the platform's own shadow on what lies lower.
  float sun(vec3 p, vec3 n) {
    #if defined(FLOOR) || defined(BALL)
    return 1.;
    #endif
    #ifdef TABLE
    return mix(1., smoothstep(-.05, .05, edge(p.xz - sunDir.xz / sunDir.y * p.y)), smoothstep(-.02, .025, edge(p.xz)));
    #endif
    return p.y > -.02 ? 1. : mix(1., smoothstep(-.05, .05, edge(p.xz - sunDir.xz / sunDir.y * p.y)), step(.02, away));
  }
  #endif
  // In a dark room the table and what lies on it are as dark as the room; only the platform keeps its light, for playing.
  float dusk() {
    #if defined(FLOOR) || defined(BALL)
    return 1.;
    #else
    #if LEVEL > 0 || defined(TABLE)
    float d = edge(p.xz);
    #else
    float d = away;
    #endif
    return 1. - dark * smoothstep(0., .07, -p.y) * mix(.45, .74, smoothstep(0., .22, d));
    #endif
  }
  vec3 lit(vec3 c, vec3 n, float s, float a) { return c * dusk() * (sunCol * max(0., dot(n, sunDir)) * s + mix(gndCol, skyCol, n.y * .5 + .5) * a); }
  // A window with soft edges, as seen in something shiny. frame: across, up and towards it.
  float window(vec3 r) {
    #if defined(FLOOR) && LEVEL == 0
    return 0.;
    #endif
    vec3 g = r * frame; if (g.z <= 0.) return 0.;
    vec2 q = g.xy / g.z - vec2(0., .04), e = smoothstep(vec2(.34, .46), vec2(.22, .34), abs(q) * vec2(1., .8));
    return e.x * e.y * (.75 + .5 * q.y) * mix(1., .55, smoothstep(.03, 0., abs(q.x + .06)));
  }
  float fres(vec3 n, vec3 v) {
    #if LEVEL == 0 && !defined(BALL)
    return 0.;
    #endif
    float f = 1. - max(0., dot(n, v)); f *= f; return f * f;
  }
  // From light to what a screen wants, what is very bright held back; at level 0 nearly the same without a power.
  #if LEVEL == 0
  vec3 done(vec3 c) {
    c = clamp(c - max(c - .8, 0.) * .5, 0., 1.);
    #ifdef FLOOR
    return sqrt(c);
    #endif
    return sqrt(c) * (1.07 - .07 * c);
  }
  #else
  vec3 done(vec3 c) { c = mix(c, .8 + .2 * (1. - exp((.8 - c) * 3.)), step(.8, c)); return pow(max(c, 0.), vec3(.4545)); }
  #endif`;

// Where a corner is: look/shape/mesh.blood explains the two ways. box: half sizes x y z and the radius of the bends.
const RISE = `// The curved floor as the core has it: its slope along x and z, and its height. A ridge falls along z only.
  uniform float ridge;
  vec3 rise(vec2 p, vec3 s, float high) {
    if (ridge > 0.) { float z = clamp(p.y / s.y, -1., 1.); return vec3(0., 2. * high * z / s.y, high * (1. - z * z)); }
    vec2 i = s.xy - s.z, d = abs(p) - i, u = d.x >= 0. && d.y >= 0. ? d / max(length(d), 1e-6) : d.x > d.y ? vec2(1., 0.) : vec2(0., 1.);
    float o = clamp((dot(d, u) + i.x) / s.x, 0., 1.); return vec3(sign(p) * u * 2. * high * o / s.x, high * (1. - o * o));
  }`;
const PLACE = `layout(location=0) in vec4 hang; layout(location=1) in vec4 off; layout(location=2) in vec3 nor; layout(location=3) in uint mat; layout(location=4) in vec4 col;
  uniform mat4 pv; uniform vec4 box; uniform vec3 mid; uniform vec2 turn; uniform float grow, dome; out vec3 l;
  vec2 heldIn(vec2 p, vec4 box) { vec2 h = max(box.xz - .004, 0.), c = max(h - box.w, 0.), d = clamp(p, -h, h), a = abs(d) - c; float r = max(box.w - .004, 0.), f = length(max(a, 0.)); return a.x > 0. && a.y > 0. && f > r ? sign(d) * (c + a * r / f) : d; }
  ${RISE}
  vec2 turned(vec2 p) { return vec2(p.x * turn.x + p.y * turn.y, p.y * turn.x - p.x * turn.y); }
  vec2 spot(vec4 box) {
    int k = int(mat); vec2 c = box.xz - box.w, q = hang.xy * 2. * c + hang.zw * box.w + off.xz * 4. * grow;
    if ((k & 128) != 0) { float over = max(0., -dot(off.xz, hang.zw) * 4. * grow - box.w); q += (hang.zw - hang.xy * 2.) * over; } // a bend tighter than the profile is inside of it
    return (k & 32) != 0 ? heldIn(q, box) : q;
  }
  vec3 place() {
    int k = int(mat); vec2 q = spot(box); float y = off.y * 4. * grow;
    if (dome > 0.) y += rise(q, box.xzw, dome).z * (1. + off.w); // share -1: the foot of a ridge's side
    l = vec3(q.x, y, q.y); if ((k & 64) == 0) y += off.w * box.y + mid.y;
    return vec3(turned(q) + mid.xz, y).xzy;
  }`;

const SCENE = `p = place(); n = nor; if (dome > 0. && nor.y > .5) { n.xz = rise(l.xz, box.xzw, dome).xy; n = normalize(n); } n.xz = turned(n.xz); gl_Position = pv * vec4(p, 1.);`;
export const SCENE_VS = `${PLACE} out vec3 p, n; out vec4 tint;
  void main() { ${SCENE} tint = vec4(pow(col.rgb, vec3(2.2)), col.a); }`;
// What has a painted picture. was: the arena for which it was painted, so that it stays at the edge while that moves;
// ext: how far the picture reaches.
export const PAINTED_VS = `${PLACE} uniform vec4 was; uniform vec2 ext; out vec3 p, n; out vec2 at;
  void main() { ${SCENE} at = spot(was) / ext * .5 + .5; }`;
export const SHADOW_VS = `${PLACE} void main() { gl_Position = pv * vec4(place(), 1.); }`;
export const SHADOW_BALL_VS = 'layout(location=0) in vec3 nor; layout(location=1) in vec4 at; uniform mat4 pv; void main() { gl_Position = pv * vec4(at.xyz + nor * at.w, 1.); }';
export const SHADOW_FS = 'void main() {}';

// S of plain numbers is worked out here and not for every dot of every picture.
const NUMBER = '([\\d.]+)', PLAIN = new RegExp(`\\bS\\(${[NUMBER, NUMBER, NUMBER].join(', *')}\\)`, 'g');
const ready = own => own.replace(PLAIN, (_, ...c) => `vec3(${c.slice(0, 3).map(v => (v ** 2.2).toFixed(5))})`);
const theirs = (own, from) => `${from} vec3 c; float e, A = 1., add = 0.;
  ${LIGHT}
  // Beyond the edge of a box with round corners: outside(p, full.xy + full.w, .1) is a plate that fills the free table.
  float outside(vec2 p, vec2 h, float c) { vec2 d = abs(p) - h + c; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - c; }
  // From the arena at its full size, where things lie that don't go with it.
  float beyond(vec2 p) { return outside(p, full.xy, full.z); }
  // Dust or crumbs that thin out over far, 0 to 1: d is how far away it is from where they come from. In some places they
  // reach far and in others hardly at all; near by nearly closed, then single grains.
  float thin(vec2 p, float d, float far) {
    float some = smoothstep(.36, .66, bumps(p * .16 + .37).r), k = clamp(1. - max(d, 0.) / (far * (.06 + some)), 0., 1.);
    vec2 q = p * 80., g = floor(q); vec3 h = fract(sin(vec3(dot(g, vec2(127.1, 311.7)), dot(g, vec2(269.5, 183.3)), dot(g, vec2(419.2, 371.9)))) * 43758.5453);
    float r = .25 + .4 * h.z, one = smoothstep(r + .25, r - .1, length(q - g - .5 - (h.xy - .5) * .5)) * step(fract(h.x * 7. + h.y), k * .9);
    return max(one, k * k * .6 * smoothstep(.3, .6, bumps(p * .83 + .11).g)) * (.12 + .88 * some);
  }
  #ifdef TABLE
  ${/\bfloat foot\(vec2/.test(own) ? 'float foot(vec2 p);' : 'float foot(vec2 p) { return edge(p); }'}
  ${/\bvec4 strew\(vec2/.test(own) ? '' : 'vec4 strew(vec2 p) { return vec4(0.); }'}
  #endif
  // How much of the sky a place sees: less at the foot of the platform and of what stands on it.
  float open(vec3 p) {
    float near = hot.w * fade(max(0., length(p.xz - hot.xy) - hot.z) * 12.);
    #ifdef FLOOR
    return 1. - .42 * near;
    #endif
    #if LEVEL > 0 || defined(TABLE)
    float d = edge(p.xz);
    #else
    float d = away;
    #endif
    #ifdef TABLE // no sharp edge at the platform's foot, which would show its steps in so small a picture
    d = foot(p.xz); return 1. - smoothstep(.02, .1, -p.y) * smoothstep(-.025, .01, d) * (.42 * exp(-max(d, 0.) * 7.) + .4 * exp(-max(d, 0.) * 32.));
    #endif
    #if LEVEL == 0
    return 1. - max(0., n.y) * .6 * fade(max(d, 0.) * 7.) * smoothstep(.02, .1, -p.y) * step(-.01, d);
    #endif
    near *= step(-.01, p.y) * step(p.y, .02);
    return 1. - max(0., n.y) * max(.42 * near, .6 * exp(-max(d, 0.) * 7.) * smoothstep(.02, .1, -p.y) * step(-.01, d));
  }
  ${ready(own)}`;

// The materials that every theme has.
const SHARED = `
  vec3 surface(int m, vec3 N, vec3 v) {
    float s = sun(p, N), a = open(p);
    if (m == 0) return lit(c, N, s, a);
    if (m == 1) return lit(c, N, s, a) + (window(reflect(-v, N)) * .42 + fres(N, v) * .16) * sunCol;
    if (m == 2) return mix(c, vec3(1.), pow(abs(dot(N, v)), 2.5) * .7 * (1. - e)) * 1.2; // extra 1: no white core
    if (m == 3) { float t = atan(l.x, -l.z) / 6.2832 + .5; if (e > 0.) A = e; vec3 k = S(owner.rgb); return owner.a >= 0. ? mix(k * .3, k, step(t, owner.a)) : k; }
    if (m == 4) { add = 1.; A = pow(abs(dot(N, v)), 3.5) * e; return c; }
    if (m == 5) { A = min(1., e + window(reflect(-v, N)) * .15); return c; }
    if (m == 31) { // along the edge: the sides, then around the bends
      vec2 d = abs(p.xz) - (arena.xy - arena.z); float r = max(length(d), 1e-3), w = d.x > 0. && d.y > 0. ? atan(d.y, d.x) * r : d.x > 0. ? d.y : 1.5708 * d.y - d.x, k = abs(fract(w / .16) - .5) - .25, f = fwidth(w) / .16;
      A = .92; return lit(mix(c, vec3(.95), smoothstep(-f, f, k)), N, s, 1.) * 1.1;
    }
    vec3 k = S(owner.rgb); return lit(k, N, s, a) + k * .25 + (window(reflect(-v, N)) * .4 + fres(N, v) * .2) * sunCol;
  }`;

// What is made of one material, whose number stands in for m, so that nothing of the others is left.
export const COMMON = m => m < 8 || m === 31;
export const sceneFs = (own, material) => `in vec3 p, n, l; in vec4 tint; out vec4 o; uniform vec4 owner; // colour, and the share of the time that is over or -1
  ${theirs((COMMON(material) ? SHARED : own).replace(/\bm == (\d+)\b/g, (_, k) => String(+k === material)), '')}
  void main() {
    c = tint.rgb; e = tint.a; vec3 N = normalize(n);
    #if LEVEL == 0
    away = edge(p.xz); N = n;
    #endif
    vec3 r = surface(${material}, N, normalize(eye - p)); o = vec4(done(r) * A, A * (1. - add)) * strength;
  }`;

// The floor: its colours were painted before, only the light is worked out for every dot.
export const floorFs = own => `#define FLOOR
  in vec3 p, n; in vec2 at; uniform sampler2D floorT; out vec4 o; const vec4 tint = vec4(1.), owner = tint; const vec3 l = vec3(0.);
  ${theirs(own, '')}
  void main() {
    vec4 k = texture(floorT, at);
    #if LEVEL > 0
    k.rgb = pow(k.rgb, vec3(2.2));
    #else
    k.rgb *= k.rgb;
    #endif
    o = vec4(done(shine(k, normalize(n), normalize(eye - p))), 1.) * strength;
  }`;

// The two pictures that are painted: the floor's colours, and what lies on the table, shadow and light.
export const COVER_VS = 'void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }';
const PAINTING = 'uniform vec2 ext, size; out vec4 o; const vec4 tint = vec4(1.), owner = tint; const vec3 l = vec3(0.), n = vec3(0., 1., 0.); vec3 p;';
export const paintFs = own => `#define PAINT
  ${theirs(own, PAINTING)}
  void main() { p = vec3((gl_FragCoord.xy / size * 2. - 1.) * ext, 0.).xzy; vec4 k = paint(p.xz); o = vec4(pow(max(k.rgb, 0.), vec3(.4545)), k.a); }`;
export const tablePaintFs = own => `#define TABLE
  ${theirs(own, PAINTING)}
  void main() {
    p = vec3((gl_FragCoord.xy / size * 2. - 1.) * ext, .002 - high).xzy;
    float s = sun(p, n), a = open(p), f = 1. - smoothstep(.35, LEVEL > 0 ? .85 : .65, edge(p.xz)), sh = 1. - mix(1., s, mix(.55, .3, dark)) * mix(1., a, .95);
    vec4 k = strew(p.xz); k.a *= f;
    o = vec4(done(spill(p.xz)) * f + done(lit(k.rgb, n, s, a)) * k.a, 1. - (1. - sh * f) * (1. - k.a));
  }`;
// Dust and the shadows of what touches the table (Mesh.stain), painted onto that picture.
export const STAIN_VS = `${PLACE} uniform vec2 ext; out vec2 at; out vec4 tint; flat out float much;
  void main() { at = place().xz; much = off.w; tint = vec4(pow(col.rgb, vec3(2.2)), col.a); gl_Position = vec4(at / ext, 0., 1.); }`;
export const stainFs = own => `#define TABLE
  in vec2 at; in vec4 tint; flat in float much; out vec4 o; vec3 p; const vec4 owner = vec4(1.); const vec3 l = vec3(0.), n = vec3(0., 1., 0.);
  ${theirs(own, '')}
  void main() {
    p = vec3(at, .002 - high).xzy; e = tint.a; float k = e * e * (3. - 2. * e);
    if (tint.r + tint.g + tint.b > 0.) { vec4 b = bumps(p.xz * .9 + .4); k = smoothstep(.3, .75, k + (b.g - .5) * .9) * smoothstep(.62 - .6 * e, .85 - .5 * e, b.a); }
    k *= much; o = vec4(done(lit(tint.rgb, n, sun(p, n), open(p))) * k, k);
  }`;
export const TABLE_FS = 'in vec3 p, n, l; in vec2 at; uniform sampler2D floorT; uniform mediump float strength; out mediump vec4 o; void main() { o = texture(floorT, at) * strength; }';

// Balls look alike in every theme; only the light differs. MIRROR draws them upside down in the floor.
export const BALL_VS = `layout(location=0) in vec3 nor; layout(location=1) in vec4 at; layout(location=2) in vec4 q; layout(location=3) in vec4 col; layout(location=4) in vec4 look;
  uniform mat4 pv; out vec3 n, own, p; flat out vec4 c, l;
  void main() { own = nor; n = nor + 2. * cross(q.xyz, cross(q.xyz, nor) + q.w * nor); p = at.xyz + n * at.w; c = col; l = look;
  #ifdef MIRROR
    gl_Position = pv * vec4(p.x, -p.y, p.z, 1.);
  #else
    gl_Position = pv * vec4(p, 1.);
  #endif
  }`;
export const BALL_FS = `#define BALL
  in vec3 n, own, p; flat in vec4 c, l; out vec4 o; uniform vec3 bounce; uniform float mirror;
  ${LIGHT}
  ${PATTERN_GLSL}
  void main() {
    vec3 N = normalize(n), v = normalize(eye - p), O = normalize(own);
    #ifdef MIRROR
      vec3 q0 = vec3(p.x, -p.y, p.z), h = eye + (q0 - eye) * eye.y / (eye.y - q0.y); float inside = step(edge(h.xz), -.01); v = normalize(vec3(eye.x, -eye.y, eye.z) - p);
    #endif
    float d = marked(int(l.w + .5), O), mark = clamp(.5 + d / max(fwidth(d), 1e-4), 0., 1.);
    vec3 k = mix(c.rgb * 1.1 + .01, l.x > .5 ? vec3(.97) : c.rgb * .1 + .004, mark), q = reflect(-v, N);
    if (l.z > .5) k = mix(vec3(.42, .46, .52) + .45 * smoothstep(.1, .9, dot(q, sunDir)), c.rgb, mark * .85); // heavy: a steel shell, the colour stays in the bands
    vec3 r = lit(k, N, sun(p, N), mix(.5, 1., smoothstep(-1., .7, N.y))) + sunCol * window(q) * .5 + fres(N, v) * skyCol * .6 + k * .1 + (k + .05) * bounce * smoothstep(.2, -1., N.y) * 2. + l.y;
    o = vec4(done(r), 1.) * strength * c.a;
    #ifdef MIRROR
      o *= mirror * inside * exp(-p.y * 2.2);
    #endif
  }`;

// Flat on the ground: 0 shadow, 1 ring (param: inner edge), 2 clock (param: share left), 3 disc. Facing the camera: 4 glow,
// 5 spark, 6 the own ball's arrow, 7 puff, 8 pair of eyes, 9 flame, 10 dot, 11 clock (param: the share that is full).
export const MARK_VS = `layout(location=0) in vec2 corner; layout(location=1) in vec4 at; layout(location=2) in vec4 col; layout(location=3) in vec4 what;
  uniform mat4 pv; uniform vec3 right, up, eye, arena; uniform float dome; out vec2 c;
  ${RISE} out vec3 w; flat out vec4 color, k;
  void main() { c = corner; color = col; k = what; vec2 q = corner * vec2(what.z, 1.); w = at.xyz + at.w * (what.x < 3.5 ? vec3(q.x, 0., q.y) : right * q.x + up * q.y); 
    bool curved = dome > 0. && what.x < 3.5; if (curved) w.y += rise(w.xz, arena, dome).z - rise(at.xz, arena, dome).z;
    gl_Position = pv * vec4(w, 1.);
    if (curved) { vec4 q = pv * vec4(w + normalize(eye - w) * .04, 1.); gl_Position.z = q.z / q.w * gl_Position.w; } // a flat piece would sink into the curve
  }`;
export const MARK_FS = `in vec2 c; in vec3 w; flat in vec4 color, k; uniform float time, strength; uniform vec3 arena; uniform sampler2D noiseT; out vec4 o;
  float over(float a, float b, float x) { return smoothstep(a, b, x); }
  float edge(vec2 p) { vec2 d = abs(p) - (arena.xy - arena.z); return d.x > 0. && d.y > 0. ? length(d) - arena.z : max(d.x, d.y) - arena.z; }
  void main() {
    float d = length(c), a = 0., add = 0., t = k.y; vec3 col = color.rgb;
    if (k.x < .5) { a = 1. - over(.2, 1., d); a *= a; }
    else if (k.x < 1.5) { float f = fwidth(d) * 1.2; a = over(t - f, t + f, d) * (1. - over(1. - f * 2., 1., d)); }
    else if (k.x < 2.5) { a = over(.74, .76, d) * (1. - over(.96, 1., d)); a *= atan(c.x, -c.y) / 6.2832 + .5 < t ? 1. : .18; }
    else if (k.x < 3.5) a = 1. - over(1. - fwidth(d) * 1.5, 1., d);
    else if (k.x < 4.5) { a = max(0., 1. - d); a *= a * a; add = 1.; }
    else if (k.x < 5.5) { a = max(0., 1. - d); a = a * a * a + a * max(0., 1. - 14. * min(abs(c.x), abs(c.y))) + a * .7 * max(0., 1. - 14. * min(abs(c.x + c.y), abs(c.x - c.y))); add = 1.; }
    else if (k.x < 6.5) { vec2 q = vec2(abs(c.x), c.y); float s = max(q.x * .8 - q.y * .6 - .38, q.y - .52), f = fwidth(s); a = 1. - over(.2, .2 + f * 1.5, s); col = mix(col, vec3(.03, .04, .09), over(0., f * 1.5, s)); }
    else if (k.x < 7.5) { float n = texture(noiseT, c * .23 + t + w.xz * .05).r; a = 1. - over(.15, 1., d + (n - .5) * .9); a *= a * (1. - over(.6, .98, d)); }
    else if (k.x < 8.5) { vec2 q = vec2(abs(c.x) - .42, c.y + abs(c.x) * .28 - .1); float s = length(q * vec2(1., 1.25)); a = 1. - over(.3, .36, s); col = mix(col, vec3(.02, .05, .02), 1. - over(.09, .14, length(q + vec2(0., .06)))); a = max(a, .5 * max(0., 1. - s * 1.4)); }
    else if (k.x < 9.5) { float f = sin(time * 9. + t * 20.) * .08 * (c.y + 1.); vec2 q = vec2(c.x + f, c.y); float s = length(vec2(q.x * (1.7 + max(0., q.y) * 1.8), q.y * .9 + .15)); a = 1. - over(.35, .75, s); col = mix(vec3(1., .95, .7), col, over(0., .5, s)); add = .7; }
    else if (k.x < 10.5) a = 1. - over(.8, 1., d);
    else if (k.x > 11.5) { float f = fwidth(d); a = 1. - over(1. - f * 1.5, 1., d); col = mix(col, vec3(.03, .04, .09), over(.62 - f, .62 + f, d)); }
    else { a = over(.76, .8, d) * (1. - over(.95, 1., d)); a *= atan(-c.x, -c.y) / 6.2832 + .5 < t ? 1. : .25; }
    if (k.x < 3.5) a *= step(edge(w.xz), 0.); // nothing beside the platform
    a = min(a, 1.) * color.a; o = vec4(min(col, 1.) * a, a * (1. - add)) * strength;
  }`;

// The wall on the throwing line: red squares in the air, only the part near the eye. box: half sides and corner; near: 0 to 1.
export const WALL_VS = `layout(location=0) in vec4 way; layout(location=1) in vec3 what; uniform mat4 pv; uniform vec3 box, eye; uniform float foot; out vec3 p; out float s;
  void main() {
    float arc = box.z * 1.5708, n = what.x; vec2 side = 2. * (box.xy - box.z), e = way.zw * (box.xy - box.z) + way.xy * box.z;
    s = (n + what.y) * arc + side.x * ceil(n / 2.) + side.y * floor(n / 2.);
    float all = 4. * arc + 2. * (side.x + side.y); s *= floor(all / .25 + .5) / all;
    p = vec3(e.x, mix(foot, eye.y + 2.5, what.z), e.y); gl_Position = pv * vec4(p, 1.);
  }`;
export const WALL_FS = `in vec3 p; in float s; uniform vec3 eye; uniform float near, strength; out vec4 o;
  void main() {
    vec2 q = vec2(s, p.y / .25), g = abs(fract(q) - .5), f = fwidth(q), l = smoothstep(.5 - .035 - f, vec2(.5 - .035), g);
    float a = max(max(l.x, l.y) * .85, .2) * near * (1. - smoothstep(1., 3.2, distance(p, eye)));
    o = vec4(vec3(1., .1, .12) * a, a) * strength;
  }`;
