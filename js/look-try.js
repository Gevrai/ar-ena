// The page for trying the looks (look.html): balls that only roll about, and everything else by hand. Nothing of the game
// runs here. All settings can stand in the address: look.html#theme=ice&long=2&things=goals&dark=1&still=3 (still: the
// moment in seconds at which it stops, for pictures; also yaw, pitch, dist).
import { Look, KINDS, LOOKS, THING } from './look.js';
import { HEAD, EACH, SIZE, SLOTS, LOBBY, PLAY, PLAYING, FALLING, roof } from './game.js';
import { mul } from './mat.js';

const $ = id => document.getElementById(id), form = $('f').elements, args = new URLSearchParams(location.hash.slice(1));
const canvas = $('c'), gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: args.has('still') });
const cam = { yaw: +(args.get('yaw') || 0), pitch: +(args.get('pitch') || 47), dist: +(args.get('dist') || 0) };
const put = (name, v) => { const e = form[name]; if (!e) return; if (e.type === 'checkbox') e.checked = v !== '0'; else e.value = v; };
const value = name => { const e = form[name]; return e.type === 'checkbox' ? e.checked : e.type === 'range' ? +e.value : e.value; };
const look = new Look(gl, { theme: args.get('theme') || 'wood', level: args.has('level') ? +args.get('level') : 1, fixed: !!args.get('level'), room: +(args.get('room') || 0.04) });
look.themes().then(list => {
  form.theme.innerHTML = list.map(t => `<option value="${t.key}">${t.name}</option>`).join('');
  args.forEach((v, k) => put(k, v));
  if (args.has('still')) $('panel').hidden = true;
});
['Mia', 'Leo', 'Zoe', 'Ben', 'Ida', 'Tom', 'Ana', 'Max', 'Eva', 'Jan', 'Kim', 'Lou', 'Noa', 'Pia', 'Sam', 'Uma'].forEach((name, i) => look.look(i, name, [6, 0, 1, 7, 14, 8, 2, 9, 3, 4, 5, 10, 11, 12, 13, 15][i], [13, 7, 9, 5, 2, 8, 4, 14, 0, 1, 3, 6, 10, 11, 12, 15][i]));

