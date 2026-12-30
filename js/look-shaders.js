// The shaders that all themes share. A theme adds `paint` and `shine` for its floor, `surface` for its other materials and
// `spill` for its light on the table; all may use everything in LIGHT. Lengths: the arena's half width is 1, y = 0 is the platform's top.

const LIGHT = `
  uniform vec3 eye, sunDir, sunCol, skyCol, gndCol; uniform vec3 arena; uniform vec4 hot; uniform vec4 full; uniform float time, dark, high, strength, bare, nose, rail, baulk; // baulk: where a snooker table has its line, as a share of the field's half length, 0 for another table; nose: how far inside the edge a billiard table's cushions end, rail: how wide they are with the wood
  uniform mat3 frame;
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
    #ifdef TABLE
    if (bare > .5) return 1.; // there LIVE_FS draws it
    #endif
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
    if (bare > .5) return 1.;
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
    if (bare > .5) return 1. - .4 * dark; // nothing there is the game's own
    if (dark <= 0. || p.y >= 0.) return 1.;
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
const RISE = `// The curved floor as the core has it: its slope along x and z, and its height. A ridge is a roof: roof in game.js, which it must equal.
  uniform float ridge;
  vec3 rise(vec2 p, vec3 s, float high) {
    if (ridge > 0.) { float t = high / s.y, u = clamp((abs(p.x) / s.x - .25) / .75, 0., 1.); return vec3(-sign(p.x) * t * 2.5 * u / .75, sign(p.y) * t, t * (max(s.y - abs(p.y), 0.) + 1.25 * s.x * u * u)); }
    vec2 i = s.xy - s.z, d = abs(p) - i, u = d.x >= 0. && d.y >= 0. ? d / max(length(d), 1e-6) : d.x > d.y ? vec2(1., 0.) : vec2(0., 1.);
    float o = clamp((dot(d, u) + i.x) / s.x, 0., 1.); return vec3(sign(p) * u * 2. * high * o / s.x, high * (1. - o * o));
  }`;
const PLACE = `layout(location=0) in vec4 hang; layout(location=1) in vec4 off; layout(location=2) in vec3 nor; layout(location=3) in uint mat; layout(location=4) in vec4 col;
  uniform mat4 pv; uniform vec4 box; uniform vec3 mid; uniform vec2 turn; uniform float grow, dome; out vec3 l;
  vec2 heldIn(vec2 p, vec4 box) { vec2 h = max(box.xz - .004, 0.), c = max(h - box.w, 0.), d = clamp(p, -h, h), a = abs(d) - c; float r = max(box.w - .004, 0.), f = length(max(a, 0.)); return a.x > 0. && a.y > 0. && f > r ? sign(d) * (c + a * r / f) : d; }
  ${RISE}
  vec2 turned(vec2 p) { return vec2(p.x * turn.x + p.y * turn.y, p.y * turn.x - p.x * turn.y); }
  vec2 spot(vec4 box) {
    int k = int(mat); vec2 c = box.xz - box.w, q = hang.xy * 2. * c + hang.zw * box.w + off.xz * 9. * grow;
    if ((k & 128) != 0) { float over = max(0., -dot(off.xz, hang.zw) * 9. * grow - box.w); q += (hang.zw - hang.xy * 2.) * over; } // a bend tighter than the profile is inside of it
    return (k & 32) != 0 ? heldIn(q, box) : q;
  }
  vec3 place() {
    int k = int(mat); vec2 q = spot(box); float y = off.y * 9. * grow;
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
  uniform vec3 mid; uniform vec4 box;
  uniform sampler2D slateT; uniform vec4 slab; uniform vec2 ink; // the slate: from its middle to a place in its picture; how clearly it is written, and whether it is being turned
  vec3 surface(int m, vec3 N, vec3 v) {
    float s = sun(p, N), a = open(p);
    if (m == 0) return lit(c, N, s, a);
    if (m == 1) return lit(c, N, s, a) + (window(reflect(-v, N)) * .42 + fres(N, v) * .16) * sunCol;
    if (m == 2) return mix(c, vec3(1.), pow(abs(dot(N, v)), 2.5) * .7 * (1. - e)) * 1.2; // extra 1: no white core
    if (m == 3) { float t = atan(l.x, -l.z) / 6.2832 + .5; if (e > 0.) A = e; vec3 k = S(owner.rgb); return owner.a >= 0. ? mix(k * .3, k, step(t, owner.a)) : k; }
    if (m == 4) { add = 1.; A = pow(abs(dot(N, v)), 3.5) * e; return c; }
    if (m == 5) { A = min(1., e + window(reflect(-v, N)) * .15); return c; }
    #ifdef POCKET
    // 0: the hole, a flat piece in which one looks down a round shaft; 1: what is around it.
    if (e < .3) {
      vec2 q = (p.xz - mid.xz) / box.w, d = -v.xz; float k = max(dot(d, d), 1e-5), b = dot(q, d), t = (sqrt(max(b * b - k * (dot(q, q) - 1.), 0.)) - b) / k, y = -v.y * t * box.w;
      vec2 w = -(q + d * t); float down = exp(y * 9.);
      return c * dusk() * (skyCol * .5 * down + sunCol * (.12 + max(0., dot(w, sunDir.xz))) * down * down) * smoothstep(1., .93, length(q) * step(-.02, y));
    }
    return lit(c * (.86 + .28 * bumps(vec2(atan(p.z - mid.z, p.x - mid.x), p.y * 2.)).g), N, s, .8) + (window(reflect(-v, N)) * .3 + fres(N, v) * .12) * sunCol;
    #endif
    if (m == 28) { A = e * e * (3. - 2. * e); return vec3(0.); }
    if (m == 29) {
      if (e > .5) return lit(c * (.7 + .5 * bumps(vec2(l.x + l.z, l.x - l.z) * .4).g), N, s, 1.);
      vec4 b = bumps(l.xz * 1.9), t = texture(slateT, vec2(dot(l.xz, slab.xy), dot(l.xz, slab.zw)) + .5);
      vec3 k = S(.21, .23, .24) * (.8 + .35 * bumps(l.xz * .37).r) + .02 * smoothstep(.45, .7, bumps(l.zx * .7).r); // old chalk that was wiped
      float on = ink.x * ink.y * (1. - .24 * smoothstep(.4, .75, b.a)); // chalk lies on the grain
      return lit(k * (1. - t.a * on) + pow(t.rgb / max(t.a, .01), vec3(2.2)) * t.a * on, N, s, 1.) * 1.05;
    }
    if (m == 31) { // along the edge: the sides, then around the bends
      vec2 d = abs(p.xz) - (arena.xy - arena.z); float r = max(length(d), 1e-3), w = d.x > 0. && d.y > 0. ? atan(d.y, d.x) * r : d.x > 0. ? d.y : 1.5708 * d.y - d.x, k = abs(fract(w / .16) - .5) - .25, f = fwidth(w) / .16;
      A = .92; return lit(mix(c, vec3(.95), smoothstep(-f, f, k)), N, s, 1.) * 1.1;
    }
    vec3 k = S(owner.rgb); return lit(k, N, s, a) + k * .25 + (window(reflect(-v, N)) * .4 + fres(N, v) * .2) * sunCol;
  }`;

// What is made of one material, whose number stands in for m, so that nothing of the others is left.
export const COMMON = m => m < 8 || m > 26;
export const sceneFs = (own, material) => `${material === 27 ? '#define POCKET\n' : ''}in vec3 p, n, l; in vec4 tint; out vec4 o; uniform vec4 owner; // colour, and the share of the time that is over or -1
  ${theirs((COMMON(material) ? SHARED : own).replace(/\bm == (\d+)\b/g, (_, k) => String(+k === material)), '')}
  #ifdef CUT
  uniform vec4 holes[8], jaws[8];
  #endif
  void main() {
    #ifdef CUT // the gaps at the pockets, in the rail and in what stands on the arena's edge: the hole, and between the jaws in front of it
    if (p.y > -.055) for (int i = 0; i < 8; i++) {
      vec2 d = p.xz - holes[i].xy; float r = holes[i].z, far = dot(d, d);
      if (far < r * r) discard;
      if (far < holes[i].w) { float s = dot(d, jaws[i].xy); if (s > 0. && abs(d.x * jaws[i].y - d.y * jaws[i].x) < mix(r, jaws[i].z, s / jaws[i].w)) discard; }
    }
    #endif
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
// Where there is no arena, the table catches the shadows of all that moves: they come on top of the painted picture.
export const LIVE_FS = `in vec3 p, n, l; in vec2 at; uniform sampler2D floorT; out vec4 o;
  ${LIGHT}
  void main() {
    vec4 t = texture(floorT, at); vec2 d = abs(p.xz) - full.xy + full.z; float far = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - full.z;
    float s = (1. - sun(p, vec3(0., 1., 0.))) * mix(.46, .34, dark) * (1. - smoothstep(.35, .7, far));
    o = vec4(t.rgb * (1. - s), 1. - (1. - t.a) * (1. - s)) * strength;
  }`;
export const TABLE_FS = 'in vec3 p, n, l; in vec2 at; uniform sampler2D floorT; uniform mediump float strength; out mediump vec4 o; void main() { o = texture(floorT, at) * strength; }';

// Balls look alike in every theme; only the light differs. Each is a marble of one of the kinds in look/marbles, whose 16
// numbers are in `kinds` and whose inside is a layer of `insideT`. All about the inside is worked out in the ball's own space,
// where its radius is 1, so eye and sun are turned into it here. Marbles with
// blades have a program of their own (BLADES). MIRROR draws the balls upside down in the floor.
export const MARBLE = 128; // dots across a picture of the inside, on the outermost of which it is repeated
export const BALL_VS = `layout(location=0) in vec3 nor; layout(location=1) in vec4 at; layout(location=2) in vec4 q; layout(location=3) in vec4 col; layout(location=4) in vec4 look;
  uniform mat4 pv; uniform vec3 eye, sunDir; uniform float dots; uniform vec4 kinds[64]; out vec3 n, own, p; flat out vec4 c, l, two, how, fine, size; flat out vec3 eyeB, sunB;
  #ifdef SINK
  uniform vec4 holes[8]; flat out vec3 hole;
  #endif
  vec3 back(vec3 v) { return v + 2. * cross(-q.xyz, cross(-q.xyz, v) + q.w * v); }
  void main() { own = nor; n = nor + 2. * cross(q.xyz, cross(q.xyz, nor) + q.w * nor); p = at.xyz + n * at.w; c = col; l = look;
    int k = int(look.w + .5) * 4; two = kinds[k]; how = kinds[k + 2]; fine = kinds[k + 3];
    vec4 other = kinds[k + 1]; if (dot(abs(sqrt(two.rgb) - sqrt(col.rgb)), vec3(1)) < .75) two.rgb = other.rgb; // too much like the player's own colour
    vec4 middle = pv * vec4(at.xyz, 1.); float wide = max(1., at.w * dots / middle.w), m = wide / ${MARBLE / 2 - 1}.; // the radius in dots of the screen, and those for a dot of the picture
    size = vec4(1. / wide, max(0., -log2(m)), other.a > .5 ? clamp(7. * m, 1., 12.) : 1., 1. / at.w);
    vec3 from = eye;
  #ifdef MIRROR
    from.y = -eye.y; gl_Position = pv * vec4(p.x, -p.y, p.z, 1.);
  #else
    gl_Position = pv * vec4(p, 1.);
  #endif
  #ifdef SINK // what is below the floor lies in the depth where one sees it in the pocket's opening
    float most = 99.; hole = vec3(0.);
    for (int i = 0; i < 8; i++) { float d = distance(at.xz, holes[i].xy); if (holes[i].z > 0. && d < most) { most = d; hole = holes[i].xyz; } }
    if (p.y < .006 && eye.y > .05) { vec4 s = pv * vec4(eye + (p - eye) * (eye.y - .006) / (eye.y - p.y), 1.); gl_Position.z = s.z / s.w * gl_Position.w; }
  #endif
    eyeB = back((from - at.xyz) / at.w); sunB = back(sunDir);
  }`;
export const BALL_FS = `#define BALL
  in vec3 n, own, p; flat in vec4 c, l, two, how, fine, size; flat in vec3 eyeB, sunB; out vec4 o; uniform vec3 bounce; uniform float mirror; uniform mediump sampler2DArray insideT;
  ${LIGHT}
  #if LEVEL > 0 && !defined(MIRROR)
  #define RICH
  #endif
  #ifdef SINK
  flat in vec3 hole;
  #endif
  #ifdef BLADES
  // One blade around the upright axis, laid over or under those before it. near: how far away the nearest one was.
  void blade(vec3 P, vec3 d, vec2 u, float odd, inout vec4 all, inout float near) {
    vec2 across = vec2(-u.y, u.x); float slant = dot(d.xz, across), away = dot(P.xz, across); slant += slant < 0. ? -1e-3 : 1e-3;
    float t = -away / slant, r = dot(P.xz + d.xz * t, u);
    #ifdef RICH
    t = (how.z * r * abs(r) - away) / slant; r = dot(P.xz + d.xz * t, u); // it bends
    #endif
    float y = (P.y + d.y * t) / .8, w = (odd > .5 ? .31 : .6) * (1. - y * y), a = clamp(min(r + .04 - .04 * odd, w - r) * max(abs(slant), .1) / size.x + .5, 0., 1.);
    if (a <= 0.) return;
    vec3 k = (odd > .5 ? mix(two.rgb, c.rgb, .35) : c.rgb) * (.75 + .8 * r + .3 * abs(dot(across, sunB.xz)));
    #ifdef RICH
    k *= 1. + .13 * sin(r * 34. + y * 5.);
    #endif
    if (t < near) { near = t; all = vec4(mix(all.rgb, k, a), max(all.a, a)); } else all = vec4(mix(k, all.rgb, all.a), max(all.a, a));
  }
  #else
  // The picture of the inside in a direction: second colour, white, shade, how solid.
  vec4 inside(vec3 d) {
    d /= abs(d.x) + abs(d.y) + abs(d.z); vec2 u = d.y >= 0. ? d.xz : (1. - abs(d.zx)) * vec2(d.x < 0. ? -1. : 1., d.z < 0. ? -1. : 1.);
    vec4 t = textureLod(insideT, vec3(u * ${(0.5 - 1 / MARBLE).toFixed(5)} + .5, l.w), size.y);
    t.rga = clamp((t.rga - .5) * size.z + .5, 0., 1.); return t;
  }
  // White takes on some of the player's colour, which has to be clear at a glance.
  vec3 dyed(vec4 t) { return mix(mix(c.rgb, two.rgb, t.r) * t.b * 2., .7 + .25 * c.rgb, t.g); }
  #endif
  void main() {
    float one = inversesqrt(dot(own, own)); vec3 O = own * one, N = n * one, V = eyeB - O; one = inversesqrt(dot(V, V)); V *= one; one *= size.w; vec3 v = (eye - p) * one; // both spaces have the same lengths
    #ifdef MIRROR
      vec3 q0 = vec3(p.x, -p.y, p.z), h = eye + (q0 - eye) * eye.y / (eye.y - q0.y); float under = step(edge(h.xz), -.01); v = (vec3(eye.x, -eye.y, eye.z) - p) * one;
    #endif
    // Glass bends the look once, towards the middle: P is where it comes closest to that.
    float nv = max(dot(O, V), 0.);
    #if LEVEL > 0
    vec3 d = refract(-V, O, .66), P = O - d * dot(O, d);
    #else // the same place, without turning the look
    vec3 d = -V, P = (O - V * nv) * .66;
    #endif
    vec3 q = 2. * nv * N - v, k; vec4 t = vec4(0., 0., .5, 1.);
    float s = sun(p, N), a = mix(.5, 1., smoothstep(-1., .7, N.y)), caught = 0.;
    vec3 clear = mix(vec3(.62, .72, .7), c.rgb, fine.w);
    if (two.a > .5) { caught = max(0., -1.5 * dot(P, sunB)); caught *= caught * caught; } // the sun, gathered at the far side
    #ifdef BLADES
      vec4 all = vec4(0.); float near = 9.;
      vec2 step1 = how.y < 2.5 ? vec2(-1., 0.) : how.y < 3.5 ? vec2(-.5, .866) : vec2(0., 1.), u = vec2(1., 0.);
      blade(P, d, u, 0., all, near); u = step1; blade(P, d, u, how.w, all, near);
      if (how.y > 2.5) { u = vec2(u.x * step1.x - u.y * step1.y, u.x * step1.y + u.y * step1.x); blade(P, d, u, 0., all, near); }
      if (how.y > 3.5) blade(P, d, vec2(0., -1.), how.w, all, near);
      k = all.rgb; t.a = all.a;
    #else
      float far = sqrt(max(0., how.x * how.x - dot(P, P)));
      t = inside(how.x < 1. ? P - d * far : O); k = dyed(t);
      #ifdef RICH
      if (two.a > .5) { vec4 w = inside(P + d * far); clear = mix(clear, dyed(w) * .7, w.a); }
      k += t.g * fine.z * (sin(dot(V, vec3(31., 47., 39.)) + dot(floor(P * 9.), vec3(5., 9., 7.))) * .9 + .3);
      #endif
    #endif
    #if defined(RICH) && !defined(BLADES)
    vec3 shine = .5 + .5 * cos(6.2832 * (vec3(0., .33, .67) + t.b * 1.4 + nv * 1.5));
    if (fine.x > 0.) k = mix(k, (k + .12) * (.35 + 1.9 * shine * shine), fine.x * .6);
    #endif
    if (l.z > 1.5) { float b = 1. - smoothstep(.5 - 1.5 * size.x, .5 + 1.5 * size.x, abs(O.x)); k = mix(vec3(.93, .92, .87), k, b); t.a = max(t.a, 1. - b); } // white with a band
    float rim = 1. - nv; rim *= rim; float to = max(0., dot(N, sunDir));
    vec3 body = clear * (skyCol * .6 * a + sunCol * (.2 + .16 * to + 2.2 * caught) * mix(.45, 1., s)), r = two.a > .5 ? k * (skyCol * .65 * a + sunCol * (.4 + .35 * to + .5 * caught) * mix(.45, 1., s)) : lit(k, N, s, a);
    if (two.a > .5) r = mix(body, r, t.a);
    float sunny = dot(q, sunDir);
    #ifndef BLADES
    if (fine.y > .5) r = ((k * .93 + .04) * mix(.22 + .6 * smoothstep(.1, .9, -q.y), 1.3 - .6 * q.y, smoothstep(-.3, .15, q.y)) + .3 * smoothstep(.7, 1., sunny)) * (skyCol * .7 + sunCol * .6 * mix(.5, 1., s)); // the room in it: floor, a dark horizon, sky
    #endif
    float edgeW = size.x * 1.5;
    if (l.z > .5 && l.z < 1.5) { // heavy: a cage of steel, the marble stays to be seen in its windows
      vec3 g = abs(O); float cage = 1. - smoothstep(-edgeW, edgeW, max(max(g.x, g.y), g.z) - .84);
      r = mix(r, lit(vec3(.3, .34, .4) + .5 * smoothstep(.1, .9, sunny), N, s, a), cage);
    }
    r += sunCol * window(q) * .6 + rim * rim * skyCol * .7 + k * .08 + (k + .05) * bounce * smoothstep(.2, -1., N.y) * 2. + l.y;
    if (l.x > .5) r = mix(r, vec3(1.), .95 - .95 * smoothstep(.5 - edgeW, .5 + edgeW, nv)); // the own one: a white rim
    o = vec4(done(r), 1.) * strength * c.a;
    #ifdef SINK
      if (p.y < 0.) { vec2 h = eye.xz + (p.xz - eye.xz) * eye.y / max(eye.y - p.y, .01); o.rgb *= exp(p.y * 4.5); o *= 1. - smoothstep(hole.z - .006, hole.z, distance(h, hole.xy)); }
    #endif
    #ifdef MIRROR
      o *= mirror * under * exp(-p.y * 2.2);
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
export const MARK_FS = `in vec2 c; in vec3 w; flat in vec4 color, k; uniform float time, strength, bare; uniform vec3 arena; uniform sampler2D noiseT; out vec4 o;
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
    if (k.x < 3.5 && bare < .5) a *= step(edge(w.xz), 0.); // nothing beside the platform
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