// Balls on endless curves inside the arena, rolling as they go.
const g = new Float32Array(SIZE), turn = Array.from({ length: SLOTS }, (_, i) => { const a = 0.4 + i * 0.7; return [Math.sin(a) * 0.5, Math.sin(a * 2) * 0.3, 0.2, 0.8]; });
const at = (i, t, hx, hz) => { const a = t * (0.35 + 0.03 * (i % 5)) + i * 2.4, k = 0.35 + 0.6 * ((i * 0.618) % 1); return [Math.sin(a) * k * hx, Math.sin(a * 0.73 + i) * k * hz]; };
const roll = (q, dx, dz, r) => {
  const d = Math.hypot(dx, dz);
  if (d < 1e-7) return;
  const s = Math.sin(d / r / 2) / d, w = Math.cos(d / r / 2), x = dz * s, z = -dx * s, [a, b, c, e] = q;
  const n = [w * a + x * e - z * b, w * b + z * a - x * c, w * c + z * e + x * b, w * e - x * a - z * c], l = Math.hypot(...n);
  n.forEach((v, k) => { q[k] = v / l; });
};
const step = (t, dt) => {
  const s = value('shrink'), wide = value('wide'), long = Math.max(wide, value('long')), corner = Math.min(wide, value('corner')), r = value('size'), n = value('balls');
  g.fill(0);
  g[1] = value('walls') ? LOBBY : PLAY; g[4] = wide - s; g[5] = r; g[8] = Math.max(long - s * (wide + long) / 2, r / 2); g[9] = Math.max(0, corner - s);
  // Inside every shape: the bends cut the corners.
  const cut = 1 - 0.29 * g[9] / g[4], hx = (g[4] - r * 1.2) * cut, hz = (g[8] - r * 1.2) * cut;
  for (let i = 0; i < n; i++) {
    const o = HEAD + i * EACH, [x, z] = at(i, t, hx, hz), [X, Z] = at(i, t - dt, hx, hz);
    roll(turn[i], x - X, z - Z, r);
    g[o] = 1; g[o + 2] = 3 - i % 4; g[o + 3] = PLAYING; g[o + 4] = x; g[o + 5] = r + (i === 3 ? Math.max(0, Math.sin(t * 3)) * 0.35 : 0); g[o + 6] = z; g.set(turn[i], o + 10); g[o + 14] = 1;
    if (i === 1 && args.has('out')) { g[o + 3] = FALLING; g[o + 4] = (wide - s) * 0.45; g[o + 5] = -1 * args.get('out'); g[o + 6] = g[8] + 0.12; } // one that is over the edge, so far below it
  }
  g[12] = +(args.get('time') || 0);
};
const box = new Float32Array(THING * 48);
const things = t => {
  const what = value('things'), list = [], long = g[8], wide = g[4], hill = (state, owner, progress, x = 0, z = 0, share = 1) => [1, state, x, 0.09 * share, z, 0.24, 0.09 * share, 0.24, owner, progress, 0.24];
  if (what === 'hill') list.push(hill(0, -1, 0));
  if (what === 'hill held') list.push(hill(1, 1, 0.6));
  if (what === 'hill contested') list.push(hill(2, -1, 0.3));
  if (what === 'hill moves') { const k = t % 2 / 2; list.push(hill(t % 4 < 2 ? 4 : 5, -1, k, 0, 0, t % 4 < 2 ? 1 - k : k), hill(3, -1, k, -0.45, 0.3, 0)); }
  // As the core gives them: a ring's box is its outside, boards and dome have the platform's shape, a mark floats 1.6 radii up.
  const r = g[5], edge = [wide, long, g[9]], boards = () => list.push([KINDS.boards, 0, 0, r * 0.75, 0, wide, r * 0.75, long, -1, 0, g[9]]);
  const line = () => list.push([KINDS.line, 0, 0, 0, 0, edge[0] + 0.5, 0, edge[1] + 0.5, -1, 0, edge[2] + 0.5]);
  const ball = (id, x, y, z, owner) => list.push([KINDS.loose, 0, x, y, z, r, r, r, owner, 0, r, id]);
  const mark = (look, owner, x, y, z, k) => list.push([KINDS.mark, look, x, y, z, k * 0.6, k * 0.4, k * 0.6, owner, 0.5 + 0.5 * Math.sin(t), k * 0.6]);
  if (what === 'rings') { list.push([KINDS.ring, 1, 0, 0.83, 0, 0.37, 0.03, 0.37, -1, 0, 0.37]); for (const a of [-1.571, 0.524, 2.618]) list.push([KINDS.post, 0, Math.cos(a) * 0.34, 0.4, Math.sin(a) * 0.34, 0.026, 0.4, 0.026, -1, 0, 0.026]); line(); ball(1, 0.4, 0.3 + Math.abs(Math.sin(t * 2)), 0.5, 2); }
  if (what === 'boules') { list.push([KINDS.wall, 1, 0, 0.003, 0.4 * long, wide, 0.003, 0.012, -1, 0, 0]); boards(); list.push([KINDS.loose, 0, 0.1, r * 0.6, -0.5 * long, r * 0.6, r * 0.6, r * 0.6, -1, 0, r * 0.6, 0]); for (let i = 0; i < 9; i++) { const u = Math.min(1, t / 3 + i * 0.1); ball(i + 1, Math.sin(i * 2.4) * 0.6, r, long * (0.8 - u * (0.7 + 0.09 * i)), i % 3); } }
  // A table as the minigame has it (sim/pocket.blood, core/billiard.blood): pockets in the rail, the set of balls, two of them on their
  // way down (deep), a cue.
  if (what === 'billiard') {
    const m = Math.min(r * 2.4, wide * 0.22), rail = m * 1.85, by = rail - Math.min(0.092, rail * 0.35), hx = wide - by, hz = long - by, c = Math.max(0, g[9] - by), hole = m * 0.814, q = Math.SQRT1_2;
    const PAINT = [16, ...(args.has('players') ? [7, 2, 6, 4, 1, 0, 8, 5, 11] : [18, 19, 20, 21, 22, 23, 24, 25, 26]), 17].map(v => 1 + v + 32 * (v === 16 || v === 17 ? 7 : 3)), set = (n, x, y, z) => list.push([KINDS.loose, 0, x, y, z, r, r, r, -1, PAINT[n], r, 20 + n]), aim = +(args.get('cue') || 100) * Math.PI / 180, white = [0.1, -0.55 * hz], back = r * 1.5 + 0.1 * (1 + Math.sin(t * 3));
    for (const s of [-1, 1]) for (const e of [-1, 0, 1]) {
      const k = e ? Math.max(0, 1 - c * q / m) : 0, half = m * (1.1 - 0.1 * k), iz = hz - c, over = e ? half : Math.max(0, half - iz), arc = Math.sqrt(Math.max(0, c * c - over * over)), line = !e || half <= c * q ? arc : c / q - half;
      const flat = Math.max(0, c - line) + 0.025 * m, deep = flat + (0.465 * m - flat) * k + hole, far = (line + deep) * (e ? q : 1), x = s * (hx - c + far), z = e * (iz + far);
      list.push([KINDS.pocket, 0, x, 0, z, hole + deep, 0, half, -1, 0, hole, Math.atan2(-e, -s)]);
      if (args.has('deep') && s === 1 && e < 1) list.push([KINDS.loose, 0, x - 0.02, r - args.get('deep') * (e ? 0.6 : 1), z, r, r, r, -1, PAINT[e ? 3 : 6], r, 40 + e]);
    }
    list.push([KINDS.boards, 1, 0, r * 0.75, 0, hx, r * 0.75, hz, -1, rail, c]);
    set(0, white[0], r, white[1]);
    for (let n = 1; n <= 10; n++) { const a = n * 2.4, k = 0.2 + 0.055 * n; set(n, Math.sin(a) * k * hx, r, (0.2 + Math.cos(a) * k * 0.75) * hz); }
    list.push([KINDS.cue, 0, white[0] - Math.cos(aim) * back, r, white[1] - Math.sin(aim) * back, r * 13, r * 0.22, r * 0.22, 1, 0, 0, aim]);
  }
  if (what === 'goals') { // the floor is a roof
    [[0, 0], [Math.PI, 1]].forEach(([a, who]) => { const s = a ? -1 : 1, z = s * (long - 0.22); list.push([KINDS.goal, 0, 0, r, s * long, wide / 2, r, 0.02, who, 1, 0, a], [KINDS.paddle, 0, 0.3 * Math.sin(t + who), roof(0.3, z, wide, long, 0.14 * long) + r, z, 0.2, r, 0.035, who, 0, 0.035, a]); });
    list.push([KINDS.dome, 1, 0, 0.07 * long, 0, wide, 0.07 * long, long, -1, 0, g[9]]); boards();
    for (let i = 0; i < 3; i++) { const [x, z] = at(i, t, 0.7, long * 0.7); ball(i + 1, x, r + roof(x, z, wide, long, 0.14 * long), z, -1); }
  }
  if (what === 'dome') { list.push([KINDS.dome, 0, 0, 0.125, 0, wide, 0.125, long, -1, 0, g[9]]); for (let s = HEAD; s < SIZE; s += EACH) if (g[s]) g[s + 5] = r + look.ground(g[s + 4], g[s + 6], 9); }
  if (what === 'walls') list.push([KINDS.wall, 0, -0.3, 0.06, 0.2, 0.3, 0.06, 0.04, -1, 0, 0.02, 0.5], [KINDS.wall, 0, 0.4, 0.06, -0.3, 0.04, 0.06, 0.3, -1, 0, 0.02, 0]);
  if (what === 'unknown') list.push([30, 0, 0.1, 0.1, 0, 0.3, 0.1, 0.15, -1, 0, 0.06, 0.4]);
  // For the tests of a theme: the marbles of Ringer in the middle, and clutter of all three shapes.
  if (what === 'cross') for (let i = 0; i < 13; i++) { const far = Math.ceil(i / 4) * 0.17, a = i % 4 * Math.PI / 2; list.push([KINDS.loose, 0, Math.sin(a) * far, 0.06, Math.cos(a) * far, 0.06, 0.06, 0.06, -1, 0, 0.06, 50 + i]); }
  if (what === 'clutter') [[-0.5, 0.35, 0.1, 0.1, 0.1], [0.5, 0.3, 0.15, 0.085, 0.085], [0.42, -0.5, 0.09, 0.14, 0.03], [-0.45, -0.5, 0.13, 0.1, 0.035]].forEach(([x, z, hx, hz, c]) => list.push([KINDS.piece, 0, x * wide, 0.075, z * long, hx, 0.075, hz, -1, 0, c]));
  if (what in LOOKS) { const s = HEAD + EACH; mark(LOOKS[what], 1, g[s + 4], g[s + 5] + 1.6 * r, g[s + 6], r); mark(LOOKS[what], -1, 0.45, 0.4 * r, 0.6, r); }
  if (what === 'coins') for (let i = 0; i < 8; i++) list.push([KINDS.mark, 0, Math.sin(i * 0.785) * 0.7, 0.01, Math.cos(i * 0.785) * 0.7, 0.07, 0.01, 0.07, -1, 0, 0.07]);
  box.fill(0);
  list.forEach((v, i) => box.set(v, i * THING));
  return wide ? list.length : 0;
};

// A ball in hand as the core would give it, here with a straight row of dots.
const inHand = (view, low, half, power) => {
  const r = g[5], eye = [0, 1, 2].map(i => -(view[i * 4] * view[12] + view[i * 4 + 1] * view[13] + view[i * 4 + 2] * view[14]) / half - (i === 1 ? look.tall : 0));
  const [x, y, z] = eye.map((e, i) => e - (view[i * 4 + 2] + view[i * 4 + 1] * low * 0.5) * 10 * r);
  return { x, y, z, r, power, falls: args.has('falls'), dots: new Float32Array(Array.from({ length: 12 }, (_, i) => [x - view[2] * 1.8 * r * (i + 1), y + (1.2 - 0.06 * i) * r * (i + 1), z - view[10] * 1.8 * r * (i + 1)]).flat()) };
};

const points = Float32Array.from({ length: SLOTS + 1 }, (_, i) => (i * 7 + 3) % 23);
const phones = new Float32Array(SLOTS * 6);
phones.set([0.5, 0.8, -1.6, 0, -0.4, 0.9], 3 * 6);
const draw = (now, t) => {
  const w = innerWidth, h = innerHeight, dpr = +(args.get('dpr') || Math.min(2, devicePixelRatio || 1));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const half = value('width') / 200, long = Math.max(value('wide'), value('long')), wideX = 0.36, tanX = Math.max(wideX, 0.6 * w / h), tanY = tanX * h / w;
  const p = cam.pitch * Math.PI / 180, y = cam.yaw * Math.PI / 180, dist = (cam.dist || Math.max(4, 1.5 + long * 1.9)) * half;
  const cp = Math.cos(p), sp = Math.sin(p), view = mul(new Float32Array([1, 0, 0, 0, 0, cp, sp, 0, 0, -sp, cp, 0, 0, 0, -dist, 1]), new Float32Array([Math.cos(y), 0, Math.sin(y), 0, 0, 1, 0, 0, -Math.sin(y), 0, Math.cos(y), 0, 0, 0, 0, 1]));
  const near = 0.02, far = 20, proj = new Float32Array([1 / tanX, 0, 0, 0, 0, 1 / tanY, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.depthMask(true); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const theme = value('theme'), level = value('level');
  if (theme) look.theme(theme);
  if (level) { look.level = +level; look.fixed = true; } else if (!args.get('level')) look.fixed = false;
  look.draw(proj, view, value('strength'), half, g, 0, now, args.has('aim') ? [0.6, -0.8] : null, { things: box, n: things(t), still: args.has('flat'), tag: +(args.get('tag') || 0) / 1000, scores: args.has('scores') ? points : null, arena: [12, 0, value('wide'), long, Math.min(value('wide'), value('corner'))], walls: value('walls'), dark: value('dark'), phones: args.has('phones') ? phones : null, hand: args.has('hand') ? inHand(view, tanY, half, +args.get('hand')) : null });
  if (wood) lay(proj, view);
  document.body.classList.toggle('dark', value('dark') > 0.5); document.body.classList.toggle('white', ['wood', 'garden'].includes(theme));
};

// `table=1`: a computed wooden table lies under the picture, with the same camera, to see how an arena sits on a real one.
// `table=2`: a white cloth with a pattern.
const wood = args.has('table') && document.createElement('canvas');
if (wood) {
  const n = wood.width = wood.height = 1024, c = wood.getContext('2d'), px = c.createImageData(n, n), odd = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), s = v => v * v * (3 - 2 * v), u = s(x - i), v = s(y - j); return (odd(i, j) * (1 - u) + odd(i + 1, j) * u) * (1 - v) + (odd(i, j + 1) * (1 - u) + odd(i + 1, j + 1) * u) * v; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const row = Math.floor(y / 171), own = odd(row, 7), ring = noise(x / 260 + row * 9, y / 26), fine = noise(x / 40, y / 1.6 + row), k = (0.8 + 0.18 * own + 0.2 * Math.sin((ring * 5 + y / 60) * 6.28) * 0.35 + 0.16 * (fine - 0.5) + 0.12 * (noise(x / 300, y / 200) - 0.5)) * (y % 171 < 2 ? 0.55 : 1);
    if (args.get('table') === '2') { const a = x % 128 < 40, b = y % 128 < 40, w = 0.95 + 0.05 * noise(x / 2, y / 2); px.data.set([(a && b ? 40 : a || b ? 130 : 240) * w, (a && b ? 80 : a || b ? 165 : 238) * w, (a && b ? 140 : a || b ? 205 : 232) * w, 255], (y * n + x) * 4); continue; }
    px.data.set([176 * k, 128 * k, 84 * k, 255], (y * n + x) * 4);
  }
  c.putImageData(px, 0, 0);
  wood.style.cssText = 'position:fixed;left:0;top:0;width:1024px;height:1024px;transform-origin:0 0';
  document.body.prepend(wood);
}
const lay = (proj, view) => { // from a dot of the table, 1.6 m wide, to a dot of the page
  const s = 1.6 / 1024, w = innerWidth / 2, h = innerHeight / 2;
  wood.style.transform = `matrix3d(${mul(new Float32Array([w, 0, 0, 0, 0, -h, 0, 0, 0, 0, 0, 0, w, h, 0, 1]), mul(mul(proj, view), new Float32Array([s, 0, 0, 0, 0, 0, s, 0, 0, 0, 0, 0, -0.8, 0, -0.8, 1]))).reduce((a, v, i) => a + (i ? ',' : '') + (i === 10 ? 1 : v.toFixed(7)), '')})`;
  wood.style.filter = `brightness(${1 - 0.8 * value('dark')})`;
};

const fingers = new Map();
let pinch = 0;
canvas.onpointerdown = e => { fingers.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); pinch = 0; };
canvas.onpointermove = e => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f[0], dy = e.clientY - f[1];
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size === 1) { cam.yaw -= dx * 0.35; cam.pitch = Math.max(8, Math.min(88, cam.pitch + dy * 0.25)); return; }
  const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (pinch) cam.dist = Math.max(1.4, Math.min(12, (cam.dist || Math.max(4, 1.5 + value('long') * 1.9)) * pinch / d));
  pinch = d;
};
canvas.onpointerup = canvas.onpointercancel = e => { fingers.delete(e.pointerId); pinch = 0; };
canvas.onwheel = e => { e.preventDefault(); cam.dist = Math.max(1.4, Math.min(12, (cam.dist || 4) * Math.exp(e.deltaY * 0.001))); };

const still = args.has('still') ? +args.get('still') : null;
let last = performance.now(), t = 0, n = 0, since = last, cost = 0;
const loop = now => {
  if (!form.theme.value) { requestAnimationFrame(loop); return; }
  if (still !== null) {
    for (; t < still; t += 1 / 60) step(t, 1 / 60);
    look.last = 0; look.high = value('walls') ? 1 : 0;
    draw(t * 1000, t);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); // waits for the chip
    const N = look.now, wanted = [...new Set(look.standing.map(s => s.mesh))];
    window.stats = { calls: look.calls, triangles: look.triangles, level: look.level };
    if (N && look.painted && form.theme.value && N.theme.key === form.theme.value && (!value('level') || N.level === +value('level')) && N.made && N.made.wide === value('wide') && N.made.long === Math.max(value('wide'), value('long')) && N.made.corner === Math.min(value('wide'), value('corner')) && !wanted.includes(null) && (window.shown = (window.shown || 0) + 1) > 2) { window.done = true; return; }
    requestAnimationFrame(loop);
    return;
  }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; t += dt;
  step(t, dt);
  const a = performance.now();
  draw(now, t);
  cost += performance.now() - a; n++;
  if (now - since > 500) { $('facts').textContent = `${Math.round(n * 1000 / (now - since))} fps, level ${look.level}, ${(cost / n).toFixed(1)} ms, ${look.calls} draws, ${(look.triangles / 1000).toFixed(1)}k triangles`; n = cost = 0; since = now; }
  requestAnimationFrame(loop);
};
window.look = look;
window.picture = () => draw(t * 1000, t); // for tests: the same picture once more
window.again = () => { window.done = false; window.shown = 0; t = 0; requestAnimationFrame(loop); }; // for tests: another still picture
requestAnimationFrame(loop);
